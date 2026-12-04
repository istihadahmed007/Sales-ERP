import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  LowStockAlertStatus,
  Prisma,
  ProductItemType,
  StockCountStatus,
  StockMovementType,
  StockReservationStatus,
  StockTransferStatus,
  WarehouseType,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedCompanyFilter,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateCustomerReturnDto,
  CreateStockAdjustmentDto,
  CreateStockCountDto,
  CreateStockReservationDto,
  CreateStockTransferDto,
  CreateWarehouseDto,
  DomainEventQueryDto,
  FulfillReservationDto,
  LowStockAlertQueryDto,
  StockBalanceQueryDto,
  StockMovementQueryDto,
  StockReservationQueryDto,
  TransferActionDto,
  UpdateStockCountLinesDto,
  UpdateWarehouseDto,
  WarehouseQueryDto,
} from '../dto/inventory.dto';
import { StockLedgerService } from './stock-ledger.service';

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly stockLedgerService: StockLedgerService,
    private readonly domainEventsService: DomainEventsService,
    private readonly auditService: AuditService,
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

  // ==================== WAREHOUSES ====================

  async listWarehouses(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WarehouseQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_WAREHOUSE_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.WarehouseWhereInput = {
      tenantId,
      deletedAt: null,
      ...locationFilter,
      ...(query.warehouseType ? { warehouseType: query.warehouseType } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.warehouse.findMany({
          where,
          include: {
            branch: { select: { id: true, code: true, name: true } },
            _count: { select: { stockBalances: true } },
          },
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        }),
    );
  }

  async createWarehouse(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateWarehouseDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_WAREHOUSE_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        const existing = await tx.warehouse.findUnique({
          where: { companyId_code: { companyId: dto.companyId, code: dto.code } },
        });
        if (existing) {
          throw new ConflictException(`Warehouse code '${dto.code}' already exists`);
        }

        if (dto.isDefault) {
          await tx.warehouse.updateMany({
            where: { companyId: dto.companyId, isDefault: true },
            data: { isDefault: false },
          });
        }

        const warehouse = await tx.warehouse.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            code: dto.code,
            name: dto.name.trim(),
            warehouseType: dto.warehouseType ?? WarehouseType.MAIN,
            addressLine1: dto.addressLine1?.trim() ?? null,
            city: dto.city?.trim() ?? null,
            countryCode: dto.countryCode ?? 'US',
            isDefault: dto.isDefault ?? false,
          },
          include: {
            branch: { select: { id: true, code: true, name: true } },
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'INVENTORY_WAREHOUSE_CREATED',
            resourceType: 'warehouse',
            resourceId: warehouse.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return warehouse;
      },
    );
  }

  async updateWarehouse(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    warehouseId: string,
    dto: UpdateWarehouseDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.warehouse.findFirst({
        where: { id: warehouseId, tenantId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Warehouse was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_WAREHOUSE_MANAGE, {
        companyId: existing.companyId,
        branchId: existing.branchId,
      });

      if (dto.isDefault) {
        await tx.warehouse.updateMany({
          where: { companyId: existing.companyId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const updated = await tx.warehouse.update({
        where: { id: warehouseId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.warehouseType !== undefined ? { warehouseType: dto.warehouseType } : {}),
          ...(dto.addressLine1 !== undefined ? { addressLine1: dto.addressLine1 } : {}),
          ...(dto.city !== undefined ? { city: dto.city } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        include: { branch: { select: { id: true, code: true, name: true } } },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          branchId: existing.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'INVENTORY_WAREHOUSE_UPDATED',
          resourceType: 'warehouse',
          resourceId: updated.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return updated;
    });
  }

  // ==================== STOCK BALANCES, LOTS & SERIALS ====================

  async listStockBalances(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: StockBalanceQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
      query.branchId,
    );

    const warehouseFilter: Prisma.WarehouseWhereInput = {
      deletedAt: null,
      ...(locationFilter.branchId ? { branchId: locationFilter.branchId } : {}),
    };

    const where: Prisma.StockBalanceWhereInput = {
      tenantId,
      ...(locationFilter.companyId ? { companyId: locationFilter.companyId } : {}),
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.productId ? { productId: query.productId } : {}),
      warehouse: warehouseFilter,
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const balances = await tx.stockBalance.findMany({
          where,
          include: {
            warehouse: {
              select: {
                id: true,
                code: true,
                name: true,
                branchId: true,
                warehouseType: true,
                branch: { select: { id: true, code: true, name: true } },
              },
            },
            product: {
              select: {
                id: true,
                sku: true,
                name: true,
                itemType: true,
                unitOfMeasure: true,
                reorderLevel: true,
                trackLots: true,
                trackSerials: true,
                currency: true,
              },
            },
            variant: {
              select: { id: true, sku: true, name: true, reorderLevel: true },
            },
          },
          orderBy: { updatedAt: 'desc' },
        });

        const searchLower = query.search?.trim().toLowerCase();
        const mapped = balances
          .map((b) => {
            const onHand = Number(b.quantityOnHand);
            const reserved = Number(b.quantityReserved);
            const available = Number((onHand - reserved).toFixed(3));
            const avgCost = Number(b.averageCost);
            const reorderLevel =
              b.variant && Number(b.variant.reorderLevel) > 0
                ? Number(b.variant.reorderLevel)
                : Number(b.product.reorderLevel);
            const isLowStock = reorderLevel > 0 && available <= reorderLevel;
            return {
              ...b,
              quantityOnHand: onHand,
              quantityReserved: reserved,
              quantityIncoming: Number(b.quantityIncoming),
              quantityAvailable: available,
              averageCost: avgCost,
              valuation: Number((onHand * avgCost).toFixed(2)),
              reorderLevel,
              isLowStock,
            };
          })
          .filter((row) => {
            if (query.belowReorderOnly && !row.isLowStock) return false;
            if (searchLower) {
              return (
                row.product.sku.toLowerCase().includes(searchLower) ||
                row.product.name.toLowerCase().includes(searchLower) ||
                row.warehouse.code.toLowerCase().includes(searchLower) ||
                (row.variant?.sku.toLowerCase().includes(searchLower) ?? false)
              );
            }
            return true;
          });

        const page = query.page ?? 1;
        const limit = query.limit ?? 20;
        const skip = (page - 1) * limit;
        const total = mapped.length;

        return {
          items: mapped.slice(skip, skip + limit),
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      },
    );
  }

  async listLots(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; warehouseId?: string; productId?: string },
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.inventoryLot.findMany({
          where: {
            tenantId,
            ...companyFilter,
            ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
            ...(query.productId ? { productId: query.productId } : {}),
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            product: { select: { id: true, sku: true, name: true } },
            variant: { select: { id: true, sku: true, name: true } },
          },
          orderBy: [{ expiryDate: 'asc' }, { createdAt: 'desc' }],
        }),
    );
  }

  async listSerials(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; warehouseId?: string; productId?: string },
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.inventorySerial.findMany({
          where: {
            tenantId,
            ...companyFilter,
            ...(query.warehouseId ? { currentWarehouseId: query.warehouseId } : {}),
            ...(query.productId ? { productId: query.productId } : {}),
          },
          include: {
            product: { select: { id: true, sku: true, name: true } },
            currentWarehouse: { select: { id: true, code: true, name: true } },
            lot: { select: { id: true, lotNumber: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async listMovements(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: StockMovementQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.StockMovementWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
      ...(query.productId ? { productId: query.productId } : {}),
      ...(query.movementType ? { movementType: query.movementType } : {}),
      ...(query.fromDate || query.toDate
        ? {
            occurredAt: {
              ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
              ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { referenceId: { contains: query.search, mode: 'insensitive' } },
              { idempotencyKey: { contains: query.search, mode: 'insensitive' } },
              { notes: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.stockMovement.findMany({
            where,
            skip,
            take: limit,
            orderBy: { occurredAt: 'desc' },
            include: {
              warehouse: { select: { id: true, code: true, name: true } },
              product: { select: { id: true, sku: true, name: true } },
              variant: { select: { id: true, sku: true, name: true } },
              lot: { select: { id: true, lotNumber: true } },
              performedBy: { select: { id: true, displayName: true, email: true } },
            },
          }),
          tx.stockMovement.count({ where }),
        ]);

        return {
          items,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      },
    );
  }

  // ==================== RESERVATIONS (PREVENT OVERSELLING) ====================

  async listReservations(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: StockReservationQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.stockReservation.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.warehouseId ? { warehouseId: query.warehouseId } : {}),
            ...(query.status ? { status: query.status } : {}),
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            product: { select: { id: true, sku: true, name: true } },
            variant: { select: { id: true, sku: true, name: true } },
            createdBy: { select: { id: true, displayName: true } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createReservation(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateStockReservationDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) =>
        this.reserveStockInTx(tx, tenantId, actor, dto, meta, (warehouseBranchId) => {
          assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_STOCK_RESERVE, {
            companyId: dto.companyId,
            branchId: warehouseBranchId,
          });
        }),
    );

    await this.dispatchAll(result.events);
    return result.reservation;
  }

  async reserveStockInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreateStockReservationDto,
    meta: RequestClientMeta,
    authorizeFn?: (warehouseBranchId: string | null) => void,
  ) {
    const idemKey =
      dto.idempotencyKey?.trim() || `RES:${dto.referenceType}:${dto.referenceId}:${crypto.randomUUID()}`;

    const [warehouse, product] = await Promise.all([
      tx.warehouse.findFirst({
        where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null, isActive: true },
      }),
      tx.product.findFirst({
        where: { id: dto.productId, companyId: dto.companyId, tenantId, deletedAt: null },
      }),
    ]);
    if (!warehouse) throw new NotFoundException('Active warehouse was not found');
    if (!product) throw new NotFoundException('Product was not found');
    if (product.itemType === ProductItemType.SERVICE || !product.trackInventory) {
      throw new BadRequestException('Cannot reserve non-stocked or service items');
    }

    authorizeFn?.(warehouse.branchId);

    const existing = await tx.stockReservation.findUnique({
      where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
    });
    if (existing) {
      throw new ConflictException(`Duplicate stock reservation prevented for '${idemKey}'`);
    }

    const variantKey = dto.variantId ?? 'DEFAULT';
    let balance = await tx.stockBalance.findUnique({
      where: {
        warehouseId_productId_variantKey: {
          warehouseId: warehouse.id,
          productId: product.id,
          variantKey,
        },
      },
    });

    const onHand = Number(balance?.quantityOnHand ?? 0);
    const reserved = Number(balance?.quantityReserved ?? 0);
    const available = Number((onHand - reserved).toFixed(3));
    if (!product.allowNegativeStock && available < dto.quantity) {
      throw new BadRequestException(
        `Insufficient available stock to reserve (available: ${available}, requested: ${dto.quantity})`,
      );
    }

    if (!balance) {
      balance = await tx.stockBalance.create({
        data: {
          tenantId,
          companyId: dto.companyId,
          branchId: warehouse.branchId,
          warehouseId: warehouse.id,
          productId: product.id,
          variantId: dto.variantId ?? null,
          variantKey,
          quantityOnHand: 0,
          quantityReserved: dto.quantity,
          quantityIncoming: 0,
          averageCost: Number(product.costPrice),
          version: 1,
        },
      });
    } else {
      const updatedRes = await tx.stockBalance.updateMany({
        where: {
          id: balance.id,
          version: balance.version,
        },
        data: {
          quantityReserved: Number((reserved + dto.quantity).toFixed(3)),
          version: { increment: 1 },
        },
      });
      if (updatedRes.count === 0) {
        throw new ConflictException('Concurrent reservation collision; retry request');
      }
    }

    if (dto.lotId) {
      const lot = await tx.inventoryLot.findFirst({
        where: { id: dto.lotId, warehouseId: warehouse.id, companyId: dto.companyId },
      });
      if (!lot || Number(lot.quantityOnHand) - Number(lot.quantityReserved) < dto.quantity) {
        throw new BadRequestException('Insufficient quantity in selected lot for reservation');
      }
      await tx.inventoryLot.update({
        where: { id: lot.id },
        data: { quantityReserved: Number((Number(lot.quantityReserved) + dto.quantity).toFixed(3)) },
      });
    }

    const reservation = await tx.stockReservation.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: warehouse.branchId,
        warehouseId: warehouse.id,
        productId: product.id,
        variantId: dto.variantId ?? null,
        lotId: dto.lotId ?? null,
        quantity: dto.quantity,
        referenceType: dto.referenceType.trim().toUpperCase(),
        referenceId: dto.referenceId.trim(),
        idempotencyKey: idemKey,
        status: StockReservationStatus.ACTIVE,
        expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        createdByUserId: actor.userId,
      },
      include: {
        warehouse: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, sku: true, name: true } },
      },
    });

    const alertEvt = await this.stockLedgerService.syncLowStockAlert(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: warehouse.branchId,
      warehouseId: warehouse.id,
      productId: product.id,
      variantId: dto.variantId ?? null,
      variantKey,
      sku: product.sku,
      currentAvailable: Number((available - dto.quantity).toFixed(3)),
      reorderLevel: Number(product.reorderLevel),
      correlationId: meta.requestId,
    });

    const resEvt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: warehouse.branchId,
      aggregateType: 'STOCK_RESERVATION',
      aggregateId: reservation.id,
      eventName: DOMAIN_EVENT_NAMES.INVENTORY_STOCK_RESERVED,
      correlationId: meta.requestId,
      idempotencyKey: `EVT:RES:${reservation.id}`,
      payload: {
        reservationId: reservation.id,
        warehouseId: warehouse.id,
        productId: product.id,
        variantId: dto.variantId ?? null,
        quantity: dto.quantity,
        referenceType: reservation.referenceType,
        referenceId: reservation.referenceId,
      },
    });

    await this.auditService.record(
      {
        tenantId,
        companyId: dto.companyId,
        branchId: warehouse.branchId,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'INVENTORY_STOCK_RESERVED',
        resourceType: 'stock_reservation',
        resourceId: reservation.id,
        outcome: AuditOutcome.SUCCESS,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { sku: product.sku, quantity: dto.quantity },
      },
      tx,
    );

    return { reservation, events: alertEvt ? [alertEvt, resEvt] : [resEvt] };
  }

  async releaseReservation(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    reservationId: string,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) =>
      this.releaseReservationInTx(tx, tenantId, actor, reservationId, meta, (companyId, branchId) => {
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_STOCK_RESERVE, {
          companyId,
          branchId,
        });
      }),
    );

    await this.dispatchAll(result.events);
    return result.updated;
  }

  async releaseReservationInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    reservationId: string,
    meta: RequestClientMeta,
    authorizeFn?: (companyId: string, branchId: string | null) => void,
  ) {
    const reservation = await tx.stockReservation.findFirst({
      where: { id: reservationId, tenantId },
      include: { product: true },
    });
    if (!reservation) throw new NotFoundException('Reservation was not found');

    authorizeFn?.(reservation.companyId, reservation.branchId);

    if (reservation.status !== StockReservationStatus.ACTIVE) {
      throw new BadRequestException(`Reservation is already ${reservation.status}`);
    }

    const qty = Number(reservation.quantity);
    const variantKey = reservation.variantId ?? 'DEFAULT';
    const balance = await tx.stockBalance.findUnique({
      where: {
        warehouseId_productId_variantKey: {
          warehouseId: reservation.warehouseId,
          productId: reservation.productId,
          variantKey,
        },
      },
    });

    if (balance) {
      const nextReserved = Math.max(0, Number((Number(balance.quantityReserved) - qty).toFixed(3)));
      await tx.stockBalance.update({
        where: { id: balance.id },
        data: { quantityReserved: nextReserved, version: { increment: 1 } },
      });

      await this.stockLedgerService.syncLowStockAlert(tx, {
        tenantId,
        companyId: reservation.companyId,
        branchId: reservation.branchId,
        warehouseId: reservation.warehouseId,
        productId: reservation.productId,
        variantId: reservation.variantId,
        variantKey,
        sku: reservation.product.sku,
        currentAvailable: Number((Number(balance.quantityOnHand) - nextReserved).toFixed(3)),
        reorderLevel: Number(reservation.product.reorderLevel),
        correlationId: meta.requestId,
      });
    }

    if (reservation.lotId) {
      const lot = await tx.inventoryLot.findUnique({ where: { id: reservation.lotId } });
      if (lot) {
        await tx.inventoryLot.update({
          where: { id: lot.id },
          data: { quantityReserved: Math.max(0, Number((Number(lot.quantityReserved) - qty).toFixed(3))) },
        });
      }
    }

    const updated = await tx.stockReservation.update({
      where: { id: reservationId },
      data: { status: StockReservationStatus.RELEASED, releasedAt: new Date() },
    });

    const evt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId,
      companyId: reservation.companyId,
      branchId: reservation.branchId,
      aggregateType: 'STOCK_RESERVATION',
      aggregateId: reservation.id,
      eventName: DOMAIN_EVENT_NAMES.INVENTORY_STOCK_RESERVATION_RELEASED,
      correlationId: meta.requestId,
      idempotencyKey: `EVT:RES_REL:${reservation.id}`,
      payload: { reservationId: reservation.id, quantity: qty },
    });

    await this.auditService.record(
      {
        tenantId,
        companyId: reservation.companyId,
        branchId: reservation.branchId,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'INVENTORY_RESERVATION_RELEASED',
        resourceType: 'stock_reservation',
        resourceId: reservation.id,
        outcome: AuditOutcome.SUCCESS,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
      tx,
    );

    return { updated, events: [evt] };
  }

  async fulfillReservation(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    reservationId: string,
    dto: FulfillReservationDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) =>
      this.fulfillReservationInTx(tx, tenantId, actor, reservationId, dto, meta, undefined, (companyId, branchId) => {
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_STOCK_RESERVE, {
          companyId,
          branchId,
        });
      }),
    );

    await this.dispatchAll(result.events);
    return { reservation: result.reservation, movement: result.movement };
  }

  async fulfillReservationInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    reservationId: string,
    dto: FulfillReservationDto,
    meta: RequestClientMeta,
    partialQuantity?: number,
    authorizeFn?: (companyId: string, branchId: string | null) => void,
  ) {
    const reservation = await tx.stockReservation.findFirst({
      where: { id: reservationId, tenantId },
    });
    if (!reservation) throw new NotFoundException('Reservation was not found');

    authorizeFn?.(reservation.companyId, reservation.branchId);

    if (reservation.status !== StockReservationStatus.ACTIVE) {
      throw new BadRequestException(`Reservation is already ${reservation.status}`);
    }

    const totalReservedQty = Number(reservation.quantity);
    const qty = partialQuantity !== undefined ? Math.min(totalReservedQty, partialQuantity) : totalReservedQty;
    const isFullFulfillment = qty >= totalReservedQty;

    const ledgerRes = await this.stockLedgerService.applyStockMovement(tx, {
      tenantId,
      companyId: reservation.companyId,
      warehouseId: reservation.warehouseId,
      productId: reservation.productId,
      variantId: reservation.variantId,
      lotId: reservation.lotId,
      movementType: StockMovementType.SALE_ISSUE,
      quantityDelta: -qty,
      consumeReserved: true,
      serialNumbers: dto.serialNumbers,
      referenceType: reservation.referenceType,
      referenceId: reservation.referenceId,
      idempotencyKey: dto.idempotencyKey?.trim() || `FULFILL:${reservation.id}:${qty}`,
      performedByUserId: actor.userId,
      correlationId: meta.requestId,
    });

    if (reservation.lotId) {
      const lot = await tx.inventoryLot.findUnique({ where: { id: reservation.lotId } });
      if (lot) {
        await tx.inventoryLot.update({
          where: { id: lot.id },
          data: { quantityReserved: Math.max(0, Number((Number(lot.quantityReserved) - qty).toFixed(3))) },
        });
      }
    }

    const fulfilled = await tx.stockReservation.update({
      where: { id: reservationId },
      data: isFullFulfillment
        ? { status: StockReservationStatus.FULFILLED, fulfilledAt: new Date() }
        : { quantity: Number((totalReservedQty - qty).toFixed(3)) },
    });

    await this.auditService.record(
      {
        tenantId,
        companyId: reservation.companyId,
        branchId: reservation.branchId,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'INVENTORY_RESERVATION_FULFILLED',
        resourceType: 'stock_reservation',
        resourceId: reservation.id,
        outcome: AuditOutcome.SUCCESS,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
      },
      tx,
    );

    return {
      reservation: fulfilled,
      movement: ledgerRes.movement,
      events: ledgerRes.committedEvents,
    };
  }

  // ==================== STOCK TRANSFERS ====================

  async listTransfers(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; status?: StockTransferStatus },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
    );

    const branchScopeClause = locationFilter.branchId
      ? {
          OR: [
            { fromBranchId: locationFilter.branchId },
            { toBranchId: locationFilter.branchId },
          ],
        }
      : {};

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.stockTransfer.findMany({
          where: {
            tenantId,
            ...(locationFilter.companyId ? { companyId: locationFilter.companyId } : {}),
            ...branchScopeClause,
            ...(query.status ? { status: query.status } : {}),
          },
          include: {
            fromWarehouse: { select: { id: true, code: true, name: true, branchId: true } },
            toWarehouse: { select: { id: true, code: true, name: true, branchId: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true } },
                variant: { select: { id: true, sku: true, name: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createTransfer(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateStockTransferDto,
    meta: RequestClientMeta,
  ) {
    if (dto.fromWarehouseId === dto.toWarehouseId) {
      throw new BadRequestException('Source and destination warehouses must be different');
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const [fromWh, toWh] = await Promise.all([
          tx.warehouse.findFirst({
            where: { id: dto.fromWarehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
          }),
          tx.warehouse.findFirst({
            where: { id: dto.toWarehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
          }),
        ]);
        if (!fromWh || !toWh) {
          throw new NotFoundException('Source or destination warehouse was not found');
        }

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_TRANSFER_MANAGE, {
          companyId: dto.companyId,
          branchId: fromWh.branchId,
        });

        const transfer = await tx.stockTransfer.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            transferNumber: generateRecordCode('TRF'),
            fromWarehouseId: fromWh.id,
            toWarehouseId: toWh.id,
            fromBranchId: fromWh.branchId,
            toBranchId: toWh.branchId,
            status: StockTransferStatus.DRAFT,
            notes: dto.notes?.trim() ?? null,
            createdByUserId: actor.userId,
          },
        });

        for (const item of dto.items) {
          const prod = await tx.product.findFirst({
            where: { id: item.productId, companyId: dto.companyId, deletedAt: null },
          });
          if (!prod || prod.itemType === ProductItemType.SERVICE || !prod.trackInventory) {
            throw new BadRequestException('Transfer items must be active stocked products');
          }

          await tx.stockTransferItem.create({
            data: {
              companyId: dto.companyId,
              transferId: transfer.id,
              productId: item.productId,
              variantId: item.variantId ?? null,
              lotId: item.lotId ?? null,
              quantity: item.quantity,
              unitCost: Number(prod.costPrice),
              serialNumbers: item.serialNumbers ?? [],
            },
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: fromWh.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'INVENTORY_TRANSFER_CREATED',
            resourceType: 'stock_transfer',
            resourceId: transfer.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return tx.stockTransfer.findUnique({
          where: { id: transfer.id },
          include: { items: true, fromWarehouse: true, toWarehouse: true },
        });
      },
    );
  }

  async dispatchTransfer(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    transferId: string,
    dto: TransferActionDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, tenantId },
        include: { items: true },
      });
      if (!transfer) throw new NotFoundException('Stock transfer was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_TRANSFER_MANAGE, {
        companyId: transfer.companyId,
        branchId: transfer.fromBranchId,
      });

      if (transfer.status !== StockTransferStatus.DRAFT) {
        throw new BadRequestException(`Cannot dispatch transfer in status ${transfer.status}`);
      }

      const events: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      const baseIdem = dto.idempotencyKey?.trim() || `TRF-DISP:${transfer.id}`;
      for (const item of transfer.items) {
        const res = await this.stockLedgerService.applyStockMovement(tx, {
          tenantId,
          companyId: transfer.companyId,
          warehouseId: transfer.fromWarehouseId,
          productId: item.productId,
          variantId: item.variantId,
          lotId: item.lotId,
          movementType: StockMovementType.TRANSFER_OUT,
          quantityDelta: -Number(item.quantity),
          serialNumbers: item.serialNumbers,
          referenceType: 'STOCK_TRANSFER',
          referenceId: transfer.transferNumber,
          idempotencyKey: `${baseIdem}:ITEM:${item.id}`,
          performedByUserId: actor.userId,
          correlationId: meta.requestId,
        });

        await tx.stockTransferItem.update({
          where: { id: item.id },
          data: {
            unitCost: Number(res.movement.unitCost),
            ...(res.movement.lotId ? { lotId: res.movement.lotId } : {}),
          },
        });
        events.push(...res.committedEvents);
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: StockTransferStatus.IN_TRANSIT,
          dispatchedByUserId: actor.userId,
          dispatchedAt: new Date(),
        },
        include: { items: true, fromWarehouse: true, toWarehouse: true },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: transfer.companyId,
          branchId: transfer.fromBranchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'INVENTORY_TRANSFER_DISPATCHED',
          resourceType: 'stock_transfer',
          resourceId: transfer.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { updated, events };
    });

    await this.dispatchAll(result.events);
    return result.updated;
  }

  async receiveTransfer(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    transferId: string,
    dto: TransferActionDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { id: transferId, tenantId },
        include: { items: { include: { lot: true } } },
      });
      if (!transfer) throw new NotFoundException('Stock transfer was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_TRANSFER_MANAGE, {
        companyId: transfer.companyId,
        branchId: transfer.toBranchId,
      });

      if (transfer.status !== StockTransferStatus.IN_TRANSIT) {
        throw new BadRequestException(`Cannot receive transfer in status ${transfer.status}`);
      }

      const events: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      const baseIdem = dto.idempotencyKey?.trim() || `TRF-RECV:${transfer.id}`;
      for (const item of transfer.items) {
        const res = await this.stockLedgerService.applyStockMovement(tx, {
          tenantId,
          companyId: transfer.companyId,
          warehouseId: transfer.toWarehouseId,
          productId: item.productId,
          variantId: item.variantId,
          lotNumber: item.lot?.lotNumber ?? null,
          expiryDate: item.lot?.expiryDate ?? null,
          movementType: StockMovementType.TRANSFER_IN,
          quantityDelta: Number(item.quantity),
          unitCost: Number(item.unitCost),
          serialNumbers: item.serialNumbers,
          referenceType: 'STOCK_TRANSFER',
          referenceId: transfer.transferNumber,
          idempotencyKey: `${baseIdem}:ITEM:${item.id}`,
          performedByUserId: actor.userId,
          correlationId: meta.requestId,
        });
        events.push(...res.committedEvents);
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: StockTransferStatus.RECEIVED,
          receivedByUserId: actor.userId,
          receivedAt: new Date(),
        },
        include: { items: true, fromWarehouse: true, toWarehouse: true },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: transfer.companyId,
          branchId: transfer.toBranchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'INVENTORY_TRANSFER_RECEIVED',
          resourceType: 'stock_transfer',
          resourceId: transfer.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { updated, events };
    });

    await this.dispatchAll(result.events);
    return result.updated;
  }

  // ==================== ADJUSTMENTS, STOCK COUNTS & CUSTOMER RETURNS ====================

  async listAdjustments(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; branchId?: string },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.stockAdjustment.findMany({
          where: { tenantId, ...locationFilter },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            createdBy: { select: { id: true, displayName: true } },
            items: { include: { product: { select: { id: true, sku: true, name: true } } } },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createAdjustment(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateStockAdjustmentDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `ADJ:${crypto.randomUUID()}`;

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
        });
        if (!warehouse) throw new NotFoundException('Warehouse was not found');

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_STOCK_ADJUST, {
          companyId: dto.companyId,
          branchId: warehouse.branchId,
        });

        const dup = await tx.stockAdjustment.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) {
          throw new ConflictException(`Duplicate stock adjustment prevented for '${idemKey}'`);
        }

        const adjustmentNumber = generateRecordCode('ADJ');
        const adjustment = await tx.stockAdjustment.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            adjustmentNumber,
            warehouseId: warehouse.id,
            reason: dto.reason,
            notes: dto.notes?.trim() ?? null,
            idempotencyKey: idemKey,
            createdByUserId: actor.userId,
          },
        });

        const events: Array<{
          id: string;
          tenantId: string;
          companyId: string;
          eventName: string;
          aggregateType: string;
          aggregateId: string;
        }> = [];

        for (let idx = 0; idx < dto.items.length; idx++) {
          const item = dto.items[idx]!;
          const movementType =
            dto.reason === 'OPENING_BALANCE' && item.quantityDelta > 0
              ? StockMovementType.OPENING_STOCK
              : item.quantityDelta > 0
                ? StockMovementType.ADJUSTMENT_IN
                : StockMovementType.ADJUSTMENT_OUT;

          const ledgerRes = await this.stockLedgerService.applyStockMovement(tx, {
            tenantId,
            companyId: dto.companyId,
            warehouseId: warehouse.id,
            productId: item.productId,
            variantId: item.variantId ?? null,
            lotId: item.lotId ?? null,
            lotNumber: item.lotNumber ?? null,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
            movementType,
            quantityDelta: item.quantityDelta,
            unitCost: item.unitCost,
            serialNumbers: item.serialNumbers,
            referenceType: 'STOCK_ADJUSTMENT',
            referenceId: adjustmentNumber,
            idempotencyKey: `${idemKey}:LINE:${idx}`,
            notes: dto.notes ?? dto.reason,
            performedByUserId: actor.userId,
            correlationId: meta.requestId,
          });

          await tx.stockAdjustmentItem.create({
            data: {
              companyId: dto.companyId,
              adjustmentId: adjustment.id,
              productId: item.productId,
              variantId: item.variantId ?? null,
              lotId: ledgerRes.movement.lotId,
              quantityDelta: item.quantityDelta,
              unitCost: Number(ledgerRes.movement.unitCost),
              serialNumbers: item.serialNumbers ?? [],
            },
          });
          events.push(...ledgerRes.committedEvents);
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'INVENTORY_STOCK_ADJUSTED',
            resourceType: 'stock_adjustment',
            resourceId: adjustment.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { adjustmentNumber, reason: dto.reason },
          },
          tx,
        );

        const full = await tx.stockAdjustment.findUnique({
          where: { id: adjustment.id },
          include: { items: true, warehouse: true },
        });
        return { adjustment: full, events };
      },
    );

    await this.dispatchAll(result.events);
    return result.adjustment;
  }

  async listCounts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; branchId?: string },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.stockCount.findMany({
          where: { tenantId, ...locationFilter },
          include: {
            warehouse: { select: { id: true, code: true, name: true } },
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true } },
                variant: { select: { id: true, sku: true, name: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
    );
  }

  async createCount(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateStockCountDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
        });
        if (!warehouse) throw new NotFoundException('Warehouse was not found');

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_COUNT_MANAGE, {
          companyId: dto.companyId,
          branchId: warehouse.branchId,
        });

        const balances = await tx.stockBalance.findMany({
          where: {
            warehouseId: warehouse.id,
            companyId: dto.companyId,
            ...(dto.productIds?.length ? { productId: { in: dto.productIds } } : {}),
          },
        });

        const count = await tx.stockCount.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            countNumber: generateRecordCode('CNT'),
            warehouseId: warehouse.id,
            status: StockCountStatus.IN_PROGRESS,
            startedAt: new Date(),
            notes: dto.notes?.trim() ?? null,
            createdByUserId: actor.userId,
          },
        });

        for (const bal of balances) {
          const exp = Number(bal.quantityOnHand);
          await tx.stockCountItem.create({
            data: {
              companyId: dto.companyId,
              stockCountId: count.id,
              productId: bal.productId,
              variantId: bal.variantId,
              expectedQuantity: exp,
              countedQuantity: exp,
              varianceQuantity: 0,
            },
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'INVENTORY_COUNT_CREATED',
            resourceType: 'stock_count',
            resourceId: count.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return tx.stockCount.findUnique({
          where: { id: count.id },
          include: {
            warehouse: true,
            items: { include: { product: { select: { id: true, sku: true, name: true } } } },
          },
        });
      },
    );
  }

  async updateCountLines(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    countId: string,
    dto: UpdateStockCountLinesDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const count = await tx.stockCount.findFirst({
        where: { id: countId, tenantId },
        include: { items: true },
      });
      if (!count) throw new NotFoundException('Stock count was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_COUNT_MANAGE, {
        companyId: count.companyId,
        branchId: count.branchId,
      });

      if (count.status === StockCountStatus.POSTED || count.status === StockCountStatus.CANCELLED) {
        throw new BadRequestException(`Cannot edit count in status ${count.status}`);
      }

      for (const lineInput of dto.items) {
        const line = count.items.find((i) => i.id === lineInput.itemId);
        if (!line) throw new NotFoundException(`Stock count line ${lineInput.itemId} not found`);

        const variance = Number(
          (lineInput.countedQuantity - Number(line.expectedQuantity)).toFixed(3),
        );
        await tx.stockCountItem.update({
          where: { id: line.id },
          data: {
            countedQuantity: lineInput.countedQuantity,
            varianceQuantity: variance,
          },
        });
      }

      return tx.stockCount.findUnique({
        where: { id: count.id },
        include: {
          warehouse: true,
          items: { include: { product: { select: { id: true, sku: true, name: true } } } },
        },
      });
    });
  }

  async postCount(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    countId: string,
    dto: TransferActionDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const count = await tx.stockCount.findFirst({
        where: { id: countId, tenantId },
        include: { items: true },
      });
      if (!count) throw new NotFoundException('Stock count was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_COUNT_MANAGE, {
        companyId: count.companyId,
        branchId: count.branchId,
      });

      if (count.status === StockCountStatus.POSTED) {
        throw new ConflictException('Stock count has already been posted');
      }

      const events: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      const baseIdem = dto.idempotencyKey?.trim() || `CNT-POST:${count.id}`;
      for (const item of count.items) {
        const variance = Number(item.varianceQuantity);
        if (variance === 0) continue;

        const ledgerRes = await this.stockLedgerService.applyStockMovement(tx, {
          tenantId,
          companyId: count.companyId,
          warehouseId: count.warehouseId,
          productId: item.productId,
          variantId: item.variantId,
          lotId: item.lotId,
          lotNumber: variance > 0 ? `CNT-${count.countNumber}` : undefined,
          movementType: StockMovementType.COUNT_VARIANCE,
          quantityDelta: variance,
          referenceType: 'STOCK_COUNT',
          referenceId: count.countNumber,
          idempotencyKey: `${baseIdem}:LINE:${item.id}`,
          performedByUserId: actor.userId,
          correlationId: meta.requestId,
        });
        events.push(...ledgerRes.committedEvents);
      }

      const posted = await tx.stockCount.update({
        where: { id: count.id },
        data: {
          status: StockCountStatus.POSTED,
          postedAt: new Date(),
          postedByUserId: actor.userId,
        },
        include: { warehouse: true, items: true },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: count.companyId,
          branchId: count.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'INVENTORY_COUNT_POSTED',
          resourceType: 'stock_count',
          resourceId: count.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { posted, events };
    });

    await this.dispatchAll(result.events);
    return result.posted;
  }

  async createCustomerReturn(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCustomerReturnDto,
    meta: RequestClientMeta,
  ) {
    const baseIdem = dto.idempotencyKey?.trim() || `CUST-RET:${dto.referenceId}:${crypto.randomUUID()}`;

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const warehouse = await tx.warehouse.findFirst({
          where: { id: dto.warehouseId, companyId: dto.companyId, tenantId, deletedAt: null },
        });
        if (!warehouse) throw new NotFoundException('Warehouse was not found');

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_STOCK_ADJUST, {
          companyId: dto.companyId,
          branchId: warehouse.branchId,
        });

        const movements = [];
        const events: Array<{
          id: string;
          tenantId: string;
          companyId: string;
          eventName: string;
          aggregateType: string;
          aggregateId: string;
        }> = [];

        for (let idx = 0; idx < dto.items.length; idx++) {
          const item = dto.items[idx]!;
          const res = await this.stockLedgerService.applyStockMovement(tx, {
            tenantId,
            companyId: dto.companyId,
            warehouseId: warehouse.id,
            productId: item.productId,
            variantId: item.variantId ?? null,
            lotNumber: item.lotNumber ?? null,
            expiryDate: item.expiryDate ? new Date(item.expiryDate) : null,
            movementType: StockMovementType.SALE_RETURN,
            quantityDelta: item.quantity,
            unitCost: item.unitCost,
            serialNumbers: item.serialNumbers,
            referenceType: 'CUSTOMER_RETURN',
            referenceId: dto.referenceId,
            idempotencyKey: `${baseIdem}:LINE:${idx}`,
            notes: dto.notes ?? undefined,
            performedByUserId: actor.userId,
            correlationId: meta.requestId,
          });
          movements.push(res.movement);
          events.push(...res.committedEvents);
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: warehouse.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'INVENTORY_CUSTOMER_RETURN_POSTED',
            resourceType: 'stock_movement',
            resourceId: movements[0]?.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { referenceId: dto.referenceId, lineCount: movements.length },
          },
          tx,
        );

        return { referenceId: dto.referenceId, movements, events };
      },
    );

    await this.dispatchAll(result.events);
    return { referenceId: result.referenceId, movements: result.movements };
  }

  // ==================== ALERTS, REPORTS & DOMAIN EVENTS ====================

  async listLowStockAlerts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: LowStockAlertQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_STOCK_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      (tx) =>
        tx.lowStockAlert.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.status ? { status: query.status } : {}),
          },
          include: {
            warehouse: { select: { id: true, code: true, name: true, branchId: true } },
            product: { select: { id: true, sku: true, name: true, reorderQuantity: true } },
            variant: { select: { id: true, sku: true, name: true } },
          },
          orderBy: { updatedAt: 'desc' },
        }),
    );
  }

  async acknowledgeAlert(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    alertId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const alert = await tx.lowStockAlert.findFirst({ where: { id: alertId, tenantId } });
      if (!alert) throw new NotFoundException('Low-stock alert was not found');

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.INVENTORY_STOCK_ADJUST, {
        companyId: alert.companyId,
        branchId: alert.branchId,
      });

      const updated = await tx.lowStockAlert.update({
        where: { id: alertId },
        data: {
          status: LowStockAlertStatus.ACKNOWLEDGED,
          acknowledgedByUserId: actor.userId,
          acknowledgedAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: alert.companyId,
          branchId: alert.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'INVENTORY_ALERT_ACKNOWLEDGED',
          resourceType: 'low_stock_alert',
          resourceId: alert.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return updated;
    });
  }

  async getInventorySummaryReport(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; branchId?: string },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_REPORTS_READ,
      query.companyId,
      query.branchId,
    );

    const companyFilter = locationFilter.companyId ? { companyId: locationFilter.companyId } : {};

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [balances, alerts, openTransfers, movements] = await Promise.all([
          tx.stockBalance.findMany({
            where: {
              tenantId,
              ...companyFilter,
              warehouse: {
                deletedAt: null,
                ...(locationFilter.branchId ? { branchId: locationFilter.branchId } : {}),
              },
            },
            include: {
              warehouse: { select: { id: true, code: true, name: true, branchId: true } },
              product: { select: { id: true, sku: true, name: true, reorderLevel: true } },
            },
          }),
          tx.lowStockAlert.count({
            where: {
              tenantId,
              ...locationFilter,
              status: { in: [LowStockAlertStatus.OPEN, LowStockAlertStatus.ACKNOWLEDGED] },
            },
          }),
          tx.stockTransfer.count({
            where: {
              tenantId,
              ...companyFilter,
              status: StockTransferStatus.IN_TRANSIT,
            },
          }),
          tx.stockMovement.findMany({
            where: { tenantId, ...locationFilter },
            orderBy: { occurredAt: 'desc' },
            take: 100,
            select: { movementType: true, quantityDelta: true, totalCost: true },
          }),
        ]);

        let totalUnitsOnHand = 0;
        let totalUnitsReserved = 0;
        let totalUnitsIncoming = 0;
        let totalValuation = 0;
        const warehouseBreakdownMap = new Map<
          string,
          { warehouseId: string; code: string; name: string; skuCount: number; onHand: number; valuation: number }
        >();

        for (const bal of balances) {
          const onHand = Number(bal.quantityOnHand);
          const reserved = Number(bal.quantityReserved);
          const incoming = Number(bal.quantityIncoming);
          const val = onHand * Number(bal.averageCost);
          totalUnitsOnHand += onHand;
          totalUnitsReserved += reserved;
          totalUnitsIncoming += incoming;
          totalValuation += val;

          const whRow = warehouseBreakdownMap.get(bal.warehouse.id) ?? {
            warehouseId: bal.warehouse.id,
            code: bal.warehouse.code,
            name: bal.warehouse.name,
            skuCount: 0,
            onHand: 0,
            valuation: 0,
          };
          whRow.skuCount++;
          whRow.onHand = Number((whRow.onHand + onHand).toFixed(3));
          whRow.valuation = Number((whRow.valuation + val).toFixed(2));
          warehouseBreakdownMap.set(bal.warehouse.id, whRow);
        }

        const movementTypeTotals: Record<string, { count: number; totalCost: number }> = {};
        for (const mov of movements) {
          const entry = movementTypeTotals[mov.movementType] ?? { count: 0, totalCost: 0 };
          entry.count++;
          entry.totalCost = Number((entry.totalCost + Number(mov.totalCost)).toFixed(2));
          movementTypeTotals[mov.movementType] = entry;
        }

        return {
          totals: {
            distinctStockRecords: balances.length,
            totalUnitsOnHand: Number(totalUnitsOnHand.toFixed(3)),
            totalUnitsReserved: Number(totalUnitsReserved.toFixed(3)),
            totalUnitsAvailable: Number((totalUnitsOnHand - totalUnitsReserved).toFixed(3)),
            totalUnitsIncoming: Number(totalUnitsIncoming.toFixed(3)),
            totalInventoryValuation: Number(totalValuation.toFixed(2)),
            activeLowStockAlerts: alerts,
            inTransitTransfers: openTransfers,
          },
          warehouseBreakdown: Array.from(warehouseBreakdownMap.values()),
          recentMovementSummary: movementTypeTotals,
        };
      },
    );
  }

  async listDomainEvents(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: DomainEventQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 30;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.INVENTORY_REPORTS_READ,
      query.companyId,
    );

    const where: Prisma.DomainEventWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.eventName ? { eventName: query.eventName } : {}),
      ...(query.aggregateType ? { aggregateType: query.aggregateType } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.domainEvent.findMany({
            where,
            skip,
            take: limit,
            orderBy: { occurredAt: 'desc' },
          }),
          tx.domainEvent.count({ where }),
        ]);

        return {
          items,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      },
    );
  }
}
