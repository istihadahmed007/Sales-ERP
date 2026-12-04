import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  LowStockAlertStatus,
  Prisma,
  ProductItemType,
  SerialStatus,
  StockMovementType,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES } from '@salesflow/shared';
import { DomainEventsService } from '../../domain-events/domain-events.service';

export interface ApplyStockMovementInput {
  tenantId: string;
  companyId: string;
  warehouseId: string;
  productId: string;
  variantId?: string | null;
  lotId?: string | null;
  lotNumber?: string | null;
  expiryDate?: Date | null;
  manufacturedAt?: Date | null;
  movementType: StockMovementType;
  quantityDelta: number;
  unitCost?: number;
  serialNumbers?: string[];
  consumeReserved?: boolean;
  referenceType: string;
  referenceId?: string | null;
  idempotencyKey: string;
  notes?: string | null;
  performedByUserId: string;
  correlationId?: string;
}

export function computeMovingAverageCost(
  beforeOnHand: number,
  previousAvgCost: number,
  addedQty: number,
  unitCost: number,
): number {
  const afterQty = beforeOnHand + addedQty;
  if (beforeOnHand <= 0) {
    return Number(unitCost.toFixed(4));
  }
  if (afterQty <= 0) {
    return Number(previousAvgCost.toFixed(4));
  }
  return Number((((beforeOnHand * previousAvgCost) + addedQty * unitCost) / afterQty).toFixed(4));
}

@Injectable()
export class StockLedgerService {
  constructor(private readonly domainEventsService: DomainEventsService) {}

