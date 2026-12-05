import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  CrmLeadStatus,
  CrmStageType,
  NotificationCategory,
  Prisma,
  ProductItemType,
  SalesOrderStatus,
  SalesQuotationStatus,
  StockReservationStatus,
} from '@prisma/client';
import { DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../../common/utils/pagination';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AccountingLedgerService } from '../../accounting/services/accounting-ledger.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { InventoryService } from '../../inventory/services/inventory.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { ProcurementService } from '../../procurement/services/procurement.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CancelSalesOrderDto,
  ConfirmSalesOrderDto,
  ConvertQuotationToOrderDto,
  CreateSalesOrderDto,
  CreateSalesQuotationDto,
  RejectQuotationDto,
  ReviseQuotationDto,
  SalesLineInputDto,
  SalesScopeQueryDto,
} from '../dto/sales.dto';
import {
  aggregateSalesDocumentTotals,
  calculateSalesLineAmounts,
} from '../utils/sales-math';

export interface ResolvedSalesLineItem {
  lineNumber: number;
  productId: string;
  variantId: string | null;
  taxRateId: string | null;
  description: string;
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  discountAmount: number;
  netAmount: number;
  taxAmount: number;
  lineTotal: number;
}

@Injectable()
export class SalesOrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly accountingLedgerService: AccountingLedgerService,
    private readonly inventoryService: InventoryService,
    private readonly procurementService: ProcurementService,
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

  /**
   * Resolves product/variant catalog prices, price list overrides, and line tax splits.
   */
  async resolveLinesInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      priceListId?: string | null;
      lines: SalesLineInputDto[];
    },
  ): Promise<ResolvedSalesLineItem[]> {
    const resolved: ResolvedSalesLineItem[] = [];

    for (let idx = 0; idx < params.lines.length; idx++) {
      const input = params.lines[idx]!;
      const product = await tx.product.findFirst({
        where: { id: input.productId, companyId: params.companyId, tenantId: params.tenantId, deletedAt: null },
      });
      if (!product) {
        throw new NotFoundException(`Product '${input.productId}' was not found in this company`);
      }

      const variant = input.variantId
        ? await tx.productVariant.findFirst({
            where: { id: input.variantId, productId: product.id, companyId: params.companyId, deletedAt: null },
          })
        : null;
      if (input.variantId && !variant) {
        throw new NotFoundException(`Product variant '${input.variantId}' was not found`);
      }

      let unitPrice = input.unitPrice;
      let discountPercent = input.discountPercent;

      if (unitPrice === undefined && params.priceListId) {
        const variantKey = variant?.id ?? 'DEFAULT';
        const priceItem = await tx.priceListItem.findFirst({
          where: {
            priceListId: params.priceListId,
            companyId: params.companyId,
            productId: product.id,
            variantKey: { in: [variantKey, 'DEFAULT'] },
            minQuantity: { lte: input.quantity },
          },
          orderBy: [{ minQuantity: 'desc' }],
        });
        if (priceItem) {
          unitPrice = Number(priceItem.unitPrice);
          if (discountPercent === undefined) {
            discountPercent = Number(priceItem.discountPercent);
          }
        }
      }

      if (unitPrice === undefined) {
        unitPrice = variant ? Number(variant.sellingPrice) : Number(product.sellingPrice);
      }

      const effectiveTaxRateId = input.taxRateId ?? product.taxRateId ?? null;
      const taxRate = effectiveTaxRateId
        ? await tx.taxRate.findFirst({ where: { id: effectiveTaxRateId, companyId: params.companyId } })
        : null;
      if (input.taxRateId && !taxRate) {
        throw new NotFoundException(`Tax rate '${input.taxRateId}' was not found`);
      }

      const amounts = calculateSalesLineAmounts({
        quantity: input.quantity,
        unitPrice,
        discountPercent: discountPercent ?? 0,
        taxRatePercent: taxRate ? Number(taxRate.ratePercent) : 0,
        isTaxInclusive: taxRate?.isInclusive ?? false,
      });

      resolved.push({
        lineNumber: idx + 1,
        productId: product.id,
        variantId: variant?.id ?? null,
        taxRateId: taxRate?.id ?? null,
        description: input.description?.trim() || variant?.name || product.name,
        quantity: input.quantity,
        unitPrice,
        discountPercent: discountPercent ?? 0,
        discountAmount: amounts.discountAmount,
        netAmount: amounts.netAmount,
        taxAmount: amounts.taxAmount,
        lineTotal: amounts.lineTotal,
      });
    }

    return resolved;
  }

  // ===========================================================================
  // Quotations, Revisions & Approvals
  // ===========================================================================

  async listQuotations(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_QUOTE_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesQuotationWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.status ? { status: query.status as SalesQuotationStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesQuotation.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              lead: { select: { id: true, code: true, fullName: true } },
              salesperson: { select: { id: true, displayName: true } },
              items: {
                include: {
                  product: { select: { id: true, sku: true, name: true, unitOfMeasure: true } },
                  taxRate: { select: { id: true, code: true, name: true, ratePercent: true } },
                },
                orderBy: { lineNumber: 'asc' },
              },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.salesQuotation.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createQuotation(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesQuotationDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_QUOTE_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const [company, customer] = await Promise.all([
          tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
          tx.crmParty.findFirst({
            where: { id: dto.customerId, companyId: dto.companyId, deletedAt: null },
          }),
        ]);
        if (!company || !customer) {
          throw new NotFoundException('Company or customer not found');
        }

        const issueDate = dto.issueDate ? new Date(dto.issueDate) : new Date();
        const txCurr = (dto.currency || customer.currency || company.baseCurrency).toUpperCase();
        const fxRate = await this.accountingLedgerService.resolveExchangeRate(
          tx,
          dto.companyId,
          txCurr,
          company.baseCurrency,
          issueDate,
          dto.exchangeRate,
        );

        const resolvedLines = await this.resolveLinesInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          priceListId: dto.priceListId,
          lines: dto.lines,
        });
        const totals = aggregateSalesDocumentTotals(resolvedLines, fxRate);

        const requiresApproval = dto.requiresApproval ?? false;
        const initialStatus = dto.submitForApproval
          ? SalesQuotationStatus.PENDING_APPROVAL
          : requiresApproval
            ? SalesQuotationStatus.DRAFT
            : SalesQuotationStatus.APPROVED;

        const quotationNumber = generateRecordCode('QT');
        const quotation = await tx.salesQuotation.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            quotationNumber,
            revisionNumber: 1,
            customerId: customer.id,
            leadId: dto.leadId ?? null,
            salespersonUserId: dto.salespersonUserId ?? actor.userId,
            priceListId: dto.priceListId ?? null,
            warehouseId: dto.warehouseId ?? null,
            status: initialStatus,
            issueDate,
            validUntil: new Date(dto.validUntil),
            currency: txCurr,
            exchangeRate: fxRate,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            taxAmount: totals.taxAmount,
            totalAmount: totals.totalAmount,
            baseTotalAmount: totals.baseTotalAmount,
            requiresApproval,
            approvedByUserId: initialStatus === SalesQuotationStatus.APPROVED ? actor.userId : null,
            approvedAt: initialStatus === SalesQuotationStatus.APPROVED ? new Date() : null,
            termsAndConditions: dto.termsAndConditions?.trim() ?? null,
            notes: dto.notes?.trim() ?? null,
            createdByUserId: actor.userId,
          },
        });

        for (const item of resolvedLines) {
          await tx.salesQuotationItem.create({
            data: {
              companyId: dto.companyId,
              quotationId: quotation.id,
              lineNumber: item.lineNumber,
              productId: item.productId,
              variantId: item.variantId,
              taxRateId: item.taxRateId,
              description: item.description,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
              discountPercent: item.discountPercent,
              discountAmount: item.discountAmount,
              netAmount: item.netAmount,
              taxAmount: item.taxAmount,
              lineTotal: item.lineTotal,
            },
          });
        }

        if (initialStatus === SalesQuotationStatus.PENDING_APPROVAL) {
          await this.notificationsService.emitInTx(tx, {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            category: NotificationCategory.SALES,
            eventType: 'sales.quotation.approval_requested',
            title: `Quotation Approval Needed: ${quotationNumber}`,
            message: `${customer.name} · ${totals.totalAmount.toFixed(2)} ${txCurr}`,
            resourceType: 'sales_quotation',
            resourceId: quotation.id,
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'SALES_QUOTATION_CREATED',
            resourceType: 'sales_quotation',
            resourceId: quotation.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return tx.salesQuotation.findUnique({
          where: { id: quotation.id },
          include: { customer: true, items: true },
        });
      },
    );

    return result;
  }

  async reviseQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ReviseQuotationDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const prev = await tx.salesQuotation.findFirst({ where: { id: quotationId, tenantId } });
      if (!prev) throw new NotFoundException('Quotation was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_QUOTE_MANAGE, {
        companyId: prev.companyId,
        branchId: prev.branchId,
      });

      if (prev.status === SalesQuotationStatus.CONVERTED) {
        throw new BadRequestException('Converted quotations cannot be revised');
      }
      if (prev.status === SalesQuotationStatus.SUPERSEDED) {
        throw new BadRequestException('Revise the latest quotation revision instead');
      }

      const resolvedLines = await this.resolveLinesInTx(tx, {
        tenantId,
        companyId: prev.companyId,
        priceListId: prev.priceListId,
        lines: dto.lines,
      });
      const fxRate = Number(prev.exchangeRate) || 1;
      const totals = aggregateSalesDocumentTotals(resolvedLines, fxRate);

      await tx.salesQuotation.update({
        where: { id: prev.id },
        data: { status: SalesQuotationStatus.SUPERSEDED },
      });

      const nextRev = prev.revisionNumber + 1;
      const baseCode = prev.quotationNumber.split('-REV')[0]!;
      const revNumberCode = `${baseCode}-REV${nextRev}`;
      const requiresApproval = dto.requiresApproval ?? prev.requiresApproval;
      const nextStatus = dto.submitForApproval
        ? SalesQuotationStatus.PENDING_APPROVAL
        : requiresApproval
          ? SalesQuotationStatus.DRAFT
          : SalesQuotationStatus.APPROVED;

      const revised = await tx.salesQuotation.create({
        data: {
          tenantId,
          companyId: prev.companyId,
          branchId: prev.branchId,
          quotationNumber: revNumberCode,
          revisionNumber: nextRev,
          parentQuotationId: prev.id,
          customerId: prev.customerId,
          leadId: prev.leadId,
          salespersonUserId: prev.salespersonUserId,
          priceListId: prev.priceListId,
          warehouseId: prev.warehouseId,
          status: nextStatus,
          issueDate: new Date(),
          validUntil: dto.validUntil ? new Date(dto.validUntil) : prev.validUntil,
          currency: prev.currency,
          exchangeRate: fxRate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          baseTotalAmount: totals.baseTotalAmount,
          requiresApproval,
          approvedByUserId: nextStatus === SalesQuotationStatus.APPROVED ? actor.userId : null,
          approvedAt: nextStatus === SalesQuotationStatus.APPROVED ? new Date() : null,
          termsAndConditions: prev.termsAndConditions,
          notes: dto.notes?.trim() ?? prev.notes,
          createdByUserId: actor.userId,
        },
      });

      for (const item of resolvedLines) {
        await tx.salesQuotationItem.create({
          data: {
            companyId: prev.companyId,
            quotationId: revised.id,
            lineNumber: item.lineNumber,
            productId: item.productId,
            variantId: item.variantId,
            taxRateId: item.taxRateId,
            description: item.description,
            quantity: item.quantity,
            unitPrice: item.unitPrice,
            discountPercent: item.discountPercent,
            discountAmount: item.discountAmount,
            netAmount: item.netAmount,
            taxAmount: item.taxAmount,
            lineTotal: item.lineTotal,
          },
        });
      }

      await this.auditService.record(
        {
          tenantId,
          companyId: prev.companyId,
          branchId: prev.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'SALES_QUOTATION_REVISED',
          resourceType: 'sales_quotation',
          resourceId: revised.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { parentQuotationId: prev.id, revisionNumber: nextRev },
        },
        tx,
      );

      return tx.salesQuotation.findUnique({
        where: { id: revised.id },
        include: { customer: true, items: true },
      });
    });
  }

  async submitQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const q = await tx.salesQuotation.findFirst({ where: { id: quotationId, tenantId } });
      if (!q) throw new NotFoundException('Quotation was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_QUOTE_MANAGE, {
        companyId: q.companyId,
        branchId: q.branchId,
      });
      if (q.status !== SalesQuotationStatus.DRAFT && q.status !== SalesQuotationStatus.REJECTED) {
        throw new BadRequestException(`Cannot submit quotation in status '${q.status}'`);
      }

      const updated = await tx.salesQuotation.update({
        where: { id: q.id },
        data: { status: SalesQuotationStatus.PENDING_APPROVAL, rejectedReason: null },
      });

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: q.companyId,
        branchId: q.branchId,
        category: NotificationCategory.SALES,
        eventType: 'sales.quotation.approval_requested',
        title: `Quotation Submitted for Approval: ${q.quotationNumber}`,
        message: `Total ${Number(q.totalAmount).toFixed(2)} ${q.currency} awaiting review.`,
        resourceType: 'sales_quotation',
        resourceId: q.id,
      });

      return updated;
    });
  }

  async approveQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    const res = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const q = await tx.salesQuotation.findFirst({ where: { id: quotationId, tenantId } });
      if (!q) throw new NotFoundException('Quotation was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_QUOTE_APPROVE, {
        companyId: q.companyId,
        branchId: q.branchId,
      });
      if (q.status !== SalesQuotationStatus.PENDING_APPROVAL && q.status !== SalesQuotationStatus.DRAFT) {
        throw new BadRequestException(`Cannot approve quotation in status '${q.status}'`);
      }

      const updated = await tx.salesQuotation.update({
        where: { id: q.id },
        data: {
          status: SalesQuotationStatus.APPROVED,
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
          rejectedReason: null,
        },
        include: { customer: true, items: true },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: q.companyId,
        branchId: q.branchId,
        aggregateType: 'SALES_QUOTATION',
        aggregateId: q.id,
        eventName: DOMAIN_EVENT_NAMES.SALES_QUOTATION_APPROVED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:QT-APP:${q.id}`,
        payload: { quotationId: q.id, quotationNumber: q.quotationNumber },
      });

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: q.companyId,
        branchId: q.branchId,
        recipientUserId: q.salespersonUserId ?? q.createdByUserId,
        category: NotificationCategory.SALES,
        eventType: DOMAIN_EVENT_NAMES.SALES_QUOTATION_APPROVED,
        title: `Quotation Approved: ${q.quotationNumber}`,
        message: `Ready to convert to a Sales Order for ${updated.customer?.name ?? 'customer'}.`,
        resourceType: 'sales_quotation',
        resourceId: q.id,
      });

      return { updated, evt };
    });

    await this.dispatchAll([res.evt]);
    return res.updated;
  }

  async rejectQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: RejectQuotationDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const q = await tx.salesQuotation.findFirst({ where: { id: quotationId, tenantId } });
      if (!q) throw new NotFoundException('Quotation was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_QUOTE_APPROVE, {
        companyId: q.companyId,
        branchId: q.branchId,
      });
      if (q.status !== SalesQuotationStatus.PENDING_APPROVAL) {
        throw new BadRequestException(`Can only reject PENDING_APPROVAL quotations`);
      }

      const updated = await tx.salesQuotation.update({
        where: { id: q.id },
        data: { status: SalesQuotationStatus.REJECTED, rejectedReason: dto.reason.trim() },
      });

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: q.companyId,
        branchId: q.branchId,
        recipientUserId: q.salespersonUserId ?? q.createdByUserId,
        category: NotificationCategory.SALES,
        eventType: 'sales.quotation.rejected',
        title: `Quotation Rejected: ${q.quotationNumber}`,
        message: `Reason: ${dto.reason.trim()}`,
        resourceType: 'sales_quotation',
        resourceId: q.id,
      });

      return updated;
    });
  }

  async convertQuotationToOrder(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ConvertQuotationToOrderDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const q = await tx.salesQuotation.findFirst({
        where: { id: quotationId, tenantId },
        include: { items: { orderBy: { lineNumber: 'asc' } } },
      });
      if (!q) throw new NotFoundException('Quotation was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_ORDER_MANAGE, {
        companyId: q.companyId,
        branchId: q.branchId,
      });

      if (q.status !== SalesQuotationStatus.APPROVED) {
        throw new BadRequestException(
          `Only APPROVED quotations can be converted to Sales Orders (status is '${q.status}')`,
        );
      }
      if (new Date(q.validUntil) < new Date() && !dto.confirmImmediately) {
        await tx.salesQuotation.update({
          where: { id: q.id },
          data: { status: SalesQuotationStatus.EXPIRED },
        });
        throw new BadRequestException('Quotation has expired; create a revised quotation first');
      }

      const orderNumber = generateRecordCode('SO');
      const order = await tx.salesOrder.create({
        data: {
          tenantId,
          companyId: q.companyId,
          branchId: q.branchId,
          orderNumber,
          quotationId: q.id,
          customerId: q.customerId,
          leadId: q.leadId,
          salespersonUserId: q.salespersonUserId ?? actor.userId,
          warehouseId: dto.warehouseId ?? q.warehouseId,
          priceListId: q.priceListId,
          status: SalesOrderStatus.DRAFT,
          orderDate: new Date(),
          expectedDeliveryDate: dto.expectedDeliveryDate ? new Date(dto.expectedDeliveryDate) : null,
          currency: q.currency,
          exchangeRate: q.exchangeRate,
          subtotal: q.subtotal,
          discountAmount: q.discountAmount,
          taxAmount: q.taxAmount,
          totalAmount: q.totalAmount,
          baseTotalAmount: q.baseTotalAmount,
          shippingAddress: dto.shippingAddress?.trim() ?? null,
          notes: q.notes,
          idempotencyKey: `SO:QT:${q.id}`,
          createdByUserId: actor.userId,
        },
      });

      for (const item of q.items) {
        await tx.salesOrderItem.create({
          data: {
            companyId: q.companyId,
            salesOrderId: order.id,
            lineNumber: item.lineNumber,
            productId: item.productId,
            variantId: item.variantId,
            taxRateId: item.taxRateId,
            description: item.description,
            orderedQuantity: item.quantity,
            unitPrice: item.unitPrice,
            discountPercent: item.discountPercent,
            discountAmount: item.discountAmount,
            netAmount: item.netAmount,
            taxAmount: item.taxAmount,
            lineTotal: item.lineTotal,
          },
        });
      }

      await tx.salesQuotation.update({
        where: { id: q.id },
        data: { status: SalesQuotationStatus.CONVERTED },
      });

      // CRM Engagement & Lead lifecycle sync
      await tx.crmActivity.create({
        data: {
          tenantId,
          companyId: q.companyId,
          branchId: q.branchId,
          partyId: q.customerId,
          leadId: q.leadId,
          activityType: 'MEETING',
          subject: `Quotation ${q.quotationNumber} won & converted to ${orderNumber}`,
          body: `Order total: ${Number(q.totalAmount).toFixed(2)} ${q.currency}`,
          createdByUserId: actor.userId,
        },
      });

      if (q.leadId) {
        const lead = await tx.crmLead.findFirst({ where: { id: q.leadId, tenantId } });
        if (
          lead &&
          lead.status !== CrmLeadStatus.CONVERTED &&
          lead.status !== CrmLeadStatus.LOST
        ) {
          const wonStage = await tx.crmPipelineStage.findFirst({
            where: { tenantId, pipelineId: lead.pipelineId, stageType: CrmStageType.WON },
          });
          await tx.crmLead.update({
            where: { id: lead.id },
            data: {
              ...(wonStage ? { stageId: wonStage.id } : {}),
              status: CrmLeadStatus.CONVERTED,
              convertedPartyId: q.customerId,
              convertedAt: new Date(),
              convertedByUserId: actor.userId,
            },
          });
        }
      }

      const events: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      if (dto.confirmImmediately) {
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_ORDER_CONFIRM, {
          companyId: q.companyId,
          branchId: q.branchId,
        });
        const conf = await this.confirmOrderInTx(tx, {
          tenantId,
          orderId: order.id,
          actor,
          dto: { reserveStock: true, createBackorderPr: true },
          meta,
        });
        events.push(...conf.events);
      }

      const hydrated = await tx.salesOrder.findUnique({
        where: { id: order.id },
        include: { customer: true, quotation: true, warehouse: true, linkedPurchaseRequest: true, items: true },
      });
      return { order: hydrated!, events };
    });

    await this.dispatchAll(result.events);
    return result.order;
  }

  async getPrintableQuotation(
    tenantId: string,
    quotationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const q = await tx.salesQuotation.findFirst({
        where: { id: quotationId, tenantId },
        include: {
          company: true,
          branch: true,
          customer: true,
          salesperson: { select: { id: true, displayName: true, email: true } },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unitOfMeasure: true } },
              taxRate: { select: { id: true, code: true, name: true, ratePercent: true } },
            },
            orderBy: { lineNumber: 'asc' },
          },
        },
      });
      if (!q) throw new NotFoundException('Quotation was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_QUOTE_READ, {
        companyId: q.companyId,
        branchId: q.branchId,
      });

      return {
        documentType: 'QUOTATION',
        generatedAt: new Date().toISOString(),
        quotation: q,
      };
    });
  }

  // ===========================================================================
  // Sales Orders, Stock Reservation, Backorder Procurement & Cancellations
  // ===========================================================================

  async listOrders(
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
    const where: Prisma.SalesOrderWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.status ? { status: query.status as SalesOrderStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesOrder.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              salesperson: { select: { id: true, displayName: true } },
              warehouse: { select: { id: true, code: true, name: true } },
              linkedPurchaseRequest: { select: { id: true, requestNumber: true, status: true } },
              items: {
                include: {
                  product: { select: { id: true, sku: true, name: true, itemType: true, trackInventory: true } },
                },
                orderBy: { lineNumber: 'asc' },
              },
            },
            orderBy: [{ orderDate: 'desc' }, { id: 'desc' }],
          }),
          tx.salesOrder.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createSalesOrder(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesOrderDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_ORDER_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const idemKey = dto.idempotencyKey?.trim() || `SO-${crypto.randomUUID()}`;
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const dup = await tx.salesOrder.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) throw new ConflictException(`Duplicate sales order prevented for '${idemKey}'`);

        const [company, customer] = await Promise.all([
          tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
          tx.crmParty.findFirst({
            where: { id: dto.customerId, companyId: dto.companyId, deletedAt: null },
          }),
        ]);
        if (!company || !customer) throw new NotFoundException('Company or customer not found');

        const orderDate = dto.orderDate ? new Date(dto.orderDate) : new Date();
        const txCurr = (dto.currency || customer.currency || company.baseCurrency).toUpperCase();
        const fxRate = await this.accountingLedgerService.resolveExchangeRate(
          tx,
          dto.companyId,
          txCurr,
          company.baseCurrency,
          orderDate,
          dto.exchangeRate,
        );

        const resolvedLines = await this.resolveLinesInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          priceListId: dto.priceListId,
          lines: dto.lines,
        });
        const totals = aggregateSalesDocumentTotals(resolvedLines, fxRate);

        const order = await tx.salesOrder.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            orderNumber: generateRecordCode('SO'),
            customerId: customer.id,
            leadId: dto.leadId ?? null,
            salespersonUserId: dto.salespersonUserId ?? actor.userId,
            warehouseId: dto.warehouseId ?? null,
            priceListId: dto.priceListId ?? null,
            status: SalesOrderStatus.DRAFT,
            orderDate,
            expectedDeliveryDate: dto.expectedDeliveryDate ? new Date(dto.expectedDeliveryDate) : null,
            currency: txCurr,
            exchangeRate: fxRate,
            subtotal: totals.subtotal,
            discountAmount: totals.discountAmount,
            taxAmount: totals.taxAmount,
            totalAmount: totals.totalAmount,
            baseTotalAmount: totals.baseTotalAmount,
            shippingAddress: dto.shippingAddress?.trim() ?? null,
            notes: dto.notes?.trim() ?? null,
            idempotencyKey: idemKey,
            createdByUserId: actor.userId,
          },
        });

        for (const item of resolvedLines) {
          await tx.salesOrderItem.create({
            data: {
              companyId: dto.companyId,
              salesOrderId: order.id,
              lineNumber: item.lineNumber,
              productId: item.productId,
              variantId: item.variantId,
              taxRateId: item.taxRateId,
              description: item.description,
              orderedQuantity: item.quantity,
              unitPrice: item.unitPrice,
              discountPercent: item.discountPercent,
              discountAmount: item.discountAmount,
              netAmount: item.netAmount,
              taxAmount: item.taxAmount,
              lineTotal: item.lineTotal,
            },
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'SALES_ORDER_CREATED',
            resourceType: 'sales_order',
            resourceId: order.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return tx.salesOrder.findUnique({
          where: { id: order.id },
          include: { customer: true, warehouse: true, items: true },
        });
      },
    );
  }

  async confirmSalesOrder(
    tenantId: string,
    orderId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ConfirmSalesOrderDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.salesOrder.findFirst({ where: { id: orderId, tenantId } });
      if (!existing) throw new NotFoundException('Sales order was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_ORDER_CONFIRM, {
        companyId: existing.companyId,
        branchId: existing.branchId,
      });

      return this.confirmOrderInTx(tx, { tenantId, orderId, actor, dto, meta });
    });

    await this.dispatchAll(result.events);
    return result.order;
  }

  async confirmOrderInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      orderId: string;
      actor: AuthenticatedUser;
      dto: ConfirmSalesOrderDto;
      meta: RequestClientMeta;
    },
  ) {
    const order = await tx.salesOrder.findFirst({
      where: { id: params.orderId, tenantId: params.tenantId },
      include: {
        customer: true,
        items: { include: { product: true }, orderBy: { lineNumber: 'asc' } },
      },
    });
    if (!order) throw new NotFoundException('Sales order was not found');
    if (order.status !== SalesOrderStatus.DRAFT) {
      throw new BadRequestException(`Cannot confirm sales order in status '${order.status}'`);
    }

    // Atomically claim DRAFT -> CONFIRMED inside the DB lock before reserving inventory
    const claimed = await tx.salesOrder.updateMany({
      where: { id: order.id, status: SalesOrderStatus.DRAFT },
      data: { status: SalesOrderStatus.CONFIRMED },
    });
    if (claimed.count === 0) {
      throw new ConflictException(`Sales order '${order.orderNumber}' was already confirmed concurrently`);
    }

    const events: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    const reserveRequested = params.dto.reserveStock ?? true;
    const createBackorderPr = params.dto.createBackorderPr ?? true;
    const targetWhId =
      order.warehouseId ??
      (
        await tx.warehouse.findFirst({
          where: { companyId: order.companyId, isActive: true, deletedAt: null },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        })
      )?.id ??
      null;

    const shortItemsForProcurement: Array<{
      productId: string;
      variantId?: string;
      requestedQuantity: number;
      estimatedUnitCost: number;
      notes: string;
    }> = [];

    if (reserveRequested && targetWhId) {
      for (const item of order.items) {
        if (item.product.itemType === ProductItemType.SERVICE || !item.product.trackInventory) {
          continue;
        }
        const qtyNeeded = Number(item.orderedQuantity);
        const variantKey = item.variantId ?? 'DEFAULT';
        const balance = await tx.stockBalance.findUnique({
          where: {
            warehouseId_productId_variantKey: {
              warehouseId: targetWhId,
              productId: item.productId,
              variantKey,
            },
          },
        });
        const available = balance
          ? Math.max(0, Number((Number(balance.quantityOnHand) - Number(balance.quantityReserved)).toFixed(3)))
          : 0;

        const qtyToReserve = item.product.allowNegativeStock
          ? qtyNeeded
          : Math.min(qtyNeeded, available);

        if (qtyToReserve > 0) {
          const resOut = await this.inventoryService.reserveStockInTx(
            tx,
            params.tenantId,
            params.actor,
            {
              companyId: order.companyId,
              warehouseId: targetWhId,
              productId: item.productId,
              variantId: item.variantId ?? undefined,
              quantity: qtyToReserve,
              referenceType: 'SALES_ORDER',
              referenceId: order.orderNumber,
              idempotencyKey: `SO-RES:${order.id}:${item.id}`,
            },
            params.meta,
          );
          events.push(...resOut.events);
          await tx.salesOrderItem.update({
            where: { id: item.id },
            data: { reservedQuantity: qtyToReserve, stockReservationId: resOut.reservation.id },
          });
        }

        const shortage = Number((qtyNeeded - qtyToReserve).toFixed(3));
        if (shortage > 0) {
          if (!createBackorderPr) {
            throw new BadRequestException(
              `Insufficient available stock for SKU '${item.product.sku}' (available: ${available}, needed: ${qtyNeeded})`,
            );
          }
          shortItemsForProcurement.push({
            productId: item.productId,
            variantId: item.variantId ?? undefined,
            requestedQuantity: shortage,
            estimatedUnitCost: Number(item.product.costPrice),
            notes: `Auto backorder for ${order.orderNumber}`,
          });
        }
      }
    }

    let linkedPrId: string | null = null;
    if (shortItemsForProcurement.length > 0 && targetWhId) {
      const pr = await this.procurementService.createPurchaseRequestInTx(
        tx,
        params.tenantId,
        params.actor,
        {
          companyId: order.companyId,
          warehouseId: targetWhId,
          preferredSupplierId: params.dto.preferredSupplierId,
          submitImmediately: true,
          neededByDate: order.expectedDeliveryDate?.toISOString(),
          notes: `Backorder Requisition from Sales Order ${order.orderNumber}`,
          items: shortItemsForProcurement,
        },
        params.meta,
      );
      linkedPrId = pr?.id ?? null;

      if (pr) {
        await this.notificationsService.emitInTx(tx, {
          tenantId: params.tenantId,
          companyId: order.companyId,
          branchId: order.branchId,
          category: NotificationCategory.PROCUREMENT,
          eventType: 'sales.order.backorder_pr_created',
          title: `Backorder PR Created: ${pr.requestNumber}`,
          message: `Stock shortage on ${order.orderNumber} triggered Purchase Request ${pr.requestNumber}.`,
          resourceType: 'purchase_request',
          resourceId: pr.id,
        });
      }
    }

    await tx.salesOrder.update({
      where: { id: order.id },
      data: {
        status: SalesOrderStatus.CONFIRMED,
        warehouseId: targetWhId,
        confirmedAt: new Date(),
        confirmedByUserId: params.actor.userId,
        ...(linkedPrId ? { linkedPurchaseRequestId: linkedPrId } : {}),
      },
    });

    await tx.crmActivity.create({
      data: {
        tenantId: params.tenantId,
        companyId: order.companyId,
        branchId: order.branchId,
        partyId: order.customerId,
        leadId: order.leadId,
        activityType: 'STAGE_CHANGE',
        subject: `Sales Order ${order.orderNumber} confirmed`,
        body: linkedPrId
          ? `Order confirmed with stock reserved & backorder Purchase Request generated.`
          : `Order confirmed and warehouse inventory reserved.`,
        createdByUserId: params.actor.userId,
      },
    });

    const evt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId: params.tenantId,
      companyId: order.companyId,
      branchId: order.branchId,
      aggregateType: 'SALES_ORDER',
      aggregateId: order.id,
      eventName: DOMAIN_EVENT_NAMES.SALES_ORDER_CONFIRMED,
      correlationId: params.meta.requestId,
      idempotencyKey: `EVT:SO-CONF:${order.id}`,
      payload: {
        salesOrderId: order.id,
        orderNumber: order.orderNumber,
        linkedPurchaseRequestId: linkedPrId,
      },
    });
    events.push(evt);

    await this.notificationsService.emitInTx(tx, {
      tenantId: params.tenantId,
      companyId: order.companyId,
      branchId: order.branchId,
      recipientUserId: order.salespersonUserId ?? order.createdByUserId,
      category: NotificationCategory.SALES,
      eventType: DOMAIN_EVENT_NAMES.SALES_ORDER_CONFIRMED,
      title: `Sales Order Confirmed: ${order.orderNumber}`,
      message: `${order.customer.name} · ${Number(order.totalAmount).toFixed(2)} ${order.currency}.`,
      resourceType: 'sales_order',
      resourceId: order.id,
    });

    const hydrated = await tx.salesOrder.findUnique({
      where: { id: order.id },
      include: {
        customer: true,
        warehouse: true,
        linkedPurchaseRequest: { include: { items: true } },
        items: true,
      },
    });

    return { order: hydrated!, events };
  }

  async cancelSalesOrder(
    tenantId: string,
    orderId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CancelSalesOrderDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { id: orderId, tenantId },
        include: { items: true },
      });
      if (!order) throw new NotFoundException('Sales order was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_ORDER_CANCEL, {
        companyId: order.companyId,
        branchId: order.branchId,
      });

      if (order.status === SalesOrderStatus.CANCELLED) {
        throw new BadRequestException('Sales order is already cancelled');
      }
      if (
        order.items.some((i) => Number(i.deliveredQuantity) > 0 || Number(i.invoicedQuantity) > 0)
      ) {
        throw new BadRequestException(
          'Cannot cancel an order that already has deliveries or issued invoices; issue a Sales Return or Credit Note instead',
        );
      }

      const events: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      for (const item of order.items) {
        if (item.stockReservationId) {
          const resRow = await tx.stockReservation.findUnique({
            where: { id: item.stockReservationId },
          });
          if (resRow && resRow.status === StockReservationStatus.ACTIVE) {
            const rel = await this.inventoryService.releaseReservationInTx(
              tx,
              tenantId,
              actor,
              resRow.id,
              meta,
            );
            events.push(...rel.events);
          }
        }
        await tx.salesOrderItem.update({
          where: { id: item.id },
          data: { reservedQuantity: 0 },
        });
      }

      const cancelled = await tx.salesOrder.update({
        where: { id: order.id },
        data: {
          status: SalesOrderStatus.CANCELLED,
          cancelledAt: new Date(),
          cancelReason: dto.reason.trim(),
        },
        include: { customer: true, items: true },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: order.companyId,
        branchId: order.branchId,
        aggregateType: 'SALES_ORDER',
        aggregateId: order.id,
        eventName: DOMAIN_EVENT_NAMES.SALES_ORDER_CANCELLED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:SO-CANCEL:${order.id}`,
        payload: { salesOrderId: order.id, orderNumber: order.orderNumber, reason: dto.reason.trim() },
      });
      events.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: order.companyId,
        branchId: order.branchId,
        recipientUserId: order.salespersonUserId ?? order.createdByUserId,
        category: NotificationCategory.SALES,
        eventType: DOMAIN_EVENT_NAMES.SALES_ORDER_CANCELLED,
        title: `Sales Order Cancelled: ${order.orderNumber}`,
        message: `Reason: ${dto.reason.trim()} · Reservations released.`,
        resourceType: 'sales_order',
        resourceId: order.id,
      });

      return { cancelled, events };
    });

    await this.dispatchAll(result.events);
    return result.cancelled;
  }
}
