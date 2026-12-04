import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DOMAIN_EVENT_NAMES, QUEUE_NAMES } from '@salesflow/shared';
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

describe('Double-Entry Accounting Engine, Posting Rules & Financial Reports (e2e)', () => {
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

  it('executes complete GL lifecycle, posting rules, FX settlements, bank reconciliation, actual-ledger financial statements, period close, and strict isolation', async () => {
    const server = app.getHttpServer();

    const ownerA = await signupVerifyAndLogin('acct-owner@alpha.example', 'AcctOwner#2026!', 'Alice', 'CFO');
    const branchMgrA = await signupVerifyAndLogin('acct-bm@alpha.example', 'AcctBm#2026!', 'Bob', 'BranchMgr');
    const staffA = await signupVerifyAndLogin('acct-staff@alpha.example', 'AcctStaff#2026!', 'Sam', 'SalesRep');
    const outsiderB = await signupVerifyAndLogin('acct-out@beta.example', 'AcctBeta#2026!', 'Eve', 'Competitor');

    // 1. Provision Tenants, Companies & Branches
    const tARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Alpha Finance Group', slug: 'alpha-fin' })
      .expect(201);
    const tenantAId = tARes.body.data.id as string;

    const tBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .send({ name: 'Beta Corp', slug: 'beta-fin' })
      .expect(201);
    const tenantBId = tBRes.body.data.id as string;

    const c1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'FIN-1', legalName: 'Alpha Trading Ltd', displayName: 'Alpha Trading', baseCurrency: 'USD' })
      .expect(201);
    const companyA1Id = c1Res.body.data.id as string;

    const c2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'FIN-2', legalName: 'Alpha Aviation Ltd', displayName: 'Alpha Aviation', baseCurrency: 'USD' })
      .expect(201);
    const companyA2Id = c2Res.body.data.id as string;

    const br1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-01', name: 'Main Store' })
      .expect(201);
    const branch1Id = br1Res.body.data.id as string;

    // 2. Module Entitlement Guard + Company Override
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/accounts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    for (const moduleKey of ['ACCOUNTING', 'INVENTORY', 'CRM']) {
      await request(server)
        .put(`/api/v1/business-modules/tenants/${tenantAId}`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ moduleKey, status: 'ENABLED' })
        .expect(200);
    }

    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'ACCOUNTING', isEnabled: false })
      .expect(200);
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/accounts?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);
    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'ACCOUNTING', isEnabled: true })
      .expect(200);

    // 3. Onboard Branch Manager & Staff in Branch 1
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const roles = rolesRes.body.data as Array<{ id: string; key: string }>;
    const bmRole = roles.find((r) => r.key === 'BRANCH_MANAGER')!;
    const staffRole = roles.find((r) => r.key === 'STAFF')!;

    for (const [email, roleId, user] of [
      ['acct-bm@alpha.example', bmRole.id, branchMgrA],
      ['acct-staff@alpha.example', staffRole.id, staffA],
    ] as const) {
      const mailBefore = sentEmails.length;
      await request(server)
        .post(`/api/v1/tenants/${tenantAId}/invitations`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ email, roleId, scopeType: 'BRANCH', companyId: companyA1Id, branchId: branch1Id })
        .expect(201);
      const invMail = sentEmails.slice(mailBefore).find((m) => m.payload.template === 'tenant-invitation');
      await request(server)
        .post('/api/v1/invitations/accept')
        .set('Authorization', `Bearer ${user.accessToken}`)
        .send({ token: extractToken(invMail!.payload.actionUrl) })
        .expect(200);
    }

    // 4. Bootstrap COA, Fiscal Periods (2026), Bank Account, and Posting Rules
    const bootRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bootstrap`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, fiscalYear: 2026 })
      .expect(201);
    expect(bootRes.body.data.accountCount).toBe(20);

    const accountsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/accounts?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const accounts = accountsRes.body.data as Array<{ id: string; code: string }>;
    const accByCode = (code: string) => accounts.find((a) => a.code === code)!.id;

    const banksRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/bank-accounts?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const mainBankId = banksRes.body.data[0].id as string;

    const periodsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/fiscal-periods?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const novPeriod = (periodsRes.body.data as Array<{ id: string; code: string }>).find(
      (p) => p.code === '2026-11',
    )!;

    // 5. Tax Configuration + FX Rate + Header Account Guard
    const taxRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/tax-rates`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, code: 'VAT15', name: 'Standard VAT 15%', ratePercent: 15 })
      .expect(201);
    const vatTaxId = taxRes.body.data.id as string;

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/accounting/tax-rates/${vatTaxId}/accounts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        outputAccountId: accByCode('2100'),
        inputAccountId: accByCode('1250'),
      })
      .expect(200);

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/accounting/exchange-rates`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        fromCurrency: 'EUR',
        toCurrency: 'USD',
        rate: 1.1,
        effectiveDate: '2026-11-01T00:00:00.000Z',
      })
      .expect(200);

    const hdrAccRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/accounts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        code: '1900-HDR',
        name: 'Asset Group Header',
        accountType: 'ASSET',
        normalBalance: 'DEBIT',
        allowPosting: false,
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        entryDate: '2026-11-02T00:00:00.000Z',
        description: 'Cannot post to summary account',
        postImmediately: true,
        lines: [
          { accountId: hdrAccRes.body.data.id, debitAmount: 100, creditAmount: 0 },
          { accountId: accByCode('3000'), debitAmount: 0, creditAmount: 100 },
        ],
      })
      .expect(400);

    // 6. Owner Capital Injection ($10,000 Dr Bank 1010 / Cr Capital 3000)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        entryDate: '2026-11-02T00:00:00.000Z',
        description: 'Initial Equity Funding',
        postImmediately: true,
        lines: [
          { accountId: accByCode('1010'), debitAmount: 10000, creditAmount: 0 },
          { accountId: accByCode('3000'), debitAmount: 0, creditAmount: 10000 },
        ],
      })
      .expect(201);

    // 7. Manual Journal Approval Controls + Immutability & Reversal Entry
    // Unbalanced rejected -> 400
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        entryDate: '2026-11-04T00:00:00.000Z',
        description: 'Bad unbalanced journal',
        lines: [
          { accountId: accByCode('6000'), debitAmount: 100, creditAmount: 0 },
          { accountId: accByCode('1000'), debitAmount: 0, creditAmount: 90 },
        ],
      })
      .expect(400);

    // Branch manager submits balanced entry requiring approval
    const pendingJeRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        entryDate: '2026-11-05T00:00:00.000Z',
        description: 'Office Supplies Adjustment (to be reversed)',
        requiresApproval: true,
        lines: [
          { accountId: accByCode('6000'), debitAmount: 120, creditAmount: 0 },
          { accountId: accByCode('1000'), debitAmount: 0, creditAmount: 120 },
        ],
      })
      .expect(201);
    const pendingJeId = pendingJeRes.body.data.id as string;

    // Staff & Branch Manager cannot approve -> 403
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals/${pendingJeId}/approve`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({})
      .expect(403);

    // Cannot post unapproved entry -> 403
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals/${pendingJeId}/post`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals/${pendingJeId}/approve`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals/${pendingJeId}/post`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);

    // Reverse posted journal -> swaps Dr/Cr cleanly, blocks double-reversal
    const revRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals/${pendingJeId}/reverse`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ reversalDate: '2026-11-06T00:00:00.000Z', reason: 'Entered by mistake' })
      .expect(201);
    expect(revRes.body.data.isReversal).toBe(true);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals/${pendingJeId}/reverse`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(400);

    // 8. Customers & Sales / Credit Note / Multi-Currency EUR Settlement (FX Gain +$5)
    const custRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        partyType: 'CUSTOMER',
        name: 'Horizon Retail Client',
        paymentTermsDays: 15,
      })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    // Domestic Sale: $1000 + $150 VAT = $1150, plus $400 COGS
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/ar-invoices`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        partyId: customerId,
        issueDate: '2026-11-10T00:00:00.000Z',
        amount: 1000,
        taxRateId: vatTaxId,
        cogsAmount: 400,
      })
      .expect(201);

    // Customer Credit Note: $100 + $15 VAT = $115
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/ar-invoices`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        partyId: customerId,
        documentType: 'CREDIT_NOTE',
        issueDate: '2026-11-11T00:00:00.000Z',
        amount: 100,
        taxRateId: vatTaxId,
      })
      .expect(201);

    // Foreign Currency EUR Sale: EUR 100 @ 1.10 ($110 USD base) -> Paid EUR 100 @ 1.15 ($115 USD) = +$5 FX Gain
    const eurInvRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/ar-invoices`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        partyId: customerId,
        issueDate: '2026-11-12T00:00:00.000Z',
        currency: 'EUR',
        amount: 100,
      })
      .expect(201);
    const eurInvId = eurInvRes.body.data.id as string;
    expect(Number(eurInvRes.body.data.baseTotalAmount)).toBe(110);

    const eurPayRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/payments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        paymentType: 'CUSTOMER_RECEIPT',
        partyId: customerId,
        bankAccountId: mainBankId,
        paymentDate: '2026-11-14T00:00:00.000Z',
        currency: 'EUR',
        exchangeRate: 1.15,
        amount: 100,
        allocations: [{ arInvoiceId: eurInvId, allocatedAmount: 100 }],
      })
      .expect(201);
    const eurPaymentId = eurPayRes.body.data.id as string;
    expect(Number(eurPayRes.body.data.allocations[0].fxGainLoss)).toBe(5);

    // 9. Inventory GRN Event -> Accounting GL Posting -> AP Bill -> Supplier Payment
    const supRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/suppliers`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, name: 'Global Tech Supply' })
      .expect(201);
    const supplierId = supRes.body.data.id as string;

    const whRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, branchId: branch1Id, code: 'WH-01', name: 'Store WH' })
      .expect(201);
    const whId = whRes.body.data.id as string;

    const prodRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, sku: 'POS-99', name: 'POS Unit', costPrice: 50, sellingPrice: 120 })
      .expect(201);

    const poRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-orders`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whId,
        supplierId,
        items: [{ productId: prodRes.body.data.id, quantityOrdered: 12, unitCost: 50 }],
      })
      .expect(201);
    const poId = poRes.body.data.id as string;
    const poItemId = poRes.body.data.items[0].id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-orders/${poId}/issue`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);

    const grnRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/goods-receipts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        purchaseOrderId: poId,
        items: [{ purchaseOrderItemId: poItemId, receivedQuantity: 12, unitCost: 50 }],
      })
      .expect(201);

    const invEventsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/domain-events?companyId=${companyA1Id}&eventName=${DOMAIN_EVENT_NAMES.PROCUREMENT_GRN_POSTED}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const grnEvtId = invEventsRes.body.data[0].id as string;

    // Post Inventory Valuation GRN Event into GL (Dr Inventory $600 / Cr GRNI $600)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/events/${grnEvtId}/post`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);

    // Duplicate event GL posting blocked (409)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/events/${grnEvtId}/post`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(409);

    // Record Supplier AP Bill ($600 + VAT 15% = $690) and Pay ($690)
    const billRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/ap-bills`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        partyId: supplierId,
        purchaseOrderId: poId,
        goodsReceiptId: grnRes.body.data.id,
        issueDate: '2026-11-15T00:00:00.000Z',
        amount: 600,
        taxRateId: vatTaxId,
      })
      .expect(201);
    const billId = billRes.body.data.id as string;

    const supPayRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/payments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        paymentType: 'SUPPLIER_PAYMENT',
        partyId: supplierId,
        bankAccountId: mainBankId,
        paymentDate: '2026-11-16T00:00:00.000Z',
        amount: 690,
        allocations: [{ apBillId: billId, allocatedAmount: 690 }],
      })
      .expect(201);
    const supPaymentId = supPayRes.body.data.id as string;

    // 10. Expense Workflow (Staff submits -> Staff blocked approve -> BM approves & posts $200 + $30 VAT)
    const expRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/expenses`)
      .set('Authorization', `Bearer ${staffA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        expenseAccountId: accByCode('6000'),
        taxRateId: vatTaxId,
        expenseDate: '2026-11-17T00:00:00.000Z',
        amount: 200,
        description: 'Branch Internet & Utilities',
      })
      .expect(201);
    const expenseId = expRes.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/expenses/${expenseId}/approve-post`)
      .set('Authorization', `Bearer ${staffA.accessToken}`)
      .send({})
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/expenses/${expenseId}/approve-post`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({})
      .expect(201);

    // 11. Salesperson Commission (5% on $1000 = $50 accrued & paid via bank)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/commissions`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        salespersonUserId: staffA.user.id,
        sourceRef: 'INV-SALE-1',
        baseSalesAmount: 1000,
        commissionRatePercent: 5,
        postingDate: '2026-11-18T00:00:00.000Z',
        bankAccountId: mainBankId,
      })
      .expect(201);

    // 12. Bank Reconciliation: EUR receipt (+$115), Supplier pay (-$690), Bank Fee (-$15 adjustment -> 6300)
    const stmtRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bank-statements`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        bankAccountId: mainBankId,
        statementDate: '2026-11-25T00:00:00.000Z',
        openingBalance: 10000,
        closingBalance: 9410,
        lines: [
          { lineDate: '2026-11-14T00:00:00.000Z', description: 'EUR Wire Receipt', amount: 115 },
          { lineDate: '2026-11-16T00:00:00.000Z', description: 'Supplier Wire', amount: -690 },
          { lineDate: '2026-11-25T00:00:00.000Z', description: 'Monthly Wire Fee', amount: -15 },
        ],
      })
      .expect(201);
    const stmtId = stmtRes.body.data.id as string;
    const stmtLines = stmtRes.body.data.lines as Array<{ id: string; amount: number }>;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bank-statements/${stmtId}/match`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ statementLineId: stmtLines[0]!.id, paymentId: eurPaymentId })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bank-statements/${stmtId}/match`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ statementLineId: stmtLines[1]!.id, paymentId: supPaymentId })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bank-statements/${stmtId}/match`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ statementLineId: stmtLines[2]!.id, adjustmentAccountId: accByCode('6300') })
      .expect(201);

    const completedStmt = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bank-statements/${stmtId}/complete`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);
    expect(completedStmt.body.data.status).toBe('RECONCILED');

    // 13. Financial Reports Calculated From Actual General Ledger
    const tbRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/trial-balance?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(tbRes.body.data.isBalanced).toBe(true);
    expect(tbRes.body.data.totalDebitBalance).toBe(tbRes.body.data.totalCreditBalance);
    expect(tbRes.body.data.totalDebitBalance).toBeGreaterThan(0);

    const pnlRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/profit-and-loss?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    // Rev = 1000 - 100 (CN) + 110 (EUR Sale) = 1010; COGS = 400 -> Gross = 610; OpEx = 200 + 50 + 15 - 5 (FX Gain) = 260 -> Net = 350
    expect(pnlRes.body.data.totalRevenue).toBe(1010);
    expect(pnlRes.body.data.totalCogs).toBe(400);
    expect(pnlRes.body.data.grossProfit).toBe(610);
    expect(pnlRes.body.data.totalOperatingExpenses).toBe(260);
    expect(pnlRes.body.data.netIncome).toBe(350);

    const bsBeforeClose = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/balance-sheet?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(bsBeforeClose.body.data.isBalanced).toBe(true);
    expect(bsBeforeClose.body.data.balanceDifference).toBe(0);
    expect(bsBeforeClose.body.data.currentPeriodNetIncome).toBe(350);

    const cfRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/cash-flow?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(cfRes.body.data.reconcilesWithCashLedger).toBe(true);
    expect(cfRes.body.data.financingActivities.netCashFromFinancing).toBe(10000);

    const agingRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/aging?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(agingRes.body.data.receivables.buckets.TOTAL).toBeGreaterThan(0);

    const finAuditRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/audit-logs?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(finAuditRes.body.data.length).toBeGreaterThanOrEqual(5);

    // 14. Period Closing -> Transfers $350 Net Income into Retained Earnings + Blocks Closed Period Posting
    const closeRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/fiscal-periods/${novPeriod.id}/close`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);
    expect(closeRes.body.data.netIncomeClosed).toBe(350);
    expect(closeRes.body.data.period.status).toBe('CLOSED');

    const bsAfterClose = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/balance-sheet?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(bsAfterClose.body.data.isBalanced).toBe(true);
    expect(bsAfterClose.body.data.currentPeriodNetIncome).toBe(0);
    const retainedRow = (bsAfterClose.body.data.equity as Array<{ code: string; balance: number }>).find(
      (e) => e.code === '3100',
    );
    expect(retainedRow?.balance).toBe(350);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/journals`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        entryDate: '2026-11-28T00:00:00.000Z',
        description: 'Should be rejected because November is closed',
        postImmediately: true,
        lines: [
          { accountId: accByCode('1000'), debitAmount: 10, creditAmount: 0 },
          { accountId: accByCode('4000'), debitAmount: 0, creditAmount: 10 },
        ],
      })
      .expect(403);

    // 15. Strict Multi-Tenant, Cross-Company & Role Isolation Checks
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/profit-and-loss?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/accounts?companyId=${companyA2Id}`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/fiscal-periods/${novPeriod.id}/lock`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({})
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantBId}/accounting/accounts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);
  });
});
