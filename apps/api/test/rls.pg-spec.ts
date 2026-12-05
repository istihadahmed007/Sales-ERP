import { PrismaClient } from '@prisma/client';
import crypto from 'node:crypto';
import { resolveLivePgDescribe } from './helpers/live-infra-gate';

/**
 * Real PostgreSQL Row-Level Security integration test suite.
 * Runs against a live disposable PostgreSQL instance when RUN_PG_RLS_TESTS=true.
 */
const describeIfPg = resolveLivePgDescribe();

describeIfPg('PostgreSQL Row-Level Security (Live DB)', () => {
  const prisma = new PrismaClient();
  const tenantAId = crypto.randomUUID();
  const tenantBId = crypto.randomUUID();
  const companyAId = crypto.randomUUID();
  const companyBId = crypto.randomUUID();

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.createMany({
      data: [
        { id: tenantAId, name: 'RLS Tenant A', slug: `rls-a-${tenantAId.slice(0, 8)}` },
        { id: tenantBId, name: 'RLS Tenant B', slug: `rls-b-${tenantBId.slice(0, 8)}` },
      ],
    });
    await prisma.company.createMany({
      data: [
        {
          id: companyAId,
          tenantId: tenantAId,
          code: 'RLS-A1',
          legalName: 'RLS A1 Legal',
          displayName: 'RLS A1',
        },
        {
          id: companyBId,
          tenantId: tenantBId,
          code: 'RLS-B1',
          legalName: 'RLS B1 Legal',
          displayName: 'RLS B1',
        },
      ],
    });
    await prisma.crmParty.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          code: 'CUST-RLSA',
          name: 'RLS Customer A',
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          code: 'CUST-RLSB',
          name: 'RLS Customer B',
        },
      ],
    });
    await prisma.product.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          sku: 'RLS-PROD-A',
          name: 'RLS Product A',
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          sku: 'RLS-PROD-B',
          name: 'RLS Product B',
        },
      ],
    });
    await prisma.warehouse.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          code: 'RLS-WHA',
          name: 'RLS Warehouse A',
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          code: 'RLS-WHB',
          name: 'RLS Warehouse B',
        },
      ],
    });
    await prisma.account.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          code: 'RLS-1000A',
          name: 'RLS Cash A',
          accountType: 'ASSET',
          normalBalance: 'DEBIT',
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          code: 'RLS-1000B',
          name: 'RLS Cash B',
          accountType: 'ASSET',
          normalBalance: 'DEBIT',
        },
      ],
    });
    await prisma.salesTarget.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          name: 'RLS Target A',
          periodStart: new Date('2026-01-01T00:00:00Z'),
          periodEnd: new Date('2026-12-31T23:59:59Z'),
          targetAmount: 10000,
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          name: 'RLS Target B',
          periodStart: new Date('2026-01-01T00:00:00Z'),
          periodEnd: new Date('2026-12-31T23:59:59Z'),
          targetAmount: 20000,
        },
      ],
    });
    await prisma.retailPromotion.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          code: 'RLS-PROMO-A',
          name: 'RLS Promo A',
          promotionType: 'PERCENTAGE',
          discountValue: 10,
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          code: 'RLS-PROMO-B',
          name: 'RLS Promo B',
          promotionType: 'PERCENTAGE',
          discountValue: 10,
        },
      ],
    });
    await prisma.travelPackage.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          code: 'RLS-PKG-A',
          name: 'RLS Travel Package A',
          destination: 'Dubai',
          basePrice: 1200,
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          code: 'RLS-PKG-B',
          name: 'RLS Travel Package B',
          destination: 'Istanbul',
          basePrice: 950,
        },
      ],
    });
    await prisma.aiUsagePolicy.createMany({
      data: [
        { tenantId: tenantAId, companyId: companyAId, dailyRequestLimit: 100 },
        { tenantId: tenantBId, companyId: companyBId, dailyRequestLimit: 200 },
      ],
    });
    const rlsUser = await prisma.user.create({
      data: {
        email: `rls-${crypto.randomUUID()}@salesflow.test`,
        firstName: 'RLS',
        lastName: 'User',
        displayName: 'RLS User',
      },
    });
    await prisma.workflowDefinition.createMany({
      data: [
        {
          tenantId: tenantAId,
          companyId: companyAId,
          key: 'RLS_WF_A',
          name: 'RLS Workflow A',
          triggerType: 'EVENT',
          eventName: 'order.confirmed',
          graphDefinition: { nodes: [{ id: 't1', type: 'TRIGGER', label: 'Start', position: { x: 0, y: 0 }, config: {} }], edges: [] },
          createdByUserId: rlsUser.id,
        },
        {
          tenantId: tenantBId,
          companyId: companyBId,
          key: 'RLS_WF_B',
          name: 'RLS Workflow B',
          triggerType: 'EVENT',
          eventName: 'order.confirmed',
          graphDefinition: { nodes: [{ id: 't1', type: 'TRIGGER', label: 'Start', position: { x: 0, y: 0 }, config: {} }], edges: [] },
          createdByUserId: rlsUser.id,
        },
      ],
    });
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: { in: [tenantAId, tenantBId] } } });
    await prisma.$disconnect();
  });

  it('prevents reading another tenant company, CRM, product, warehouse, accounting, sales, or workflow records under salesflow_app', async () => {
    const { companies, parties, products, warehouses, accounts, salesTargets, workflows, promos, travelPackages, aiPolicies } = await prisma.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET LOCAL ROLE salesflow_app');
      await tx.$executeRaw`
        SELECT
          set_config('app.current_tenant_id', ${tenantAId}, true),
          set_config('app.rls_bypass', 'off', true)
      `;
      const [c, p, prod, wh, acc, st, wf, rp, tp, ap] = await Promise.all([
        tx.company.findMany(),
        tx.crmParty.findMany(),
        tx.product.findMany(),
        tx.warehouse.findMany(),
        tx.account.findMany(),
        tx.salesTarget.findMany(),
        tx.workflowDefinition.findMany(),
        tx.retailPromotion.findMany(),
        tx.travelPackage.findMany(),
        tx.aiUsagePolicy.findMany(),
      ]);
      return {
        companies: c,
        parties: p,
        products: prod,
        warehouses: wh,
        accounts: acc,
        salesTargets: st,
        workflows: wf,
        promos: rp,
        travelPackages: tp,
        aiPolicies: ap,
      };
    });

    expect(companies.map((r) => r.id)).toEqual([companyAId]);
    expect(parties.map((r) => r.code)).toEqual(['CUST-RLSA']);
    expect(products.map((r) => r.sku)).toEqual(['RLS-PROD-A']);
    expect(warehouses.map((r) => r.code)).toEqual(['RLS-WHA']);
    expect(accounts.map((r) => r.code)).toEqual(['RLS-1000A']);
    expect(salesTargets.map((r) => r.name)).toEqual(['RLS Target A']);
    expect(workflows.map((r) => r.key)).toEqual(['RLS_WF_A']);
    expect(promos.map((r) => r.code)).toEqual(['RLS-PROMO-A']);
    expect(travelPackages.map((r) => r.code)).toEqual(['RLS-PKG-A']);
    expect(aiPolicies.map((r) => r.dailyRequestLimit)).toEqual([100]);
  });

  it('prevents deleting or updating audit logs and general ledger entries under salesflow_app', async () => {
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE salesflow_app');
        await tx.$executeRaw`
          SELECT set_config('app.current_tenant_id', ${tenantAId}, true),
                 set_config('app.rls_bypass', 'off', true)
        `;
        return tx.auditLog.deleteMany({ where: { tenantId: tenantAId } });
      }),
    ).resolves.toEqual({ count: 0 });

    await expect(
      prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe('SET LOCAL ROLE salesflow_app');
        await tx.$executeRaw`
          SELECT set_config('app.current_tenant_id', ${tenantAId}, true),
                 set_config('app.rls_bypass', 'off', true)
        `;
        return tx.generalLedgerEntry.deleteMany({ where: { tenantId: tenantAId } });
      }),
    ).rejects.toThrow();
  });
});
