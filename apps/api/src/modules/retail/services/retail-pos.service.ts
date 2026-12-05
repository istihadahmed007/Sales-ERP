import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ArApDocumentType,
  AuditOutcome,
  CashierSessionStatus,
  NotificationCategory,
  PaymentType,
  Prisma,
  RetailPaymentMethod,
  StockMovementType,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS, DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { assertCompanyModuleActiveInTx } from '../../../common/guards/module-entitlement.guard';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../../common/utils/pagination';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AccountingSubledgerService } from '../../accounting/services/accounting-subledger.service';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { StockLedgerService } from '../../inventory/services/stock-ledger.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  BarcodeScanQueryDto,
  CloseCashierSessionDto,
  CreatePosSaleDto,
  CreatePosTerminalDto,
  OpenCashierSessionDto,
  RetailScopeQueryDto,
} from '../dto/retail.dto';
import {
  applyLoyaltyMutationInTx,
  dispatchDomainEvents,
  ensureWalkInCustomerInTx,
  mapRetailPaymentMethod,
  priceAndValidateRetailLinesInTx,
} from '../utils/retail-pricing.helper';

@Injectable()
export class RetailPosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly stockLedgerService: StockLedgerService,
    private readonly accountingSubledgerService: AccountingSubledgerService,
  ) {}

  async listTerminals(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: RetailScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.RETAIL_POS_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.posTerminal.findMany({
          where: { tenantId, ...locationFilter },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            warehouse: { select: { id: true, code: true, name: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createTerminal(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePosTerminalDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_POS_OPERATE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(tx, tenantId, dto.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        const warehouse = await tx.warehouse.findFirst({
          where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null, isActive: true },
        });
        if (!warehouse) {
          throw new NotFoundException('Active warehouse not found for POS terminal');
        }

        const dup = await tx.posTerminal.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code.trim().toUpperCase() } },
        });
        if (dup) {
          throw new ConflictException(`POS terminal code '${dto.code}' already exists in company`);
        }

        const terminal = await tx.posTerminal.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            warehouseId: warehouse.id,
            code: dto.code.trim().toUpperCase(),
            name: dto.name.trim(),
          },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            warehouse: { select: { id: true, code: true, name: true } },
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'RETAIL_TERMINAL_CREATED',
            resourceType: 'pos_terminal',
            resourceId: terminal.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { code: terminal.code, warehouseId: warehouse.id },
          },
          tx,
        );

        return terminal;
      },
    );
  }

  async listSessions(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: RetailScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.RETAIL_POS_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.cashierSession.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.status ? { status: query.status as CashierSessionStatus } : {}),
          },
          include: {
            terminal: { select: { id: true, code: true, name: true, warehouseId: true } },
            cashier: { select: { id: true, displayName: true, email: true } },
            closedBy: { select: { id: true, displayName: true, email: true } },
          },
          orderBy: { openedAt: 'desc' },
        }),
    );
  }

  async openSession(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: OpenCashierSessionDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const terminal = await tx.posTerminal.findFirst({
        where: { id: dto.terminalId, tenantId, isActive: true },
      });
      if (!terminal) {
        throw new NotFoundException('Active POS terminal was not found');
      }

      await assertCompanyModuleActiveInTx(tx, tenantId, terminal.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_POS_OPERATE, {
        companyId: terminal.companyId,
        branchId: terminal.branchId,
      });

      const activeSession = await tx.cashierSession.findFirst({
        where: {
          terminalId: terminal.id,
          companyId: terminal.companyId,
          status: CashierSessionStatus.OPEN,
        },
      });
      if (activeSession) {
        throw new ConflictException(
          `Terminal ${terminal.code} already has an open cashier session (${activeSession.sessionNumber})`,
        );
      }

      const sessionNumber = generateRecordCode('SHFT');
      const openingFloat = roundMoney(dto.openingFloat);
      const session = await tx.cashierSession.create({
        data: {
          tenantId,
          companyId: terminal.companyId,
          branchId: terminal.branchId,
          terminalId: terminal.id,
          cashierUserId: actor.userId,
          sessionNumber,
          status: CashierSessionStatus.OPEN,
          openingFloat,
          expectedCash: openingFloat,
          notes: dto.notes?.trim() ?? null,
        },
        include: {
          terminal: { select: { id: true, code: true, name: true, warehouseId: true } },
          cashier: { select: { id: true, displayName: true, email: true } },
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: terminal.companyId,
        branchId: terminal.branchId,
        aggregateType: 'CASHIER_SESSION',
        aggregateId: session.id,
        eventName: DOMAIN_EVENT_NAMES.RETAIL_SESSION_OPENED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:SHFT-OPEN:${session.id}`,
        payload: {
          sessionId: session.id,
          sessionNumber: session.sessionNumber,
          terminalId: terminal.id,
          openingFloat,
          cashierUserId: actor.userId,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: terminal.companyId,
          branchId: terminal.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'RETAIL_SESSION_OPENED',
          resourceType: 'cashier_session',
          resourceId: session.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { sessionNumber, openingFloat },
        },
        tx,
      );

      return { session, events: [evt] };
    });

    await dispatchDomainEvents(this.domainEventsService, res.events);
    return res.session;
  }

  async closeSession(
    tenantId: string,
    sessionId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CloseCashierSessionDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const session = await tx.cashierSession.findFirst({
        where: { id: sessionId, tenantId },
        include: { terminal: true },
      });
      if (!session) {
        throw new NotFoundException('Cashier session was not found');
      }

      await assertCompanyModuleActiveInTx(tx, tenantId, session.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_POS_OPERATE, {
        companyId: session.companyId,
        branchId: session.branchId,
      });

      if (session.status !== CashierSessionStatus.OPEN) {
        throw new BadRequestException('Cashier session is already closed');
      }

      const counted = roundMoney(dto.closingCountedCash);
      const expected = roundMoney(Number(session.expectedCash));
      const variance = roundMoney(counted - expected);

      const closed = await tx.cashierSession.update({
        where: { id: session.id },
        data: {
          status: CashierSessionStatus.CLOSED,
          closingCountedCash: counted,
          cashVariance: variance,
          closedByUserId: actor.userId,
          closedAt: new Date(),
          ...(dto.notes ? { notes: dto.notes.trim() } : {}),
        },
        include: {
          terminal: { select: { id: true, code: true, name: true } },
          cashier: { select: { id: true, displayName: true, email: true } },
          closedBy: { select: { id: true, displayName: true, email: true } },
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: session.companyId,
        branchId: session.branchId,
        aggregateType: 'CASHIER_SESSION',
        aggregateId: session.id,
        eventName: DOMAIN_EVENT_NAMES.RETAIL_SESSION_CLOSED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:SHFT-CLOSE:${session.id}`,
        payload: {
          sessionId: session.id,
          sessionNumber: session.sessionNumber,
          expectedCash: expected,
          closingCountedCash: counted,
          cashVariance: variance,
        },
      });

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: session.companyId,
        branchId: session.branchId,
        recipientUserId: actor.userId,
        category: NotificationCategory.SALES,
        eventType: 'RETAIL_SHIFT_CLOSED',
        title: `POS shift ${session.sessionNumber} closed`,
        message: `Expected cash ${expected.toFixed(2)}, counted ${counted.toFixed(2)}, variance ${variance.toFixed(2)}.`,
        resourceType: 'cashier_session',
        resourceId: session.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: session.companyId,
          branchId: session.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'RETAIL_SESSION_CLOSED',
          resourceType: 'cashier_session',
          resourceId: session.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { expectedCash: expected, closingCountedCash: counted, cashVariance: variance },
        },
        tx,
      );

      return { session: closed, events: [evt] };
    });

    await dispatchDomainEvents(this.domainEventsService, res.events);
    return res.session;
  }

  async scanBarcode(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: BarcodeScanQueryDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_POS_READ, {
      companyId: query.companyId,
    });

    const term = query.code.trim();
    if (!term) {
      throw new BadRequestException('Barcode or SKU query is required');
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(tx, tenantId, query.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);

        const variant = await tx.productVariant.findFirst({
          where: {
            companyId: query.companyId,
            tenantId,
            deletedAt: null,
            isActive: true,
            OR: [{ barcode: term }, { sku: term }],
          },
        });

        const product = variant
          ? await tx.product.findFirst({
              where: { id: variant.productId, companyId: query.companyId, deletedAt: null },
              include: { taxRate: true },
            })
          : await tx.product.findFirst({
              where: {
                companyId: query.companyId,
                tenantId,
                deletedAt: null,
                isActive: true,
                OR: [{ barcode: term }, { sku: term }],
              },
              include: { taxRate: true },
            });

        if (!product) {
          throw new NotFoundException(`No active product or variant matched barcode/SKU '${term}'`);
        }

        let stockAvailable: number | null = null;
        if (query.warehouseId && product.trackInventory) {
          const bal = await tx.stockBalance.findUnique({
            where: {
              warehouseId_productId_variantKey: {
                warehouseId: query.warehouseId,
                productId: product.id,
                variantKey: variant?.id ?? 'DEFAULT',
              },
            },
          });
          stockAvailable = Math.max(
            0,
            Number(bal?.quantityOnHand ?? 0) - Number(bal?.quantityReserved ?? 0),
          );
        }

        return {
          matchedBy: variant ? 'VARIANT' : 'PRODUCT',
          productId: product.id,
          variantId: variant?.id ?? null,
          sku: variant?.sku ?? product.sku,
          barcode: variant?.barcode ?? product.barcode ?? null,
          name: variant ? `${product.name} (${variant.name})` : product.name,
          unitPrice: Number(variant?.sellingPrice ?? product.sellingPrice),
          taxRatePercent: product.taxRate?.isActive ? Number(product.taxRate.ratePercent) : 0,
          trackInventory: product.trackInventory,
          stockAvailable,
        };
      },
    );
  }

  async listSales(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: RetailScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.RETAIL_POS_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.PosSaleWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.posSale.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true } },
              session: { select: { id: true, sessionNumber: true } },
              promotion: { select: { id: true, code: true, name: true } },
              items: { orderBy: { lineNumber: 'asc' } },
            },
            orderBy: [{ soldAt: 'desc' }, { id: 'desc' }],
          }),
          tx.posSale.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async checkout(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreatePosSaleDto,
    meta: RequestClientMeta,
  ) {
    const saleKey = crypto.randomUUID();

    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const session = await tx.cashierSession.findFirst({
        where: { id: dto.sessionId, tenantId },
        include: { terminal: true },
      });
      if (!session) {
        throw new NotFoundException('Cashier session was not found');
      }
      if (session.status !== CashierSessionStatus.OPEN) {
        throw new BadRequestException('POS checkout requires an OPEN cashier session');
      }

      const companyId = session.companyId;
      const branchId = session.branchId;
      const warehouseId = session.terminal.warehouseId;

      await assertCompanyModuleActiveInTx(tx, tenantId, companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_POS_OPERATE, {
        companyId,
        branchId,
      });

      const company = await tx.company.findUnique({ where: { id: companyId } });
      const currency = company?.baseCurrency ?? 'USD';

      if (dto.customerId) {
        const cust = await tx.crmParty.findFirst({
          where: { id: dto.customerId, companyId, tenantId, deletedAt: null },
        });
        if (!cust) {
          throw new NotFoundException('Selected retail customer not found in company');
        }
      }

      const pricing = await priceAndValidateRetailLinesInTx(tx, {
        tenantId,
        companyId,
        warehouseId,
        promotionCode: dto.promotionCode,
        customerId: dto.customerId,
        redeemLoyaltyPoints: dto.redeemLoyaltyPoints,
        lines: dto.lines,
      });

      const tenderedAmount =
        dto.tenderedAmount !== undefined ? roundMoney(dto.tenderedAmount) : pricing.totalAmount;
      if (dto.paymentMethod === RetailPaymentMethod.CASH && tenderedAmount < pricing.totalAmount) {
        throw new BadRequestException(
          `Cash tendered (${tenderedAmount}) cannot be less than total (${pricing.totalAmount})`,
        );
      }
      const changeAmount =
        dto.paymentMethod === RetailPaymentMethod.CASH
          ? Math.max(0, roundMoney(tenderedAmount - pricing.totalAmount))
          : 0;

      const receiptNumber = generateRecordCode('POS');
      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        branchId?: string | null;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      let totalCogs = 0;
      const itemRows: Array<{
        companyId: string;
        lineNumber: number;
        productId: string;
        variantId: string | null;
        skuSnapshot: string;
        barcodeSnapshot: string | null;
        nameSnapshot: string;
        quantity: number;
        unitPrice: number;
        taxRatePercent: number;
        taxAmount: number;
        lineTotal: number;
        unitCost: number;
        totalCost: number;
      }> = [];

      for (const line of pricing.pricedLines) {
        let unitCost = line.unitCost;
        let lineCost = 0;
        if (line.trackInventory && !line.isService) {
          const mov = await this.stockLedgerService.applyStockMovement(tx, {
            tenantId,
            companyId,
            warehouseId,
            productId: line.productId,
            variantId: line.variantId,
            movementType: StockMovementType.SALE_ISSUE,
            quantityDelta: -line.quantity,
            unitCost: line.unitCost,
            referenceType: 'POS_SALE',
            referenceId: saleKey,
            idempotencyKey: `POS:${saleKey}:L${line.lineNumber}`,
            notes: `POS receipt ${receiptNumber}`,
            performedByUserId: actor.userId,
            correlationId: meta.requestId,
          });
          unitCost = Number(mov.movement.unitCost);
          lineCost = Math.abs(Number(mov.movement.totalCost));
          committedEvents.push(...mov.committedEvents);
        }
        totalCogs = roundMoney(totalCogs + lineCost);
        itemRows.push({
          companyId,
          lineNumber: line.lineNumber,
          productId: line.productId,
          variantId: line.variantId,
          skuSnapshot: line.skuSnapshot,
          barcodeSnapshot: line.barcodeSnapshot,
          nameSnapshot: line.nameSnapshot,
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          taxRatePercent: line.taxRatePercent,
          taxAmount: line.taxAmount,
          lineTotal: line.lineTotal,
          unitCost,
          totalCost: lineCost,
        });
      }

      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        companyId,
        actor.userId,
        new Date(),
      );

      let arInvoiceId: string | null = null;
      let paymentId: string | null = null;
      let journalEntryId: string | null = null;

      if (accReady.enabled && pricing.totalAmount > 0) {
        const accountingCustomer = dto.customerId
          ? await tx.crmParty.findFirst({ where: { id: dto.customerId, companyId } })
          : await ensureWalkInCustomerInTx(tx, tenantId, companyId, branchId);
        const primaryTaxId =
          pricing.pricedLines.find((l) => l.taxRateId && l.taxAmount > 0)?.taxRateId ?? undefined;
        const issueIso = new Date().toISOString();

        const arRes = await this.accountingSubledgerService.createArInvoiceInTx(
          tx,
          tenantId,
          actor,
          {
            companyId,
            branchId,
            partyId: accountingCustomer!.id,
            documentType: ArApDocumentType.INVOICE,
            issueDate: issueIso,
            dueDate: issueIso,
            currency,
            exchangeRate: 1,
            amount: pricing.totalAmount,
            taxRateId: primaryTaxId,
            cogsAmount: totalCogs,
            referenceNumber: receiptNumber,
            notes: `POS Receipt ${receiptNumber}`,
            idempotencyKey: `POS-AR:${saleKey}`,
          },
          meta,
          {
            subtotalOverride: pricing.netRevenue,
            taxAmountOverride: pricing.taxAmount,
          },
        );
        arInvoiceId = arRes.invoice.id;
        journalEntryId = arRes.invoice.journalEntryId ?? null;
        committedEvents.push(...arRes.committedEvents);

        if (accReady.defaultBankAccountId) {
          const payRes = await this.accountingSubledgerService.createPaymentInTx(
            tx,
            tenantId,
            actor,
            {
              companyId,
              branchId,
              paymentType: PaymentType.CUSTOMER_RECEIPT,
              partyId: accountingCustomer!.id,
              bankAccountId: accReady.defaultBankAccountId,
              paymentMethod: mapRetailPaymentMethod(dto.paymentMethod),
              paymentDate: issueIso,
              currency,
              exchangeRate: 1,
              amount: pricing.totalAmount,
              referenceNumber: receiptNumber,
              notes: `POS Payment ${receiptNumber}`,
              allocations: [{ arInvoiceId, allocatedAmount: pricing.totalAmount }],
              idempotencyKey: `POS-PAY:${saleKey}`,
            },
            meta,
          );
          paymentId = payRes.payment.id;
          committedEvents.push(...payRes.committedEvents);
        }
      }

      const sale = await tx.posSale.create({
        data: {
          id: saleKey,
          tenantId,
          companyId,
          branchId,
          warehouseId,
          sessionId: session.id,
          cashierUserId: actor.userId,
          customerId: dto.customerId ?? null,
          promotionId: pricing.promotion?.id ?? null,
          receiptNumber,
          currency,
          subtotalAmount: pricing.subtotalAmount,
          discountAmount: pricing.discountAmount,
          loyaltyDiscountAmount: pricing.loyaltyDiscountAmount,
          taxAmount: pricing.taxAmount,
          totalAmount: pricing.totalAmount,
          cogsAmount: totalCogs,
          paymentMethod: dto.paymentMethod,
          tenderedAmount,
          changeAmount,
          loyaltyPointsEarned: pricing.pointsToEarn,
          loyaltyPointsRedeemed: pricing.redeemPoints,
          arInvoiceId,
          paymentId,
          journalEntryId,
          notes: dto.notes?.trim() ?? null,
        },
      });

      for (const item of itemRows) {
        await tx.posSaleItem.create({
          data: {
            ...item,
            posSaleId: sale.id,
          },
        });
      }

      if (pricing.promotion) {
        await tx.retailPromotion.update({
          where: { id: pricing.promotion.id },
          data: { usageCount: { increment: 1 } },
        });
      }

      if (dto.customerId) {
        await applyLoyaltyMutationInTx(tx, {
          tenantId,
          companyId,
          customerId: dto.customerId,
          actorUserId: actor.userId,
          earnPoints: pricing.pointsToEarn,
          redeemPoints: pricing.redeemPoints,
          sourceType: 'POS_SALE',
          sourceId: sale.id,
        });
      }

      await tx.cashierSession.update({
        where: { id: session.id },
        data: {
          totalSalesAmount: roundMoney(Number(session.totalSalesAmount) + pricing.totalAmount),
          ...(dto.paymentMethod === RetailPaymentMethod.CASH
            ? { expectedCash: roundMoney(Number(session.expectedCash) + pricing.totalAmount) }
            : {}),
        },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId,
        branchId,
        aggregateType: 'POS_SALE',
        aggregateId: sale.id,
        eventName: DOMAIN_EVENT_NAMES.RETAIL_SALE_COMPLETED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:POS:${sale.id}`,
        payload: {
          posSaleId: sale.id,
          receiptNumber,
          totalAmount: pricing.totalAmount,
          paymentMethod: dto.paymentMethod,
          customerId: dto.customerId ?? null,
          loyaltyPointsEarned: pricing.pointsToEarn,
        },
      });
      committedEvents.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId,
        branchId,
        recipientUserId: actor.userId,
        category: NotificationCategory.SALES,
        eventType: 'RETAIL_POS_SALE_COMPLETED',
        title: `POS checkout ${receiptNumber} completed`,
        message: `Total ${currency} ${pricing.totalAmount.toFixed(2)} via ${dto.paymentMethod}.`,
        resourceType: 'pos_sale',
        resourceId: sale.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId,
          branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'RETAIL_POS_SALE_COMPLETED',
          resourceType: 'pos_sale',
          resourceId: sale.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            receiptNumber,
            totalAmount: pricing.totalAmount,
            cogsAmount: totalCogs,
            loyaltyPointsEarned: pricing.pointsToEarn,
          },
        },
        tx,
      );

      const hydrated = await tx.posSale.findUnique({
        where: { id: sale.id },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          session: { select: { id: true, sessionNumber: true, expectedCash: true } },
          promotion: { select: { id: true, code: true, name: true } },
          items: { orderBy: { lineNumber: 'asc' } },
        },
      });

      return { sale: hydrated!, committedEvents };
    });

    await dispatchDomainEvents(this.domainEventsService, res.committedEvents);
    return res.sale;
  }
}
