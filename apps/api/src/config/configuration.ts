import fs from 'node:fs';
import path from 'node:path';
import { parseCsvList } from '@salesflow/shared';
import { validateEnv, ValidatedEnv } from './env.schema';

export function resolveEnvFilePaths(): string[] {
  const explicitFile = process.env.ENV_FILE;
  if (explicitFile) {
    return [path.resolve(explicitFile)];
  }

  const nodeEnv = process.env.NODE_ENV || 'development';
  const candidates = [
    path.resolve(process.cwd(), `.env.${nodeEnv}.local`),
    path.resolve(process.cwd(), '..', '..', `.env.${nodeEnv}.local`),
    path.resolve(process.cwd(), `.env.${nodeEnv}`),
    path.resolve(process.cwd(), '..', '..', `.env.${nodeEnv}`),
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '..', '..', '.env.local'),
    path.resolve(process.cwd(), '.env'),
    path.resolve(process.cwd(), '..', '..', '.env'),
  ];

  return candidates.filter((filePath) => fs.existsSync(filePath));
}

export interface AppConfiguration {
  nodeEnv: ValidatedEnv['NODE_ENV'];
  app: {
    name: string;
    version: string;
    host: string;
    port: number;
    globalPrefix: string;
    defaultVersion: string;
    webUrl: string;
    swaggerEnabled: boolean;
    corsOrigins: string[];
    otelEnabled: boolean;
  };
  database: {
    url: string;
    rlsEnabled: boolean;
  };
  auth: {
    jwtAccessSecret: string;
    jwtRefreshSecret: string;
    jwtAccessTtlSeconds: number;
    jwtRefreshTtlSeconds: number;
    emailVerificationTtlMinutes: number;
    passwordResetTtlMinutes: number;
    invitationTtlHours: number;
    maxFailedLogins: number;
    lockoutMinutes: number;
    cookieSecure: boolean;
    cookieDomain?: string;
    googleClientId?: string;
    googleClientSecret?: string;
    googleRedirectUri?: string;
    emergencyAccessEnabled: boolean;
    demoAuthEnabled: boolean;
  };
  redis: {
    host: string;
    port: number;
    password?: string;
    db: number;
  };
  queue: {
    prefix: string;
    workerEnabled: boolean;
  };
  logging: {
    level: ValidatedEnv['LOG_LEVEL'];
    pretty: boolean;
  };
}

export function loadConfiguration(): AppConfiguration {
  const parsed = validateEnv(process.env);
  return {
    nodeEnv: parsed.NODE_ENV,
    app: {
      name: parsed.APP_NAME,
      version: parsed.APP_VERSION,
      host: parsed.API_HOST,
      port: parsed.API_PORT,
      globalPrefix: parsed.API_GLOBAL_PREFIX,
      defaultVersion: parsed.API_DEFAULT_VERSION,
      webUrl: parsed.APP_WEB_URL,
      swaggerEnabled: parsed.SWAGGER_ENABLED,
      corsOrigins: parseCsvList(parsed.CORS_ORIGINS),
      otelEnabled: parsed.OTEL_ENABLED,
    },
    database: {
      url: parsed.DATABASE_URL,
      rlsEnabled: parsed.RLS_ENABLED,
    },
    auth: {
      jwtAccessSecret: parsed.JWT_ACCESS_SECRET,
      jwtRefreshSecret: parsed.JWT_REFRESH_SECRET,
      jwtAccessTtlSeconds: parsed.JWT_ACCESS_TTL_SECONDS,
      jwtRefreshTtlSeconds: parsed.JWT_REFRESH_TTL_SECONDS,
      emailVerificationTtlMinutes: parsed.EMAIL_VERIFICATION_TTL_MINUTES,
      passwordResetTtlMinutes: parsed.PASSWORD_RESET_TTL_MINUTES,
      invitationTtlHours: parsed.INVITATION_TTL_HOURS,
      maxFailedLogins: parsed.AUTH_MAX_FAILED_LOGINS,
      lockoutMinutes: parsed.AUTH_LOCKOUT_MINUTES,
      cookieSecure: parsed.COOKIE_SECURE,
      cookieDomain: parsed.COOKIE_DOMAIN || undefined,
      googleClientId: parsed.GOOGLE_OAUTH_CLIENT_ID || undefined,
      googleClientSecret: parsed.GOOGLE_OAUTH_CLIENT_SECRET || undefined,
      googleRedirectUri: parsed.GOOGLE_OAUTH_REDIRECT_URI || undefined,
      emergencyAccessEnabled: parsed.EMERGENCY_ACCESS_ENABLED,
      demoAuthEnabled: parsed.DEMO_AUTH_ENABLED,
    },
    redis: {
      host: parsed.REDIS_HOST,
      port: parsed.REDIS_PORT,
      password: parsed.REDIS_PASSWORD || undefined,
      db: parsed.REDIS_DB,
    },
    queue: {
      prefix: parsed.BULLMQ_PREFIX,
      workerEnabled: parsed.WORKER_ENABLED,
    },
    logging: {
      level: parsed.LOG_LEVEL,
      pretty: parsed.LOG_PRETTY,
    },
  };
}
