import crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  ArApDocumentStatus,
  ArApDocumentType,
  AuditOutcome,
  NotificationCategory,
  PaymentMethod,
  PaymentType,
  Prisma,
  ProductItemType,
  SalesCommissionTrigger,
  SalesCreditNoteStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesRefundStatus,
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
import { AccountingSubledgerService } from '../../accounting/services/accounting-subledger.service';
import { convertToBaseCurrency, roundMoney } from '../../accounting/utils/accounting-math';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AllocateSalesPaymentDto,
  CreateSalesCreditNoteDto,
  CreateSalesInvoiceDto,
  CreateSalesRefundRequestDto,
  ProcessRefundDto,
  RecordSalesPaymentDto,
  RejectRefundDto,
  SalesScopeQueryDto,
} from '../dto/sales.dto';
import {
  aggregateSalesDocumentTotals,
  calculateSalesLineAmounts,
} from '../utils/sales-math';
import { SalesOrdersService } from './sales-orders.service';
import { SalesReportsService } from './sales-reports.service';

@Injectable()
export class SalesBillingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly accountingLedgerService: AccountingLedgerService,
    private readonly accountingSubledgerService: AccountingSubledgerService,
    private readonly salesOrdersService: SalesOrdersService,
    private readonly salesReportsService: SalesReportsService,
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
  // Sales Invoices & Automatic Accounting Entry Generation
  // ===========================================================================

  async listInvoices(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_INVOICE_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesInvoiceWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(query.status ? { status: query.status as SalesInvoiceStatus } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesInvoice.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              salesOrder: { select: { id: true, orderNumber: true, salespersonUserId: true } },
              arInvoice: { select: { id: true, invoiceNumber: true, balanceAmount: true, status: true } },
              journalEntry: { select: { id: true, entryNumber: true, status: true } },
              items: {
                include: {
                  product: { select: { id: true, sku: true, name: true, unitOfMeasure: true } },
                  taxRate: { select: { id: true, code: true, name: true, ratePercent: true } },
                },
                orderBy: { lineNumber: 'asc' },
              },
            },
            orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
          }),
          tx.salesInvoice.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async generateInvoice(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesInvoiceDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `SINV-${crypto.randomUUID()}`;

    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const order = dto.salesOrderId
        ? await tx.salesOrder.findFirst({
            where: { id: dto.salesOrderId, tenantId },
            include: {
              customer: true,
              items: {
                include: { product: true, deliveryItems: true },
                orderBy: { lineNumber: 'asc' },
              },
            },
          })
        : null;

      if (dto.salesOrderId && !order) {
        throw new NotFoundException('Source sales order was not found');
      }

      const companyId = order?.companyId ?? dto.companyId;
      const branchId = order?.branchId ?? dto.branchId;
      const customerId = order?.customerId ?? dto.customerId;
      if (!companyId || !customerId) {
        throw new BadRequestException('Provide salesOrderId or both companyId and customerId');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_INVOICE_MANAGE, {
        companyId,
        branchId,
      });
      await assertCompanyAndBranchBelongToTenant(tx, tenantId, companyId, branchId);

      const dup = await tx.salesInvoice.findUnique({
        where: { companyId_idempotencyKey: { companyId, idempotencyKey: idemKey } },
      });
      if (dup) throw new ConflictException(`Duplicate sales invoice prevented for '${idemKey}'`);

      if (order && order.status === SalesOrderStatus.CANCELLED) {
        throw new BadRequestException('Cannot invoice a cancelled sales order');
      }

      const [company, customer] = await Promise.all([
        tx.company.findFirst({ where: { id: companyId, tenantId, deletedAt: null } }),
        tx.crmParty.findFirst({ where: { id: customerId, companyId, deletedAt: null } }),
      ]);
      if (!company || !customer) throw new NotFoundException('Company or customer not found');

      const issueDate = dto.issueDate ? new Date(dto.issueDate) : new Date();
      const dueDate = dto.dueDate
        ? new Date(dto.dueDate)
        : new Date(issueDate.getTime() + (customer.paymentTermsDays || 15) * 86_400_000);
      const txCurr = (dto.currency || order?.currency || customer.currency || company.baseCurrency).toUpperCase();
      const fxRate = await this.accountingLedgerService.resolveExchangeRate(
        tx,
        companyId,
        txCurr,
        company.baseCurrency,
        issueDate,
        dto.exchangeRate ?? (order ? Number(order.exchangeRate) : undefined),
      );

      const invoiceLinesToPersist: Array<{
        lineNumber: number;
        orderItemId?: string;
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
        cogsAmount: number;
      }> = [];

      let primaryTaxRateId: string | null = null;

      if (order) {
        const requestedMap = new Map(
          (dto.orderItems ?? []).map((x) => [x.salesOrderItemId, x.quantity]),
        );

        let lineNo = 0;
        for (const soi of order.items) {
          const remainingQty = Number(
            (Number(soi.orderedQuantity) - Number(soi.invoicedQuantity)).toFixed(3),
          );
          if (remainingQty <= 0) continue;

          const qtyToInvoice = dto.orderItems
            ? (requestedMap.get(soi.id) ?? 0)
            : remainingQty;
          if (qtyToInvoice <= 0) continue;

          if (qtyToInvoice > remainingQty) {
            throw new BadRequestException(
              `Cannot invoice ${qtyToInvoice} of '${soi.description}'; remaining uninvoiced quantity is ${remainingQty}`,
            );
          }

          lineNo += 1;
          if (!primaryTaxRateId && soi.taxRateId) {
            primaryTaxRateId = soi.taxRateId;
          }
          const taxRate = soi.taxRateId
            ? await tx.taxRate.findFirst({ where: { id: soi.taxRateId, companyId } })
            : null;
          const amounts = calculateSalesLineAmounts({
            quantity: qtyToInvoice,
            unitPrice: Number(soi.unitPrice),
            discountPercent: Number(soi.discountPercent),
            taxRatePercent: taxRate ? Number(taxRate.ratePercent) : 0,
            isTaxInclusive: taxRate?.isInclusive ?? false,
          });

          const unitCost = await this.resolveUnitCostForOrderItemInTx(tx, {
            companyId,
            warehouseId: order.warehouseId,
            orderItem: soi,
          });
          const lineCogs = roundMoney(qtyToInvoice * unitCost);

          invoiceLinesToPersist.push({
            lineNumber: lineNo,
            orderItemId: soi.id,
            productId: soi.productId,
            variantId: soi.variantId,
            taxRateId: soi.taxRateId,
            description: soi.description,
            quantity: qtyToInvoice,
            unitPrice: Number(soi.unitPrice),
            discountPercent: Number(soi.discountPercent),
            discountAmount: amounts.discountAmount,
            netAmount: amounts.netAmount,
            taxAmount: amounts.taxAmount,
            lineTotal: amounts.lineTotal,
            cogsAmount: lineCogs,
          });
        }

        if (invoiceLinesToPersist.length === 0) {
          throw new BadRequestException('No remaining uninvoiced items on this sales order');
        }
      } else {
        if (!dto.lines || dto.lines.length === 0) {
          throw new BadRequestException('Provide lines when generating a standalone invoice');
        }
        const resolved = await this.salesOrdersService.resolveLinesInTx(tx, {
          tenantId,
          companyId,
          lines: dto.lines,
        });
        for (const item of resolved) {
          if (!primaryTaxRateId && item.taxRateId) primaryTaxRateId = item.taxRateId;
          const prod = await tx.product.findUnique({ where: { id: item.productId } });
          const unitCost =
            prod && prod.itemType !== ProductItemType.SERVICE && prod.trackInventory
              ? Number(prod.costPrice)
              : 0;
          invoiceLinesToPersist.push({
            ...item,
            cogsAmount: roundMoney(item.quantity * unitCost),
          });
        }
      }

      const totals = aggregateSalesDocumentTotals(invoiceLinesToPersist, fxRate);
      const totalCogs = roundMoney(
        invoiceLinesToPersist.reduce((sum, l) => sum + l.cogsAmount, 0),
      );
      const invoiceNumber = generateRecordCode('SINV');

      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      let arInvoiceId: string | null = null;
      let journalEntryId: string | null = null;

      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        companyId,
        actor.userId,
        issueDate,
      );

      if (accReady.enabled) {
        const arRes = await this.accountingSubledgerService.createArInvoiceInTx(
          tx,
          tenantId,
          actor,
          {
            companyId,
            branchId: branchId ?? undefined,
            partyId: customer.id,
            documentType: ArApDocumentType.INVOICE,
            issueDate: issueDate.toISOString(),
            dueDate: dueDate.toISOString(),
            currency: txCurr,
            exchangeRate: fxRate,
            amount: totals.totalAmount,
            taxRateId: primaryTaxRateId ?? undefined,
            cogsAmount: totalCogs,
            referenceNumber: invoiceNumber,
            notes: dto.notes?.trim() || `Sales Invoice ${invoiceNumber}`,
            idempotencyKey: `AR:${idemKey}`,
          },
          meta,
          {
            subtotalOverride: totals.subtotal,
            taxAmountOverride: totals.taxAmount,
          },
        );
        arInvoiceId = arRes.invoice.id;
        journalEntryId = arRes.invoice.journalEntryId ?? null;
        committedEvents.push(...arRes.committedEvents);
      }

      const invoice = await tx.salesInvoice.create({
        data: {
          tenantId,
          companyId,
          branchId: branchId ?? null,
          invoiceNumber,
          salesOrderId: order?.id ?? null,
          customerId: customer.id,
          status: SalesInvoiceStatus.ISSUED,
          issueDate,
          dueDate,
          currency: txCurr,
          exchangeRate: fxRate,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          totalAmount: totals.totalAmount,
          baseTotalAmount: totals.baseTotalAmount,
          cogsAmount: totalCogs,
          paidAmount: 0,
          creditedAmount: 0,
          balanceAmount: totals.totalAmount,
          arInvoiceId,
          journalEntryId,
          notes: dto.notes?.trim() ?? null,
          idempotencyKey: idemKey,
          createdByUserId: actor.userId,
        },
      });

      for (const line of invoiceLinesToPersist) {
        await tx.salesInvoiceItem.create({
          data: {
            companyId,
            salesInvoiceId: invoice.id,
            lineNumber: line.lineNumber,
            productId: line.productId,
            variantId: line.variantId,
            taxRateId: line.taxRateId,
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
            discountPercent: line.discountPercent,
            discountAmount: line.discountAmount,
            netAmount: line.netAmount,
            taxAmount: line.taxAmount,
            lineTotal: line.lineTotal,
            cogsAmount: line.cogsAmount,
          },
        });

        if (line.orderItemId) {
          const soi = await tx.salesOrderItem.findUnique({ where: { id: line.orderItemId } });
          if (soi) {
            await tx.salesOrderItem.update({
              where: { id: soi.id },
              data: {
                invoicedQuantity: Number((Number(soi.invoicedQuantity) + line.quantity).toFixed(3)),
              },
            });
          }
        }
      }

      if (order) {
        const refreshedItems = await tx.salesOrderItem.findMany({ where: { salesOrderId: order.id } });
        const allInvoiced = refreshedItems.every(
          (i) => Number(i.invoicedQuantity) >= Number(i.orderedQuantity),
        );
        const nextOrderStatus =
          allInvoiced && order.status === SalesOrderStatus.DELIVERED
            ? SalesOrderStatus.COMPLETED
            : allInvoiced
              ? SalesOrderStatus.INVOICED
              : order.status;

        await tx.salesOrder.update({
          where: { id: order.id },
          data: {
            invoicedAmount: roundMoney(Number(order.invoicedAmount) + totals.totalAmount),
            status: nextOrderStatus,
          },
        });
      }

      if ((dto.autoCalculateCommission ?? true) && order?.salespersonUserId) {
        const commRes = await this.salesReportsService.calculateCommissionInTx(tx, {
          tenantId,
          actor,
          companyId,
          branchId: branchId ?? null,
          salespersonUserId: order.salespersonUserId,
          salesInvoiceId: invoice.id,
          salesOrderId: order.id,
          triggerFilter: SalesCommissionTrigger.ON_INVOICE,
          meta,
        });
        committedEvents.push(...commRes.events);
      }

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId,
        branchId: branchId ?? null,
        aggregateType: 'SALES_INVOICE',
        aggregateId: invoice.id,
        eventName: DOMAIN_EVENT_NAMES.SALES_INVOICE_ISSUED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:SINV:${invoice.id}`,
        payload: {
          salesInvoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
          totalAmount: totals.totalAmount,
          cogsAmount: totalCogs,
          arInvoiceId,
          journalEntryId,
        },
      });
      committedEvents.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId,
        branchId: branchId ?? null,
        recipientUserId: order?.salespersonUserId ?? actor.userId,
        category: NotificationCategory.SALES,
        eventType: DOMAIN_EVENT_NAMES.SALES_INVOICE_ISSUED,
        title: `Invoice Issued: ${invoiceNumber}`,
        message: `${customer.name} · ${totals.totalAmount.toFixed(2)} ${txCurr}${journalEntryId ? ' · GL Posted' : ''}`,
        resourceType: 'sales_invoice',
        resourceId: invoice.id,
      });

      await this.auditService.record(
        {
          tenantId,
          companyId,
          branchId: branchId ?? undefined,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'SALES_INVOICE_ISSUED',
          resourceType: 'sales_invoice',
          resourceId: invoice.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      const hydrated = await tx.salesInvoice.findUnique({
        where: { id: invoice.id },
        include: {
          customer: true,
          salesOrder: true,
          arInvoice: true,
          journalEntry: true,
          items: { include: { product: true, taxRate: true }, orderBy: { lineNumber: 'asc' } },
        },
      });
      return { invoice: hydrated!, committedEvents };
    });

    await this.dispatchAll(result.committedEvents);
    return result.invoice;
  }

  async getPrintableInvoice(
    tenantId: string,
    invoiceId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const inv = await tx.salesInvoice.findFirst({
        where: { id: invoiceId, tenantId },
        include: {
          company: true,
          branch: true,
          customer: true,
          salesOrder: { select: { id: true, orderNumber: true, shippingAddress: true } },
          arInvoice: { select: { id: true, invoiceNumber: true, status: true } },
          journalEntry: { select: { id: true, entryNumber: true, status: true } },
          allocations: {
            include: {
              salesPayment: {
                select: { id: true, receiptNumber: true, paymentDate: true, paymentMethod: true, amount: true },
              },
            },
          },
          items: {
            include: {
              product: { select: { id: true, sku: true, name: true, unitOfMeasure: true } },
              taxRate: { select: { id: true, code: true, name: true, ratePercent: true } },
            },
            orderBy: { lineNumber: 'asc' },
          },
        },
      });
      if (!inv) throw new NotFoundException('Sales invoice was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_INVOICE_READ, {
        companyId: inv.companyId,
        branchId: inv.branchId,
      });

      return {
        documentType: 'INVOICE',
        generatedAt: new Date().toISOString(),
        invoice: inv,
      };
    });
  }

  // ===========================================================================
  // Partial Payments, Allocations & Customer Receipts
  // ===========================================================================

  async listPayments(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_INVOICE_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesPaymentWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.customerId ? { customerId: query.customerId } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesPayment.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true, email: true } },
              bankAccount: { select: { id: true, code: true, name: true, currency: true } },
              accountingPayment: { select: { id: true, paymentNumber: true, journalEntryId: true } },
              allocations: {
                include: {
                  salesInvoice: {
                    select: { id: true, invoiceNumber: true, totalAmount: true, balanceAmount: true, status: true },
                  },
                },
              },
            },
            orderBy: [{ paymentDate: 'desc' }, { id: 'desc' }],
          }),
          tx.salesPayment.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async recordPayment(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: RecordSalesPaymentDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_PAYMENT_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const idemKey = dto.idempotencyKey?.trim() || `SPAY-${crypto.randomUUID()}`;
    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const dup = await tx.salesPayment.findUnique({
          where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
        });
        if (dup) throw new ConflictException(`Duplicate payment prevented for '${idemKey}'`);

        const [company, customer] = await Promise.all([
          tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
          tx.crmParty.findFirst({ where: { id: dto.customerId, companyId: dto.companyId, deletedAt: null } }),
        ]);
        if (!company || !customer) throw new NotFoundException('Company or customer not found');

        const paymentDate = dto.paymentDate ? new Date(dto.paymentDate) : new Date();
        const txCurr = (dto.currency || customer.currency || company.baseCurrency).toUpperCase();
        const fxRate = await this.accountingLedgerService.resolveExchangeRate(
          tx,
          dto.companyId,
          txCurr,
          company.baseCurrency,
          paymentDate,
          dto.exchangeRate,
        );
        const amount = roundMoney(dto.amount);
        const baseAmount = convertToBaseCurrency(amount, fxRate);

        const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
          tx,
          tenantId,
          dto.companyId,
          actor.userId,
          paymentDate,
        );
        const effectiveBankId = dto.bankAccountId ?? accReady.defaultBankAccountId ?? null;

        const committedEvents: Array<{
          id: string;
          tenantId: string;
          companyId: string;
          eventName: string;
          aggregateType: string;
          aggregateId: string;
        }> = [];

        let accountingPaymentId: string | null = null;
        if (accReady.enabled && effectiveBankId) {
          const payRes = await this.accountingSubledgerService.createPaymentInTx(
            tx,
            tenantId,
            actor,
            {
              companyId: dto.companyId,
              branchId: dto.branchId,
              paymentType: PaymentType.CUSTOMER_RECEIPT,
              partyId: customer.id,
              bankAccountId: effectiveBankId,
              paymentMethod: dto.paymentMethod ?? PaymentMethod.BANK_TRANSFER,
              paymentDate: paymentDate.toISOString(),
              currency: txCurr,
              exchangeRate: fxRate,
              amount,
              referenceNumber: dto.referenceNumber,
              notes: dto.notes,
              idempotencyKey: `ACC:${idemKey}`,
            },
            meta,
          );
          accountingPaymentId = payRes.payment.id;
          committedEvents.push(...payRes.committedEvents);
        }

        const receiptNumber = generateRecordCode('RCPT');
        const salesPayment = await tx.salesPayment.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            receiptNumber,
            customerId: customer.id,
            bankAccountId: effectiveBankId,
            paymentMethod: dto.paymentMethod ?? PaymentMethod.BANK_TRANSFER,
            paymentDate,
            currency: txCurr,
            exchangeRate: fxRate,
            amount,
            baseAmount,
            unallocatedAmount: amount,
            referenceNumber: dto.referenceNumber?.trim() ?? null,
            notes: dto.notes?.trim() ?? null,
            accountingPaymentId,
            idempotencyKey: idemKey,
            createdByUserId: actor.userId,
          },
        });

        if (dto.allocations && dto.allocations.length > 0) {
          const allocEvts = await this.applySalesAllocationsInTx(tx, {
            tenantId,
            companyId: dto.companyId,
            baseCurrency: company.baseCurrency,
            salesPaymentId: salesPayment.id,
            actor,
            allocations: dto.allocations,
            meta,
          });
          committedEvents.push(...allocEvts);
        }

        const evt = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId ?? null,
          aggregateType: 'SALES_PAYMENT',
          aggregateId: salesPayment.id,
          eventName: DOMAIN_EVENT_NAMES.SALES_PAYMENT_RECORDED,
          correlationId: meta.requestId,
          idempotencyKey: `EVT:SPAY:${salesPayment.id}`,
          payload: {
            salesPaymentId: salesPayment.id,
            receiptNumber,
            amount,
            currency: txCurr,
            accountingPaymentId,
          },
        });
        committedEvents.push(evt);

        await this.notificationsService.emitInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId ?? null,
          recipientUserId: actor.userId,
          category: NotificationCategory.SALES,
          eventType: DOMAIN_EVENT_NAMES.SALES_PAYMENT_RECORDED,
          title: `Payment Received: ${receiptNumber}`,
          message: `${customer.name} · ${amount.toFixed(2)} ${txCurr}.`,
          resourceType: 'sales_payment',
          resourceId: salesPayment.id,
        });

        const hydrated = await tx.salesPayment.findUnique({
          where: { id: salesPayment.id },
          include: {
            customer: true,
            bankAccount: true,
            accountingPayment: true,
            allocations: { include: { salesInvoice: true } },
          },
        });
        return { payment: hydrated!, committedEvents };
      },
    );

    await this.dispatchAll(result.committedEvents);
    return result.payment;
  }

  async allocatePayment(
    tenantId: string,
    salesPaymentId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AllocateSalesPaymentDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const payment = await tx.salesPayment.findFirst({ where: { id: salesPaymentId, tenantId } });
      if (!payment) throw new NotFoundException('Sales payment was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_PAYMENT_MANAGE, {
        companyId: payment.companyId,
        branchId: payment.branchId,
      });

      const company = await tx.company.findUnique({ where: { id: payment.companyId } });
      const evts = await this.applySalesAllocationsInTx(tx, {
        tenantId,
        companyId: payment.companyId,
        baseCurrency: company?.baseCurrency ?? 'USD',
        salesPaymentId: payment.id,
        actor,
        allocations: dto.allocations,
        meta,
      });

      const hydrated = await tx.salesPayment.findUnique({
        where: { id: payment.id },
        include: {
          customer: true,
          allocations: { include: { salesInvoice: true } },
        },
      });
      return { payment: hydrated!, evts };
    });

    await this.dispatchAll(result.evts);
    return result.payment;
  }

  private async applySalesAllocationsInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      baseCurrency: string;
      salesPaymentId: string;
      actor: AuthenticatedUser;
      allocations: Array<{ salesInvoiceId: string; allocatedAmount: number }>;
      meta: RequestClientMeta;
    },
  ) {
    const payment = await tx.salesPayment.findFirst({
      where: { id: params.salesPaymentId, companyId: params.companyId },
    });
    if (!payment) throw new NotFoundException('Sales payment not found');

    let remaining = Number(payment.unallocatedAmount);
    const fxRate = Number(payment.exchangeRate) || 1;
    const arAllocations: Array<{ arInvoiceId: string; allocatedAmount: number }> = [];
    const committedEvents: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    for (const line of params.allocations) {
      const amt = roundMoney(line.allocatedAmount);
      if (amt <= 0 || amt > remaining) {
        throw new BadRequestException(
          `Allocation ${amt} exceeds remaining unallocated payment amount (${remaining})`,
        );
      }

      const inv = await tx.salesInvoice.findFirst({
        where: { id: line.salesInvoiceId, companyId: params.companyId },
        include: { salesOrder: { select: { id: true, salespersonUserId: true, paidAmount: true } } },
      });
      if (!inv) throw new NotFoundException(`Target sales invoice '${line.salesInvoiceId}' not found`);
      if (inv.status === SalesInvoiceStatus.VOIDED) {
        throw new BadRequestException('Cannot allocate payment to a VOIDED invoice');
      }
      if (inv.currency !== payment.currency) {
        throw new BadRequestException(
          `Currency mismatch between payment (${payment.currency}) and invoice (${inv.currency})`,
        );
      }
      const openBal = Number(inv.balanceAmount);
      if (amt > openBal) {
        throw new BadRequestException(
          `Allocation ${amt} exceeds open invoice balance (${openBal}) on ${inv.invoiceNumber}`,
        );
      }

      await tx.salesPaymentAllocation.create({
        data: {
          companyId: params.companyId,
          salesPaymentId: payment.id,
          salesInvoiceId: inv.id,
          allocatedAmount: amt,
          baseAllocatedAmount: convertToBaseCurrency(amt, fxRate),
        },
      });

      const nextPaid = roundMoney(Number(inv.paidAmount) + amt);
      const nextBalance = roundMoney(openBal - amt);
      const nextStatus =
        nextBalance <= 0 ? SalesInvoiceStatus.PAID : SalesInvoiceStatus.PARTIALLY_PAID;

      // Optimistic CAS prevents concurrent partial payment allocations from over-paying the invoice
      const invUpdate = await tx.salesInvoice.updateMany({
        where: { id: inv.id, balanceAmount: openBal },
        data: {
          paidAmount: nextPaid,
          balanceAmount: nextBalance,
          status: nextStatus,
        },
      });
      if (invUpdate.count === 0) {
        throw new ConflictException(
          `Concurrent allocation collision on sales invoice '${inv.invoiceNumber}'; retry request`,
        );
      }

      if (inv.salesOrder) {
        await tx.salesOrder.update({
          where: { id: inv.salesOrder.id },
          data: {
            paidAmount: roundMoney(Number(inv.salesOrder.paidAmount) + amt),
          },
        });
      }

      if (inv.arInvoiceId && payment.accountingPaymentId) {
        arAllocations.push({ arInvoiceId: inv.arInvoiceId, allocatedAmount: amt });
      }

      if (nextStatus === SalesInvoiceStatus.PAID && inv.salesOrder?.salespersonUserId) {
        const commRes = await this.salesReportsService.calculateCommissionInTx(tx, {
          tenantId: params.tenantId,
          actor: params.actor,
          companyId: params.companyId,
          branchId: inv.branchId,
          salespersonUserId: inv.salesOrder.salespersonUserId,
          salesInvoiceId: inv.id,
          salesOrderId: inv.salesOrder.id,
          triggerFilter: SalesCommissionTrigger.ON_PAYMENT,
          meta: params.meta,
        });
        committedEvents.push(...commRes.events);
      }

      remaining = roundMoney(remaining - amt);
    }

    const payUpdate = await tx.salesPayment.updateMany({
      where: { id: payment.id, unallocatedAmount: Number(payment.unallocatedAmount) },
      data: { unallocatedAmount: remaining },
    });
    if (payUpdate.count === 0) {
      throw new ConflictException(
        `Concurrent allocation collision on sales payment '${payment.receiptNumber}'; retry request`,
      );
    }

    if (payment.accountingPaymentId && arAllocations.length > 0) {
      const arEvts = await this.accountingSubledgerService.applyPaymentAllocationsInTx(tx, {
        tenantId: params.tenantId,
        companyId: params.companyId,
        baseCurrency: params.baseCurrency,
        paymentId: payment.accountingPaymentId,
        actorUserId: params.actor.userId,
        allocations: arAllocations,
        correlationId: params.meta.requestId,
      });
      committedEvents.push(...arEvts);
    }

    return committedEvents;
  }

  async getPrintableReceipt(
    tenantId: string,
    salesPaymentId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const payment = await tx.salesPayment.findFirst({
        where: { id: salesPaymentId, tenantId },
        include: {
          company: true,
          branch: true,
          customer: true,
          bankAccount: { select: { id: true, code: true, name: true, bankName: true } },
          allocations: {
            include: {
              salesInvoice: {
                select: {
                  id: true,
                  invoiceNumber: true,
                  issueDate: true,
                  totalAmount: true,
                  balanceAmount: true,
                },
              },
            },
          },
        },
      });
      if (!payment) throw new NotFoundException('Customer payment receipt was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_INVOICE_READ, {
        companyId: payment.companyId,
        branchId: payment.branchId,
      });

      return {
        documentType: 'CUSTOMER_RECEIPT',
        generatedAt: new Date().toISOString(),
        receipt: payment,
      };
    });
  }

  // ===========================================================================
  // Credit Notes & Automatic AR/Tax/Revenue Reversal GL Entries
  // ===========================================================================

  async listCreditNotes(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_INVOICE_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesCreditNoteWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesCreditNote.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true } },
              salesInvoice: { select: { id: true, invoiceNumber: true } },
              journalEntry: { select: { id: true, entryNumber: true, status: true } },
              items: true,
            },
            orderBy: [{ issueDate: 'desc' }, { id: 'desc' }],
          }),
          tx.salesCreditNote.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createCreditNote(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesCreditNoteDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_CREDIT_NOTE_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => this.createCreditNoteInTx(tx, tenantId, actor, dto, meta),
    );

    await this.dispatchAll(result.committedEvents);
    return result.creditNote;
  }

  async createCreditNoteInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreateSalesCreditNoteDto,
    meta: RequestClientMeta,
  ) {
    const idemKey = dto.idempotencyKey?.trim() || `SCN-${crypto.randomUUID()}`;
    await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

    const dup = await tx.salesCreditNote.findUnique({
      where: { companyId_idempotencyKey: { companyId: dto.companyId, idempotencyKey: idemKey } },
    });
    if (dup) throw new ConflictException(`Duplicate credit note prevented for '${idemKey}'`);

    const [company, customer, targetInvoice] = await Promise.all([
      tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
      tx.crmParty.findFirst({ where: { id: dto.customerId, companyId: dto.companyId, deletedAt: null } }),
      dto.salesInvoiceId
        ? tx.salesInvoice.findFirst({ where: { id: dto.salesInvoiceId, companyId: dto.companyId } })
        : Promise.resolve(null),
    ]);
    if (!company || !customer) throw new NotFoundException('Company or customer not found');
    if (dto.salesInvoiceId && !targetInvoice) throw new NotFoundException('Target sales invoice not found');

    const issueDate = dto.issueDate ? new Date(dto.issueDate) : new Date();
    const txCurr = (dto.currency || targetInvoice?.currency || company.baseCurrency).toUpperCase();
    if (targetInvoice && targetInvoice.currency !== txCurr) {
      throw new BadRequestException('Credit note currency must match target invoice currency');
    }

    const fxRate = await this.accountingLedgerService.resolveExchangeRate(
      tx,
      dto.companyId,
      txCurr,
      company.baseCurrency,
      issueDate,
      dto.exchangeRate ?? (targetInvoice ? Number(targetInvoice.exchangeRate) : undefined),
    );

    const resolvedLines = await this.salesOrdersService.resolveLinesInTx(tx, {
      tenantId,
      companyId: dto.companyId,
      lines: dto.lines,
    });
    const totals = aggregateSalesDocumentTotals(resolvedLines, fxRate);

    const creditNoteNumber = generateRecordCode('SCN');
    const primaryTaxId = resolvedLines.find((l) => l.taxRateId)?.taxRateId ?? undefined;
    const committedEvents: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    let arCreditNoteId: string | null = null;
    let journalEntryId: string | null = null;

    const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
      tx,
      tenantId,
      dto.companyId,
      actor.userId,
      issueDate,
    );
    if (accReady.enabled) {
      const arRes = await this.accountingSubledgerService.createArInvoiceInTx(
        tx,
        tenantId,
        actor,
        {
          companyId: dto.companyId,
          branchId: dto.branchId,
          partyId: customer.id,
          documentType: ArApDocumentType.CREDIT_NOTE,
          issueDate: issueDate.toISOString(),
          currency: txCurr,
          exchangeRate: fxRate,
          amount: totals.totalAmount,
          taxRateId: primaryTaxId,
          referenceNumber: creditNoteNumber,
          notes: dto.reason.trim(),
          idempotencyKey: `AR-CN:${idemKey}`,
        },
        meta,
        { subtotalOverride: totals.subtotal, taxAmountOverride: totals.taxAmount },
      );
      arCreditNoteId = arRes.invoice.id;
      journalEntryId = arRes.invoice.journalEntryId ?? null;
      committedEvents.push(...arRes.committedEvents);
    }

    const creditNote = await tx.salesCreditNote.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        creditNoteNumber,
        customerId: customer.id,
        salesInvoiceId: targetInvoice?.id ?? null,
        salesReturnId: dto.salesReturnId ?? null,
        status: targetInvoice ? SalesCreditNoteStatus.APPLIED : SalesCreditNoteStatus.ISSUED,
        issueDate,
        currency: txCurr,
        exchangeRate: fxRate,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        totalAmount: totals.totalAmount,
        baseTotalAmount: totals.baseTotalAmount,
        reason: dto.reason.trim(),
        arCreditNoteId,
        journalEntryId,
        idempotencyKey: idemKey,
        createdByUserId: actor.userId,
      },
    });

    for (const item of resolvedLines) {
      await tx.salesCreditNoteItem.create({
        data: {
          companyId: dto.companyId,
          creditNoteId: creditNote.id,
          productId: item.productId,
          variantId: item.variantId,
          taxRateId: item.taxRateId,
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          netAmount: item.netAmount,
          taxAmount: item.taxAmount,
          lineTotal: item.lineTotal,
        },
      });
    }

    if (targetInvoice) {
      const nextCredited = roundMoney(Number(targetInvoice.creditedAmount) + totals.totalAmount);
      const nextBal = Math.max(0, roundMoney(Number(targetInvoice.balanceAmount) - totals.totalAmount));
      await tx.salesInvoice.update({
        where: { id: targetInvoice.id },
        data: {
          creditedAmount: nextCredited,
          balanceAmount: nextBal,
          ...(nextBal <= 0 ? { status: SalesInvoiceStatus.PAID } : {}),
        },
      });

      if (targetInvoice.arInvoiceId) {
        const arInv = await tx.arInvoice.findUnique({ where: { id: targetInvoice.arInvoiceId } });
        if (arInv) {
          const nextArBal = Math.max(0, roundMoney(Number(arInv.balanceAmount) - totals.totalAmount));
          await tx.arInvoice.update({
            where: { id: arInv.id },
            data: {
              balanceAmount: nextArBal,
              ...(nextArBal <= 0 ? { status: ArApDocumentStatus.PAID } : {}),
            },
          });
        }
      }
    }

    const evt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: dto.branchId ?? null,
      aggregateType: 'SALES_CREDIT_NOTE',
      aggregateId: creditNote.id,
      eventName: DOMAIN_EVENT_NAMES.SALES_CREDIT_NOTE_ISSUED,
      correlationId: meta.requestId,
      idempotencyKey: `EVT:SCN:${creditNote.id}`,
      payload: { creditNoteId: creditNote.id, creditNoteNumber, totalAmount: totals.totalAmount },
    });
    committedEvents.push(evt);

    const hydrated = await tx.salesCreditNote.findUnique({
      where: { id: creditNote.id },
      include: { customer: true, salesInvoice: true, journalEntry: true, items: true },
    });
    return { creditNote: hydrated!, committedEvents };
  }

  // ===========================================================================
  // Refund Requests (Pending -> Approve / Reject -> Process GL Refund)
  // ===========================================================================

  async listRefundRequests(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_INVOICE_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesRefundRequestWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesRefundRequest.findMany({
            where,
            skip,
            take: limit,
            include: {
              customer: { select: { id: true, code: true, name: true } },
              salesInvoice: { select: { id: true, invoiceNumber: true } },
              creditNote: { select: { id: true, creditNoteNumber: true } },
              bankAccount: { select: { id: true, code: true, name: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.salesRefundRequest.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createRefundRequest(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesRefundRequestDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_ORDER_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const [company, customer] = await Promise.all([
          tx.company.findFirst({ where: { id: dto.companyId, tenantId, deletedAt: null } }),
          tx.crmParty.findFirst({ where: { id: dto.customerId, companyId: dto.companyId, deletedAt: null } }),
        ]);
        if (!company || !customer) throw new NotFoundException('Company or customer not found');

        const txCurr = (dto.currency || customer.currency || company.baseCurrency).toUpperCase();
        const fxRate = await this.accountingLedgerService.resolveExchangeRate(
          tx,
          dto.companyId,
          txCurr,
          company.baseCurrency,
          new Date(),
          dto.exchangeRate,
        );
        const amount = roundMoney(dto.amount);
        const refundNumber = generateRecordCode('SREF');

        const reqRow = await tx.salesRefundRequest.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            refundNumber,
            customerId: customer.id,
            salesInvoiceId: dto.salesInvoiceId ?? null,
            creditNoteId: dto.creditNoteId ?? null,
            bankAccountId: dto.bankAccountId ?? null,
            status: SalesRefundStatus.PENDING,
            refundMethod: dto.refundMethod ?? PaymentMethod.BANK_TRANSFER,
            currency: txCurr,
            exchangeRate: fxRate,
            amount,
            baseAmount: convertToBaseCurrency(amount, fxRate),
            reason: dto.reason.trim(),
            requestedByUserId: actor.userId,
          },
          include: { customer: true, salesInvoice: true, creditNote: true },
        });

        await this.notificationsService.emitInTx(tx, {
          tenantId,
          companyId: dto.companyId,
          branchId: dto.branchId,
          category: NotificationCategory.SALES,
          eventType: 'sales.refund.requested',
          title: `Refund Request Pending: ${refundNumber}`,
          message: `${customer.name} · ${amount.toFixed(2)} ${txCurr} (${dto.reason.trim()}).`,
          resourceType: 'sales_refund_request',
          resourceId: reqRow.id,
        });

        return reqRow;
      },
    );
  }

  async approveRefundRequest(
    tenantId: string,
    refundId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const reqRow = await tx.salesRefundRequest.findFirst({ where: { id: refundId, tenantId } });
      if (!reqRow) throw new NotFoundException('Refund request was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_REFUND_MANAGE, {
        companyId: reqRow.companyId,
        branchId: reqRow.branchId,
      });
      if (reqRow.status !== SalesRefundStatus.PENDING) {
        throw new BadRequestException(`Cannot approve refund request in status '${reqRow.status}'`);
      }

      return tx.salesRefundRequest.update({
        where: { id: reqRow.id },
        data: { status: SalesRefundStatus.APPROVED, approvedByUserId: actor.userId },
      });
    });
  }

  async rejectRefundRequest(
    tenantId: string,
    refundId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: RejectRefundDto,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const reqRow = await tx.salesRefundRequest.findFirst({ where: { id: refundId, tenantId } });
      if (!reqRow) throw new NotFoundException('Refund request was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_REFUND_MANAGE, {
        companyId: reqRow.companyId,
        branchId: reqRow.branchId,
      });
      if (reqRow.status === SalesRefundStatus.PROCESSED) {
        throw new BadRequestException('Processed refund cannot be rejected');
      }

      return tx.salesRefundRequest.update({
        where: { id: reqRow.id },
        data: { status: SalesRefundStatus.REJECTED, rejectedReason: dto.reason.trim() },
      });
    });
  }

  async processRefundRequest(
    tenantId: string,
    refundId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ProcessRefundDto,
    meta: RequestClientMeta,
  ) {
    const result = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const reqRow = await tx.salesRefundRequest.findFirst({
        where: { id: refundId, tenantId },
        include: { customer: true },
      });
      if (!reqRow) throw new NotFoundException('Refund request was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_REFUND_MANAGE, {
        companyId: reqRow.companyId,
        branchId: reqRow.branchId,
      });
      if (reqRow.status !== SalesRefundStatus.APPROVED) {
        throw new BadRequestException(`Refund request must be APPROVED before processing`);
      }

      const now = new Date();
      const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
        tx,
        tenantId,
        reqRow.companyId,
        actor.userId,
        now,
      );
      const bankAccountId = dto.bankAccountId ?? reqRow.bankAccountId ?? accReady.defaultBankAccountId ?? null;

      const committedEvents: Array<{
        id: string;
        tenantId: string;
        companyId: string;
        eventName: string;
        aggregateType: string;
        aggregateId: string;
      }> = [];

      let accountingPaymentId: string | null = null;
      if (accReady.enabled && bankAccountId) {
        const payRes = await this.accountingSubledgerService.createPaymentInTx(
          tx,
          tenantId,
          actor,
          {
            companyId: reqRow.companyId,
            branchId: reqRow.branchId ?? undefined,
            paymentType: PaymentType.CUSTOMER_REFUND,
            partyId: reqRow.customerId,
            bankAccountId,
            paymentMethod: reqRow.refundMethod,
            paymentDate: now.toISOString(),
            currency: reqRow.currency,
            exchangeRate: Number(reqRow.exchangeRate),
            amount: Number(reqRow.amount),
            referenceNumber: reqRow.refundNumber,
            notes: `Customer Refund · ${reqRow.reason}`,
            idempotencyKey: `REFUND:${reqRow.id}`,
          },
          meta,
        );
        accountingPaymentId = payRes.payment.id;
        committedEvents.push(...payRes.committedEvents);
      }

      const updated = await tx.salesRefundRequest.update({
        where: { id: reqRow.id },
        data: {
          status: SalesRefundStatus.PROCESSED,
          bankAccountId,
          accountingPaymentId,
          processedAt: now,
        },
        include: { customer: true, salesInvoice: true, creditNote: true, bankAccount: true },
      });

      const evt = await this.domainEventsService.recordInTransaction(tx, {
        tenantId,
        companyId: reqRow.companyId,
        branchId: reqRow.branchId,
        aggregateType: 'SALES_REFUND',
        aggregateId: reqRow.id,
        eventName: DOMAIN_EVENT_NAMES.SALES_REFUND_PROCESSED,
        correlationId: meta.requestId,
        idempotencyKey: `EVT:SREF:${reqRow.id}`,
        payload: {
          refundId: reqRow.id,
          refundNumber: reqRow.refundNumber,
          amount: Number(reqRow.amount),
          accountingPaymentId,
        },
      });
      committedEvents.push(evt);

      await this.notificationsService.emitInTx(tx, {
        tenantId,
        companyId: reqRow.companyId,
        branchId: reqRow.branchId,
        recipientUserId: reqRow.requestedByUserId,
        category: NotificationCategory.SALES,
        eventType: DOMAIN_EVENT_NAMES.SALES_REFUND_PROCESSED,
        title: `Refund Processed: ${reqRow.refundNumber}`,
        message: `${reqRow.customer.name} · ${Number(reqRow.amount).toFixed(2)} ${reqRow.currency} disbursed.`,
        resourceType: 'sales_refund_request',
        resourceId: reqRow.id,
      });

      return { updated, committedEvents };
    });

    await this.dispatchAll(result.committedEvents);
    return result.updated;
  }

  private async resolveUnitCostForOrderItemInTx(
    tx: Prisma.TransactionClient,
    params: {
      companyId: string;
      warehouseId: string | null;
      orderItem: {
        id: string;
        productId: string;
        variantId: string | null;
        product: { itemType: ProductItemType; trackInventory: boolean; costPrice: unknown };
        deliveryItems: Array<{ quantity: unknown; totalCost: unknown }>;
      };
    },
  ): Promise<number> {
    if (
      params.orderItem.product.itemType === ProductItemType.SERVICE ||
      !params.orderItem.product.trackInventory
    ) {
      return 0;
    }

    const totalDelQty = params.orderItem.deliveryItems.reduce((s, d) => s + Number(d.quantity), 0);
    const totalDelCost = params.orderItem.deliveryItems.reduce((s, d) => s + Number(d.totalCost), 0);
    if (totalDelQty > 0 && totalDelCost > 0) {
      return Number((totalDelCost / totalDelQty).toFixed(4));
    }

    if (params.warehouseId) {
      const bal = await tx.stockBalance.findUnique({
        where: {
          warehouseId_productId_variantKey: {
            warehouseId: params.warehouseId,
            productId: params.orderItem.productId,
            variantKey: params.orderItem.variantId ?? 'DEFAULT',
          },
        },
      });
      if (bal && Number(bal.averageCost) > 0) {
        return Number(bal.averageCost);
      }
    }

    return Number(params.orderItem.product.costPrice) || 0;
  }
}
