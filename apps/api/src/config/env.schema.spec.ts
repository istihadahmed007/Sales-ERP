import crypto from 'node:crypto';
import { validateEnv } from './env.schema';

describe('validateEnv', () => {
  const devAccess = crypto.randomBytes(32).toString('hex');
  const devRefresh = crypto.randomBytes(32).toString('hex');
  const prodAccess = crypto.randomBytes(32).toString('hex');
  const prodRefresh = crypto.randomBytes(32).toString('hex');

  const baseEnv = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://salesflow:local_test_pg@localhost:5432/salesflow_dev',
    REDIS_HOST: 'localhost',
    REDIS_PORT: '6379',
    JWT_ACCESS_SECRET: devAccess,
    JWT_REFRESH_SECRET: devRefresh,
  };

  it('parses valid development configuration with sensible defaults', () => {
    const parsed = validateEnv(baseEnv);
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.API_PORT).toBe(4000);
    expect(parsed.SWAGGER_ENABLED).toBe(true);
    expect(parsed.WORKER_ENABLED).toBe(true);
    expect(parsed.RLS_ENABLED).toBe(true);
  });

  it('rejects non-postgres DATABASE_URL values', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        DATABASE_URL: 'mysql://localhost:3306/db',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('rejects identical access and refresh JWT secrets', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        JWT_REFRESH_SECRET: baseEnv.JWT_ACCESS_SECRET,
      }),
    ).toThrow(/JWT_REFRESH_SECRET/);
  });

  it('requires all Google OAuth settings together', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
      }),
    ).toThrow(/GOOGLE_OAUTH_CLIENT_ID/);

    expect(() =>
      validateEnv({
        ...baseEnv,
        GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
        GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
        GOOGLE_OAUTH_REDIRECT_URI: 'not-a-valid-url',
      }),
    ).toThrow(/GOOGLE_OAUTH_REDIRECT_URI/);

    const configured = validateEnv({
      ...baseEnv,
      GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      GOOGLE_OAUTH_REDIRECT_URI: 'http://localhost:3000/api/auth/google/callback',
    });
    expect(configured.GOOGLE_OAUTH_CLIENT_ID).toBe('client-id.apps.googleusercontent.com');
  });

  it('requires HTTPS and non-placeholder credentials for Google OAuth in production', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
        REDIS_PASSWORD: 'Str0ngProdRedisPass!2026',
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
        GOOGLE_OAUTH_CLIENT_SECRET: 'real-oauth-client-secret-value',
        GOOGLE_OAUTH_REDIRECT_URI: 'http://erp.acme-corp.com/api/auth/google/callback',
      }),
    ).toThrow(/GOOGLE_OAUTH_REDIRECT_URI/);

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
        REDIS_PASSWORD: 'Str0ngProdRedisPass!2026',
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        GOOGLE_OAUTH_CLIENT_ID: 'REPLACE_WITH_GOOGLE_CLIENT_ID',
        GOOGLE_OAUTH_CLIENT_SECRET: 'REPLACE_WITH_GOOGLE_CLIENT_SECRET',
        GOOGLE_OAUTH_REDIRECT_URI: 'https://erp.acme-corp.com/api/auth/google/callback',
      }),
    ).toThrow(/GOOGLE_OAUTH_CLIENT_ID.*GOOGLE_OAUTH_CLIENT_SECRET/);
  });

  it('enforces strong non-placeholder secrets, secure cookies, and strict CORS in production', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'replace-with-dev-jwt-secret-key-000001',
        CORS_ORIGINS: '*',
        COOKIE_SECURE: 'false',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);

    const validProd = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
      REDIS_PASSWORD: 'Str0ngProdRedisPass!2026',
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
      CORS_ORIGINS: 'https://erp.salesflow.example.com',
      COOKIE_SECURE: 'true',
      SWAGGER_ENABLED: 'false',
      LOG_PRETTY: 'false',
      LOG_LEVEL: 'info',
    });

    expect(validProd.NODE_ENV).toBe('production');
    expect(validProd.SWAGGER_ENABLED).toBe(false);
    expect(validProd.COOKIE_SECURE).toBe(true);
  });

  it('rejects dev database defaults, empty Redis passwords, local dev/exposed JWT keys, and enabled Swagger in production', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://salesflow:salesflow_dev@localhost:5432/salesflow_dev',
        JWT_ACCESS_SECRET: 'local-development-access-token-key-mocked-check',
        JWT_REFRESH_SECRET: 'automated-test-suite-refresh-key-mocked-check',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        CORS_ORIGINS: 'https://erp.salesflow.example.com',
      }),
    ).toThrow(/DATABASE_URL.*REDIS_PASSWORD.*JWT_ACCESS_SECRET.*JWT_REFRESH_SECRET/);

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://prod:REPLACE_WITH_STRONG_POSTGRES_PASSWORD@postgres:5432/salesflow',
        REDIS_PASSWORD: 'Str0ngProdRedisPass!2026',
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        CORS_ORIGINS: '   ',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'true',
      }),
    ).toThrow(/DATABASE_URL.*SWAGGER_ENABLED.*CORS_ORIGINS/);
  });

  it('supports rediss:// REDIS_URL in production and rejects malformed REDIS_URL values', () => {
    const parsed = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
      REDIS_URL: 'rediss://default:UpstashStr0ngRedisPass!2026@us1-redis.upstash.io:6379/0',
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
      CORS_ORIGINS: 'https://erp.acme-corp.com',
      COOKIE_SECURE: 'true',
      SWAGGER_ENABLED: 'false',
    });

    expect(parsed.REDIS_URL).toContain('rediss://');

    expect(() =>
      validateEnv({
        ...baseEnv,
        REDIS_URL: 'http://not-redis:6379',
      }),
    ).toThrow(/REDIS_URL/);
  });

  it('applies hardened defaults for Vercel production when boolean flags and web URLs are omitted', () => {
    const parsed = validateEnv({
      ...baseEnv,
      VERCEL: '1',
      NODE_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'erp.acme-corp.com',
      DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
      REDIS_URL: 'rediss://default:UpstashStr0ngRedisPass!2026@us1-redis.upstash.io:6379/0',
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
    });

    expect(parsed.SWAGGER_ENABLED).toBe(false);
    expect(parsed.COOKIE_SECURE).toBe(true);
    expect(parsed.LOG_PRETTY).toBe(false);
    expect(parsed.APP_WEB_URL).toBe('https://erp.acme-corp.com');
    expect(parsed.CORS_ORIGINS).toBe('https://erp.acme-corp.com');
  });
});
