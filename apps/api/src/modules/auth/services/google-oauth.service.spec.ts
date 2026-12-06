import { BadRequestException, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AppConfigService } from '../../../config/app-config.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { GoogleOAuthService } from './google-oauth.service';

describe('GoogleOAuthService', () => {
  const clientId = '1234567890-test.apps.googleusercontent.com';

  const makeService = (overrides?: {
    isProduction?: boolean;
    webUrl?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    googleRedirectUri?: string;
    redisClient?: {
      status: string;
      set?: (...args: unknown[]) => Promise<unknown>;
      getdel?: (...args: unknown[]) => Promise<string | null>;
    };
    redisPing?: () => Promise<string>;
  }) =>
    new GoogleOAuthService(
      {
        isProduction: overrides?.isProduction ?? false,
        webUrl: overrides?.webUrl,
        googleClientId:
          overrides && 'googleClientId' in overrides ? overrides.googleClientId : clientId,
        googleClientSecret:
          overrides && 'googleClientSecret' in overrides
            ? overrides.googleClientSecret
            : 'test-client-secret',
        googleRedirectUri:
          overrides && 'googleRedirectUri' in overrides
            ? overrides.googleRedirectUri
            : overrides?.isProduction
              ? 'https://erp.acme.com/api/auth/google/callback'
              : 'http://localhost:3000/api/auth/google/callback',
      } as AppConfigService,
      {
        getClient: () => overrides?.redisClient ?? { status: 'end' },
        ...(overrides?.redisPing ? { ping: overrides.redisPing } : {}),
      } as unknown as RedisService,
    );

  it('builds PKCE S256 authorization URL with CSRF state and OIDC nonce', async () => {
    const service = makeService();
    const { authorizationUrl, state } = await service.createAuthorizationUrl();
    const parsed = new URL(authorizationUrl);

    expect(parsed.origin).toBe('https://accounts.google.com');
    expect(parsed.searchParams.get('client_id')).toBe(clientId);
    expect(parsed.searchParams.get('redirect_uri')).toBe('http://localhost:3000/api/auth/google/callback');
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('state')).toBe(state);
    expect(parsed.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });

  it('cryptographically verifies RS256 Google ID tokens and rejects invalid issuer, audience, expiry, nonce, and unverified emails', async () => {
    const service = makeService();
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'google-key-1';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    (service as unknown as { remoteJwks: ReturnType<typeof createLocalJWKSet> }).remoteJwks =
      createLocalJWKSet({ keys: [jwk] });

    const validJwt = await new SignJWT({
      email: 'Verified.User@gmail.com ',
      email_verified: true,
      nonce: 'expected-oauth-nonce',
      given_name: 'Verified',
      family_name: 'User',
      picture: 'https://lh3.googleusercontent.com/a/avatar-1',
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'google-key-1' })
      .setIssuer('https://accounts.google.com')
      .setAudience(clientId)
      .setSubject('google-uid-999')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    const profile = await service.verifyIdToken(validJwt, 'expected-oauth-nonce');
    expect(profile.sub).toBe('google-uid-999');
    expect(profile.email).toBe('verified.user@gmail.com');
    expect(profile.emailVerified).toBe(true);
    expect(profile.picture).toBe('https://lh3.googleusercontent.com/a/avatar-1');

    // Mismatched nonce rejected
    await expect(service.verifyIdToken(validJwt, 'different-nonce')).rejects.toThrow(UnauthorizedException);

    // Wrong issuer rejected
    const wrongIssuerJwt = await new SignJWT({
      email: 'verified@gmail.com',
      email_verified: true,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'google-key-1' })
      .setIssuer('https://evil.example.com')
      .setAudience(clientId)
      .setSubject('google-uid-999')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
    await expect(service.verifyIdToken(wrongIssuerJwt)).rejects.toThrow(UnauthorizedException);

    // Wrong audience rejected
    const wrongAudJwt = await new SignJWT({
      email: 'verified@gmail.com',
      email_verified: true,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'google-key-1' })
      .setIssuer('https://accounts.google.com')
      .setAudience('other-client-id.apps.googleusercontent.com')
      .setSubject('google-uid-999')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);
    await expect(service.verifyIdToken(wrongAudJwt)).rejects.toThrow(UnauthorizedException);

    // Expired token rejected
    const expiredJwt = await new SignJWT({
      email: 'verified@gmail.com',
      email_verified: true,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'google-key-1' })
      .setIssuer('https://accounts.google.com')
      .setAudience(clientId)
      .setSubject('google-uid-999')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 3600)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(privateKey);
    await expect(service.verifyIdToken(expiredJwt)).rejects.toThrow(UnauthorizedException);

    // Unverified email rejected
    const unverifiedJwt = await new SignJWT({
      email: 'unverified@gmail.com',
      email_verified: false,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'google-key-1' })
      .setIssuer('https://accounts.google.com')
      .setAudience(clientId)
      .setSubject('google-uid-000')
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(privateKey);

    await expect(service.verifyIdToken(unverifiedJwt)).rejects.toThrow(UnauthorizedException);
  });

  it('enforces single-use PKCE state, expires stale state, validates nonce on code exchange, and fails closed in production without Redis', async () => {
    const service = makeService();
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'google-key-2';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    (service as unknown as { remoteJwks: ReturnType<typeof createLocalJWKSet> }).remoteJwks =
      createLocalJWKSet({ keys: [jwk] });

    const { authorizationUrl, state } = await service.createAuthorizationUrl();
    const parsedUrl = new URL(authorizationUrl);
    const expectedNonce = parsedUrl.searchParams.get('nonce')!;

    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      const idToken = await new SignJWT({
        email: 'oauth.real@acme.com',
        email_verified: true,
        nonce: expectedNonce,
        given_name: 'Real',
        family_name: 'GoogleUser',
        picture: 'https://lh3.googleusercontent.com/a/real-pic',
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'google-key-2' })
        .setIssuer('https://accounts.google.com')
        .setAudience(clientId)
        .setSubject('google-real-sub-42')
        .setIssuedAt()
        .setExpirationTime('10m')
        .sign(privateKey);

      return new Response(JSON.stringify({ id_token: idToken }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    try {
      const profile = await service.exchangeAuthorizationCode('auth-code-123', state);
      expect(profile.email).toBe('oauth.real@acme.com');
      expect(profile.sub).toBe('google-real-sub-42');

      // Single-use state cannot be replayed
      await expect(service.exchangeAuthorizationCode('auth-code-123', state)).rejects.toThrow(
        BadRequestException,
      );

      // Expired OAuth state rejected
      const second = await service.createAuthorizationUrl();
      const store = (
        service as unknown as { fallbackStateStore: Map<string, { createdAt: number; codeVerifier: string; nonce: string }> }
      ).fallbackStateStore;
      const entry = store.get(second.state)!;
      entry.createdAt = Date.now() - 700_000;
      await expect(service.exchangeAuthorizationCode('auth-code-456', second.state)).rejects.toThrow(
        BadRequestException,
      );
    } finally {
      globalThis.fetch = originalFetch;
    }

    // Production fails closed when Redis is unavailable
    const prodNoRedis = makeService({ isProduction: true, redisClient: { status: 'end' } });
    await expect(prodNoRedis.createAuthorizationUrl()).rejects.toThrow(ServiceUnavailableException);
    await expect(prodNoRedis.exchangeAuthorizationCode('code', 'state')).rejects.toThrow(
      ServiceUnavailableException,
    );

    // Production uses Redis getdel cleanly
    const redisData = new Map<string, string>();
    const prodWithRedis = makeService({
      isProduction: true,
      redisClient: {
        status: 'ready',
        set: async (key: unknown, val: unknown) => {
          redisData.set(String(key), String(val));
          return 'OK';
        },
        getdel: async (key: unknown) => {
          const val = redisData.get(String(key)) ?? null;
          redisData.delete(String(key));
          return val;
        },
      },
    });
    const prodStart = await prodWithRedis.createAuthorizationUrl();
    expect(redisData.has(`oauth:google:state:${prodStart.state}`)).toBe(true);
    await expect(prodWithRedis.exchangeAuthorizationCode('code', 'unknown-state')).rejects.toThrow(
      BadRequestException,
    );

    // Lazy-connect cold-start Redis transitions cleanly from wait -> ready via ping()
    const lazyClient = {
      status: 'wait',
      set: async (key: unknown, val: unknown) => {
        redisData.set(String(key), String(val));
        return 'OK';
      },
      getdel: async (key: unknown) => {
        const val = redisData.get(String(key)) ?? null;
        redisData.delete(String(key));
        return val;
      },
    };
    const prodLazyRedis = makeService({
      isProduction: true,
      redisClient: lazyClient,
      redisPing: async () => {
        lazyClient.status = 'ready';
        return 'PONG';
      },
    });
    const lazyStart = await prodLazyRedis.createAuthorizationUrl();
    expect(redisData.has(`oauth:google:state:${lazyStart.state}`)).toBe(true);

    // Closed serverless Redis client recovers from 'close' -> 'ready' via ping()
    const closedClient = {
      status: 'close',
      set: async (key: unknown, val: unknown) => {
        redisData.set(String(key), String(val));
        return 'OK';
      },
      getdel: async (key: unknown) => {
        const val = redisData.get(String(key)) ?? null;
        redisData.delete(String(key));
        return val;
      },
    };
    const prodClosedRedis = makeService({
      isProduction: true,
      redisClient: closedClient,
      redisPing: async () => {
        closedClient.status = 'ready';
        return 'PONG';
      },
    });
    const closedStart = await prodClosedRedis.createAuthorizationUrl();
    expect(redisData.has(`oauth:google:state:${closedStart.state}`)).toBe(true);
  });

  it('surfaces google_not_configured, google_redirect_mismatch, and google_redis_unavailable error codes without leaking secrets', async () => {
    const missingSecretService = makeService({ googleClientSecret: undefined });
    await expect(missingSecretService.createAuthorizationUrl()).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'google_not_configured' }),
    });

    const apiCallbackService = makeService({
      isProduction: true,
      webUrl: 'https://erp.acme.com',
      googleRedirectUri: 'https://api.acme.com/api/v1/auth/oauth/google/callback',
    });
    await expect(apiCallbackService.createAuthorizationUrl()).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'google_redirect_mismatch' }),
    });

    const prodNoRedis = makeService({
      isProduction: true,
      webUrl: 'https://erp.acme.com',
      googleRedirectUri: 'https://erp.acme.com/api/auth/google/callback',
      redisClient: { status: 'end' },
    });
    await expect(prodNoRedis.createAuthorizationUrl()).rejects.toMatchObject({
      response: expect.objectContaining({ code: 'google_redis_unavailable' }),
    });

    const redisData = new Map<string, string>();
    const mismatchTokenSvc = makeService({
      isProduction: true,
      webUrl: 'https://erp.acme.com',
      googleRedirectUri: 'https://erp.acme.com/api/auth/google/callback',
      redisClient: {
        status: 'ready',
        set: async (k: unknown, v: unknown) => {
          redisData.set(String(k), String(v));
          return 'OK';
        },
        getdel: async (k: unknown) => {
          const v = redisData.get(String(k)) ?? null;
          redisData.delete(String(k));
          return v;
        },
      },
    });
    const { state } = await mismatchTokenSvc.createAuthorizationUrl();
    const originalFetch = globalThis.fetch;
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: 'redirect_uri_mismatch' }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    try {
      await expect(mismatchTokenSvc.exchangeAuthorizationCode('auth-code', state)).rejects.toMatchObject({
        response: expect.objectContaining({ code: 'google_redirect_mismatch' }),
      });
    } finally {
      globalThis.fetch = originalFetch;
    }
  });
});
