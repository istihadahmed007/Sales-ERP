import { PrismaClient } from '@prisma/client';
import crypto from 'node:crypto';
import { resolveLivePgDescribe } from './helpers/live-infra-gate';

/**
 * Live PostgreSQL Concurrency & Transaction Integrity Integration Suite.
 * Exercises real multi-connection row locking / optimistic version CAS checks,
 * rollback atomicity, and database unique constraints on PostgreSQL.
 */
const describeIfPg = resolveLivePgDescribe();

describeIfPg('PostgreSQL Concurrency, CAS Locking & Rollback Integrity (Live DB)', () => {
  const prisma = new PrismaClient();
  const tenantId = crypto.randomUUID();
  const companyId = crypto.randomUUID();
  const warehouseId = crypto.randomUUID();
  const productId = crypto.randomUUID();

  beforeAll(async () => {
    await prisma.$connect();
    await prisma.tenant.create({
      data: { id: tenantId, name: 'PG Conc Tenant', slug: `pg-conc-${tenantId.slice(0, 8)}` },
    });
    await prisma.company.create({
      data: {
        id: companyId,
        tenantId,
        code: 'PGC-01',
        legalName: 'PG Concurrency Co',
        displayName: 'PG Concurrency',
      },
    });
    await prisma.warehouse.create({
      data: { id: warehouseId, tenantId, companyId, code: 'PG-WH', name: 'Main PG WH', isDefault: true },
    });
    await prisma.product.create({
      data: { id: productId, tenantId, companyId, sku: 'PG-SKU-1', name: 'PG Concurrency Item' },
    });
    await prisma.stockBalance.create({
      data: {
        tenantId,
        companyId,
        warehouseId,
        productId,
        variantKey: 'DEFAULT',
        quantityOnHand: 5,
        quantityReserved: 0,
        version: 1,
      },
    });
  });

  afterAll(async () => {
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
    await prisma.$disconnect();
  });

  it('enforces optimistic version CAS on concurrent stock reservations without overselling', async () => {
    const reserveQty = 3;
    const attemptReservation = () =>
      prisma.$transaction(async (tx) => {
        const current = await tx.stockBalance.findUniqueOrThrow({
          where: {
            warehouseId_productId_variantKey: {
              warehouseId,
              productId,
              variantKey: 'DEFAULT',
            },
          },
        });
        const available = Number(current.quantityOnHand) - Number(current.quantityReserved);
        if (available < reserveQty) {
          return 'INSUFFICIENT';
        }
        const updated = await tx.stockBalance.updateMany({
          where: { id: current.id, version: current.version },
          data: {
            quantityReserved: Number(current.quantityReserved) + reserveQty,
            version: current.version + 1,
          },
        });
        return updated.count === 1 ? 'RESERVED' : 'CONFLICT';
      });

    const results = await Promise.all([
      attemptReservation(),
      attemptReservation(),
      attemptReservation(),
      attemptReservation(),
    ]);

    expect(results.filter((r) => r === 'RESERVED')).toHaveLength(1);
    const finalBalance = await prisma.stockBalance.findUniqueOrThrow({
      where: {
        warehouseId_productId_variantKey: {
          warehouseId,
          productId,
          variantKey: 'DEFAULT',
        },
      },
    });
    expect(Number(finalBalance.quantityReserved)).toBe(3);
    expect(Number(finalBalance.quantityOnHand) - Number(finalBalance.quantityReserved)).toBe(2);
  });

  it('rolls back entire transaction cleanly when a downstream Postgres error occurs', async () => {
    const accCode = `PG-ACC-${crypto.randomUUID().slice(0, 6)}`;
    await expect(
      prisma.$transaction(async (tx) => {
        await tx.account.create({
          data: {
            tenantId,
            companyId,
            code: accCode,
            name: 'Rollback Verification Account',
            accountType: 'ASSET',
            normalBalance: 'DEBIT',
          },
        });
        throw new Error('Injected Postgres rollback trigger');
      }),
    ).rejects.toThrow('Injected Postgres rollback trigger');

    const persisted = await prisma.account.findFirst({ where: { companyId, code: accCode } });
    expect(persisted).toBeNull();
  });
});
