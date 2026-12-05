import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@salesflow/shared';
import crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuthMailJobPayload } from '../src/infrastructure/queue/processors/auth-mailer.processor';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

function extractToken(actionUrl: string): string {
  return new URL(actionUrl).searchParams.get('token') ?? '';
}

describe('Production Readiness Audit — Security, Concurrency, Parity, Monitoring & Load (e2e)', () => {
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
    process.env.AUTH_RATE_LIMIT_MAX = '5000';
    process.env.DATABASE_URL ||= 'postgresql://127.0.0.1:5432/salesflow_e2e_mock?schema=public';
    process.env.JWT_ACCESS_SECRET ||= crypto.randomBytes(32).toString('hex');
    process.env.JWT_REFRESH_SECRET ||= crypto.randomBytes(32).toString('hex');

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
        enqueueAuthEmail: jest.fn(async (jobName: string, payload: AuthMailJobPayload) => {
          sentEmails.push({ jobName, payload });
          return { jobId: `mail-${sentEmails.length}` };
        }),
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: 'evt-1' }),
        enqueueWorkflowStep: jest.fn().mockResolvedValue({ jobId: 'wf-1' }),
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

  async function signupVerifyAndLogin(email: string, password: string, firstName: string, lastName: string) {
    const server = app.getHttpServer();
    const before = sentEmails.length;
    await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password, firstName, lastName })
      .expect(201);

    const verifyMail = sentEmails.slice(before).find((m) => m.payload.template === 'verify-email');
    await request(server)
      .post('/api/v1/auth/verify-email')
      .send({ token: extractToken(verifyMail!.payload.actionUrl) })
      .expect(200);

    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password, deviceType: 'WEB' })
      .expect(200);

    return loginRes.body.data as {
      user: { id: string; email: string; displayName: string };
      accessToken: string;
    };
  }

  it('validates isolation, concurrency locks, GL balancing, AI boundaries, web/mobile contracts, telemetry, and HTTP load throughput', async () => {
    const server = app.getHttpServer();

    const ownerA = await signupVerifyAndLogin('audit-owner-a@erp.test', 'AuditPass#2026!', 'Owner', 'A');
    const clerkBranch1 = await signupVerifyAndLogin('audit-clerk-b1@erp.test', 'AuditPass#2026!', 'Clerk', 'B1');
    const ownerB = await signupVerifyAndLogin('audit-owner-b@erp.test', 'AuditPass#2026!', 'Owner', 'B');

    // Setup Tenant A with 2 companies and 2 branches + Tenant B isolated
    const tARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Audit Corp A', slug: 'audit-corp-a', defaultCurrency: 'USD' })
      .expect(201);
    const tenantAId = tARes.body.data.id as string;

    const comp1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'CMP1', legalName: 'Company One', displayName: 'Company 1', baseCurrency: 'USD' })
      .expect(201);
    const company1Id = comp1Res.body.data.id as string;

    const comp2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'CMP2', legalName: 'Company Two', displayName: 'Company 2', baseCurrency: 'USD' })
      .expect(201);
    const company2Id = comp2Res.body.data.id as string;

    const br1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${company1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-1', name: 'Branch One', type: 'RETAIL_STORE', isHeadquarters: true })
      .expect(201);
    const branch1Id = br1Res.body.data.id as string;

    const br2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${company1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-2', name: 'Branch Two', type: 'RETAIL_STORE', isHeadquarters: false })
      .expect(201);
    const branch2Id = br2Res.body.data.id as string;

    const tBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ name: 'Audit Corp B', slug: 'audit-corp-b', defaultCurrency: 'USD' })
      .expect(201);
    const tenantBId = tBRes.body.data.id as string;

    for (const moduleKey of ['CRM', 'INVENTORY', 'ACCOUNTING', 'SALES', 'WORKFLOW_AUTOMATION', 'AI_COPILOT']) {
      await request(server)
        .put(`/api/v1/business-modules/tenants/${tenantAId}`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ moduleKey, status: 'ENABLED' })
        .expect(200);
    }

    // Invite Branch 1 Staff clerk
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const staffRole = (rolesRes.body.data as Array<{ id: string; key: string }>).find((r) => r.key === 'STAFF')!;
    const sentBefore = sentEmails.length;
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ email: clerkBranch1.user.email, roleId: staffRole.id, scopeType: 'BRANCH', companyId: company1Id, branchId: branch1Id })
      .expect(201);
    const invMail = sentEmails.slice(sentBefore).find((m) => m.payload.template === 'tenant-invitation')!;
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${clerkBranch1.accessToken}`)
      .send({ token: extractToken(invMail.payload.actionUrl) })
      .expect(200);

    // 1. Multi-tenant, company & branch isolation + Auth boundary
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', 'Bearer tampered.jwt.token')
      .expect(401);

    await request(server)
      .get(`/api/v1/tenants/${tenantBId}/crm/leads`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${clerkBranch1.accessToken}`)
      .send({ companyId: company2Id, partyType: 'CUSTOMER', name: 'Blocked Cross Company' })
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${clerkBranch1.accessToken}`)
      .send({ companyId: company1Id, branchId: branch2Id, partyType: 'CUSTOMER', name: 'Blocked Cross Branch' })
      .expect(403);

    // 2. Concurrent Lead Conversion CAS guard: only 1 conversion succeeds
    const leadRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: company1Id,
        branchId: branch1Id,
        title: 'Concurrency Lead Deal',
        fullName: 'Lead Target',
        email: 'lead-conc@erp.test',
      })
      .expect(201);
    const leadId = leadRes.body.data.id as string;

    const convertOutcomes = await Promise.all([
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/crm/leads/${leadId}/convert`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ partyType: 'CUSTOMER' }),
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/crm/leads/${leadId}/convert`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ partyType: 'CUSTOMER' }),
    ]);
    const convStatuses = convertOutcomes.map((r) => r.status).sort();
    expect(convStatuses).toEqual([201, 409]);
    const convertedCustomerId = convertOutcomes.find((r) => r.status === 201)!.body.data.party.id as string;
    expect(prisma.state.crmParties.filter((p) => p.convertedFromLeadId === leadId)).toHaveLength(1);

    // 3. Concurrent Stock Reservation Oversell Prevention + Concurrent Order Confirm CAS
    const whRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: company1Id, branchId: branch1Id, code: 'WH-1', name: 'Main WH', isDefault: true })
      .expect(201);
    const whId = whRes.body.data.id as string;

    const prodRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: company1Id, sku: 'CONC-SKU', name: 'Server Blade', costPrice: 50, sellingPrice: 150 })
      .expect(201);
    const prodId = prodRes.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: company1Id,
        warehouseId: whId,
        reason: 'OPENING_BALANCE',
        items: [{ productId: prodId, quantityDelta: 5, unitCost: 50 }],
      })
      .expect(201);

    // Fire 3 concurrent reservations for qty=3 against 5 available: only 1 can succeed (total <= 5)
    const resAttempts = await Promise.all([1, 2, 3].map((idx) =>
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/inventory/reservations`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({
          companyId: company1Id,
          warehouseId: whId,
          productId: prodId,
          quantity: 3,
          referenceType: 'CONC_TEST',
          referenceId: `REF-${idx}`,
          idempotencyKey: `CONC-RES-${idx}`,
        }),
    ));
    const res201Count = resAttempts.filter((r) => r.status === 201).length;
    expect(res201Count).toBe(1);
    const stockBal = prisma.state.stockBalances.find((b) => b.productId === prodId && b.warehouseId === whId)!;
    expect(Number(stockBal.quantityOnHand) - Number(stockBal.quantityReserved)).toBeGreaterThanOrEqual(0);
    expect(Number(stockBal.quantityReserved)).toBe(3);

    // Concurrent order confirm on same order (only 2 remaining units -> create SO qty=2)
    const orderRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/orders`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: company1Id,
        branchId: branch1Id,
        customerId: convertedCustomerId,
        warehouseId: whId,
        orderDate: '2026-12-01T00:00:00.000Z',
        lines: [{ productId: prodId, quantity: 2 }],
      })
      .expect(201);
    const orderId = orderRes.body.data.id as string;

    const confAttempts = await Promise.all([
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/sales/orders/${orderId}/confirm`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ reserveStock: true }),
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/sales/orders/${orderId}/confirm`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ reserveStock: true }),
    ]);
    const confStatuses = confAttempts.map((r) => r.status).sort();
    expect(confStatuses[0]).toBe(201);
    expect([400, 409]).toContain(confStatuses[1]);

    // 4. Accounting GL Balance + Partial & Duplicate Payments + Concurrent Allocation CAS
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bootstrap`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: company1Id, fiscalYear: 2026 })
      .expect(201);

    const banksRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/bank-accounts?companyId=${company1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const bankId = (banksRes.body.data as Array<{ id: string }>)[0]!.id;

    const invRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/invoices`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        salesOrderId: orderId,
        issueDate: '2026-12-02T00:00:00.000Z',
        dueDate: '2026-12-17T00:00:00.000Z',
      })
      .expect(201);
    const invoiceId = invRes.body.data.id as string;
    expect(Number(invRes.body.data.balanceAmount)).toBe(300);

    // Clerk lacks sales:payment:manage
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments`)
      .set('Authorization', `Bearer ${clerkBranch1.accessToken}`)
      .send({
        companyId: company1Id,
        branchId: branch1Id,
        customerId: convertedCustomerId,
        bankAccountId: bankId,
        amount: 100,
        idempotencyKey: 'blocked-staff-pay',
      })
      .expect(403);

    // Owner records partial payment $100 with duplicate idempotencyKey test
    const payIdem = `IDEM-PAY-${crypto.randomUUID()}`;
    const p1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: company1Id,
        branchId: branch1Id,
        customerId: convertedCustomerId,
        bankAccountId: bankId,
        amount: 100,
        idempotencyKey: payIdem,
        allocations: [{ salesInvoiceId: invoiceId, allocatedAmount: 100 }],
      })
      .expect(201);
    expect(p1Res.body.data.receiptNumber).toMatch(/^RCPT-/);

    // Exact replay with same idempotencyKey returns 409 Conflict
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: company1Id,
        branchId: branch1Id,
        customerId: convertedCustomerId,
        bankAccountId: bankId,
        amount: 100,
        idempotencyKey: payIdem,
      })
      .expect(409);

    // Unallocated $250 payment -> fire 2 concurrent allocations of $150 each against remaining balance $200
    const p2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: company1Id,
        branchId: branch1Id,
        customerId: convertedCustomerId,
        bankAccountId: bankId,
        amount: 250,
        idempotencyKey: `IDEM-PAY-2-${crypto.randomUUID()}`,
      })
      .expect(201);
    const p2Id = p2Res.body.data.id as string;

    const allocOutcomes = await Promise.all([
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/sales/payments/${p2Id}/allocate`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ allocations: [{ salesInvoiceId: invoiceId, allocatedAmount: 150 }] }),
      request(server)
        .post(`/api/v1/tenants/${tenantAId}/sales/payments/${p2Id}/allocate`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ allocations: [{ salesInvoiceId: invoiceId, allocatedAmount: 150 }] }),
    ]);
    const allocStatuses = allocOutcomes.map((r) => r.status).sort();
    expect(allocStatuses[0]).toBe(201);
    expect([400, 409]).toContain(allocStatuses[1]);

    const invAfter = prisma.state.salesInvoices.find((i) => i.id === invoiceId)!;
    expect(Number(invAfter.balanceAmount)).toBe(50);

    // Verify Double-Entry Trial Balance Invariant (Debits === Credits)
    const trialRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/trial-balance?companyId=${company1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(trialRes.body.data.isBalanced).toBe(true);
    expect(Number(trialRes.body.data.totalDebitBalance)).toBeCloseTo(
      Number(trialRes.body.data.totalCreditBalance),
      2,
    );
    expect(Number(trialRes.body.data.totalDebitBalance)).toBeGreaterThan(0);

    // 5. AI Permission & SQL Injection Boundary
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/ai/ask`)
      .set('Authorization', `Bearer ${clerkBranch1.accessToken}`)
      .send({ companyId: company1Id, question: 'How much did we sell this month?' })
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/ai/ask`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: company1Id, question: 'SELECT password_hash FROM users;' })
      .expect(403);

    // 6. Web & Mobile Contract Parity Assertions on real API JSON responses
    const [branchesResp, partiesResp, leadsResp, stockResp, alertsResp, summaryResp, approvalsResp] =
      await Promise.all([
        request(server).get(`/api/v1/tenants/${tenantAId}/companies/${company1Id}/branches`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
        request(server).get(`/api/v1/tenants/${tenantAId}/crm/parties?companyId=${company1Id}`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
        request(server).get(`/api/v1/tenants/${tenantAId}/crm/leads?companyId=${company1Id}`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
        request(server).get(`/api/v1/tenants/${tenantAId}/inventory/stock?companyId=${company1Id}`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
        request(server).get(`/api/v1/tenants/${tenantAId}/inventory/alerts?companyId=${company1Id}`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
        request(server).get(`/api/v1/tenants/${tenantAId}/sales/reports/summary?companyId=${company1Id}`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
        request(server).get(`/api/v1/tenants/${tenantAId}/workflows/approvals?companyId=${company1Id}`).set('Authorization', `Bearer ${ownerA.accessToken}`).expect(200),
      ]);

    expect(branchesResp.body.data[0]).toHaveProperty('isHeadquarters');
    expect(Array.isArray(partiesResp.body.data)).toBe(true);
    expect(partiesResp.body.pagination).toHaveProperty('total');
    expect(Array.isArray(leadsResp.body.data)).toBe(true);
    expect(leadsResp.body.pagination).toHaveProperty('total');
    expect(Array.isArray(stockResp.body.data)).toBe(true);
    expect(stockResp.body.pagination).toHaveProperty('total');
    expect(Array.isArray(alertsResp.body.data)).toBe(true);
    expect(summaryResp.body.data).toHaveProperty('kpis.grossInvoiced');
    expect(summaryResp.body.data).toHaveProperty('kpis.totalPaymentsCollected');
    expect(Array.isArray(approvalsResp.body.data)).toBe(true);

    // 7. Ephemeral Real HTTP Load Benchmark & Error Monitoring Verification
    await app.listen(0, '127.0.0.1');
    const addr = app.getHttpServer().address() as { port: number };
    const { runLoadBenchmark } = await import('../../../scripts/load-test.mjs');
    const loadResult = await runLoadBenchmark({
      baseUrl: `http://127.0.0.1:${addr.port}`,
      paths: [
        '/api/health/live',
        '/api/v1/system/info',
        `/api/v1/tenants/${tenantAId}/sales/reports/summary?companyId=${company1Id}`,
      ],
      headers: { Authorization: `Bearer ${ownerA.accessToken}` },
      concurrency: 8,
      durationMs: 3500,
      maxRequests: 35,
    });

    expect(loadResult.totalRequests).toBeGreaterThanOrEqual(30);
    expect(loadResult.transportErrors).toBe(0);
    expect(loadResult.statusCounts['429'] ?? 0).toBe(0);
    expect(loadResult.latencyMs.p95).toBeLessThan(1000);

    await request(server)
      .get('/api/v1/system/monitoring')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    const ownerDb = prisma.state.users.find((u) => u.id === ownerA.user.id);
    if (!ownerDb) throw new Error('Missing ownerA in memory DB');
    ownerDb.isPlatformOperator = true;

    const monRes = await request(server)
      .get('/api/v1/system/monitoring')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    ownerDb.isPlatformOperator = false;
    expect(monRes.body.data.requests.total).toBeGreaterThanOrEqual(loadResult.totalRequests);
    expect(monRes.body.data.requests.status5xx).toBe(0);
  });
});
