import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  NotificationCategory,
  Prisma,
  SalesCommissionStatus,
  SalesCommissionTrigger,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuotationStatus,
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
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CalculateCommissionDto,
  CreateSalesCommissionRuleDto,
  CreateSalesTargetDto,
  SalesReportQueryDto,
  SalesScopeQueryDto,
} from '../dto/sales.dto';
import { calculateSalesCommission } from '../utils/sales-math';

@Injectable()
export class SalesReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly accountingSubledgerService: AccountingSubledgerService,
  ) {}

  async listTargets(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_TARGET_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesTargetWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [targets, total] = await Promise.all([
          tx.salesTarget.findMany({
            where,
            skip,
            take: limit,
            include: {
              branch: { select: { id: true, code: true, name: true } },
              user: { select: { id: true, displayName: true, email: true } },
            },
            orderBy: [{ periodEnd: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.salesTarget.count({ where }),
        ]);

        const enriched = [];
        for (const t of targets) {
          const achieved = await this.computeAchievedSalesInTx(tx, {
            tenantId,
            companyId: t.companyId,
            branchId: t.branchId,
            userId: t.userId,
            fromDate: t.periodStart,
            toDate: t.periodEnd,
          });
          const targetAmt = Number(t.targetAmount);
          const attainmentPercent =
            targetAmt > 0 ? Number(((achieved / targetAmt) * 100).toFixed(2)) : 0;

          enriched.push({
            ...t,
            achievedAmount: achieved,
            remainingAmount: roundMoney(Math.max(0, targetAmt - achieved)),
            attainmentPercent,
          });
        }

        return buildPaginatedResponse(enriched, total, page, limit);
      },
    );
  }

  async createTarget(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesTargetDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_TARGET_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const periodStart = new Date(dto.periodStart);
    const periodEnd = new Date(dto.periodEnd);
    if (periodEnd < periodStart) {
      throw new BadRequestException('periodEnd cannot be earlier than periodStart');
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const company = await tx.company.findFirst({ where: { id: dto.companyId, tenantId } });
        if (!company) throw new NotFoundException('Company was not found');

        const target = await tx.salesTarget.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            userId: dto.userId ?? null,
            name: dto.name.trim(),
            periodStart,
            periodEnd,
            targetAmount: roundMoney(dto.targetAmount),
            currency: (dto.currency || company.baseCurrency).toUpperCase(),
            notes: dto.notes?.trim() ?? null,
          },
          include: {
            branch: { select: { id: true, code: true, name: true } },
            user: { select: { id: true, displayName: true, email: true } },
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'SALES_TARGET_CREATED',
            resourceType: 'sales_target',
            resourceId: target.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { targetAmount: Number(target.targetAmount) },
          },
          tx,
        );

        return target;
      },
    );
  }

  async listCommissionRules(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_COMMISSION_READ,
      query.companyId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesCommissionRuleWhereInput = { tenantId, ...companyFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesCommissionRule.findMany({
            where,
            skip,
            take: limit,
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.salesCommissionRule.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async createCommissionRule(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateSalesCommissionRuleDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_COMMISSION_MANAGE, {
      companyId: dto.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
        return tx.salesCommissionRule.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            code: dto.code.trim().toUpperCase(),
            name: dto.name.trim(),
            ratePercent: dto.ratePercent,
            triggerOn: dto.triggerOn ?? SalesCommissionTrigger.ON_INVOICE,
            minTargetAttainmentPercent: dto.minTargetAttainmentPercent ?? null,
            isActive: true,
          },
        });
      },
    );
  }

  async listCommissions(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_COMMISSION_READ,
      query.companyId,
      query.branchId,
    );
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.SalesCommissionWhereInput = { tenantId, ...locationFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.salesCommission.findMany({
            where,
            skip,
            take: limit,
            include: {
              salesperson: { select: { id: true, displayName: true, email: true } },
              salesOrder: { select: { id: true, orderNumber: true } },
              salesInvoice: { select: { id: true, invoiceNumber: true, totalAmount: true } },
            },
            orderBy: [{ calculatedAt: 'desc' }, { id: 'desc' }],
          }),
          tx.salesCommission.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async calculateCommission(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CalculateCommissionDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.SALES_COMMISSION_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) =>
        this.calculateCommissionInTx(tx, {
          tenantId,
          actor,
          companyId: dto.companyId,
          branchId: dto.branchId,
          salespersonUserId: dto.salespersonUserId,
          salesInvoiceId: dto.salesInvoiceId,
          salesOrderId: dto.salesOrderId,
          rateOverride: dto.ratePercent,
          bankAccountId: dto.bankAccountId,
          meta,
        }),
    );

    for (const evt of result.events) {
      await this.domainEventsService.dispatchCommittedEvent(evt);
    }
    return result.commission;
  }

  async calculateCommissionInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      actor: AuthenticatedUser;
      companyId: string;
      branchId?: string | null;
      salespersonUserId: string;
      salesInvoiceId?: string;
      salesOrderId?: string;
      rateOverride?: number;
      bankAccountId?: string;
      triggerFilter?: SalesCommissionTrigger;
      meta: RequestClientMeta;
    },
  ) {
    await assertCompanyAndBranchBelongToTenant(
      tx,
      params.tenantId,
      params.companyId,
      params.branchId ?? undefined,
    );

    const invoice = params.salesInvoiceId
      ? await tx.salesInvoice.findFirst({
          where: { id: params.salesInvoiceId, companyId: params.companyId },
        })
      : null;
    if (params.salesInvoiceId && !invoice) {
      throw new NotFoundException('Target sales invoice was not found');
    }

    const order = params.salesOrderId
      ? await tx.salesOrder.findFirst({
          where: { id: params.salesOrderId, companyId: params.companyId },
        })
      : invoice?.salesOrderId
        ? await tx.salesOrder.findUnique({ where: { id: invoice.salesOrderId } })
        : null;

    if (!invoice && !order) {
      throw new BadRequestException('Provide either salesInvoiceId or salesOrderId to calculate commission');
    }

    const existingDup = await tx.salesCommission.findFirst({
      where: {
        companyId: params.companyId,
        salespersonUserId: params.salespersonUserId,
        ...(invoice ? { salesInvoiceId: invoice.id } : { salesOrderId: order!.id }),
        status: { not: SalesCommissionStatus.CANCELLED },
      },
    });
    if (existingDup) {
      return { commission: existingDup, events: [] };
    }

    let ratePercent = params.rateOverride ?? 0;
    let minAttainment: number | null = null;
    if (ratePercent <= 0) {
      const rule = await tx.salesCommissionRule.findFirst({
        where: {
          companyId: params.companyId,
          isActive: true,
          ...(params.triggerFilter ? { triggerOn: params.triggerFilter } : {}),
        },
        orderBy: { createdAt: 'desc' },
      });
      if (!rule) {
        return { commission: null, events: [] };
      }
      ratePercent = Number(rule.ratePercent);
      minAttainment = rule.minTargetAttainmentPercent ? Number(rule.minTargetAttainmentPercent) : null;
    }

    const refDate = invoice?.issueDate ?? order?.orderDate ?? new Date();
    const attainmentPercent = await this.getSalespersonAttainmentPercentInTx(tx, {
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.salespersonUserId,
      asOfDate: refDate,
    });

    const baseAmount = roundMoney(
      invoice ? Number(invoice.baseTotalAmount) - Number(invoice.taxAmount) * Number(invoice.exchangeRate) : Number(order!.subtotal) * Number(order!.exchangeRate),
    );
    const calc = calculateSalesCommission({
      baseSalesAmount: Math.max(0, baseAmount),
      commissionRatePercent: ratePercent,
      attainmentPercent,
      minTargetAttainmentPercent: minAttainment,
    });

    if (!calc.eligible || calc.commissionAmount <= 0) {
      return { commission: null, events: [] };
    }

    const events: Array<{
      id: string;
      tenantId: string;
      companyId: string;
      eventName: string;
      aggregateType: string;
      aggregateId: string;
    }> = [];

    const company = await tx.company.findFirst({ where: { id: params.companyId } });
    const commNum = generateRecordCode('SCOMM');
    const sourceRef = invoice?.invoiceNumber ?? order!.orderNumber;

    let accountingCommissionId: string | null = null;
    const accReady = await this.accountingSubledgerService.ensureAccountingReadyForSalesInTx(
      tx,
      params.tenantId,
      params.companyId,
      params.actor.userId,
      refDate,
    );

    if (accReady.enabled) {
      const accRes = await this.accountingSubledgerService.recordCommissionInTx(
        tx,
        params.tenantId,
        params.actor,
        {
          companyId: params.companyId,
          branchId: params.branchId ?? undefined,
          salespersonUserId: params.salespersonUserId,
          sourceRef,
          baseSalesAmount: Math.max(0.01, baseAmount),
          commissionRatePercent: ratePercent,
          postingDate: refDate.toISOString(),
          bankAccountId: params.bankAccountId,
          idempotencyKey: `SCOMM:${params.companyId}:${sourceRef}:${params.salespersonUserId}`,
        },
        params.meta,
      );
      accountingCommissionId = accRes.record.id;
      events.push(...accRes.committedEvents);
    }

    const commission = await tx.salesCommission.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        branchId: params.branchId ?? invoice?.branchId ?? order?.branchId ?? null,
        commissionNumber: commNum,
        salespersonUserId: params.salespersonUserId,
        salesOrderId: order?.id ?? null,
        salesInvoiceId: invoice?.id ?? null,
        baseAmount: Math.max(0, baseAmount),
        commissionRatePercent: ratePercent,
        commissionAmount: calc.commissionAmount,
        currency: company?.baseCurrency ?? 'USD',
        status: params.bankAccountId ? SalesCommissionStatus.PAID : SalesCommissionStatus.ACCRUED,
        bankAccountId: params.bankAccountId ?? null,
        accountingCommissionId,
        paidAt: params.bankAccountId ? new Date() : null,
      },
      include: {
        salesperson: { select: { id: true, displayName: true, email: true } },
        salesOrder: { select: { id: true, orderNumber: true } },
        salesInvoice: { select: { id: true, invoiceNumber: true } },
      },
    });

    const evt = await this.domainEventsService.recordInTransaction(tx, {
      tenantId: params.tenantId,
      companyId: params.companyId,
      branchId: commission.branchId,
      aggregateType: 'SALES_COMMISSION',
      aggregateId: commission.id,
      eventName: DOMAIN_EVENT_NAMES.SALES_COMMISSION_CALCULATED,
      correlationId: params.meta.requestId,
      idempotencyKey: `EVT:SCOMM:${commission.id}`,
      payload: {
        commissionId: commission.id,
        salespersonUserId: commission.salespersonUserId,
        commissionAmount: calc.commissionAmount,
        sourceRef,
      },
    });
    events.push(evt);

    await this.notificationsService.emitInTx(tx, {
      tenantId: params.tenantId,
      companyId: params.companyId,
      branchId: commission.branchId,
      recipientUserId: commission.salespersonUserId,
      category: NotificationCategory.SALES,
      eventType: DOMAIN_EVENT_NAMES.SALES_COMMISSION_CALCULATED,
      title: `Commission Earned: ${commNum}`,
      message: `${calc.commissionAmount.toFixed(2)} ${commission.currency} (${ratePercent}%) accrued on ${sourceRef}.`,
      resourceType: 'sales_commission',
      resourceId: commission.id,
    });

    return { commission, events };
  }

  async getSalesSummaryReport(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: SalesReportQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.SALES_REPORTS_READ,
      query.companyId,
      query.branchId,
    );

    const dateRange =
      query.fromDate || query.toDate
        ? {
            ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
            ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
          }
        : undefined;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [
          quotations,
          orders,
          invoices,
          invoiceItems,
          payments,
          creditNotes,
          refunds,
          returns,
          deliveries,
          commissions,
          targets,
        ] = await Promise.all([
          tx.salesQuotation.findMany({
            where: { tenantId, ...locationFilter, ...(dateRange ? { issueDate: dateRange } : {}) },
          }),
          tx.salesOrder.findMany({
            where: { tenantId, ...locationFilter, ...(dateRange ? { orderDate: dateRange } : {}) },
            include: { salesperson: { select: { id: true, displayName: true } } },
          }),
          tx.salesInvoice.findMany({
            where: {
              tenantId,
              ...locationFilter,
              status: { not: SalesInvoiceStatus.VOIDED },
              ...(dateRange ? { issueDate: dateRange } : {}),
            },
            include: {
              salesOrder: { select: { salespersonUserId: true, salesperson: { select: { id: true, displayName: true } } } },
              customer: { select: { id: true, name: true } },
            },
          }),
          tx.salesInvoiceItem.findMany({
            where: {
              ...(query.companyId ? { companyId: query.companyId } : {}),
              salesInvoice: {
                tenantId,
                ...locationFilter,
                status: { not: SalesInvoiceStatus.VOIDED },
                ...(dateRange ? { issueDate: dateRange } : {}),
              },
            },
            include: {
              product: { select: { id: true, sku: true, name: true } },
            },
          }),
          tx.salesPayment.findMany({
            where: { tenantId, ...locationFilter, ...(dateRange ? { paymentDate: dateRange } : {}) },
          }),
          tx.salesCreditNote.findMany({
            where: { tenantId, ...locationFilter, ...(dateRange ? { issueDate: dateRange } : {}) },
          }),
          tx.salesRefundRequest.findMany({
            where: { tenantId, ...locationFilter, status: 'PROCESSED' },
          }),
          tx.salesReturn.findMany({
            where: { tenantId, ...locationFilter },
          }),
          tx.salesDelivery.findMany({
            where: { tenantId, ...locationFilter },
          }),
          tx.salesCommission.findMany({
            where: { tenantId, ...locationFilter, status: { not: SalesCommissionStatus.CANCELLED } },
            include: { salesperson: { select: { id: true, displayName: true } } },
          }),
          tx.salesTarget.findMany({
            where: { tenantId, ...locationFilter },
          }),
        ]);

        const activeQuotes = quotations.filter((q) => q.status !== SalesQuotationStatus.SUPERSEDED);
        const convertedQuotes = activeQuotes.filter((q) => q.status === SalesQuotationStatus.CONVERTED);
        const cancelledOrders = orders.filter((o) => o.status === SalesOrderStatus.CANCELLED);

        let grossInvoiced = 0;
        let collectedOnInvoices = 0;
        let outstandingReceivables = 0;
        let cogsTotal = 0;

        for (const inv of invoices) {
          const fx = Number(inv.exchangeRate) || 1;
          grossInvoiced = roundMoney(grossInvoiced + Number(inv.baseTotalAmount));
          collectedOnInvoices = roundMoney(collectedOnInvoices + Number(inv.paidAmount) * fx);
          outstandingReceivables = roundMoney(outstandingReceivables + Number(inv.balanceAmount) * fx);
          cogsTotal = roundMoney(cogsTotal + Number(inv.cogsAmount));
        }

        const totalPaymentsCollected = roundMoney(
          payments.reduce((sum, p) => sum + Number(p.baseAmount), 0),
        );
        const totalCreditNotes = roundMoney(
          creditNotes.reduce((sum, c) => sum + Number(c.baseTotalAmount), 0),
        );
        const totalRefunds = roundMoney(
          refunds.reduce((sum, r) => sum + Number(r.baseAmount), 0),
        );

        const netSalesRevenue = roundMoney(grossInvoiced - totalCreditNotes);
        const grossMarginAmount = roundMoney(netSalesRevenue - cogsTotal);
        const grossMarginPercent =
          netSalesRevenue > 0 ? Number(((grossMarginAmount / netSalesRevenue) * 100).toFixed(2)) : 0;

        const productMap = new Map<
          string,
          { productId: string; sku: string; name: string; quantitySold: number; revenue: number; cogs: number }
        >();
        for (const line of invoiceItems) {
          const prev = productMap.get(line.productId) ?? {
            productId: line.productId,
            sku: line.product?.sku ?? line.productId,
            name: line.product?.name ?? line.description,
            quantitySold: 0,
            revenue: 0,
            cogs: 0,
          };
          prev.quantitySold = Number((prev.quantitySold + Number(line.quantity)).toFixed(3));
          prev.revenue = roundMoney(prev.revenue + Number(line.lineTotal));
          prev.cogs = roundMoney(prev.cogs + Number(line.cogsAmount));
          productMap.set(line.productId, prev);
        }

        const salespersonMap = new Map<
          string,
          {
            userId: string;
            displayName: string;
            orderCount: number;
            orderValue: number;
            invoicedRevenue: number;
            commissionEarned: number;
          }
        >();
        for (const ord of orders) {
          if (!ord.salespersonUserId || ord.status === SalesOrderStatus.CANCELLED) continue;
          const prev = salespersonMap.get(ord.salespersonUserId) ?? {
            userId: ord.salespersonUserId,
            displayName: ord.salesperson?.displayName ?? 'Sales Rep',
            orderCount: 0,
            orderValue: 0,
            invoicedRevenue: 0,
            commissionEarned: 0,
          };
          prev.orderCount += 1;
          prev.orderValue = roundMoney(prev.orderValue + Number(ord.baseTotalAmount));
          salespersonMap.set(ord.salespersonUserId, prev);
        }
        for (const inv of invoices) {
          const spId = inv.salesOrder?.salespersonUserId;
          if (!spId) continue;
          const prev = salespersonMap.get(spId) ?? {
            userId: spId,
            displayName: inv.salesOrder?.salesperson?.displayName ?? 'Sales Rep',
            orderCount: 0,
            orderValue: 0,
            invoicedRevenue: 0,
            commissionEarned: 0,
          };
          prev.invoicedRevenue = roundMoney(prev.invoicedRevenue + Number(inv.baseTotalAmount));
          salespersonMap.set(spId, prev);
        }
        for (const comm of commissions) {
          const prev = salespersonMap.get(comm.salespersonUserId) ?? {
            userId: comm.salespersonUserId,
            displayName: comm.salesperson?.displayName ?? 'Sales Rep',
            orderCount: 0,
            orderValue: 0,
            invoicedRevenue: 0,
            commissionEarned: 0,
          };
          prev.commissionEarned = roundMoney(prev.commissionEarned + Number(comm.commissionAmount));
          salespersonMap.set(comm.salespersonUserId, prev);
        }

        const monthlyTrendMap = new Map<string, { month: string; invoiced: number; collected: number; credits: number }>();
        for (const inv of invoices) {
          const month = new Date(inv.issueDate).toISOString().slice(0, 7);
          const row = monthlyTrendMap.get(month) ?? { month, invoiced: 0, collected: 0, credits: 0 };
          row.invoiced = roundMoney(row.invoiced + Number(inv.baseTotalAmount));
          monthlyTrendMap.set(month, row);
        }
        for (const p of payments) {
          const month = new Date(p.paymentDate).toISOString().slice(0, 7);
          const row = monthlyTrendMap.get(month) ?? { month, invoiced: 0, collected: 0, credits: 0 };
          row.collected = roundMoney(row.collected + Number(p.baseAmount));
          monthlyTrendMap.set(month, row);
        }
        for (const c of creditNotes) {
          const month = new Date(c.issueDate).toISOString().slice(0, 7);
          const row = monthlyTrendMap.get(month) ?? { month, invoiced: 0, collected: 0, credits: 0 };
          row.credits = roundMoney(row.credits + Number(c.baseTotalAmount));
          monthlyTrendMap.set(month, row);
        }

        const totalTargetAmount = roundMoney(
          targets.reduce((sum, t) => sum + Number(t.targetAmount), 0),
        );

        return {
          kpis: {
            quotationsCount: activeQuotes.length,
            quotationConversionRatePercent:
              activeQuotes.length > 0
                ? Number(((convertedQuotes.length / activeQuotes.length) * 100).toFixed(2))
                : 0,
            ordersCount: orders.length,
            cancelledOrdersCount: cancelledOrders.length,
            orderCancellationRatePercent:
              orders.length > 0
                ? Number(((cancelledOrders.length / orders.length) * 100).toFixed(2))
                : 0,
            deliveriesCount: deliveries.length,
            deliveredCount: deliveries.filter((d) => d.status === 'DELIVERED').length,
            invoicesCount: invoices.length,
            grossInvoiced,
            totalCreditNotes,
            totalRefunds,
            returnsCount: returns.length,
            netSalesRevenue,
            cogsTotal,
            grossMarginAmount,
            grossMarginPercent,
            totalPaymentsCollected,
            collectedOnInvoices,
            outstandingReceivables,
            totalCommissions: roundMoney(
              commissions.reduce((sum, c) => sum + Number(c.commissionAmount), 0),
            ),
            totalTargetAmount,
            targetAttainmentPercent:
              totalTargetAmount > 0
                ? Number(((netSalesRevenue / totalTargetAmount) * 100).toFixed(2))
                : 0,
          },
          topProducts: Array.from(productMap.values())
            .sort((a, b) => b.revenue - a.revenue)
            .slice(0, 10),
          salespersonPerformance: Array.from(salespersonMap.values()).sort(
            (a, b) => b.invoicedRevenue - a.invoicedRevenue,
          ),
          monthlyTrend: Array.from(monthlyTrendMap.values()).sort((a, b) =>
            a.month.localeCompare(b.month),
          ),
        };
      },
    );
  }

  private async computeAchievedSalesInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId: string;
      branchId?: string | null;
      userId?: string | null;
      fromDate: Date;
      toDate: Date;
    },
  ): Promise<number> {
    const invoices = await tx.salesInvoice.findMany({
      where: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        ...(params.branchId ? { branchId: params.branchId } : {}),
        ...(params.userId ? { salesOrder: { salespersonUserId: params.userId } } : {}),
        status: { not: SalesInvoiceStatus.VOIDED },
        issueDate: { gte: params.fromDate, lte: params.toDate },
      },
    });

    const gross = invoices.reduce((sum, inv) => sum + Number(inv.baseTotalAmount), 0);
    const creditNotes = await tx.salesCreditNote.findMany({
      where: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        ...(params.branchId ? { branchId: params.branchId } : {}),
        ...(params.userId ? { salesInvoice: { salesOrder: { salespersonUserId: params.userId } } } : {}),
        issueDate: { gte: params.fromDate, lte: params.toDate },
      },
    });
    const credited = creditNotes.reduce((sum, c) => sum + Number(c.baseTotalAmount), 0);
    return roundMoney(Math.max(0, gross - credited));
  }

  private async getSalespersonAttainmentPercentInTx(
    tx: Prisma.TransactionClient,
    params: { tenantId: string; companyId: string; userId: string; asOfDate: Date },
  ): Promise<number | null> {
    const target = await tx.salesTarget.findFirst({
      where: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        userId: params.userId,
        periodStart: { lte: params.asOfDate },
        periodEnd: { gte: params.asOfDate },
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!target) return null;

    const achieved = await this.computeAchievedSalesInTx(tx, {
      tenantId: params.tenantId,
      companyId: params.companyId,
      userId: params.userId,
      fromDate: target.periodStart,
      toDate: target.periodEnd,
    });
    const tAmt = Number(target.targetAmount);
    return tAmt > 0 ? Number(((achieved / tAmt) * 100).toFixed(2)) : null;
  }
}
