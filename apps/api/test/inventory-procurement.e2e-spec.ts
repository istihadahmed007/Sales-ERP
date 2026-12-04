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

describe('Catalog, Inventory & Procurement Complete Workflows & Isolation (e2e)', () => {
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

  it('executes end-to-end catalog, multi-warehouse stock ledger, lots/serials, procurement lifecycle, domain events, and multi-tenant isolation', async () => {
    const server = app.getHttpServer();

    const ownerA = await signupVerifyAndLogin(
      'ops-owner@alpha.example',
      'OpsOwner#2026!',
      'Alice',
      'Owner',
    );
    const branchMgrA1 = await signupVerifyAndLogin(
      'ops-bm@alpha.example',
      'OpsBranch#2026!',
      'Bob',
      'Manager',
    );
    const staffA1 = await signupVerifyAndLogin(
      'ops-staff@alpha.example',
      'OpsStaff#2026!',
      'Sam',
      'Staff',
    );
    const outsiderB = await signupVerifyAndLogin(
      'ops-outsider@beta.example',
      'OpsBeta#2026!',
      'Eve',
      'Outsider',
    );

    // 1. Provision Tenants, Companies, Branches
    const tenantARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Alpha Operations Group', slug: 'alpha-ops' })
      .expect(201);
    const tenantAId = tenantARes.body.data.id as string;

    const tenantBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .send({ name: 'Beta Competitor', slug: 'beta-ops' })
      .expect(201);
    const tenantBId = tenantBRes.body.data.id as string;

    const compA1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'ALPHA-A1', legalName: 'Alpha Retail LLC', displayName: 'Alpha Retail' })
      .expect(201);
    const companyA1Id = compA1Res.body.data.id as string;

    const compA2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'ALPHA-A2', legalName: 'Alpha Travel LLC', displayName: 'Alpha Travel' })
      .expect(201);
    const companyA2Id = compA2Res.body.data.id as string;

    const branch1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-01', name: 'Flagship Store' })
      .expect(201);
    const branch1Id = branch1Res.body.data.id as string;

    const branch2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyA1Id}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-02', name: 'Airport Outlet' })
      .expect(201);
    const branch2Id = branch2Res.body.data.id as string;

    // 2. INVENTORY Module Entitlement Check
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'INVENTORY', status: 'ENABLED' })
      .expect(200);

    // Company-level override disables -> 403, then re-enables
    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'INVENTORY', isEnabled: false })
      .expect(200);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/catalog/products?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'INVENTORY', isEnabled: true })
      .expect(200);

    // 3. Onboard Branch 1 Manager & Branch 1 Staff
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const roles = rolesRes.body.data as Array<{ id: string; key: string }>;
    const bmRole = roles.find((r) => r.key === 'BRANCH_MANAGER')!;
    const staffRole = roles.find((r) => r.key === 'STAFF')!;

    for (const [email, roleId, user] of [
      ['ops-bm@alpha.example', bmRole.id, branchMgrA1],
      ['ops-staff@alpha.example', staffRole.id, staffA1],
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

    // 4. Catalog Setup: Hierarchical Categories, Brands, TaxRate, Products, Variants, Service Item, Price List
    const parentCatRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/categories`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, code: 'ELEC', name: 'Electronics' })
      .expect(201);
    const subCatRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/categories`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        parentId: parentCatRes.body.data.id,
        code: 'POS_HW',
        name: 'POS Hardware',
      })
      .expect(201);
    expect(subCatRes.body.data.parentId).toBe(parentCatRes.body.data.id);
    const catsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/catalog/categories?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const subCatRow = (catsRes.body.data as Array<{ code: string; parent?: { code: string } }>).find(
      (c) => c.code === 'POS_HW',
    );
    expect(subCatRow?.parent?.code).toBe('ELEC');

    const brandRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/brands`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, code: 'SUNMI', name: 'Sunmi' })
      .expect(201);

    const taxRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/tax-rates`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyA1Id, code: 'VAT15', name: 'Standard VAT 15%', ratePercent: 15 })
      .expect(201);

    const prodStdRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        categoryId: subCatRes.body.data.id,
        brandId: brandRes.body.data.id,
        taxRateId: taxRes.body.data.id,
        itemType: 'STOCKED_GOOD',
        name: 'POS Terminal T2',
        sku: 'POS-TERM',
        barcode: '890000100001',
        costPrice: 100,
        sellingPrice: 200,
        reorderLevel: 5,
        reorderQuantity: 10,
      })
      .expect(201);
    const stdProductId = prodStdRes.body.data.id as string;

    const variantRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products/${stdProductId}/variants`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        sku: 'POS-TERM-PRO',
        name: 'Dual Display Pro',
        attributes: { screen: '15.6in' },
        costPrice: 140,
        sellingPrice: 260,
        reorderLevel: 3,
      })
      .expect(201);
    const proVariantId = variantRes.body.data.id as string;
    expect(variantRes.body.data.sku).toBe('POS-TERM-PRO');

    const svcRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        itemType: 'SERVICE',
        name: 'On-Site Setup & Training',
        sku: 'SVC-SETUP',
        trackInventory: false,
        sellingPrice: 150,
      })
      .expect(201);
    const svcProductId = svcRes.body.data.id as string;

    const lotProdRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        name: 'Thermal Paper Roll Pack',
        sku: 'PAPER-ROLL',
        trackLots: true,
        costPrice: 8,
        sellingPrice: 15,
      })
      .expect(201);
    const lotProductId = lotProdRes.body.data.id as string;

    const serProdRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        name: 'Bluetooth Scanner S1',
        sku: 'SCAN-S1',
        trackSerials: true,
        costPrice: 40,
        sellingPrice: 85,
      })
      .expect(201);
    const serProductId = serProdRes.body.data.id as string;

    // Tiered Price List + Effective Price Resolution
    const priceListRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/price-lists`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        code: 'WHOLESALE',
        name: 'Wholesale Partners',
        priority: 10,
        items: [
          { productId: stdProductId, unitPrice: 180, minQuantity: 1 },
          { productId: stdProductId, unitPrice: 160, minQuantity: 10, discountPercent: 10 },
        ],
      })
      .expect(201);
    const priceListId = priceListRes.body.data.id as string;

    const resolvedTier1 = await request(server)
      .get(
        `/api/v1/tenants/${tenantAId}/catalog/resolve-price?companyId=${companyA1Id}&productId=${stdProductId}&priceListId=${priceListId}&quantity=2`,
      )
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(resolvedTier1.body.data.effectiveUnitPrice).toBe(180);
    expect(resolvedTier1.body.data.taxAmountPerUnit).toBe(27);
    expect(resolvedTier1.body.data.finalUnitPrice).toBe(207);

    const resolvedTier10 = await request(server)
      .get(
        `/api/v1/tenants/${tenantAId}/catalog/resolve-price?companyId=${companyA1Id}&productId=${stdProductId}&priceListId=${priceListId}&quantity=12`,
      )
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(resolvedTier10.body.data.effectiveUnitPrice).toBe(144);

    // 5. Warehouses (Main, Branch 1, Branch 2) & Branch Scoping Check
    const whMainRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        code: 'WH-MAIN',
        name: 'Central Hub',
        warehouseType: 'MAIN',
        isDefault: true,
      })
      .expect(201);
    const whMainId = whMainRes.body.data.id as string;

    const whBr1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch1Id,
        code: 'WH-BR1',
        name: 'Flagship Backroom',
        warehouseType: 'BRANCH_STORE',
      })
      .expect(201);
    const whBr1Id = whBr1Res.body.data.id as string;

    const whBr2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        branchId: branch2Id,
        code: 'WH-BR2',
        name: 'Airport Kiosk Stock',
        warehouseType: 'BRANCH_STORE',
      })
      .expect(201);
    expect(whBr2Res.body.data.branchId).toBe(branch2Id);

    const bmWarehouses = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/warehouses?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .expect(200);
    expect((bmWarehouses.body.data as Array<{ id: string }>).map((w) => w.id)).toEqual([whBr1Id]);

    // 6. Opening Stock Adjustments, Low-Stock Alert Trigger & Resolve, Duplicate Idempotency Blocking
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        reason: 'OPENING_BALANCE',
        items: [{ productId: svcProductId, quantityDelta: 5 }],
      })
      .expect(400);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        reason: 'OPENING_BALANCE',
        idempotencyKey: 'OPEN-MAIN-001',
        items: [
          { productId: stdProductId, quantityDelta: 4, unitCost: 100 },
          { productId: stdProductId, variantId: proVariantId, quantityDelta: 5, unitCost: 140 },
          {
            productId: lotProductId,
            lotNumber: 'LOT-SOON',
            expiryDate: '2027-02-01T00:00:00.000Z',
            quantityDelta: 10,
            unitCost: 8,
          },
          {
            productId: lotProductId,
            lotNumber: 'LOT-LATE',
            expiryDate: '2028-02-01T00:00:00.000Z',
            quantityDelta: 10,
            unitCost: 8,
          },
          {
            productId: serProductId,
            quantityDelta: 3,
            unitCost: 40,
            serialNumbers: ['SN-001', 'SN-002', 'SN-003'],
          },
        ],
      })
      .expect(201);

    // Duplicate idempotencyKey blocked (409)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        reason: 'OPENING_BALANCE',
        idempotencyKey: 'OPEN-MAIN-001',
        items: [{ productId: stdProductId, quantityDelta: 1 }],
      })
      .expect(409);

    // Low-stock alert triggered for POS-TERM (4 <= reorderLevel 5), acknowledge, then top-up -> RESOLVED
    const alerts1 = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/alerts?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const posAlert = (alerts1.body.data as Array<{ id: string; productId: string; status: string }>).find(
      (a) => a.productId === stdProductId && !a.status.includes('RESOLVED'),
    );
    expect(posAlert?.status).toBe('OPEN');

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/alerts/${posAlert!.id}/acknowledge`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({})
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        reason: 'FOUND',
        idempotencyKey: 'TOPUP-MAIN-002',
        items: [{ productId: stdProductId, quantityDelta: 6, unitCost: 110 }],
      })
      .expect(201);

    const alertsAfter = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/alerts?companyId=${companyA1Id}&status=RESOLVED`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(alertsAfter.body.data.length).toBeGreaterThanOrEqual(1);

    // 7. Reservations & Overselling Prevention + Fulfill
    const resOk = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/reservations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        productId: stdProductId,
        quantity: 6,
        referenceType: 'SALES_ORDER',
        referenceId: 'SO-9001',
        idempotencyKey: 'RES-9001',
      })
      .expect(201);
    const reservationId = resOk.body.data.id as string;

    // Only 4 left available -> reserving 5 fails with 400 (no overselling)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/reservations`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        productId: stdProductId,
        quantity: 5,
        referenceType: 'SALES_ORDER',
        referenceId: 'SO-9002',
      })
      .expect(400);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/reservations/${reservationId}/fulfill`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ idempotencyKey: 'FULFILL-9001' })
      .expect(201);

    // Customer return adds back 2 units to Main Warehouse
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/returns`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whMainId,
        referenceId: 'SO-9001-RET',
        idempotencyKey: 'CUST-RET-1',
        items: [{ productId: stdProductId, quantity: 2 }],
      })
      .expect(201);

    // 8. Inter-Warehouse Transfer (Main -> Branch 1) with Serials & FEFO Lots, then Stock Count Variance
    const xferCreate = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/transfers`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        fromWarehouseId: whMainId,
        toWarehouseId: whBr1Id,
        items: [
          { productId: serProductId, quantity: 2, serialNumbers: ['SN-001', 'SN-002'] },
          { productId: lotProductId, quantity: 5 },
        ],
      })
      .expect(201);
    const transferId = xferCreate.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/transfers/${transferId}/dispatch`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ idempotencyKey: 'XFER-DISP-1' })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/transfers/${transferId}/receive`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ idempotencyKey: 'XFER-RECV-1' })
      .expect(201);

    const br1Serials = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/serials?companyId=${companyA1Id}&warehouseId=${whBr1Id}`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .expect(200);
    expect(br1Serials.body.data).toHaveLength(2);

    // Physical Stock Count on WH-BR1: PAPER-ROLL expected 5, count 4 -> variance -1
    const countRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/counts`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({ companyId: companyA1Id, warehouseId: whBr1Id, productIds: [lotProductId] })
      .expect(201);
    const countId = countRes.body.data.id as string;
    const countLineId = countRes.body.data.items[0].id as string;

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/inventory/counts/${countId}/lines`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({ items: [{ itemId: countLineId, countedQuantity: 4 }] })
      .expect(200);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/counts/${countId}/post`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({})
      .expect(201);

    // 9. Procurement Lifecycle: Supplier -> PR Create & Submit -> Staff Blocked Approve (403) -> Manager Approve -> PO Issue -> Partial GRN 1 & Over-Receive Block -> Partial GRN 2 (Avg Cost Update) -> Supplier Return
    const supRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/suppliers`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyA1Id,
        name: 'Global Hardware Distributors',
        email: 'supply@ghd.example',
        paymentTermsDays: 30,
      })
      .expect(201);
    const supplierId = supRes.body.data.id as string;

    const prRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-requests`)
      .set('Authorization', `Bearer ${staffA1.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whBr1Id,
        preferredSupplierId: supplierId,
        submitImmediately: true,
        items: [{ productId: stdProductId, requestedQuantity: 10, estimatedUnitCost: 120 }],
      })
      .expect(201);
    const prId = prRes.body.data.id as string;
    expect(prRes.body.data.status).toBe('SUBMITTED');

    // STAFF cannot approve PR -> 403
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-requests/${prId}/approve`)
      .set('Authorization', `Bearer ${staffA1.accessToken}`)
      .send({})
      .expect(403);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-requests/${prId}/approve`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({})
      .expect(201);

    const poRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-orders`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({
        companyId: companyA1Id,
        warehouseId: whBr1Id,
        supplierId,
        purchaseRequestId: prId,
      })
      .expect(201);
    const poId = poRes.body.data.id as string;
    const poItemId = poRes.body.data.items[0].id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/purchase-orders/${poId}/issue`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({})
      .expect(201);

    // Verify incoming quantity updated to 10 on WH-BR1
    const br1StockBeforeGrn = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/stock?companyId=${companyA1Id}&warehouseId=${whBr1Id}&productId=${stdProductId}`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .expect(200);
    expect(Number(br1StockBeforeGrn.body.data[0].quantityIncoming)).toBe(10);

    // Partial GRN 1: 6 @ $120
    const grn1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/goods-receipts`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({
        companyId: companyA1Id,
        purchaseOrderId: poId,
        supplierInvoiceNo: 'INV-PART-1',
        idempotencyKey: 'GRN-1',
        items: [{ purchaseOrderItemId: poItemId, receivedQuantity: 6, unitCost: 120 }],
      })
      .expect(201);
    const grn1Id = grn1Res.body.data.id as string;
    expect(grn1Res.body.data.purchaseOrder.status).toBe('PARTIALLY_RECEIVED');

    // Prevent over-receiving (5 when 4 remain -> 400)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/goods-receipts`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({
        companyId: companyA1Id,
        purchaseOrderId: poId,
        idempotencyKey: 'GRN-OVER',
        items: [{ purchaseOrderItemId: poItemId, receivedQuantity: 5, unitCost: 150 }],
      })
      .expect(400);

    // Partial GRN 2: 4 @ $150 -> Avg Cost = (6*120 + 4*150)/10 = 132
    const grn2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/goods-receipts`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({
        companyId: companyA1Id,
        purchaseOrderId: poId,
        supplierInvoiceNo: 'INV-PART-2',
        idempotencyKey: 'GRN-2',
        items: [{ purchaseOrderItemId: poItemId, receivedQuantity: 4, unitCost: 150 }],
      })
      .expect(201);
    expect(grn2Res.body.data.purchaseOrder.status).toBe('RECEIVED');

    const br1StockAfterGrn = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/stock?companyId=${companyA1Id}&warehouseId=${whBr1Id}&productId=${stdProductId}`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .expect(200);
    expect(Number(br1StockAfterGrn.body.data[0].quantityOnHand)).toBe(10);
    expect(Number(br1StockAfterGrn.body.data[0].quantityIncoming)).toBe(0);
    expect(Number(br1StockAfterGrn.body.data[0].averageCost)).toBe(132);

    // Supplier Return of 2 units
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/procurement/returns`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .send({
        companyId: companyA1Id,
        purchaseOrderId: poId,
        goodsReceiptId: grn1Id,
        reason: 'DOA Screen Defective',
        idempotencyKey: 'SUP-RET-1',
        items: [{ purchaseOrderItemId: poItemId, returnedQuantity: 2 }],
      })
      .expect(201);

    // 10. Inventory Summary Report, Movements History, Domain Events, Audit Logs & Isolation
    const summaryRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/reports/summary?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(summaryRes.body.data.totals.distinctStockRecords).toBeGreaterThanOrEqual(4);
    expect(summaryRes.body.data.totals.totalInventoryValuation).toBeGreaterThan(0);

    const eventsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/domain-events?companyId=${companyA1Id}&limit=50`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const eventNames = (eventsRes.body.data as Array<{ eventName: string }>).map((e) => e.eventName);
    expect(eventNames).toEqual(
      expect.arrayContaining([
        DOMAIN_EVENT_NAMES.INVENTORY_LOW_STOCK_TRIGGERED,
        DOMAIN_EVENT_NAMES.INVENTORY_LOW_STOCK_RESOLVED,
        DOMAIN_EVENT_NAMES.INVENTORY_TRANSFER_DISPATCHED,
        DOMAIN_EVENT_NAMES.INVENTORY_TRANSFER_RECEIVED,
        DOMAIN_EVENT_NAMES.INVENTORY_COUNT_POSTED,
        DOMAIN_EVENT_NAMES.PROCUREMENT_GRN_POSTED,
        DOMAIN_EVENT_NAMES.PROCUREMENT_RETURN_POSTED,
      ]),
    );

    // Outsider Tenant B blocked completely
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/inventory/stock?companyId=${companyA1Id}`)
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .expect(403);

    // Company A2 scoped check (Branch A1 manager cannot access Company A2 or Tenant B)
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/catalog/products?companyId=${companyA2Id}`)
      .set('Authorization', `Bearer ${branchMgrA1.accessToken}`)
      .expect(403);

    await request(server)
      .get(`/api/v1/tenants/${tenantBId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);
  });
});
