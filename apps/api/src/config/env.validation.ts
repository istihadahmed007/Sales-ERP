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
      const required: Array<keyof typeof env> = [
        'DATABASE_URL',
        'REDIS_URL',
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
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((i) => `${i.path.join('.') || 'env'}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}
