import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { QUEUE_NAMES, WORKFLOW_EVENT_KEYS } from '@salesflow/shared';
import crypto from 'node:crypto';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

describe('Retail & Travel Extensions + Company-Level Module Activation (E2E)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.WORKER_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    process.env.LOG_PRETTY = 'false';
    process.env.SWAGGER_ENABLED = 'false';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    prisma = new InMemoryPrismaService();
    const noopQueue = {
      add: jest.fn().mockResolvedValue({ id: '1', name: 'noop' }),
      getJobCounts: jest.fn().mockResolvedValue({}),
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    };

    const modRef = await Test.createTestingModule({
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
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: 'evt-1' }),
        enqueueWorkflowStep: jest.fn().mockResolvedValue({ jobId: 'wf-1' }),
        getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: {} }),
      })
      .compile();

    app = modRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function registerAndLogin(email: string, firstName: string) {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'StrongPassword#2026',
        firstName,
        lastName: 'Tester',
      })
      .expect(201);

    const rawUser = prisma.state.users.find((u) => u.email === email)!;
    rawUser.emailVerifiedAt = new Date();
    rawUser.status = 'ACTIVE';

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'StrongPassword#2026', deviceName: 'Jest', deviceType: 'API' })
      .expect(200);

    return {
      userId: rawUser.id as string,
      accessToken: loginRes.body.data.accessToken as string,
    };
  }

  it('verifies company-level module activation, Retail POS/Online/Loyalty/Returns, Travel Booking/Visa/Costing/Installments, shared ERP accounting, workflows & cross-tenant isolation', async () => {
    const server = app.getHttpServer();
    const owner = await registerAndLogin('ext-owner@salesflow.test', 'Owner');
    const driver = await registerAndLogin('ext-driver@salesflow.test', 'Driver');
    const outsider = await registerAndLogin('ext-outsider@salesflow.test', 'Outsider');

    // 1. Provision Tenant A (3 Companies) & Tenant B
    const tenantARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ name: 'Multi-Industry Holding', slug: 'ext-holding', defaultCurrency: 'USD' })
      .expect(201);
    const tenantAId = tenantARes.body.data.id as string;

    const tenantBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .send({ name: 'Outsider Org', slug: 'ext-outsider' })
      .expect(201);
    const tenantBId = tenantBRes.body.data.id as string;
    void tenantBId;

    // Onboard driver as active member of Tenant A
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const staffRole = (rolesRes.body.data as Array<{ id: string; key: string }>).find(
      (r) => r.key === 'STAFF',
    )!;
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/invitations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ email: 'ext-driver@salesflow.test', roleId: staffRole.id, scopeType: 'TENANT' })
      .expect(201);
    const invRow = prisma.state.invitations.at(-1)!;
    await request(server)
      .post('/api/v1/invitations/accept')
      .set('Authorization', `Bearer ${driver.accessToken}`)
      .send({ token: invRow.tokenPlaintext ?? invRow.tokenHash })
      .catch(() => undefined);
    // Ensure driver membership active directly if plaintext isn't exposed on entity
    if (!prisma.state.tenantMemberships.some((m) => m.tenantId === tenantAId && m.userId === driver.userId && m.status === 'ACTIVE')) {
      prisma.state.tenantMemberships.push({
        id: crypto.randomUUID(),
        tenantId: tenantAId,
        userId: driver.userId,
        status: 'ACTIVE',
        joinedAt: new Date(),
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    // Create Company A (Retail only), Company B (Travel only), Company C (Both)
    const compARes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'RTL-CO', legalName: 'Retail Mart Ltd', displayName: 'Retail Mart', baseCurrency: 'USD' })
      .expect(201);
    const companyAId = compARes.body.data.id as string;

    const compBRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'TRV-CO', legalName: 'Skyline Travel Ltd', displayName: 'Skyline Travel', baseCurrency: 'USD' })
      .expect(201);
    const companyBId = compBRes.body.data.id as string;

    const compCRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'HYB-CO', legalName: 'Hybrid Lifestyle Co', displayName: 'Hybrid Co', baseCurrency: 'USD' })
      .expect(201);
    const companyCId = compCRes.body.data.id as string;

    // Branches for A, B, C
    const branchARes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyAId}/branches`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'RTL-BR1', name: 'Flagship Store' })
      .expect(201);
    const branchAId = branchARes.body.data.id as string;

    const branchBRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyBId}/branches`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'TRV-BR1', name: 'Travel Desk HQ' })
      .expect(201);
    const branchBId = branchBRes.body.data.id as string;

    const branchCRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyCId}/branches`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'HYB-BR1', name: 'Hybrid Branch' })
      .expect(201);
    const branchCId = branchCRes.body.data.id as string;

    // Enable shared ERP modules on Tenant A
    for (const moduleKey of ['CRM', 'INVENTORY', 'ACCOUNTING', 'WORKFLOW_AUTOMATION']) {
      await request(server)
        .put(`/api/v1/business-modules/tenants/${tenantAId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ moduleKey, status: 'ENABLED' })
        .expect(200);
    }

    // 2. Company-Level Module Activation (Independent & Combined)
    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyAId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ moduleKey: 'RETAIL_POS', isEnabled: true })
      .expect(200);

    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyBId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ moduleKey: 'TRAVEL_OPERATIONS', isEnabled: true })
      .expect(200);

    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyCId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ moduleKey: 'RETAIL_POS', isEnabled: true })
      .expect(200);

    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyCId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ moduleKey: 'TRAVEL_OPERATIONS', isEnabled: true })
      .expect(200);

    // Company A CANNOT access Travel endpoints -> 403
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/travel/packages?companyId=${companyAId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    // Company B CANNOT access Retail endpoints -> 403
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/retail/terminals?companyId=${companyBId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    // =========================================================================
    // 3. RETAIL EXTENSION E2E ON COMPANY A (POS, SESSIONS, BARCODE, ONLINE, RETURNS, PROMOS, LOYALTY)
    // =========================================================================

    const rtlWhRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ companyId: companyAId, branchId: branchAId, code: 'RTL-WH1', name: 'Store Stockroom', isDefault: true })
      .expect(201);
    const rtlWhId = rtlWhRes.body.data.id as string;

    const rtlTaxRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/tax-rates`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ companyId: companyAId, code: 'RTL-VAT10', name: 'Retail VAT 10%', ratePercent: 10 })
      .expect(201);

    const rtlProdRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/catalog/products`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyAId,
        taxRateId: rtlTaxRes.body.data.id,
        itemType: 'STOCKED_GOOD',
        name: 'Smart Barcode Scanner Pro',
        sku: 'RTL-SCAN-01',
        barcode: '8801234567890',
        costPrice: 40,
        sellingPrice: 100,
      })
      .expect(201);
    const rtlProdId = rtlProdRes.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/adjustments`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyAId,
        warehouseId: rtlWhId,
        reason: 'OPENING_BALANCE',
        idempotencyKey: 'RTL-OPEN-1',
        items: [{ productId: rtlProdId, quantityDelta: 20, unitCost: 40 }],
      })
      .expect(201);

    const rtlCustRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branchAId,
        partyType: 'CUSTOMER',
        code: 'CUST-RTL-1',
        name: 'Sarah Jenkins',
        email: 'sarah.jenkins@example.com',
      })
      .expect(201);
    const rtlCustId = rtlCustRes.body.data.id as string;

    // Barcode scanning
    const scanRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/retail/barcode/scan?companyId=${companyAId}&code=8801234567890&warehouseId=${rtlWhId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(scanRes.body.data.productId).toBe(rtlProdId);
    expect(scanRes.body.data.stockAvailable).toBe(20);
    expect(scanRes.body.data.unitPrice).toBe(100);

    // Promotion + Loyalty Program
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/promotions`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyAId,
        code: 'SAVE10',
        name: '10% Off Over $50',
        promotionType: 'PERCENTAGE',
        discountValue: 10,
        minOrderAmount: 50,
      })
      .expect(201);

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/retail/loyalty/program`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyAId,
        name: 'Retail VIP Rewards',
        pointsPerCurrency: 1,
        currencyPerPoint: 0.1,
        minRedeemPoints: 10,
      })
      .expect(200);

    // POS Terminal + Open Cashier Session + Checkout with Promo + Loyalty Earn
    const termRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/terminals`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ companyId: companyAId, branchId: branchAId, warehouseId: rtlWhId, code: 'POS-01', name: 'Front Desk POS' })
      .expect(201);
    const termId = termRes.body.data.id as string;

    const sessRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/sessions/open`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ terminalId: termId, openingFloat: 100, notes: 'Morning shift' })
      .expect(201);
    const sessionId = sessRes.body.data.id as string;

    // Sale 1: 2 units * 100 = 200; -10% promo = 20 -> 180 net + 10% tax 18 = 198 total
    const posSaleRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/pos-sales/checkout`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        sessionId,
        customerId: rtlCustId,
        promotionCode: 'SAVE10',
        paymentMethod: 'CASH',
        tenderedAmount: 200,
        lines: [{ productId: rtlProdId, quantity: 2 }],
      })
      .expect(201);
    const posSaleId = posSaleRes.body.data.id as string;
    expect(Number(posSaleRes.body.data.totalAmount)).toBe(198);
    expect(Number(posSaleRes.body.data.changeAmount)).toBe(2);
    expect(posSaleRes.body.data.loyaltyPointsEarned).toBe(180);
    expect(posSaleRes.body.data.journalEntryId).toBeTruthy();

    // Sale 2: 1 unit * 100, redeem 20 loyalty points (= $2.00 discount) -> 98 net + 9.80 tax = 107.80
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/pos-sales/checkout`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        sessionId,
        customerId: rtlCustId,
        redeemLoyaltyPoints: 20,
        paymentMethod: 'CASH',
        tenderedAmount: 107.8,
        lines: [{ productId: rtlProdId, quantity: 1 }],
      })
      .expect(201);

    // Close cashier session and verify cash reconciliation variance (100 float + 198 + 107.80 = 405.80 expected)
    const closeSessRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/sessions/${sessionId}/close`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ closingCountedCash: 405.8 })
      .expect(201);
    expect(Number(closeSessRes.body.data.expectedCash)).toBe(405.8);
    expect(Number(closeSessRes.body.data.cashVariance)).toBe(0);

    // Online Order + Fulfillment Pipeline + Delivery Assignment
    const onlineOrderRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/online-orders`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branchAId,
        warehouseId: rtlWhId,
        customerId: rtlCustId,
        shippingAddress: '742 Evergreen Terrace',
        paymentMethod: 'CARD',
        payImmediately: true,
        reserveImmediately: true,
        lines: [{ productId: rtlProdId, quantity: 2 }],
      })
      .expect(201);
    const onlineOrderId = onlineOrderRes.body.data.id as string;
    expect(onlineOrderRes.body.data.status).toBe('RESERVED');

    for (const payload of [
      { action: 'PICK' },
      { action: 'PACK' },
      { action: 'ASSIGN_DRIVER', driverUserId: driver.userId, trackingCode: 'TRK-9901', vehicleInfo: 'Van #4' },
      { action: 'DISPATCH' },
      { action: 'DELIVER' },
    ]) {
      await request(server)
        .post(`/api/v1/tenants/${tenantAId}/retail/online-orders/${onlineOrderId}/fulfill`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send(payload)
        .expect(201);
    }

    // Retail Return & Refund with Restock
    const retRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/returns`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        sourceType: 'POS_SALE',
        sourceId: posSaleId,
        restockItems: true,
        refundMethod: 'CASH',
        reason: 'Customer swapped item',
        lines: [{ productId: rtlProdId, quantity: 1 }],
      })
      .expect(201);
    expect(retRes.body.data.restockItems).toBe(true);
    expect(Number(retRes.body.data.totalRefundAmount)).toBeGreaterThan(90);

    // Verify Retail Reports
    const rtlReportRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/retail/reports/summary?companyId=${companyAId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(rtlReportRes.body.data.posSalesCount).toBe(2);
    expect(rtlReportRes.body.data.onlineOrdersCount).toBe(1);
    expect(rtlReportRes.body.data.returnsCount).toBe(1);
    expect(rtlReportRes.body.data.fulfillmentBreakdown.delivered).toBe(1);

    // =========================================================================
    // 4. TRAVEL EXTENSION + WORKFLOW AUTOMATION + CRM + ACCOUNTING ON COMPANY B
    // =========================================================================

    // Setup Workflow Rules on Company B listening for booking.confirmed & visa.status_changed
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        key: 'WF_TRV_BOOKING_TASK',
        name: 'Create Welcome Kit Task on Booking Confirm',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED,
        activateNow: true,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Booking Confirmed', position: { x: 40, y: 100 }, config: {} },
            {
              id: 'a1',
              type: 'ACTION',
              label: 'Create CRM Task',
              position: { x: 280, y: 100 },
              actionType: 'CREATE_CRM_TASK',
              config: { title: 'Prepare welcome pack for {{payload.bookingNumber}}', priority: 'HIGH' },
            },
          ],
          edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 'a1', branch: 'NEXT' }],
        },
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        key: 'WF_TRV_VISA_NOTIFY',
        name: 'Notify on Visa Status Change',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.VISA_STATUS_CHANGED,
        activateNow: true,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Visa Status Changed', position: { x: 40, y: 100 }, config: {} },
            {
              id: 'a1',
              type: 'ACTION',
              label: 'Send Notification',
              position: { x: 280, y: 100 },
              actionType: 'SEND_NOTIFICATION',
              config: {
                title: 'Visa {{payload.caseNumber}} -> {{payload.newStatus}}',
                message: 'Country {{payload.country}} updated.',
              },
            },
          ],
          edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 'a1', branch: 'NEXT' }],
        },
      })
      .expect(201);

    const trvCustRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        branchId: branchBId,
        partyType: 'CUSTOMER',
        code: 'CUST-TRV-1',
        name: 'Tariq Rahman',
        email: 'tariq@traveler.test',
      })
      .expect(201);
    const trvCustId = trvCustRes.body.data.id as string;

    const trvSupRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        branchId: branchBId,
        partyType: 'SUPPLIER',
        code: 'SUP-AIR-1',
        name: 'Emirates GDS Consolidator',
      })
      .expect(201);
    const trvSupId = trvSupRes.body.data.id as string;

    // Inquiry (synced with CRM Lead) + Package + Quote + Revision + Approve + Convert to Booking
    const inqRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/inquiries`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        branchId: branchBId,
        customerId: trvCustId,
        customerName: 'Tariq Rahman',
        customerEmail: 'tariq@traveler.test',
        destination: 'Dubai, UAE',
        adultsCount: 2,
        estimatedBudget: 3500,
        notes: 'Looking for Burj Khalifa view hotel',
      })
      .expect(201);
    const inquiryId = inqRes.body.data.id as string;
    expect(inqRes.body.data.crmLeadId).toBeTruthy();

    const pkgRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/packages`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        code: 'DXB-LUX-5D',
        name: 'Dubai Luxury Escape 5D/4N',
        category: 'LEISURE',
        destination: 'Dubai, UAE',
        durationDays: 5,
        basePrice: 3000,
        estimatedCost: 2100,
        inclusionsJson: ['Return Flights', '5-Star Hotel', 'Desert Safari'],
        itineraryTemplateJson: [
          { dayNumber: 1, title: 'Arrival & Marina Cruise', location: 'DXB / Dubai Marina', activityTime: '18:00' },
        ],
      })
      .expect(201);
    const pkgId = pkgRes.body.data.id as string;

    const qt1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/quotations`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        branchId: branchBId,
        inquiryId,
        packageId: pkgId,
        customerId: trvCustId,
        destination: 'Dubai, UAE',
        travelerCount: 2,
        sellingPrice: 3000,
        estimatedCost: 2100,
        taxAmount: 150,
      })
      .expect(201);

    const qt2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/quotations/${qt1Res.body.data.id}/revisions`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ sellingPrice: 3200, taxAmount: 160, notes: 'Upgraded to Emirates Business' })
      .expect(201);
    expect(qt2Res.body.data.revisionNumber).toBe(2);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/quotations/${qt2Res.body.data.id}/approve`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    const convRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/quotations/${qt2Res.body.data.id}/convert`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    const bookingId = convRes.body.data.id as string;
    expect(convRes.body.data.itineraryItems.length).toBe(1);

    // Confirm Booking -> triggers AR Invoice + Installments + Workflow 'booking.confirmed'
    const confRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/confirm`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ createDefaultInstallments: true, depositPercent: 30 })
      .expect(201);
    expect(confRes.body.data.status).toBe('CONFIRMED');
    expect(confRes.body.data.arInvoiceId).toBeTruthy();
    expect(confRes.body.data.installments.length).toBe(2);
    const firstInstallmentId = confRes.body.data.installments[0].id as string;

    // Verify CRM Task created automatically by booking.confirmed workflow!
    const trvTasksRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/tasks?companyId=${companyBId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(
      (trvTasksRes.body.data as Array<{ title: string }>).some((t) =>
        t.title.includes(confRes.body.data.bookingNumber),
      ),
    ).toBe(true);

    // Add Passenger, Flight Segment, Hotel Reservation, Itinerary Item, Supplier Reservation (AP Bill), Cost Line
    const paxRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/passengers`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ fullName: 'Tariq Rahman', passportNumber: 'B0998877', isLeadPassenger: true })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/flights`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        airlineCode: 'EK',
        flightNumber: 'EK583',
        pnrCode: 'XYZ789',
        originAirport: 'DAC',
        destinationAirport: 'DXB',
        departureAt: '2027-03-10T09:00:00.000Z',
        arrivalAt: '2027-03-10T13:15:00.000Z',
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/hotels`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        hotelName: 'Address Downtown Dubai',
        city: 'Dubai',
        confirmationNumber: 'HTL-4412',
        checkInDate: '2027-03-10T14:00:00.000Z',
        checkOutDate: '2027-03-14T12:00:00.000Z',
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/itinerary`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ dayNumber: 2, title: 'Desert Safari BBQ Dinner', location: 'Dubai Desert Reserve', activityTime: '15:30' })
      .expect(201);

    const supBookRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/suppliers`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        supplierId: trvSupId,
        supplierType: 'AIRLINE',
        confirmationRef: 'PNR-XYZ789',
        serviceSummary: '2x Business Class DAC-DXB',
        costAmount: 1800,
        postApBill: true,
      })
      .expect(201);
    expect(supBookRes.body.data.supplierBooking.apBillId).toBeTruthy();

    const costLineRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/bookings/${bookingId}/cost-lines`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ category: 'VISA', description: 'UAE Tourist Visa Fee', costAmount: 200 })
      .expect(201);
    // Selling 3360 - (1800 + 200) = 1360 margin!
    expect(Number(costLineRes.body.data.booking.totalSupplierCost)).toBe(2000);
    expect(Number(costLineRes.body.data.booking.grossMarginAmount)).toBe(1360);

    // Visa Application Case + Status Transition -> triggers Workflow 'visa.status_changed'
    const visaRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/visa-cases`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ bookingId, passengerId: paxRes.body.data.id, country: 'UAE', visaType: '30-Day Tourist' })
      .expect(201);

    await request(server)
      .put(`/api/v1/tenants/${tenantAId}/travel/visa-cases/${visaRes.body.data.id}/status`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ status: 'APPROVED', applicationRef: 'GDRFA-2027-881', expiresAt: '2027-06-01T00:00:00.000Z' })
      .expect(200);

    const wfExecsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/workflows/executions?companyId=${companyBId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const eventNamesExecuted = new Set(
      (wfExecsRes.body.data as Array<{ eventName: string }>).map((e) => e.eventName),
    );
    expect(eventNamesExecuted.has('travel.booking.confirmed')).toBe(true);
    expect(eventNamesExecuted.has('travel.visa.status_changed')).toBe(true);

    // Travel Document Vault
    const docRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/documents`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyBId,
        branchId: branchBId,
        bookingId,
        passengerId: paxRes.body.data.id,
        visaCaseId: visaRes.body.data.id,
        documentType: 'PASSPORT',
        title: 'Tariq Passport Copy',
        documentNumber: 'B0998877',
        fileName: 'tariq-passport.pdf',
        isVerified: true,
      })
      .expect(201);
    expect(docRes.body.data.checksumSha256).toHaveLength(64);

    // Collect Payment Installment & Record Agent Commission
    const collectRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/installments/${firstInstallmentId}/collect`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ amount: Number(confRes.body.data.installments[0].amountDue), paymentMethod: 'BANK_TRANSFER' })
      .expect(201);
    expect(collectRes.body.data.status).toBe('PAID');
    expect(collectRes.body.data.paymentId).toBeTruthy();

    const commRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/commissions`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ bookingId, agentUserId: owner.userId, ratePercent: 5 })
      .expect(201);
    expect(commRes.body.data.accountingCommissionId).toBeTruthy();

    // Travel Reports
    const trvRepRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/travel/reports/summary?companyId=${companyBId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(trvRepRes.body.data.confirmedBookingsCount).toBe(1);
    expect(trvRepRes.body.data.totalGrossMargin).toBe(1360);
    expect(trvRepRes.body.data.visaPipeline.approvedOrIssued).toBe(1);

    // =========================================================================
    // 5. BOTH EXTENSIONS TOGETHER ON COMPANY C + CROSS-TENANT SECURITY + AUDIT
    // =========================================================================
    const hybWhRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/inventory/warehouses`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ companyId: companyCId, branchId: branchCId, code: 'HYB-WH1', name: 'Hybrid Store WH', isDefault: true })
      .expect(201);
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/retail/terminals`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId: companyCId,
        branchId: branchCId,
        warehouseId: hybWhRes.body.data.id,
        code: 'HYB-POS-01',
        name: 'Hybrid POS',
      })
      .expect(201);
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/travel/packages`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ companyId: companyCId, code: 'HYB-PKG-1', name: 'Hybrid Tour', destination: 'Istanbul', basePrice: 900 })
      .expect(201);

    // Verify Accounting Trial Balance is balanced for both Retail (Company A) & Travel (Company B)
    const tbARes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/trial-balance?companyId=${companyAId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(tbARes.body.data.isBalanced).toBe(true);

    const tbBRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/accounting/reports/trial-balance?companyId=${companyBId}`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(tbBRes.body.data.isBalanced).toBe(true);

    // Cross-tenant outsider isolation
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/retail/pos-sales`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .expect(403);
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/travel/bookings`)
      .set('Authorization', `Bearer ${outsider.accessToken}`)
      .expect(403);

    // Audit Logs verification
    const auditRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/audit-logs?limit=100`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const auditActions = new Set((auditRes.body.data as Array<{ action: string }>).map((a) => a.action));
    expect(auditActions.has('RETAIL_POS_SALE_COMPLETED')).toBe(true);
    expect(auditActions.has('RETAIL_RETURN_PROCESSED')).toBe(true);
    expect(auditActions.has('TRAVEL_BOOKING_CONFIRMED')).toBe(true);
    expect(auditActions.has('TRAVEL_VISA_STATUS_CHANGED')).toBe(true);
  });
});
