import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@salesflow/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';

describe('Foundation API (e2e)', () => {
  let app: INestApplication;

  const mockPrisma = {
    $connect: jest.fn().mockResolvedValue(undefined),
    $disconnect: jest.fn().mockResolvedValue(undefined),
    ping: jest.fn().mockResolvedValue(true),
    withSystemContext: jest.fn(async (fn: (tx: unknown) => Promise<unknown>) => fn({})),
    withRlsContext: jest.fn(async (_ctx: unknown, fn: (tx: unknown) => Promise<unknown>) => fn({})),
  };

  const mockRedis = {
    ping: jest.fn().mockResolvedValue('PONG'),
    getClient: jest.fn().mockReturnValue({ status: 'end' }),
    onModuleInit: jest.fn().mockResolvedValue(undefined),
    onModuleDestroy: jest.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.WORKER_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    process.env.LOG_PRETTY = 'false';
    process.env.SWAGGER_ENABLED = 'true';
    process.env.DATABASE_URL =
      process.env.DATABASE_URL ||
      'postgresql://salesflow:salesflow_test@localhost:5432/salesflow_test?schema=public';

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
      .useValue(mockPrisma)
      .overrideProvider(RedisService)
      .useValue(mockRedis)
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
        enqueueAuthEmail: jest.fn().mockResolvedValue({ jobId: '1' }),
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
  });

  it('GET /api/health/live returns liveness status and x-request-id', async () => {
    const res = await request(app.getHttpServer()).get('/api/health/live').expect(200);
    expect(res.headers['x-request-id']).toBeDefined();
    expect(res.body.status).toBe('ok');
  });

  it('GET /api/health/ready returns ok when dependencies respond', async () => {
    const res = await request(app.getHttpServer()).get('/api/health/ready').expect(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.info.database.status).toBe('up');
    expect(res.body.info.redis.status).toBe('up');
  });

  it('GET /api/v1/system/info returns enveloped runtime metadata', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/system/info').expect(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.apiVersion).toBe('1');
    expect(res.body.meta.version).toBe('1');
    expect(res.body.meta.requestId).toBeDefined();
  });

  it('POST /api/v1/tenants rejects unauthenticated requests with 401', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .send({ name: 'Acme Corp', slug: 'acme-corp' })
      .expect(401);

    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('GET /api/docs-json serves OpenAPI specification with Bearer security scheme', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    expect(res.body.openapi).toBeDefined();
    expect(res.body.paths['/api/v1/auth/login']).toBeDefined();
    expect(res.body.components.securitySchemes.bearer).toBeDefined();
  });
});
