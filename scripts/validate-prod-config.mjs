#!/usr/bin/env node
/**
 * Fail-closed production environment & Docker Compose configuration validator.
 * Prints strictly sanitized pass/fail diagnostics and NEVER prints secret values.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const WEAK_EMERGENCY_CODE_SHA256 = new Set([
  '998bae6a40b82ac12dd182fbb3bd6bbbc49809216aa316afdda461dbb0a8e5df',
  '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4',
  '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',
  '8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918',
  '057ba03d6c44104863dc7361fe4578965d1887360f90a0895882e58a6248fc86',
]);

const FORBIDDEN_SECRET_PATTERNS = [
  'replace_with',
  'change-me',
  'changeme',
  'local-development',
  'automated-test-suite',
  'ci-access-secret',
  'ci-refresh-secret',
  'salesflow_dev',
  'salesflow_ci_',
  'dev-jwt-secret',
  'dev-secret',
  'test-secret',
  '9e4a1b8c7d6f5023',
  '3b7c2f8a1e9d4065',
  '9a7c4e1b8f2d6a03',
  '4f2b8d6e0a1c9e3b',
  'your_web_domain',
  'your_api_domain',
  'example',
  'postgres:postgres',
];

function isStrongProdEmergencyCode(value) {
  if (!value || typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (trimmed.length < 24 || /^\d+$/.test(trimmed)) return false;
  const hash = crypto.createHash('sha256').update(trimmed.toLowerCase(), 'utf8').digest('hex');
  if (WEAK_EMERGENCY_CODE_SHA256.has(hash)) return false;
  if (hasWeakOrPlaceholderSecret(trimmed)) return false;
  const lower = trimmed.toLowerCase();
  if (['password', 'admin', 'qwerty', 'letmein', '1234', '0000', 'default', 'secret'].some((w) => lower.includes(w))) {
    return false;
  }
  return new Set(trimmed).size >= 10;
}

export function hasWeakOrPlaceholderSecret(value) {
  if (!value || typeof value !== 'string') return true;
  const lower = value.trim().toLowerCase();
  return FORBIDDEN_SECRET_PATTERNS.some((pattern) => lower.includes(pattern));
}

export function parseDotEnv(content) {
  const result = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

export function auditComposePrecedence(baseComposeContent, prodComposeContent) {
  const errors = [];
  const forbiddenBaseEnvKeys = [
    'DATABASE_URL',
    'POSTGRES_USER',
    'POSTGRES_PASSWORD',
    'POSTGRES_DB',
    'REDIS_PASSWORD',
    'JWT_ACCESS_SECRET',
    'JWT_REFRESH_SECRET',
    'CORS_ORIGINS',
    'SWAGGER_ENABLED',
    'COOKIE_SECURE',
  ];

  for (const key of forbiddenBaseEnvKeys) {
    const re = new RegExp(`^\\s+${key}:`, 'm');
    if (re.test(baseComposeContent)) {
      errors.push(
        `Base docker-compose.yml defines "${key}" in environment/args, which can override .env.production via Compose precedence`,
      );
    }
  }

  if (/salesflow_dev|local-development-/i.test(baseComposeContent)) {
    errors.push('Base docker-compose.yml contains development credential fallbacks');
  }

  if (!/\.env\.production/.test(prodComposeContent) || !/required:\s*true/.test(prodComposeContent)) {
    errors.push(
      'docker-compose.prod.yml must require ../../.env.production via env_file with required: true',
    );
  }

  return errors;
}

export function validateProductionEnv(env, options = {}) {
  const errors = [];
  const checks = [];

  const recordCheck = (name, ok, summary) => {
    checks.push({ name, ok, summary });
    if (!ok) errors.push(`${name}: ${summary}`);
  };

  recordCheck(
    'NODE_ENV',
    env.NODE_ENV === 'production',
    `expected "production", got "${env.NODE_ENV ?? 'unset'}"`,
  );

  for (const secretKey of ['JWT_ACCESS_SECRET', 'JWT_REFRESH_SECRET']) {
    const val = env[secretKey] ?? '';
    const ok = val.length >= 32 && !hasWeakOrPlaceholderSecret(val);
    recordCheck(
      secretKey,
      ok,
      val.length === 0
        ? 'missing'
        : ok
          ? `configured (${val.length} chars, redacted)`
          : `weak or placeholder value (${val.length} chars, redacted)`,
    );
  }

  if (env.JWT_ACCESS_SECRET && env.JWT_REFRESH_SECRET) {
    recordCheck(
      'JWT_KEY_SEPARATION',
      env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET,
      env.JWT_ACCESS_SECRET !== env.JWT_REFRESH_SECRET
        ? 'distinct signing keys'
        : 'JWT_REFRESH_SECRET must differ from JWT_ACCESS_SECRET',
    );
  }

  const pgUser = (env.POSTGRES_USER ?? '').trim();
  const pgPass = env.POSTGRES_PASSWORD ?? '';
  const pgDb = (env.POSTGRES_DB ?? '').trim();
  const dbUrl = (env.DATABASE_URL ?? '').trim();

  recordCheck(
    'POSTGRES_CREDENTIALS',
    pgUser.length > 0 &&
      pgDb.length > 0 &&
      pgPass.length >= 12 &&
      !hasWeakOrPlaceholderSecret(pgPass),
    pgPass.length >= 12 && !hasWeakOrPlaceholderSecret(pgPass)
      ? `configured for user="${pgUser}" db="${pgDb}" (password redacted)`
      : 'missing, short (<12 chars), dev, or placeholder POSTGRES_PASSWORD/USER/DB',
  );

  let parsedDbUrl = null;
  try {
    parsedDbUrl = new URL(dbUrl);
  } catch {
    parsedDbUrl = null;
  }

  const dbUrlValid =
    Boolean(parsedDbUrl) &&
    ['postgres:', 'postgresql:'].includes(parsedDbUrl.protocol) &&
    !hasWeakOrPlaceholderSecret(dbUrl) &&
    decodeURIComponent(parsedDbUrl.password || '').length >= 12;

  recordCheck(
    'DATABASE_URL',
    dbUrlValid,
    dbUrlValid
      ? `valid ${parsedDbUrl.protocol}//${parsedDbUrl.hostname}:${parsedDbUrl.port || '5432'}/${parsedDbUrl.pathname.replace(/^\//, '')} (credentials redacted)`
      : 'missing, invalid URL, weak password, or contains dev/placeholder secret',
  );

  if (parsedDbUrl && parsedDbUrl.hostname === 'postgres') {
    const urlUser = decodeURIComponent(parsedDbUrl.username || '');
    const urlPass = decodeURIComponent(parsedDbUrl.password || '');
    const urlDb = parsedDbUrl.pathname.replace(/^\//, '');
    const consistent = urlUser === pgUser && urlPass === pgPass && urlDb === pgDb;
    recordCheck(
      'POSTGRES_URL_CONSISTENCY',
      consistent,
      consistent
        ? 'matches POSTGRES_USER/POSTGRES_PASSWORD/POSTGRES_DB'
        : 'DATABASE_URL does not match POSTGRES_USER/POSTGRES_PASSWORD/POSTGRES_DB for Compose postgres service',
    );
  }

  let redisPass = env.REDIS_PASSWORD ?? '';
  if (!redisPass && env.REDIS_URL) {
    try {
      redisPass = decodeURIComponent(new URL(env.REDIS_URL).password || '');
    } catch {
      redisPass = '';
    }
  }
  const redisOk = redisPass.length >= 12 && !hasWeakOrPlaceholderSecret(redisPass);
  recordCheck(
    'REDIS_PASSWORD',
    redisOk,
    redisOk
      ? `configured (${redisPass.length} chars, redacted)`
      : 'missing, short (<12 chars), or placeholder REDIS_PASSWORD',
  );

  recordCheck(
    'RLS_ENABLED',
    (env.RLS_ENABLED ?? '').toLowerCase() === 'true',
    `must be "true" (got "${env.RLS_ENABLED ?? 'unset'}")`,
  );
  recordCheck(
    'SWAGGER_ENABLED',
    (env.SWAGGER_ENABLED ?? '').toLowerCase() === 'false',
    `must be "false" (got "${env.SWAGGER_ENABLED ?? 'unset'}")`,
  );
  recordCheck(
    'COOKIE_SECURE',
    (env.COOKIE_SECURE ?? '').toLowerCase() === 'true',
    `must be "true" (got "${env.COOKIE_SECURE ?? 'unset'}")`,
  );
  recordCheck(
    'LOG_PRETTY',
    (env.LOG_PRETTY ?? '').toLowerCase() === 'false',
    `must be "false" (got "${env.LOG_PRETTY ?? 'unset'}")`,
  );

  const cors = (env.CORS_ORIGINS ?? '').trim();
  const corsOrigins = cors.split(',').map((s) => s.trim()).filter(Boolean);
  const corsOk =
    corsOrigins.length > 0 &&
    !corsOrigins.includes('*') &&
    corsOrigins.every((o) => {
      if (o.endsWith('/')) return false;
      try {
        const parsedOrigin = new URL(o);
        return (
          parsedOrigin.protocol === 'https:' &&
          parsedOrigin.origin === o &&
          !o.includes('localhost') &&
          !o.includes('127.0.0.1') &&
          !o.toLowerCase().includes('.example.') &&
          !o.toLowerCase().includes('your_web_domain')
        );
      } catch {
        return false;
      }
    });
  recordCheck(
    'CORS_ORIGINS',
    corsOk,
    corsOk
      ? `${corsOrigins.length} strict HTTPS origin(s) configured`
      : 'must list explicit non-localhost HTTPS production origins without trailing slashes (no *, no .example.)',
  );

  for (const urlKey of ['APP_WEB_URL', 'NEXT_PUBLIC_API_URL']) {
    const val = (env[urlKey] ?? '').trim();
    const ok =
      val.startsWith('https://') &&
      !val.endsWith('/') &&
      !val.includes('localhost') &&
      !val.includes('127.0.0.1') &&
      !val.toLowerCase().includes('.example.') &&
      !val.toLowerCase().includes('your_web_domain') &&
      !val.toLowerCase().includes('your_api_domain');
    recordCheck(
      urlKey,
      ok,
      ok ? val : `must be an explicit HTTPS non-example production URL without trailing slash (got "${val || 'unset'}")`,
    );
  }

  const appWebUrlVal = (env.APP_WEB_URL ?? '').trim();
  if (corsOk && appWebUrlVal.startsWith('https://')) {
    try {
      const webOrigin = new URL(appWebUrlVal).origin;
      const matchesCors = corsOrigins.includes(webOrigin);
      recordCheck(
        'CORS_APP_WEB_ORIGIN',
        matchesCors,
        matchesCors
          ? `CORS_ORIGINS includes exact APP_WEB_URL origin (${webOrigin})`
          : `CORS_ORIGINS must include exact APP_WEB_URL origin (${webOrigin}) without trailing slash`,
      );
    } catch {
      // Handled above
    }
  }

  const googleId = (env.GOOGLE_OAUTH_CLIENT_ID ?? '').trim();
  const googleSecret = (env.GOOGLE_OAUTH_CLIENT_SECRET ?? '').trim();
  const googleRedirect = (env.GOOGLE_OAUTH_REDIRECT_URI ?? '').trim();
  const googleConfiguredCount = [googleId, googleSecret, googleRedirect].filter(Boolean).length;
  if (googleConfiguredCount === 0) {
    recordCheck('GOOGLE_OAUTH', true, 'disabled (optional; all three variables unset)');
  } else if (googleConfiguredCount !== 3) {
    recordCheck(
      'GOOGLE_OAUTH',
      false,
      'must configure GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI together',
    );
  } else {
    const googleCredsOk =
      !hasWeakOrPlaceholderSecret(googleId) && !hasWeakOrPlaceholderSecret(googleSecret);
    let googleRedirectOk = false;
    try {
      const parsedRedirect = new URL(googleRedirect);
      const expectedWebOrigin = appWebUrlVal.startsWith('https://')
        ? new URL(appWebUrlVal).origin
        : null;
      googleRedirectOk =
        parsedRedirect.protocol === 'https:' &&
        parsedRedirect.pathname === '/api/auth/google/callback' &&
        !parsedRedirect.search &&
        !parsedRedirect.hash &&
        (!expectedWebOrigin || parsedRedirect.origin === expectedWebOrigin) &&
        !googleRedirect.includes('localhost') &&
        !googleRedirect.includes('127.0.0.1') &&
        !googleRedirect.toLowerCase().includes('.example.') &&
        !googleRedirect.toLowerCase().includes('your_web_domain');
    } catch {
      googleRedirectOk = false;
    }
    recordCheck(
      'GOOGLE_OAUTH',
      googleCredsOk && googleRedirectOk,
      googleCredsOk && googleRedirectOk
        ? `configured with web callback (${googleRedirect})`
        : 'must use real Google OAuth credentials and exact HTTPS web callback (/api/auth/google/callback)',
    );
  }

  const emergencyEnabled = (env.EMERGENCY_ACCESS_ENABLED ?? 'false').trim().toLowerCase() === 'true';
  const emergencyCode = (env.EMERGENCY_ACCESS_CODE ?? '').trim();
  if (!emergencyEnabled) {
    const codeSafeWhenDisabled = emergencyCode.length === 0 || isStrongProdEmergencyCode(emergencyCode);
    recordCheck(
      'EMERGENCY_ACCESS',
      codeSafeWhenDisabled,
      codeSafeWhenDisabled
        ? 'disabled (EMERGENCY_ACCESS_ENABLED=false)'
        : 'EMERGENCY_ACCESS_CODE must be empty or strong even when disabled',
    );
  } else {
    const strongEmergency = isStrongProdEmergencyCode(emergencyCode);
    recordCheck(
      'EMERGENCY_ACCESS',
      strongEmergency,
      strongEmergency
        ? 'enabled with strong high-entropy EMERGENCY_ACCESS_CODE (redacted)'
        : 'EMERGENCY_ACCESS_ENABLED=true requires a strong random >=24-char EMERGENCY_ACCESS_CODE',
    );
  }

  const demoAuthEnabled = (env.DEMO_AUTH_ENABLED ?? 'false').trim().toLowerCase() === 'true';
  recordCheck(
    'DEMO_AUTH',
    !demoAuthEnabled,
    demoAuthEnabled
      ? 'DEMO_AUTH_ENABLED=true is forbidden in production'
      : 'disabled (DEMO_AUTH_ENABLED=false)',
  );

  if (options.baseComposeContent !== undefined && options.prodComposeContent !== undefined) {
    const composeErrs = auditComposePrecedence(
      options.baseComposeContent,
      options.prodComposeContent,
    );
    recordCheck(
      'COMPOSE_PRECEDENCE',
      composeErrs.length === 0,
      composeErrs.length === 0
        ? 'base docker-compose.yml cannot shadow .env.production secrets'
        : composeErrs.join('; '),
    );
  }

  return {
    valid: errors.length === 0,
    checks,
    errors,
  };
}

function parseCliArgs(argv) {
  const opts = {
    envFile: path.resolve('.env.production'),
    verifyDockerCompose: false,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--env-file' && argv[i + 1]) opts.envFile = path.resolve(argv[++i]);
    if (argv[i] === '--verify-docker-compose') opts.verifyDockerCompose = true;
  }
  return opts;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain || process.argv[1]?.endsWith('validate-prod-config.mjs')) {
  const opts = parseCliArgs(process.argv.slice(2));
  const baseComposePath = path.resolve('infra/docker/docker-compose.yml');
  const prodComposePath = path.resolve('infra/docker/docker-compose.prod.yml');

  if (!fs.existsSync(opts.envFile)) {
    console.error(`[FAIL] Production env file not found: ${opts.envFile}`);
    process.exit(1);
  }

  const env = parseDotEnv(fs.readFileSync(opts.envFile, 'utf8'));
  const baseComposeContent = fs.existsSync(baseComposePath)
    ? fs.readFileSync(baseComposePath, 'utf8')
    : '';
  const prodComposeContent = fs.existsSync(prodComposePath)
    ? fs.readFileSync(prodComposePath, 'utf8')
    : '';

  const report = validateProductionEnv(env, {
    baseComposeContent,
    prodComposeContent,
  });

  console.log('=== SalesFlow ERP Production Config Status (Sanitized) ===');
  for (const item of report.checks) {
    console.log(`${item.ok ? '[PASS]' : '[FAIL]'} ${item.name}: ${item.summary}`);
  }

  if (opts.verifyDockerCompose) {
    const composeCheck = spawnSync(
      'docker',
      [
        'compose',
        '--env-file',
        opts.envFile,
        '-f',
        baseComposePath,
        '-f',
        prodComposePath,
        'config',
        '--quiet',
      ],
      { encoding: 'utf8' },
    );
    if (composeCheck.error) {
      console.error(`[FAIL] docker compose verification unavailable: ${composeCheck.error.message}`);
      process.exit(1);
    }
    if (composeCheck.status !== 0) {
      console.error('[FAIL] docker compose config rejected production setup');
      process.exit(1);
    }
    console.log('[PASS] DOCKER_COMPOSE_CONFIG: resolved cleanly without missing required vars');
  }

  if (!report.valid) {
    console.error(`Validation failed with ${report.errors.length} issue(s).`);
    process.exit(1);
  }

  console.log('Production configuration validation succeeded.');
}