  /**
   * Atomically validates overselling/lot/serial/idempotency constraints, updates StockBalance
   * with optimistic concurrency version checking, records an immutable StockMovement ledger row,
   * syncs LowStockAlert state, and emits transactional DomainEvents.
   */
  async applyStockMovement(tx: Prisma.TransactionClient, input: ApplyStockMovementInput) {
    if (!Number.isFinite(input.quantityDelta) || input.quantityDelta === 0) {
      throw new BadRequestException('Stock movement quantityDelta cannot be zero');
    }

    const existingIdem = await tx.stockMovement.findUnique({
      where: {
        companyId_idempotencyKey: {
          companyId: input.companyId,
          idempotencyKey: input.idempotencyKey,
        },
      },
    });
    if (existingIdem) {
      throw new ConflictException(
        `Duplicate stock movement prevented for idempotencyKey '${input.idempotencyKey}'`,
      );
    }

    const [warehouse, product] = await Promise.all([
      tx.warehouse.findFirst({
        where: {
          id: input.warehouseId,
          companyId: input.companyId,
          tenantId: input.tenantId,
          deletedAt: null,
          isActive: true,
        },
      }),
      tx.product.findFirst({
        where: {
          id: input.productId,
          companyId: input.companyId,
          tenantId: input.tenantId,
          deletedAt: null,
        },
      }),
    ]);

    if (!warehouse) {
      throw new NotFoundException('Active warehouse was not found in this company');
    }
    if (!product) {
      throw new NotFoundException('Product was not found in this company');
    }
    if (product.itemType === ProductItemType.SERVICE || !product.trackInventory) {
      throw new BadRequestException(
        `Product '${product.sku}' is configured as a non-stocked or service item`,
      );
    }

    let variant: { id: string; sku: string; costPrice: unknown; reorderLevel: unknown } | null = null;
    if (input.variantId) {
      variant = await tx.productVariant.findFirst({
        where: {
          id: input.variantId,
          productId: product.id,
          companyId: input.companyId,
          deletedAt: null,
        },
        select: { id: true, sku: true, costPrice: true, reorderLevel: true },
      });
      if (!variant) {
        throw new BadRequestException('Selected product variant does not belong to this product');
      }
    }

    const variantKey = variant?.id ?? 'DEFAULT';
    const isInbound = input.quantityDelta > 0;
    const absQty = Number(Math.abs(input.quantityDelta).toFixed(3));
    const displaySku = variant?.sku ?? product.sku;

    let balance = await tx.stockBalance.findUnique({
      where: {
        warehouseId_productId_variantKey: {
          warehouseId: warehouse.id,
          productId: product.id,
          variantKey,
        },
      },
    });

    if (!balance) {
      balance = await tx.stockBalance.create({
        data: {
          tenantId: input.tenantId,
          companyId: input.companyId,
          warehouseId: warehouse.id,
          productId: product.id,
          variantId: variant?.id ?? null,
          variantKey,
          quantityOnHand: 0,
          quantityReserved: 0,
          quantityIncoming: 0,
          averageCost: Number(variant?.costPrice ?? product.costPrice),
        },
      });
    }

    const beforeOnHand = Number(balance.quantityOnHand);
    const beforeReserved = Number(balance.quantityReserved);
    const beforeAvailable = Number((beforeOnHand - beforeReserved).toFixed(3));
    const afterOnHand = Number((beforeOnHand + input.quantityDelta).toFixed(3));
    const nextReserved = input.consumeReserved
      ? Number((beforeReserved - absQty).toFixed(3))
      : beforeReserved;

    if (!isInbound) {
      if (input.consumeReserved) {
        if (beforeReserved < absQty) {
          throw new BadRequestException(`Reserved balance insufficient for '${displaySku}'`);
        }
        if (!product.allowNegativeStock && beforeOnHand < absQty) {
          throw new BadRequestException(
            `Insufficient on-hand stock for '${displaySku}' in '${warehouse.code}'`,
          );
        }
      } else if (!product.allowNegativeStock && beforeAvailable < absQty) {
        throw new BadRequestException(
          `Insufficient available stock for '${displaySku}' in '${warehouse.code}' (available: ${beforeAvailable}, requested: ${absQty})`,
        );
      }
    }

    const prevAvgCost = Number(balance.averageCost);
    const fallbackCost = Number(variant?.costPrice ?? product.costPrice);
    const effectiveUnitCost = isInbound
      ? Number((input.unitCost ?? (prevAvgCost > 0 ? prevAvgCost : fallbackCost)).toFixed(4))
      : Number((prevAvgCost > 0 ? prevAvgCost : fallbackCost).toFixed(4));

    const nextAvgCost =
      isInbound && input.unitCost !== undefined
        ? computeMovingAverageCost(beforeOnHand, prevAvgCost, absQty, effectiveUnitCost)
        : prevAvgCost;

    // Resolve and update Lot tracking if enabled
    let resolvedLotId: string | null = input.lotId ?? null;
    if (product.trackLots) {
      if (isInbound) {
        const lotNo = input.lotNumber?.trim();
        let lot = resolvedLotId
          ? await tx.inventoryLot.findFirst({
              where: { id: resolvedLotId, warehouseId: warehouse.id, companyId: input.companyId },
            })
          : lotNo
            ? await tx.inventoryLot.findUnique({
                where: {
                  warehouseId_productId_variantKey_lotNumber: {
                    warehouseId: warehouse.id,
                    productId: product.id,
                    variantKey,
                    lotNumber: lotNo,
                  },
                },
              })
            : null;

        if (!lot) {
          if (!lotNo) {
            throw new BadRequestException(
              `Lot number is required for lot-tracked item '${displaySku}'`,
            );
          }
          lot = await tx.inventoryLot.create({
            data: {
              tenantId: input.tenantId,
              companyId: input.companyId,
              warehouseId: warehouse.id,
              productId: product.id,
              variantId: variant?.id ?? null,
              variantKey,
              lotNumber: lotNo,
              expiryDate: input.expiryDate ?? null,
              manufacturedAt: input.manufacturedAt ?? null,
              quantityOnHand: absQty,
              quantityReserved: 0,
              unitCost: effectiveUnitCost,
            },
          });
        } else {
          await tx.inventoryLot.update({
            where: { id: lot.id },
            data: {
              quantityOnHand: Number((Number(lot.quantityOnHand) + absQty).toFixed(3)),
              ...(input.expiryDate ? { expiryDate: input.expiryDate } : {}),
            },
          });
        }
        resolvedLotId = lot.id;
      } else {
        const lot = resolvedLotId
          ? await tx.inventoryLot.findFirst({
              where: { id: resolvedLotId, warehouseId: warehouse.id, companyId: input.companyId },
            })
          : input.lotNumber?.trim()
            ? await tx.inventoryLot.findUnique({
                where: {
                  warehouseId_productId_variantKey_lotNumber: {
                    warehouseId: warehouse.id,
                    productId: product.id,
                    variantKey,
                    lotNumber: input.lotNumber.trim(),
                  },
                },
              })
            : await tx.inventoryLot.findFirst({
                where: {
                  warehouseId: warehouse.id,
                  productId: product.id,
                  variantKey,
                },
                orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
              });

        if (!lot) {
          throw new BadRequestException(
            `No tracked inventory lot found for '${displaySku}' in '${warehouse.code}'`,
          );
        }
        const lotAvailable = Number(lot.quantityOnHand) - Number(lot.quantityReserved);
        if (!product.allowNegativeStock && lotAvailable < absQty) {
          throw new BadRequestException(
            `Lot '${lot.lotNumber}' has insufficient available quantity (${lotAvailable} < ${absQty})`,
          );
        }

        await tx.inventoryLot.update({
          where: { id: lot.id },
          data: {
            quantityOnHand: Number((Number(lot.quantityOnHand) - absQty).toFixed(3)),
          },
        });
        resolvedLotId = lot.id;
      }
    }

    // Resolve and update Serial tracking if enabled
    const normalizedSerials = (input.serialNumbers ?? []).map((s) => s.trim()).filter(Boolean);
    if (product.trackSerials) {
      if (!Number.isInteger(absQty)) {
        throw new BadRequestException('Serial-tracked products require integer quantities');
      }
      if (normalizedSerials.length !== absQty) {
        throw new BadRequestException(
          `Expected exactly ${absQty} unique serial number(s) for '${displaySku}', received ${normalizedSerials.length}`,
        );
      }
      if (new Set(normalizedSerials).size !== normalizedSerials.length) {
        throw new BadRequestException('Duplicate serial numbers in single movement are not allowed');
      }

      if (isInbound) {
        for (const serial of normalizedSerials) {
          const existingSerial = await tx.inventorySerial.findUnique({
            where: {
              companyId_productId_serialNumber: {
                companyId: input.companyId,
                productId: product.id,
                serialNumber: serial,
              },
            },
          });

          if (existingSerial) {
            const allowedReentry =
              (input.movementType === StockMovementType.TRANSFER_IN &&
                existingSerial.status === SerialStatus.IN_TRANSIT) ||
              (input.movementType === StockMovementType.SALE_RETURN &&
                existingSerial.status === SerialStatus.SOLD);

            if (!allowedReentry) {
              throw new ConflictException(
                `Serial '${serial}' already exists with status ${existingSerial.status}`,
              );
            }

            await tx.inventorySerial.update({
              where: { id: existingSerial.id },
              data: {
                status: SerialStatus.IN_STOCK,
                currentWarehouseId: warehouse.id,
                ...(resolvedLotId ? { lotId: resolvedLotId } : {}),
              },
            });
          } else {
            await tx.inventorySerial.create({
              data: {
                tenantId: input.tenantId,
                companyId: input.companyId,
                productId: product.id,
                variantId: variant?.id ?? null,
                variantKey,
                serialNumber: serial,
                lotId: resolvedLotId,
                currentWarehouseId: warehouse.id,
                status: SerialStatus.IN_STOCK,
                unitCost: effectiveUnitCost,
              },
            });
          }
        }
      } else {
        const nextStatus =
          input.movementType === StockMovementType.TRANSFER_OUT
            ? SerialStatus.IN_TRANSIT
            : input.movementType === StockMovementType.SUPPLIER_RETURN
              ? SerialStatus.RETURNED_SUPPLIER
              : input.movementType === StockMovementType.ADJUSTMENT_OUT
                ? SerialStatus.SCRAPPED
                : SerialStatus.SOLD;

        for (const serial of normalizedSerials) {
          const rec = await tx.inventorySerial.findUnique({
            where: {
              companyId_productId_serialNumber: {
                companyId: input.companyId,
                productId: product.id,
                serialNumber: serial,
              },
            },
          });

          if (!rec || rec.currentWarehouseId !== warehouse.id || rec.status !== SerialStatus.IN_STOCK) {
            throw new BadRequestException(
              `Serial '${serial}' is not currently IN_STOCK at warehouse '${warehouse.code}'`,
            );
          }

          await tx.inventorySerial.update({
            where: { id: rec.id },
            data: {
              status: nextStatus,
              currentWarehouseId: nextStatus === SerialStatus.IN_TRANSIT ? warehouse.id : null,
            },
          });
        }
      }
    }

    // Optimistic version-checked update prevents lost updates under concurrent load
    const updateResult = await tx.stockBalance.updateMany({
      where: {
        id: balance.id,
        version: balance.version,
      },
      data: {
        quantityOnHand: afterOnHand,
        quantityReserved: nextReserved,
        averageCost: nextAvgCost,
        lastMovementAt: new Date(),
        version: { increment: 1 },
      },
    });
    if (updateResult.count === 0) {
      throw new ConflictException('Concurrent inventory update detected; retry transaction');
    }

    const totalCost = Number((absQty * effectiveUnitCost).toFixed(4));

    const movement = await tx.stockMovement.create({
      data: {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: warehouse.branchId ?? null,
        warehouseId: warehouse.id,
        productId: product.id,
        variantId: variant?.id ?? null,
        lotId: resolvedLotId,
        movementType: input.movementType,
        quantityDelta: input.quantityDelta,
        beforeOnHand,
        afterOnHand,
        unitCost: effectiveUnitCost,
        totalCost,
        serialNumbers: normalizedSerials,
        referenceType: input.referenceType,
        referenceId: input.referenceId ?? null,
        idempotencyKey: input.idempotencyKey,
        notes: input.notes ?? null,
        performedByUserId: input.performedByUserId,
      },
    });

    const reorderLevel =
      variant && Number(variant.reorderLevel) > 0
        ? Number(variant.reorderLevel)
        : Number(product.reorderLevel);
    const nextAvailable = Number((afterOnHand - nextReserved).toFixed(3));
    const committedEvents: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    const alertChangedEvent = await this.syncLowStockAlert(tx, {
      tenantId: input.tenantId,
      companyId: input.companyId,
      branchId: warehouse.branchId ?? null,
      warehouseId: warehouse.id,
      productId: product.id,
      variantId: variant?.id ?? null,
      variantKey,
      sku: displaySku,
      currentAvailable: nextAvailable,
      reorderLevel,
      correlationId: input.correlationId,
    });
    if (alertChangedEvent) committedEvents.push(alertChangedEvent);

    const movementEventName = this.mapMovementToEventName(input.movementType);
    if (movementEventName) {
      const movEvt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId: input.tenantId,
        companyId: input.companyId,
        branchId: warehouse.branchId ?? null,
        aggregateType: 'STOCK_MOVEMENT',
        aggregateId: movement.id,
        eventName: movementEventName,
        correlationId: input.correlationId,
        idempotencyKey: `EVT:MOV:${movement.id}`,
        payload: {
          movementId: movement.id,
          movementType: movement.movementType,
          warehouseId: warehouse.id,
          warehouseCode: warehouse.code,
          productId: product.id,
          variantId: variant?.id ?? null,
          sku: displaySku,
          quantityDelta: input.quantityDelta,
          unitCost: effectiveUnitCost,
          totalCost,
          valuationDelta: Number((input.quantityDelta * effectiveUnitCost).toFixed(4)),
          referenceType: input.referenceType,
          referenceId: input.referenceId ?? null,
        },
      });
      committedEvents.push(movEvt);
    }

    return {
      movement,
      balance: {
        id: balance.id,
        warehouseId: warehouse.id,
        productId: product.id,
        variantId: variant?.id ?? null,
        quantityOnHand: afterOnHand,
        quantityReserved: nextReserved,
        quantityAvailable: nextAvailable,
        averageCost: nextAvgCost,
      },
      committedEvents,
    };
  }

  async syncLowStockAlert(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      branchId: string | null;
      warehouseId: string;
      productId: string;
      variantId: string | null;
      variantKey: string;
      sku: string;
      currentAvailable: number;
      reorderLevel: number;
      correlationId?: string;
    },
  ) {
    if (params.reorderLevel <= 0) {
      return null;
    }

    const existing = await tx.lowStockAlert.findUnique({
      where: {
        warehouseId_productId_variantKey: {
          warehouseId: params.warehouseId,
          productId: params.productId,
          variantKey: params.variantKey,
        },
      },
    });

    if (params.currentAvailable <= params.reorderLevel) {
      const wasOpen = existing && existing.status !== LowStockAlertStatus.RESOLVED;
      const alert = await tx.lowStockAlert.upsert({
        where: {
          warehouseId_productId_variantKey: {
            warehouseId: params.warehouseId,
            productId: params.productId,
            variantKey: params.variantKey,
          },
        },
        update: {
          currentAvailable: params.currentAvailable,
          reorderLevel: params.reorderLevel,
          status:
            existing?.status === LowStockAlertStatus.ACKNOWLEDGED
              ? LowStockAlertStatus.ACKNOWLEDGED
              : LowStockAlertStatus.OPEN,
          resolvedAt: null,
        },
        create: {
          tenantId: params.tenantId,
          companyId: params.companyId,
          branchId: params.branchId,
          warehouseId: params.warehouseId,
          productId: params.productId,
          variantId: params.variantId,
          variantKey: params.variantKey,
          currentAvailable: params.currentAvailable,
          reorderLevel: params.reorderLevel,
          status: LowStockAlertStatus.OPEN,
        },
      });

      if (!wasOpen) {
        return this.domainEventsService.recordInTransaction(tx, {
          tenantId: params.tenantId,
          companyId: params.companyId,
          branchId: params.branchId,
          aggregateType: 'LOW_STOCK_ALERT',
          aggregateId: alert.id,
          eventName: DOMAIN_EVENT_NAMES.INVENTORY_LOW_STOCK_TRIGGERED,
          correlationId: params.correlationId,
          idempotencyKey: `EVT:LOW:${alert.id}:${Date.now()}`,
          payload: {
            alertId: alert.id,
            warehouseId: params.warehouseId,
            productId: params.productId,
            variantId: params.variantId,
            sku: params.sku,
            currentAvailable: params.currentAvailable,
            reorderLevel: params.reorderLevel,
          },
        });
      }
      return null;
    }

    if (existing && existing.status !== LowStockAlertStatus.RESOLVED) {
      const resolved = await tx.lowStockAlert.update({
        where: { id: existing.id },
        data: {
          currentAvailable: params.currentAvailable,
          status: LowStockAlertStatus.RESOLVED,
          resolvedAt: new Date(),
        },
      });

      return this.domainEventsService.recordInTransaction(tx, {
        tenantId: params.tenantId,
        companyId: params.companyId,
        branchId: params.branchId,
        aggregateType: 'LOW_STOCK_ALERT',
        aggregateId: resolved.id,
        eventName: DOMAIN_EVENT_NAMES.INVENTORY_LOW_STOCK_RESOLVED,
        correlationId: params.correlationId,
        idempotencyKey: `EVT:LOW_RES:${resolved.id}:${Date.now()}`,
        payload: {
          alertId: resolved.id,
          warehouseId: params.warehouseId,
          productId: params.productId,
          sku: params.sku,
          currentAvailable: params.currentAvailable,
          reorderLevel: params.reorderLevel,
        },
      });
    }

    return null;
  }

  private mapMovementToEventName(movementType: StockMovementType): string | null {
    switch (movementType) {
      case StockMovementType.OPENING_STOCK:
      case StockMovementType.PURCHASE_RECEIPT:
        return DOMAIN_EVENT_NAMES.INVENTORY_STOCK_RECEIVED;
      case StockMovementType.SALE_ISSUE:
        return DOMAIN_EVENT_NAMES.INVENTORY_STOCK_ISSUED;
      case StockMovementType.SALE_RETURN:
        return DOMAIN_EVENT_NAMES.INVENTORY_CUSTOMER_RETURN_POSTED;
      case StockMovementType.ADJUSTMENT_IN:
      case StockMovementType.ADJUSTMENT_OUT:
        return DOMAIN_EVENT_NAMES.INVENTORY_STOCK_ADJUSTED;
      case StockMovementType.TRANSFER_OUT:
        return DOMAIN_EVENT_NAMES.INVENTORY_TRANSFER_DISPATCHED;
      case StockMovementType.TRANSFER_IN:
        return DOMAIN_EVENT_NAMES.INVENTORY_TRANSFER_RECEIVED;
      case StockMovementType.COUNT_VARIANCE:
        return DOMAIN_EVENT_NAMES.INVENTORY_COUNT_POSTED;
      case StockMovementType.SUPPLIER_RETURN:
      default:
        return null;
    }
  }
}
