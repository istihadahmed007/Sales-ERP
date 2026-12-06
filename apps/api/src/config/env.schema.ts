import crypto from 'node:crypto';
import { z } from 'zod';
import { API_CONSTANTS, APP_ENVIRONMENTS } from '@salesflow/shared';

const WEAK_EMERGENCY_CODE_SHA256 = new Set<string>([
  '998bae6a40b82ac12dd182fbb3bd6bbbc49809216aa316afdda461dbb0a8e5df',
  '03ac674216f3e15c761ee1a5e255f067953623c8b388b4459e13f978d7c846f4',
  '5e884898da28047151d0e56f8dc6292773603d0d6aabbdd62a11ef721d1542d8',
  '8c6976e5b5410415bde908bd4dee15dfb167a9c873fc4bb8a81f6f2ab448a918',
  '057ba03d6c44104863dc7361fe4578965d1887360f90a0895882e58a6248fc86',
]);

const WEAK_EMERGENCY_PATTERNS = [
  'password',
  'admin',
  'changeme',
  'change-me',
  'replace_with',
  'example',
  'default',
  'qwerty',
  'letmein',
  '1234',
  '0000',
  'secret',
];

export function isStrongEmergencyAccessCode(rawCode: string | undefined | null): boolean {
  if (!rawCode || typeof rawCode !== 'string') return false;
  const trimmed = rawCode.trim();
  if (trimmed.length < 24) return false;
  if (/^\d+$/.test(trimmed)) return false;

  const normalizedHash = crypto.createHash('sha256').update(trimmed.toLowerCase(), 'utf8').digest('hex');
  if (WEAK_EMERGENCY_CODE_SHA256.has(normalizedHash)) {
    return false;
  }

  const lower = trimmed.toLowerCase();
  if (WEAK_EMERGENCY_PATTERNS.some((pattern) => lower.includes(pattern))) {
    return false;
  }

  // Require reasonable character diversity (no trivial repeated patterns)
  if (new Set(trimmed).size < 10) {
    return false;
  }

  return true;
}

export interface EmergencyAccessEvaluation {
  enabled: boolean;
  reasonCode:
    | 'ok'
    | 'emergency_access_disabled'
    | 'emergency_access_not_configured'
    | 'emergency_access_expired'
    | 'emergency_access_weak_code_disabled';
  codeHash: string | null;
}

export function evaluateEmergencyAccessConfig(input: {
  enabled: boolean;
  code?: string | null;
  expiresAt?: string | null;
  isProduction: boolean;
  now?: Date;
}): EmergencyAccessEvaluation {
  if (!input.enabled) {
    return {
      enabled: false,
      reasonCode: 'emergency_access_disabled',
      codeHash: null,
    };
  }

  const trimmedCode = (input.code ?? '').trim();
  if (!trimmedCode) {
    return {
      enabled: false,
      reasonCode: 'emergency_access_not_configured',
      codeHash: null,
    };
  }

  const normalizedHash = crypto.createHash('sha256').update(trimmedCode.toLowerCase(), 'utf8').digest('hex');
  if (input.isProduction && (WEAK_EMERGENCY_CODE_SHA256.has(normalizedHash) || !isStrongEmergencyAccessCode(trimmedCode))) {
    return {
      enabled: false,
      reasonCode: 'emergency_access_weak_code_disabled',
      codeHash: null,
    };
  }

  const expiresRaw = (input.expiresAt ?? '').trim();
  if (expiresRaw) {
    const expiresMs = Date.parse(expiresRaw);
    const nowMs = (input.now ?? new Date()).getTime();
    if (Number.isNaN(expiresMs) || expiresMs <= nowMs) {
      return {
        enabled: false,
        reasonCode: 'emergency_access_expired',
        codeHash: null,
      };
    }
  }

  return {
    enabled: true,
    reasonCode: 'ok',
    codeHash: crypto.createHash('sha256').update(trimmedCode, 'utf8').digest('hex'),
  };
}

