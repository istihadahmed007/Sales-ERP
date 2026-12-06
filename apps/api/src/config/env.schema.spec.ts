import crypto from 'node:crypto';
import {
  evaluateDemoAuthConfig,
  evaluateEmergencyAccessConfig,
  isStrongEmergencyAccessCode,
  validateEnv,
} from './env.schema';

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

    // Infers APP_WEB_URL from GOOGLE_OAUTH_REDIRECT_URI and includes VERCEL_URL in CORS_ORIGINS
    const multiOriginParsed = validateEnv({
      ...baseEnv,
      VERCEL: '1',
      NODE_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'salesflow-prod.vercel.app',
      VERCEL_URL: 'salesflow-preview-123.vercel.app',
      DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
      KV_URL: 'rediss://default:UpstashStr0ngRedisPass!2026@us1-redis.upstash.io:6379/0',
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
      GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'real-oauth-client-secret-value',
      GOOGLE_OAUTH_REDIRECT_URI: 'https://erp.acme-corp.com/api/auth/google/callback',
    });

    expect(multiOriginParsed.APP_WEB_URL).toBe('https://erp.acme-corp.com');
    expect(multiOriginParsed.REDIS_URL).toContain('rediss://');
    expect(multiOriginParsed.CORS_ORIGINS.split(',')).toEqual([
      'https://erp.acme-corp.com',
      'https://salesflow-prod.vercel.app',
      'https://salesflow-preview-123.vercel.app',
    ]);

    // Derives GOOGLE_OAUTH_REDIRECT_URI from APP_WEB_URL in Vercel production when omitted
    const derivedOAuth = validateEnv({
      ...baseEnv,
      VERCEL: '1',
      NODE_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'erp.acme-corp.com',
      DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
      REDIS_URL: 'rediss://default:UpstashStr0ngRedisPass!2026@us1-redis.upstash.io:6379/0',
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
      GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'real-oauth-client-secret-value',
    });
    expect(derivedOAuth.GOOGLE_OAUTH_REDIRECT_URI).toBe(
      'https://erp.acme-corp.com/api/auth/google/callback',
    );
    expect(derivedOAuth.WORKER_ENABLED).toBe(false);

    // Allows Vercel serverless boot with POSTGRES_URL fallback before Redis is connected, while still validating Redis when provided
    const vercelMinimal = validateEnv({
      ...baseEnv,
      DATABASE_URL: '',
      POSTGRES_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
      REDIS_HOST: 'localhost',
      REDIS_PASSWORD: '',
      REDIS_URL: '',
      VERCEL: '1',
      NODE_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'erp.acme-corp.com',
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
    });
    expect(vercelMinimal.DATABASE_URL).toContain('postgresql://sf_prod_user');
    expect(vercelMinimal.WORKER_ENABLED).toBe(false);
    expect(vercelMinimal.COOKIE_SECURE).toBe(true);

    expect(() =>
      validateEnv({
        ...baseEnv,
        VERCEL: '1',
        NODE_ENV: 'production',
        VERCEL_PROJECT_PRODUCTION_URL: 'erp.acme-corp.com',
        DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
        REDIS_URL: 'redis://default:short@redis.example.com:6379',
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
      }),
    ).toThrow(/REDIS_PASSWORD/);
  });

  it('rejects API callback paths for GOOGLE_OAUTH_REDIRECT_URI and trailing slashes in CORS_ORIGINS', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod',
        REDIS_PASSWORD: 'Str0ngProdRedisPass!2026',
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        APP_WEB_URL: 'https://erp.acme-corp.com',
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
        GOOGLE_OAUTH_CLIENT_SECRET: 'real-oauth-client-secret-value',
        GOOGLE_OAUTH_REDIRECT_URI: 'https://api.acme-corp.com/api/v1/auth/oauth/google/callback',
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
        APP_WEB_URL: 'https://erp.acme-corp.com',
        CORS_ORIGINS: 'https://erp.acme-corp.com/',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
      }),
    ).toThrow(/CORS_ORIGINS/);
  });

  it('defaults EMERGENCY_ACCESS_ENABLED to false and auto-disables weak codes in production', () => {
    const devParsed = validateEnv(baseEnv);
    expect(devParsed.EMERGENCY_ACCESS_ENABLED).toBe(false);
    expect(devParsed.EMERGENCY_ACCESS_CODE).toBe('');

    const devCode = String.fromCharCode(49, 49, 54, 51);
    expect(isStrongEmergencyAccessCode(devCode)).toBe(false);
    expect(isStrongEmergencyAccessCode('1234')).toBe(false);
    expect(isStrongEmergencyAccessCode('password')).toBe(false);
    expect(isStrongEmergencyAccessCode('admin')).toBe(false);
    expect(isStrongEmergencyAccessCode('changeme')).toBe(false);

    const strongRandom = crypto.randomBytes(24).toString('hex');
    expect(isStrongEmergencyAccessCode(strongRandom)).toBe(true);

    expect(
      evaluateEmergencyAccessConfig({
        enabled: true,
        code: devCode,
        isProduction: true,
      }).enabled,
    ).toBe(false);

    expect(
      evaluateEmergencyAccessConfig({
        enabled: true,
        code: devCode,
        isProduction: false,
      }).enabled,
    ).toBe(true);

    expect(
      evaluateEmergencyAccessConfig({
        enabled: true,
        code: strongRandom,
        isProduction: true,
      }).enabled,
    ).toBe(true);

    expect(
      evaluateEmergencyAccessConfig({
        enabled: true,
        code: strongRandom,
        expiresAt: new Date(Date.now() - 60_000).toISOString(),
        isProduction: true,
      }),
    ).toMatchObject({ enabled: false, reasonCode: 'emergency_access_expired' });
  });

  it('rejects weak or reused PLATFORM_ADMIN_BOOTSTRAP_SECRET in production', () => {
    const prodDb = 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod';
    const prodRedis = 'Str0ngProdRedisPass!2026';

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: prodDb,
        REDIS_PASSWORD: prodRedis,
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        APP_WEB_URL: 'https://erp.acme-corp.com',
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        PLATFORM_ADMIN_BOOTSTRAP_SECRET: 'weak-password-example-secret',
      }),
    ).toThrow(/PLATFORM_ADMIN_BOOTSTRAP_SECRET/);

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: prodDb,
        REDIS_PASSWORD: prodRedis,
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        APP_WEB_URL: 'https://erp.acme-corp.com',
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        PLATFORM_ADMIN_BOOTSTRAP_SECRET: prodAccess,
      }),
    ).toThrow(/PLATFORM_ADMIN_BOOTSTRAP_SECRET/);

    const strongBootstrap = '9X!mQ7#pL2@wV8$kR4%nT6^yB3&zH5*dC';
    const valid = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      DATABASE_URL: prodDb,
      REDIS_PASSWORD: prodRedis,
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
      APP_WEB_URL: 'https://erp.acme-corp.com',
      CORS_ORIGINS: 'https://erp.acme-corp.com',
      COOKIE_SECURE: 'true',
      SWAGGER_ENABLED: 'false',
      PLATFORM_ADMIN_BOOTSTRAP_SECRET: strongBootstrap,
    });
    expect(valid.PLATFORM_ADMIN_BOOTSTRAP_SECRET).toBe(strongBootstrap);
  });

  it('enforces demo auth gate: allowed only with DEMO_AUTH_ENABLED=true in Vercel Preview or local dev/test', () => {
    expect(
      evaluateDemoAuthConfig({ enabled: false, nodeEnv: 'development' }),
    ).toEqual({ enabled: false, environment: 'disabled', reasonCode: 'demo_auth_disabled' });

    expect(
      evaluateDemoAuthConfig({ enabled: true, nodeEnv: 'development' }),
    ).toEqual({ enabled: true, environment: 'local-development', reasonCode: 'ok' });

    expect(
      evaluateDemoAuthConfig({ enabled: true, nodeEnv: 'test' }),
    ).toEqual({ enabled: true, environment: 'test', reasonCode: 'ok' });

    expect(
      evaluateDemoAuthConfig({
        enabled: true,
        nodeEnv: 'production',
        vercel: '1',
        vercelEnv: 'preview',
      }),
    ).toEqual({ enabled: true, environment: 'vercel-preview', reasonCode: 'ok' });

    expect(
      evaluateDemoAuthConfig({
        enabled: true,
        nodeEnv: 'production',
        vercel: '1',
        vercelEnv: 'production',
      }),
    ).toEqual({
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_blocked_in_production',
    });

    expect(
      evaluateDemoAuthConfig({ enabled: true, nodeEnv: 'production' }),
    ).toEqual({
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_blocked_in_production',
    });

    const prodDb = 'postgresql://sf_prod_user:Str0ngProdDbPass!2026@db.internal:5432/salesflow_prod';
    const prodRedis = 'Str0ngProdRedisPass!2026';

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        DATABASE_URL: prodDb,
        REDIS_PASSWORD: prodRedis,
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        APP_WEB_URL: 'https://erp.acme-corp.com',
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        DEMO_AUTH_ENABLED: 'true',
      }),
    ).toThrow(/DEMO_AUTH_ENABLED/);

    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        VERCEL: '1',
        VERCEL_ENV: 'production',
        VERCEL_URL: 'erp.acme-corp.com',
        DATABASE_URL: prodDb,
        REDIS_PASSWORD: prodRedis,
        JWT_ACCESS_SECRET: prodAccess,
        JWT_REFRESH_SECRET: prodRefresh,
        APP_WEB_URL: 'https://erp.acme-corp.com',
        CORS_ORIGINS: 'https://erp.acme-corp.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'false',
        DEMO_AUTH_ENABLED: 'true',
      }),
    ).toThrow(/DEMO_AUTH_ENABLED/);

    const previewParsed = validateEnv({
      ...baseEnv,
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
      VERCEL_URL: 'sales-erp-git-demo.vercel.app',
      DATABASE_URL: prodDb,
      REDIS_PASSWORD: prodRedis,
      JWT_ACCESS_SECRET: prodAccess,
      JWT_REFRESH_SECRET: prodRefresh,
      COOKIE_SECURE: 'true',
      SWAGGER_ENABLED: 'false',
      DEMO_AUTH_ENABLED: 'true',
    });
    expect(previewParsed.DEMO_AUTH_ENABLED).toBe(true);
    expect(previewParsed.VERCEL_ENV).toBe('preview');
  });
});
