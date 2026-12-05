import { validateEnv } from './env.schema';

describe('validateEnv', () => {
  const baseEnv = {
    NODE_ENV: 'development',
    DATABASE_URL: 'postgresql://salesflow:salesflow_dev@localhost:5432/salesflow_dev',
    REDIS_HOST: 'localhost',
    REDIS_PORT: '6379',
    JWT_ACCESS_SECRET: 'local-development-access-token-key-9e4a1b8c7d6f5023',
    JWT_REFRESH_SECRET: 'local-development-refresh-token-key-3b7c2f8a1e9d4065',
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

    const configured = validateEnv({
      ...baseEnv,
      GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
      GOOGLE_OAUTH_REDIRECT_URI: 'http://localhost:3000/api/auth/google/callback',
    });
    expect(configured.GOOGLE_OAUTH_CLIENT_ID).toBe('client-id.apps.googleusercontent.com');
  });

  it('requires HTTPS for Google OAuth redirect URI in production', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
        GOOGLE_OAUTH_CLIENT_ID: 'client-id.apps.googleusercontent.com',
        GOOGLE_OAUTH_CLIENT_SECRET: 'client-secret',
        GOOGLE_OAUTH_REDIRECT_URI: 'http://erp.example.com/api/auth/google/callback',
      }),
    ).toThrow(/GOOGLE_OAUTH_REDIRECT_URI/);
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
      JWT_ACCESS_SECRET: '9a7c4e1b8f2d6a035c9e1b7d4a2f8e60c3b5a7d9e1f20486',
      JWT_REFRESH_SECRET: '4f2b8d6e0a1c9e3b7d5f1a2c8e4b6d09f3a7c5e1b9d20468',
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

  it('rejects dev database defaults, empty Redis passwords, local dev JWT keys, and enabled Swagger in production', () => {
    expect(() =>
      validateEnv({
        ...baseEnv,
        NODE_ENV: 'production',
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
        JWT_ACCESS_SECRET: '9a7c4e1b8f2d6a035c9e1b7d4a2f8e60c3b5a7d9e1f20486',
        JWT_REFRESH_SECRET: '4f2b8d6e0a1c9e3b7d5f1a2c8e4b6d09f3a7c5e1b9d20468',
        CORS_ORIGINS: 'https://erp.salesflow.example.com',
        COOKIE_SECURE: 'true',
        SWAGGER_ENABLED: 'true',
      }),
    ).toThrow(/DATABASE_URL.*SWAGGER_ENABLED/);
  });
});
