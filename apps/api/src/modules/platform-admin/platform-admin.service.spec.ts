import {
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ModuleInstallStatus,
  SubscriptionPlan,
  TenantStatus,
  UserStatus,
} from '@prisma/client';
import { InMemoryPrismaService } from '../../../test/helpers/in-memory-prisma';
import { AuditService } from '../audit/audit.service';
import { PlatformAdminService } from './platform-admin.service';

describe('PlatformAdminService', () => {
  let prisma: InMemoryPrismaService;
  let auditService: AuditService;
  let service: PlatformAdminService;

  const mockLogger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  };

  const mockAppConfig = {
    appName: 'SalesFlow ERP API',
    appVersion: '0.1.0',
    nodeEnv: 'test',
    globalPrefix: 'api',
    defaultVersion: '1',
    webUrl: 'https://erp.acme.internal',
    rlsEnabled: true,
    cookieSecure: true,
    cookieDomain: undefined,
    swaggerEnabled: false,
    corsOrigins: ['https://erp.acme.internal'],
    jwtAccessSecret: 'ephemeral-test-only-access-secret-not-exposed-here',
    jwtRefreshSecret: 'ephemeral-test-only-refresh-secret-not-exposed-here',
    jwtAccessTtlSeconds: 900,
    jwtRefreshTtlSeconds: 604800,
    maxFailedLogins: 5,
    lockoutMinutes: 15,
    emailVerificationTtlMinutes: 60,
    passwordResetTtlMinutes: 30,
    invitationTtlHours: 72,
    googleClientId: undefined,
    googleClientSecret: undefined,
    workerEnabled: false,
    queuePrefix: 'salesflow',
    logLevel: 'info',
    otelEnabled: false,
    slowRequestThresholdMs: 1000,
    errorMonitoringWebhookUrl: 'https://hooks.internal.secret/webhook-token-xyz',
    aiDefaultProvider: 'LOCAL_DETERMINISTIC',
    aiDefaultModel: 'salesflow-bi',
    aiRequestTimeoutMs: 15000,
    aiGatewayUrl: 'https://ai.internal/v1',
    aiGatewayApiKey: 'super-secret-ai-gateway-key',
    demoAuthEnabled: false,
    isDemoAuthAllowed: false,
    evaluateDemoAuth: () => ({
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_disabled',
    }),
  };

  beforeEach(() => {
    prisma = new InMemoryPrismaService();
    auditService = new AuditService(mockLogger as never, prisma as never);
    const mockQueueService = {
      getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: { waiting: 0 } }),
    };
    const mockRedis = {
      ping: jest.fn().mockResolvedValue('PONG'),
    };
    const mockMonitoring = {
      getSnapshot: jest.fn().mockReturnValue({
        service: 'SalesFlow ERP API',
        environment: 'test',
        version: '0.1.0',
        uptimeSeconds: 42,
        webhookConfigured: true,
        slowRequestThresholdMs: 1000,
        requests: {
          total: 10,
          status2xx: 9,
          status4xx: 1,
          status5xx: 0,
          slowRequests: 0,
          avgLatencyMs: 12,
          p95LatencyMs: 25,
          maxLatencyMs: 30,
        },
        errors: { capturedCount: 0, recentErrors: [] },
        memory: { rssMb: 100, heapUsedMb: 50, heapTotalMb: 70 },
        generatedAt: new Date().toISOString(),
      }),
    };

    service = new PlatformAdminService(
      prisma as never,
      mockAppConfig as never,
      auditService,
      mockQueueService as never,
      mockRedis as never,
      mockMonitoring as never,
    );
  });

  it('prevents self-demotion and last-administrator removal while allowing valid promotion/revocation', async () => {
    const [admin1, admin2] = await prisma.withSystemContext((tx) =>
      Promise.all([
        tx.user.create({
          data: {
            email: 'admin1@erp.com',
            firstName: 'Admin',
            lastName: 'One',
            displayName: 'Admin One',
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            isPlatformOperator: true,
          },
        }),
        tx.user.create({
          data: {
            email: 'admin2@erp.com',
            firstName: 'Admin',
            lastName: 'Two',
            displayName: 'Admin Two',
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            isPlatformOperator: false,
          },
        }),
      ]),
    );

    const actor = {
      userId: admin1.id,
      sessionId: 'sess-1',
      email: admin1.email,
      displayName: admin1.displayName,
      tokenVersion: 1,
      isPlatformOperator: true,
    };

    await expect(
      service.updatePlatformOperatorFlag(
        admin1.id,
        actor,
        { isPlatformOperator: false },
        {},
      ),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      service.updateUserStatus(
        admin1.id,
        actor,
        { status: UserStatus.SUSPENDED },
        {},
      ),
    ).rejects.toThrow(ForbiddenException);

    // Promote second verified user
    const promoted = await service.updatePlatformOperatorFlag(
      admin2.id,
      actor,
      { isPlatformOperator: true, reason: 'Ops expansion' },
      {},
    );
    expect(promoted.isPlatformOperator).toBe(true);

    // Revoke second admin safely
    const revoked = await service.updatePlatformOperatorFlag(
      admin2.id,
      actor,
      { isPlatformOperator: false, reason: 'Offboard' },
      {},
    );
    expect(revoked.isPlatformOperator).toBe(false);
  });

  it('enforces core module protection and tenant module dependencies', async () => {
    const [admin, tenant] = await prisma.withSystemContext((tx) =>
      Promise.all([
        tx.user.create({
          data: {
            email: 'root@erp.com',
            firstName: 'Root',
            lastName: 'Admin',
            displayName: 'Root Admin',
            status: UserStatus.ACTIVE,
            emailVerifiedAt: new Date(),
            isPlatformOperator: true,
          },
        }),
        tx.tenant.create({
          data: {
            name: 'Acme Industries',
            slug: 'acme-ind',
            plan: SubscriptionPlan.GROWTH,
            status: TenantStatus.ACTIVE,
          },
        }),
      ]),
    );
    const actor = {
      userId: admin.id,
      sessionId: 'sess-1',
      email: admin.email,
      displayName: admin.displayName,
      tokenVersion: 1,
      isPlatformOperator: true,
    };

    await expect(
      service.updateCatalogModule('CORE_PLATFORM', actor, { isActive: false }, {}),
    ).rejects.toThrow(UnprocessableEntityException);

    await expect(
      service.upsertTenantModuleAsOperator(
        tenant.id,
        actor,
        { moduleKey: 'CORE_PLATFORM', status: ModuleInstallStatus.DISABLED },
        {},
      ),
    ).rejects.toThrow(UnprocessableEntityException);

    // Enable CORE_PLATFORM first, then enable SALES
    const core = await service.upsertTenantModuleAsOperator(
      tenant.id,
      actor,
      { moduleKey: 'CORE_PLATFORM', status: ModuleInstallStatus.ENABLED },
      {},
    );
    expect(core.status).toBe(ModuleInstallStatus.ENABLED);

    const sales = await service.upsertTenantModuleAsOperator(
      tenant.id,
      actor,
      { moduleKey: 'SALES', status: ModuleInstallStatus.ENABLED },
      {},
    );
    expect(sales.status).toBe(ModuleInstallStatus.ENABLED);
  });

  it('never leaks raw secrets, webhook URLs, or passwords in global settings or user lists', async () => {
    const admin = await prisma.withSystemContext<{ id: string }>((tx) =>
      tx.user.create({
        data: {
          email: 'sec@erp.com',
          passwordHash: 'hashed-argon2id-secret-string',
          firstName: 'Sec',
          lastName: 'Ops',
          displayName: 'Sec Ops',
          status: UserStatus.ACTIVE,
          emailVerifiedAt: new Date(),
          isPlatformOperator: true,
        },
      }),
    );

    const [settings, usersPage] = await Promise.all([
      service.getGlobalSettings(),
      service.listUsers({ page: 1, limit: 20 }),
    ]);

    const serializedSettings = JSON.stringify(settings);
    expect(serializedSettings).not.toContain('super-secret-ai-gateway-key');
    expect(serializedSettings).not.toContain('webhook-token-xyz');
    expect(serializedSettings).not.toContain('ephemeral-test-only');
    expect(settings.aiGovernance.gatewayApiKeyConfigured).toBe(true);
    expect(settings.runtime.errorMonitoringWebhookConfigured).toBe(true);

    const serializedUsers = JSON.stringify(usersPage);
    expect(serializedUsers).not.toContain('hashed-argon2id-secret-string');
    expect(usersPage.items[0]!.id).toBe(admin.id);
  });
});
