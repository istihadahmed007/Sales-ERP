import { z } from 'zod';
import { API_CONSTANTS, APP_ENVIRONMENTS } from '@salesflow/shared';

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
    lower.includes('example')
  );
}

export const EnvSchema = z
  .object({
    NODE_ENV: z.enum(APP_ENVIRONMENTS).default('development'),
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
      let validRedirectUrl = false;
      try {
        const parsed = new URL(env.GOOGLE_OAUTH_REDIRECT_URI);
        validRedirectUrl = parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        validRedirectUrl = false;
      }
      if (!validRedirectUrl) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['GOOGLE_OAUTH_REDIRECT_URI'],
          message: 'GOOGLE_OAUTH_REDIRECT_URI must be a valid HTTP(S) URL',
        });
      }

      if (env.NODE_ENV === 'production') {
        if (!env.GOOGLE_OAUTH_REDIRECT_URI.startsWith('https://')) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['GOOGLE_OAUTH_REDIRECT_URI'],
            message: 'Production Google OAuth redirect URI must use HTTPS',
          });
        }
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

      if (!env.CORS_ORIGINS.trim() || env.CORS_ORIGINS === '*') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CORS_ORIGINS'],
          message: 'Production requires explicit non-wildcard CORS_ORIGINS (cannot be empty or *)',
        });
      }

      if (!env.COOKIE_SECURE) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['COOKIE_SECURE'],
          message: 'Production requires COOKIE_SECURE=true',
        });
      }
    }
  });

export type ValidatedEnv = z.infer<typeof EnvSchema>;

export function validateEnv(config: Record<string, unknown>): ValidatedEnv {
  const normalizedConfig: Record<string, unknown> = { ...config };
  const isVercelProd =
    Boolean(normalizedConfig.VERCEL || process.env.VERCEL) &&
    normalizedConfig.NODE_ENV === 'production';

  if (isVercelProd) {
    if (normalizedConfig.SWAGGER_ENABLED === undefined) {
      normalizedConfig.SWAGGER_ENABLED = false;
    }
    if (normalizedConfig.COOKIE_SECURE === undefined) {
      normalizedConfig.COOKIE_SECURE = true;
    }
    if (normalizedConfig.LOG_PRETTY === undefined) {
      normalizedConfig.LOG_PRETTY = false;
    }
    const vercelHost =
      (typeof normalizedConfig.VERCEL_PROJECT_PRODUCTION_URL === 'string' &&
        normalizedConfig.VERCEL_PROJECT_PRODUCTION_URL.trim()) ||
      (typeof normalizedConfig.VERCEL_URL === 'string' && normalizedConfig.VERCEL_URL.trim()) ||
      '';
    if (vercelHost) {
      const origin = vercelHost.startsWith('http') ? vercelHost : `https://${vercelHost}`;
      if (normalizedConfig.APP_WEB_URL === undefined) {
        normalizedConfig.APP_WEB_URL = origin;
      }
      if (normalizedConfig.CORS_ORIGINS === undefined) {
        normalizedConfig.CORS_ORIGINS = origin;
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
  return parsed.data;
}
