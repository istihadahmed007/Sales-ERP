import { BadRequestException, ConflictException } from '@nestjs/common';
import {
  DomainEventStatus,
  LowStockAlertStatus,
  Prisma,
  ProductItemType,
  SerialStatus,
  StockMovementType,
  WarehouseType,
} from '@prisma/client';
import crypto from 'node:crypto';
import { InMemoryPrismaService } from '../../../../test/helpers/in-memory-prisma';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { StockLedgerService, computeMovingAverageCost } from './stock-ledger.service';

describe('StockLedgerService', () => {
  let prisma: InMemoryPrismaService;
  let ledgerService: StockLedgerService;
  let mockQueueService: { enqueueDomainEvent: ReturnType<typeof jest.fn> };

  const tenantId = crypto.randomUUID();
  const companyId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const warehouseId = crypto.randomUUID();
  const productId = crypto.randomUUID();
  const serviceProductId = crypto.randomUUID();
  const serialProductId = crypto.randomUUID();
  const lotProductId = crypto.randomUUID();

  beforeEach(async () => {
    prisma = new InMemoryPrismaService();
    mockQueueService = {
      enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: 'evt-1' }),
    };
    const mockLogger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    };
    const domainEventsService = new DomainEventsService(
      prisma as never,
      mockLogger as never,
      mockQueueService as never,
    );
    ledgerService = new StockLedgerService(domainEventsService);

    await prisma.withSystemContext(async (tx: Prisma.TransactionClient) => {
      await tx.tenant.create({
        data: { id: tenantId, name: 'Ledger Test Tenant', slug: 'ledger-test' },
      });
      await tx.company.create({
        data: {
          id: companyId,
          tenantId,
          code: 'COMP1',
          legalName: 'Comp 1 Ltd',
          displayName: 'Comp 1',
        },
      });
      await tx.user.create({
        data: {
          id: userId,
          email: 'ledger@example.com',
          firstName: 'Ledger',
          lastName: 'Tester',
          displayName: 'Ledger Tester',
          passwordHash: 'hash',
        },
      });
      await tx.warehouse.create({
        data: {
          id: warehouseId,
          tenantId,
          companyId,
          code: 'WH-1',
          name: 'Main Warehouse',
          warehouseType: WarehouseType.MAIN,
          isActive: true,
        },
      });
      await tx.product.create({
        data: {
          id: productId,
          tenantId,
          companyId,
          sku: 'SKU-STD',
          name: 'Standard Hardware',
          itemType: ProductItemType.STOCKED_GOOD,
          trackInventory: true,
          reorderLevel: 5,
          costPrice: 10,
          sellingPrice: 25,
        },
      });
      await tx.product.create({
        data: {
          id: serviceProductId,
          tenantId,
          companyId,
          sku: 'SKU-SVC',
          name: 'Installation Service',
          itemType: ProductItemType.SERVICE,
          trackInventory: false,
          sellingPrice: 100,
        },
      });
      await tx.product.create({
        data: {
          id: serialProductId,
          tenantId,
          companyId,
          sku: 'SKU-SER',
          name: 'Serial Terminal',
          itemType: ProductItemType.STOCKED_GOOD,
          trackInventory: true,
          trackSerials: true,
          costPrice: 50,
          sellingPrice: 120,
        },
      });
      await tx.product.create({
        data: {
          id: lotProductId,
          tenantId,
          companyId,
          sku: 'SKU-LOT',
          name: 'Thermal Paper Box',
          itemType: ProductItemType.STOCKED_GOOD,
          trackInventory: true,
          trackLots: true,
          costPrice: 5,
          sellingPrice: 12,
        },
      });
    });
  });

  it('computes weighted moving average cost accurately across receipts', () => {
    expect(computeMovingAverageCost(0, 0, 10, 12.5)).toBe(12.5);
    expect(computeMovingAverageCost(10, 10, 10, 20)).toBe(15);
    expect(computeMovingAverageCost(6, 120, 4, 150)).toBe(132);
  });

  it('prevents stock movements on non-stocked service items', async () => {
    await expect(
      prisma.withSystemContext((tx: Prisma.TransactionClient) =>
        ledgerService.applyStockMovement(tx, {
          tenantId,
          companyId,
          warehouseId,
          productId: serviceProductId,
          movementType: StockMovementType.OPENING_STOCK,
          quantityDelta: 5,
          referenceType: 'TEST',
          idempotencyKey: 'SVC-1',
          performedByUserId: userId,
        }),
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('prevents overselling and duplicate idempotency keys, and resolves low-stock alerts automatically', async () => {
    // Receive 3 units -> triggers OPEN alert because reorderLevel = 5
    await prisma.withSystemContext((tx: Prisma.TransactionClient) =>
      ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId,
        movementType: StockMovementType.PURCHASE_RECEIPT,
        quantityDelta: 3,
        unitCost: 10,
        referenceType: 'PO',
        idempotencyKey: 'REC-1',
        performedByUserId: userId,
      }),
    );

    const openAlerts = await prisma.withSystemContext((tx: Prisma.TransactionClient) => tx.lowStockAlert.findMany());
    expect(openAlerts).toHaveLength(1);
    expect(openAlerts[0]?.status).toBe(LowStockAlertStatus.OPEN);

    // Duplicate idempotencyKey must throw ConflictException
    await expect(
      prisma.withSystemContext((tx: Prisma.TransactionClient) =>
        ledgerService.applyStockMovement(tx, {
          tenantId,
          companyId,
          warehouseId,
          productId,
          movementType: StockMovementType.PURCHASE_RECEIPT,
          quantityDelta: 3,
          unitCost: 10,
          referenceType: 'PO',
          idempotencyKey: 'REC-1',
          performedByUserId: userId,
        }),
      ),
    ).rejects.toThrow(ConflictException);

    // Issuing 4 when only 3 available must fail (overselling protection)
    await expect(
      prisma.withSystemContext((tx: Prisma.TransactionClient) =>
        ledgerService.applyStockMovement(tx, {
          tenantId,
          companyId,
          warehouseId,
          productId,
          movementType: StockMovementType.SALE_ISSUE,
          quantityDelta: -4,
          referenceType: 'ORDER',
          idempotencyKey: 'ISSUE-OVER',
          performedByUserId: userId,
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    // Receive 7 more @ $20 -> balance=10, avgCost = (3*10 + 7*20)/10 = 17, alert resolves
    const res2 = await prisma.withSystemContext((tx: Prisma.TransactionClient) =>
      ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId,
        movementType: StockMovementType.PURCHASE_RECEIPT,
        quantityDelta: 7,
        unitCost: 20,
        referenceType: 'PO',
        idempotencyKey: 'REC-2',
        performedByUserId: userId,
      }),
    );
    expect(res2.balance.quantityOnHand).toBe(10);
    expect(res2.balance.averageCost).toBe(17);

    const resolvedAlerts = await prisma.withSystemContext((tx: Prisma.TransactionClient) => tx.lowStockAlert.findMany());
    expect(resolvedAlerts[0]?.status).toBe(LowStockAlertStatus.RESOLVED);

    const events = await prisma.withSystemContext((tx: Prisma.TransactionClient) => tx.domainEvent.findMany());
    expect(events.some((e) => e.status === DomainEventStatus.PENDING)).toBe(true);
    expect(events.some((e) => e.eventName === 'inventory.low_stock.triggered')).toBe(true);
    expect(events.some((e) => e.eventName === 'inventory.low_stock.resolved')).toBe(true);
  });

  it('fulfills reserved stock atomically using consumeReserved without blocking on reduced available balance', async () => {
    await prisma.withSystemContext(async (tx: Prisma.TransactionClient) => {
      await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId,
        movementType: StockMovementType.OPENING_STOCK,
        quantityDelta: 10,
        unitCost: 10,
        referenceType: 'OPENING',
        idempotencyKey: 'OPEN-10',
        performedByUserId: userId,
      });

      await tx.stockBalance.update({
        where: {
          warehouseId_productId_variantKey: {
            warehouseId,
            productId,
            variantKey: 'DEFAULT',
          },
        },
        data: { quantityReserved: 8 },
      });

      // Only 2 unreserved, fulfilling 8 with consumeReserved=true succeeds safely
      const fulfilled = await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId,
        movementType: StockMovementType.SALE_ISSUE,
        quantityDelta: -8,
        consumeReserved: true,
        referenceType: 'RESERVATION',
        idempotencyKey: 'FULFILL-8',
        performedByUserId: userId,
      });
      expect(fulfilled.balance.quantityOnHand).toBe(2);

      const bal = await tx.stockBalance.findUnique({
        where: {
          warehouseId_productId_variantKey: {
            warehouseId,
            productId,
            variantKey: 'DEFAULT',
          },
        },
      });
      expect(Number(bal?.quantityReserved)).toBe(0);
      expect(Number(bal?.quantityOnHand)).toBe(2);
    });
  });

  it('enforces FEFO lot deduction and strict serial tracking lifecycle', async () => {
    await prisma.withSystemContext(async (tx: Prisma.TransactionClient) => {
      await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId: lotProductId,
        lotNumber: 'LOT-LATE',
        expiryDate: new Date('2028-06-01T00:00:00Z'),
        movementType: StockMovementType.OPENING_STOCK,
        quantityDelta: 5,
        referenceType: 'OPENING',
        idempotencyKey: 'LOT-OPEN-LATE',
        performedByUserId: userId,
      });
      await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId: lotProductId,
        lotNumber: 'LOT-SOON',
        expiryDate: new Date('2027-01-15T00:00:00Z'),
        movementType: StockMovementType.OPENING_STOCK,
        quantityDelta: 5,
        referenceType: 'OPENING',
        idempotencyKey: 'LOT-OPEN-SOON',
        performedByUserId: userId,
      });

      const out = await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId: lotProductId,
        movementType: StockMovementType.SALE_ISSUE,
        quantityDelta: -3,
        referenceType: 'SALE',
        idempotencyKey: 'LOT-FEFO-OUT',
        performedByUserId: userId,
      });
      const soonLot = await tx.inventoryLot.findUnique({
        where: {
          warehouseId_productId_variantKey_lotNumber: {
            warehouseId,
            productId: lotProductId,
            variantKey: 'DEFAULT',
            lotNumber: 'LOT-SOON',
          },
        },
      });
      expect(out.movement.lotId).toBe(soonLot?.id);
      expect(Number(soonLot?.quantityOnHand)).toBe(2);
    });

    // Serial count mismatch rejected
    await expect(
      prisma.withSystemContext((tx: Prisma.TransactionClient) =>
        ledgerService.applyStockMovement(tx, {
          tenantId,
          companyId,
          warehouseId,
          productId: serialProductId,
          movementType: StockMovementType.OPENING_STOCK,
          quantityDelta: 2,
          serialNumbers: ['ONLY-ONE'],
          referenceType: 'OPENING',
          idempotencyKey: 'SER-BAD',
          performedByUserId: userId,
        }),
      ),
    ).rejects.toThrow(BadRequestException);

    // Valid serial receipt + transfer out -> IN_TRANSIT
    await prisma.withSystemContext(async (tx: Prisma.TransactionClient) => {
      await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId: serialProductId,
        movementType: StockMovementType.OPENING_STOCK,
        quantityDelta: 2,
        serialNumbers: ['SN-A1', 'SN-A2'],
        referenceType: 'OPENING',
        idempotencyKey: 'SER-OK',
        performedByUserId: userId,
      });
      await ledgerService.applyStockMovement(tx, {
        tenantId,
        companyId,
        warehouseId,
        productId: serialProductId,
        movementType: StockMovementType.TRANSFER_OUT,
        quantityDelta: -1,
        serialNumbers: ['SN-A1'],
        referenceType: 'TRANSFER',
        idempotencyKey: 'SER-XFER-OUT',
        performedByUserId: userId,
      });
      const sn1 = await tx.inventorySerial.findUnique({
        where: {
          companyId_productId_serialNumber: {
            companyId,
            productId: serialProductId,
            serialNumber: 'SN-A1',
          },
        },
      });
      expect(sn1?.status).toBe(SerialStatus.IN_TRANSIT);
    });
  });
});
