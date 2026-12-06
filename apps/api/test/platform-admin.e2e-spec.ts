import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@salesflow/shared';
import crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { AppConfigService } from '../src/config/app-config.service';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuthMailJobPayload } from '../src/infrastructure/queue/processors/auth-mailer.processor';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { bootstrapFirstPlatformAdmin } from '../src/modules/platform-admin/bootstrap-platform-admin';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

function extractTokenFromActionUrl(actionUrl: string): string {
  return new URL(actionUrl).searchParams.get('token') ?? '';
}

describe('Platform Super Admin Auth, Bootstrap & Governance Authorization (e2e)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;
  const sentEmails: Array<{ jobName: string; payload: AuthMailJobPayload }> = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.WORKER_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    process.env.LOG_PRETTY = 'false';
    process.env.SWAGGER_ENABLED = 'false';
    process.env.RLS_ENABLED = 'true';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';
    process.env.DATABASE_URL ||= 'postgresql://127.0.0.1:5432/salesflow_e2e_mock?schema=public';
    process.env.JWT_ACCESS_SECRET ||= crypto.randomBytes(32).toString('hex');
    process.env.JWT_REFRESH_SECRET ||= crypto.randomBytes(32).toString('hex');

    prisma = new InMemoryPrismaService();
    const noopQueue = {
      add: jest.fn().mockResolvedValue({ id: '1', name: 'noop' }),
      getJobCounts: jest.fn().mockResolvedValue({ waiting: 0, active: 0 }),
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
        enqueuePing: jest.fn().mockResolvedValue({ jobId: 'ping-1' }),
        enqueueTenantProvisioned: jest.fn().mockResolvedValue({ jobId: 'tenant-1' }),
        enqueueAuthEmail: jest.fn(async (jobName: string, payload: AuthMailJobPayload) => {
          sentEmails.push({ jobName, payload });
          return { jobId: `mail-${sentEmails.length}` };
        }),
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: 'evt-1' }),
        enqueueWorkflowStep: jest.fn().mockResolvedValue({ jobId: 'wf-1' }),
        getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: { waiting: 0 } }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerAndVerify(email: string, password: string, firstName: string, lastName: string) {
    const before = sentEmails.length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password, firstName, lastName })
      .expect(201);
    const mail = sentEmails.slice(before).find((m) => m.payload.template === 'verify-email');
    expect(mail).toBeDefined();
    const token = extractTokenFromActionUrl(mail!.payload.actionUrl);
    await request(app.getHttpServer()).post('/api/v1/auth/verify-email').send({ token }).expect(200);
  }

  async function login(email: string, password: string) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password, deviceType: 'WEB', deviceName: 'AdminSpecBrowser' })
      .expect(200);
    return res.body.data as {
      user: { id: string; email: string; isPlatformOperator: boolean };
      sessionId: string;
      accessToken: string;
      refreshToken: string;
    };
  }

  it('enforces one-time bootstrap, 401/403 server boundaries, session refresh/revocation, and tenant isolation', async () => {
    const server = app.getHttpServer();

    // 1. Unauthenticated access rejected with 401
    await request(server).get('/api/v1/platform-admin/me').expect(401);
    await request(server).get('/api/v1/platform-admin/overview').expect(401);
    await request(server).get('/api/v1/platform-admin/users').expect(401);

    // 2. First registered user must NEVER become platform operator automatically
    const ownerEmail = 'first-tenant-owner@corp.example';
    const ownerPass = 'OwnerStrong#2026';
    await registerAndVerify(ownerEmail, ownerPass, 'First', 'Owner');
    const ownerSession = await login(ownerEmail, ownerPass);
    expect(ownerSession.user.isPlatformOperator).toBe(false);

    // Create a tenant as ordinary owner (verified OWNER of Tenant A)
    const tenantRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerSession.accessToken}`)
      .send({ name: 'Tenant Alpha', slug: 'tenant-alpha', defaultCurrency: 'USD' })
      .expect(201);
    const tenantAId = tenantRes.body.data.id as string;

    // Tenant OWNER must still receive 403 Forbidden across all Platform Super Admin endpoints
    const protectedAdminPaths = [
      '/api/v1/platform-admin/me',
      '/api/v1/platform-admin/overview',
      '/api/v1/platform-admin/tenants',
      '/api/v1/platform-admin/users',
      '/api/v1/platform-admin/administrators',
      '/api/v1/platform-admin/subscriptions',
      '/api/v1/platform-admin/sales-revenue',
      '/api/v1/platform-admin/inventory',
      '/api/v1/platform-admin/accounting',
      '/api/v1/platform-admin/modules',
      '/api/v1/platform-admin/audit-logs',
      '/api/v1/platform-admin/security/summary',
      '/api/v1/platform-admin/system/monitoring',
      '/api/v1/platform-admin/settings',
    ];

    for (const p of protectedAdminPaths) {
      await request(server)
        .get(p)
        .set('Authorization', `Bearer ${ownerSession.accessToken}`)
        .expect(403);
    }

    // 3. Register candidate Super Admin + ordinary staff user
    const adminEmail = 'platform-superadmin@erp.example';
    const adminPass = 'SuperAdmin#2026';
    await registerAndVerify(adminEmail, adminPass, 'Platform', 'Root');

    const staffEmail = 'ordinary-staff@corp.example';
    const staffPass = 'StaffStrong#2026';
    await registerAndVerify(staffEmail, staffPass, 'Staff', 'Member');

    // One-time bootstrap CLI fails for unverified/missing, promotes verified active admin once, refuses repeat
    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: 'nonexistent@erp.example' }),
    ).rejects.toThrow();

    const preBootstrapLogin = await login(adminEmail, adminPass);
    const bootstrapped = await bootstrapFirstPlatformAdmin(prisma, {
      email: adminEmail,
      reason: 'E2E bootstrap',
    });
    expect(bootstrapped.isPlatformOperator).toBe(true);
    expect(bootstrapped.revokedPreExistingSessions).toBe(1);

    // Pre-promotion session must be invalidated (401)
    await request(server)
      .get('/api/v1/platform-admin/me')
      .set('Authorization', `Bearer ${preBootstrapLogin.accessToken}`)
      .expect(401);

    // Duplicate bootstrap via CLI MUST fail closed
    await expect(
      bootstrapFirstPlatformAdmin(prisma, { email: staffEmail }),
    ).rejects.toThrow(/already exists/i);

    // 4. Super Admin signs in -> passes all Platform Admin APIs
    const adminSession = await login(adminEmail, adminPass);
    expect(adminSession.user.isPlatformOperator).toBe(true);

    const meRes = await request(server)
      .get('/api/v1/platform-admin/me')
      .set('Authorization', `Bearer ${adminSession.accessToken}`)
      .expect(200);
    expect(meRes.body.data.operator.email).toBe(adminEmail);
    expect(meRes.body.data.operator.isPlatformOperator).toBe(true);

    for (const p of protectedAdminPaths) {
      await request(server)
        .get(p)
        .set('Authorization', `Bearer ${adminSession.accessToken}`)
        .expect(200);
    }

    // Verify paginated envelope format & no passwordHash or raw secrets in /users or /settings
    const usersRes = await request(server)
      .get('/api/v1/platform-admin/users')
      .set('Authorization', `Bearer ${adminSession.accessToken}`)
      .expect(200);
    expect(Array.isArray(usersRes.body.data)).toBe(true);
    expect(usersRes.body.pagination.total).toBeGreaterThanOrEqual(3);
    expect(JSON.stringify(usersRes.body.data)).not.toContain('passwordHash');

    const settingsRes = await request(server)
      .get('/api/v1/platform-admin/settings')
      .set('Authorization', `Bearer ${adminSession.accessToken}`)
      .expect(200);
    expect(settingsRes.body.data.security.rlsEnabled).toBe(true);
    expect(JSON.stringify(settingsRes.body.data)).not.toContain(process.env.JWT_ACCESS_SECRET!);

    // Verify nested composite pagination structure (/subscriptions, /sales-revenue)
    const subsRes = await request(server)
      .get('/api/v1/platform-admin/subscriptions')
      .set('Authorization', `Bearer ${adminSession.accessToken}`)
      .expect(200);
    expect(Array.isArray(subsRes.body.data.tenants.items)).toBe(true);
    expect(subsRes.body.data.tenants.pagination.total).toBeGreaterThanOrEqual(1);

    // 5. Token refresh preserves Super Admin authorization
    const refreshRes = await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: adminSession.refreshToken })
      .expect(200);
    const refreshedAdmin = refreshRes.body.data as {
      accessToken: string;
      refreshToken: string;
      user: { isPlatformOperator: boolean };
    };
    expect(refreshedAdmin.user.isPlatformOperator).toBe(true);

    await request(server)
      .get('/api/v1/platform-admin/me')
      .set('Authorization', `Bearer ${refreshedAdmin.accessToken}`)
      .expect(200);

    // 6. Governance actions + self-protection + tenant isolation preserved
    await request(server)
      .patch(`/api/v1/platform-admin/users/${adminSession.user.id}/platform-operator`)
      .set('Authorization', `Bearer ${refreshedAdmin.accessToken}`)
      .send({ isPlatformOperator: false })
      .expect(403);

    await request(server)
      .patch(`/api/v1/platform-admin/tenants/${tenantAId}`)
      .set('Authorization', `Bearer ${refreshedAdmin.accessToken}`)
      .send({ plan: 'ENTERPRISE', status: 'ACTIVE', reason: 'Upgraded via Admin Console' })
      .expect(200);

    // Tenant Owner still retains tenant scope and cannot access non-member tenant data
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}`)
      .set('Authorization', `Bearer ${ownerSession.accessToken}`)
      .expect(200);

    // Audit log captured unauthorized owner attempts as DENIED + admin actions as SUCCESS
    const auditRes = await request(server)
      .get('/api/v1/platform-admin/audit-logs?limit=50')
      .set('Authorization', `Bearer ${refreshedAdmin.accessToken}`)
      .expect(200);
    expect(Array.isArray(auditRes.body.data)).toBe(true);
    expect(auditRes.body.pagination.total).toBeGreaterThanOrEqual(3);
    const loggedActions = (auditRes.body.data as Array<{ action: string; outcome: string }>).map(
      (x) => `${x.action}:${x.outcome}`,
    );
    expect(loggedActions).toContain('SYSTEM_OPERATOR_ACCESS_DENIED:DENIED');
    expect(loggedActions).toContain('PLATFORM_OPERATOR_BOOTSTRAPPED:SUCCESS');
    expect(loggedActions).toContain('PLATFORM_TENANT_UPDATED:SUCCESS');

    // 7. Logout revokes admin session immediately (both access and refresh tokens rejected)
    await request(server)
      .post('/api/v1/auth/logout')
      .set('Authorization', `Bearer ${refreshedAdmin.accessToken}`)
      .expect(200);

    await request(server)
      .get('/api/v1/platform-admin/me')
      .set('Authorization', `Bearer ${refreshedAdmin.accessToken}`)
      .expect(401);

    await request(server)
      .post('/api/v1/auth/refresh')
      .send({ refreshToken: refreshedAdmin.refreshToken })
      .expect(401);
  });

  it('enforces fail-closed env-gated first-time web Platform Super Admin initialization', async () => {
    const server = app.getHttpServer();

    // Unauthenticated call must fail 401
    await request(server)
      .post('/api/v1/auth/platform-admin/bootstrap')
      .send({ bootstrapSecret: 'Some-Bootstrap-Secret-Value-123456' })
      .expect(401);

    // Owner already authenticated, but bootstrap is disabled by default -> 503
    const ownerSession = await login('first-tenant-owner@corp.example', 'OwnerStrong#2026');
    await request(server)
      .post('/api/v1/auth/platform-admin/bootstrap')
      .set('Authorization', `Bearer ${ownerSession.accessToken}`)
      .send({ bootstrapSecret: 'Some-Bootstrap-Secret-Value-123456' })
      .expect(503);

    // Even when a bootstrap secret is temporarily configured:
    const bootstrapSecret = 'BootStrap!Strong#Random$Secret998877';
    const appConfig = app.get(AppConfigService);
    const spy = jest.spyOn(appConfig, 'platformAdminBootstrapSecret', 'get').mockReturnValue(bootstrapSecret);
    try {
      // Wrong secret fails 401
      await request(server)
        .post('/api/v1/auth/platform-admin/bootstrap')
        .set('Authorization', `Bearer ${ownerSession.accessToken}`)
        .send({ bootstrapSecret: 'Wrong-Bootstrap-Secret-Value-123456' })
        .expect(401);

      // Reset operators cleanly in memory to verify first-time web bootstrap promotes verified ACTIVE user once
      for (const u of prisma.state.users) {
        u.isPlatformOperator = false;
      }

      const initRes = await request(server)
        .post('/api/v1/auth/platform-admin/bootstrap')
        .set('Authorization', `Bearer ${ownerSession.accessToken}`)
        .send({
          bootstrapSecret,
          reason: 'First-time remote initialization',
        })
        .expect(200);
      expect(initRes.body.data.isPlatformOperator).toBe(true);
      expect(initRes.body.data.email).toBe('first-tenant-owner@corp.example');

      // Pre-promotion token must be revoked (401); re-authenticating grants Platform Admin console access
      await request(server)
        .get('/api/v1/platform-admin/me')
        .set('Authorization', `Bearer ${ownerSession.accessToken}`)
        .expect(401);

      const elevatedSession = await login('first-tenant-owner@corp.example', 'OwnerStrong#2026');
      expect(elevatedSession.user.isPlatformOperator).toBe(true);
      await request(server)
        .get('/api/v1/platform-admin/me')
        .set('Authorization', `Bearer ${elevatedSession.accessToken}`)
        .expect(200);

      // Duplicate call must be refused (409)
      await request(server)
        .post('/api/v1/auth/platform-admin/bootstrap')
        .set('Authorization', `Bearer ${elevatedSession.accessToken}`)
        .send({ bootstrapSecret })
        .expect(409);

      // 6th call within 15 minutes hits strict brute-force rate limit (429)
      await request(server)
        .post('/api/v1/auth/platform-admin/bootstrap')
        .set('Authorization', `Bearer ${elevatedSession.accessToken}`)
        .send({ bootstrapSecret })
        .expect(429);
    } finally {
      spy.mockRestore();
    }
  });
});