export interface DemoAuthEvaluation {
  enabled: boolean;
  environment: 'local-development' | 'test' | 'vercel-preview' | 'disabled';
  reasonCode:
    | 'ok'
    | 'demo_auth_disabled'
    | 'demo_auth_blocked_in_production'
    | 'demo_auth_unsupported_environment';
}

export function evaluateDemoAuthConfig(input: {
  enabled: boolean;
  nodeEnv?: string | null;
  vercel?: string | null;
  vercelEnv?: string | null;
}): DemoAuthEvaluation {
  if (!input.enabled) {
    return {
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_disabled',
    };
  }

  const rawVercel = (input.vercel ?? '').trim().toLowerCase();
  const isVercel = Boolean(rawVercel && rawVercel !== '0' && rawVercel !== 'false');
  const vercelEnv = (input.vercelEnv ?? '').trim().toLowerCase();
  const nodeEnv = (input.nodeEnv ?? '').trim().toLowerCase();

  if (isVercel) {
    if (vercelEnv === 'preview' || vercelEnv === 'development') {
      return {
        enabled: true,
        environment: 'vercel-preview',
        reasonCode: 'ok',
      };
    }
    if (vercelEnv === 'production') {
      return {
        enabled: false,
        environment: 'disabled',
        reasonCode: 'demo_auth_blocked_in_production',
      };
    }
    return {
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_unsupported_environment',
    };
  }

  if (nodeEnv === 'development') {
    return {
      enabled: true,
      environment: 'local-development',
      reasonCode: 'ok',
    };
  }

  if (nodeEnv === 'test') {
    return {
      enabled: true,
      environment: 'test',
      reasonCode: 'ok',
    };
  }

  if (nodeEnv === 'production') {
    return {
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_blocked_in_production',
    };
  }

  return {
    enabled: false,
    environment: 'disabled',
    reasonCode: 'demo_auth_unsupported_environment',
  };
}

export function hasInvalidOriginFormat(origin: string): boolean {
  if (!origin || origin === '*') return false;
  if (origin.endsWith('/')) return true;
  try {
    const parsed = new URL(origin);
    return (
      (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') ||
      parsed.origin !== origin
    );
  } catch {
    return true;
  }
}

export function isValidGoogleWebCallbackUri(uri: string, isProduction: boolean): {
  ok: boolean;
  reason?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    return { ok: false, reason: 'GOOGLE_OAUTH_REDIRECT_URI must be a valid HTTP(S) URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, reason: 'GOOGLE_OAUTH_REDIRECT_URI must use http:// or https://' };
  }
  if (parsed.search || parsed.hash) {
    return {
      ok: false,
      reason: 'GOOGLE_OAUTH_REDIRECT_URI must not contain query parameters or fragments',
    };
  }
  if (parsed.pathname === '/api/v1/auth/oauth/google/callback') {
    return {
      ok: false,
      reason:
        'GOOGLE_OAUTH_REDIRECT_URI must point to the web callback (/api/auth/google/callback), never the API callback (/api/v1/auth/oauth/google/callback)',
    };
  }
  if (parsed.pathname !== '/api/auth/google/callback') {
    return {
      ok: false,
      reason: 'GOOGLE_OAUTH_REDIRECT_URI must end with the exact web callback path /api/auth/google/callback',
    };
  }
  if (isProduction) {
    if (parsed.protocol !== 'https:') {
      return { ok: false, reason: 'Production Google OAuth redirect URI must use HTTPS' };
    }
    const lowerHost = parsed.hostname.toLowerCase();
    if (
      lowerHost === 'localhost' ||
      lowerHost === '127.0.0.1' ||
      lowerHost.includes('.example.') ||
      lowerHost.includes('your_web_domain')
    ) {
      return {
        ok: false,
        reason: 'Production GOOGLE_OAUTH_REDIRECT_URI must use the real deployed HTTPS web domain',
      };
    }
  }
  return { ok: true };
}

const booleanStringSchema = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    const normalized = val.trim().toLowerCase();
    if (['true', '1', 'yes', 'on'].includes(normalized)) return true;
    if (['false', '0', 'no', 'off', ''].includes(normalized)) return false;
    throw new Error(`Invalid boolean environment value: ${val}`);
  });

