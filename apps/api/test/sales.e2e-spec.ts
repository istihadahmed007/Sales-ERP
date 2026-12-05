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

describe('Complete Sales Management & Cross-Module Integrations (e2e)', () => {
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

  it('executes quotation revisions/approvals, order confirm/cancel, inventory reservation/procurement backorder, partial deliveries, auto-GL invoicing/payments/allocations/credit notes/refunds/returns, commissions, targets, printable docs, notifications & reports', async () => {
    const server = app.getHttpServer();

    const ownerA = await signupVerifyAndLogin('sales-owner@a.test', 'Passw0rd123!', 'Owner', 'Alpha');
    const managerA = await signupVerifyAndLogin('sales-mgr@a.test', 'Passw0rd123!', 'Manager', 'Alpha');
    const repA = await signupVerifyAndLogin('sales-rep@a.test', 'Passw0rd123!', 'Rep', 'Alpha');
    const ownerB = await signupVerifyAndLogin('sales-owner@b.test', 'Passw0rd123!', 'Owner', 'Beta');

    const tARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Sales Group A', slug: 'sales-group-a', defaultCurrency: 'USD' })
      .expect(201);
    const tenantAId = tARes.body.data.id as string;

    const cARes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'SA1', legalName: 'Sales Alpha Corp', displayName: 'Sales Alpha', baseCurrency: 'USD' })
      .expect(201);
    const companyA1Id = cARes.body.data.id as string;

    const bARes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'HQ', name: 'Main Store', type: 'RETAIL_STORE', isHeadquarters: true })
      .expect(201);
    const branch1Id = bARes.body.data.id as string;

    // Enable CRM, INVENTORY, ACCOUNTING, and SALES modules
    for (const moduleKey of ['CRM', 'INVENTORY', 'ACCOUNTING', 'SALES']) {
      await request(server)
        .put(`/api/v1/business-modules/tenants/${tenantAId}`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ moduleKey, status: 'ENABLED' })
        .expect(200);
    }

    // Tenant B isolated org
    const tBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .send({ name: 'Sales Group B', slug: 'sales-group-b', defaultCurrency: 'USD' })
      .expect(201);
    const tenantBId = tBRes.body.data.id as string;

    // Invite Branch Manager and Sales Rep
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const roles = rolesRes.body.data as Array<{ id: string; key: string }>;
    const mgrRole = roles.find((r) => r.key === 'BRANCH_MANAGER')!;
    const staffRole = roles.find((r) => r.key === 'STAFF')!;

    for (const [invitee, roleId] of [
      [managerA, mgrRole.id],
      [repA, staffRole.id],
    ] as const) {
      const sentBefore = sentEmails.length;
      await request(server)
        .post(`/api/v1/tenants/${tenantAId}/invitations`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({ email: invitee.user.email, roleId, scopeType: 'BRANCH', companyId: companyA1Id, branchId: branch1Id })
        .expect(201);
      const invMail = sentEmails.slice(sentBefore).find((m) => m.payload.template === 'tenant-invitation');
      await request(server)
        .post('/api/v1/invitations/accept')
        .set('Authorization', `Bearer ${invitee.accessToken}`)
        .send({ token: extractToken(invMail!.payload.actionUrl) })
        .expect(200);
    }

    // 1. Setup Accounting COA + Bank + FX + Sales Target + Commission Rule
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bootstrap`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, fiscalYear: 2026 })
      .expect(201);

    const accountsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/accounts?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const glAccounts = accountsRes.body.data as Array<{ id: string; code: string }>;
    const glByCode = (code: string) => glAccounts.find((a) => a.code === code)!.id;

    const bankRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/accounting/bank-accounts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        glAccountId: glByCode('1010'),
        code: 'MAIN-BANK',
        name: 'Operating Bank',
        bankName: 'Metro Bank',
        currency: 'USD',
        isDefault: true,
      })
      .expect(201);
    const bankId = bankRes.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/targets`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        userId: repA.user.id,
        name: 'FY2026 Rep Quota',
        periodStart: '2026-01-01T00:00:00.000Z',
        periodEnd: '2026-12-31T23:59:59.000Z',
        targetAmount: 1000,
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/commission-rules`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        code: 'STD-5',
        name: 'Standard 5% On Invoice',
        ratePercent: 5,
        triggerOn: 'ON_INVOICE',
      })
      .expect(201);

    // 2. Setup CRM Customer + Lead + Catalog Price List, Tax & Warehouse Stock
    const custRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, branchId: branch1Id, partyType: 'CUSTOMER', name: 'Apex Retail Ltd', email: 'buyer@apex.test', currency: 'USD', paymentTermsDays: 15 })
      .expect(201);
    const customerId = custRes.body.data.id as string;

    const leadRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        title: 'Apex Procurement Deal',
        fullName: 'Apex Procurement Lead',
        email: 'lead@apex.test',
      })
      .expect(201);
    const leadId = leadRes.body.data.id as string;

    const taxRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/tax-rates`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, code: 'VAT10', name: 'VAT 10%', ratePercent: 10 })
      .expect(201);
    const taxId = taxRes.body.data.id as string;

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/accounting/tax-rates/${taxId}/accounts`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, outputAccountId: glByCode('2100'), inputAccountId: glByCode('1250') })
      .expect(200);

    const whRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, branchId: branch1Id, code: 'WH-HQ', name: 'HQ Warehouse', isDefault: true })
      .expect(201);
    const warehouseId = whRes.body.data.id as string;

    const prod1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, sku: 'LAP-100', name: 'Enterprise Laptop', taxRateId: taxId, costPrice: 50, sellingPrice: 200 })
      .expect(201);
    const prod1Id = prod1Res.body.data.id as string;

    const prod2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, sku: 'DOC-200', name: 'Dock Station', costPrice: 30, sellingPrice: 100 })
      .expect(201);
    const prod2Id = prod2Res.body.data.id as string;

    // Seed initial stock: 10 units of LAP-100 @ $50, 1 unit of DOC-200 @ $30
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId,
        reason: 'OPENING_BALANCE',
        items: [
          { productId: prod1Id, quantityDelta: 10, unitCost: 50 },
          { productId: prod2Id, quantityDelta: 1, unitCost: 30 },
        ],
      })
      .expect(201);

    // PriceList tier: LAP-100 @ $180 for qty >= 2
    const plRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/price-lists`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, code: 'WHOLESALE', name: 'Wholesale Pricing' })
      .expect(201);
    const priceListId = plRes.body.data.id as string;

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/catalog/price-lists/${priceListId}/items`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ items: [{ productId: prod1Id, minQuantity: 2, unitPrice: 180 }] })
      .expect(200);

    // 3. Quotations, Revisions, Approvals, Print & RBAC Gate
    const qtRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/quotations`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        customerId,
        leadId,
        priceListId,
        warehouseId,
        validUntil: '2026-12-30T00:00:00.000Z',
        requiresApproval: true,
        lines: [{ productId: prod1Id, quantity: 1 }],
      })
      .expect(201);
    const quote1Id = qtRes.body.data.id as string;

    // Revise to qty 2 (triggers PriceList $180 -> 2 * $180 = $360 net + 10% VAT = $396 total)
    const revRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/quotations/${quote1Id}/revise`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({
        submitForApproval: true,
        lines: [{ productId: prod1Id, quantity: 2 }],
      })
      .expect(201);
    const quote2Id = revRes.body.data.id as string;
    expect(revRes.body.data.revisionNumber).toBe(2);
    expect(Number(revRes.body.data.totalAmount)).toBe(396);

    // Staff cannot approve quotation (403); Branch Manager approves
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/quotations/${quote2Id}/approve`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/quotations/${quote2Id}/approve`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .expect(201);

    // Printable Quotation
    const printQt = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/quotations/${quote2Id}/print`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(printQt.body.data.documentType).toBe('QUOTATION');
    expect(printQt.body.data.quotation.company.legalName).toBe('Sales Alpha Corp');

    // 4. Convert Quotation -> Sales Order -> Confirm (Reserves Stock & Wins Lead)
    const soRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/quotations/${quote2Id}/convert`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({ warehouseId, shippingAddress: '123 Commerce Way' })
      .expect(201);
    const salesOrderId = soRes.body.data.id as string;

    const confRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/orders/${salesOrderId}/confirm`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ reserveStock: true })
      .expect(201);
    expect(confRes.body.data.status).toBe('CONFIRMED');
    expect(Number(confRes.body.data.items[0].reservedQuantity)).toBe(2);
    const soItem1Id = confRes.body.data.items[0].id as string;

    // Lead marked CONVERTED via CRM integration
    const leadAfter = prisma.state.crmLeads.find((l) => l.id === leadId)!;
    expect(leadAfter.status).toBe('CONVERTED');

    // Backorder SO: order 4 DOC-200 (only 1 in stock) -> Reserves 1 & Auto-creates Procurement PR for 3!
    const backOrderRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/orders`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        customerId,
        warehouseId,
        orderDate: '2026-11-10T00:00:00.000Z',
        lines: [{ productId: prod2Id, quantity: 4 }],
      })
      .expect(201);
    const backOrderId = backOrderRes.body.data.id as string;

    const backConfRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/orders/${backOrderId}/confirm`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ reserveStock: true, createBackorderPr: true })
      .expect(201);
    expect(backConfRes.body.data.linkedPurchaseRequestId).toBeTruthy();
    expect(Number(backConfRes.body.data.linkedPurchaseRequest.items[0].requestedQuantity)).toBe(3);

    // Cancel Backorder SO -> Rep 403; Manager cancels & releases DOC-200 reservation back to 0
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/orders/${backOrderId}/cancel`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({ reason: 'Try cancel' })
      .expect(403);

    const cancelRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/orders/${backOrderId}/cancel`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ reason: 'Customer deferred backorder' })
      .expect(201);
    expect(cancelRes.body.data.status).toBe('CANCELLED');
    const docBal = prisma.state.stockBalances.find((b) => b.productId === prod2Id)!;
    expect(Number(docBal.quantityReserved)).toBe(0);

    // 5. Partial Deliveries + Tracking + Warehouse Stock Deduction + COGS
    const del1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/deliveries`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({
        salesOrderId,
        carrierName: 'FastShip Express',
        trackingNumber: 'TRK-0001',
        items: [{ salesOrderItemId: soItem1Id, quantity: 1 }],
      })
      .expect(201);
    const del1Id = del1Res.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/deliveries/${del1Id}/status`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ status: 'PICKED' })
      .expect(201);

    const del1Disp = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/deliveries/${del1Id}/status`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ status: 'DISPATCHED' })
      .expect(201);
    expect(Number(del1Disp.body.data.totalCostOfGoodsSold)).toBe(50);

    // Remaining 1 unit dispatched & delivered
    const del2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/deliveries`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({
        salesOrderId,
        carrierName: 'FastShip Express',
        trackingNumber: 'TRK-0002',
        dispatchImmediately: true,
        items: [{ salesOrderItemId: soItem1Id, quantity: 1 }],
      })
      .expect(201);
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/deliveries/${del2Res.body.data.id}/status`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ status: 'DELIVERED' })
      .expect(201);

    const lapBalAfterDispatch = prisma.state.stockBalances.find((b) => b.productId === prod1Id)!;
    expect(Number(lapBalAfterDispatch.quantityOnHand)).toBe(8);
    expect(Number(lapBalAfterDispatch.quantityReserved)).toBe(0);

    // 6. Auto-Accounting Invoice Generation + Auto-Commission ON_INVOICE + Printable Invoice
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/invoices`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({
        salesOrderId,
        issueDate: '2026-11-12T00:00:00.000Z',
      })
      .expect(403);

    const invRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/invoices`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({
        salesOrderId,
        issueDate: '2026-11-12T00:00:00.000Z',
      })
      .expect(201);
    const invoiceId = invRes.body.data.id as string;
    expect(Number(invRes.body.data.totalAmount)).toBe(396);
    expect(Number(invRes.body.data.cogsAmount)).toBe(100);
    expect(invRes.body.data.arInvoiceId).toBeTruthy();
    expect(invRes.body.data.journalEntryId).toBeTruthy();

    const printInv = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/invoices/${invoiceId}/print`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(printInv.body.data.documentType).toBe('INVOICE');
    expect(Number(printInv.body.data.invoice.totalAmount)).toBe(396);

    // Verify automatic 5% Commission on Net $360 = $18
    const commList = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/commissions?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(commList.body.data.length).toBe(1);
    expect(Number(commList.body.data[0].commissionAmount)).toBe(18);

    // 7. Partial Payments & Payment Allocations + Printable Receipt
    const pay1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        customerId,
        bankAccountId: bankId,
        paymentDate: '2026-11-15T00:00:00.000Z',
        amount: 200,
        allocations: [{ salesInvoiceId: invoiceId, allocatedAmount: 200 }],
      })
      .expect(201);
    expect(pay1Res.body.data.accountingPaymentId).toBeTruthy();
    expect(Number(pay1Res.body.data.allocations[0].salesInvoice.balanceAmount)).toBe(196);

    const printRcpt = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/payments/${pay1Res.body.data.id}/print`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(printRcpt.body.data.documentType).toBe('CUSTOMER_RECEIPT');

    // Unallocated partial payment #2 ($100) then allocate $100 -> Remaining invoice balance = $96
    const pay2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        customerId,
        bankAccountId: bankId,
        paymentDate: '2026-11-16T00:00:00.000Z',
        amount: 100,
      })
      .expect(201);
    expect(Number(pay2Res.body.data.unallocatedAmount)).toBe(100);

    const alloc2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/payments/${pay2Res.body.data.id}/allocate`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ allocations: [{ salesInvoiceId: invoiceId, allocatedAmount: 100 }] })
      .expect(201);
    expect(Number(alloc2Res.body.data.unallocatedAmount)).toBe(0);
    expect(Number(alloc2Res.body.data.allocations[0].salesInvoice.balanceAmount)).toBe(96);

    // 8. Sales Return (1 unit, restockable) + Automatic Credit Note ($198) + Refund Request ($102)
    const retRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/returns`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({
        salesOrderId,
        salesInvoiceId: invoiceId,
        warehouseId,
        reason: '1 laptop screen bezel blemish',
        receiveImmediately: true,
        issueCreditNote: true,
        items: [{ salesOrderItemId: soItem1Id, quantity: 1, restockable: true }],
      })
      .expect(201);
    expect(retRes.body.data.status).toBe('COMPLETED');
    expect(Number(retRes.body.data.totalRestockCost)).toBe(50);

    // Stock restored from 8 -> 9!
    expect(Number(prisma.state.stockBalances.find((b) => b.productId === prod1Id)!.quantityOnHand)).toBe(9);

    // Refund Request ($102 overcredit balance paid out)
    const refReq = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/refund-requests`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        customerId,
        salesInvoiceId: invoiceId,
        bankAccountId: bankId,
        amount: 102,
        reason: 'Overpayment after credit note on return',
      })
      .expect(201);
    const refundId = refReq.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/refund-requests/${refundId}/approve`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/refund-requests/${refundId}/approve`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .expect(201);

    const procRef = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/sales/refund-requests/${refundId}/process`)
      .set('Authorization', `Bearer ${managerA.accessToken}`)
      .send({ bankAccountId: bankId })
      .expect(201);
    expect(procRef.body.data.status).toBe('PROCESSED');
    expect(procRef.body.data.accountingPaymentId).toBeTruthy();

    // 9. Verify Accounting Trial Balance remains balanced after all automatic Sales GL postings
    const tbRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/trial-balance?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(tbRes.body.data.isBalanced).toBe(true);

    // 10. Real Transactional Sales Reports & Targets + Notifications + Cross-Tenant Isolation
    const targetsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/targets?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(targetsRes.body.data[0].achievedAmount).toBeGreaterThan(0);

    const repSummary = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/reports/summary?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    const kpis = repSummary.body.data.kpis;
    expect(kpis.grossInvoiced).toBe(396);
    expect(kpis.totalCreditNotes).toBe(198);
    expect(kpis.netSalesRevenue).toBe(198);
    expect(kpis.totalPaymentsCollected).toBe(300);
    expect(kpis.totalRefunds).toBe(102);
    expect(kpis.totalCommissions).toBe(18);
    expect(repSummary.body.data.topProducts.length).toBe(1);
    expect(repSummary.body.data.salespersonPerformance.length).toBe(1);

    const notifRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/notifications?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(notifRes.body.data.unreadCount).toBeGreaterThan(0);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/notifications/read-all?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(201);

    // Bounded & deterministic pagination verification on Sales lists
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/orders?limit=101`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(400);

    const quotesP1 = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/quotations?companyId=${companyA1Id}&page=1&limit=1`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    const quotesP2 = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/quotations?companyId=${companyA1Id}&page=2&limit=1`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(quotesP1.body.data).toHaveLength(1);
    expect(quotesP2.body.data).toHaveLength(1);
    expect(quotesP1.body.data[0].id).not.toBe(quotesP2.body.data[0].id);
    expect(quotesP1.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: expect.any(Number),
      totalPages: expect.any(Number),
    });
    expect(quotesP1.body.pagination.total).toBeGreaterThanOrEqual(2);
    expect(quotesP1.body.pagination.totalPages).toBe(quotesP1.body.pagination.total);

    const ordersDefault = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/orders?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(ordersDefault.body.pagination.limit).toBe(20);
    expect(ordersDefault.body.pagination.page).toBe(1);
    expect(ordersDefault.body.pagination.total).toBeGreaterThanOrEqual(2);

    const paymentsOutOfRange = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/payments?companyId=${companyA1Id}&page=99&limit=1`)
      .set('Authorization', `Bearer ${repA.accessToken}`)
      .expect(200);
    expect(paymentsOutOfRange.body.data).toEqual([]);
    expect(paymentsOutOfRange.body.pagination.page).toBe(99);
    expect(paymentsOutOfRange.body.pagination.total).toBeGreaterThanOrEqual(2);

    // Cross-tenant isolation check
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/sales/orders`)
      .set('Authorization', `Bearer ${ownerB.accessToken}`)
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantBId}/sales/orders`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);
  });
});
