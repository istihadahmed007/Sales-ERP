import { UnauthorizedException } from '@nestjs/common';
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT } from 'jose';
import { AppConfigService } from '../../../config/app-config.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { GoogleOAuthService } from './google-oauth.service';

describe('GoogleOAuthService', () => {
  const clientId = '1234567890-test.apps.googleusercontent.com';

  const makeService = () =>
    new GoogleOAuthService(
      {
        googleClientId: clientId,
        googleClientSecret: 'test-client-secret',
        googleRedirectUri: 'http://localhost:4000/api/v1/auth/oauth/google/callback',
      } as AppConfigService,
      {
        getClient: () => ({ status: 'end' }),
      } as unknown as RedisService,
    );

  it('builds PKCE S256 authorization URL with CSRF state', async () => {
    const service = makeService();
    const { authorizationUrl, state } = await service.createAuthorizationUrl();
    const parsed = new URL(authorizationUrl);

    expect(parsed.origin).toBe('https://accounts.google.com');
    expect(parsed.searchParams.get('client_id')).toBe(clientId);
    expect(parsed.searchParams.get('code_challenge_method')).toBe('S256');
    expect(parsed.searchParams.get('state')).toBe(state);
    expect(parsed.searchParams.get('nonce')).toMatch(/^[A-Za-z0-9_-]{40,}$/);
  });

  it('cryptographically verifies RS256 Google ID tokens and rejects unverified emails', async () => {
    const service = makeService();
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = await exportJWK(publicKey);
    jwk.kid = 'google-key-1';
    jwk.alg = 'RS256';
    jwk.use = 'sig';

    (service as unknown as { remoteJwks: ReturnType<typeof createLocalJWKSet> }).remoteJwks =
      createLocalJWKSet({ keys: [jwk] });

    const validJwt = await new SignJWT({
      email: 'verified.user@gmail.com',
      email_verified: true,
      nonce: 'expected-oauth-nonce',
      given_name: 'Verified',
      family_name: 'User',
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
    await expect(service.verifyIdToken(validJwt, 'different-nonce')).rejects.toThrow(UnauthorizedException);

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
});