function hasPlaceholderSecret(value: string): boolean {
  const lower = value.toLowerCase();
  return (
    lower.includes('replace_with') ||
    lower.includes('change-me') ||
    lower.includes('changeme') ||
    lower.includes('local-development') ||
    lower.includes('automated-test-suite') ||
    lower.includes('ci-access-secret') ||
    lower.includes('ci-refresh-secret') ||
    lower.includes('salesflow_dev') ||
    lower.includes('salesflow_ci_') ||
    lower.includes('dev-jwt-secret') ||
    lower.includes('dev-secret') ||
    lower.includes('test-secret') ||
    lower.includes('9e4a1b8c7d6f5023') ||
    lower.includes('3b7c2f8a1e9d4065') ||
    lower.includes('9a7c4e1b8f2d6a03') ||
    lower.includes('4f2b8d6e0a1c9e3b') ||
    lower.includes('your_web_domain') ||
    lower.includes('your_api_domain') ||
    lower.includes('example')
  );
}

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(APP_ENVIRONMENTS).default('development'),
    VERCEL: z.string().optional().default(''),
    VERCEL_ENV: z.string().trim().optional().default(''),
    VERCEL_BRANCH_URL: z.string().trim().optional().default(''),
    APP_NAME: z.string().trim().min(1).default('SalesFlow ERP API'),
    APP_VERSION: z.string().trim().min(1).default('0.1.0'),
    API_HOST: z.string().trim().min(1).default('0.0.0.0'),
    API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    API_GLOBAL_PREFIX: z.string().trim().min(1).default(API_CONSTANTS.GLOBAL_PREFIX),
    API_DEFAULT_VERSION: z.string().trim().min(1).default(API_CONSTANTS.DEFAULT_VERSION),
    APP_WEB_URL: z.string().trim().url().default('http://localhost:3000'),

    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'DATABASE_URL is required')
      .refine(
        (v) => v.startsWith('postgres://') || v.startsWith('postgresql://'),
        'DATABASE_URL must be a PostgreSQL connection string',
      ),
    RLS_ENABLED: booleanStringSchema.default(true),

    REDIS_HOST: z.string().trim().min(1).default('localhost'),
    REDIS_PORT: z.coerce.number().int().min(1).max(65535).default(6379),
    REDIS_PASSWORD: z.string().optional().default(''),
    REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
    REDIS_URL: z.string().trim().optional().default(''),
    REDIS_TLS: booleanStringSchema.default(false),

    BULLMQ_PREFIX: z.string().trim().min(1).default('salesflow'),
    WORKER_ENABLED: booleanStringSchema.default(true),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('debug'),
    LOG_PRETTY: booleanStringSchema.default(true),

    SWAGGER_ENABLED: booleanStringSchema.default(true),
    CORS_ORIGINS: z.string().trim().default('http://localhost:3000'),

    JWT_ACCESS_SECRET: z
      .string()
      .trim()
      .min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
    JWT_REFRESH_SECRET: z
      .string()
      .trim()
      .min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(900),
    JWT_REFRESH_TTL_SECONDS: z.coerce.number().int().min(300).max(2592000).default(604800),

    EMAIL_VERIFICATION_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(60),
    PASSWORD_RESET_TTL_MINUTES: z.coerce.number().int().min(5).max(1440).default(30),
    INVITATION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(72),

    AUTH_MAX_FAILED_LOGINS: z.coerce.number().int().min(3).max(20).default(5),
    AUTH_LOCKOUT_MINUTES: z.coerce.number().int().min(1).max(1440).default(15),
    AUTH_RATE_LIMIT_TTL_MS: z.coerce.number().int().min(1000).default(60000),
    AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(5).default(20),

    COOKIE_SECURE: booleanStringSchema.default(false),
    COOKIE_DOMAIN: z.string().trim().optional().default(''),

    GOOGLE_OAUTH_CLIENT_ID: z.string().trim().optional().default(''),
    GOOGLE_OAUTH_CLIENT_SECRET: z.string().trim().optional().default(''),
    GOOGLE_OAUTH_REDIRECT_URI: z.string().trim().optional().default(''),

    EMERGENCY_ACCESS_ENABLED: booleanStringSchema.default(false),
    EMERGENCY_ACCESS_CODE: z.string().trim().optional().default(''),
    EMERGENCY_ACCESS_EXPIRES_AT: z.string().trim().optional().default(''),
    PLATFORM_ADMIN_BOOTSTRAP_SECRET: z.string().trim().optional().default(''),
    DEMO_AUTH_ENABLED: booleanStringSchema.default(false),

    AI_DEFAULT_PROVIDER: z
      .enum(['LOCAL_DETERMINISTIC', 'OPENAI_COMPATIBLE', 'GEMINI_REST', 'ANTHROPIC_COMPATIBLE'])
      .default('LOCAL_DETERMINISTIC'),
    AI_GATEWAY_URL: z.string().trim().optional().default(''),
    AI_GATEWAY_API_KEY: z.string().trim().optional().default(''),
    AI_DEFAULT_MODEL: z.string().trim().default('salesflow-deterministic-bi-v1'),
    AI_REQUEST_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),

    OTEL_ENABLED: booleanStringSchema.default(false),
    ERROR_MONITORING_WEBHOOK_URL: z.string().trim().optional().default(''),
    SLOW_REQUEST_THRESHOLD_MS: z.coerce.number().int().min(50).max(30000).default(1000),
  })
  .superRefine((env, ctx) => {
    if (env.JWT_ACCESS_SECRET === env.JWT_REFRESH_SECRET) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['JWT_REFRESH_SECRET'],
        message: 'JWT_REFRESH_SECRET must be distinct from JWT_ACCESS_SECRET',
      });
    }

    const googleOAuthValues = [
      env.GOOGLE_OAUTH_CLIENT_ID,
      env.GOOGLE_OAUTH_CLIENT_SECRET,
      env.GOOGLE_OAUTH_REDIRECT_URI,
    ];
    const configuredGoogleValues = googleOAuthValues.filter((value) => value.length > 0).length;
    if (configuredGoogleValues !== 0 && configuredGoogleValues !== googleOAuthValues.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['GOOGLE_OAUTH_CLIENT_ID'],
        message:
          'Google OAuth requires GOOGLE_OAUTH_CLIENT_ID, GOOGLE_OAUTH_CLIENT_SECRET, and GOOGLE_OAUTH_REDIRECT_URI together',
      });
    }

    if (configuredGoogleValues === googleOAuthValues.length) {
      const redirectCheck = isValidGoogleWebCallbackUri(
        env.GOOGLE_OAUTH_REDIRECT_URI,
        env.NODE_ENV === 'production',
      );
      if (!redirectCheck.ok) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_OAUTH_REDIRECT_URI'],
          message: redirectCheck.reason ?? 'GOOGLE_OAUTH_REDIRECT_URI is invalid',
        });
      }

      if (env.NODE_ENV === 'production') {
        if (hasPlaceholderSecret(env.GOOGLE_OAUTH_CLIENT_ID)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['GOOGLE_OAUTH_CLIENT_ID'],
            message: 'Production GOOGLE_OAUTH_CLIENT_ID cannot use a placeholder value',
          });
        }
        if (hasPlaceholderSecret(env.GOOGLE_OAUTH_CLIENT_SECRET)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['GOOGLE_OAUTH_CLIENT_SECRET'],
            message: 'Production GOOGLE_OAUTH_CLIENT_SECRET cannot use a placeholder value',
          });
        }
      }
    }

    if (env.EMERGENCY_ACCESS_EXPIRES_AT) {
      if (Number.isNaN(Date.parse(env.EMERGENCY_ACCESS_EXPIRES_AT))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['EMERGENCY_ACCESS_EXPIRES_AT'],
          message: 'EMERGENCY_ACCESS_EXPIRES_AT must be a valid ISO-8601 date/time string',
        });
      }
    }

    if (env.REDIS_URL) {
      let parsedRedisUrl: URL | null = null;
      try {
        parsedRedisUrl = new URL(env.REDIS_URL);
      } catch {
        parsedRedisUrl = null;
      }
      if (
        !parsedRedisUrl ||
        !['redis:', 'rediss:'].includes(parsedRedisUrl.protocol) ||
        !parsedRedisUrl.hostname
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['REDIS_URL'],
          message: 'REDIS_URL must be a valid redis:// or rediss:// connection string',
        });
      }
    }

    if (env.NODE_ENV === 'production') {
      if (hasPlaceholderSecret(env.DATABASE_URL)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DATABASE_URL'],
          message: 'Production DATABASE_URL cannot use a placeholder or example password',
        });
      }

      const isVercelRuntime = Boolean(env.VERCEL?.trim() || process.env.VERCEL);
      const effectiveVercelEnv = (env.VERCEL_ENV || process.env.VERCEL_ENV || '').trim().toLowerCase();
      const demoEval = evaluateDemoAuthConfig({
        enabled: env.DEMO_AUTH_ENABLED,
        nodeEnv: env.NODE_ENV,
        vercel: env.VERCEL || process.env.VERCEL,
        vercelEnv: effectiveVercelEnv,
      });
      if (env.DEMO_AUTH_ENABLED && !demoEval.enabled) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEMO_AUTH_ENABLED'],
          message:
            'DEMO_AUTH_ENABLED cannot be enabled in production; it is permitted only in Vercel Preview or local development',
        });
      }

      const hasExplicitRedisConfig =
        Boolean(env.REDIS_URL?.trim()) ||
        Boolean(env.REDIS_PASSWORD?.trim()) ||
        (Boolean(env.REDIS_HOST?.trim()) && env.REDIS_HOST.trim() !== 'localhost');

      if (!isVercelRuntime || hasExplicitRedisConfig) {
        let effectiveRedisPassword = env.REDIS_PASSWORD?.trim() ?? '';
        if (!effectiveRedisPassword && env.REDIS_URL) {
          try {
            effectiveRedisPassword = decodeURIComponent(new URL(env.REDIS_URL).password || '').trim();
          } catch {
            effectiveRedisPassword = '';
          }
        }

        if (!effectiveRedisPassword || effectiveRedisPassword.length < 12) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['REDIS_PASSWORD'],
            message: 'Production requires REDIS_PASSWORD of at least 12 characters',
          });
        } else if (hasPlaceholderSecret(effectiveRedisPassword)) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['REDIS_PASSWORD'],
            message: 'Production REDIS_PASSWORD cannot use a placeholder or example secret',
          });
        }
      }

      if (!env.RLS_ENABLED) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['RLS_ENABLED'],
          message: 'Production requires RLS_ENABLED=true',
        });
      }

      if (env.SWAGGER_ENABLED) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['SWAGGER_ENABLED'],
          message: 'Production requires SWAGGER_ENABLED=false to avoid unauthenticated schema exposure',
        });
      }
      if (hasPlaceholderSecret(env.JWT_ACCESS_SECRET)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Production JWT_ACCESS_SECRET cannot use a placeholder or dev/test secret',
        });
      }

      if (hasPlaceholderSecret(env.JWT_REFRESH_SECRET)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_REFRESH_SECRET'],
          message: 'Production JWT_REFRESH_SECRET cannot use a placeholder or dev/test secret',
        });
      }

      if (env.PLATFORM_ADMIN_BOOTSTRAP_SECRET) {
        if (
          env.PLATFORM_ADMIN_BOOTSTRAP_SECRET.length < 32 ||
          hasPlaceholderSecret(env.PLATFORM_ADMIN_BOOTSTRAP_SECRET) ||
          !isStrongEmergencyAccessCode(env.PLATFORM_ADMIN_BOOTSTRAP_SECRET)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['PLATFORM_ADMIN_BOOTSTRAP_SECRET'],
            message:
              'Production PLATFORM_ADMIN_BOOTSTRAP_SECRET must be a strong 32+ character non-placeholder random secret',
          });
        } else if (
          env.PLATFORM_ADMIN_BOOTSTRAP_SECRET === env.JWT_ACCESS_SECRET ||
          env.PLATFORM_ADMIN_BOOTSTRAP_SECRET === env.JWT_REFRESH_SECRET ||
          (env.EMERGENCY_ACCESS_CODE &&
            env.PLATFORM_ADMIN_BOOTSTRAP_SECRET === env.EMERGENCY_ACCESS_CODE)
        ) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['PLATFORM_ADMIN_BOOTSTRAP_SECRET'],
            message: 'PLATFORM_ADMIN_BOOTSTRAP_SECRET must be distinct from JWT and emergency secrets',
          });
        }
      }

      const corsList = env.CORS_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (corsList.length === 0 || corsList.includes('*')) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'Production requires explicit non-wildcard CORS_ORIGINS (cannot be empty or *)',
        });
      } else if (corsList.some((origin) => hasInvalidOriginFormat(origin))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS entries must be exact origins without trailing slashes or paths',
        });
      }

      if (!env.COOKIE_SECURE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_SECURE'],
          message: 'Production requires COOKIE_SECURE=true',
        });
      }
    } else if (env.CORS_ORIGINS.trim() && env.CORS_ORIGINS.trim() !== '*') {
      const corsList = env.CORS_ORIGINS.split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      if (corsList.some((origin) => origin !== '*' && hasInvalidOriginFormat(origin))) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS entries must be exact origins without trailing slashes or paths',
        });
      }
    }
  });

