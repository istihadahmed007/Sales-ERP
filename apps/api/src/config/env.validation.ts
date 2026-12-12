import { z } from 'zod';

const optionalNonEmptyString = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v && v.length > 0 ? v : undefined));

const optionalPort = z.preprocess(
  (v) => (v === '' || v === null || v === undefined ? undefined : v),
  z.coerce.number().int().min(1).max(65535).optional(),
);

const defaultPort = (fallback: number) =>
  z.preprocess(
    (v) => (v === '' || v === null || v === undefined ? fallback : v),
    z.coerce.number().int().min(1).max(65535),
  );

export const envSchema = z
  .object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    AUTH_MODE: z.enum(['supabase', 'disabled']).optional(),
    DEV_WORKSPACE_COMPANY_ID: optionalNonEmptyString,
    API_PORT: defaultPort(4000),
    WEB_ORIGIN: z.string().trim().default('http://localhost:3000'),
    APP_URL: optionalNonEmptyString,
    API_URL: optionalNonEmptyString,
    SUPABASE_URL: optionalNonEmptyString,
    SUPABASE_PUBLISHABLE_KEY: optionalNonEmptyString,
    DATABASE_URL: optionalNonEmptyString,
    DIRECT_URL: optionalNonEmptyString,
    REDIS_URL: optionalNonEmptyString,
    JWT_ACCESS_SECRET: optionalNonEmptyString,
    JWT_REFRESH_SECRET: optionalNonEmptyString,
    INTEGRATION_ENCRYPTION_KEY: optionalNonEmptyString,
    GOOGLE_CLIENT_ID: optionalNonEmptyString,
    GOOGLE_CLIENT_SECRET: optionalNonEmptyString,
    GOOGLE_REDIRECT_URI: optionalNonEmptyString,
    SMTP_HOST: optionalNonEmptyString,
    SMTP_PORT: optionalPort,
    SMTP_SECURE: optionalNonEmptyString,
    SMTP_USER: optionalNonEmptyString,
    SMTP_PASS: optionalNonEmptyString,
    EMAIL_FROM: optionalNonEmptyString,
    SMTP_FROM_NAME: optionalNonEmptyString,
    ENABLE_WORKERS: optionalNonEmptyString,
    ENABLE_SCHEDULER: optionalNonEmptyString,
    ENABLE_SWAGGER: optionalNonEmptyString,
    ALLOW_PRIVATE_SMTP: optionalNonEmptyString,
    ALLOW_WITHOUT_REDIS: optionalNonEmptyString,
    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
  })
  .superRefine((env, ctx) => {
    if (env.DATABASE_URL && !/^postgres(ql)?:\/\//i.test(env.DATABASE_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DATABASE_URL'],
        message: 'DATABASE_URL must start with postgresql:// or postgres://',
      });
    }
    if (env.DIRECT_URL && !/^postgres(ql)?:\/\//i.test(env.DIRECT_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['DIRECT_URL'],
        message: 'DIRECT_URL must start with postgresql:// or postgres://',
      });
    }
    if (env.REDIS_URL && !/^rediss?:\/\//i.test(env.REDIS_URL)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['REDIS_URL'],
        message: 'REDIS_URL must start with redis:// or rediss://',
      });
    }
    for (const urlKey of ['SUPABASE_URL', 'APP_URL', 'API_URL'] as const) {
      const val = env[urlKey];
      if (val && !/^https?:\/\//i.test(val)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [urlKey],
          message: `${urlKey} must be a valid HTTP(S) URL`,
        });
      }
    }
    if (env.NODE_ENV === 'production') {
      if (env.AUTH_MODE === 'disabled') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AUTH_MODE'],
          message:
            'AUTH_MODE=disabled is strictly forbidden in production. Configure AUTH_MODE=supabase before deploying publicly.',
        });
      }
      const allowWithoutRedis = /^(true|1|yes)$/i.test(
        env.ALLOW_WITHOUT_REDIS ?? '',
      );
      const required: Array<keyof typeof env> = [
        'DATABASE_URL',
        ...(allowWithoutRedis ? [] : (['REDIS_URL'] as const)),
        'SUPABASE_URL',
        'SUPABASE_PUBLISHABLE_KEY',
        'INTEGRATION_ENCRYPTION_KEY',
        'APP_URL',
        'API_URL',
      ];
      for (const key of required) {
        if (!env[key]) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: [key],
            message: `${key} is required in production.`,
          });
        }
      }
      if (
        env.INTEGRATION_ENCRYPTION_KEY &&
        env.INTEGRATION_ENCRYPTION_KEY.length < 32
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['INTEGRATION_ENCRYPTION_KEY'],
          message:
            'INTEGRATION_ENCRYPTION_KEY must be at least 32 characters in production.',
        });
      }
    }
  });

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const normalized: Record<string, unknown> = { ...config };
  const pick = (...keys: string[]): string | undefined => {
    for (const k of keys) {
      const v = normalized[k];
      if (typeof v === 'string' && v.trim().length > 0) return v.trim();
    }
    return undefined;
  };

  if (!pick('SUPABASE_URL')) {
    const fallbackUrl = pick('NEXT_PUBLIC_SUPABASE_URL');
    if (fallbackUrl) normalized.SUPABASE_URL = fallbackUrl;
  }
  if (!pick('SUPABASE_PUBLISHABLE_KEY')) {
    const fallbackKey = pick(
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
      'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY',
      'NEXT_PUBLIC_SUPABASE_ANON_KEY',
      'SUPABASE_ANON_KEY',
    );
    if (fallbackKey) normalized.SUPABASE_PUBLISHABLE_KEY = fallbackKey;
  }
  if (!pick('API_URL')) {
    const fallbackApi = pick('NEXT_PUBLIC_API_URL', 'APP_URL');
    if (fallbackApi) normalized.API_URL = fallbackApi;
  }

  const parsed = envSchema.safeParse(normalized);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
