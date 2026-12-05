#!/usr/bin/env node
/**
 * Fail-closed deployment readiness gate.
 * Verifies every required deployment target, container registry, SSH credential,
 * and production secret is provided before allowing any rollout step to run.
 * NEVER succeeds as a no-op and NEVER prints secret values.
 */

export function evaluateDeployReadiness(env) {
  const requiredSecrets = [
    'PROD_DATABASE_URL',
    'PROD_POSTGRES_PASSWORD',
    'PROD_REDIS_PASSWORD',
    'PROD_JWT_ACCESS_SECRET',
    'PROD_JWT_REFRESH_SECRET',
    'PROD_DEPLOY_HOST',
    'PROD_DEPLOY_USER',
    'PROD_DEPLOY_SSH_KEY',
  ];

  const requiredVars = [
    'PROD_PUBLIC_API_URL',
    'PROD_WEB_URL',
    'PROD_CORS_ORIGINS',
    'PROD_POSTGRES_USER',
    'PROD_POSTGRES_DB',
    'CONTAINER_REGISTRY',
  ];

  const missingSecrets = requiredSecrets.filter((k) => !env[k] || String(env[k]).trim() === '');
  const missingVars = requiredVars.filter((k) => !env[k] || String(env[k]).trim() === '');

  const issues = [];
  if (env.EXECUTE_DEPLOY !== 'true') {
    issues.push('EXECUTE_DEPLOY must be explicitly "true" to authorize rollout.');
  }
  if (missingSecrets.length > 0) {
    issues.push(`Missing required deployment secrets: ${missingSecrets.join(', ')}`);
  }
  if (missingVars.length > 0) {
    issues.push(`Missing required deployment variables: ${missingVars.join(', ')}`);
  }

  return {
    ready: issues.length === 0,
    missingSecrets,
    missingVars,
    issues,
  };
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain || process.argv[1]?.endsWith('check-deploy-gate.mjs')) {
  const result = evaluateDeployReadiness(process.env);
  console.log('=== SalesFlow ERP Deployment Gate Check ===');
  console.log(`Environment: ${process.env.DEPLOY_ENVIRONMENT || 'unspecified'}`);
  console.log(`Missing secrets count: ${result.missingSecrets.length}`);
  console.log(`Missing variables count: ${result.missingVars.length}`);
  if (!result.ready) {
    for (const issue of result.issues) {
      console.error(`[BLOCKED] ${issue}`);
    }
    console.error('Deployment blocked cleanly (fail-closed): no rollout executed.');
    process.exit(1);
  }
  console.log('[PASS] All required deployment target inputs and secrets are present.');
}
