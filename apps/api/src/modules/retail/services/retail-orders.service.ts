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
  DeliveryAssignmentStatus,
  LoyaltyTransactionType,
  MembershipStatus,
  NotificationCategory,
  OnlineOrderStatus,
  PaymentType,
  Prisma,
  ProductItemType,
  RetailPaymentMethod,
  RetailReturnSourceType,
  RetailReturnStatus,
  StockMovementType,
  StockReservationStatus,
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
import { InventoryService } from '../../inventory/services/inventory.service';
import { StockLedgerService } from '../../inventory/services/stock-ledger.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AdjustLoyaltyPointsDto,
  CreateOnlineOrderDto,
  CreateRetailPromotionDto,
  CreateRetailReturnDto,
  FulfillOnlineOrderDto,
  RetailScopeQueryDto,
  UpsertLoyaltyProgramDto,
} from '../dto/retail.dto';
import {
  applyLoyaltyMutationInTx,
  computeLoyaltyTier,
  dispatchDomainEvents,
  ensureWalkInCustomerInTx,
  mapRetailPaymentMethod,
  priceAndValidateRetailLinesInTx,
} from '../utils/retail-pricing.helper';

@Injectable()
export class RetailOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly inventoryService: InventoryService,
    private readonly stockLedgerService: StockLedgerService,
    private readonly accountingSubledgerService: AccountingSubledgerService,
  ) {}

  async listOnlineOrders(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: RetailScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.RETAIL_ONLINE_ORDER_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.OnlineOrderWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.status ? { status: query.status as OnlineOrderStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.onlineOrder.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true, phone: true } },
              warehouse: { select: { id: true, code: true, name: true } },
              assignedDriver: { select: { id: true, displayName: true, email: true } },
              promotion: { select: { id: true, code: true, name: true } },
              items: { orderBy: { lineNumber: 'asc' } },
            },
            orderBy: [{ placedAt: 'desc' }, { id: 'desc' }],
          }),
          tx.onlineOrder.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async placeOnlineOrder(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateOnlineOrderDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_ONLINE_ORDER_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const orderKey = crypto.randomUUID();
    const res = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(tx, tenantId, dto.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        const [company, warehouse, customer] = await Promise.all([
          tx.company.findUnique({ where: { id: dto.companyId } }),
          tx.warehouse.findFirst({
            where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null, isActive: true },
          }),
          tx.crmParty.findFirst({
            where: { id: dto.customerId, companyId: dto.companyId, tenantId, deletedAt: null },
          }),
        ]);
        if (!warehouse) throw new NotFoundException('Active fulfillment warehouse not found');
        if (!customer) throw new NotFoundException('Online store customer not found in company');

        const currency = company?.baseCurrency ?? 'USD';
        const pricing = await priceAndValidateRetailLinesInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          warehouseId: warehouse.id,
          promotionCode: dto.promotionCode,
          customerId: customer.id,
          redeemLoyaltyPoints: dto.redeemLoyaltyPoints,
          lines: dto.lines,
        });

        const orderNumber = generateRecordCode('WEB');
        const payMethod = dto.paymentMethod ?? RetailPaymentMethod.CARD;
        const committedEvents: Array<{
          id: string;
          tenantId: string;
          companyId: string;
          branchId?: string | null;
          eventName: string;
          aggregateType: string;
          aggregateId: string;
        }> = [];

        const shouldReserve = dto.reserveImmediately !== false;
        let firstReservationId: string | null = null;
        if (shouldReserve) {
          for (const line of pricing.pricedLines) {
            if (line.trackInventory && !line.isService) {
              const r = await this.inventoryService.reserveStockInTx(
                tx,
                tenantId,
                actor,
                {
                  companyId: dto.companyId,
                  warehouseId: warehouse.id,
                  productId: line.productId,
                  variantId: line.variantId ?? undefined,
                  quantity: line.quantity,
                  referenceType: 'ONLINE_ORDER',
                  referenceId: orderKey,
                  idempotencyKey: `ONL-RES:${orderKey}:L${line.lineNumber}`,
                },
                meta,
              );
              if (!firstReservationId) firstReservationId = r.reservation.id;
              committedEvents.push(...r.events);
            }
          }
        }

        let arInvoiceId: string | null = null;
        let paymentId: string | null = null;
        let journalEntryId: string | null = null;
        let paidAmount = 0;

        if (dto.payImmediately && pricing.totalAmount > 0) {
          const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
            tx,
            tenantId,
            dto.companyId,
            actor.userId,
            new Date(),
          );
          if (accReady.enabled) {
            const issueIso = new Date().toISOString();
            const primaryTaxId =
              pricing.pricedLines.find((l) => l.taxRateId && l.taxAmount > 0)?.taxRateId ?? undefined;
            const arRes = await this.accountingSubledgerService.createArInvoiceInTx(
              tx,
              tenantId,
              actor,
              {
                companyId: dto.companyId,
                branchId: dto.branchId,
                partyId: customer.id,
                documentType: ArApDocumentType.INVOICE,
                issueDate: issueIso,
                dueDate: issueIso,
                currency,
                exchangeRate: 1,
                amount: pricing.totalAmount,
                taxRateId: primaryTaxId,
                cogsAmount: 0,
                referenceNumber: orderNumber,
                notes: `Online Order ${orderNumber}`,
                idempotencyKey: `ONL-AR:${orderKey}`,
              },
              meta,
              { subtotalOverride: pricing.netRevenue, taxAmountOverride: pricing.taxAmount },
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
                  companyId: dto.companyId,
                  branchId: dto.branchId,
                  paymentType: PaymentType.CUSTOMER_RECEIPT,
                  partyId: customer.id,
                  bankAccountId: accReady.defaultBankAccountId,
                  paymentMethod: mapRetailPaymentMethod(payMethod),
                  paymentDate: issueIso,
                  currency,
                  exchangeRate: 1,
                  amount: pricing.totalAmount,
                  referenceNumber: orderNumber,
                  notes: `Online Prepaid ${orderNumber}`,
                  allocations: [{ arInvoiceId, allocatedAmount: pricing.totalAmount }],
                  idempotencyKey: `ONL-PAY:${orderKey}`,
                },
                meta,
              );
              paymentId = payRes.payment.id;
              paidAmount = pricing.totalAmount;
              committedEvents.push(...payRes.committedEvents);
            }
          }
        }

        const order = await tx.onlineOrder.create({
          data: {
            id: orderKey,
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            warehouseId: warehouse.id,
            customerId: customer.id,
            promotionId: pricing.promotion?.id ?? null,
            createdByUserId: actor.userId,
            orderNumber,
            status: shouldReserve ? OnlineOrderStatus.RESERVED : OnlineOrderStatus.PLACED,
            deliveryStatus: DeliveryAssignmentStatus.UNASSIGNED,
            shippingAddress: dto.shippingAddress.trim(),
            currency,
            subtotalAmount: pricing.subtotalAmount,
            discountAmount: pricing.discountAmount,
            loyaltyDiscountAmount: pricing.loyaltyDiscountAmount,
            taxAmount: pricing.taxAmount,
            totalAmount: pricing.totalAmount,
            paidAmount,
            paymentMethod: payMethod,
            loyaltyPointsEarned: pricing.pointsToEarn,
            loyaltyPointsRedeemed: pricing.redeemPoints,
            stockReservationId: firstReservationId,
            arInvoiceId,
            paymentId,
            journalEntryId,
            notes: dto.notes?.trim() ?? null,
          },
        });

        for (const line of pricing.pricedLines) {
          await tx.onlineOrderItem.create({
            data: {
              companyId: dto.companyId,
              onlineOrderId: order.id,
              lineNumber: line.lineNumber,
              productId: line.productId,
              variantId: line.variantId,
              skuSnapshot: line.skuSnapshot,
              nameSnapshot: line.nameSnapshot,
              quantity: line.quantity,
              unitPrice: line.unitPrice,
              taxRatePercent: line.taxRatePercent,
              taxAmount: line.taxAmount,
              lineTotal: line.lineTotal,
              unitCost: line.unitCost,
              totalCost: 0,
            },
          });
        }

        if (pricing.promotion) {
          await tx.retailPromotion.update({
            where: { id: pricing.promotion.id },
            data: { usageCount: { increment: 1 } },
          });
        }

        if (pricing.redeemPoints > 0) {
          await applyLoyaltyMutationInTx(tx, {
            tenantId,
            companyId: dto.companyId,
            customerId: customer.id,
            actorUserId: actor.userId,
            earnPoints: 0,
            redeemPoints: pricing.redeemPoints,
            sourceType: 'ONLINE_ORDER',
            sourceId: order.id,
          });
        }

        const evt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId,
          aggregateType: 'ONLINE_ORDER',
          aggregateId: order.id,
          eventName: DOMAIN_EVENT_NAMES.RETAIL_ONLINE_ORDER_PLACED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:ONL-PLACE:${order.id}`,
          payload: {
            onlineOrderId: order.id,
            orderNumber,
            customerId: customer.id,
            totalAmount: pricing.totalAmount,
          },
        });
        committedEvents.push(evt);

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'RETAIL_ONLINE_ORDER_PLACED',
            resourceType: 'online_order',
            resourceId: order.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { orderNumber, totalAmount: pricing.totalAmount },
          },
          tx,
        );

        const hydrated = await tx.onlineOrder.findUnique({
          where: { id: order.id },
          include: {
            customer: { select: { id: true, code: true, name: true } },
            warehouse: { select: { id: true, code: true, name: true } },
            items: { orderBy: { lineNumber: 'asc' } },
          },
        });

        return { order: hydrated!, committedEvents };
      },
    );

    await dispatchDomainEvents(this.domainEventsService, res.committedEvents);
    return res.order;
  }

  async fulfillOnlineOrder(
    tenantId: string,
    orderId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: FulfillOnlineOrderDto,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const order = await tx.onlineOrder.findFirst({
        where: { id: orderId, tenantId },
        include: { items: { orderBy: { lineNumber: 'asc' }, include: { product: true } } },
      });
      if (!order) {
        throw new NotFoundException('Online order was not found');
      }

      await assertCompanyModuleActiveInTx(tx, tenantId, order.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_ONLINE_ORDER_MANAGE, {
        companyId: order.companyId,
        branchId: order.branchId,
      });

      if (order.status === OnlineOrderStatus.CANCELLED || order.status === OnlineOrderStatus.DELIVERED) {
        throw new BadRequestException(`Online order is already ${order.status}`);
      }

      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        branchId?: string | null;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      const updateData: Record<string, unknown> = {};

      if (dto.action === 'RESERVE') {
        for (const item of order.items) {
          if (item.product?.trackInventory) {
            const existing = await tx.stockReservation.findFirst({
              where: {
                companyId: order.companyId,
                referenceType: 'ONLINE_ORDER',
                referenceId: order.id,
                productId: item.productId,
                status: StockReservationStatus.ACTIVE,
              },
            });
            if (!existing) {
              const r = await this.inventoryService.reserveStockInTx(
                tx,
                tenantId,
                actor,
                {
                  companyId: order.companyId,
                  warehouseId: order.warehouseId,
                  productId: item.productId,
                  variantId: item.variantId ?? undefined,
                  quantity: Number(item.quantity),
                  referenceType: 'ONLINE_ORDER',
                  referenceId: order.id,
                  idempotencyKey: `ONL-RES2:${order.id}:L${item.lineNumber}`,
                },
                meta,
              );
              committedEvents.push(...r.events);
            }
          }
        }
        updateData.status = OnlineOrderStatus.RESERVED;
      } else if (dto.action === 'PICK') {
        updateData.status = OnlineOrderStatus.PICKING;
      } else if (dto.action === 'PACK') {
        updateData.status = OnlineOrderStatus.PACKED;
      } else if (dto.action === 'ASSIGN_DRIVER') {
        if (!dto.driverUserId) {
          throw new BadRequestException('driverUserId is required for ASSIGN_DRIVER action');
        }
        const member = await tx.tenantMembership.findFirst({
          where: { tenantId, userId: dto.driverUserId, status: MembershipStatus.ACTIVE },
        });
        if (!member) {
          throw new NotFoundException('Assigned delivery driver is not an active member of this tenant');
        }
        updateData.assignedDriverUserId = dto.driverUserId;
        updateData.deliveryStatus = DeliveryAssignmentStatus.ASSIGNED;
        updateData.trackingCode = dto.trackingCode?.trim() || generateRecordCode('TRK');
        updateData.vehicleInfo = dto.vehicleInfo?.trim() ?? null;
      } else if (dto.action === 'DISPATCH') {
        let totalCogs = 0;
        const activeReservations = await tx.stockReservation.findMany({
          where: {
            companyId: order.companyId,
            referenceType: 'ONLINE_ORDER',
            referenceId: order.id,
            status: StockReservationStatus.ACTIVE,
          },
        });

        for (const item of order.items) {
          let lineCost = 0;
          if (item.product?.trackInventory) {
            const matchingRes = activeReservations.find(
              (r) =>
                r.productId === item.productId &&
                (r.variantId ?? null) === (item.variantId ?? null),
            );
            if (matchingRes) {
              const f = await this.inventoryService.fulfillReservationInTx(
                tx,
                tenantId,
                actor,
                matchingRes.id,
                { idempotencyKey: `ONL-DISP:${order.id}:${matchingRes.id}` },
                meta,
              );
              lineCost = Math.abs(Number(f.movement.totalCost));
              committedEvents.push(...f.events);
            } else {
              const mov = await this.stockLedgerService.applyStockMovement(tx, {
                tenantId,
                companyId: order.companyId,
                warehouseId: order.warehouseId,
                productId: item.productId,
                variantId: item.variantId,
                movementType: StockMovementType.SALE_ISSUE,
                quantityDelta: -Number(item.quantity),
                unitCost: Number(item.unitCost),
                referenceType: 'ONLINE_ORDER',
                referenceId: order.id,
                idempotencyKey: `ONL-DISP:${order.id}:L${item.lineNumber}`,
                notes: `Dispatch online order ${order.orderNumber}`,
                performedByUserId: actor.userId,
                correlationId: meta.requestId,
              });
              lineCost = Math.abs(Number(mov.movement.totalCost));
              committedEvents.push(...mov.committedEvents);
            }
          }
          totalCogs = roundMoney(totalCogs + lineCost);
          await tx.onlineOrderItem.update({
            where: { id: item.id },
            data: { totalCost: lineCost },
          });
        }

        updateData.cogsAmount = totalCogs;
        updateData.status = OnlineOrderStatus.DISPATCHED;
        updateData.deliveryStatus = DeliveryAssignmentStatus.OUT_FOR_DELIVERY;
        updateData.dispatchedAt = new Date();
        if (!order.trackingCode) {
          updateData.trackingCode = dto.trackingCode?.trim() || generateRecordCode('TRK');
        }
      } else if (dto.action === 'DELIVER') {
        const total = Number(order.totalAmount);
        let arInvoiceId = order.arInvoiceId;
        let paymentId = order.paymentId;
        let journalEntryId = order.journalEntryId;
        let paidAmount = Number(order.paidAmount);

        if (!arInvoiceId && total > 0) {
          const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
            tx,
            tenantId,
            order.companyId,
            actor.userId,
            new Date(),
          );
          if (accReady.enabled) {
            const issueIso = new Date().toISOString();
            const netRev = Math.max(
              0,
              roundMoney(Number(order.subtotalAmount) - Number(order.discountAmount) - Number(order.loyaltyDiscountAmount)),
            );
            const arRes = await this.accountingSubledgerService.createArInvoiceInTx(
              tx,
              tenantId,
              actor,
              {
                companyId: order.companyId,
                branchId: order.branchId,
                partyId: order.customerId,
                documentType: ArApDocumentType.INVOICE,
                issueDate: issueIso,
                dueDate: issueIso,
                currency: order.currency,
                exchangeRate: 1,
                amount: total,
                cogsAmount: Number(order.cogsAmount),
                referenceNumber: order.orderNumber,
                notes: `Online Order ${order.orderNumber}`,
                idempotencyKey: `ONL-DELIV-AR:${order.id}`,
              },
              meta,
              { subtotalOverride: netRev, taxAmountOverride: Number(order.taxAmount) },
            );
            arInvoiceId = arRes.invoice.id;
            journalEntryId = arRes.invoice.journalEntryId ?? null;
            committedEvents.push(...arRes.committedEvents);

            if (dto.collectPaymentOnDelivery && accReady.defaultBankAccountId && paidAmount < total) {
              const remaining = roundMoney(total - paidAmount);
              const payRes = await this.accountingSubledgerService.createPaymentInTx(
                tx,
                tenantId,
                actor,
                {
                  companyId: order.companyId,
                  branchId: order.branchId,
                  paymentType: PaymentType.CUSTOMER_RECEIPT,
                  partyId: order.customerId,
                  bankAccountId: accReady.defaultBankAccountId,
                  paymentMethod: mapRetailPaymentMethod(order.paymentMethod),
                  paymentDate: issueIso,
                  currency: order.currency,
                  exchangeRate: 1,
                  amount: remaining,
                  referenceNumber: order.orderNumber,
                  notes: `COD collected ${order.orderNumber}`,
                  allocations: [{ arInvoiceId, allocatedAmount: remaining }],
                  idempotencyKey: `ONL-COD:${order.id}`,
                },
                meta,
              );
              paymentId = payRes.payment.id;
              paidAmount = total;
              committedEvents.push(...payRes.committedEvents);
            }
          }
        }

        if (order.loyaltyPointsEarned > 0) {
          await applyLoyaltyMutationInTx(tx, {
            tenantId,
            companyId: order.companyId,
            customerId: order.customerId,
            actorUserId: actor.userId,
            earnPoints: order.loyaltyPointsEarned,
            redeemPoints: 0,
            sourceType: 'ONLINE_ORDER',
            sourceId: order.id,
          });
        }

        updateData.arInvoiceId = arInvoiceId;
        updateData.paymentId = paymentId;
        updateData.journalEntryId = journalEntryId;
        updateData.paidAmount = paidAmount;
        updateData.status = OnlineOrderStatus.DELIVERED;
        updateData.deliveryStatus = DeliveryAssignmentStatus.DELIVERED;
        updateData.deliveredAt = new Date();

        const evt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: order.companyId,
          branchId: order.branchId,
          aggregateType: 'ONLINE_ORDER',
          aggregateId: order.id,
          eventName: DOMAIN_EVENT_NAMES.RETAIL_ONLINE_ORDER_DELIVERED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:ONL-DELIV:${order.id}`,
          payload: {
            onlineOrderId: order.id,
            orderNumber: order.orderNumber,
            customerId: order.customerId,
            totalAmount: total,
          },
        });
        committedEvents.push(evt);
      } else if (dto.action === 'CANCEL') {
        const activeRes = await tx.stockReservation.findMany({
          where: {
            companyId: order.companyId,
            referenceType: 'ONLINE_ORDER',
            referenceId: order.id,
            status: StockReservationStatus.ACTIVE,
          },
        });
        for (const resRow of activeRes) {
          const rel = await this.inventoryService.releaseReservationInTx(
            tx,
            tenantId,
            actor,
            resRow.id,
            meta,
          );
          committedEvents.push(...rel.events);
        }
        updateData.status = OnlineOrderStatus.CANCELLED;
        updateData.cancelledAt = new Date();
      } else {
        throw new BadRequestException(`Unsupported fulfillment action '${dto.action}'`);
      }

      if (dto.notes) updateData.notes = dto.notes.trim();

      const updated = await tx.onlineOrder.update({
        where: { id: order.id },
        data: updateData,
        include: {
          customer: { select: { id: true, code: true, name: true } },
          assignedDriver: { select: { id: true, displayName: true, email: true } },
          warehouse: { select: { id: true, code: true, name: true } },
          items: { orderBy: { lineNumber: 'asc' } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: order.companyId,
          branchId: order.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: `RETAIL_ONLINE_ORDER_${dto.action}`,
          resourceType: 'online_order',
          resourceId: order.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { orderNumber: order.orderNumber, status: updated.status, deliveryStatus: updated.deliveryStatus },
        },
        tx,
      );

      return { order: updated, committedEvents };
    });

    await dispatchDomainEvents(this.domainEventsService, res.committedEvents);
    return res.order;
  }

  async listReturns(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: RetailScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.RETAIL_RETURN_MANAGE,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.RetailReturnWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.retailReturn.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true } },
              warehouse: { select: { id: true, code: true, name: true } },
              items: { orderBy: { lineNumber: 'asc' }, include: { product: { select: { id: true, sku: true, name: true } } } },
            },
            orderBy: [{ returnedAt: 'desc' }, { id: 'desc' }],
          }),
          tx.retailReturn.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async processReturn(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateRetailReturnDto,
    meta: RequestClientMeta,
  ) {
    const returnKey = crypto.randomUUID();

    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const sourceSale =
        dto.sourceType === RetailReturnSourceType.POS_SALE
          ? await tx.posSale.findFirst({
              where: { id: dto.sourceId, tenantId },
              include: { items: true },
            })
          : null;
      const sourceOnline =
        dto.sourceType === RetailReturnSourceType.ONLINE_ORDER
          ? await tx.onlineOrder.findFirst({
              where: { id: dto.sourceId, tenantId },
              include: { items: true },
            })
          : null;

      const source = sourceSale ?? sourceOnline;
      if (!source) {
        throw new NotFoundException('Source retail transaction for return was not found');
      }

      await assertCompanyModuleActiveInTx(tx, tenantId, source.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_RETURN_MANAGE, {
        companyId: source.companyId,
        branchId: source.branchId,
      });

      const restockItems = dto.restockItems !== false;
      const refundMethod = dto.refundMethod ?? source.paymentMethod;
      const returnNumber = generateRecordCode('RRET');
      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        branchId?: string | null;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      let subtotalAmount = 0;
      let taxAmount = 0;
      let restockCostAmount = 0;
      const lineRecords: Array<{
        companyId: string;
        lineNumber: number;
        productId: string;
        variantId: string | null;
        quantity: number;
        unitPrice: number;
        taxAmount: number;
        lineTotal: number;
        restockable: boolean;
        unitCost: number;
      }> = [];

      for (let i = 0; i < dto.lines.length; i++) {
        const req = dto.lines[i]!;
        const soldItem = source.items.find(
          (it) =>
            it.productId === req.productId &&
            (it.variantId ?? null) === (req.variantId ?? null),
        );
        if (!soldItem) {
          throw new BadRequestException(`Product ${req.productId} was not part of the original sale`);
        }

        const soldQty = Number(soldItem.quantity);
        const returnQty = Number(req.quantity);
        if (returnQty > soldQty) {
          throw new BadRequestException(
            `Return quantity (${returnQty}) exceeds sold quantity (${soldQty})`,
          );
        }

        const proportion = soldQty > 0 ? returnQty / soldQty : 0;
        const unitPrice = Number(soldItem.unitPrice);
        const lineSubtotal = roundMoney(returnQty * unitPrice);
        const lineTax = roundMoney(Number(soldItem.taxAmount) * proportion);
        const lineTotal = roundMoney(lineSubtotal + lineTax);
        const unitCost = Number(soldItem.unitCost ?? 0);

        subtotalAmount = roundMoney(subtotalAmount + lineSubtotal);
        taxAmount = roundMoney(taxAmount + lineTax);

        if (restockItems) {
          const product = await tx.product.findUnique({ where: { id: soldItem.productId } });
          if (product?.trackInventory && product.itemType !== ProductItemType.SERVICE) {
            const mov = await this.stockLedgerService.applyStockMovement(tx, {
              tenantId,
              companyId: source.companyId,
              warehouseId: source.warehouseId,
              productId: soldItem.productId,
              variantId: soldItem.variantId,
              movementType: StockMovementType.SALE_RETURN,
              quantityDelta: returnQty,
              unitCost,
              referenceType: 'RETAIL_RETURN',
              referenceId: returnKey,
              idempotencyKey: `RRET:${returnKey}:L${i + 1}`,
              notes: `Retail return ${returnNumber}`,
              performedByUserId: actor.userId,
              correlationId: meta.requestId,
            });
            restockCostAmount = roundMoney(restockCostAmount + Math.abs(Number(mov.movement.totalCost)));
            committedEvents.push(...mov.committedEvents);
          }
        }

        lineRecords.push({
          companyId: source.companyId,
          lineNumber: i + 1,
          productId: soldItem.productId,
          variantId: soldItem.variantId,
          quantity: returnQty,
          unitPrice,
          taxAmount: lineTax,
          lineTotal,
          restockable: restockItems,
          unitCost,
        });
      }

      const totalRefundAmount = roundMoney(subtotalAmount + taxAmount);
      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        source.companyId,
        actor.userId,
        new Date(),
      );

      let paymentId: string | null = null;
      let journalEntryId: string | null = null;

      if (accReady.enabled) {
        if (restockCostAmount > 0) {
          const restockGl = await this.accountingSubledgerService.postSalesReturnRestockInTx(tx, {
            tenantId,
            companyId: source.companyId,
            branchId: source.branchId,
            actorUserId: actor.userId,
            returnNumber,
            restockCost: restockCostAmount,
            postDate: new Date(),
            correlationId: meta.requestId,
          });
          journalEntryId = restockGl.journalEntryId;
          committedEvents.push(...restockGl.committedEvents);
        }

        const customerParty = source.customerId
          ? await tx.crmParty.findUnique({ where: { id: source.customerId } })
          : await ensureWalkInCustomerInTx(tx, tenantId, source.companyId, source.branchId);
        const nowIso = new Date().toISOString();

        const cnRes = await this.accountingSubledgerService.createArInvoiceInTx(
          tx,
          tenantId,
          actor,
          {
            companyId: source.companyId,
            branchId: source.branchId,
            partyId: customerParty!.id,
            documentType: ArApDocumentType.CREDIT_NOTE,
            issueDate: nowIso,
            currency: source.currency,
            exchangeRate: 1,
            amount: totalRefundAmount,
            referenceNumber: returnNumber,
            notes: `Retail Return ${returnNumber}`,
            idempotencyKey: `RRET-CN:${returnKey}`,
          },
          meta,
          { subtotalOverride: subtotalAmount, taxAmountOverride: taxAmount },
        );
        journalEntryId = journalEntryId ?? cnRes.invoice.journalEntryId ?? null;
        committedEvents.push(...cnRes.committedEvents);

        if (accReady.defaultBankAccountId && totalRefundAmount > 0) {
          const payRes = await this.accountingSubledgerService.createPaymentInTx(
            tx,
            tenantId,
            actor,
            {
              companyId: source.companyId,
              branchId: source.branchId,
              paymentType: PaymentType.CUSTOMER_REFUND,
              partyId: customerParty!.id,
              bankAccountId: accReady.defaultBankAccountId,
              paymentMethod: mapRetailPaymentMethod(refundMethod),
              paymentDate: nowIso,
              currency: source.currency,
              exchangeRate: 1,
              amount: totalRefundAmount,
              referenceNumber: returnNumber,
              notes: `Retail Refund ${returnNumber}`,
              idempotencyKey: `RRET-PAY:${returnKey}`,
            },
            meta,
          );
          paymentId = payRes.payment.id;
          committedEvents.push(...payRes.committedEvents);
        }
      }

      const retailReturn = await tx.retailReturn.create({
        data: {
          id: returnKey,
          tenantId,
          companyId: source.companyId,
          branchId: source.branchId,
          warehouseId: source.warehouseId,
          sourceType: dto.sourceType,
          posSaleId: sourceSale?.id ?? null,
          onlineOrderId: sourceOnline?.id ?? null,
          sessionId: sourceSale?.sessionId ?? null,
          customerId: source.customerId ?? null,
          createdByUserId: actor.userId,
          returnNumber,
          status: RetailReturnStatus.PROCESSED,
          restockItems,
          refundMethod,
          reason: dto.reason.trim(),
          subtotalAmount,
          taxAmount,
          totalRefundAmount,
          restockCostAmount,
          paymentId,
          journalEntryId,
        },
      });

      for (const item of lineRecords) {
        await tx.retailReturnItem.create({
          data: {
            ...item,
            retailReturnId: retailReturn.id,
          },
        });
      }

      if (sourceSale?.sessionId) {
        const sess = await tx.cashierSession.findUnique({ where: { id: sourceSale.sessionId } });
        if (sess && sess.status === CashierSessionStatus.OPEN) {
          await tx.cashierSession.update({
            where: { id: sess.id },
            data: {
              totalRefundAmount: roundMoney(Number(sess.totalRefundAmount) + totalRefundAmount),
              ...(refundMethod === RetailPaymentMethod.CASH
                ? { expectedCash: Math.max(0, roundMoney(Number(sess.expectedCash) - totalRefundAmount)) }
                : {}),
            },
          });
        }
      }

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: source.companyId,
        branchId: source.branchId,
        aggregateType: 'RETAIL_RETURN',
        aggregateId: retailReturn.id,
        eventName: DOMAIN_EVENT_NAMES.RETAIL_RETURN_PROCESSED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:RRET:${retailReturn.id}`,
        payload: {
          retailReturnId: retailReturn.id,
          returnNumber,
          totalRefundAmount,
          restockCostAmount,
        },
      });
      committedEvents.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: source.companyId,
        branchId: source.branchId,
        recipientUserId: actor.userId,
        category: NotificationCategory.SALES,
        eventType: 'RETAIL_RETURN_PROCESSED',
        title: `Retail return ${returnNumber} processed`,
        message: `Refunded ${totalRefundAmount.toFixed(2)} (${dto.reason.trim()}).`,
        resourceType: 'retail_return',
        resourceId: retailReturn.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: source.companyId,
          branchId: source.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'RETAIL_RETURN_PROCESSED',
          resourceType: 'retail_return',
          resourceId: retailReturn.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { returnNumber, totalRefundAmount, restockItems, restockCostAmount },
        },
        tx,
      );

      const hydrated = await tx.retailReturn.findUnique({
        where: { id: retailReturn.id },
        include: {
          customer: { select: { id: true, code: true, name: true } },
          items: { orderBy: { lineNumber: 'asc' }, include: { product: { select: { id: true, sku: true, name: true } } } },
        },
      });

      return { retailReturn: hydrated!, committedEvents };
    });

    await dispatchDomainEvents(this.domainEventsService, res.committedEvents);
    return res.retailReturn;
  }

  async listPromotions(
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
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.retailPromotion.findMany({
          where: {
            tenantId,
            ...(locationFilter.companyId ? { companyId: locationFilter.companyId } : {}),
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createPromotion(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateRetailPromotionDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_PROMOTION_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(tx, tenantId, dto.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
        const code = dto.code.trim().toUpperCase();
        const dup = await tx.retailPromotion.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code } },
        });
        if (dup) throw new ConflictException(`Promotion code '${code}' already exists`);

        const promo = await tx.retailPromotion.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code,
            name: dto.name.trim(),
            promotionType: dto.promotionType,
            discountValue: dto.discountValue,
            minOrderAmount: dto.minOrderAmount ?? 0,
            maxDiscountAmount: dto.maxDiscountAmount ?? null,
            startsAt: dto.startsAt ? new Date(dto.startsAt) : null,
            endsAt: dto.endsAt ? new Date(dto.endsAt) : null,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'RETAIL_PROMOTION_CREATED',
            resourceType: 'retail_promotion',
            resourceId: promo.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { code, promotionType: dto.promotionType, discountValue: dto.discountValue },
          },
          tx,
        );

        return promo;
      },
    );
  }

  async upsertLoyaltyProgram(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpsertLoyaltyProgramDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_LOYALTY_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(tx, tenantId, dto.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
        const existing = await tx.loyaltyProgram.findUnique({
          where: { companyId: dto.companyId },
        });

        const program = existing
          ? await tx.loyaltyProgram.update({
              where: { id: existing.id },
              data: {
                name: dto.name.trim(),
                pointsPerCurrency: dto.pointsPerCurrency,
                currencyPerPoint: dto.currencyPerPoint,
                minRedeemPoints: dto.minRedeemPoints ?? 10,
                isActive: dto.isActive ?? true,
              },
            })
          : await tx.loyaltyProgram.create({
              data: {
                tenantId,
                companyId: dto.companyId,
                name: dto.name.trim(),
                pointsPerCurrency: dto.pointsPerCurrency,
                currencyPerPoint: dto.currencyPerPoint,
                minRedeemPoints: dto.minRedeemPoints ?? 10,
                isActive: dto.isActive ?? true,
              },
            });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'RETAIL_LOYALTY_PROGRAM_UPDATED',
            resourceType: 'loyalty_program',
            resourceId: program.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { name: program.name },
          },
          tx,
        );

        return program;
      },
    );
  }

  async listLoyaltySummary(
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
    const companyWhere = locationFilter.companyId ? { companyId: locationFilter.companyId } : {};

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [programs, accounts] = await Promise.all([
          tx.loyaltyProgram.findMany({ where: { tenantId, ...companyWhere } }),
          tx.loyaltyAccount.findMany({
            where: { tenantId, ...companyWhere },
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              transactions: { orderBy: { createdAt: 'desc' }, take: 5 },
            },
            orderBy: { pointsBalance: 'desc' },
          }),
        ]);
        return { programs, accounts };
      },
    );
  }

  async adjustLoyaltyPoints(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AdjustLoyaltyPointsDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.RETAIL_LOYALTY_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(tx, tenantId, dto.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
        const customer = await tx.crmParty.findFirst({
          where: { id: dto.customerId, companyId: dto.companyId, tenantId, deletedAt: null },
        });
        if (!customer) throw new NotFoundException('Customer not found for loyalty adjustment');

        let account = await tx.loyaltyAccount.findUnique({
          where: {
            companyId_customerId: { companyId: dto.companyId, customerId: customer.id },
          },
        });
        if (!account) {
          account = await tx.loyaltyAccount.create({
            data: { tenantId, companyId: dto.companyId, customerId: customer.id },
          });
        }

        const delta = dto.txType === LoyaltyTransactionType.REDEEM ? -Math.abs(dto.points) : dto.points;
        const nextBalance = account.pointsBalance + delta;
        if (nextBalance < 0) {
          throw new BadRequestException('Loyalty points adjustment cannot reduce balance below zero');
        }

        await tx.loyaltyTransaction.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            loyaltyAccountId: account.id,
            customerId: customer.id,
            txType: dto.txType,
            points: delta,
            balanceAfter: nextBalance,
            sourceType: 'MANUAL_ADJUSTMENT',
            notes: dto.notes?.trim() ?? null,
            createdByUserId: actor.userId,
          },
        });

        const nextEarned = delta > 0 ? account.lifetimeEarned + delta : account.lifetimeEarned;
        const nextRedeemed = delta < 0 ? account.lifetimeRedeemed + Math.abs(delta) : account.lifetimeRedeemed;

        const updated = await tx.loyaltyAccount.update({
          where: { id: account.id },
          data: {
            pointsBalance: nextBalance,
            lifetimeEarned: nextEarned,
            lifetimeRedeemed: nextRedeemed,
            tier: computeLoyaltyTier(nextEarned),
          },
          include: { customer: { select: { id: true, code: true, name: true } } },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'RETAIL_LOYALTY_ADJUSTED',
            resourceType: 'loyalty_account',
            resourceId: account.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { customerId: customer.id, delta, balanceAfter: nextBalance },
          },
          tx,
        );

        return updated;
      },
    );
  }

  async getRetailReports(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: RetailScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.RETAIL_REPORTS_READ,
      query.companyId,
      query.branchId,
    );
    const companyWhere = locationFilter.companyId ? { companyId: locationFilter.companyId } : {};

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        if (query.companyId) {
          await assertCompanyModuleActiveInTx(tx, tenantId, query.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS);
        }

        const [posSales, onlineOrders, returns, sessions, loyaltyAccounts, promotions] =
          await Promise.all([
            tx.posSale.findMany({ where: { tenantId, ...locationFilter } }),
            tx.onlineOrder.findMany({ where: { tenantId, ...locationFilter } }),
            tx.retailReturn.findMany({ where: { tenantId, ...locationFilter } }),
            tx.cashierSession.findMany({ where: { tenantId, ...locationFilter } }),
            tx.loyaltyAccount.findMany({ where: { tenantId, ...companyWhere } }),
            tx.retailPromotion.findMany({ where: { tenantId, ...companyWhere } }),
          ]);

        const posRevenue = roundMoney(posSales.reduce((acc, s) => acc + Number(s.totalAmount), 0));
        const onlineRevenue = roundMoney(
          onlineOrders
            .filter((o) => o.status !== OnlineOrderStatus.CANCELLED)
            .reduce((acc, o) => acc + Number(o.totalAmount), 0),
        );
        const totalReturns = roundMoney(returns.reduce((acc, r) => acc + Number(r.totalRefundAmount), 0));
        const totalCashVariance = roundMoney(
          sessions.reduce((acc, s) => acc + Number(s.cashVariance ?? 0), 0),
        );

        return {
          posSalesCount: posSales.length,
          posRevenue,
          onlineOrdersCount: onlineOrders.length,
          onlineRevenue,
          grossRetailRevenue: roundMoney(posRevenue + onlineRevenue),
          returnsCount: returns.length,
          totalRefunds: totalReturns,
          netRetailRevenue: roundMoney(posRevenue + onlineRevenue - totalReturns),
          openSessionsCount: sessions.filter((s) => s.status === CashierSessionStatus.OPEN).length,
          closedSessionsCount: sessions.filter((s) => s.status === CashierSessionStatus.CLOSED).length,
          totalCashVariance,
          activePromotionsCount: promotions.filter((p) => p.isActive).length,
          loyaltyOutstandingPoints: loyaltyAccounts.reduce((acc, a) => acc + a.pointsBalance, 0),
          fulfillmentBreakdown: {
            placed: onlineOrders.filter((o) => o.status === OnlineOrderStatus.PLACED).length,
            reserved: onlineOrders.filter((o) => o.status === OnlineOrderStatus.RESERVED).length,
            dispatched: onlineOrders.filter((o) => o.status === OnlineOrderStatus.DISPATCHED).length,
            delivered: onlineOrders.filter((o) => o.status === OnlineOrderStatus.DELIVERED).length,
            cancelled: onlineOrders.filter((o) => o.status === OnlineOrderStatus.CANCELLED).length,
          },
        };
      },
    );
  }
}
