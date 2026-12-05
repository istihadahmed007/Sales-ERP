import { evaluateDeployReadiness } from '../../../../scripts/check-deploy-gate.mjs';

describe('CI/CD Fail-Closed Deployment Gate', () => {
  it('blocks deployment when execution is not explicitly authorized or secrets/targets are absent', () => {
    const emptyGate = evaluateDeployReadiness({});
    expect(emptyGate.ready).toBe(false);
    expect(emptyGate.missingSecrets).toContain('PROD_DEPLOY_HOST');
    expect(emptyGate.missingSecrets).toContain('PROD_DATABASE_URL');
    expect(emptyGate.missingVars).toContain('CONTAINER_REGISTRY');
  });

  it('blocks deployment cleanly when EXECUTE_DEPLOY=true but target SSH host/registry details are omitted', () => {
    const partialGate = evaluateDeployReadiness({
      EXECUTE_DEPLOY: 'true',
      PROD_DATABASE_URL: 'postgresql://u:strongpass123@db:5432/prod',
      PROD_POSTGRES_PASSWORD: 'strongpass123',
      PROD_REDIS_PASSWORD: 'strongredispass123',
      PROD_JWT_ACCESS_SECRET: 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41',
      PROD_JWT_REFRESH_SECRET: 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82',
      PROD_PUBLIC_API_URL: 'https://api.acme-erp.com/api/v1',
      PROD_WEB_URL: 'https://erp.acme-erp.com',
      PROD_CORS_ORIGINS: 'https://erp.acme-erp.com',
      PROD_POSTGRES_USER: 'sf_prod',
      PROD_POSTGRES_DB: 'sf_prod',
    });

    expect(partialGate.ready).toBe(false);
    expect(partialGate.missingSecrets).toEqual([
      'PROD_DEPLOY_HOST',
      'PROD_DEPLOY_USER',
      'PROD_DEPLOY_SSH_KEY',
    ]);
    expect(partialGate.missingVars).toEqual(['CONTAINER_REGISTRY']);
  });

  it('passes only when explicit deploy authorization, secrets, and target variables are all configured', () => {
    const fullGate = evaluateDeployReadiness({
      EXECUTE_DEPLOY: 'true',
      PROD_DATABASE_URL: 'postgresql://u:strongpass123@db:5432/prod',
      PROD_POSTGRES_PASSWORD: 'strongpass123',
      PROD_REDIS_PASSWORD: 'strongredispass123',
      PROD_JWT_ACCESS_SECRET: 'prod-access-94c8e21a6f3d4b70a1c9e5d2f8a36b41',
      PROD_JWT_REFRESH_SECRET: 'prod-refresh-7b2e5a91c3f84d60e2a1b9c7d4f63e82',
      PROD_DEPLOY_HOST: 'erp-prod.internal',
      PROD_DEPLOY_USER: 'deploy',
      PROD_DEPLOY_SSH_KEY: 'ssh-ed25519-key',
      PROD_PUBLIC_API_URL: 'https://api.acme-erp.com/api/v1',
      PROD_WEB_URL: 'https://erp.acme-erp.com',
      PROD_CORS_ORIGINS: 'https://erp.acme-erp.com',
      PROD_POSTGRES_USER: 'sf_prod',
      PROD_POSTGRES_DB: 'sf_prod',
      CONTAINER_REGISTRY: 'ghcr.io/acme/salesflow',
    });

    expect(fullGate.ready).toBe(true);
    expect(fullGate.issues).toEqual([]);
  });
});
