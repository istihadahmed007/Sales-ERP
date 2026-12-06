import {
  BadRequestException,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { GOOGLE_OAUTH_ERROR_CODES } from '@salesflow/shared';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import crypto from 'node:crypto';
import { AppConfigService } from '../../../config/app-config.service';
import { isValidGoogleWebCallbackUri } from '../../../config/env.schema';
import { RedisService } from '../../../infrastructure/redis/redis.service';

export interface VerifiedGoogleProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  givenName?: string;
  familyName?: string;
  name?: string;
  picture?: string;
}

interface PendingOAuthState {
  codeVerifier: string;
  nonce: string;
  createdAt: number;
}

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_JWKS_URL = new URL('https://www.googleapis.com/oauth2/v3/certs');
const STATE_TTL_SECONDS = 600;

@Injectable()
export class GoogleOAuthService {
  private readonly remoteJwks = createRemoteJWKSet(GOOGLE_JWKS_URL);
  private readonly fallbackStateStore = new Map<string, PendingOAuthState>();

  constructor(
    private readonly appConfig: AppConfigService,
    private readonly redis: RedisService,
    @Optional()
    @InjectPinoLogger(GoogleOAuthService.name)
    private readonly logger?: PinoLogger,
  ) {}

  isConfigured(): boolean {
    const clientId = this.appConfig.googleClientId;
    const clientSecret = this.appConfig.googleClientSecret;
    const redirectUri = this.appConfig.googleRedirectUri;
    if (!clientId || !clientSecret || !redirectUri) {
      return false;
    }
    return isValidGoogleWebCallbackUri(redirectUri, this.appConfig.isProduction).ok;
  }

  private assertValidatedConfiguration(): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    const clientId = this.appConfig.googleClientId;
    const clientSecret = this.appConfig.googleClientSecret;
    const redirectUri = this.appConfig.googleRedirectUri;

    if (!clientId || !clientSecret || !redirectUri) {
      throw new ServiceUnavailableException({
        code: GOOGLE_OAUTH_ERROR_CODES.NOT_CONFIGURED,
        message: 'Google OAuth is not configured on this server',
      });
    }

    const redirectCheck = isValidGoogleWebCallbackUri(redirectUri, this.appConfig.isProduction);
    if (!redirectCheck.ok) {
      throw new BadRequestException({
        code: GOOGLE_OAUTH_ERROR_CODES.REDIRECT_MISMATCH,
        message: redirectCheck.reason ?? 'Google OAuth redirect URI mismatch',
      });
    }

    if (this.appConfig.isProduction && this.appConfig.webUrl) {
      try {
        const expectedWebOrigin = new URL(this.appConfig.webUrl).origin;
        const redirectOrigin = new URL(redirectUri).origin;
        if (redirectOrigin !== expectedWebOrigin) {
          throw new BadRequestException({
            code: GOOGLE_OAUTH_ERROR_CODES.REDIRECT_MISMATCH,
            message: 'Google OAuth redirect URI origin does not match APP_WEB_URL',
          });
        }
      } catch (err) {
        if (err instanceof BadRequestException) {
          throw err;
        }
      }
    }

