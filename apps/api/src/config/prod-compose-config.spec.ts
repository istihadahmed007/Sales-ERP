import fs from 'node:fs';
import path from 'node:path';
import {
  auditComposePrecedence,
  parseDotEnv,
  validateProductionEnv,
} from '../../../../scripts/validate-prod-config.mjs';

describe('Production Docker & Environment Validation', () => {
  const repoRoot = path.resolve(__dirname, '../../../..');
  const baseComposePath = path.join(repoRoot, 'infra/docker/docker-compose.yml');
  const prodComposePath = path.join(repoRoot, 'infra/docker/docker-compose.prod.yml');

  it('prevents base docker-compose.yml from shadowing .env.production with dev fallbacks', () => {
    const baseCompose = fs.readFileSync(baseComposePath, 'utf8');
    const prodCompose = fs.readFileSync(prodComposePath, 'utf8');
    const errors = auditComposePrecedence(baseCompose, prodCompose);
    expect(errors).toEqual([]);
  });

  it('rejects .env.production.example and dev credentials with fail-closed sanitized diagnostics', () => {
    const examplePath = path.join(repoRoot, '.env.production.example');
    const exampleEnv = parseDotEnv(fs.readFileSync(examplePath, 'utf8'));
    const report = validateProductionEnv(exampleEnv, {
      baseComposeContent: fs.readFileSync(baseComposePath, 'utf8'),
      prodComposeContent: fs.readFileSync(prodComposePath, 'utf8'),
    });

    expect(report.valid).toBe(false);
    expect(report.errors.length).toBeGreaterThanOrEqual(5);
    const rendered = report.checks.map((c) => `${c.name}:${c.summary}`).join('\n');
    expect(rendered).not.toContain('REPLACE_WITH_STRONG_POSTGRES_PASSWORD');
    expect(rendered).not.toContain('REPLACE_WITH_AT_LEAST_32_CHAR_RANDOM_ACCESS_SECRET');
  });

  it('accepts strong unique production credentials without leaking secrets in summaries', () => {
    const accessSecret = 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41';
    const refreshSecret = 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82';
    const pgPass = 'Pr0dPg$ecret!9821';
    const redisPass = 'Pr0dRedis$ecret!7410';

    const validEnv = {
      NODE_ENV: 'production',
      POSTGRES_USER: 'sf_prod_svc',
      POSTGRES_PASSWORD: pgPass,
      POSTGRES_DB: 'salesflow_prod_db',
      DATABASE_URL: `postgresql://sf_prod_svc:${encodeURIComponent(pgPass)}@postgres:5432/salesflow_prod_db?schema=public`,
      REDIS_PASSWORD: redisPass,
      JWT_ACCESS_SECRET: accessSecret,
      JWT_REFRESH_SECRET: refreshSecret,
      RLS_ENABLED: 'true',
      SWAGGER_ENABLED: 'false',
      COOKIE_SECURE: 'true',
      LOG_PRETTY: 'false',
      CORS_ORIGINS: 'https://erp.acme-corp.com',
      APP_WEB_URL: 'https://erp.acme-corp.com',
      NEXT_PUBLIC_API_URL: 'https://api.acme-corp.com/api/v1',
    };

    const report = validateProductionEnv(validEnv, {
      baseComposeContent: fs.readFileSync(baseComposePath, 'utf8'),
      prodComposeContent: fs.readFileSync(prodComposePath, 'utf8'),
    });

    expect(report.valid).toBe(true);
    expect(report.errors).toEqual([]);
    const rendered = JSON.stringify(report);
    expect(rendered).not.toContain(accessSecret);
    expect(rendered).not.toContain(refreshSecret);
    expect(rendered).not.toContain(pgPass);
    expect(rendered).not.toContain(redisPass);
  });

  it('detects POSTGRES_PASSWORD mismatch against Compose postgres DATABASE_URL', () => {
    const report = validateProductionEnv({
      NODE_ENV: 'production',
      POSTGRES_USER: 'sf_prod_svc',
      POSTGRES_PASSWORD: 'Pr0dPg$ecret!9821',
      POSTGRES_DB: 'salesflow_prod_db',
      DATABASE_URL: 'postgresql://sf_prod_svc:DifferentPass123!@postgres:5432/salesflow_prod_db',
      REDIS_PASSWORD: 'Pr0dRedis$ecret!7410',
      JWT_ACCESS_SECRET: 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41',
      JWT_REFRESH_SECRET: 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82',
      RLS_ENABLED: 'true',
      SWAGGER_ENABLED: 'false',
      COOKIE_SECURE: 'true',
      LOG_PRETTY: 'false',
      CORS_ORIGINS: 'https://erp.acme-corp.com',
      APP_WEB_URL: 'https://erp.acme-corp.com',
      NEXT_PUBLIC_API_URL: 'https://api.acme-corp.com/api/v1',
    });

    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.includes('POSTGRES_URL_CONSISTENCY'))).toBe(true);
  });

  it('validates partial or insecure production Google OAuth configuration cleanly', () => {
    const partial = validateProductionEnv({
      NODE_ENV: 'production',
      POSTGRES_USER: 'sf_prod_svc',
      POSTGRES_PASSWORD: 'Pr0dPg$ecret!9821',
      POSTGRES_DB: 'salesflow_prod_db',
      DATABASE_URL: 'postgresql://sf_prod_svc:Pr0dPg$ecret!9821@postgres:5432/salesflow_prod_db',
      REDIS_PASSWORD: 'Pr0dRedis$ecret!7410',
      JWT_ACCESS_SECRET: 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41',
      JWT_REFRESH_SECRET: 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82',
      RLS_ENABLED: 'true',
      SWAGGER_ENABLED: 'false',
      COOKIE_SECURE: 'true',
      LOG_PRETTY: 'false',
      CORS_ORIGINS: 'https://erp.acme-corp.com',
      APP_WEB_URL: 'https://erp.acme-corp.com',
      NEXT_PUBLIC_API_URL: 'https://api.acme-corp.com/api/v1',
      GOOGLE_OAUTH_CLIENT_ID: '123456.apps.googleusercontent.com',
    });

    expect(partial.valid).toBe(false);
    expect(partial.errors.some((e) => e.includes('GOOGLE_OAUTH'))).toBe(true);

    const apiCallbackReport = validateProductionEnv({
      NODE_ENV: 'production',
      POSTGRES_USER: 'sf_prod_svc',
      POSTGRES_PASSWORD: 'Pr0dPg$ecret!9821',
      POSTGRES_DB: 'salesflow_prod_db',
      DATABASE_URL: 'postgresql://sf_prod_svc:Pr0dPg$ecret!9821@postgres:5432/salesflow_prod_db',
      REDIS_PASSWORD: 'Pr0dRedis$ecret!7410',
      JWT_ACCESS_SECRET: 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41',
      JWT_REFRESH_SECRET: 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82',
      RLS_ENABLED: 'true',
      SWAGGER_ENABLED: 'false',
      COOKIE_SECURE: 'true',
      LOG_PRETTY: 'false',
      CORS_ORIGINS: 'https://erp.acme-corp.com/',
      APP_WEB_URL: 'https://erp.acme-corp.com',
      NEXT_PUBLIC_API_URL: 'https://api.acme-corp.com/api/v1',
      GOOGLE_OAUTH_CLIENT_ID: '123456.apps.googleusercontent.com',
      GOOGLE_OAUTH_CLIENT_SECRET: 'real-client-secret-value-xyz',
      GOOGLE_OAUTH_REDIRECT_URI: 'https://api.acme-corp.com/api/v1/auth/oauth/google/callback',
      EMERGENCY_ACCESS_ENABLED: 'true',
      EMERGENCY_ACCESS_CODE: String.fromCharCode(49, 49, 54, 51),
    });

    expect(apiCallbackReport.valid).toBe(false);
    expect(apiCallbackReport.errors.some((e) => e.includes('CORS_ORIGINS'))).toBe(true);
    expect(apiCallbackReport.errors.some((e) => e.includes('GOOGLE_OAUTH'))).toBe(true);
    expect(apiCallbackReport.errors.some((e) => e.includes('EMERGENCY_ACCESS'))).toBe(true);
  });

  it('rejects DEMO_AUTH_ENABLED=true in production configuration validation', () => {
    const report = validateProductionEnv({
      NODE_ENV: 'production',
      POSTGRES_USER: 'sf_prod_svc',
      POSTGRES_PASSWORD: 'Pr0dPg$ecret!9821',
      POSTGRES_DB: 'salesflow_prod_db',
      DATABASE_URL: 'postgresql://sf_prod_svc:Pr0dPg$ecret!9821@postgres:5432/salesflow_prod_db',
      REDIS_PASSWORD: 'Pr0dRedis$ecret!7410',
      JWT_ACCESS_SECRET: 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41',
      JWT_REFRESH_SECRET: 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82',
      RLS_ENABLED: 'true',
      SWAGGER_ENABLED: 'false',
      COOKIE_SECURE: 'true',
      LOG_PRETTY: 'false',
      CORS_ORIGINS: 'https://erp.acme-corp.com',
      APP_WEB_URL: 'https://erp.acme-corp.com',
      NEXT_PUBLIC_API_URL: 'https://api.acme-corp.com/api/v1',
      DEMO_AUTH_ENABLED: 'true',
    });

    expect(report.valid).toBe(false);
    expect(report.errors.some((e) => e.includes('DEMO_AUTH'))).toBe(true);
  });
});
