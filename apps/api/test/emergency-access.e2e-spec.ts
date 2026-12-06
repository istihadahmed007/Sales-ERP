import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@salesflow/shared';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { AuthMailJobPayload } from '../src/infrastructure/queue/processors/auth-mailer.processor';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

function extractToken(actionUrl: string): string {
  return new URL(actionUrl).searchParams.get('token') ?? '';
}

describe('Emergency Access Recovery Flow (e2e)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;
  const sentEmails: Array<{ jobName: string; payload: AuthMailJobPayload }> = [];
  const emergencyCode = 'E2E-Strong-Emergency-Code-9876543210';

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
      EMERGENCY_ACCESS_ENABLED: 'true',
      EMERGENCY_ACCESS_CODE: emergencyCode,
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
        enqueueAuthEmail: jest.fn(async (_jobName: string, payload: AuthMailJobPayload) => {
          sentEmails.push({ jobName: _jobName, payload });
          return { jobId: `mail-${sentEmails.length}` };
        }),
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: '1' }),
        getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: {} }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  async function registerUser(email: string, verify: boolean) {
    const before = sentEmails.length;
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({ email, password: 'StrongUserPass#2026', firstName: 'Recovery', lastName: 'User' })
      .expect(201);

    if (verify) {
      const mail = sentEmails.slice(before).find((m) => m.payload.template === 'verify-email')!;
      await request(app.getHttpServer())
        .post('/api/v1/auth/verify-email')
        .send({ token: extractToken(mail.payload.actionUrl) })
        .expect(200);
    }
  }

  it('enforces origin check, unverified/suspended rejection, generic invalid errors, rate limiting, session cookies, and audit logs', async () => {
    const server = app.getHttpServer();

    await registerUser('verified.e2e@acme.test', true);
    await registerUser('unverified.e2e@acme.test', false);
    await registerUser('suspended.e2e@acme.test', true);

    const suspendedRow = prisma.state.users.find((u) => u.email === 'suspended.e2e@acme.test')!;
    suspendedRow.status = 'SUSPENDED' as never;

    // 1. Rejects cross-origin request
    await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://evil.attacker.test')
      .send({
        email: 'verified.e2e@acme.test',
        emergencyCode,
        deviceName: 'Browser',
      })
      .expect(403);

    // 2. Rejects unverified and suspended users
    await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://erp.test.local')
      .set('x-forwarded-for', '198.51.100.11')
      .send({
        email: 'unverified.e2e@acme.test',
        emergencyCode,
        deviceName: 'Browser',
      })
      .expect(403);

    await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://erp.test.local')
      .set('x-forwarded-for', '198.51.100.12')
      .send({
        email: 'suspended.e2e@acme.test',
        emergencyCode,
        deviceName: 'Browser',
      })
      .expect(403);

    // 3. Same generic error for invalid email vs invalid code
    const wrongCodeRes = await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://erp.test.local')
      .set('x-forwarded-for', '198.51.100.13')
      .send({
        email: 'verified.e2e@acme.test',
        emergencyCode: 'wrong-code-123',
        deviceName: 'Browser',
      })
      .expect(401);

    const wrongEmailRes = await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://erp.test.local')
      .set('x-forwarded-for', '198.51.100.14')
      .send({
        email: 'nobody@acme.test',
        emergencyCode,
        deviceName: 'Browser',
      })
      .expect(401);

    expect(wrongCodeRes.body.error.message).toBe(wrongEmailRes.body.error.message);

    // 4. Successful emergency login for verified active user sets HttpOnly refresh cookie & issues valid session
    const successRes = await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://erp.test.local')
      .set('x-forwarded-for', '198.51.100.15')
      .set('user-agent', 'RecoveryAgent/1.0')
      .send({
        email: 'verified.e2e@acme.test',
        emergencyCode,
        deviceName: 'Emergency Recovery Workstation',
      })
      .expect(200);

    expect(successRes.body.data.emergencyAccessUsed).toBe(true);
    expect(successRes.body.data.remediationRequired).toBe(true);
    expect(successRes.body.data.user.isPlatformOperator).toBe(false);
    expect(JSON.stringify(successRes.body)).not.toContain(emergencyCode);

    const setCookieHeader = successRes.headers['set-cookie'] as string[] | string | undefined;
    const joinedCookies = Array.isArray(setCookieHeader)
      ? setCookieHeader.join(';')
      : String(setCookieHeader ?? '');
    expect(joinedCookies).toContain('sf_refresh_token=');
    expect(joinedCookies).toContain('HttpOnly');

    // Issued accessToken works on protected endpoint, remains non-operator
    await request(server)
      .get('/api/v1/me')
      .set('Authorization', `Bearer ${successRes.body.data.accessToken}`)
      .expect(200);
    await request(server)
      .get('/api/v1/platform-admin/me')
      .set('Authorization', `Bearer ${successRes.body.data.accessToken}`)
      .expect(403);

    // Audit log recorded
    const emergencyAudits = prisma.state.auditLogs.filter((a) =>
      String(a.action).startsWith('AUTH_EMERGENCY_ACCESS_'),
    );
    expect(emergencyAudits.some((a) => a.action === 'AUTH_EMERGENCY_ACCESS_SUCCESS')).toBe(true);
    const successAudit = emergencyAudits.find((a) => a.action === 'AUTH_EMERGENCY_ACCESS_SUCCESS')!;
    expect(successAudit.ipAddress).toBe('198.51.100.15');
    expect(successAudit.userAgent).toBe('RecoveryAgent/1.0');
    expect(successAudit.metadata.reasonCode).toBe('emergency_access_granted');

    // 5. Strict 5-attempt rate limit per IP
    for (let i = 0; i < 5; i++) {
      await request(server)
        .post('/api/v1/auth/emergency-access')
        .set('Origin', 'https://erp.test.local')
        .set('x-forwarded-for', '203.0.113.200')
        .send({
          email: `flood-${i}@acme.test`,
          emergencyCode: 'wrong-code',
          deviceName: 'Browser',
        })
        .expect(401);
    }
    await request(server)
      .post('/api/v1/auth/emergency-access')
      .set('Origin', 'https://erp.test.local')
      .set('x-forwarded-for', '203.0.113.200')
      .send({
        email: 'verified.e2e@acme.test',
        emergencyCode,
        deviceName: 'Browser',
      })
      .expect(429);
  });
});
