import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { SubscriptionPlan, TenantStatus, UserStatus } from '@prisma/client';
import { QUEUE_NAMES } from '@salesflow/shared';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { AppConfigService } from '../src/config/app-config.service';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import {
  DEMO_PLATFORM_ADMIN_EMAIL,
  DEMO_WORKSPACE_ADMIN_EMAIL,
} from '../src/modules/auth/services/demo-constants';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

function extractList(body: { data?: unknown }): Array<Record<string, unknown>> {
  const data = body?.data;
  if (Array.isArray(data)) return data as Array<Record<string, unknown>>;
  if (data && typeof data === 'object' && 'items' in data && Array.isArray((data as { items: unknown }).items)) {
    return (data as { items: Array<Record<string, unknown>> }).items;
  }
  return [];
}

describe('Demo Authentication & Isolation System (e2e)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;
  let appConfig: AppConfigService;

  const prevEnv: Record<string, string | undefined> = {};

  beforeAll(async () => {
    const overrides: Record<string, string> = {
      NODE_ENV: 'test',
      WORKER_ENABLED: 'false',
      LOG_LEVEL: 'silent',
      LOG_PRETTY: 'false',
      SWAGGER_ENABLED: 'false',
      RLS_ENABLED: 'true',
      CORS_ORIGINS: 'https://erp.test.local',
      AUTH_RATE_LIMIT_MAX: '500',
      DEMO_AUTH_ENABLED: 'true',
      DATABASE_URL:
        process.env.DATABASE_URL || 'postgresql://127.0.0.1:5432/salesflow_e2e_mock?schema=public',
      JWT_ACCESS_SECRET: process.env.JWT_ACCESS_SECRET || randomBytes(32).toString('hex'),
      JWT_REFRESH_SECRET: process.env.JWT_REFRESH_SECRET || randomBytes(32).toString('hex'),
    };

    for (const [k, v] of Object.entries(overrides)) {
      prevEnv[k] = process.env[k];
      process.env[k] = v;
    }

    const [{ AppModule }, { configureApp }] = await Promise.all([
      import('../src/app.module'),
      import('../src/app.setup'),
    ]);

    prisma = new InMemoryPrismaService();
    const noopQueue = {
      add: jest.fn().mockResolvedValue({ id: '1', name: 'noop' }),
      getJobCounts: jest.fn().mockResolvedValue({}),
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn().mockReturnValue({ status: 'end' }),
        onModuleInit: jest.fn().mockResolvedValue(undefined),
        onModuleDestroy: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(getQueueToken(QUEUE_NAMES.SYSTEM_TASKS))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.AUTH_MAILER))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.DOMAIN_EVENTS))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.WORKFLOW_AUTOMATION))
      .useValue(noopQueue)
      .overrideProvider(QueueService)
      .useValue({
        enqueuePing: jest.fn().mockResolvedValue({ jobId: '1' }),
        enqueueTenantProvisioned: jest.fn().mockResolvedValue({ jobId: '1' }),
        enqueueAuthEmail: jest.fn().mockResolvedValue({ jobId: 'mail-1' }),
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: '1' }),
        getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: {} }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
    appConfig = app.get(AppConfigService);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
    for (const [k, orig] of Object.entries(prevEnv)) {
      if (orig === undefined) delete process.env[k];
      else process.env[k] = orig;
    }
  });

  it('provisions isolated demo sandbox, enables instant login for both accounts, enforces RBAC/isolation, and resets cleanly', async () => {
    expect(appConfig.isDemoAuthAllowed).toBe(true);

    // Seed non-demo production-like tenant + user that MUST remain completely isolated & untouched
    const { realUser, realTenant } = await prisma.withSystemContext(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: 'real.owner@acme-prod.example',
          firstName: 'Real',
          lastName: 'Owner',
          displayName: 'Real Business Owner',
          status: UserStatus.ACTIVE,
          isPlatformOperator: true,
          isDemo: false,
          emailVerifiedAt: new Date(),
        },
      });
      const tenant = await tx.tenant.create({
        data: {
          name: 'Real Acme Corp',
          slug: 'real-acme-corp',
          plan: SubscriptionPlan.ENTERPRISE,
          status: TenantStatus.ACTIVE,
          isDemo: false,
        },
      });
      return { realUser: user, realTenant: tenant };
    });

    // 1. Public demo status returns enabled & both demo accounts
    const statusRes = await request(app.getHttpServer())
      .get('/api/v1/auth/demo/status')
      .expect(200);
    expect(statusRes.body.data.enabled).toBe(true);
    expect(statusRes.body.data.accounts.map((a: { accountType: string }) => a.accountType)).toEqual([
      'WORKSPACE_ADMIN',
      'PLATFORM_ADMIN',
    ]);

    // 2. Password login never succeeds on demo accounts
    const fakeLoginAttempt = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: DEMO_WORKSPACE_ADMIN_EMAIL, password: 'any-password-123' })
      .expect(401);
    expect(fakeLoginAttempt.body.success).toBe(false);

    // 3. Instant login as Demo Workspace Admin (no email verification or OAuth)
    const demoUserLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/demo/login')
      .set('Origin', 'https://erp.test.local')
      .send({ accountType: 'WORKSPACE_ADMIN' })
      .expect(200);

    expect(demoUserLogin.body.data.user.email).toBe(DEMO_WORKSPACE_ADMIN_EMAIL);
    expect(demoUserLogin.body.data.user.isDemo).toBe(true);
    expect(demoUserLogin.body.data.user.isPlatformOperator).toBe(false);
    const demoUserToken = demoUserLogin.body.data.accessToken as string;
    const setCookies = demoUserLogin.headers['set-cookie'];
    const cookieList = Array.isArray(setCookies) ? setCookies : setCookies ? [setCookies] : [];
    expect(cookieList.length).toBeGreaterThan(0);
    expect(cookieList.join(';')).toContain('sf_refresh_token=');

    // Password login still fails even after seeding because demo users have null passwordHash
    await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email: DEMO_WORKSPACE_ADMIN_EMAIL, password: 'Password123!' })
      .expect(401);

    // 4. Demo Workspace Admin cannot access Platform Super Admin console routes (403)
    await request(app.getHttpServer())
      .get('/api/v1/platform-admin/overview')
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(403);

    // 5. Demo Workspace Admin sees ONLY the isolated demo tenant, NEVER the real tenant
    const myTenants = await request(app.getHttpServer())
      .get('/api/v1/tenants')
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(200);
    const myTenantList = extractList(myTenants.body);
    expect(myTenantList).toHaveLength(1);
    const demoTenant = myTenantList[0] as { id: string; name: string; slug: string };
    expect(demoTenant.name).toContain('[DEMO]');
    expect(demoTenant.id).not.toBe(realTenant.id);

    await request(app.getHttpServer())
      .get(`/api/v1/tenants/${realTenant.id}`)
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(403);

    const companiesRes = await request(app.getHttpServer())
      .get(`/api/v1/tenants/${demoTenant.id}/companies`)
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(200);
    const demoCompanies = extractList(companiesRes.body);
    const demoCompany = demoCompanies[0] as { id: string; code: string };
    expect(demoCompany.code).toBe('DEMO-HQ');

    // 6. Explore all major ERP modules with pre-seeded demo data
    const [
      crmDash,
      stockRes,
      salesOrders,
      salesInvoices,
      trialBalance,
      retailSales,
      travelBookings,
      workflowsRes,
      aiPromptsRes,
    ] = await Promise.all([
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/crm/dashboard`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/inventory/stock`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/sales/orders`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/sales/invoices`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/accounting/reports/trial-balance`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/retail/pos-sales`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/travel/bookings`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/workflows`)
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
      request(app.getHttpServer())
        .get(`/api/v1/tenants/${demoTenant.id}/ai/prompts`)
        .query({ companyId: demoCompany.id })
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(200),
    ]);

    expect(crmDash.body.data.kpis.totalLeadsCount).toBeGreaterThanOrEqual(4);
    expect(extractList(stockRes.body).length).toBeGreaterThanOrEqual(3);
    expect(extractList(salesOrders.body).length).toBeGreaterThanOrEqual(3);
    expect(extractList(salesInvoices.body).length).toBeGreaterThanOrEqual(2);
    expect(trialBalance.body.data.rows.length).toBeGreaterThanOrEqual(4);
    expect(trialBalance.body.data.isBalanced).toBe(true);
    expect(extractList(retailSales.body).length).toBeGreaterThanOrEqual(1);
    expect(extractList(travelBookings.body).length).toBeGreaterThanOrEqual(1);
    expect(extractList(workflowsRes.body).length).toBeGreaterThanOrEqual(1);
    expect(extractList(aiPromptsRes.body).length).toBeGreaterThanOrEqual(1);

    // 7. Instant login as Demo Platform Super Admin (/admin)
    const demoAdminLogin = await request(app.getHttpServer())
      .post('/api/v1/auth/demo/login')
      .set('Origin', 'https://erp.test.local')
      .send({ accountType: 'PLATFORM_ADMIN' })
      .expect(200);

    expect(demoAdminLogin.body.data.user.email).toBe(DEMO_PLATFORM_ADMIN_EMAIL);
    expect(demoAdminLogin.body.data.user.isPlatformOperator).toBe(true);
    expect(demoAdminLogin.body.data.user.isDemo).toBe(true);
    const demoAdminToken = demoAdminLogin.body.data.accessToken as string;

    const overviewRes = await request(app.getHttpServer())
      .get('/api/v1/platform-admin/overview')
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .expect(200);
    expect(overviewRes.body.data.tenants.total).toBe(1);
    expect(overviewRes.body.data.commerce.salesOrdersCount).toBeGreaterThanOrEqual(3);

    const adminTenantsRes = await request(app.getHttpServer())
      .get('/api/v1/platform-admin/tenants')
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .expect(200);
    const adminTenants = extractList(adminTenantsRes.body);
    expect(adminTenants).toHaveLength(1);
    expect(adminTenants[0]?.id).toBe(demoTenant.id);

    const adminUsersRes = await request(app.getHttpServer())
      .get('/api/v1/platform-admin/users')
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .expect(200);
    expect(
      extractList(adminUsersRes.body).some((u) => u.email === realUser.email),
    ).toBe(false);

    // Demo Platform Super Admin CANNOT view/mutate real non-demo tenants, real users, or global catalog modules
    await request(app.getHttpServer())
      .get(`/api/v1/platform-admin/tenants/${realTenant.id}`)
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/platform-admin/tenants/${realTenant.id}`)
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .send({ status: TenantStatus.SUSPENDED })
      .expect(403);

    await request(app.getHttpServer())
      .patch(`/api/v1/platform-admin/users/${realUser.id}/status`)
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .send({ status: UserStatus.SUSPENDED })
      .expect(403);

    await request(app.getHttpServer())
      .patch('/api/v1/platform-admin/modules/SALES')
      .set('Authorization', `Bearer ${demoAdminToken}`)
      .send({ isActive: false })
      .expect(403);

    // 8. Mutate demo data & verify Reset Demo Data restores clean state without touching real records
    await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${demoUserToken}`)
      .send({
        name: '[DEMO] Temp Extra Sandbox Org',
        slug: 'demo-temp-extra-org',
        defaultCurrency: 'USD',
      })
      .expect(201);

    const beforeResetTenants = await request(app.getHttpServer())
      .get('/api/v1/tenants')
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(200);
    expect(extractList(beforeResetTenants.body)).toHaveLength(2);

    const resetRes = await request(app.getHttpServer())
      .post('/api/v1/auth/demo/reset')
      .set('Origin', 'https://erp.test.local')
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(200);
    expect(resetRes.body.data.reset).toBe(true);
    expect(resetRes.body.data.archivedTenantsCount).toBe(2);

    const afterResetTenants = await request(app.getHttpServer())
      .get('/api/v1/tenants')
      .set('Authorization', `Bearer ${demoUserToken}`)
      .expect(200);
    const resetTenantList = extractList(afterResetTenants.body);
    expect(resetTenantList).toHaveLength(1);
    expect(resetTenantList[0]?.slug).toBe('demo-erp-workspace');

    // Confirm real business records remained completely intact after reset
    const verifiedReal = await prisma.withSystemContext(async (tx) => {
      const t = await tx.tenant.findFirst({ where: { id: realTenant.id, deletedAt: null } });
      const u = await tx.user.findFirst({ where: { id: realUser.id, deletedAt: null } });
      return { t, u };
    });
    expect(verifiedReal.t?.status).toBe(TenantStatus.ACTIVE);
    expect(verifiedReal.u?.status).toBe(UserStatus.ACTIVE);

    // 9. When demo gate closes (disabled or production), login/reset return 403 AND existing demo tokens are blocked immediately
    const evalSpy = jest.spyOn(appConfig, 'evaluateDemoAuth').mockReturnValue({
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_blocked_in_production',
    });
    const allowedSpy = jest.spyOn(appConfig, 'isDemoAuthAllowed', 'get').mockReturnValue(false);

    try {
      const disabledStatus = await request(app.getHttpServer())
        .get('/api/v1/auth/demo/status')
        .expect(200);
      expect(disabledStatus.body.data.enabled).toBe(false);
      expect(disabledStatus.body.data.accounts).toEqual([]);

      const deniedLogin = await request(app.getHttpServer())
        .post('/api/v1/auth/demo/login')
        .set('Origin', 'https://erp.test.local')
        .send({ accountType: 'WORKSPACE_ADMIN' })
        .expect(403);
      expect(deniedLogin.body.error.code).toBe('DEMO_AUTH_DISABLED');

      await request(app.getHttpServer())
        .post('/api/v1/auth/demo/reset')
        .set('Origin', 'https://erp.test.local')
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(401);

      // Existing demo bearer token is immediately rejected by JwtAuthGuard when gate is off
      await request(app.getHttpServer())
        .get('/api/v1/tenants')
        .set('Authorization', `Bearer ${demoUserToken}`)
        .expect(401);
    } finally {
      evalSpy.mockRestore();
      allowedSpy.mockRestore();
    }
  });
});
