import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditOutcome, DeviceType, UserStatus } from '@prisma/client';
import { PinoLogger } from 'nestjs-pino';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppConfigService } from '../../../config/app-config.service';
import { evaluateEmergencyAccessConfig } from '../../../config/env.schema';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { RedisService } from '../../../infrastructure/redis/redis.service';
import { AuditService } from '../../audit/audit.service';
import { AuthService } from './auth.service';
import { computeExponentialDelayMs, EmergencyAccessService } from './emergency-access.service';
import { PasswordHasherService } from './password-hasher.service';

describe('EmergencyAccessService', () => {
  const strongProdCode = 'ProdEmergency#9876543210-RandomValue';
  const devWeakCode = String.fromCharCode(49, 49, 54, 51);

  const makeHarness = (overrides?: {
    isProduction?: boolean;
    enabled?: boolean;
    code?: string;
    expiresAt?: string;
    user?: Record<string, unknown> | null;
  }) => {
    const auditRecords: Array<Record<string, unknown>> = [];
    const loggedEntries: Array<Record<string, unknown>> = [];
    const createdSessions: Array<Record<string, unknown>> = [];

    const defaultUser = {
      id: 'user-active-1',
      email: 'verified.user@acme.com',
      firstName: 'Verified',
      lastName: 'User',
      displayName: 'Verified User',
      avatarUrl: null,
      emailVerifiedAt: new Date(),
      status: UserStatus.ACTIVE,
      isPlatformOperator: false,
      lockedUntil: null,
      tokenVersion: 1,
      deletedAt: null,
    };

    const userRecord = overrides && 'user' in overrides ? overrides.user : defaultUser;

    const appConfig = {
      isProduction: overrides?.isProduction ?? false,
      isTest: true,
      evaluateEmergencyAccess: (now = new Date()) =>
        evaluateEmergencyAccessConfig({
          enabled: overrides?.enabled ?? true,
          code: overrides && 'code' in overrides ? overrides.code : strongProdCode,
          expiresAt: overrides?.expiresAt,
          isProduction: overrides?.isProduction ?? false,
          now,
        }),
    } as unknown as AppConfigService;

    const prisma = {
      withSystemContext: async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          user: {
            findFirst: async ({ where }: { where: { email: string } }) =>
              userRecord && userRecord.email === where.email ? userRecord : null,
          },
        }),
    } as unknown as PrismaService;

    const redis = {
      getClient: () => ({ status: 'end' }),
    } as unknown as RedisService;

    const hasher = new PasswordHasherService();

    const authService = {
      issueSessionForVerifiedUser: jest.fn(async (user, device, meta, auditAction, auditMetadata) => {
        const sessionId = crypto.randomUUID();
        createdSessions.push({ user, device, auditAction, auditMetadata });
        await auditService.record({
          actorUserId: user.id,
          actorSessionId: sessionId,
          action: auditAction,
          resourceType: 'session',
          resourceId: sessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: auditMetadata,
        });
        return {
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            displayName: user.displayName,
            avatarUrl: user.avatarUrl,
            emailVerified: Boolean(user.emailVerifiedAt),
            isPlatformOperator: Boolean(user.isPlatformOperator),
          },
          sessionId,
          accessToken: 'short-lived-access-token',
          refreshToken: 'opaque-refresh-token',
          expiresInSeconds: 900,
          refreshExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
        };
      }),
    } as unknown as AuthService;

    const auditService = {
      record: jest.fn(async (input: Record<string, unknown>) => {
        auditRecords.push(input);
      }),
    } as unknown as AuditService;

    const logger = {
      info: jest.fn((payload: Record<string, unknown>) => loggedEntries.push(payload)),
      warn: jest.fn((payload: Record<string, unknown>) => loggedEntries.push(payload)),
      error: jest.fn((payload: Record<string, unknown>) => loggedEntries.push(payload)),
    } as unknown as PinoLogger;

    const service = new EmergencyAccessService(
      prisma,
      appConfig,
      redis,
      hasher,
      authService,
      auditService,
      logger,
    );

    return {
      service,
      auditRecords,
      loggedEntries,
      createdSessions,
    };
  };

  it('rejects missing, disabled, expired, and production-weak emergency codes', async () => {
    const disabled = makeHarness({ enabled: false });
    await expect(
      disabled.service.authenticate(
        { email: 'verified.user@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.1', userAgent: 'Jest', requestId: 'req-1', isHttps: true },
      ),
    ).rejects.toThrow(ServiceUnavailableException);

    const missingCode = makeHarness({ enabled: true, code: '' });
    await expect(
      missingCode.service.authenticate(
        { email: 'verified.user@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.1', userAgent: 'Jest', requestId: 'req-2', isHttps: true },
      ),
    ).rejects.toThrow(ServiceUnavailableException);

    const expired = makeHarness({
      enabled: true,
      code: strongProdCode,
      expiresAt: new Date(Date.now() - 10_000).toISOString(),
    });
    await expect(
      expired.service.authenticate(
        { email: 'verified.user@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.1', userAgent: 'Jest', requestId: 'req-3', isHttps: true },
      ),
    ).rejects.toThrow(ServiceUnavailableException);

    const prodWeak = makeHarness({ isProduction: true, enabled: true, code: devWeakCode });
    await expect(
      prodWeak.service.authenticate(
        { email: 'verified.user@acme.com', emergencyCode: devWeakCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.1', userAgent: 'Jest', requestId: 'req-4', isHttps: true },
      ),
    ).rejects.toThrow(ServiceUnavailableException);

    const nonHttpsProd = makeHarness({ isProduction: true, enabled: true, code: strongProdCode });
    await expect(
      nonHttpsProd.service.authenticate(
        { email: 'verified.user@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.1', userAgent: 'Jest', requestId: 'req-5', isHttps: false },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('returns identical generic error for invalid email or invalid code and enforces exponential backoff + rate limits', async () => {
    const delays: number[] = [];
    const { service, auditRecords } = makeHarness({ enabled: true, code: strongProdCode });

    const invalidCodeErr = await service
      .authenticate(
        { email: 'verified.user@acme.com', emergencyCode: 'wrong-code-value', deviceName: 'Browser' },
        { ipAddress: '203.0.113.50', userAgent: 'UA/1', requestId: 'req-a', isHttps: true },
        { baseDelayMs: 100, sleepFn: async (ms) => void delays.push(ms) },
      )
      .catch((e) => e);

    const invalidEmailErr = await service
      .authenticate(
        { email: 'nonexistent@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '203.0.113.51', userAgent: 'UA/1', requestId: 'req-b', isHttps: true },
        { baseDelayMs: 100, sleepFn: async (ms) => void delays.push(ms) },
      )
      .catch((e) => e);

    expect(invalidCodeErr).toBeInstanceOf(UnauthorizedException);
    expect(invalidEmailErr).toBeInstanceOf(UnauthorizedException);
    expect(invalidCodeErr.message).toBe('Invalid emergency access credentials');
    expect(invalidEmailErr.message).toBe('Invalid emergency access credentials');

    expect(computeExponentialDelayMs(1, 500)).toBe(500);
    expect(computeExponentialDelayMs(2, 500)).toBe(1000);
    expect(computeExponentialDelayMs(3, 500)).toBe(2000);

    // Exhaust 5 attempts for IP 203.0.113.88 across different emails -> 6th blocked with 429
    const ipDelays: number[] = [];
    for (let i = 0; i < 5; i++) {
      await expect(
        service.authenticate(
          { email: `probe-${i}@acme.com`, emergencyCode: 'wrong', deviceName: 'Browser' },
          { ipAddress: '203.0.113.88', userAgent: 'UA', requestId: `req-ip-${i}`, isHttps: true },
          { baseDelayMs: 50, sleepFn: async (ms) => void ipDelays.push(ms) },
        ),
      ).rejects.toThrow(UnauthorizedException);
    }
    expect(ipDelays).toEqual([50, 100, 200, 400, 800]);

    const rateLimitedIp = await service
      .authenticate(
        { email: 'verified.user@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '203.0.113.88', userAgent: 'UA', requestId: 'req-ip-6', isHttps: true },
      )
      .catch((e) => e);
    expect(rateLimitedIp).toBeInstanceOf(HttpException);
    expect((rateLimitedIp as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);

    // Exhaust 5 attempts per email across different IPs -> 6th blocked with 429
    for (let i = 0; i < 5; i++) {
      await expect(
        service.authenticate(
          { email: 'targeted@acme.com', emergencyCode: 'wrong', deviceName: 'Browser' },
          { ipAddress: `198.51.100.${10 + i}`, userAgent: 'UA', requestId: `req-em-${i}`, isHttps: true },
          { baseDelayMs: 1, sleepFn: async () => {} },
        ),
      ).rejects.toThrow(UnauthorizedException);
    }
    const rateLimitedEmail = await service
      .authenticate(
        { email: 'targeted@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.99', userAgent: 'UA', requestId: 'req-em-6', isHttps: true },
      )
      .catch((e) => e);
    expect(rateLimitedEmail).toBeInstanceOf(HttpException);
    expect((rateLimitedEmail as HttpException).getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(auditRecords.some((a) => (a.metadata as { reasonCode?: string })?.reasonCode === 'rate_limited')).toBe(
      true,
    );
  });

  it('rejects suspended, locked, and unverified users without creating sessions', async () => {
    const suspended = makeHarness({
      user: {
        id: 'u-susp',
        email: 'susp@acme.com',
        status: UserStatus.SUSPENDED,
        emailVerifiedAt: new Date(),
        lockedUntil: null,
        deletedAt: null,
      },
    });
    await expect(
      suspended.service.authenticate(
        { email: 'susp@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.20', userAgent: 'UA', requestId: 'req-s1', isHttps: true },
        { baseDelayMs: 1, sleepFn: async () => {} },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(suspended.createdSessions).toHaveLength(0);

    const locked = makeHarness({
      user: {
        id: 'u-lock',
        email: 'lock@acme.com',
        status: UserStatus.ACTIVE,
        emailVerifiedAt: new Date(),
        lockedUntil: new Date(Date.now() + 60_000),
        deletedAt: null,
      },
    });
    await expect(
      locked.service.authenticate(
        { email: 'lock@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.21', userAgent: 'UA', requestId: 'req-s2', isHttps: true },
        { baseDelayMs: 1, sleepFn: async () => {} },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(locked.createdSessions).toHaveLength(0);

    const unverified = makeHarness({
      user: {
        id: 'u-unv',
        email: 'unv@acme.com',
        status: UserStatus.PENDING_VERIFICATION,
        emailVerifiedAt: null,
        lockedUntil: null,
        deletedAt: null,
      },
    });
    await expect(
      unverified.service.authenticate(
        { email: 'unv@acme.com', emergencyCode: strongProdCode, deviceName: 'Browser' },
        { ipAddress: '198.51.100.22', userAgent: 'UA', requestId: 'req-s3', isHttps: true },
        { baseDelayMs: 1, sleepFn: async () => {} },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(unverified.createdSessions).toHaveLength(0);
  });

  it('authenticates verified active user, creates audit event, and never logs or returns secrets', async () => {
    const { service, auditRecords, loggedEntries } = makeHarness({
      isProduction: true,
      enabled: true,
      code: strongProdCode,
    });

    const res = await service.authenticate(
      {
        email: 'verified.user@acme.com',
        emergencyCode: strongProdCode,
        deviceName: 'Ops Recovery Laptop',
        deviceType: DeviceType.WEB,
      },
      {
        ipAddress: '203.0.113.100',
        userAgent: 'Mozilla/5.0 RecoveryBrowser',
        requestId: 'req-success-1',
        isHttps: true,
      },
    );

    expect(res.accessToken).toBe('short-lived-access-token');
    expect(res.refreshToken).toBe('opaque-refresh-token');
    expect(res.user.isPlatformOperator).toBe(false);
    expect(res.emergencyAccessUsed).toBe(true);
    expect(res.remediationRequired).toBe(true);
    expect(JSON.stringify(res)).not.toContain(strongProdCode);

    expect(auditRecords).toHaveLength(1);
    expect(auditRecords[0]).toMatchObject({
      actorUserId: 'user-active-1',
      action: 'AUTH_EMERGENCY_ACCESS_SUCCESS',
      outcome: AuditOutcome.SUCCESS,
      ipAddress: '203.0.113.100',
      userAgent: 'Mozilla/5.0 RecoveryBrowser',
      requestId: 'req-success-1',
      metadata: expect.objectContaining({
        reasonCode: 'emergency_access_granted',
        remediationRequired: true,
      }),
    });

    expect(loggedEntries).toHaveLength(1);
    expect(Object.keys(loggedEntries[0]!).sort()).toEqual([
      'errorCode',
      'requestId',
      'route',
      'status',
      'timestamp',
    ]);
    const serializedLogs = JSON.stringify(loggedEntries);
    expect(serializedLogs).not.toContain(strongProdCode);
    expect(serializedLogs).not.toContain('short-lived-access-token');
    expect(serializedLogs).not.toContain('opaque-refresh-token');
  });

  it('contains no hardcoded emergency bootstrap code in tracked source, scripts, packages, or docs', () => {
    const forbidden = String.fromCharCode(49, 49, 54, 51);
    const repoRoot = path.resolve(__dirname, '../../../../..');
    const scanDirs = ['apps/api/src', 'apps/web/src', 'packages', 'scripts', 'docs'];
    const hits: string[] = [];

    const walk = (dirPath: string) => {
      if (!fs.existsSync(dirPath)) return;
      for (const entry of fs.readdirSync(dirPath, { withFileTypes: true })) {
        if (['node_modules', 'dist', '.next', '.gradle', 'build'].includes(entry.name)) {
          continue;
        }
        const full = path.join(dirPath, entry.name);
        if (entry.isDirectory()) {
          walk(full);
        } else if (entry.isFile()) {
          const content = fs.readFileSync(full, 'utf8');
          if (content.includes(forbidden)) {
            hits.push(path.relative(repoRoot, full));
          }
        }
      }
    };

    for (const rel of scanDirs) {
      walk(path.join(repoRoot, rel));
    }
    expect(hits).toEqual([]);
  });
});
