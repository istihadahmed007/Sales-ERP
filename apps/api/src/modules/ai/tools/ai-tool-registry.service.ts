import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  AccountType,
  AiToolExecutionStatus,
  ArApDocumentStatus,
  ArApDocumentType,
  CashierSessionStatus,
  CrmLeadStatus,
  CrmTaskStatus,
  LowStockAlertStatus,
  ModuleInstallStatus,
  OnlineOrderStatus,
  Prisma,
  StockMovementType,
  TravelBookingStatus,
  TravelInstallmentStatus,
  TravelVisaStatus,
  WorkflowExecutionStatus,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS, PERMISSION_KEYS } from '@salesflow/shared';
import { z } from 'zod';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { assertCompanyModuleActiveInTx } from '../../../common/guards/module-entitlement.guard';
import { buildScopedLocationFilter } from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { RbacService } from '../../rbac/services/rbac.service';
import { redactSensitiveData } from '../security/sensitive-data-protector';

export interface ApprovedToolMetadata {
  toolKey: string;
  name: string;
  description: string;
  category:
    | 'SALES'
    | 'FINANCE'
    | 'CRM'
    | 'INVENTORY'
    | 'TRAVEL'
    | 'ANOMALY'
    | 'FORECASTING';
  permissionKey: string;
  requiredModuleKey?: string;
  readOnly: true;
  inputSchema: z.ZodTypeAny;
}

const BaseScopedToolInput = z
  .object({
    companyId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    fromDate: z.string().optional(),
    toDate: z.string().optional(),
  })
  .strict();

const FollowupDraftToolInput = z
  .object({
    companyId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    customerId: z.string().uuid().optional(),
    customerName: z.string().trim().max(160).optional(),
    tone: z.enum(['FRIENDLY', 'FIRM', 'EXECUTIVE']).default('FRIENDLY'),
  })
  .strict();

const TravelAssistToolInput = z
  .object({
    companyId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    destination: z.string().trim().max(120).optional(),
    maxBudget: z.number().nonnegative().optional(),
  })
  .strict();

const LimitToolInput = z
  .object({
    companyId: z.string().uuid().optional(),
    branchId: z.string().uuid().optional(),
    limit: z.number().int().min(1).max(50).default(10),
  })
  .strict();

