import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditOutcome, DeviceType, UserStatus } from '@prisma/client';
import { ApiErrorCode } from '@salesflow/contracts';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import crypto from 'node:crypto';
import { AppConfigService } from '../../../config/app-config.service';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { AuditService } from '../../audit/audit.service';
import { EmergencyAccessDto } from '../dto/auth.dto';
import { AuthService, AuthTokenPairResponse, RequestClientMeta } from './auth.service';
import { PasswordHasherService } from './password-hasher.service';

export interface EmergencyAccessRequestMeta extends RequestClientMeta {
  isHttps: boolean;
}

export interface EmergencyAccessAuthResponse extends AuthTokenPairResponse {
  emergencyAccessUsed: true;
  remediationRequired: true;
}

interface CounterEntry {
  count: number;
  expiresAtMs: number;
}

const MAX_ATTEMPTS_PER_WINDOW = 5;
const RATE_LIMIT_WINDOW_SECONDS = 900;
const MAX_BACKOFF_DELAY_MS = 16_000;
const ROUTE_PATH = '/api/v1/auth/emergency-access';

export function computeExponentialDelayMs(failureCount: number, baseDelayMs: number): number {
  if (failureCount <= 0 || baseDelayMs <= 0) {
    return 0;
  }
  return Math.min(MAX_BACKOFF_DELAY_MS, baseDelayMs * 2 ** (failureCount - 1));
}

