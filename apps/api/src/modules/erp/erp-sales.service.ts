import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type {
  DeliveryStatus,
  OrderStatus,
  PaymentMethod,
  QuoteStatus,
  StockAdjustmentType,
} from '@salesflow/shared-types';
import {
  addDaysISO,
  formatMoneyWithCurrency,
  getDueDaysForTerms,
  roundCurrency,
  todayISOInTimezone,
} from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { AutomationService } from '../automation/automation.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  aggregateProductQuantities,
  calculateDocumentTotals,
  calculateLineTotal,
  deriveInvoiceStatus,
  deriveOrderPaymentStatus,
  type StockConflict,
} from './erp-math';

interface LockedProductRow {
  id: string;
  sku: string;
  name: string;
  unit: string;
  stock_quantity: number;
  reorder_level: number;
}

export interface LineItemInput {
  productId: string;
  quantity: number;
  unitPrice?: number;
}

@Injectable()
export class ErpSalesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly automationService: AutomationService,
  ) {}

  // -------------------------------------------------------------------------
  // Products & Inventory (Atomic Stock Adjustments)
  // -------------------------------------------------------------------------
  async createProduct(
    ctx: CompanyContext,
    input: {
      sku: string;
      name: string;
      category: string;
      unit: string;
      unitPrice: number;
      cost: number;
      stockQuantity: number;
      reorderLevel: number;
      active?: boolean;
    },
  ) {
    const sku = input.sku.trim().toUpperCase();
    const name = input.name.trim();
    if (!sku || !name) {
      throw new BadRequestException('Product SKU and name are required.');
    }

    const existing = await this.prisma.product.findUnique({
      where: { companyId_sku: { companyId: ctx.companyId, sku } },
    });
    if (existing) {
      throw new ConflictException(`SKU "${sku}" already exists.`);
    }

    const qty = Math.max(0, Math.floor(Number(input.stockQuantity) || 0));

    return this.prisma.$transaction(async (tx) => {
      const product = await tx.product.create({
        data: {
          companyId: ctx.companyId,
          sku,
          name,
          category: input.category.trim() || 'General',
          unit: input.unit.trim() || 'Unit',
          unitPrice: roundCurrency(Number(input.unitPrice) || 0),
          cost: roundCurrency(Number(input.cost) || 0),
          stockQuantity: qty,
          reorderLevel: Math.max(0, Math.floor(Number(input.reorderLevel) || 0)),
          active: input.active ?? true,
        },
      });

      if (qty > 0) {
        await tx.stockAdjustment.create({
          data: {
            companyId: ctx.companyId,
            productId: product.id,
            sku: product.sku,
            productName: product.name,
            type: 'Initial',
            quantityChange: qty,
            previousQuantity: 0,
            newQuantity: qty,
            reason: 'Initial catalog opening stock',
            performedBy: ctx.userName,
          },
        });
      }

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'inventory',
          entityId: product.id,
          title: `Product added: ${product.sku}`,
          description: `${product.name} (${qty} ${product.unit} on hand).`,
          actor: ctx.userName,
        },
      });

      return product;
    });
  }

  async updateProduct(
    ctx: CompanyContext,
    productId: string,
    input: Partial<{
      sku: string;
      name: string;
      category: string;
      unit: string;
      unitPrice: number;
      cost: number;
      reorderLevel: number;
      active: boolean;
    }>,
  ) {
    const existing = await this.prisma.product.findFirst({
      where: { id: productId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Product not found.');

    const nextSku = input.sku ? input.sku.trim().toUpperCase() : existing.sku;
    if (nextSku !== existing.sku) {
      const dup = await this.prisma.product.findUnique({
        where: { companyId_sku: { companyId: ctx.companyId, sku: nextSku } },
      });
      if (dup) throw new ConflictException(`SKU "${nextSku}" already exists.`);
    }

    return this.prisma.product.update({
      where: { id: existing.id },
      data: {
        sku: nextSku,
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.category !== undefined
          ? { category: input.category.trim() }
          : {}),
        ...(input.unit !== undefined ? { unit: input.unit.trim() } : {}),
        ...(input.unitPrice !== undefined
          ? { unitPrice: roundCurrency(Number(input.unitPrice) || 0) }
          : {}),
        ...(input.cost !== undefined
          ? { cost: roundCurrency(Number(input.cost) || 0) }
          : {}),
        ...(input.reorderLevel !== undefined
          ? {
              reorderLevel: Math.max(
                0,
                Math.floor(Number(input.reorderLevel) || 0),
              ),
            }
          : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
      },
    });
  }

  async adjustStock(
    ctx: CompanyContext,
    productId: string,
    input: {
      type: StockAdjustmentType;
      quantityChange: number;
      reason: string;
      referenceId?: string | null;
    },
  ) {
    const change = Math.trunc(Number(input.quantityChange) || 0);
    if (change === 0) {
      throw new BadRequestException('Quantity change must be non-zero.');
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<LockedProductRow[]>`
        SELECT id, sku, name, unit, stock_quantity, reorder_level
        FROM "public"."products"
        WHERE id = ${productId}::uuid AND company_id = ${ctx.companyId}::uuid
        FOR UPDATE
      `;
      const product = rows[0];
      if (!product) throw new NotFoundException('Product not found.');

      const nextQty = product.stock_quantity + change;
      if (nextQty < 0) {
        throw new ConflictException(
          `Adjustment would reduce stock for ${product.sku} below 0 (available: ${product.stock_quantity}, requested change: ${change}).`,
        );
      }

      const updated = await tx.product.update({
        where: { id: product.id },
        data: {
          stockQuantity: nextQty,
          version: { increment: 1 },
        },
      });

      const adj = await tx.stockAdjustment.create({
        data: {
          companyId: ctx.companyId,
          productId: product.id,
          sku: product.sku,
          productName: product.name,
          type: input.type,
          quantityChange: change,
          previousQuantity: product.stock_quantity,
          newQuantity: nextQty,
          reason: input.reason.trim() || input.type,
          referenceId: input.referenceId ?? null,
          performedBy: ctx.userName,
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'inventory',
          entityId: product.id,
          title: `Stock adjusted: ${product.sku} (${change > 0 ? `+${change}` : change})`,
          description: `${product.name}: ${product.stock_quantity} -> ${nextQty} (${adj.reason}).`,
          actor: ctx.userName,
        },
      });

      return { updated, adj };
    });

    if (result.updated.stockQuantity <= result.updated.reorderLevel) {
      const cfg = await this.automationService.getConfig(ctx.companyId);
      if (cfg.enableLowStockAlert) {
        const today = todayISOInTimezone(ctx.timezone);
        await this.automationService
          .enqueueRuleEvent(ctx.companyId, {
            ruleKey: 'low_stock',
            dedupeKey: `low_stock:${result.updated.id}:${today}`,
            entityType: 'inventory',
            entityId: result.updated.id,
            title: `Low stock alert: ${result.updated.sku}`,
            description: `${result.updated.name} is at ${result.updated.stockQuantity} ${result.updated.unit}.`,
          })
          .catch(() => undefined);
      }
    }

    return result;
  }

  // -------------------------------------------------------------------------
  // Quotes
  // -------------------------------------------------------------------------
  private async resolveLineItems(
    companyId: string,
    lineItems: LineItemInput[],
  ) {
    if (!Array.isArray(lineItems) || lineItems.length === 0) {
      throw new BadRequestException('At least one product line item is required.');
    }
    const productIds = Array.from(new Set(lineItems.map((i) => i.productId)));
    const products = await this.prisma.product.findMany({
      where: { companyId, id: { in: productIds } },
    });
    const map = new Map(products.map((p) => [p.id, p]));

    return lineItems.map((item, idx) => {
      const product = map.get(item.productId);
      if (!product) {
        throw new BadRequestException(`Line ${idx + 1}: product not found.`);
      }
      const quantity = Math.floor(Number(item.quantity));
      if (!Number.isFinite(quantity) || quantity <= 0) {
        throw new BadRequestException(
          `Line ${idx + 1} (${product.sku}): quantity must be greater than 0.`,
        );
      }
      const unitPrice = roundCurrency(
        item.unitPrice !== undefined ? Number(item.unitPrice) : Number(product.unitPrice),
      );
      if (!Number.isFinite(unitPrice) || unitPrice < 0) {
        throw new BadRequestException(
          `Line ${idx + 1} (${product.sku}): unit price cannot be negative.`,
        );
      }
      return {
        productId: product.id,
        sku: product.sku,
        productName: product.name,
        unit: product.unit,
        quantity,
        unitPrice,
        lineTotal: calculateLineTotal(quantity, unitPrice),
        sortOrder: idx,
      };
    });
  }

  async createQuote(
    ctx: CompanyContext,
    input: {
      quoteNumber?: string;
      customerId: string;
      leadId?: string | null;
      owner?: string;
      issueDate: string;
      expiryDate: string;
      status?: QuoteStatus;
      discountPercent: number;
      taxRate: number;
      notes?: string;
      lineItems: LineItemInput[];
    },
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: input.customerId, companyId: ctx.companyId },
    });
    if (!customer) throw new NotFoundException('Customer not found.');
    if (input.expiryDate < input.issueDate) {
      throw new BadRequestException(
        'Expiry date cannot be earlier than the issue date.',
      );
    }

    const resolvedLines = await this.resolveLineItems(
      ctx.companyId,
      input.lineItems,
    );
    const effectiveTaxRate = customer.taxExempt ? 0 : Number(input.taxRate) || 0;
    const totals = calculateDocumentTotals(
      resolvedLines,
      Number(input.discountPercent) || 0,
      effectiveTaxRate,
    );

    const quote = await this.prisma.$transaction(async (tx) => {
      const year = new Date().getFullYear();
      const count = await tx.quote.count({ where: { companyId: ctx.companyId } });
      let quoteNumber = input.quoteNumber?.trim();
      if (!quoteNumber) {
        let seq = count + 1;
        quoteNumber = `QT-${year}-${String(seq).padStart(4, '0')}`;
        while (
          await tx.quote.findUnique({
            where: {
              companyId_quoteNumber: { companyId: ctx.companyId, quoteNumber },
            },
          })
        ) {
          seq += 1;
          quoteNumber = `QT-${year}-${String(seq).padStart(4, '0')}`;
        }
      } else {
        const dup = await tx.quote.findUnique({
          where: {
            companyId_quoteNumber: { companyId: ctx.companyId, quoteNumber },
          },
        });
        if (dup) {
          throw new ConflictException(
            `Quote number "${quoteNumber}" already exists.`,
          );
        }
      }

      const created = await tx.quote.create({
        data: {
          companyId: ctx.companyId,
          quoteNumber,
          customerId: customer.id,
          contactId: customer.contactId,
          leadId: input.leadId ?? null,
          owner: input.owner?.trim() || ctx.userName,
          issueDate: input.issueDate,
          expiryDate: input.expiryDate,
          status: input.status ?? 'Draft',
          subtotal: totals.subtotal,
          discountPercent: Number(input.discountPercent) || 0,
          discountAmount: totals.discountAmount,
          taxRate: effectiveTaxRate,
          taxAmount: totals.taxAmount,
          total: totals.total,
          notes: input.notes?.trim() ?? '',
          lineItems: {
            create: resolvedLines,
          },
        },
        include: { lineItems: { orderBy: { sortOrder: 'asc' } } },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'quote',
          entityId: created.id,
          customerId: customer.id,
          contactId: customer.contactId,
          title: `Quote created: ${created.quoteNumber}`,
          description: `${customer.companyName || customer.name} — ${formatMoneyWithCurrency(totals.total, ctx.currency)} (${created.status}).`,
          actor: ctx.userName,
        },
      });

      return created;
    });

    return quote;
  }

  async updateQuote(
    ctx: CompanyContext,
    quoteId: string,
    input: Partial<{
      quoteNumber: string;
      customerId: string;
      owner: string;
      issueDate: string;
      expiryDate: string;
      status: QuoteStatus;
      discountPercent: number;
      taxRate: number;
      notes: string;
      lineItems: LineItemInput[];
    }>,
  ) {
    const existing = await this.prisma.quote.findFirst({
      where: { id: quoteId, companyId: ctx.companyId },
      include: { lineItems: true, customer: true },
    });
    if (!existing) throw new NotFoundException('Quote not found.');

    const customerId = input.customerId ?? existing.customerId;
    const customer = await this.prisma.customer.findFirst({
      where: { id: customerId, companyId: ctx.companyId },
    });
    if (!customer) throw new NotFoundException('Customer not found.');

    const issueDate = input.issueDate ?? existing.issueDate;
    const expiryDate = input.expiryDate ?? existing.expiryDate;
    if (expiryDate < issueDate) {
      throw new BadRequestException(
        'Expiry date cannot be earlier than issue date.',
      );
    }

    const lines = input.lineItems
      ? await this.resolveLineItems(ctx.companyId, input.lineItems)
      : existing.lineItems.map((li, idx) => ({
          productId: li.productId,
          sku: li.sku,
          productName: li.productName,
          unit: li.unit,
          quantity: li.quantity,
          unitPrice: Number(li.unitPrice),
          lineTotal: Number(li.lineTotal),
          sortOrder: idx,
        }));

    const discountPercent =
      input.discountPercent !== undefined
        ? Number(input.discountPercent)
        : Number(existing.discountPercent);
    const taxRate = customer.taxExempt
      ? 0
      : input.taxRate !== undefined
        ? Number(input.taxRate)
        : Number(existing.taxRate);
    const totals = calculateDocumentTotals(lines, discountPercent, taxRate);

    return this.prisma.$transaction(async (tx) => {
      if (input.lineItems) {
        await tx.quoteLineItem.deleteMany({ where: { quoteId: existing.id } });
      }
      return tx.quote.update({
        where: { id: existing.id },
        data: {
          ...(input.quoteNumber ? { quoteNumber: input.quoteNumber.trim() } : {}),
          customerId: customer.id,
          contactId: customer.contactId,
          ...(input.owner !== undefined ? { owner: input.owner.trim() } : {}),
          issueDate,
          expiryDate,
          ...(input.status !== undefined ? { status: input.status } : {}),
          subtotal: totals.subtotal,
          discountPercent,
          discountAmount: totals.discountAmount,
          taxRate,
          taxAmount: totals.taxAmount,
          total: totals.total,
          ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
          ...(input.lineItems ? { lineItems: { create: lines } } : {}),
        },
        include: { lineItems: { orderBy: { sortOrder: 'asc' } } },
      });
    });
  }

  async updateQuoteStatus(
    ctx: CompanyContext,
    quoteId: string,
    status: QuoteStatus,
  ) {
    const existing = await this.prisma.quote.findFirst({
      where: { id: quoteId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Quote not found.');
    const updated = await this.prisma.quote.update({
      where: { id: existing.id },
      data: { status },
    });
    await this.prisma.activityLog.create({
      data: {
        companyId: ctx.companyId,
        entityType: 'quote',
        entityId: updated.id,
        customerId: updated.customerId,
        contactId: updated.contactId,
        title: `Quote ${updated.quoteNumber} marked ${status}`,
        description: `Status changed from ${existing.status} to ${status}.`,
        actor: ctx.userName,
      },
    });
    return updated;
  }

  async deleteQuote(ctx: CompanyContext, quoteId: string) {
    const existing = await this.prisma.quote.findFirst({
      where: { id: quoteId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Quote not found.');
    if (existing.convertedOrderId) {
      throw new ConflictException(
        'Cannot delete a quote that has already been converted to a sales order.',
      );
    }
    await this.prisma.quote.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  // -------------------------------------------------------------------------
  // Sales Orders (Transactional Inventory Allocation & Restock with FOR UPDATE)
  // -------------------------------------------------------------------------
  async convertQuoteToOrder(ctx: CompanyContext, quoteId: string) {
    const quote = await this.prisma.quote.findFirst({
      where: { id: quoteId, companyId: ctx.companyId },
      include: { lineItems: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!quote) throw new NotFoundException('Quote not found.');
    if (quote.convertedOrderId) {
      throw new ConflictException(
        'Quote has already been converted into a sales order.',
      );
    }

    const order = await this.createOrder(ctx, {
      customerId: quote.customerId,
      quoteId: quote.id,
      quoteNumber: quote.quoteNumber,
      owner: quote.owner,
      orderDate: todayISOInTimezone(ctx.timezone),
      discountPercent: Number(quote.discountPercent),
      taxRate: Number(quote.taxRate),
      notes: quote.notes,
      lineItems: quote.lineItems.map((li) => ({
        productId: li.productId,
        quantity: li.quantity,
        unitPrice: Number(li.unitPrice),
      })),
    });

    await this.prisma.quote.update({
      where: { id: quote.id },
      data: {
        status: 'Accepted',
        convertedOrderId: order.id,
      },
    });

    return order;
  }

  async createOrder(
    ctx: CompanyContext,
    input: {
      customerId: string;
      quoteId?: string | null;
      quoteNumber?: string | null;
      owner?: string;
      orderDate?: string;
      discountPercent?: number;
      taxRate?: number;
      notes?: string;
      lineItems: LineItemInput[];
    },
  ) {
    const customer = await this.prisma.customer.findFirst({
      where: { id: input.customerId, companyId: ctx.companyId },
    });
    if (!customer) throw new NotFoundException('Customer not found.');

    const resolvedLines = await this.resolveLineItems(
      ctx.companyId,
      input.lineItems,
    );
    const qtyByProduct = aggregateProductQuantities(resolvedLines);
    const sortedProductIds = Array.from(qtyByProduct.keys()).sort();

    const taxRate = customer.taxExempt ? 0 : Number(input.taxRate ?? 0);
    const discountPercent = Number(input.discountPercent ?? 0);
    const totals = calculateDocumentTotals(
      resolvedLines,
      discountPercent,
      taxRate,
    );

    const createdOrder = await this.prisma.$transaction(async (tx) => {
      // Lock all referenced product rows in deterministic order to prevent overselling & deadlocks
      const lockedProducts = new Map<string, LockedProductRow>();
      const conflicts: StockConflict[] = [];

      for (const pid of sortedProductIds) {
        const rows = await tx.$queryRaw<LockedProductRow[]>`
          SELECT id, sku, name, unit, stock_quantity, reorder_level
          FROM "public"."products"
          WHERE id = ${pid}::uuid AND company_id = ${ctx.companyId}::uuid
          FOR UPDATE
        `;
        const prod = rows[0];
        const requested = qtyByProduct.get(pid) ?? 0;
        if (!prod) {
          conflicts.push({
            productId: pid,
            sku: 'UNKNOWN',
            productName: 'Unknown Product',
            unit: 'Unit',
            requested,
            available: 0,
            shortage: requested,
          });
          continue;
        }
        lockedProducts.set(pid, prod);
        if (requested > prod.stock_quantity) {
          conflicts.push({
            productId: prod.id,
            sku: prod.sku,
            productName: prod.name,
            unit: prod.unit,
            requested,
            available: prod.stock_quantity,
            shortage: requested - prod.stock_quantity,
          });
        }
      }

      if (conflicts.length > 0) {
        throw new ConflictException({
          type: 'https://salesflow.erp/errors/insufficient-stock',
          title: 'Insufficient Inventory for Order Allocation',
          detail: `Insufficient stock for ${conflicts.map((c) => `${c.sku} (need ${c.requested}, have ${c.available})`).join(', ')}.`,
          conflicts,
        });
      }

      const year = new Date().getFullYear();
      const count = await tx.salesOrder.count({
        where: { companyId: ctx.companyId },
      });
      let seq = count + 1;
      let orderNumber = `SO-${year}-${String(seq).padStart(4, '0')}`;
      while (
        await tx.salesOrder.findUnique({
          where: {
            companyId_orderNumber: { companyId: ctx.companyId, orderNumber },
          },
        })
      ) {
        seq += 1;
        orderNumber = `SO-${year}-${String(seq).padStart(4, '0')}`;
      }

      const order = await tx.salesOrder.create({
        data: {
          companyId: ctx.companyId,
          orderNumber,
          customerId: customer.id,
          contactId: customer.contactId,
          quoteId: input.quoteId ?? null,
          quoteNumber: input.quoteNumber ?? null,
          owner: input.owner?.trim() || ctx.userName,
          orderDate: input.orderDate ?? todayISOInTimezone(ctx.timezone),
          status: 'Confirmed',
          paymentStatus: 'Unpaid',
          deliveryStatus: 'Not Shipped',
          subtotal: totals.subtotal,
          discountPercent,
          discountAmount: totals.discountAmount,
          taxRate,
          taxAmount: totals.taxAmount,
          total: totals.total,
          notes: input.notes?.trim() ?? '',
          lineItems: { create: resolvedLines },
        },
        include: { lineItems: { orderBy: { sortOrder: 'asc' } } },
      });

      // Deduct stock atomically inside the same transaction
      for (const pid of sortedProductIds) {
        const prod = lockedProducts.get(pid)!;
        const deducted = qtyByProduct.get(pid)!;
        const nextQty = prod.stock_quantity - deducted;
        await tx.product.update({
          where: { id: prod.id },
          data: {
            stockQuantity: nextQty,
            version: { increment: 1 },
          },
        });
        await tx.stockAdjustment.create({
          data: {
            companyId: ctx.companyId,
            productId: prod.id,
            sku: prod.sku,
            productName: prod.name,
            type: 'Order Allocation',
            quantityChange: -deducted,
            previousQuantity: prod.stock_quantity,
            newQuantity: nextQty,
            reason: `Allocated to sales order ${order.orderNumber}`,
            referenceId: order.id,
            performedBy: ctx.userName,
          },
        });
      }

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'order',
          entityId: order.id,
          customerId: customer.id,
          contactId: customer.contactId,
          title: `Sales order created: ${order.orderNumber}`,
          description: `${customer.companyName || customer.name} — ${formatMoneyWithCurrency(totals.total, ctx.currency)} (stock allocated).`,
          actor: ctx.userName,
        },
      });

      return order;
    });

    return createdOrder;
  }

  async updateOrderStatus(
    ctx: CompanyContext,
    orderId: string,
    status: OrderStatus,
  ) {
    return this.prisma.$transaction(async (tx) => {
      const existing = await tx.salesOrder.findFirst({
        where: { id: orderId, companyId: ctx.companyId },
        include: { lineItems: true },
      });
      if (!existing) throw new NotFoundException('Sales order not found.');

      if (existing.status === 'Cancelled' && status !== 'Cancelled') {
        throw new ConflictException(
          'Cancelled orders cannot be reopened after stock restock. Create a new order instead.',
        );
      }

      // Atomic restock when transitioning to Cancelled
      if (status === 'Cancelled' && existing.status !== 'Cancelled') {
        const qtyByProduct = aggregateProductQuantities(existing.lineItems);
        const sortedIds = Array.from(qtyByProduct.keys()).sort();
        for (const pid of sortedIds) {
          const rows = await tx.$queryRaw<LockedProductRow[]>`
            SELECT id, sku, name, unit, stock_quantity, reorder_level
            FROM "public"."products"
            WHERE id = ${pid}::uuid AND company_id = ${ctx.companyId}::uuid
            FOR UPDATE
          `;
          const prod = rows[0];
          if (!prod) continue;
          const restored = qtyByProduct.get(pid)!;
          const nextQty = prod.stock_quantity + restored;
          await tx.product.update({
            where: { id: prod.id },
            data: { stockQuantity: nextQty, version: { increment: 1 } },
          });
          await tx.stockAdjustment.create({
            data: {
              companyId: ctx.companyId,
              productId: prod.id,
              sku: prod.sku,
              productName: prod.name,
              type: 'Order Cancellation',
              quantityChange: restored,
              previousQuantity: prod.stock_quantity,
              newQuantity: nextQty,
              reason: `Restocked from cancelled order ${existing.orderNumber}`,
              referenceId: existing.id,
              performedBy: ctx.userName,
            },
          });
        }
      }

      const updated = await tx.salesOrder.update({
        where: { id: existing.id },
        data: {
          status,
          ...(status === 'Fulfilled' ? { deliveryStatus: 'Delivered' } : {}),
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'order',
          entityId: updated.id,
          customerId: updated.customerId,
          contactId: updated.contactId,
          title: `Order ${updated.orderNumber} marked ${status}`,
          description:
            status === 'Cancelled'
              ? 'Order cancelled and allocated stock restored atomically.'
              : `Status transitioned from ${existing.status} to ${status}.`,
          actor: ctx.userName,
        },
      });

      return updated;
    });
  }

  async updateOrderDelivery(
    ctx: CompanyContext,
    orderId: string,
    deliveryStatus: DeliveryStatus,
  ) {
    const existing = await this.prisma.salesOrder.findFirst({
      where: { id: orderId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Sales order not found.');

    const updated = await this.prisma.salesOrder.update({
      where: { id: existing.id },
      data: {
        deliveryStatus,
        ...(deliveryStatus === 'Delivered' && existing.status !== 'Cancelled'
          ? { status: 'Fulfilled' }
          : {}),
      },
    });

    await this.prisma.activityLog.create({
      data: {
        companyId: ctx.companyId,
        entityType: 'order',
        entityId: updated.id,
        customerId: updated.customerId,
        contactId: updated.contactId,
        title: `Delivery updated: ${updated.orderNumber}`,
        description: `Delivery status set to ${deliveryStatus}.`,
        actor: ctx.userName,
      },
    });

    return updated;
  }

  // -------------------------------------------------------------------------
  // Invoices & Atomic Payment Recording
  // -------------------------------------------------------------------------
  async createInvoiceFromOrder(
    ctx: CompanyContext,
    orderId: string,
    input?: { issueDate?: string; dueDate?: string; notes?: string },
  ) {
    return this.prisma.$transaction(async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, companyId: ctx.companyId },
        include: {
          lineItems: { orderBy: { sortOrder: 'asc' } },
          customer: true,
        },
      });
      if (!order) throw new NotFoundException('Sales order not found.');
      if (order.status === 'Cancelled') {
        throw new ConflictException(
          'Cannot generate an invoice for a cancelled sales order.',
        );
      }

      const existingInvoice = await tx.invoice.findFirst({
        where: { companyId: ctx.companyId, orderId: order.id },
      });
      if (existingInvoice) {
        throw new ConflictException(
          `Invoice ${existingInvoice.invoiceNumber} already exists for order ${order.orderNumber}.`,
        );
      }

      const issueDate = input?.issueDate ?? todayISOInTimezone(ctx.timezone);
      const dueDate =
        input?.dueDate ??
        addDaysISO(issueDate, getDueDaysForTerms(order.customer.paymentTerms));

      const year = new Date().getFullYear();
      const count = await tx.invoice.count({
        where: { companyId: ctx.companyId },
      });
      let seq = count + 1;
      let invoiceNumber = `INV-${year}-${String(seq).padStart(4, '0')}`;
      while (
        await tx.invoice.findUnique({
          where: {
            companyId_invoiceNumber: { companyId: ctx.companyId, invoiceNumber },
          },
        })
      ) {
        seq += 1;
        invoiceNumber = `INV-${year}-${String(seq).padStart(4, '0')}`;
      }

      const total = Number(order.total);
      const created = await tx.invoice.create({
        data: {
          companyId: ctx.companyId,
          invoiceNumber,
          orderId: order.id,
          orderNumber: order.orderNumber,
          customerId: order.customerId,
          contactId: order.contactId,
          issueDate,
          dueDate,
          status: deriveInvoiceStatus(
            {
              status: 'Unpaid',
              dueDate,
              total,
              amountPaid: 0,
              balanceDue: total,
            },
            todayISOInTimezone(ctx.timezone),
          ),
          subtotal: order.subtotal,
          discountAmount: order.discountAmount,
          taxAmount: order.taxAmount,
          total,
          amountPaid: 0,
          balanceDue: total,
          notes: input?.notes?.trim() ?? order.notes,
          lineItems: {
            create: order.lineItems.map((li, idx) => ({
              productId: li.productId,
              sku: li.sku,
              productName: li.productName,
              unit: li.unit,
              quantity: li.quantity,
              unitPrice: li.unitPrice,
              lineTotal: li.lineTotal,
              sortOrder: idx,
            })),
          },
        },
        include: {
          lineItems: { orderBy: { sortOrder: 'asc' } },
          payments: true,
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'invoice',
          entityId: created.id,
          customerId: created.customerId,
          contactId: created.contactId,
          title: `Invoice issued: ${created.invoiceNumber}`,
          description: `Generated from ${order.orderNumber} (${formatMoneyWithCurrency(total, ctx.currency)}, due ${dueDate}).`,
          actor: ctx.userName,
        },
      });

      return created;
    });
  }

  async recordPayment(
    ctx: CompanyContext,
    invoiceId: string,
    input: {
      amount: number;
      date: string;
      method: PaymentMethod;
      reference?: string;
      notes?: string;
    },
  ) {
    const amount = roundCurrency(Number(input.amount));
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new BadRequestException('Payment amount must be greater than zero.');
    }

    const { payment, updatedInvoice, customer } = await this.prisma.$transaction(
      async (tx) => {
        // Lock invoice row so concurrent payment submissions cannot overpay
        const locked = await tx.$queryRaw<
          Array<{
            id: string;
            invoice_number: string;
            order_id: string;
            customer_id: string;
            contact_id: string | null;
            due_date: string;
            status: string;
            total: string;
            amount_paid: string;
            balance_due: string;
          }>
        >`
          SELECT id, invoice_number, order_id, customer_id, contact_id, due_date, status, total::text, amount_paid::text, balance_due::text
          FROM "public"."invoices"
          WHERE id = ${invoiceId}::uuid AND company_id = ${ctx.companyId}::uuid
          FOR UPDATE
        `;

        const inv = locked[0];
        if (!inv) throw new NotFoundException('Invoice not found.');

        const currentPaid = Number(inv.amount_paid);
        const currentBalance = Number(inv.balance_due);
        const total = Number(inv.total);

        if (currentBalance <= 0.009) {
          throw new ConflictException(
            `Invoice ${inv.invoice_number} is already fully paid.`,
          );
        }
        if (amount > currentBalance + 0.009) {
          throw new BadRequestException(
            `Payment (${amount}) cannot exceed remaining balance (${currentBalance}).`,
          );
        }

        const nextAmountPaid = roundCurrency(Math.min(total, currentPaid + amount));
        const nextBalanceDue = roundCurrency(Math.max(0, total - nextAmountPaid));
        const today = todayISOInTimezone(ctx.timezone);
        const nextStatus = deriveInvoiceStatus(
          {
            status: inv.status === 'Draft' ? 'Unpaid' : inv.status,
            dueDate: inv.due_date,
            total,
            amountPaid: nextAmountPaid,
            balanceDue: nextBalanceDue,
          },
          today,
        );

        const createdPayment = await tx.paymentRecord.create({
          data: {
            companyId: ctx.companyId,
            invoiceId: inv.id,
            amount,
            date: input.date || today,
            method: input.method,
            reference: input.reference?.trim() ?? '',
            notes: input.notes?.trim() ?? '',
            recordedBy: ctx.userName,
          },
        });

        const nextInv = await tx.invoice.update({
          where: { id: inv.id },
          data: {
            amountPaid: nextAmountPaid,
            balanceDue: nextBalanceDue,
            status: nextStatus,
          },
        });

        const orderPayStatus = deriveOrderPaymentStatus({
          total,
          amountPaid: nextAmountPaid,
          balanceDue: nextBalanceDue,
        });
        await tx.salesOrder.update({
          where: { id: inv.order_id },
          data: { paymentStatus: orderPayStatus },
        });

        const cust = await tx.customer.findUnique({
          where: { id: inv.customer_id },
        });

        await tx.activityLog.create({
          data: {
            companyId: ctx.companyId,
            entityType: 'invoice',
            entityId: inv.id,
            customerId: inv.customer_id,
            contactId: inv.contact_id,
            title: `Payment recorded on ${inv.invoice_number}`,
            description: `${formatMoneyWithCurrency(amount, ctx.currency)} via ${input.method}${input.reference ? ` (${input.reference})` : ''}. Balance due: ${formatMoneyWithCurrency(nextBalanceDue, ctx.currency)}.`,
            actor: ctx.userName,
          },
        });

        return { payment: createdPayment, updatedInvoice: nextInv, customer: cust };
      },
    );

    const cfg = await this.automationService.getConfig(ctx.companyId);
    if (cfg.enablePaymentConfirmation) {
      await this.automationService
        .enqueueRuleEvent(ctx.companyId, {
          ruleKey: 'payment_confirmation',
          dedupeKey: `payment_confirmation:${payment.id}`,
          entityType: 'invoice',
          entityId: updatedInvoice.id,
          title: `Payment received for ${updatedInvoice.invoiceNumber}`,
          description: `Received ${formatMoneyWithCurrency(amount, ctx.currency)} via ${payment.method}.`,
          customerId: updatedInvoice.customerId,
          contactId: updatedInvoice.contactId ?? customer?.contactId,
          invoiceId: updatedInvoice.id,
          recipientEmail: customer?.email || null,
          marketingOptIn: customer?.marketingOptIn ?? true,
          unsubscribedAt: customer?.unsubscribedAt?.toISOString() ?? null,
          templateKey: 'payment_receipt',
          autoEmailEnabled: cfg.paymentConfirmationAutoEmail,
          attachmentType: 'INVOICE_PDF',
        })
        .catch(() => undefined);
    }

    return { payment, invoice: updatedInvoice };
  }
}
