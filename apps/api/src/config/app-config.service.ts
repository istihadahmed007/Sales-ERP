import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import crypto from 'node:crypto';
import {
  DemoAuthEvaluation,
  EmergencyAccessEvaluation,
  evaluateDemoAuthConfig,
  evaluateEmergencyAccessConfig,
  isStrongEmergencyAccessCode,
  ValidatedEnv,
} from './env.schema';

@Injectable()
export class AppConfigService {
  constructor(private readonly configService: ConfigService<ValidatedEnv, true>) {}

  get nodeEnv(): ValidatedEnv['NODE_ENV'] {
    return this.configService.get('NODE_ENV', { infer: true });
  }

  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  }

  get isTest(): boolean {
    return this.nodeEnv === 'test';
  }

  get vercelFlag(): string {
    return this.configService.get('VERCEL', { infer: true }) || process.env.VERCEL || '';
  }

  get vercelEnv(): string {
    return (
      this.configService.get('VERCEL_ENV', { infer: true }) ||
      process.env.VERCEL_ENV ||
      ''
    );
  }

  get isVercel(): boolean {
    const raw = this.vercelFlag.trim().toLowerCase();
    return Boolean(raw && raw !== '0' && raw !== 'false');
  }

  get isVercelPreview(): boolean {
    const envName = this.vercelEnv.trim().toLowerCase();
    return this.isVercel && (envName === 'preview' || envName === 'development');
  }

  get demoAuthEnabled(): boolean {
    return Boolean(this.configService.get('DEMO_AUTH_ENABLED', { infer: true }));
  }

  evaluateDemoAuth(): DemoAuthEvaluation {
    return evaluateDemoAuthConfig({
      enabled: this.demoAuthEnabled,
      nodeEnv: this.nodeEnv,
      vercel: this.vercelFlag,
      vercelEnv: this.vercelEnv,
    });
  }

  get isDemoAuthAllowed(): boolean {
    return this.evaluateDemoAuth().enabled;
  }

  get appName(): string {
    return this.configService.get('APP_NAME', { infer: true });
  }

  get appVersion(): string {
    return this.configService.get('APP_VERSION', { infer: true });
  }

  get host(): string {
    return this.configService.get('API_HOST', { infer: true });
  }

  get port(): number {
    return this.configService.get('API_PORT', { infer: true });
  }

  get globalPrefix(): string {
    return this.configService.get('API_GLOBAL_PREFIX', { infer: true });
  }

  get defaultVersion(): string {
    return this.configService.get('API_DEFAULT_VERSION', { infer: true });
  }

  get webUrl(): string {
    return this.configService.get('APP_WEB_URL', { infer: true });
  }

  get databaseUrl(): string {
    return this.configService.get('DATABASE_URL', { infer: true });
  }

  get rlsEnabled(): boolean {
    return this.configService.get('RLS_ENABLED', { infer: true });
  }

  get redisUrl(): string {
    return this.configService.get('REDIS_URL', { infer: true });
  }

  get isRedisConfigured(): boolean {
    const host = this.redisHost?.trim();
    return Boolean(this.redisUrl?.trim() || this.redisPassword?.trim() || (host && host !== 'localhost'));
  }

  private get parsedRedisUrl(): URL | null {
    const raw = this.configService.get('REDIS_URL', { infer: true });
    if (!raw) return null;
    try {
      return new URL(raw);
    } catch {
      return null;
    }
  }

  get redisHost(): string {
    return this.parsedRedisUrl?.hostname || this.configService.get('REDIS_HOST', { infer: true });
  }

  get redisPort(): number {
    const portStr = this.parsedRedisUrl?.port;
    if (portStr) {
      const parsedPort = Number(portStr);
      if (Number.isInteger(parsedPort) && parsedPort >= 1 && parsedPort <= 65535) {
        return parsedPort;
      }
    }
    return this.configService.get('REDIS_PORT', { infer: true });
  }

  get redisPassword(): string | undefined {
    const urlPassword = this.parsedRedisUrl?.password
      ? decodeURIComponent(this.parsedRedisUrl.password)
      : undefined;
    if (urlPassword && urlPassword.length > 0) {
      return urlPassword;
    }
    const value = this.configService.get('REDIS_PASSWORD', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get redisUsername(): string | undefined {
    const urlUsername = this.parsedRedisUrl?.username
      ? decodeURIComponent(this.parsedRedisUrl.username)
      : undefined;
    return urlUsername && urlUsername.length > 0 ? urlUsername : undefined;
  }

  get redisDb(): number {
    const pathname = this.parsedRedisUrl?.pathname?.replace(/^\//, '');
    if (pathname && /^\d+$/.test(pathname)) {
      const parsedDb = Number(pathname);
      if (parsedDb >= 0 && parsedDb <= 15) {
        return parsedDb;
      }
    }
    return this.configService.get('REDIS_DB', { infer: true });
  }

  get redisTls(): boolean {
    return (
      Boolean(this.configService.get('REDIS_TLS', { infer: true })) ||
      this.parsedRedisUrl?.protocol === 'rediss:'
    );
  }

  get bullmqPrefix(): string {
    return this.configService.get('BULLMQ_PREFIX', { infer: true });
  }

  get workerEnabled(): boolean {
    return this.configService.get('WORKER_ENABLED', { infer: true });
  }

  get logLevel(): ValidatedEnv['LOG_LEVEL'] {
    return this.configService.get('LOG_LEVEL', { infer: true });
  }

  get logPretty(): boolean {
    return this.configService.get('LOG_PRETTY', { infer: true });
  }

  get swaggerEnabled(): boolean {
    return this.configService.get('SWAGGER_ENABLED', { infer: true });
  }

  get corsOrigins(): string[] {
    const raw = this.configService.get('CORS_ORIGINS', { infer: true });
    return raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  get jwtAccessSecret(): string {
    return this.configService.get('JWT_ACCESS_SECRET', { infer: true });
  }

  get jwtRefreshSecret(): string {
    return this.configService.get('JWT_REFRESH_SECRET', { infer: true });
  }

  get jwtAccessTtlSeconds(): number {
    return this.configService.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  get jwtRefreshTtlSeconds(): number {
    return this.configService.get('JWT_REFRESH_TTL_SECONDS', { infer: true });
  }

  get emailVerificationTtlMinutes(): number {
    return this.configService.get('EMAIL_VERIFICATION_TTL_MINUTES', { infer: true });
  }

  get passwordResetTtlMinutes(): number {
    return this.configService.get('PASSWORD_RESET_TTL_MINUTES', { infer: true });
  }

  get invitationTtlHours(): number {
    return this.configService.get('INVITATION_TTL_HOURS', { infer: true });
  }

  get maxFailedLogins(): number {
    return this.configService.get('AUTH_MAX_FAILED_LOGINS', { infer: true });
  }

  get lockoutMinutes(): number {
    return this.configService.get('AUTH_LOCKOUT_MINUTES', { infer: true });
  }

  get cookieSecure(): boolean {
    return this.configService.get('COOKIE_SECURE', { infer: true });
  }

  get cookieDomain(): string | undefined {
    const value = this.configService.get('COOKIE_DOMAIN', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get googleClientId(): string | undefined {
    const value = this.configService.get('GOOGLE_OAUTH_CLIENT_ID', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get googleClientSecret(): string | undefined {
    const value = this.configService.get('GOOGLE_OAUTH_CLIENT_SECRET', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get googleRedirectUri(): string | undefined {
    const value = this.configService.get('GOOGLE_OAUTH_REDIRECT_URI', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get emergencyAccessEnabled(): boolean {
    return Boolean(this.configService.get('EMERGENCY_ACCESS_ENABLED', { infer: true }));
  }

  get emergencyAccessCode(): string | undefined {
    const value = this.configService.get('EMERGENCY_ACCESS_CODE', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get emergencyAccessExpiresAt(): string | undefined {
    const value = this.configService.get('EMERGENCY_ACCESS_EXPIRES_AT', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  evaluateEmergencyAccess(now = new Date()): EmergencyAccessEvaluation {
    return evaluateEmergencyAccessConfig({
      enabled: this.emergencyAccessEnabled,
      code: this.emergencyAccessCode,
      expiresAt: this.emergencyAccessExpiresAt,
      isProduction: this.isProduction,
      now,
    });
  }

  get platformAdminBootstrapSecret(): string | undefined {
    const value = this.configService.get('PLATFORM_ADMIN_BOOTSTRAP_SECRET', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  evaluatePlatformAdminBootstrap(): {
    enabled: boolean;
    secretHash: string | null;
    reasonCode: 'ok' | 'platform_bootstrap_disabled' | 'platform_bootstrap_weak_secret';
  } {
    const raw = (this.platformAdminBootstrapSecret ?? '').trim();
    if (!raw) {
      return {
        enabled: false,
        secretHash: null,
        reasonCode: 'platform_bootstrap_disabled',
      };
    }
    if (this.isProduction && (raw.length < 32 || !isStrongEmergencyAccessCode(raw))) {
      return {
        enabled: false,
        secretHash: null,
        reasonCode: 'platform_bootstrap_weak_secret',
      };
    }
    return {
      enabled: true,
      secretHash: crypto.createHash('sha256').update(raw, 'utf8').digest('hex'),
      reasonCode: 'ok',
    };
  }

  get errorMonitoringWebhookUrl(): string | undefined {
    const value = this.configService.get('ERROR_MONITORING_WEBHOOK_URL', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get slowRequestThresholdMs(): number {
    return this.configService.get('SLOW_REQUEST_THRESHOLD_MS', { infer: true });
  }

  get otelEnabled(): boolean {
    return this.configService.get('OTEL_ENABLED', { infer: true });
  }

  get aiDefaultProvider(): ValidatedEnv['AI_DEFAULT_PROVIDER'] {
    return this.configService.get('AI_DEFAULT_PROVIDER', { infer: true });
  }

  get aiDefaultModel(): string {
    return this.configService.get('AI_DEFAULT_MODEL', { infer: true });
  }

  get aiRequestTimeoutMs(): number {
    return this.configService.get('AI_REQUEST_TIMEOUT_MS', { infer: true });
  }

  get aiGatewayUrl(): string | undefined {
    const value = this.configService.get('AI_GATEWAY_URL', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }

  get aiGatewayApiKey(): string | undefined {
    const value = this.configService.get('AI_GATEWAY_API_KEY', { infer: true });
    return value && value.length > 0 ? value : undefined;
  }
}