export type ValidatedEnv = z.infer<typeof EnvSchema>;

export function validateEnv(config: Record<string, unknown>): ValidatedEnv {
  const normalizedConfig: Record<string, unknown> = { ...config };
  const nodeEnv = normalizedConfig.NODE_ENV ?? process.env.NODE_ENV;
  const isVercel = Boolean(normalizedConfig.VERCEL || process.env.VERCEL);
  const isVercelProd = isVercel && nodeEnv === 'production';

  if (
    isVercel &&
    (normalizedConfig.DATABASE_URL === undefined || String(normalizedConfig.DATABASE_URL).trim() === '')
  ) {
    const fallbackDatabaseUrl =
      (typeof normalizedConfig.POSTGRES_URL === 'string' && normalizedConfig.POSTGRES_URL.trim()) ||
      (typeof normalizedConfig.DATABASE_URL_POOLED === 'string' &&
        normalizedConfig.DATABASE_URL_POOLED.trim()) ||
      '';
    if (fallbackDatabaseUrl) {
      normalizedConfig.DATABASE_URL = fallbackDatabaseUrl;
    }
  }

  if (
    (normalizedConfig.REDIS_URL === undefined || String(normalizedConfig.REDIS_URL).trim() === '') &&
    (typeof normalizedConfig.KV_URL === 'string' || typeof normalizedConfig.UPSTASH_REDIS_URL === 'string')
  ) {
    const fallbackRedisUrl =
      (typeof normalizedConfig.KV_URL === 'string' && normalizedConfig.KV_URL.trim()) ||
      (typeof normalizedConfig.UPSTASH_REDIS_URL === 'string' &&
        normalizedConfig.UPSTASH_REDIS_URL.trim()) ||
      '';
    if (fallbackRedisUrl) {
      normalizedConfig.REDIS_URL = fallbackRedisUrl;
    }
  }

  const explicitAppWebUrl =
    typeof normalizedConfig.APP_WEB_URL === 'string' && normalizedConfig.APP_WEB_URL.trim().length > 0;

  if (isVercelProd) {
    if (normalizedConfig.SWAGGER_ENABLED === undefined || normalizedConfig.SWAGGER_ENABLED === '') {
      normalizedConfig.SWAGGER_ENABLED = false;
    }
    if (normalizedConfig.COOKIE_SECURE === undefined || normalizedConfig.COOKIE_SECURE === '') {
      normalizedConfig.COOKIE_SECURE = true;
    }
    if (normalizedConfig.LOG_PRETTY === undefined || normalizedConfig.LOG_PRETTY === '') {
      normalizedConfig.LOG_PRETTY = false;
    }
    if (normalizedConfig.WORKER_ENABLED === undefined || normalizedConfig.WORKER_ENABLED === '') {
      normalizedConfig.WORKER_ENABLED = false;
    }

    const toOrigin = (hostOrUrl: string): string | null => {
      const trimmed = hostOrUrl.trim();
      if (!trimmed) return null;
      const candidate = trimmed.startsWith('http') ? trimmed : `https://${trimmed}`;
      try {
        const parsed = new URL(candidate);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
        return parsed.origin;
      } catch {
        return null;
      }
    };

    const vercelProdOrigin =
      typeof normalizedConfig.VERCEL_PROJECT_PRODUCTION_URL === 'string'
        ? toOrigin(normalizedConfig.VERCEL_PROJECT_PRODUCTION_URL)
        : null;
    const vercelDeployOrigin =
      typeof normalizedConfig.VERCEL_URL === 'string' ? toOrigin(normalizedConfig.VERCEL_URL) : null;
    const vercelBranchOrigin =
      typeof normalizedConfig.VERCEL_BRANCH_URL === 'string'
        ? toOrigin(normalizedConfig.VERCEL_BRANCH_URL)
        : null;
    const vercelEnvNormalized = String(normalizedConfig.VERCEL_ENV ?? process.env.VERCEL_ENV ?? '')
      .trim()
      .toLowerCase();
    const isVercelPreview = vercelEnvNormalized === 'preview';

    if (!explicitAppWebUrl) {
      let inferredWebOrigin: string | null = null;
      if (
        typeof normalizedConfig.GOOGLE_OAUTH_REDIRECT_URI === 'string' &&
        normalizedConfig.GOOGLE_OAUTH_REDIRECT_URI.trim()
      ) {
        inferredWebOrigin = toOrigin(normalizedConfig.GOOGLE_OAUTH_REDIRECT_URI);
      }
      if (!inferredWebOrigin && typeof normalizedConfig.CORS_ORIGINS === 'string') {
        const firstHttpsCors = normalizedConfig.CORS_ORIGINS.split(',')
          .map((s) => s.trim())
          .find((s) => s.startsWith('https://'));
        if (firstHttpsCors) {
          inferredWebOrigin = toOrigin(firstHttpsCors);
        }
      }
      inferredWebOrigin =
        inferredWebOrigin ||
        (isVercelPreview
          ? vercelBranchOrigin || vercelDeployOrigin || vercelProdOrigin
          : vercelProdOrigin || vercelDeployOrigin || vercelBranchOrigin);
      if (inferredWebOrigin) {
        normalizedConfig.APP_WEB_URL = inferredWebOrigin;
      }
    }

    const appWebOrigin =
      typeof normalizedConfig.APP_WEB_URL === 'string'
        ? toOrigin(normalizedConfig.APP_WEB_URL)
        : null;

    const googleIdSet =
      typeof normalizedConfig.GOOGLE_OAUTH_CLIENT_ID === 'string' &&
      normalizedConfig.GOOGLE_OAUTH_CLIENT_ID.trim().length > 0;
    const googleSecretSet =
      typeof normalizedConfig.GOOGLE_OAUTH_CLIENT_SECRET === 'string' &&
      normalizedConfig.GOOGLE_OAUTH_CLIENT_SECRET.trim().length > 0;
    const googleRedirectUnset =
      normalizedConfig.GOOGLE_OAUTH_REDIRECT_URI === undefined ||
      String(normalizedConfig.GOOGLE_OAUTH_REDIRECT_URI).trim() === '';
    if (googleIdSet && googleSecretSet && googleRedirectUnset && appWebOrigin?.startsWith('https://')) {
      normalizedConfig.GOOGLE_OAUTH_REDIRECT_URI = `${appWebOrigin}/api/auth/google/callback`;
    }

    const rawCors =
      typeof normalizedConfig.CORS_ORIGINS === 'string' ? normalizedConfig.CORS_ORIGINS.trim() : '';
    if (!rawCors) {
      const defaults = [
        appWebOrigin,
        vercelProdOrigin,
        vercelDeployOrigin,
        vercelBranchOrigin,
      ].filter((v): v is string => Boolean(v));
      if (defaults.length > 0) {
        normalizedConfig.CORS_ORIGINS = Array.from(new Set(defaults)).join(',');
      }
    } else if (rawCors !== '*') {
      const existing = rawCors
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const extras = [
        appWebOrigin,
        vercelProdOrigin,
        vercelDeployOrigin,
        vercelBranchOrigin,
      ].filter(
        (v): v is string =>
          Boolean(v) &&
          !existing.includes(v!) &&
          v!.startsWith('https://') &&
          !hasInvalidOriginFormat(v!),
      );
      if (extras.length > 0) {
        normalizedConfig.CORS_ORIGINS = Array.from(new Set([...existing, ...extras])).join(',');
      }
    }
  }

  const parsed = EnvSchema.safeParse(normalizedConfig);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');
    throw new Error(`Environment configuration validation failed: ${formatted}`);
  }

  const data = parsed.data;
  if (data.NODE_ENV === 'production' && (explicitAppWebUrl || isVercelProd)) {
    const webUrlObj = new URL(data.APP_WEB_URL);
    const corsList = data.CORS_ORIGINS.split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (data.APP_WEB_URL.endsWith('/') || webUrlObj.origin !== data.APP_WEB_URL) {
      throw new Error(
        'Environment configuration validation failed: APP_WEB_URL: Production APP_WEB_URL must be the exact web origin without a trailing slash',
      );
    }
    if (webUrlObj.protocol !== 'https:' || hasPlaceholderSecret(data.APP_WEB_URL)) {
      throw new Error(
        'Environment configuration validation failed: APP_WEB_URL: Production APP_WEB_URL must be a real HTTPS web URL',
      );
    }
    if (!corsList.includes(webUrlObj.origin)) {
      throw new Error(
        'Environment configuration validation failed: CORS_ORIGINS: Production CORS_ORIGINS must include the exact APP_WEB_URL origin without a trailing slash',
      );
    }
    if (data.GOOGLE_OAUTH_REDIRECT_URI) {
      const redirectUrl = new URL(data.GOOGLE_OAUTH_REDIRECT_URI);
      if (redirectUrl.origin !== webUrlObj.origin) {
        throw new Error(
          'Environment configuration validation failed: GOOGLE_OAUTH_REDIRECT_URI: Must share the exact same origin as APP_WEB_URL',
        );
      }
    }
  }

  return data;
}
