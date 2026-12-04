import {
  BadRequestException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import crypto from 'node:crypto';
import { AppConfigService } from '../../../config/app-config.service';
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
  ) {}

  isConfigured(): boolean {
    return Boolean(this.appConfig.googleClientId);
  }

  async createAuthorizationUrl(): Promise<{ authorizationUrl: string; state: string }> {
    const clientId = this.appConfig.googleClientId;
    const redirectUri = this.appConfig.googleRedirectUri;
    if (!clientId || !redirectUri) {
      throw new ServiceUnavailableException('Google OAuth is not configured on this server');
    }

    const state = crypto.randomBytes(24).toString('base64url');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    await this.saveState(state, codeVerifier);

    const url = new URL(GOOGLE_AUTH_ENDPOINT);
    url.searchParams.set('client_id', clientId);
    url.searchParams.set('redirect_uri', redirectUri);
    url.searchParams.set('response_type', 'code');
    url.searchParams.set('scope', 'openid email profile');
    url.searchParams.set('state', state);
    url.searchParams.set('code_challenge', codeChallenge);
    url.searchParams.set('code_challenge_method', 'S256');
    url.searchParams.set('access_type', 'offline');
    url.searchParams.set('prompt', 'select_account');

    return { authorizationUrl: url.toString(), state };
  }

  async exchangeAuthorizationCode(code: string, state: string): Promise<VerifiedGoogleProfile> {
    const clientId = this.appConfig.googleClientId;
    const clientSecret = this.appConfig.googleClientSecret;
    const redirectUri = this.appConfig.googleRedirectUri;
    if (!clientId || !clientSecret || !redirectUri) {
      throw new ServiceUnavailableException('Google OAuth is not configured on this server');
    }

    const codeVerifier = await this.consumeState(state);
    if (!codeVerifier) {
      throw new BadRequestException('Invalid or expired OAuth state parameter');
    }

    const body = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code_verifier: codeVerifier,
    });

    const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    if (!tokenRes.ok) {
      throw new UnauthorizedException('Google OAuth authorization code exchange failed');
    }

    const tokenJson = (await tokenRes.json()) as { id_token?: string };
    if (!tokenJson.id_token) {
      throw new UnauthorizedException('Google OAuth response did not include an id_token');
    }

    return this.verifyIdToken(tokenJson.id_token);
  }

  async verifyIdToken(idToken: string): Promise<VerifiedGoogleProfile> {
    const clientId = this.appConfig.googleClientId;
    if (!clientId) {
      throw new ServiceUnavailableException('Google OAuth client ID is not configured');
    }

    try {
      const { payload } = await jwtVerify(idToken, this.remoteJwks, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'],
        audience: clientId,
      });

      const email = typeof payload.email === 'string' ? payload.email.toLowerCase() : '';
      const sub = typeof payload.sub === 'string' ? payload.sub : '';
      const emailVerified = payload.email_verified === true;

      if (!sub || !email) {
        throw new Error('Missing sub or email claim');
      }
      if (!emailVerified) {
        throw new UnauthorizedException('Google account email must be verified');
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
      if (error instanceof UnauthorizedException) {
        throw error;
      }
      throw new UnauthorizedException('Invalid Google ID token');
    }
  }

  private async saveState(state: string, codeVerifier: string): Promise<void> {
    const key = `oauth:google:state:${state}`;
    try {
      const client = this.redis.getClient();
      if (client.status === 'ready') {
        await client.set(key, codeVerifier, 'EX', STATE_TTL_SECONDS);
        return;
      }
    } catch {
      // Fallback below
    }

    this.fallbackStateStore.set(state, { codeVerifier, createdAt: Date.now() });
  }

  private async consumeState(state: string): Promise<string | null> {
    const key = `oauth:google:state:${state}`;
    try {
      const client = this.redis.getClient();
      if (client.status === 'ready') {
        const value = await client.getdel(key);
        return value;
      }
    } catch {
      // Fallback below
    }

    const entry = this.fallbackStateStore.get(state);
    this.fallbackStateStore.delete(state);
    if (!entry) return null;
    if (Date.now() - entry.createdAt > STATE_TTL_SECONDS * 1000) return null;
    return entry.codeVerifier;
  }
}
