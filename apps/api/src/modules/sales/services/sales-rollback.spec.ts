import { BadRequestException, ForbiddenException } from '@nestjs/common';
import {
  CrmPartyKind,
  CrmPartyStatus,
  CrmPartyType,
  ModuleInstallStatus,
  ProductItemType,
  SalesOrderStatus,
} from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import crypto from 'node:crypto';
import { InMemoryPrismaService } from '../../../../test/helpers/in-memory-prisma';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AccountingLedgerService } from '../../accounting/services/accounting-ledger.service';
import { AccountingSetupService } from '../../accounting/services/accounting-setup.service';
import { AccountingSubledgerService } from '../../accounting/services/accounting-subledger.service';
import { AuditService } from '../../audit/audit.service';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { InventoryService } from '../../inventory/services/inventory.service';
import { StockLedgerService } from '../../inventory/services/stock-ledger.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { ProcurementService } from '../../procurement/services/procurement.service';
import { RbacService } from '../../rbac/services/rbac.service';
import { SalesBillingService } from './sales-billing.service';
import { SalesOrdersService } from './sales-orders.service';
import { SalesReportsService } from './sales-reports.service';

describe('Sales Management & Cross-Module ACID Rollback Integration', () => {
  let prisma: InMemoryPrismaService;
  let setupService: AccountingSetupService;
  let ordersService: SalesOrdersService;
  let billingService: SalesBillingService;

  const tenantId = crypto.randomUUID();
  const companyId = crypto.randomUUID();
  const userId = crypto.randomUUID();
  const customerId = crypto.randomUUID();
  const warehouseId = crypto.randomUUID();
  const prodInStockId = crypto.randomUUID();
  const prodShortStockId = crypto.randomUUID();

  const actor: AuthenticatedUser = {
    userId,
    email: 'owner@salesflow.test',
    displayName: 'Owner',
    sessionId: crypto.randomUUID(),
    tokenVersion: 1,
  };

  const ownerScope: ResolvedAuthorizationScope = {
    tenantId,
    membershipId: crypto.randomUUID(),
    isOwner: true,
    maxRank: 100,
    tenantPermissions: Object.values(PERMISSION_KEYS),
    companyPermissions: {},
    branchPermissions: {},
    branchToCompany: {},
  };

  const meta = { ipAddress: '127.0.0.1', userAgent: 'jest', requestId: crypto.randomUUID() };

  beforeEach(async () => {
    prisma = new InMemoryPrismaService();
    const rbacService = new RbacService(prisma as unknown as PrismaService, {
      record: jest.fn(),
    } as unknown as AuditService);
    const auditService = new AuditService(
      { warn: jest.fn(), error: jest.fn(), debug: jest.fn(), info: jest.fn() } as never,
      prisma as unknown as PrismaService,
    );
    const domainEvents = new DomainEventsService(prisma as unknown as PrismaService, {
      debug: jest.fn(),
    } as never);
    const notifications = new NotificationsService(
      prisma as unknown as PrismaService,
      rbacService,
    );
    const stockLedger = new StockLedgerService(domainEvents);
    const inventoryService = new InventoryService(
      prisma as unknown as PrismaService,
      rbacService,
      stockLedger,
      domainEvents,
      auditService,
    );
    const procurementService = new ProcurementService(
      prisma as unknown as PrismaService,
      rbacService,
      stockLedger,
      domainEvents,
      auditService,
    );
    const ledgerService = new AccountingLedgerService(domainEvents);
    setupService = new AccountingSetupService(
      prisma as unknown as PrismaService,
      rbacService,
      auditService,
      domainEvents,
      ledgerService,
    );
    const subledgerService = new AccountingSubledgerService(
      prisma as unknown as PrismaService,
      rbacService,
      domainEvents,
      ledgerService,
    );
    const reportsService = new SalesReportsService(
      prisma as unknown as PrismaService,
      rbacService,
      auditService,
      domainEvents,
      notifications,
      subledgerService,
    );
    ordersService = new SalesOrdersService(
      prisma as unknown as PrismaService,
      rbacService,
      auditService,
      domainEvents,
      notifications,
      ledgerService,
      inventoryService,
      procurementService,
    );
    billingService = new SalesBillingService(
      prisma as unknown as PrismaService,
      rbacService,
      auditService,
      domainEvents,
      notifications,
      ledgerService,
      subledgerService,
      ordersService,
      reportsService,
    );

    prisma.state.users.push({
      id: userId,
      email: actor.email,
      displayName: 'Sales Owner',
      tokenVersion: 1,
      deletedAt: null,
    });
    prisma.state.tenants.push({
      id: tenantId,
      name: 'Rollback Co',
      slug: 'rollback-co',
      deletedAt: null,
    });
    prisma.state.companies.push({
      id: companyId,
      tenantId,
      code: 'RB',
      displayName: 'Rollback Corp',
      baseCurrency: 'USD',
      deletedAt: null,
    });
    prisma.state.crmParties.push({
      id: customerId,
      tenantId,
      companyId,
      branchId: null,
      code: 'CUST-1',
      partyType: CrmPartyType.CUSTOMER,
      kind: CrmPartyKind.ORGANIZATION,
      name: 'Acme Buyer',
      currency: 'USD',
      paymentTermsDays: 15,
      status: CrmPartyStatus.ACTIVE,
      deletedAt: null,
    });
    prisma.state.warehouses.push({
      id: warehouseId,
      tenantId,
      companyId,
      branchId: null,
      code: 'WH-1',
      name: 'Main WH',
      isDefault: true,
      isActive: true,
      deletedAt: null,
    });
    prisma.state.products.push(
      {
        id: prodInStockId,
        tenantId,
        companyId,
        itemType: ProductItemType.STOCKED_GOOD,
        name: 'Widget A',
        sku: 'WID-A',
        trackInventory: true,
        allowNegativeStock: false,
        costPrice: 40,
        sellingPrice: 100,
        reorderLevel: 1,
        deletedAt: null,
      },
      {
        id: prodShortStockId,
        tenantId,
        companyId,
        itemType: ProductItemType.STOCKED_GOOD,
        name: 'Widget B',
        sku: 'WID-B',
        trackInventory: true,
        allowNegativeStock: false,
        costPrice: 50,
        sellingPrice: 150,
        reorderLevel: 1,
        deletedAt: null,
      },
    );
    prisma.state.stockBalances.push(
      {
        id: crypto.randomUUID(),
        tenantId,
        companyId,
        warehouseId,
        productId: prodInStockId,
        variantKey: 'DEFAULT',
        quantityOnHand: 5,
        quantityReserved: 0,
        quantityIncoming: 0,
        averageCost: 40,
        version: 1,
      },
      {
        id: crypto.randomUUID(),
        tenantId,
        companyId,
        warehouseId,
        productId: prodShortStockId,
        variantKey: 'DEFAULT',
        quantityOnHand: 0,
        quantityReserved: 0,
        quantityIncoming: 0,
        averageCost: 50,
        version: 1,
      },
    );

    const salesMod = prisma.state.businessModules.find((m) => m.key === 'SALES')!;
    const accMod = prisma.state.businessModules.find((m) => m.key === 'ACCOUNTING')!;
    prisma.state.tenantModules.push(
      { id: crypto.randomUUID(), tenantId, moduleId: salesMod.id, status: ModuleInstallStatus.ENABLED },
      { id: crypto.randomUUID(), tenantId, moduleId: accMod.id, status: ModuleInstallStatus.ENABLED },
    );

    await setupService.bootstrap(tenantId, actor, ownerScope, { companyId, fiscalYear: 2026 }, meta);
  });

  it('rolls back SalesInvoice, ArInvoice, JournalEntry, and Notifications if Accounting period is CLOSED', async () => {
    const periods = await setupService.listFiscalPeriods(tenantId, actor, ownerScope, {
      companyId,
      page: 1,
      limit: 20,
    });
    const novPeriod = periods.find((p) => p.periodNumber === 11)!;
    await setupService.closeFiscalPeriod(tenantId, novPeriod.id, actor, ownerScope, {}, meta);

    const beforeInvCount = prisma.state.salesInvoices.length;
    const beforeArCount = prisma.state.arInvoices.length;
    const beforeJeCount = prisma.state.journalEntries.length;
    const beforeNotifCount = prisma.state.appNotifications.length;

    await expect(
      billingService.generateInvoice(
        tenantId,
        actor,
        ownerScope,
        {
          companyId,
          customerId,
          issueDate: '2026-11-15T00:00:00.000Z',
          lines: [{ productId: prodInStockId, quantity: 2, unitPrice: 100 }],
        },
        meta,
      ),
    ).rejects.toThrow(ForbiddenException);

    // Every table must roll back atomically on error
    expect(prisma.state.salesInvoices.length).toBe(beforeInvCount);
    expect(prisma.state.arInvoices.length).toBe(beforeArCount);
    expect(prisma.state.journalEntries.length).toBe(beforeJeCount);
    expect(prisma.state.appNotifications.length).toBe(beforeNotifCount);
  });

  it('rolls back earlier line stock reservations if confirming multi-line SalesOrder fails on short second item', async () => {
    const order = await ordersService.createSalesOrder(
      tenantId,
      actor,
      ownerScope,
      {
        companyId,
        customerId,
        warehouseId,
        orderDate: '2026-11-20T00:00:00.000Z',
        lines: [
          { productId: prodInStockId, quantity: 2, unitPrice: 100 },
          { productId: prodShortStockId, quantity: 3, unitPrice: 150 },
        ],
      },
      meta,
    );

    await expect(
      ordersService.confirmSalesOrder(
        tenantId,
        order!.id,
        actor,
        ownerScope,
        { reserveStock: true, createBackorderPr: false },
        meta,
      ),
    ).rejects.toThrow(BadRequestException);

    const storedOrder = prisma.state.salesOrders.find((o) => o.id === order!.id)!;
    const bal1 = prisma.state.stockBalances.find((b) => b.productId === prodInStockId)!;

    expect(storedOrder.status).toBe(SalesOrderStatus.DRAFT);
    expect(Number(bal1.quantityReserved)).toBe(0);
    expect(prisma.state.stockReservations.length).toBe(0);
    expect(prisma.state.appNotifications.length).toBe(0);
  });
});
