import {
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { AuthenticatedUser } from './auth.types';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type TokenVerifier = (token: string) => Promise<AuthenticatedUser>;

@Injectable()
export class SupabaseAuthService {
  private readonly logger = new Logger(SupabaseAuthService.name);
  private readonly supabaseUrl: string | undefined;
  private readonly supabaseKey: string | undefined;
  private jwks: ReturnType<typeof createRemoteJWKSet> | null = null;
  private supabaseClient: SupabaseClient | null = null;
  private customVerifier: TokenVerifier | null = null;

  constructor(private readonly configService: ConfigService) {
    this.supabaseUrl = this.configService
      .get<string>('SUPABASE_URL')
      ?.replace(/\/+$/, '');
    this.supabaseKey = this.configService.get<string>(
      'SUPABASE_PUBLISHABLE_KEY',
    );

    if (this.supabaseUrl) {
      this.jwks = createRemoteJWKSet(
        new URL(`${this.supabaseUrl}/auth/v1/.well-known/jwks.json`),
      );
      if (this.supabaseKey) {
        this.supabaseClient = createClient(this.supabaseUrl, this.supabaseKey, {
          auth: { persistSession: false, autoRefreshToken: false },
        });
      }
    }
  }

  /** Used in automated integration tests to inject deterministic verification. */
  setCustomVerifier(verifier: TokenVerifier | null): void {
    this.customVerifier = verifier;
  }

  async verifyAccessToken(token: string): Promise<AuthenticatedUser> {
    if (!token || token.trim().length < 10) {
      throw new UnauthorizedException('Missing or invalid bearer token.');
    }

    if (this.customVerifier) {
      return this.customVerifier(token);
    }

    if (!this.supabaseUrl || !this.jwks) {
      throw new UnauthorizedException(
        'Supabase authentication is not configured on the API server.',
      );
    }

    try {
      const { payload } = await jwtVerify(token, this.jwks, {
        issuer: `${this.supabaseUrl}/auth/v1`,
        audience: 'authenticated',
      });

      const sub = typeof payload.sub === 'string' ? payload.sub : '';
      const email =
        typeof payload.email === 'string'
          ? payload.email.trim().toLowerCase()
          : '';
      if (!sub || !UUID_RE.test(sub) || !email) {
        throw new UnauthorizedException(
          'Token is missing required user subject or email claim.',
        );
      }

      const meta =
        typeof payload.user_metadata === 'object' && payload.user_metadata
          ? (payload.user_metadata as Record<string, unknown>)
          : {};
      const fullName =
        (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
        (typeof meta.name === 'string' && meta.name.trim()) ||
        email.split('@')[0];

      const emailVerified =
        payload.email_verified === true ||
        meta.email_verified === true ||
        Boolean(payload.email_confirmed_at);

      return {
        id: sub,
        email,
        fullName,
        emailVerified,
      };
    } catch (jwksError) {
      // Fallback to Supabase Auth /user endpoint if key rotation or symmetric HS256 is active
      if (this.supabaseClient) {
        const { data, error } = await this.supabaseClient.auth.getUser(token);
        if (!error && data.user?.id && data.user.email) {
          const meta =
            (data.user.user_metadata as Record<string, unknown> | undefined) ??
            {};
          const fullName =
            (typeof meta.full_name === 'string' && meta.full_name.trim()) ||
            (typeof meta.name === 'string' && meta.name.trim()) ||
            data.user.email.split('@')[0];
          return {
            id: data.user.id,
            email: data.user.email.trim().toLowerCase(),
            fullName,
            emailVerified: Boolean(data.user.email_confirmed_at),
          };
        }
      }

      const msg =
        jwksError instanceof Error ? jwksError.message : 'JWT verification failed';
      this.logger.warn(`Rejected Supabase access token: ${msg}`);
      throw new UnauthorizedException('Invalid or expired authentication token.');
    }
  }
}
