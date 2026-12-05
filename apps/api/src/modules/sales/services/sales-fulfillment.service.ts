import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  NotificationCategory,
  Prisma,
  ProductItemType,
  SalesDeliveryStatus,
  SalesOrderStatus,
  SalesReturnStatus,
  StockMovementType,
  StockReservationStatus,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../../common/utils/pagination';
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
  CreateSalesDeliveryDto,
  CreateSalesReturnDto,
  ReceiveSalesReturnDto,
  SalesScopeQueryDto,
  UpdateDeliveryStatusDto,
} from '../dto/sales.dto';
import { computeProportionalCogsForReturn } from '../utils/sales-math';
import { SalesBillingService } from './sales-billing.service';

@Injectable()
export class SalesFulfillmentService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly inventoryService: InventoryService,
    private readonly stockLedgerService: StockLedgerService,
    private readonly accountingSubledgerService: AccountingSubledgerService,
    private readonly salesBillingService: SalesBillingService,
  ) {}

  private async dispatchAll(
    events: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }>,
  ) {
    for (const evt of events) {
      await this.domainEventsService.dispatchCommittedEvent(evt);
    }
  }

  // ===========================================================================
  // Delivery Tracking & Inventory Fulfillment
  // ===========================================================================

  async listDeliveries(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_DELIVERY_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesDeliveryWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.status ? { status: query.status as SalesDeliveryStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesDelivery.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true } },
              salesOrder: { select: { id: true, orderNumber: true } },
              warehouse: { select: { id: true, code: true, name: true } },
              items: {
                include: {
                  product: { select: { id: true, sku: true, name: true } },
                },
              },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.salesDelivery.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createDelivery(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesDeliveryDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: dto.salesOrderId, tenantId },
        include: { items: { include: { product: true }, orderBy: { lineNumber: 'asc' } } },
      });
      if (!order) throw new NotFoundException('Sales order was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_DELIVERY_MANAGE, {
        companyId: order.companyId,
        branchId: order.branchId,
      });
      if (order.status === SalesOrderStatus.CANCELLED || order.status === SalesOrderStatus.DRAFT) {
        throw new BadRequestException(
          `Sales order must be CONFIRMED before scheduling a delivery (current status: '${order.status}')`,
        );
      }

      const warehouseId =
        dto.warehouseId ??
        order.warehouseId ??
        (
          await tx.warehouse.findFirst({
            where: { companyId: order.companyId, isActive: true, deletedAt: null },
            orderBy: [{ isDefault: 'desc' }],
          })
        )?.id;
      if (!warehouseId) {
        throw new NotFoundException('Active dispatch warehouse was not found');
      }

      const requestedMap = new Map(
        (dto.items ?? []).map((x) => [x.salesOrderItemId, x]),
      );

      const deliveryLines: Array<{
        salesOrderItemId: string;
        productId: string;
        variantId: string | null;
        quantity: number;
        lotNumber: string | null;
        serialNumbers: string[];
      }> = [];

      for (const soi of order.items) {
        const remainingQty = Number(
          (Number(soi.orderedQuantity) - Number(soi.deliveredQuantity)).toFixed(3),
        );
        if (remainingQty <= 0) continue;

        const explicit = dto.items ? requestedMap.get(soi.id) : undefined;
        const qty = dto.items ? (explicit?.quantity ?? 0) : remainingQty;
        if (qty <= 0) continue;

        if (qty > remainingQty) {
          throw new BadRequestException(
            `Delivery quantity (${qty}) exceeds undelivered balance (${remainingQty}) on '${soi.description}'`,
          );
        }

        deliveryLines.push({
          salesOrderItemId: soi.id,
          productId: soi.productId,
          variantId: soi.variantId,
          quantity: qty,
          lotNumber: explicit?.lotNumber?.trim() ?? null,
          serialNumbers: explicit?.serialNumbers ?? [],
        });
      }

      if (deliveryLines.length === 0) {
        throw new BadRequestException('No remaining undelivered items on this sales order');
      }

      const delivery = await tx.salesDelivery.create({
        data: {
          tenantId,
          companyId: order.companyId,
          branchId: order.branchId,
          deliveryNumber: generateRecordCode('DEL'),
          salesOrderId: order.id,
          warehouseId,
          customerId: order.customerId,
          status: SalesDeliveryStatus.PENDING,
          carrierName: dto.carrierName?.trim() ?? null,
          trackingNumber: dto.trackingNumber?.trim() ?? null,
          scheduledDate: dto.scheduledDate ? new Date(dto.scheduledDate) : null,
          notes: dto.notes?.trim() ?? null,
          createdByUserId: actor.userId,
        },
      });

      for (const item of deliveryLines) {
        await tx.salesDeliveryItem.create({
          data: {
            companyId: order.companyId,
            deliveryId: delivery.id,
            salesOrderItemId: item.salesOrderItemId,
            productId: item.productId,
            variantId: item.variantId,
            quantity: item.quantity,
            lotNumber: item.lotNumber,
            serialNumbers: item.serialNumbers,
          },
        });
      }

      const events: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      if (dto.dispatchImmediately) {
        const disp = await this.transitionDeliveryInTx(tx, {
          tenantId,
          deliveryId: delivery.id,
          actor,
          dto: {
            status: SalesDeliveryStatus.DISPATCHED,
            carrierName: dto.carrierName,
            trackingNumber: dto.trackingNumber,
          },
          meta,
        });
        events.push(...disp.events);
      }

      const hydrated = await tx.salesDelivery.findUnique({
        where: { id: delivery.id },
        include: {
          customer: true,
          salesOrder: true,
          warehouse: true,
          items: { include: { product: true } },
        },
      });
      return { delivery: hydrated!, events };
    });

    await this.dispatchAll(result.events);
    return result.delivery;
  }

  async updateDeliveryStatus(
    tenantId: string,
    deliveryId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateDeliveryStatusDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const delivery = await tx.salesDelivery.findFirst({ where: { id: deliveryId, tenantId } });
      if (!delivery) throw new NotFoundException('Delivery was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_DELIVERY_MANAGE, {
        companyId: delivery.companyId,
        branchId: delivery.branchId,
      });

      return this.transitionDeliveryInTx(tx, {
        tenantId,
        deliveryId,
        actor,
        dto,
        meta,
      });
    });

    await this.dispatchAll(result.events);
    return result.delivery;
  }

  private async transitionDeliveryInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      deliveryId: string;
      actor: AuthenticatedUser;
      dto: UpdateDeliveryStatusDto;
      meta: RequestClientMeta;
    },
  ) {
    const delivery = await tx.salesDelivery.findFirst({
      where: { id: params.deliveryId, tenantId: params.tenantId },
      include: {
        salesOrder: { include: { customer: true } },
        items: { include: { product: true, salesOrderItem: true } },
      },
    });
    if (!delivery) throw new NotFoundException('Delivery was not found');

    if (
      delivery.status === SalesDeliveryStatus.DELIVERED ||
      delivery.status === SalesDeliveryStatus.CANCELLED
    ) {
      throw new BadRequestException(`Delivery is already ${delivery.status}`);
    }

    const events: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    const now = new Date();
    const needsInventoryIssue =
      !delivery.dispatchedAt &&
      (params.dto.status === SalesDeliveryStatus.DISPATCHED ||
        params.dto.status === SalesDeliveryStatus.IN_TRANSIT ||
        params.dto.status === SalesDeliveryStatus.DELIVERED);

    let totalCogs = Number(delivery.totalCostOfGoodsSold);

    if (needsInventoryIssue) {
      totalCogs = 0;

      for (const delItem of delivery.items) {
        const qty = Number(delItem.quantity);
        let unitCost = 0;
        let lineCost = 0;

        if (delItem.product.itemType !== ProductItemType.SERVICE && delItem.product.trackInventory) {
          const soi = delItem.salesOrderItem;
          const activeReservation = soi.stockReservationId
            ? await tx.stockReservation.findUnique({ where: { id: soi.stockReservationId } })
            : null;

          if (activeReservation && activeReservation.status === StockReservationStatus.ACTIVE) {
            const fulfilled = await this.inventoryService.fulfillReservationInTx(
              tx,
              params.tenantId,
              params.actor,
              activeReservation.id,
              {
                serialNumbers: delItem.serialNumbers.length > 0 ? delItem.serialNumbers : undefined,
                idempotencyKey: `DEL:${delivery.id}:ITEM:${delItem.id}`,
              },
              params.meta,
              qty,
            );
            events.push(...fulfilled.events);
            unitCost = Number(fulfilled.movement.unitCost);
            lineCost = roundMoney(Number(fulfilled.movement.totalCost));
          } else {
            const stockRes = await this.stockLedgerService.applyStockMovement(tx, {
              tenantId: params.tenantId,
              companyId: delivery.companyId,
              warehouseId: delivery.warehouseId,
              productId: delItem.productId,
              variantId: delItem.variantId,
              movementType: StockMovementType.SALE_ISSUE,
              quantityDelta: -qty,
              consumeReserved: false,
              serialNumbers: delItem.serialNumbers.length > 0 ? delItem.serialNumbers : undefined,
              referenceType: 'SALES_DELIVERY',
              referenceId: delivery.deliveryNumber,
              idempotencyKey: `DEL:${delivery.id}:ITEM:${delItem.id}`,
              performedByUserId: params.actor.userId,
              correlationId: params.meta.requestId,
            });
            events.push(...stockRes.committedEvents);
            unitCost = Number(stockRes.movement.unitCost);
            lineCost = roundMoney(Number(stockRes.movement.totalCost));
          }

          await tx.salesDeliveryItem.update({
            where: { id: delItem.id },
            data: { unitCost, totalCost: lineCost },
          });
          totalCogs = roundMoney(totalCogs + lineCost);
        }

        const nextDelivered = Number((Number(delItem.salesOrderItem.deliveredQuantity) + qty).toFixed(3));
        const nextReserved = Math.max(
          0,
          Number((Number(delItem.salesOrderItem.reservedQuantity) - qty).toFixed(3)),
        );
        await tx.salesOrderItem.update({
          where: { id: delItem.salesOrderItemId },
          data: {
            deliveredQuantity: nextDelivered,
            reservedQuantity: nextReserved,
          },
        });
      }

      const orderItems = await tx.salesOrderItem.findMany({
        where: { salesOrderId: delivery.salesOrderId },
      });
      const allDelivered = orderItems.every(
        (i) => Number(i.deliveredQuantity) >= Number(i.orderedQuantity),
      );
      await tx.salesOrder.update({
        where: { id: delivery.salesOrderId },
        data: {
          status: allDelivered
            ? SalesOrderStatus.DELIVERED
            : SalesOrderStatus.PARTIALLY_DELIVERED,
        },
      });
    }

    const updated = await tx.salesDelivery.update({
      where: { id: delivery.id },
      data: {
        status: params.dto.status,
        ...(params.dto.carrierName !== undefined ? { carrierName: params.dto.carrierName.trim() } : {}),
        ...(params.dto.trackingNumber !== undefined ? { trackingNumber: params.dto.trackingNumber.trim() } : {}),
        ...(params.dto.notes !== undefined ? { notes: params.dto.notes.trim() } : {}),
        ...(needsInventoryIssue ? { dispatchedAt: now, totalCostOfGoodsSold: totalCogs } : {}),
        ...(params.dto.status === SalesDeliveryStatus.DELIVERED ? { deliveredAt: now } : {}),
      },
      include: {
        customer: true,
        salesOrder: true,
        warehouse: true,
        items: { include: { product: true } },
      },
    });

    if (params.dto.status === SalesDeliveryStatus.DISPATCHED || needsInventoryIssue) {
      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId: params.tenantId,
        companyId: delivery.companyId,
        branchId: delivery.branchId,
        aggregateType: 'SALES_DELIVERY',
        aggregateId: delivery.id,
        eventName: DOMAIN_EVENT_NAMES.SALES_DELIVERY_DISPATCHED,
        correlationId: params.meta.requestId,
        idempotencyKey: `EVT:DEL-DISP:${delivery.id}`,
        payload: {
          deliveryId: delivery.id,
          deliveryNumber: delivery.deliveryNumber,
          trackingNumber: updated.trackingNumber,
          totalCogs,
        },
      });
      events.push(evt);
    }

    if (params.dto.status === SalesDeliveryStatus.DELIVERED) {
      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId: params.tenantId,
        companyId: delivery.companyId,
        branchId: delivery.branchId,
        aggregateType: 'SALES_DELIVERY',
        aggregateId: delivery.id,
        eventName: DOMAIN_EVENT_NAMES.SALES_DELIVERY_DELIVERED,
        correlationId: params.meta.requestId,
        idempotencyKey: `EVT:DEL-DLV:${delivery.id}`,
        payload: { deliveryId: delivery.id, deliveryNumber: delivery.deliveryNumber },
      });
      events.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId: params.tenantId,
        companyId: delivery.companyId,
        branchId: delivery.branchId,
        recipientUserId: delivery.salesOrder.salespersonUserId ?? delivery.createdByUserId,
        category: NotificationCategory.SALES,
        eventType: DOMAIN_EVENT_NAMES.SALES_DELIVERY_DELIVERED,
        title: `Order Delivered: ${delivery.deliveryNumber}`,
        message: `${delivery.salesOrder.customer.name} received shipment (${delivery.salesOrder.orderNumber}).`,
        resourceType: 'sales_delivery',
        resourceId: delivery.id,
      });
    }

    return { delivery: updated, events };
  }

  // ===========================================================================
  // Sales Returns & Inventory Restock + Optional Credit Note / COGS Reversal
  // ===========================================================================

  async listReturns(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_ORDER_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesReturnWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesReturn.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true } },
              salesOrder: { select: { id: true, orderNumber: true } },
              warehouse: { select: { id: true, code: true, name: true } },
              items: { include: { product: { select: { id: true, sku: true, name: true } } } },
            },
            orderBy: [{ returnDate: 'desc' }, { id: 'desc' }],
          }),
          tx.salesReturn.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createSalesReturn(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesReturnDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: dto.salesOrderId, tenantId },
        include: { items: { include: { product: true, deliveryItems: true } } },
      });
      if (!order) throw new NotFoundException('Sales order was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_RETURN_MANAGE, {
        companyId: order.companyId,
        branchId: order.branchId,
      });

      const warehouseId = dto.warehouseId ?? order.warehouseId;
      if (!warehouseId) throw new BadRequestException('Return destination warehouseId is required');

      const orderItemMap = new Map(order.items.map((i) => [i.id, i]));
      let totalAmount = 0;

      const returnLines: Array<{
        salesOrderItemId: string;
        productId: string;
        variantId: string | null;
        quantity: number;
        unitPrice: number;
        lineTotal: number;
        restockable: boolean;
        unitCost: number;
        serialNumbers: string[];
      }> = [];

      for (const reqItem of dto.items) {
        const soi = orderItemMap.get(reqItem.salesOrderItemId);
        if (!soi) {
          throw new NotFoundException(`Sales order item '${reqItem.salesOrderItemId}' not found`);
        }
        const returnableQty = Number(
          (Number(soi.deliveredQuantity) - Number(soi.returnedQuantity)).toFixed(3),
        );
        if (reqItem.quantity > returnableQty) {
          throw new BadRequestException(
            `Return quantity (${reqItem.quantity}) exceeds delivered balance (${returnableQty}) for '${soi.description}'`,
          );
        }

        const totalDelQty = soi.deliveryItems.reduce((s, d) => s + Number(d.quantity), 0);
        const totalDelCost = soi.deliveryItems.reduce((s, d) => s + Number(d.totalCost), 0);
        const unitCost =
          totalDelQty > 0 && totalDelCost > 0
            ? Number((totalDelCost / totalDelQty).toFixed(4))
            : Number(soi.product.costPrice);

        const lineTotal = roundMoney(reqItem.quantity * Number(soi.unitPrice));
        totalAmount = roundMoney(totalAmount + lineTotal);

        returnLines.push({
          salesOrderItemId: soi.id,
          productId: soi.productId,
          variantId: soi.variantId,
          quantity: reqItem.quantity,
          unitPrice: Number(soi.unitPrice),
          lineTotal,
          restockable: reqItem.restockable ?? true,
          unitCost,
          serialNumbers: reqItem.serialNumbers ?? [],
        });
      }

      const salesReturn = await tx.salesReturn.create({
        data: {
          tenantId,
          companyId: order.companyId,
          branchId: order.branchId,
          returnNumber: generateRecordCode('SRET'),
          salesOrderId: order.id,
          deliveryId: dto.deliveryId ?? null,
          salesInvoiceId: dto.salesInvoiceId ?? null,
          warehouseId,
          customerId: order.customerId,
          status: SalesReturnStatus.REQUESTED,
          reason: dto.reason.trim(),
          totalAmount,
          createdByUserId: actor.userId,
        },
      });

      for (const line of returnLines) {
        await tx.salesReturnItem.create({
          data: {
            companyId: order.companyId,
            salesReturnId: salesReturn.id,
            salesOrderItemId: line.salesOrderItemId,
            productId: line.productId,
            variantId: line.variantId,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            lineTotal: line.lineTotal,
            restockable: line.restockable,
            unitCost: line.unitCost,
            serialNumbers: line.serialNumbers,
          },
        });
      }

      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      if (dto.receiveImmediately) {
        const received = await this.receiveReturnInTx(tx, {
          tenantId,
          salesReturnId: salesReturn.id,
          actor,
          dto: { issueCreditNote: dto.issueCreditNote ?? false },
          meta,
        });
        committedEvents.push(...received.committedEvents);
      }

      const hydrated = await tx.salesReturn.findUnique({
        where: { id: salesReturn.id },
        include: { customer: true, salesOrder: true, warehouse: true, items: { include: { product: true } } },
      });
      return { salesReturn: hydrated!, committedEvents };
    });

    await this.dispatchAll(result.committedEvents);
    return result.salesReturn;
  }

  async receiveSalesReturn(
    tenantId: string,
    returnId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ReceiveSalesReturnDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.salesReturn.findFirst({ where: { id: returnId, tenantId } });
      if (!existing) throw new NotFoundException('Sales return was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_RETURN_MANAGE, {
        companyId: existing.companyId,
        branchId: existing.branchId,
      });

      return this.receiveReturnInTx(tx, {
        tenantId,
        salesReturnId: returnId,
        actor,
        dto,
        meta,
      });
    });

    await this.dispatchAll(result.committedEvents);
    return result.salesReturn;
  }

  private async receiveReturnInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      salesReturnId: string;
      actor: AuthenticatedUser;
      dto: ReceiveSalesReturnDto;
      meta: RequestClientMeta;
    },
  ) {
    const sret = await tx.salesReturn.findFirst({
      where: { id: params.salesReturnId, tenantId: params.tenantId },
      include: {
        customer: true,
        salesOrder: true,
        items: { include: { product: true, salesOrderItem: true } },
      },
    });
    if (!sret) throw new NotFoundException('Sales return was not found');
    if (sret.status !== SalesReturnStatus.REQUESTED) {
      throw new BadRequestException(`Sales return is already ${sret.status}`);
    }

    const committedEvents: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    let totalRestockCost = 0;

    for (const item of sret.items) {
      const qty = Number(item.quantity);
      if (
        item.restockable &&
        item.product.itemType !== ProductItemType.SERVICE &&
        item.product.trackInventory
      ) {
        const stockRes = await this.stockLedgerService.applyStockMovement(tx, {
          tenantId: params.tenantId,
          companyId: sret.companyId,
          warehouseId: sret.warehouseId,
          productId: item.productId,
          variantId: item.variantId,
          movementType: StockMovementType.SALE_RETURN,
          quantityDelta: qty,
          unitCost: Number(item.unitCost),
          serialNumbers: item.serialNumbers.length > 0 ? item.serialNumbers : undefined,
          referenceType: 'SALES_RETURN',
          referenceId: sret.returnNumber,
          idempotencyKey: `SRET:${sret.id}:ITEM:${item.id}`,
          performedByUserId: params.actor.userId,
          correlationId: params.meta.requestId,
        });
        committedEvents.push(...stockRes.committedEvents);

        totalRestockCost = roundMoney(
          totalRestockCost +
            computeProportionalCogsForReturn({
              returnedQuantity: qty,
              unitCost: Number(item.unitCost),
            }),
        );
      }

      await tx.salesOrderItem.update({
        where: { id: item.salesOrderItemId },
        data: {
          returnedQuantity: Number((Number(item.salesOrderItem.returnedQuantity) + qty).toFixed(3)),
        },
      });
    }

    let journalEntryId: string | null = null;
    const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
      tx,
      params.tenantId,
      sret.companyId,
      params.actor.userId,
      new Date(),
    );

    if (accReady.enabled && totalRestockCost > 0) {
      const invGl = await this.accountingSubledgerService.postSalesReturnRestockInTx(tx, {
        tenantId: params.tenantId,
        companyId: sret.companyId,
        branchId: sret.branchId,
        actorUserId: params.actor.userId,
        returnNumber: sret.returnNumber,
        restockCost: totalRestockCost,
        postDate: new Date(),
        correlationId: params.meta.requestId,
      });
      journalEntryId = invGl.journalEntryId;
      committedEvents.push(...invGl.committedEvents);
    }

    const updated = await tx.salesReturn.update({
      where: { id: sret.id },
      data: {
        status: params.dto.issueCreditNote ? SalesReturnStatus.COMPLETED : SalesReturnStatus.RECEIVED,
        totalRestockCost,
        journalEntryId,
        receivedAt: new Date(),
      },
      include: { customer: true, salesOrder: true, warehouse: true, items: { include: { product: true } } },
    });

    if (params.dto.issueCreditNote) {
      const cnRes = await this.salesBillingService.createCreditNoteInTx(
        tx,
        params.tenantId,
        params.actor,
        {
          companyId: sret.companyId,
          branchId: sret.branchId ?? undefined,
          customerId: sret.customerId,
          salesInvoiceId: sret.salesInvoiceId ?? undefined,
          salesReturnId: sret.id,
          currency: sret.salesOrder.currency,
          reason: `Sales Return ${sret.returnNumber}: ${sret.reason}`,
          idempotencyKey: `CN:SRET:${sret.id}`,
          lines: sret.items.map((i) => ({
            productId: i.productId,
            variantId: i.variantId ?? undefined,
            taxRateId: i.salesOrderItem.taxRateId ?? undefined,
            description: `Return: ${i.product.name}`,
            quantity: Number(i.quantity),
            unitPrice: Number(i.unitPrice),
          })),
        },
        params.meta,
      );
      committedEvents.push(...cnRes.committedEvents);
    }

    const evt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId: params.tenantId,
      companyId: sret.companyId,
      branchId: sret.branchId,
      aggregateType: 'SALES_RETURN',
      aggregateId: sret.id,
      eventName: DOMAIN_EVENT_NAMES.SALES_RETURN_COMPLETED,
      correlationId: params.meta.requestId,
      idempotencyKey: `EVT:SRET:${sret.id}`,
      payload: {
        salesReturnId: sret.id,
        returnNumber: sret.returnNumber,
        totalRestockCost,
      },
    });
    committedEvents.push(evt);

    await this.notificationsService.emitInTx(tx, {
      tenantId: params.tenantId,
      companyId: sret.companyId,
      branchId: sret.branchId,
      recipientUserId: sret.createdByUserId,
      category: NotificationCategory.SALES,
      eventType: DOMAIN_EVENT_NAMES.SALES_RETURN_COMPLETED,
      title: `Sales Return Processed: ${sret.returnNumber}`,
      message: `${sret.customer.name} · Restock Cost ${totalRestockCost.toFixed(2)}.`,
      resourceType: 'sales_return',
      resourceId: sret.id,
    });

    await this.auditService.record(
      {
        tenantId: params.tenantId,
        companyId: sret.companyId,
        branchId: sret.branchId ?? undefined,
        actorUserId: params.actor.userId,
        actorSessionId: params.actor.sessionId,
        action: 'SALES_RETURN_RECEIVED',
        resourceType: 'sales_return',
        resourceId: sret.id,
        outcome: AuditOutcome.SUCCESS,
        ipAddress: params.meta.ipAddress,
        userAgent: params.meta.userAgent,
        requestId: params.meta.requestId,
      },
      tx,
    );

    return { salesReturn: updated, committedEvents };
  }
}