    return { clientId, clientSecret, redirectUri };
  }

  async createAuthorizationUrl(): Promise<{ authorizationUrl: string; state: string }> {
    const { clientId, redirectUri } = this.assertValidatedConfiguration();

    const state = crypto.randomBytes(32).toString('base64url');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const nonce = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    await this.saveState(state, { codeVerifier, nonce, createdAt: Date.now() });

    const url = new URL(GOOGLE_AUTH_ENDPOINT);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('nonce', nonce);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'select_account');

    return { authorizationUrl: url.toString(), state };
  }

  async exchangeAuthorizationCode(code: string, state: string): Promise<VerifiedGoogleProfile> {
    const { clientId, clientSecret, redirectUri } = this.assertValidatedConfiguration();

    const pending = await this.consumeState(state);
    if (!pending) {
      throw new BadRequestException({
        code: GOOGLE_OAUTH_ERROR_CODES.STATE_INVALID,
        message: 'Invalid or expired OAuth state parameter',
      });
    }

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: pending.codeVerifier,
    });

    let tokenRes: Response;
    try {
      tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString(),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new ServiceUnavailableException({
        code: GOOGLE_OAUTH_ERROR_CODES.CALLBACK_FAILED,
        message: 'Google token service is temporarily unavailable',
      });
    }

    if (!tokenRes.ok) {
      const tokenErr = (await tokenRes.json().catch(() => null)) as { error?: unknown } | null;
      const oauthError = typeof tokenErr?.error === 'string' ? tokenErr.error.toLowerCase() : '';
      if (oauthError === 'redirect_uri_mismatch') {
        throw new BadRequestException({
          code: GOOGLE_OAUTH_ERROR_CODES.REDIRECT_MISMATCH,
          message: 'Google OAuth redirect URI mismatch',
        });
      }
      if (oauthError === 'invalid_client' || oauthError === 'unauthorized_client') {
        throw new ServiceUnavailableException({
          code: GOOGLE_OAUTH_ERROR_CODES.NOT_CONFIGURED,
          message: 'Google OAuth client configuration is invalid or not configured',
        });
      }
      throw new UnauthorizedException({
        code: GOOGLE_OAUTH_ERROR_CODES.CALLBACK_FAILED,
        message: 'Google OAuth authorization code exchange failed',
      });
    }

    const tokenJson = (await tokenRes.json().catch(() => null)) as { id_token?: string } | null;
    if (!tokenJson?.id_token) {
      throw new UnauthorizedException({
        code: GOOGLE_OAUTH_ERROR_CODES.CALLBACK_FAILED,
        message: 'Google OAuth response did not include an id_token',
      });
    }

    return this.verifyIdToken(tokenJson.id_token, pending.nonce);
  }

  async verifyIdToken(idToken: string, expectedNonce?: string): Promise<VerifiedGoogleProfile> {
    const clientId = this.appConfig.googleClientId;
    if (!clientId) {
      throw new ServiceUnavailableException({
        code: GOOGLE_OAUTH_ERROR_CODES.NOT_CONFIGURED,
        message: 'Google OAuth client ID is not configured',
      });
    }

    try {
      const { payload } = await jwtVerify(idToken, this.remoteJwks, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: clientId,
        algorithms: ['RS256'],
      });

      const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
      const sub = typeof payload.sub === 'string' ? payload.sub : '';
      const emailVerified = payload.email_verified === true;

      if (!sub || !email) {
        throw new Error('Missing sub or email claim');
      }
      if (!emailVerified) {
        throw new UnauthorizedException({
          code: GOOGLE_OAUTH_ERROR_CODES.EMAIL_UNVERIFIED,
          message: 'Google account email must be verified',
        });
      }
      if (expectedNonce !== undefined && payload.nonce !== expectedNonce) {
        throw new UnauthorizedException({
          code: GOOGLE_OAUTH_ERROR_CODES.STATE_INVALID,
          message: 'Google ID token nonce validation failed',
        });
      }

      return {
        sub,
        email,
        emailVerified,
        givenName: typeof payload.given_name === 'string' ? payload.given_name : undefined,
        familyName: typeof payload.family_name === 'string' ? payload.family_name : undefined,
        name: typeof payload.name === 'string' ? payload.name : undefined,
        picture: typeof payload.picture === 'string' ? payload.picture : undefined,
      };
    } catch (error) {
      if (
        error instanceof UnauthorizedException ||
        error instanceof ServiceUnavailableException ||
        error instanceof BadRequestException
      ) {
        throw error;
      }
      throw new UnauthorizedException({
        code: GOOGLE_OAUTH_ERROR_CODES.CALLBACK_FAILED,
        message: 'Invalid Google ID token',
      });
    }
  }

  private async getReadyRedisClient(): Promise<ReturnType<RedisService['getClient']> | null> {
    let client: ReturnType<RedisService['getClient']> | null = null;
    try {
      client = this.redis.getClient();
    } catch {
      return null;
    }

    if (!client) {
      return null;
    }

    if (
      client.status !== 'ready' &&
      ['wait', 'connecting', 'connect', 'reconnecting', 'close', 'end'].includes(client.status) &&
      typeof this.redis.ping === 'function'
    ) {
      try {
        await Promise.race([
          this.redis.ping(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Redis ping timed out')), 2500),
          ),
        ]);
      } catch {
        // Handled cleanly below when status remains non-ready.
      }
    }

    return client.status === 'ready' ? client : null;
  }

  private async saveState(state: string, pending: PendingOAuthState): Promise<void> {
    const key = `oauth:google:state:${state}`;
    const client = await this.getReadyRedisClient();

    if (client) {
      try {
        await client.set(key, JSON.stringify(pending), 'EX', STATE_TTL_SECONDS);
        return;
      } catch {
        if (this.appConfig.isProduction) {
          this.logger?.warn(
            {
              errorCode: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
              timestamp: new Date().toISOString(),
            },
            'Redis OAuth state write failed in production',
          );
          throw new ServiceUnavailableException({
            code: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
            message: 'Google OAuth requires a healthy Redis state store',
          });
        }
      }
    } else if (this.appConfig.isProduction) {
      this.logger?.warn(
        {
          errorCode: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
          timestamp: new Date().toISOString(),
        },
        'Redis OAuth state store unavailable in production',
      );
      throw new ServiceUnavailableException({
        code: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
        message: 'Google OAuth requires a healthy Redis state store',
      });
    }

    const now = Date.now();
    for (const [existingKey, entry] of this.fallbackStateStore.entries()) {
      if (now - entry.createdAt > STATE_TTL_SECONDS * 1000) {
        this.fallbackStateStore.delete(existingKey);
      }
    }
    this.fallbackStateStore.set(state, pending);
  }

  private async atomicGetAndDeleteRedisKey(
    client: ReturnType<RedisService['getClient']>,
    key: string,
  ): Promise<string | null> {
    if (typeof client.getdel === 'function') {
      try {
        return await client.getdel(key);
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (!/unknown command/i.test(msg)) {
          throw err;
        }
      }
    }
    if (typeof client.multi === 'function') {
      const res = await client.multi().get(key).del(key).exec();
      const firstValue = res?.[0]?.[1];
      return typeof firstValue === 'string' ? firstValue : null;
    }
    const raw = await client.get(key);
    if (raw !== null) {
      await client.del(key);
    }
    return raw;
  }

  private async consumeState(state: string): Promise<PendingOAuthState | null> {
    const key = `oauth:google:state:${state}`;
    const client = await this.getReadyRedisClient();

    if (client) {
      try {
        const raw = await this.atomicGetAndDeleteRedisKey(client, key);
        if (raw) {
          const parsed = JSON.parse(raw) as Partial<PendingOAuthState>;
          if (
            typeof parsed.codeVerifier !== 'string' ||
            typeof parsed.nonce !== 'string' ||
            typeof parsed.createdAt !== 'number' ||
            Date.now() - parsed.createdAt > STATE_TTL_SECONDS * 1000
          ) {
            return null;
          }
          return parsed as PendingOAuthState;
        }
        if (this.appConfig.isProduction) {
          return null;
        }
      } catch {
        if (this.appConfig.isProduction) {
          this.logger?.warn(
            {
              errorCode: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
              timestamp: new Date().toISOString(),
            },
            'Redis OAuth state read failed in production',
          );
          throw new ServiceUnavailableException({
            code: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
            message: 'Google OAuth requires a healthy Redis state store',
          });
        }
      }
    } else if (this.appConfig.isProduction) {
      this.logger?.warn(
        {
          errorCode: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
          timestamp: new Date().toISOString(),
        },
        'Redis OAuth state store unavailable in production',
      );
      throw new ServiceUnavailableException({
        code: GOOGLE_OAUTH_ERROR_CODES.REDIS_UNAVAILABLE,
        message: 'Google OAuth requires a healthy Redis state store',
      });
    }

    const entry = this.fallbackStateStore.get(state);
    this.fallbackStateStore.delete(state);
    if (!entry || Date.now() - entry.createdAt > STATE_TTL_SECONDS * 1000) return null;
    return entry;
  }
}