export const APPROVED_TOOL_DEFINITIONS: ApprovedToolMetadata[] = [
  {
    toolKey: 'sales.monthly_summary',
    name: 'Sales & Multi-Channel Summary',
    description:
      'Computes exact revenue across active Sales Invoices, Retail POS/Online, and Travel Bookings for a date range or current month/day.',
    category: 'SALES',
    permissionKey: PERMISSION_KEYS.AI_TOOL_READ,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'finance.overdue_receivables',
    name: 'Overdue Customer Receivables Analysis',
    description:
      'Analyzes overdue AR invoices, sales invoices, and travel payment installments by customer and aging bucket.',
    category: 'FINANCE',
    permissionKey: PERMISSION_KEYS.ACCOUNTING_AR_READ,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'crm.salesperson_performance',
    name: 'Salesperson Conversion & Revenue Ranking',
    description:
      'Ranks salespeople by CRM lead conversion rate, won opportunities, and invoiced/booked revenue.',
    category: 'CRM',
    permissionKey: PERMISSION_KEYS.CRM_DASHBOARD_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.CRM,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'inventory.replenishment_suggestions',
    name: 'Inventory Replenishment Planner',
    description:
      'Identifies low-stock products, open alerts, recent consumption velocity, and suggested Purchase Request quantities.',
    category: 'INVENTORY',
    permissionKey: PERMISSION_KEYS.INVENTORY_STOCK_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.INVENTORY,
    readOnly: true,
    inputSchema: LimitToolInput,
  },
  {
    toolKey: 'travel.profit_and_performance',
    name: 'Travel Business Profit & Collections',
    description:
      'Calculates travel gross revenue, supplier costing, net margin, installment collections, and visa throughput.',
    category: 'TRAVEL',
    permissionKey: PERMISSION_KEYS.TRAVEL_REPORTS_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'crm.lead_scoring',
    name: 'Deterministic CRM Lead Scoring',
    description:
      'Scores open leads 0-100 using stage probability, deal value, activity count, open tasks, and contact quality.',
    category: 'CRM',
    permissionKey: PERMISSION_KEYS.CRM_LEAD_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.CRM,
    readOnly: true,
    inputSchema: LimitToolInput,
  },
  {
    toolKey: 'sales.forecast_pipeline',
    name: 'Revenue Trend & Weighted Pipeline Forecast',
    description:
      'Projects 30-day revenue from historical invoices/POS/travel run-rate combined with probability-weighted pipeline.',
    category: 'FORECASTING',
    permissionKey: PERMISSION_KEYS.AI_TOOL_READ,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'finance.revenue_analysis',
    name: 'Cross-Channel Revenue & Margin Breakdown',
    description:
      'Breaks down gross sales, refunds/credit notes, tax, COGS/supplier cost, and top customer contribution.',
    category: 'FINANCE',
    permissionKey: PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.ACCOUNTING,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'erp.anomaly_detection',
    name: 'Cross-Module Operational & Financial Anomaly Scanner',
    description:
      'Detects cashier variances, negative/low travel margins, large overdue exposures, expense spikes, and workflow failures.',
    category: 'ANOMALY',
    permissionKey: PERMISSION_KEYS.AI_TOOL_READ,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
  {
    toolKey: 'travel.booking_assistance',
    name: 'Travel Package Matcher & Document/Visa Readiness',
    description:
      'Matches packages to budgets/destinations and highlights pending visa cases, expiring documents, and unpaid installments.',
    category: 'TRAVEL',
    permissionKey: PERMISSION_KEYS.TRAVEL_BOOKING_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
    readOnly: true,
    inputSchema: TravelAssistToolInput,
  },
  {
    toolKey: 'crm.customer_followup_draft',
    name: 'Grounded Customer Follow-Up Drafter',
    description:
      'Builds tailored follow-up drafts grounded in customer open leads, overdue invoices, and active bookings (PII protected).',
    category: 'CRM',
    permissionKey: PERMISSION_KEYS.CRM_PARTY_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.CRM,
    readOnly: true,
    inputSchema: FollowupDraftToolInput,
  },
  {
    toolKey: 'finance.performance_explanation',
    name: 'Ledger-Backed Business Performance Explanation',
    description:
      'Explains profit/loss, AR/AP exposure, cash flow drivers, and cost pressures from General Ledger postings.',
    category: 'FINANCE',
    permissionKey: PERMISSION_KEYS.ACCOUNTING_REPORTS_READ,
    requiredModuleKey: BUSINESS_MODULE_KEYS.ACCOUNTING,
    readOnly: true,
    inputSchema: BaseScopedToolInput,
  },
];

@Injectable()
export class AiToolRegistryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  listApprovedTools(scope: ResolvedAuthorizationScope) {
    return APPROVED_TOOL_DEFINITIONS.map((t) => ({
      toolKey: t.toolKey,
      name: t.name,
      description: t.description,
      category: t.category,
      permissionKey: t.permissionKey,
      requiredModuleKey: t.requiredModuleKey ?? null,
      readOnly: t.readOnly,
      authorizedForCurrentUser: this.hasPermission(scope, t.permissionKey),
    }));
  }

  private hasPermission(scope: ResolvedAuthorizationScope, permissionKey: string): boolean {
    if (scope.isOwner) return true;
    if (scope.tenantPermissions.includes(permissionKey)) return true;
    if (Object.values(scope.companyPermissions).some((perms) => perms.includes(permissionKey))) {
      return true;
    }
    return Object.values(scope.branchPermissions).some((perms) => perms.includes(permissionKey));
  }

  private async isModuleActiveSafe(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string | undefined,
    moduleKey: string,
  ): Promise<boolean> {
    const tm = await tx.tenantModule.findFirst({
      where: {
        tenantId,
        status: { in: [ModuleInstallStatus.ENABLED, ModuleInstallStatus.TRIAL] },
        module: { key: moduleKey, isActive: true },
      },
      select: { moduleId: true },
    });
    if (!tm) return false;
    if (!companyId) return true;

    const override = await tx.companyModule.findUnique({
      where: { companyId_moduleId: { companyId, moduleId: tm.moduleId } },
      select: { isEnabled: true },
    });
    if (override) return override.isEnabled;

    const optedInOthers = await tx.companyModule.count({
      where: { tenantId, moduleId: tm.moduleId, isEnabled: true },
    });
    return optedInOthers === 0;
  }

  async executeTool(params: {
    tenantId: string;
    actor: AuthenticatedUser;
    scope: ResolvedAuthorizationScope;
    toolKey: string;
    rawInput: Record<string, unknown>;
    interactionId?: string;
  }): Promise<{
    toolKey: string;
    recordCount: number;
    durationMs: number;
    data: Record<string, unknown>;
    suggestedProposal?: {
      actionType: string;
      title: string;
      rationale: string;
      payload: Record<string, unknown>;
    } | null;
  }> {
    const start = Date.now();
    const def = APPROVED_TOOL_DEFINITIONS.find((d) => d.toolKey === params.toolKey);
    if (!def) {
      await this.recordToolLog({
        tenantId: params.tenantId,
        userId: params.actor.userId,
        interactionId: params.interactionId,
        toolKey: params.toolKey,
        permissionChecked: 'ALLOWLIST_ONLY',
        status: AiToolExecutionStatus.DENIED,
        rawInput: params.rawInput,
        errorMessage: `Unapproved tool '${params.toolKey}' rejected by registry`,
        durationMs: Date.now() - start,
      });
      throw new ForbiddenException(`Tool '${params.toolKey}' is not in the approved ERP registry`);
    }

    const parsed = def.inputSchema.safeParse(params.rawInput);
    if (!parsed.success) {
      const msg = parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
      await this.recordToolLog({
        tenantId: params.tenantId,
        userId: params.actor.userId,
        interactionId: params.interactionId,
        toolKey: def.toolKey,
        permissionChecked: def.permissionKey,
        moduleChecked: def.requiredModuleKey,
        status: AiToolExecutionStatus.VALIDATION_FAILED,
        rawInput: params.rawInput,
        errorMessage: msg,
        durationMs: Date.now() - start,
      });
      throw new BadRequestException(`Invalid tool input schema for '${def.toolKey}': ${msg}`);
    }

    const validatedInput = parsed.data as {
      companyId?: string;
      branchId?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
      customerId?: string;
      customerName?: string;
      tone?: 'FRIENDLY' | 'FIRM' | 'EXECUTIVE';
      destination?: string;
      maxBudget?: number;
    };

    let locationFilter: ReturnType<typeof buildScopedLocationFilter>;
    try {
      locationFilter = buildScopedLocationFilter(
        this.rbacService,
        params.scope,
        def.permissionKey,
        validatedInput.companyId,
        validatedInput.branchId,
      );
    } catch (err) {
      await this.recordToolLog({
        tenantId: params.tenantId,
        companyId: validatedInput.companyId,
        branchId: validatedInput.branchId,
        userId: params.actor.userId,
        interactionId: params.interactionId,
        toolKey: def.toolKey,
        permissionChecked: def.permissionKey,
        moduleChecked: def.requiredModuleKey,
        status: AiToolExecutionStatus.DENIED,
        rawInput: validatedInput,
        errorMessage: err instanceof Error ? err.message : 'Permission denied',
        durationMs: Date.now() - start,
      });
      throw err;
    }
    const effectiveCompanyId = (locationFilter.companyId as string | undefined) ?? validatedInput.companyId;
    const effectiveBranchId = (locationFilter.branchId as string | undefined) ?? validatedInput.branchId;

    try {
      const outcome = await this.prisma.withRlsContext(
        {
          userId: params.actor.userId,
          tenantId: params.tenantId,
          companyId: effectiveCompanyId ?? null,
          branchId: effectiveBranchId ?? null,
        },
        async (tx) => {
          if (def.requiredModuleKey) {
            await assertCompanyModuleActiveInTx(
              tx,
              params.tenantId,
              effectiveCompanyId,
              def.requiredModuleKey,
            );
          }

          return this.dispatchApprovedHandler(tx, {
            tenantId: params.tenantId,
            companyId: effectiveCompanyId,
            branchId: effectiveBranchId,
            locationFilter,
            toolKey: def.toolKey,
            input: validatedInput,
          });
        },
      );

      const durationMs = Date.now() - start;
      await this.recordToolLog({
        tenantId: params.tenantId,
        companyId: effectiveCompanyId,
        branchId: effectiveBranchId,
        userId: params.actor.userId,
        interactionId: params.interactionId,
        toolKey: def.toolKey,
        permissionChecked: def.permissionKey,
        moduleChecked: def.requiredModuleKey,
        status: AiToolExecutionStatus.SUCCESS,
        rawInput: validatedInput,
        outputSummary: outcome.summary,
        recordCount: outcome.recordCount,
        durationMs,
      });

      return {
        toolKey: def.toolKey,
        recordCount: outcome.recordCount,
        durationMs,
        data: outcome.data,
        suggestedProposal: outcome.suggestedProposal ?? null,
      };
    } catch (err) {
      await this.recordToolLog({
        tenantId: params.tenantId,
        companyId: effectiveCompanyId,
        branchId: effectiveBranchId,
        userId: params.actor.userId,
        interactionId: params.interactionId,
        toolKey: def.toolKey,
        permissionChecked: def.permissionKey,
        moduleChecked: def.requiredModuleKey,
        status: err instanceof ForbiddenException ? AiToolExecutionStatus.DENIED : AiToolExecutionStatus.ERROR,
        rawInput: validatedInput,
        errorMessage: err instanceof Error ? err.message : 'Tool execution failed',
        durationMs: Date.now() - start,
      });
      throw err;
    }
  }

  private async recordToolLog(params: {
    tenantId: string;
    companyId?: string;
    branchId?: string;
    interactionId?: string;
    userId: string;
    toolKey: string;
    permissionChecked: string;
    moduleChecked?: string;
    status: AiToolExecutionStatus;
    rawInput: Record<string, unknown>;
    outputSummary?: Record<string, unknown>;
    recordCount?: number;
    durationMs: number;
    errorMessage?: string;
  }) {
    const redactedInput = redactSensitiveData(params.rawInput).redacted;
    const redactedSummary = redactSensitiveData(params.outputSummary ?? {}).redacted;
    await this.prisma
      .withRlsContext(
        {
          userId: params.userId,
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          branchId: params.branchId ?? null,
        },
        (tx) =>
          tx.aiToolExecutionLog.create({
            data: {
              tenantId: params.tenantId,
              companyId: params.companyId ?? null,
              branchId: params.branchId ?? null,
              interactionId: params.interactionId ?? null,
              userId: params.userId,
              toolKey: params.toolKey,
              permissionChecked: params.permissionChecked,
              moduleChecked: params.moduleChecked ?? null,
              status: params.status,
              inputRedactedJson: redactedInput as Prisma.InputJsonValue,
              outputSummaryJson: redactedSummary as Prisma.InputJsonValue,
              recordCount: params.recordCount ?? 0,
              durationMs: params.durationMs,
              errorMessage: params.errorMessage?.slice(0, 480) ?? null,
            },
          }),
      )
      .catch(() => undefined);
  }

  private resolveDateRange(fromDate?: string, toDate?: string): { start: Date; end: Date } {
    const now = new Date();
    const start = fromDate
      ? new Date(fromDate)
      : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1, 0, 0, 0));
    const end = toDate ? new Date(toDate) : now;
    return { start, end };
  }

  private async dispatchApprovedHandler(
    tx: Prisma.TransactionClient,
    ctx: {
      tenantId: string;
      companyId?: string;
      branchId?: string;
      locationFilter: Record<string, unknown>;
      toolKey: string;
      input: {
        fromDate?: string;
        toDate?: string;
        limit?: number;
        customerId?: string;
        customerName?: string;
        tone?: 'FRIENDLY' | 'FIRM' | 'EXECUTIVE';
        destination?: string;
        maxBudget?: number;
      };
    },
  ): Promise<{
    recordCount: number;
    summary: Record<string, unknown>;
    data: Record<string, unknown>;
    suggestedProposal?: {
      actionType: string;
      title: string;
      rationale: string;
      payload: Record<string, unknown>;
    } | null;
  }> {
    const { start, end } = this.resolveDateRange(ctx.input.fromDate, ctx.input.toDate);
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);

    switch (ctx.toolKey) {
      case 'sales.monthly_summary': {
        const [salesActive, retailActive, travelActive] = await Promise.all([
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.SALES),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS),
        ]);

        const [invoices, posSales, onlineOrders, travelBookings] = await Promise.all([
          salesActive
            ? tx.salesInvoice.findMany({
                where: {
                  tenantId: ctx.tenantId,
                  ...ctx.locationFilter,
                  status: { not: 'VOIDED' },
                  issueDate: { gte: start, lte: end },
                },
              })
            : Promise.resolve([]),
          retailActive
            ? tx.posSale.findMany({
                where: { tenantId: ctx.tenantId, ...ctx.locationFilter, soldAt: { gte: start, lte: end } },
              })
            : Promise.resolve([]),
          retailActive
            ? tx.onlineOrder.findMany({
                where: {
                  tenantId: ctx.tenantId,
                  ...ctx.locationFilter,
                  status: { not: OnlineOrderStatus.CANCELLED },
                  placedAt: { gte: start, lte: end },
                },
              })
            : Promise.resolve([]),
          travelActive
            ? tx.travelBooking.findMany({
                where: {
                  tenantId: ctx.tenantId,
                  ...ctx.locationFilter,
                  status: { not: TravelBookingStatus.CANCELLED },
                  createdAt: { gte: start, lte: end },
                },
              })
            : Promise.resolve([]),
        ]);

        const salesRevenue = roundMoney(invoices.reduce((a, i) => a + Number(i.totalAmount), 0));
        const posRevenue = roundMoney(posSales.reduce((a, p) => a + Number(p.totalAmount), 0));
        const onlineRevenue = roundMoney(onlineOrders.reduce((a, o) => a + Number(o.totalAmount), 0));
        const travelRevenue = roundMoney(
          travelBookings.reduce((a, b) => a + Number(b.totalSellingAmount), 0),
        );
        const totalRevenue = roundMoney(salesRevenue + posRevenue + onlineRevenue + travelRevenue);

        const dailySalesRevenue = roundMoney(
          invoices
            .filter((i) => new Date(i.issueDate) >= todayStart)
            .reduce((a, i) => a + Number(i.totalAmount), 0) +
            posSales
              .filter((p) => new Date(p.soldAt) >= todayStart)
              .reduce((a, p) => a + Number(p.totalAmount), 0) +
            onlineOrders
              .filter((o) => new Date(o.placedAt) >= todayStart)
              .reduce((a, o) => a + Number(o.totalAmount), 0) +
            travelBookings
              .filter((b) => new Date(b.createdAt) >= todayStart)
              .reduce((a, b) => a + Number(b.totalSellingAmount), 0),
        );

        const metrics = {
          periodStart: start.toISOString(),
          periodEnd: end.toISOString(),
          totalRevenue,
          dailySalesTotal: dailySalesRevenue,
          channels: {
            b2bSalesInvoices: { count: invoices.length, revenue: salesRevenue },
            retailPos: { count: posSales.length, revenue: posRevenue },
            retailOnline: { count: onlineOrders.length, revenue: onlineRevenue },
            travelBookings: { count: travelBookings.length, revenue: travelRevenue },
          },
        };
        const recordCount =
          invoices.length + posSales.length + onlineOrders.length + travelBookings.length;
        return { recordCount, summary: { totalRevenue, recordCount }, data: metrics };
      }

      case 'finance.overdue_receivables': {
        const now = new Date();
        const [arActive, salesActive, travelActive] = await Promise.all([
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.ACCOUNTING),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.SALES),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS),
        ]);

        const [overdueAr, overdueTravel] = await Promise.all([
          arActive || salesActive
            ? tx.arInvoice.findMany({
                where: {
                  tenantId: ctx.tenantId,
                  ...ctx.locationFilter,
                  documentType: ArApDocumentType.INVOICE,
                  status: { in: [ArApDocumentStatus.OPEN, ArApDocumentStatus.PARTIALLY_PAID] },
                  dueDate: { lt: now },
                },
                include: { party: { select: { id: true, code: true, name: true } } },
                orderBy: { dueDate: 'asc' },
              })
            : Promise.resolve([]),
          travelActive
            ? tx.travelPaymentInstallment.findMany({
                where: {
                  tenantId: ctx.tenantId,
                  ...ctx.locationFilter,
                  status: {
                    in: [
                      TravelInstallmentStatus.SCHEDULED,
                      TravelInstallmentStatus.PARTIAL,
                      TravelInstallmentStatus.OVERDUE,
                    ],
                  },
                  dueDate: { lt: now },
                },
                include: {
                  booking: {
                    include: { customer: { select: { id: true, code: true, name: true } } },
                  },
                },
              })
            : Promise.resolve([]),
        ]);

        const customerMap = new Map<
          string,
          { customerId: string; customerName: string; overdueAmount: number; maxDaysOverdue: number; itemsCount: number }
        >();
        const aging = { days1To30: 0, days31To60: 0, days61To90: 0, days90Plus: 0 };

        const accumulate = (custId: string, custName: string, amount: number, due: Date) => {
          if (amount <= 0) return;
          const days = Math.max(1, Math.floor((now.getTime() - due.getTime()) / 86_400_000));
          if (days <= 30) aging.days1To30 = roundMoney(aging.days1To30 + amount);
          else if (days <= 60) aging.days31To60 = roundMoney(aging.days31To60 + amount);
          else if (days <= 90) aging.days61To90 = roundMoney(aging.days61To90 + amount);
          else aging.days90Plus = roundMoney(aging.days90Plus + amount);

          const prev = customerMap.get(custId) ?? {
            customerId: custId,
            customerName: custName,
            overdueAmount: 0,
            maxDaysOverdue: 0,
            itemsCount: 0,
          };
          prev.overdueAmount = roundMoney(prev.overdueAmount + amount);
          prev.maxDaysOverdue = Math.max(prev.maxDaysOverdue, days);
          prev.itemsCount += 1;
          customerMap.set(custId, prev);
        };

        for (const inv of overdueAr) {
          accumulate(
            inv.partyId,
            inv.party?.name ?? 'Customer',
            Number(inv.balanceAmount),
            new Date(inv.dueDate),
          );
        }
        for (const inst of overdueTravel) {
          const bal = roundMoney(Number(inst.amountDue) - Number(inst.amountPaid));
          accumulate(
            inst.booking?.customerId ?? inst.bookingId,
            inst.booking?.customer?.name ?? 'Traveler',
            bal,
            new Date(inst.dueDate),
          );
        }

        const customers = Array.from(customerMap.values()).sort(
          (a, b) => b.overdueAmount - a.overdueAmount,
        );
        const totalOverdue = roundMoney(customers.reduce((acc, c) => acc + c.overdueAmount, 0));
        const topCust = customers[0];

        return {
          recordCount: overdueAr.length + overdueTravel.length,
          summary: { totalOverdue, overdueCustomerCount: customers.length },
          data: { totalOverdue, agingBuckets: aging, overdueCustomers: customers },
          suggestedProposal: topCust
            ? {
                actionType: 'SEND_OVERDUE_REMINDER_NOTIFICATION',
                title: `Send overdue reminder for ${topCust.customerName}`,
                rationale: `${topCust.customerName} has $${topCust.overdueAmount.toFixed(2)} overdue up to ${topCust.maxDaysOverdue} days.`,
                payload: {
                  customerId: topCust.customerId,
                  customerName: topCust.customerName,
                  overdueAmount: topCust.overdueAmount,
                  maxDaysOverdue: topCust.maxDaysOverdue,
                },
              }
            : null,
        };
      }

      case 'crm.salesperson_performance': {
        const leads = await tx.crmLead.findMany({
          where: { tenantId: ctx.tenantId, ...ctx.locationFilter, deletedAt: null },
          include: {
            owner: { select: { id: true, displayName: true } },
            stage: { select: { stageType: true } },
          },
        });
        const orders = await tx.salesOrder.findMany({
          where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: { not: 'CANCELLED' } },
          include: { salesperson: { select: { id: true, displayName: true } } },
        });

        const byRep = new Map<
          string,
          { userId: string; displayName: string; totalLeads: number; convertedLeads: number; conversionRatePercent: number; totalOrderRevenue: number }
        >();

        for (const lead of leads) {
          if (!lead.ownerUserId) continue;
          const prev = byRep.get(lead.ownerUserId) ?? {
            userId: lead.ownerUserId,
            displayName: lead.owner?.displayName ?? 'Salesperson',
            totalLeads: 0,
            convertedLeads: 0,
            conversionRatePercent: 0,
            totalOrderRevenue: 0,
          };
          prev.totalLeads += 1;
          if (lead.status === CrmLeadStatus.CONVERTED || lead.stage?.stageType === 'WON') {
            prev.convertedLeads += 1;
          }
          byRep.set(lead.ownerUserId, prev);
        }

        for (const ord of orders) {
          if (!ord.salespersonUserId) continue;
          const prev = byRep.get(ord.salespersonUserId) ?? {
            userId: ord.salespersonUserId,
            displayName: ord.salesperson?.displayName ?? 'Salesperson',
            totalLeads: 0,
            convertedLeads: 0,
            conversionRatePercent: 0,
            totalOrderRevenue: 0,
          };
          prev.totalOrderRevenue = roundMoney(prev.totalOrderRevenue + Number(ord.totalAmount));
          byRep.set(ord.salespersonUserId, prev);
        }

        const reps = Array.from(byRep.values()).map((r) => ({
          ...r,
          conversionRatePercent:
            r.totalLeads > 0 ? Number(((r.convertedLeads / r.totalLeads) * 100).toFixed(2)) : 0,
        }));
        reps.sort((a, b) => b.conversionRatePercent - a.conversionRatePercent || b.totalOrderRevenue - a.totalOrderRevenue);

        return {
          recordCount: reps.length,
          summary: { topSalesperson: reps[0]?.displayName ?? null, highestConversion: reps[0]?.conversionRatePercent ?? 0 },
          data: { topPerformer: reps[0] ?? null, leaderboard: reps },
        };
      }

      case 'inventory.replenishment_suggestions': {
        const limit = ctx.input.limit ?? 10;
        const companyOnlyFilter = ctx.companyId ? { companyId: ctx.companyId } : {};
        const [products, balances, alerts, warehouses, movements] = await Promise.all([
          tx.product.findMany({
            where: { tenantId: ctx.tenantId, ...companyOnlyFilter, deletedAt: null, trackInventory: true, isActive: true },
          }),
          tx.stockBalance.findMany({ where: { tenantId: ctx.tenantId, ...companyOnlyFilter } }),
          tx.lowStockAlert.findMany({
            where: {
              tenantId: ctx.tenantId,
              ...ctx.locationFilter,
              status: { in: [LowStockAlertStatus.OPEN, LowStockAlertStatus.ACKNOWLEDGED] },
            },
          }),
          tx.warehouse.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, deletedAt: null, isActive: true },
          }),
          tx.stockMovement.findMany({
            where: {
              tenantId: ctx.tenantId,
              ...ctx.locationFilter,
              movementType: StockMovementType.SALE_ISSUE,
              createdAt: { gte: new Date(Date.now() - 30 * 86_400_000) },
            },
          }),
        ]);

        const whSet = new Set(warehouses.map((w) => w.id));
        const suggestions: Array<{
          productId: string;
          sku: string;
          name: string;
          warehouseId: string;
          warehouseName: string;
          onHand: number;
          available: number;
          reorderLevel: number;
          thirtyDayOutflow: number;
          suggestedOrderQty: number;
          estimatedCost: number;
        }> = [];

        for (const prod of products) {
          const prodBals = balances.filter(
            (b) => b.productId === prod.id && (warehouses.length === 0 || whSet.has(b.warehouseId)),
          );
          const totalOnHand = prodBals.reduce((a, b) => a + Number(b.quantityOnHand), 0);
          const totalAvail = prodBals.reduce(
            (a, b) => a + Math.max(0, Number(b.quantityOnHand) - Number(b.quantityReserved)),
            0,
          );
          const reorderLevel = Number(prod.reorderLevel);
          const hasAlert = alerts.some((al) => al.productId === prod.id);
          if (totalAvail <= reorderLevel || hasAlert) {
            const outflow30d = movements
              .filter((m) => m.productId === prod.id)
              .reduce((a, m) => a + Math.abs(Number(m.quantityDelta)), 0);
            const targetQty = Math.max(Number(prod.reorderQuantity || 10), reorderLevel * 2, Math.ceil(outflow30d));
            const suggestedQty = Math.max(1, Math.ceil(targetQty - totalAvail));
            const unitCost = Number(prod.costPrice || 0);
            const targetWh = warehouses[0];
            if (targetWh) {
              suggestions.push({
                productId: prod.id,
                sku: prod.sku,
                name: prod.name,
                warehouseId: targetWh.id,
                warehouseName: targetWh.name,
                onHand: totalOnHand,
                available: totalAvail,
                reorderLevel,
                thirtyDayOutflow: outflow30d,
                suggestedOrderQty: suggestedQty,
                estimatedCost: roundMoney(suggestedQty * unitCost),
              });
            }
          }
        }

        const sliced = suggestions.slice(0, limit);
        const totalEstSpend = roundMoney(sliced.reduce((a, s) => a + s.estimatedCost, 0));

        return {
          recordCount: sliced.length,
          summary: { itemsNeedingReplenishment: sliced.length, estimatedTotalSpend: totalEstSpend },
          data: { openAlertsCount: alerts.length, totalEstSpend, suggestions: sliced },
          suggestedProposal: sliced.length > 0
            ? {
                actionType: 'CREATE_PURCHASE_REQUEST',
                title: `Replenish ${sliced.length} low-stock SKU(s)`,
                rationale: `${sliced.length} inventory item(s) are at or below reorder threshold (estimated PR cost $${totalEstSpend.toFixed(2)}).`,
                payload: {
                  warehouseId: sliced[0]!.warehouseId,
                  notes: 'AI replenishment proposal based on real-time stock balance & velocity',
                  items: sliced.map((s) => ({
                    productId: s.productId,
                    quantity: s.suggestedOrderQty,
                    estimatedUnitCost: s.estimatedCost > 0 ? roundMoney(s.estimatedCost / s.suggestedOrderQty) : 0,
                  })),
                },
              }
            : null,
        };
      }

      case 'travel.profit_and_performance': {
        const [bookings, commissions, visaCases] = await Promise.all([
          tx.travelBooking.findMany({
            where: {
              tenantId: ctx.tenantId,
              ...ctx.locationFilter,
              status: { not: TravelBookingStatus.CANCELLED },
            },
          }),
          tx.travelAgentCommission.findMany({ where: { tenantId: ctx.tenantId, ...ctx.locationFilter } }),
          tx.travelVisaCase.findMany({ where: { tenantId: ctx.tenantId, ...ctx.locationFilter } }),
        ]);

        const totalSelling = roundMoney(bookings.reduce((a, b) => a + Number(b.totalSellingAmount), 0));
        const totalSupplierCost = roundMoney(bookings.reduce((a, b) => a + Number(b.totalSupplierCost), 0));
        const totalGrossProfit = roundMoney(totalSelling - totalSupplierCost);
        const totalCommissions = roundMoney(commissions.reduce((a, c) => a + Number(c.commissionAmount), 0));
        const netOperatingProfit = roundMoney(totalGrossProfit - totalCommissions);
        const marginPercent = totalSelling > 0 ? roundMoney((netOperatingProfit / totalSelling) * 100) : 0;

        return {
          recordCount: bookings.length,
          summary: { totalSelling, totalGrossProfit, netOperatingProfit, marginPercent },
          data: {
            bookingsCount: bookings.length,
            totalSelling,
            totalSupplierCost,
            totalGrossProfit,
            totalCommissions,
            netOperatingProfit,
            marginPercent,
            visaApprovedCount: visaCases.filter(
              (v) => v.status === TravelVisaStatus.APPROVED || v.status === TravelVisaStatus.ISSUED,
            ).length,
          },
        };
      }

      case 'crm.lead_scoring': {
        const limit = ctx.input.limit ?? 10;
        const leads = await tx.crmLead.findMany({
          where: {
            tenantId: ctx.tenantId,
            ...ctx.locationFilter,
            deletedAt: null,
            status: { notIn: [CrmLeadStatus.CONVERTED, CrmLeadStatus.LOST] },
          },
          include: {
            stage: { select: { name: true, probability: true, stageType: true } },
            activities: true,
            tasks: true,
          },
        });

        const scored = leads
          .map((l) => {
            const stageProb = Number(l.stage?.probability ?? 10);
            const valueScore = Math.min(25, Math.floor(Number(l.expectedValue ?? 0) / 500));
            const engagementScore = Math.min(20, (l.activities?.length ?? 0) * 5);
            const contactBonus = (l.email ? 5 : 0) + (l.phone ? 5 : 0);
            const pendingTasks = (l.tasks ?? []).filter((t) => t.status === CrmTaskStatus.PENDING).length;
            const rawScore = Math.min(100, Math.round(stageProb * 0.45 + valueScore + engagementScore + contactBonus + (pendingTasks > 0 ? 5 : 0)));
            const band = rawScore >= 75 ? 'HOT' : rawScore >= 45 ? 'WARM' : 'COLD';
            return {
              leadId: l.id,
              code: l.code,
              title: l.title,
              stageName: l.stage?.name ?? 'Open',
              expectedValue: Number(l.expectedValue ?? 0),
              score: rawScore,
              band,
              ownerUserId: l.ownerUserId,
            };
          })
          .sort((a, b) => b.score - a.score)
          .slice(0, limit);

        return {
          recordCount: scored.length,
          summary: { topLeadCode: scored[0]?.code ?? null, topScore: scored[0]?.score ?? 0 },
          data: { scoredLeads: scored },
        };
      }

      case 'sales.forecast_pipeline': {
        const [salesActive, retailActive, travelActive, crmActive] = await Promise.all([
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.SALES),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.CRM),
        ]);

        const thirtyDaysAgo = new Date(Date.now() - 30 * 86_400_000);
        const [inv30, pos30, trv30, openLeads] = await Promise.all([
          salesActive
            ? tx.salesInvoice.findMany({
                where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: { not: 'VOIDED' }, issueDate: { gte: thirtyDaysAgo } },
              })
            : Promise.resolve([]),
          retailActive
            ? tx.posSale.findMany({
                where: { tenantId: ctx.tenantId, ...ctx.locationFilter, soldAt: { gte: thirtyDaysAgo } },
              })
            : Promise.resolve([]),
          travelActive
            ? tx.travelBooking.findMany({
                where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: { not: TravelBookingStatus.CANCELLED }, createdAt: { gte: thirtyDaysAgo } },
              })
            : Promise.resolve([]),
          crmActive
            ? tx.crmLead.findMany({
                where: { tenantId: ctx.tenantId, ...ctx.locationFilter, deletedAt: null, status: { notIn: [CrmLeadStatus.CONVERTED, CrmLeadStatus.LOST] } },
                include: { stage: { select: { probability: true } } },
              })
            : Promise.resolve([]),
        ]);

        const trailing30dRevenue = roundMoney(
          inv30.reduce((a, i) => a + Number(i.totalAmount), 0) +
            pos30.reduce((a, p) => a + Number(p.totalAmount), 0) +
            trv30.reduce((a, b) => a + Number(b.totalSellingAmount), 0),
        );
        const weightedPipeline = roundMoney(
          openLeads.reduce(
            (a, l) => a + (Number(l.expectedValue ?? 0) * Number(l.stage?.probability ?? 10)) / 100,
            0,
          ),
        );
        const projectedNext30Days = roundMoney(trailing30dRevenue + weightedPipeline);

        return {
          recordCount: inv30.length + pos30.length + trv30.length + openLeads.length,
          summary: { trailing30dRevenue, weightedPipeline, projectedNext30Days },
          data: { trailing30dRevenue, weightedPipeline, projectedNext30Days, openLeadsCount: openLeads.length },
        };
      }

      case 'finance.revenue_analysis': {
        const [arInvoices, creditNotes, glEntries] = await Promise.all([
          tx.arInvoice.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, documentType: ArApDocumentType.INVOICE },
            include: { party: { select: { id: true, name: true } } },
          }),
          tx.arInvoice.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, documentType: ArApDocumentType.CREDIT_NOTE },
          }),
          tx.generalLedgerEntry.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter },
            include: { account: { select: { accountType: true } } },
          }),
        ]);

        const grossInvoiced = roundMoney(arInvoices.reduce((a, i) => a + Number(i.baseTotalAmount), 0));
        const totalCredits = roundMoney(creditNotes.reduce((a, c) => a + Number(c.baseTotalAmount), 0));
        const ledgerRevenue = roundMoney(
          glEntries
            .filter((g) => g.account?.accountType === AccountType.REVENUE)
            .reduce((a, g) => a + Number(g.baseCreditAmount) - Number(g.baseDebitAmount), 0),
        );

        return {
          recordCount: arInvoices.length + glEntries.length,
          summary: { grossInvoiced, totalCredits, ledgerRevenue },
          data: { grossInvoiced, totalCredits, netInvoiced: roundMoney(grossInvoiced - totalCredits), ledgerRevenue },
        };
      }

      case 'erp.anomaly_detection': {
        const anomalies: Array<{ severity: 'HIGH' | 'MEDIUM'; domain: string; title: string; detail: string }> = [];
        const [retailActive, travelActive] = await Promise.all([
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.RETAIL_POS),
          this.isModuleActiveSafe(tx, ctx.tenantId, ctx.companyId, BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS),
        ]);

        if (retailActive) {
          const sessions = await tx.cashierSession.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: CashierSessionStatus.CLOSED },
          });
          for (const s of sessions) {
            const variance = Math.abs(Number(s.cashVariance ?? 0));
            if (variance >= 10) {
              anomalies.push({
                severity: variance >= 50 ? 'HIGH' : 'MEDIUM',
                domain: 'RETAIL_POS',
                title: `Cashier drawer variance on ${s.sessionNumber}`,
                detail: `Cash variance of ${Number(s.cashVariance ?? 0).toFixed(2)} detected at shift close.`,
              });
            }
          }
        }

        if (travelActive) {
          const bookings = await tx.travelBooking.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: { not: TravelBookingStatus.CANCELLED } },
          });
          for (const b of bookings) {
            if (Number(b.grossMarginAmount) < 0) {
              anomalies.push({
                severity: 'HIGH',
                domain: 'TRAVEL',
                title: `Negative margin booking ${b.bookingNumber}`,
                detail: `Supplier cost (${Number(b.totalSupplierCost).toFixed(2)}) exceeds selling price (${Number(b.totalSellingAmount).toFixed(2)}).`,
              });
            }
          }
        }

        const [openAlerts, failedWorkflows] = await Promise.all([
          tx.lowStockAlert.count({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: LowStockAlertStatus.OPEN },
          }),
          tx.workflowExecution.count({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: WorkflowExecutionStatus.FAILED },
          }),
        ]);
        if (openAlerts > 0) {
          anomalies.push({
            severity: openAlerts >= 5 ? 'HIGH' : 'MEDIUM',
            domain: 'INVENTORY',
            title: `${openAlerts} unresolved low-stock alert(s)`,
            detail: 'Inventory availability dropped below configured reorder levels.',
          });
        }
        if (failedWorkflows > 0) {
          anomalies.push({
            severity: 'MEDIUM',
            domain: 'WORKFLOWS',
            title: `${failedWorkflows} failed workflow execution(s)`,
            detail: 'Review dead-letter executions in Workflow Automation.',
          });
        }

        return {
          recordCount: anomalies.length,
          summary: { anomalyCount: anomalies.length, highSeverityCount: anomalies.filter((a) => a.severity === 'HIGH').length },
          data: { anomalies },
        };
      }

      case 'travel.booking_assistance': {
        const companyWhere = ctx.companyId ? { companyId: ctx.companyId } : {};
        const [packages, visaCases, docs] = await Promise.all([
          tx.travelPackage.findMany({
            where: { tenantId: ctx.tenantId, ...companyWhere, isActive: true },
          }),
          tx.travelVisaCase.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter, status: { in: [TravelVisaStatus.DRAFT, TravelVisaStatus.SUBMITTED] } },
          }),
          tx.travelDocument.findMany({ where: { tenantId: ctx.tenantId, ...ctx.locationFilter } }),
        ]);

        const matchingPackages = packages.filter((p) => {
          const destOk = !ctx.input.destination || p.destination.toLowerCase().includes(ctx.input.destination.toLowerCase());
          const budgetOk = !ctx.input.maxBudget || Number(p.basePrice) <= ctx.input.maxBudget;
          return destOk && budgetOk;
        });
        const soon = Date.now() + 30 * 86_400_000;
        const expiringDocs = docs.filter((d) => d.expiresAt && new Date(d.expiresAt).getTime() <= soon);

        return {
          recordCount: matchingPackages.length + visaCases.length,
          summary: { matchingPackages: matchingPackages.length, pendingVisas: visaCases.length, expiringDocuments: expiringDocs.length },
          data: {
            recommendedPackages: matchingPackages.map((p) => ({
              id: p.id,
              code: p.code,
              name: p.name,
              destination: p.destination,
              basePrice: Number(p.basePrice),
            })),
            pendingVisaCasesCount: visaCases.length,
            expiringDocumentsCount: expiringDocs.length,
          },
        };
      }

      case 'crm.customer_followup_draft': {
        const companyWhere = ctx.companyId ? { companyId: ctx.companyId } : {};
        const party = ctx.input.customerId
          ? await tx.crmParty.findFirst({ where: { id: ctx.input.customerId, tenantId: ctx.tenantId, ...companyWhere, deletedAt: null } })
          : ctx.input.customerName
            ? await tx.crmParty.findFirst({
                where: {
                  tenantId: ctx.tenantId,
                  ...companyWhere,
                  deletedAt: null,
                  name: { contains: ctx.input.customerName, mode: 'insensitive' },
                },
              })
            : await tx.crmParty.findFirst({
                where: { tenantId: ctx.tenantId, ...companyWhere, partyType: 'CUSTOMER', deletedAt: null },
              });

        const openAr = party
          ? await tx.arInvoice.findMany({
              where: {
                tenantId: ctx.tenantId,
                partyId: party.id,
                status: { in: [ArApDocumentStatus.OPEN, ArApDocumentStatus.PARTIALLY_PAID] },
              },
            })
          : [];
        const totalDue = roundMoney(openAr.reduce((a, i) => a + Number(i.balanceAmount), 0));
        const displayName = party?.name ?? 'Valued Customer';
        const draftBody =
          totalDue > 0
            ? `Hello ${displayName}, we hope your week is going well. This is a courteous follow-up regarding your open balance of $${totalDue.toFixed(2)} across ${openAr.length} invoice(s). Please let us know if we can assist with settlement or an updated quote.`
            : `Hello ${displayName}, following up from our SalesFlow team to see how your recent experience has been and whether we can prepare an updated proposal for your upcoming needs.`;

        return {
          recordCount: party ? 1 : 0,
          summary: { customerFound: Boolean(party), openBalance: totalDue },
          data: {
            customerId: party?.id ?? null,
            customerName: displayName,
            openBalance: totalDue,
            tone: ctx.input.tone ?? 'FRIENDLY',
            draftSubject: `Follow-up from our team (${displayName})`,
            draftMessage: draftBody,
          },
          suggestedProposal: party
            ? {
                actionType: 'CREATE_CRM_FOLLOWUP_TASK',
                title: `Schedule follow-up task for ${displayName}`,
                rationale: `AI drafted a follow-up (${ctx.input.tone ?? 'FRIENDLY'}) addressing $${totalDue.toFixed(2)} open AR balance.`,
                payload: {
                  partyId: party.id,
                  title: `Follow up with ${displayName}`,
                  description: draftBody,
                },
              }
            : null,
        };
      }

      case 'finance.performance_explanation': {
        const [glEntries, expenses] = await Promise.all([
          tx.generalLedgerEntry.findMany({
            where: { tenantId: ctx.tenantId, ...ctx.locationFilter },
            include: { account: { select: { accountType: true, name: true, code: true } } },
          }),
          tx.expense.findMany({ where: { tenantId: ctx.tenantId, ...ctx.locationFilter } }),
        ]);

        let revenue = 0;
        let expensesTotal = 0;
        for (const g of glEntries) {
          if (g.account?.accountType === AccountType.REVENUE) {
            revenue = roundMoney(revenue + Number(g.baseCreditAmount) - Number(g.baseDebitAmount));
          } else if (g.account?.accountType === AccountType.EXPENSE) {
            expensesTotal = roundMoney(expensesTotal + Number(g.baseDebitAmount) - Number(g.baseCreditAmount));
          }
        }
        const netIncome = roundMoney(revenue - expensesTotal);

        return {
          recordCount: glEntries.length + expenses.length,
          summary: { ledgerRevenue: revenue, ledgerExpenses: expensesTotal, netIncome },
          data: {
            ledgerRevenue: revenue,
            ledgerExpenses: expensesTotal,
            netIncome,
            postedExpensesCount: expenses.length,
          },
        };
      }

      default:
        throw new BadRequestException(`No handler registered for tool '${ctx.toolKey}'`);
    }
  }
}