@Injectable()
export class EmergencyAccessService {
  private readonly fallbackAttemptStore = new Map<string, CounterEntry>();
  private readonly fallbackFailureStore = new Map<string, CounterEntry>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly appConfig: AppConfigService,
    private readonly redis: RedisService,
    private readonly hasher: PasswordHasherService,
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
    @Optional()
    @InjectPinoLogger(EmergencyAccessService.name)
    private readonly logger?: PinoLogger,
  ) {}

  async authenticate(
    dto: EmergencyAccessDto,
    meta: EmergencyAccessRequestMeta,
    options?: { baseDelayMs?: number; sleepFn?: (ms: number) => Promise<void> },
  ): Promise<EmergencyAccessAuthResponse> {
    const now = new Date();
    const email = dto.email.trim().toLowerCase();
    const ipKey = meta.ipAddress?.trim() || 'unknown';

    if (this.appConfig.isProduction && !meta.isHttps) {
      await this.recordAudit({
        action: 'AUTH_EMERGENCY_ACCESS_DENIED',
        outcome: AuditOutcome.DENIED,
        reasonCode: 'https_required',
        meta,
        timestamp: now,
      });
      this.logSafeEvent(meta.requestId, HttpStatus.FORBIDDEN, 'https_required', now);
      throw new ForbiddenException('HTTPS is required for emergency access in production');
    }

    const evaluation = this.appConfig.evaluateEmergencyAccess(now);
    if (!evaluation.enabled || !evaluation.codeHash) {
      await this.recordAudit({
        action: 'AUTH_EMERGENCY_ACCESS_DENIED',
        outcome: AuditOutcome.DENIED,
        reasonCode: evaluation.reasonCode,
        meta,
        timestamp: now,
      });
      this.logSafeEvent(meta.requestId, HttpStatus.SERVICE_UNAVAILABLE, evaluation.reasonCode, now);
      throw new ServiceUnavailableException({
        code: evaluation.reasonCode,
        message: 'Emergency access is disabled or not configured',
      });
    }

    const rateCheck = await this.consumeRateLimitSlot(ipKey, email, now.getTime());
    if (!rateCheck.allowed) {
      await this.recordAudit({
        action: 'AUTH_EMERGENCY_ACCESS_RATE_LIMITED',
        outcome: AuditOutcome.DENIED,
        reasonCode: 'rate_limited',
        meta,
        timestamp: now,
        extraMetadata: { limitScope: rateCheck.limitScope },
      });
      this.logSafeEvent(meta.requestId, HttpStatus.TOO_MANY_REQUESTS, 'rate_limited', now);
      throw new HttpException(
        {
          code: ApiErrorCode.TOO_MANY_REQUESTS,
          message: 'Too many emergency access attempts. Please try again later.',
          statusCode: HttpStatus.TOO_MANY_REQUESTS,
        },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const providedCodeHash = this.hasher.hashToken(dto.emergencyCode.trim());
    const codeMatches = this.hasher.timingSafeEqualHex(providedCodeHash, evaluation.codeHash);

    const user = await this.prisma.withSystemContext((tx) =>
      tx.user.findFirst({
        where: { email, deletedAt: null },
      }),
    );

    if (!codeMatches || !user) {
      const delayMs = await this.recordFailureAndBackoff(ipKey, email, now.getTime(), options);
      await this.recordAudit({
        actorUserId: user?.id ?? null,
        action: 'AUTH_EMERGENCY_ACCESS_FAILED',
        outcome: AuditOutcome.FAILURE,
        reasonCode: 'invalid_credentials',
        meta,
        timestamp: now,
        extraMetadata: { delayMs },
      });
      this.logSafeEvent(meta.requestId, HttpStatus.UNAUTHORIZED, 'invalid_credentials', now);
      throw new UnauthorizedException('Invalid emergency access credentials');
    }

    if (user.status === UserStatus.SUSPENDED || user.status === UserStatus.LOCKED) {
      const delayMs = await this.recordFailureAndBackoff(ipKey, email, now.getTime(), options);
      await this.recordAudit({
        actorUserId: user.id,
        action: 'AUTH_EMERGENCY_ACCESS_DENIED',
        outcome: AuditOutcome.DENIED,
        reasonCode: 'account_suspended',
        meta,
        timestamp: now,
        extraMetadata: { delayMs },
      });
      this.logSafeEvent(meta.requestId, HttpStatus.FORBIDDEN, 'account_suspended', now);
      throw new ForbiddenException('Account access is suspended');
    }

    if (user.lockedUntil && user.lockedUntil > now) {
      const delayMs = await this.recordFailureAndBackoff(ipKey, email, now.getTime(), options);
      await this.recordAudit({
        actorUserId: user.id,
        action: 'AUTH_EMERGENCY_ACCESS_DENIED',
        outcome: AuditOutcome.DENIED,
        reasonCode: 'account_locked',
        meta,
        timestamp: now,
        extraMetadata: { delayMs },
      });
      this.logSafeEvent(meta.requestId, HttpStatus.FORBIDDEN, 'account_locked', now);
      throw new ForbiddenException('Account is temporarily locked due to repeated failed attempts');
    }

    if (!user.emailVerifiedAt || user.status !== UserStatus.ACTIVE) {
      const delayMs = await this.recordFailureAndBackoff(ipKey, email, now.getTime(), options);
      await this.recordAudit({
        actorUserId: user.id,
        action: 'AUTH_EMERGENCY_ACCESS_DENIED',
        outcome: AuditOutcome.DENIED,
        reasonCode: 'email_unverified',
        meta,
        timestamp: now,
        extraMetadata: { delayMs },
      });
      this.logSafeEvent(meta.requestId, HttpStatus.FORBIDDEN, 'email_unverified', now);
      throw new ForbiddenException('Email address must be verified before using emergency access');
    }

    await this.clearFailureStreak(ipKey, email);

    const trimmedDeviceName = dto.deviceName.trim();
    const sessionTokens = await this.authService.issueSessionForVerifiedUser(
      user,
      {
        deviceName: trimmedDeviceName,
        deviceType: dto.deviceType ?? DeviceType.WEB,
      },
      meta,
      'AUTH_EMERGENCY_ACCESS_SUCCESS',
      {
        reasonCode: 'emergency_access_granted',
        timestamp: now.toISOString(),
        deviceName: trimmedDeviceName,
        remediationRequired: true,
      },
    );

    this.logSafeEvent(meta.requestId, HttpStatus.OK, null, now);
    return {
      ...sessionTokens,
      emergencyAccessUsed: true,
      remediationRequired: true,
    };
  }

  async recordCrossOriginRejection(meta: RequestClientMeta): Promise<void> {
    const now = new Date();
    await this.recordAudit({
      action: 'AUTH_EMERGENCY_ACCESS_DENIED',
      outcome: AuditOutcome.DENIED,
      reasonCode: 'cross_origin_rejected',
      meta,
      timestamp: now,
    });
    this.logSafeEvent(meta.requestId, HttpStatus.FORBIDDEN, 'cross_origin_rejected', now);
  }

  private async recordAudit(params: {
    actorUserId?: string | null;
    action: string;
    outcome: AuditOutcome;
    reasonCode: string;
    meta: RequestClientMeta;
    timestamp: Date;
    extraMetadata?: Record<string, unknown>;
  }): Promise<void> {
    await this.auditService.record({
      actorUserId: params.actorUserId ?? null,
      action: params.action,
      resourceType: 'user',
      resourceId: params.actorUserId ?? null,
      outcome: params.outcome,
      ipAddress: params.meta.ipAddress,
      userAgent: params.meta.userAgent,
      requestId: params.meta.requestId,
      metadata: {
        reasonCode: params.reasonCode,
        timestamp: params.timestamp.toISOString(),
        ...(params.extraMetadata ?? {}),
      },
    });
  }

  private logSafeEvent(
    requestId: string | undefined,
    status: number,
    errorCode: string | null,
    now: Date,
  ): void {
    const payload = {
      requestId: requestId ?? 'unknown',
      route: ROUTE_PATH,
      status,
      errorCode,
      timestamp: now.toISOString(),
    };
    if (status >= 500) {
      this.logger?.error(payload, 'auth.emergency_access');
    } else if (status >= 400 || errorCode) {
      this.logger?.warn(payload, 'auth.emergency_access');
    } else {
      this.logger?.info(payload, 'auth.emergency_access');
    }
  }

  private hashKeyPart(raw: string): string {
    return crypto.createHash('sha256').update(raw, 'utf8').digest('hex').slice(0, 32);
  }

  private async getReadyRedisClient(): Promise<ReturnType<RedisService['getClient']> | null> {
    let client: ReturnType<RedisService['getClient']> | null = null;
    try {
      client = this.redis.getClient();
    } catch {
      return null;
    }

    if (!client) {
      return null;
    }

    if (
      client.status !== 'ready' &&
      ['wait', 'connecting', 'connect', 'reconnecting'].includes(client.status) &&
      typeof this.redis.ping === 'function'
    ) {
      try {
        await Promise.race([
          this.redis.ping(),
          new Promise<never>((_, reject) =>
            setTimeout(() => reject(new Error('Redis ping timed out')), 1500),
          ),
        ]);
      } catch {
        // Fall back safely so emergency recovery remains operational when Redis is degraded.
      }
    }

    return client.status === 'ready' ? client : null;
  }

  private async consumeRateLimitSlot(
    ip: string,
    email: string,
    nowMs: number,
  ): Promise<{ allowed: boolean; limitScope?: 'ip' | 'email' }> {
    const ipKey = `auth:emergency:attempts:ip:${this.hashKeyPart(ip)}`;
    const emailKey = `auth:emergency:attempts:email:${this.hashKeyPart(email)}`;
    const client = await this.getReadyRedisClient();

    if (client) {
      try {
        const [rawIpCount, rawEmailCount] = await Promise.all([client.get(ipKey), client.get(emailKey)]);
        const ipCount = Number(rawIpCount || 0);
        const emailCount = Number(rawEmailCount || 0);
        if (ipCount >= MAX_ATTEMPTS_PER_WINDOW) {
          return { allowed: false, limitScope: 'ip' };
        }
        if (emailCount >= MAX_ATTEMPTS_PER_WINDOW) {
          return { allowed: false, limitScope: 'email' };
        }
        const [nextIp, nextEmail] = await Promise.all([client.incr(ipKey), client.incr(emailKey)]);
        if (nextIp === 1) await client.expire(ipKey, RATE_LIMIT_WINDOW_SECONDS);
        if (nextEmail === 1) await client.expire(emailKey, RATE_LIMIT_WINDOW_SECONDS);
        return { allowed: true };
      } catch {
        // Fall back to bounded in-memory counter below.
      }
    }

    this.pruneExpired(this.fallbackAttemptStore, nowMs);
    const ipEntry = this.fallbackAttemptStore.get(ipKey);
    const emailEntry = this.fallbackAttemptStore.get(emailKey);
    const ipCount = ipEntry && ipEntry.expiresAtMs > nowMs ? ipEntry.count : 0;
    const emailCount = emailEntry && emailEntry.expiresAtMs > nowMs ? emailEntry.count : 0;

    if (ipCount >= MAX_ATTEMPTS_PER_WINDOW) {
      return { allowed: false, limitScope: 'ip' };
    }
    if (emailCount >= MAX_ATTEMPTS_PER_WINDOW) {
      return { allowed: false, limitScope: 'email' };
    }

    const expiresAtMs = nowMs + RATE_LIMIT_WINDOW_SECONDS * 1000;
    this.fallbackAttemptStore.set(ipKey, {
      count: ipCount + 1,
      expiresAtMs: ipEntry && ipEntry.expiresAtMs > nowMs ? ipEntry.expiresAtMs : expiresAtMs,
    });
    this.fallbackAttemptStore.set(emailKey, {
      count: emailCount + 1,
      expiresAtMs:
        emailEntry && emailEntry.expiresAtMs > nowMs ? emailEntry.expiresAtMs : expiresAtMs,
    });

    return { allowed: true };
  }

  private async recordFailureAndBackoff(
    ip: string,
    email: string,
    nowMs: number,
    options?: { baseDelayMs?: number; sleepFn?: (ms: number) => Promise<void> },
  ): Promise<number> {
    const ipFailKey = `auth:emergency:fails:ip:${this.hashKeyPart(ip)}`;
    const emailFailKey = `auth:emergency:fails:email:${this.hashKeyPart(email)}`;
    let maxFailCount = 1;

    const client = await this.getReadyRedisClient();
    let usedRedis = false;
    if (client) {
      try {
        const [nextIpFail, nextEmailFail] = await Promise.all([
          client.incr(ipFailKey),
          client.incr(emailFailKey),
        ]);
        if (nextIpFail === 1) await client.expire(ipFailKey, RATE_LIMIT_WINDOW_SECONDS);
        if (nextEmailFail === 1) await client.expire(emailFailKey, RATE_LIMIT_WINDOW_SECONDS);
        maxFailCount = Math.max(nextIpFail, nextEmailFail);
        usedRedis = true;
      } catch {
        usedRedis = false;
      }
    }

    if (!usedRedis) {
      this.pruneExpired(this.fallbackFailureStore, nowMs);
      const ipEntry = this.fallbackFailureStore.get(ipFailKey);
      const emailEntry = this.fallbackFailureStore.get(emailFailKey);
      const nextIpFail = (ipEntry && ipEntry.expiresAtMs > nowMs ? ipEntry.count : 0) + 1;
      const nextEmailFail = (emailEntry && emailEntry.expiresAtMs > nowMs ? emailEntry.count : 0) + 1;
      const expiresAtMs = nowMs + RATE_LIMIT_WINDOW_SECONDS * 1000;
      this.fallbackFailureStore.set(ipFailKey, {
        count: nextIpFail,
        expiresAtMs: ipEntry && ipEntry.expiresAtMs > nowMs ? ipEntry.expiresAtMs : expiresAtMs,
      });
      this.fallbackFailureStore.set(emailFailKey, {
        count: nextEmailFail,
        expiresAtMs:
          emailEntry && emailEntry.expiresAtMs > nowMs ? emailEntry.expiresAtMs : expiresAtMs,
      });
      maxFailCount = Math.max(nextIpFail, nextEmailFail);
    }

    const baseDelayMs =
      options?.baseDelayMs ?? (this.appConfig.isTest || process.env.NODE_ENV === 'test' ? 25 : 500);
    const delayMs = computeExponentialDelayMs(maxFailCount, baseDelayMs);
    if (delayMs > 0) {
      if (options?.sleepFn) {
        await options.sleepFn(delayMs);
      } else {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
    return delayMs;
  }

  private async clearFailureStreak(ip: string, email: string): Promise<void> {
    const ipFailKey = `auth:emergency:fails:ip:${this.hashKeyPart(ip)}`;
    const emailFailKey = `auth:emergency:fails:email:${this.hashKeyPart(email)}`;
    this.fallbackFailureStore.delete(ipFailKey);
    this.fallbackFailureStore.delete(emailFailKey);

    const client = await this.getReadyRedisClient();
    if (client) {
      try {
        await client.del(ipFailKey, emailFailKey);
      } catch {
        // Ignore cleanup errors
      }
    }
  }

  private pruneExpired(store: Map<string, CounterEntry>, nowMs: number): void {
    for (const [key, entry] of store.entries()) {
      if (entry.expiresAtMs <= nowMs) {
        store.delete(key);
      }
    }
    if (store.size > 5000) {
      const oldestKey = store.keys().next().value;
      if (oldestKey) store.delete(oldestKey);
    }
  }
}
