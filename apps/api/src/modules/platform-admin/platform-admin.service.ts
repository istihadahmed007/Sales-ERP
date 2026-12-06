import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AuditOutcome,
  JournalEntryStatus,
  LowStockAlertStatus,
  ModuleInstallStatus,
  Prisma,
  SalesInvoiceStatus,
  SubscriptionPlan,
  TenantStatus,
  UserStatus,
} from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../common/utils/pagination';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { QueueService } from '../../infrastructure/queue/queue.service';
import { RedisService } from '../../infrastructure/redis/redis.service';
import { AuditService } from '../audit/audit.service';
import { RequestClientMeta } from '../auth/services/auth.service';
import { ErrorMonitoringService } from '../monitoring/error-monitoring.service';
import {
  PlatformAuditQueryDto,
  PlatformModulesQueryDto,
  PlatformTenantFilterQueryDto,
  PlatformTenantsQueryDto,
  PlatformUsersQueryDto,
  UpdateCatalogModuleDto,
  UpdatePlatformOperatorDto,
  UpdatePlatformTenantDto,
  UpdatePlatformUserStatusDto,
  UpsertPlatformTenantModuleDto,
} from './dto/platform-admin.dto';

function toNumber(val: unknown): number {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (typeof val === 'string') {
    const parsed = Number(val);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (val && typeof val === 'object' && 'toString' in val) {
    const parsed = Number(String(val));
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

function roundTwo(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

@Injectable()
export class PlatformAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appConfig: AppConfigService,
    private readonly auditService: AuditService,
    private readonly queueService: QueueService,
    private readonly redisService: RedisService,
    private readonly errorMonitoring: ErrorMonitoringService,
  ) {}

  private async resolveScopedTenants(
    tx: Prisma.TransactionClient,
    isDemoScope: boolean,
    requestedTenantId?: string,
  ) {
    const tenants = await tx.tenant.findMany({
      where: { deletedAt: null, isDemo: isDemoScope },
      select: {
        id: true,
        name: true,
        slug: true,
        defaultCurrency: true,
        plan: true,
        status: true,
        isDemo: true,
      },
    });

    if (requestedTenantId) {
      const matched = tenants.find((t) => t.id === requestedTenantId);
      if (!matched) {
        const otherScopeTenant = await tx.tenant.findFirst({
          where: { id: requestedTenantId, deletedAt: null },
          select: { id: true, isDemo: true },
        });
        if (otherScopeTenant) {
          throw new ForbiddenException(
            isDemoScope
              ? 'Demo platform operator cannot access non-demo tenant data'
              : 'Non-demo platform operator cannot inspect demo tenant records',
          );
        }
      }
      return { tenants, tenantIds: [requestedTenantId] };
    }

    return { tenants, tenantIds: tenants.map((t) => t.id) };
  }

  async getOperatorMe(actor: AuthenticatedUser) {
    return this.prisma.withSystemContext(async (tx) => {
      const now = new Date();
      const [user, activeSessionsCount] = await Promise.all([
        tx.user.findFirst({
          where: { id: actor.userId, deletedAt: null },
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            displayName: true,
            avatarUrl: true,
            locale: true,
            timezone: true,
            status: true,
            isPlatformOperator: true,
            isDemo: true,
            emailVerifiedAt: true,
            lastLoginAt: true,
            createdAt: true,
          },
        }),
        tx.userSession.count({
          where: { userId: actor.userId, revokedAt: null, expiresAt: { gt: now } },
        }),
      ]);

      if (!user || !user.isPlatformOperator) {
        throw new ForbiddenException('Platform operator privileges are required');
      }
      if (user.isDemo && !this.appConfig.isDemoAuthAllowed) {
        throw new ForbiddenException('Demo mode is disabled in this environment');
      }

      return {
        operator: {
          ...user,
          isDemo: Boolean(user.isDemo),
          emailVerified: Boolean(user.emailVerifiedAt),
        },
        demoMode: Boolean(user.isDemo),
        demoAuthAllowed: this.appConfig.isDemoAuthAllowed,
        sessionId: actor.sessionId,
        activeSessionsCount,
        verifiedAt: now.toISOString(),
      };
    });
  }

  async getOverview(actor?: AuthenticatedUser) {
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const isDemoScope = Boolean(actor?.isDemo);

    const dbData = await this.prisma.withSystemContext(async (tx) => {
      const [tenants, users, catalogModules] = await Promise.all([
        tx.tenant.findMany({
          where: { deletedAt: null, isDemo: isDemoScope },
          orderBy: { createdAt: 'desc' },
          include: {
            _count: {
              select: {
                companies: true,
                branches: true,
                tenantModules: true,
              },
            },
          },
        }),
        tx.user.findMany({
          where: { deletedAt: null, isDemo: isDemoScope },
          select: {
            id: true,
            status: true,
            isPlatformOperator: true,
            failedLoginCount: true,
            lockedUntil: true,
          },
        }),
        tx.businessModule.findMany({
          select: { id: true, key: true, isActive: true, isCore: true },
        }),
      ]);

      const scopedTenantIds = tenants.map((t) => t.id);
      const scopedUserIds = users.map((u) => u.id);
      const tenantFilter = { tenantId: { in: scopedTenantIds } };
      const auditScopeWhere: Prisma.AuditLogWhereInput = {
        OR: [
          { tenantId: { in: scopedTenantIds } },
          { actorUserId: { in: scopedUserIds } },
        ],
      };

      const [
        activeSessions,
        tenantModules,
        salesOrders,
        salesInvoices,
        salesPayments,
        posSales,
        travelBookings,
        productsCount,
        activeProductsCount,
        warehousesCount,
        stockBalances,
        openLowStockAlerts,
        journalEntries,
        arInvoices,
        apBills,
        deniedAuditLast24h,
        totalAuditLogs,
        recentAuditLogs,
      ] = await Promise.all([
        tx.userSession.count({
          where: { userId: { in: scopedUserIds }, revokedAt: null, expiresAt: { gt: now } },
        }),
        tx.tenantModule.findMany({
          where: tenantFilter,
          select: { id: true, status: true },
        }),
        tx.salesOrder.findMany({
          where: tenantFilter,
          select: { id: true, baseTotalAmount: true, totalAmount: true, status: true },
        }),
        tx.salesInvoice.findMany({
          where: tenantFilter,
          select: {
            id: true,
            status: true,
            issueDate: true,
            dueDate: true,
            baseTotalAmount: true,
            totalAmount: true,
            paidAmount: true,
            balanceAmount: true,
          },
        }),
        tx.salesPayment.findMany({
          where: tenantFilter,
          select: { id: true, baseAmount: true, amount: true },
        }),
        tx.posSale.findMany({
          where: tenantFilter,
          select: { id: true, totalAmount: true, soldAt: true },
        }),
        tx.travelBooking.findMany({
          where: tenantFilter,
          select: { id: true, totalSellingAmount: true, grossMarginAmount: true, createdAt: true },
        }),
        tx.product.count({ where: tenantFilter }),
        tx.product.count({ where: { ...tenantFilter, isActive: true } }),
        tx.warehouse.count({ where: { ...tenantFilter, isActive: true } }),
        tx.stockBalance.findMany({
          where: tenantFilter,
          select: { quantityOnHand: true, quantityReserved: true, averageCost: true },
        }),
        tx.lowStockAlert.count({ where: { ...tenantFilter, status: LowStockAlertStatus.OPEN } }),
        tx.journalEntry.findMany({
          where: tenantFilter,
          select: { id: true, status: true, baseTotalDebit: true, baseTotalCredit: true },
        }),
        tx.arInvoice.findMany({
          where: tenantFilter,
          select: { id: true, status: true, balanceAmount: true },
        }),
        tx.apBill.findMany({
          where: tenantFilter,
          select: { id: true, status: true, balanceAmount: true },
        }),
        tx.auditLog.count({
          where: {
            ...auditScopeWhere,
            outcome: { in: [AuditOutcome.DENIED, AuditOutcome.FAILURE] },
            createdAt: { gte: last24h },
          },
        }),
        tx.auditLog.count({ where: auditScopeWhere }),
        tx.auditLog.findMany({
          where: auditScopeWhere,
          take: 10,
          orderBy: { createdAt: 'desc' },
          include: {
            actor: { select: { id: true, email: true, displayName: true } },
          },
        }),
      ]);

      return {
        tenants,
        users,
        activeSessions,
        catalogModules,
        tenantModules,
        salesOrders,
        salesInvoices,
        salesPayments,
        posSales,
        travelBookings,
        productsCount,
        activeProductsCount,
        warehousesCount,
        stockBalances,
        openLowStockAlerts,
        journalEntries,
        arInvoices,
        apBills,
        deniedAuditLast24h,
        totalAuditLogs,
        recentAuditLogs,
      };
    });

    const monitoringSnap = this.errorMonitoring.getSnapshot();
    const [dbHealthy, redisHealthy] = await Promise.all([
      this.prisma.ping().catch(() => false),
      this.redisService
        .ping()
        .then((pong) => pong === 'PONG')
        .catch(() => false),
    ]);

    const tenantsByPlan = {
      STARTER: 0,
      GROWTH: 0,
      ENTERPRISE: 0,
    };
    const tenantsByStatus = {
      ACTIVE: 0,
      TRIAL: 0,
      SUSPENDED: 0,
      ARCHIVED: 0,
    };

    for (const t of dbData.tenants) {
      if (t.plan in tenantsByPlan) tenantsByPlan[t.plan as SubscriptionPlan] += 1;
      if (t.status in tenantsByStatus) tenantsByStatus[t.status as TenantStatus] += 1;
    }

    const usersSummary = {
      total: dbData.users.length,
      active: dbData.users.filter((u) => u.status === UserStatus.ACTIVE).length,
      pendingVerification: dbData.users.filter((u) => u.status === UserStatus.PENDING_VERIFICATION).length,
      suspended: dbData.users.filter((u) => u.status === UserStatus.SUSPENDED).length,
      locked: dbData.users.filter(
        (u) => u.status === UserStatus.LOCKED || (u.lockedUntil && new Date(u.lockedUntil) > now),
      ).length,
      platformOperators: dbData.users.filter((u) => u.isPlatformOperator).length,
      activeSessions: dbData.activeSessions,
    };

    const dailyMap = new Map<string, { date: string; invoiced: number; pos: number; travel: number }>();
    for (const inv of dbData.salesInvoices) {
      const key = new Date(inv.issueDate).toISOString().slice(0, 10);
      const entry = dailyMap.get(key) ?? { date: key, invoiced: 0, pos: 0, travel: 0 };
      entry.invoiced = roundTwo(entry.invoiced + toNumber(inv.baseTotalAmount || inv.totalAmount));
      dailyMap.set(key, entry);
    }
    for (const pos of dbData.posSales) {
      const key = new Date(pos.soldAt).toISOString().slice(0, 10);
      const entry = dailyMap.get(key) ?? { date: key, invoiced: 0, pos: 0, travel: 0 };
      entry.pos = roundTwo(entry.pos + toNumber(pos.totalAmount));
      dailyMap.set(key, entry);
    }
    for (const tb of dbData.travelBookings) {
      const key = new Date(tb.createdAt).toISOString().slice(0, 10);
      const entry = dailyMap.get(key) ?? { date: key, invoiced: 0, pos: 0, travel: 0 };
      entry.travel = roundTwo(entry.travel + toNumber(tb.totalSellingAmount));
      dailyMap.set(key, entry);
    }
    const revenueSeries = Array.from(dailyMap.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    const overdueInvoices = dbData.salesInvoices.filter(
      (i) =>
        new Date(i.dueDate) < now &&
        toNumber(i.balanceAmount) > 0 &&
        i.status !== SalesInvoiceStatus.PAID &&
        i.status !== SalesInvoiceStatus.VOIDED,
    );

    const postedJournals = dbData.journalEntries.filter((j) => j.status === JournalEntryStatus.POSTED);
    const totalPostedDebit = roundTwo(
      postedJournals.reduce((sum, j) => sum + toNumber(j.baseTotalDebit), 0),
    );
    const totalPostedCredit = roundTwo(
      postedJournals.reduce((sum, j) => sum + toNumber(j.baseTotalCredit), 0),
    );

    return {
      generatedAt: now.toISOString(),
      tenants: {
        total: dbData.tenants.length,
        active: tenantsByStatus.ACTIVE,
        trial: tenantsByStatus.TRIAL,
        suspended: tenantsByStatus.SUSPENDED,
        archived: tenantsByStatus.ARCHIVED,
        byPlan: tenantsByPlan,
      },
      users: usersSummary,
      modules: {
        catalogTotal: dbData.catalogModules.length,
        activeCatalog: dbData.catalogModules.filter((m) => m.isActive).length,
        tenantInstallsTotal: dbData.tenantModules.length,
        enabledInstalls: dbData.tenantModules.filter(
          (tm) => tm.status === ModuleInstallStatus.ENABLED,
        ).length,
        trialInstalls: dbData.tenantModules.filter((tm) => tm.status === ModuleInstallStatus.TRIAL)
          .length,
      },
      commerce: {
        salesOrdersCount: dbData.salesOrders.length,
        salesOrdersTotal: roundTwo(
          dbData.salesOrders.reduce((s, o) => s + toNumber(o.baseTotalAmount || o.totalAmount), 0),
        ),
        salesInvoicesCount: dbData.salesInvoices.length,
        salesInvoicesTotal: roundTwo(
          dbData.salesInvoices.reduce(
            (s, i) => s + toNumber(i.baseTotalAmount || i.totalAmount),
            0,
          ),
        ),
        salesInvoicesPaid: roundTwo(
          dbData.salesInvoices.reduce((s, i) => s + toNumber(i.paidAmount), 0),
        ),
        salesInvoicesOutstanding: roundTwo(
          dbData.salesInvoices.reduce((s, i) => s + toNumber(i.balanceAmount), 0),
        ),
        overdueInvoicesCount: overdueInvoices.length,
        overdueInvoicesBalance: roundTwo(
          overdueInvoices.reduce((s, i) => s + toNumber(i.balanceAmount), 0),
        ),
        salesPaymentsCount: dbData.salesPayments.length,
        salesPaymentsTotal: roundTwo(
          dbData.salesPayments.reduce((s, p) => s + toNumber(p.baseAmount || p.amount), 0),
        ),
        posSalesCount: dbData.posSales.length,
        posSalesTotal: roundTwo(dbData.posSales.reduce((s, p) => s + toNumber(p.totalAmount), 0)),
        travelBookingsCount: dbData.travelBookings.length,
        travelBookingsRevenue: roundTwo(
          dbData.travelBookings.reduce((s, b) => s + toNumber(b.totalSellingAmount), 0),
        ),
        travelBookingsMargin: roundTwo(
          dbData.travelBookings.reduce((s, b) => s + toNumber(b.grossMarginAmount), 0),
        ),
      },
      inventory: {
        productsCount: dbData.productsCount,
        activeProductsCount: dbData.activeProductsCount,
        warehousesCount: dbData.warehousesCount,
        stockBalanceLinesCount: dbData.stockBalances.length,
        totalUnitsOnHand: roundTwo(
          dbData.stockBalances.reduce((s, b) => s + toNumber(b.quantityOnHand), 0),
        ),
        totalUnitsReserved: roundTwo(
          dbData.stockBalances.reduce((s, b) => s + toNumber(b.quantityReserved), 0),
        ),
        estimatedStockValuation: roundTwo(
          dbData.stockBalances.reduce(
            (s, b) => s + toNumber(b.quantityOnHand) * toNumber(b.averageCost),
            0,
          ),
        ),
        openLowStockAlerts: dbData.openLowStockAlerts,
      },
      accounting: {
        journalEntriesTotal: dbData.journalEntries.length,
        postedJournalsCount: postedJournals.length,
        draftJournalsCount: dbData.journalEntries.filter(
          (j) => j.status === JournalEntryStatus.DRAFT,
        ).length,
        totalPostedDebit,
        totalPostedCredit,
        openArCount: dbData.arInvoices.filter((a) => toNumber(a.balanceAmount) > 0).length,
        arOpenBalance: roundTwo(
          dbData.arInvoices.reduce((s, a) => s + toNumber(a.balanceAmount), 0),
        ),
        openApCount: dbData.apBills.filter((a) => toNumber(a.balanceAmount) > 0).length,
        apOpenBalance: roundTwo(
          dbData.apBills.reduce((s, a) => s + toNumber(a.balanceAmount), 0),
        ),
      },
      security: {
        activeSessions: dbData.activeSessions,
        lockedOrFailedUsers: dbData.users.filter(
          (u) =>
            u.failedLoginCount > 0 ||
            u.status === UserStatus.LOCKED ||
            (u.lockedUntil && new Date(u.lockedUntil) > now),
        ).length,
        deniedAuditLast24h: dbData.deniedAuditLast24h,
        totalAuditLogs: dbData.totalAuditLogs,
      },
      monitoring: {
        uptimeSeconds: monitoringSnap.uptimeSeconds,
        workerEnabled: this.appConfig.workerEnabled,
        totalRequests: monitoringSnap.requests.total,
        status4xx: monitoringSnap.requests.status4xx,
        status5xx: monitoringSnap.requests.status5xx,
        avgLatencyMs: monitoringSnap.requests.avgLatencyMs,
        p95LatencyMs: monitoringSnap.requests.p95LatencyMs,
        dbHealthy,
        redisHealthy,
      },
      recentTenants: dbData.tenants.slice(0, 6),
      recentAuditLogs: dbData.recentAuditLogs,
      revenueSeries,
    };
  }

  private async listTenantsInTx(
    tx: Prisma.TransactionClient,
    query: PlatformTenantsQueryDto,
    actor?: AuthenticatedUser,
  ) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const search = query.search?.trim();
    const isDemoScope = Boolean(actor?.isDemo);

    const where: Prisma.TenantWhereInput = {
      deletedAt: null,
      isDemo: isDemoScope,
      ...(query.status ? { status: query.status } : {}),
      ...(query.plan ? { plan: query.plan } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' } },
              { slug: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [items, total] = await Promise.all([
      tx.tenant.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          _count: {
            select: {
              companies: { where: { deletedAt: null } },
              branches: { where: { deletedAt: null } },
              tenantModules: true,
            },
          },
        },
      }),
      tx.tenant.count({ where }),
    ]);

    const memberships = await tx.tenantMembership.findMany({
      where: { status: 'ACTIVE', tenantId: { in: items.map((i) => i.id) } },
      select: { tenantId: true },
    });

    const memberCountByTenant = new Map<string, number>();
    for (const m of memberships) {
      memberCountByTenant.set(m.tenantId, (memberCountByTenant.get(m.tenantId) ?? 0) + 1);
    }

    const enriched = items.map((item) => ({
      ...item,
      membersCount: memberCountByTenant.get(item.id) ?? 0,
    }));

    return buildPaginatedResponse(enriched, total, page, limit);
  }

  async listTenants(query: PlatformTenantsQueryDto, actor?: AuthenticatedUser) {
    return this.prisma.withSystemContext((tx) => this.listTenantsInTx(tx, query, actor));
  }

  async getTenantDetail(tenantId: string, actor?: AuthenticatedUser) {
    const isDemoScope = Boolean(actor?.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        include: {
          companies: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
          },
          tenantModules: {
            include: { module: true },
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }
      if (Boolean(tenant.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot inspect non-demo tenants'
            : 'Non-demo platform operator cannot inspect demo tenant records',
        );
      }

      const [branchesCount, membershipsCount, auditCount] = await Promise.all([
        tx.branch.count({ where: { tenantId, deletedAt: null } }),
        tx.tenantMembership.count({ where: { tenantId, status: 'ACTIVE' } }),
        tx.auditLog.count({ where: { tenantId } }),
      ]);

      return {
        ...tenant,
        stats: {
          branchesCount,
          membershipsCount,
          auditCount,
        },
      };
    });
  }

  async updateTenant(
    tenantId: string,
    actor: AuthenticatedUser,
    dto: UpdatePlatformTenantDto,
    meta: RequestClientMeta,
    auditAction = 'PLATFORM_TENANT_UPDATED',
  ) {
    if (!dto.status && !dto.plan) {
      throw new BadRequestException('At least one of status or plan must be provided');
    }

    const isDemoScope = Boolean(actor.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const existing = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
      });

      if (!existing) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }
      if (Boolean(existing.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot modify non-demo tenants'
            : 'Non-demo platform operator cannot modify demo tenant records',
        );
      }

      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          ...(dto.status ? { status: dto.status } : {}),
          ...(dto.plan ? { plan: dto.plan } : {}),
        },
        include: {
          _count: {
            select: {
              companies: { where: { deletedAt: null } },
              branches: { where: { deletedAt: null } },
              tenantModules: true,
            },
          },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: auditAction,
          resourceType: 'tenant',
          resourceId: tenantId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            previousStatus: existing.status,
            nextStatus: updated.status,
            previousPlan: existing.plan,
            nextPlan: updated.plan,
            reason: dto.reason ?? null,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async getSubscriptions(query: PlatformTenantsQueryDto, actor?: AuthenticatedUser) {
    const isDemoScope = Boolean(actor?.isDemo);
    const { paginated, allTenants } = await this.prisma.withSystemContext(async (tx) => {
      const [paged, tenantsSummary] = await Promise.all([
        this.listTenantsInTx(tx, query, actor),
        tx.tenant.findMany({
          where: { deletedAt: null, isDemo: isDemoScope },
          select: { plan: true, status: true },
        }),
      ]);
      return { paginated: paged, allTenants: tenantsSummary };
    });

    const byPlan: Record<SubscriptionPlan, { total: number; active: number; trial: number; suspended: number }> = {
      STARTER: { total: 0, active: 0, trial: 0, suspended: 0 },
      GROWTH: { total: 0, active: 0, trial: 0, suspended: 0 },
      ENTERPRISE: { total: 0, active: 0, trial: 0, suspended: 0 },
    };

    for (const tenant of allTenants) {
      const bucket = byPlan[tenant.plan];
      if (!bucket) continue;
      bucket.total += 1;
      if (tenant.status === TenantStatus.ACTIVE) bucket.active += 1;
      if (tenant.status === TenantStatus.TRIAL) bucket.trial += 1;
      if (tenant.status === TenantStatus.SUSPENDED) bucket.suspended += 1;
    }

    return {
      summary: byPlan,
      tenants: paginated,
    };
  }

  async listUsers(query: PlatformUsersQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const search = query.search?.trim();
    const now = new Date();
    const isDemoScope = Boolean(actor?.isDemo);

    const where: Prisma.UserWhereInput = {
      deletedAt: null,
      isDemo: isDemoScope,
      ...(query.status ? { status: query.status } : {}),
      ...(query.isPlatformOperator !== undefined
        ? { isPlatformOperator: query.isPlatformOperator === 'true' }
        : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search, mode: 'insensitive' } },
              { displayName: { contains: search, mode: 'insensitive' } },
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withSystemContext(async (tx) => {
      const [rows, total] = await Promise.all([
        tx.user.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            displayName: true,
            phone: true,
            status: true,
            isPlatformOperator: true,
            isDemo: true,
            emailVerifiedAt: true,
            failedLoginCount: true,
            lockedUntil: true,
            lastLoginAt: true,
            createdAt: true,
            updatedAt: true,
          },
        }),
        tx.user.count({ where }),
      ]);

      const rowUserIds = rows.map((r) => r.id);
      const [memberships, activeSessions] = await Promise.all([
        tx.tenantMembership.findMany({
          where: { status: 'ACTIVE', userId: { in: rowUserIds } },
          select: { userId: true, tenantId: true },
        }),
        tx.userSession.findMany({
          where: { revokedAt: null, expiresAt: { gt: now }, userId: { in: rowUserIds } },
          select: { userId: true },
        }),
      ]);

      const membershipCounts = new Map<string, number>();
      for (const m of memberships) {
        membershipCounts.set(m.userId, (membershipCounts.get(m.userId) ?? 0) + 1);
      }

      const sessionCounts = new Map<string, number>();
      for (const s of activeSessions) {
        sessionCounts.set(s.userId, (sessionCounts.get(s.userId) ?? 0) + 1);
      }

      const items = rows.map((u) => ({
        ...u,
        emailVerified: Boolean(u.emailVerifiedAt),
        membershipsCount: membershipCounts.get(u.id) ?? 0,
        activeSessionsCount: sessionCounts.get(u.id) ?? 0,
      }));

      return buildPaginatedResponse(items, total, page, limit);
    });
  }

  async listAdministrators(actor?: AuthenticatedUser) {
    const now = new Date();
    const isDemoScope = Boolean(actor?.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const admins = await tx.user.findMany({
        where: { deletedAt: null, isPlatformOperator: true, isDemo: isDemoScope },
        orderBy: [{ createdAt: 'asc' }],
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          displayName: true,
          status: true,
          isPlatformOperator: true,
          isDemo: true,
          emailVerifiedAt: true,
          lastLoginAt: true,
          createdAt: true,
        },
      });
      const adminIds = admins.map((a) => a.id);
      const [activeSessions, recentAdminAudit] = await Promise.all([
        tx.userSession.findMany({
          where: { revokedAt: null, expiresAt: { gt: now }, userId: { in: adminIds } },
          select: { userId: true },
        }),
        tx.auditLog.findMany({
          where: {
            actorUserId: { in: adminIds },
            action: {
              in: [
                'PLATFORM_OPERATOR_BOOTSTRAPPED',
                'PLATFORM_OPERATOR_GRANTED',
                'PLATFORM_OPERATOR_REVOKED',
                'SYSTEM_OPERATOR_ACCESS_DENIED',
                'AUTH_DEMO_LOGIN_SUCCESS',
              ],
            },
          },
          take: 20,
          orderBy: { createdAt: 'desc' },
          include: {
            actor: { select: { id: true, email: true, displayName: true } },
          },
        }),
      ]);

      const sessionCounts = new Map<string, number>();
      for (const s of activeSessions) {
        sessionCounts.set(s.userId, (sessionCounts.get(s.userId) ?? 0) + 1);
      }

      return {
        administrators: admins.map((a) => ({
          ...a,
          emailVerified: Boolean(a.emailVerifiedAt),
          activeSessionsCount: sessionCounts.get(a.id) ?? 0,
        })),
        recentAdminAudit,
      };
    });
  }

  async updateUserStatus(
    userId: string,
    actor: AuthenticatedUser,
    dto: UpdatePlatformUserStatusDto,
    meta: RequestClientMeta,
  ) {
    if (actor.userId === userId && dto.status === UserStatus.SUSPENDED) {
      throw new ForbiddenException('Platform administrators cannot suspend their own account');
    }

    const isDemoScope = Boolean(actor.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: {
          id: true,
          email: true,
          status: true,
          isPlatformOperator: true,
          isDemo: true,
        },
      });

      if (!target) {
        throw new NotFoundException(`User ${userId} was not found`);
      }
      if (Boolean(target.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot modify non-demo user accounts'
            : 'Non-demo platform operator cannot modify demo user accounts',
        );
      }

      if (target.isPlatformOperator && dto.status === UserStatus.SUSPENDED) {
        const activeAdmins = await tx.user.count({
          where: {
            deletedAt: null,
            isPlatformOperator: true,
            isDemo: isDemoScope,
            status: UserStatus.ACTIVE,
          },
        });
        if (activeAdmins <= 1) {
          throw new UnprocessableEntityException(
            'Cannot suspend the last active Platform Super Admin',
          );
        }
      }

      const now = new Date();
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          status: dto.status,
          ...(dto.status === UserStatus.ACTIVE
            ? { failedLoginCount: 0, lockedUntil: null }
            : { tokenVersion: { increment: 1 } }),
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          status: true,
          isPlatformOperator: true,
          failedLoginCount: true,
          lockedUntil: true,
          updatedAt: true,
        },
      });

      let revokedSessions = 0;
      if (dto.status === UserStatus.SUSPENDED) {
        const res = await tx.userSession.updateMany({
          where: { userId, revokedAt: null },
          data: {
            revokedAt: now,
            revokedReason: 'PLATFORM_ADMIN_SUSPENDED',
          },
        });
        revokedSessions = res.count;
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PLATFORM_USER_STATUS_UPDATED',
          resourceType: 'user',
          resourceId: userId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            targetEmail: target.email,
            previousStatus: target.status,
            nextStatus: updated.status,
            revokedSessions,
            reason: dto.reason ?? null,
          },
        },
        tx,
      );

      return { ...updated, revokedSessions };
    });
  }

  async updatePlatformOperatorFlag(
    userId: string,
    actor: AuthenticatedUser,
    dto: UpdatePlatformOperatorDto,
    meta: RequestClientMeta,
  ) {
    if (actor.userId === userId && !dto.isPlatformOperator) {
      throw new ForbiddenException(
        'Platform administrators cannot revoke their own platform operator access',
      );
    }

    const isDemoScope = Boolean(actor.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: {
          id: true,
          email: true,
          displayName: true,
          status: true,
          emailVerifiedAt: true,
          isPlatformOperator: true,
          isDemo: true,
        },
      });

      if (!target) {
        throw new NotFoundException(`User ${userId} was not found`);
      }
      if (Boolean(target.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot modify non-demo user privileges'
            : 'Non-demo platform operator cannot modify demo user privileges',
        );
      }

      if (dto.isPlatformOperator) {
        if (!target.emailVerifiedAt || target.status !== UserStatus.ACTIVE) {
          throw new UnprocessableEntityException(
            'Only email-verified ACTIVE users can be granted Platform Super Admin access',
          );
        }
      } else if (target.isPlatformOperator) {
        const activeAdmins = await tx.user.count({
          where: {
            deletedAt: null,
            isPlatformOperator: true,
            isDemo: isDemoScope,
            status: UserStatus.ACTIVE,
          },
        });
        if (activeAdmins <= 1) {
          throw new UnprocessableEntityException(
            'Cannot revoke the last remaining Platform Super Admin',
          );
        }
      }

      const now = new Date();
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          isPlatformOperator: dto.isPlatformOperator,
          tokenVersion: { increment: 1 },
        },
        select: {
          id: true,
          email: true,
          displayName: true,
          status: true,
          isPlatformOperator: true,
          updatedAt: true,
        },
      });

      const revoked = await tx.userSession.updateMany({
        where: { userId, revokedAt: null },
        data: {
          revokedAt: now,
          revokedReason: dto.isPlatformOperator
            ? 'PLATFORM_OPERATOR_GRANTED'
            : 'PLATFORM_OPERATOR_REVOKED',
        },
      });

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: dto.isPlatformOperator
            ? 'PLATFORM_OPERATOR_GRANTED'
            : 'PLATFORM_OPERATOR_REVOKED',
          resourceType: 'user',
          resourceId: userId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            targetEmail: target.email,
            previousIsPlatformOperator: target.isPlatformOperator,
            newIsPlatformOperator: dto.isPlatformOperator,
            revokedSessions: revoked.count,
            reason: dto.reason ?? null,
          },
        },
        tx,
      );

      return { ...updated, revokedSessions: revoked.count };
    });
  }

  async revokeUserSessions(
    userId: string,
    actor: AuthenticatedUser,
    meta: RequestClientMeta,
  ) {
    const isDemoScope = Boolean(actor.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const target = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: { id: true, email: true, isDemo: true },
      });
      if (!target) {
        throw new NotFoundException(`User ${userId} was not found`);
      }
      if (Boolean(target.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot revoke non-demo user sessions'
            : 'Non-demo platform operator cannot revoke demo user sessions',
        );
      }

      const now = new Date();
      const isSelf = actor.userId === userId;
      const res = await tx.userSession.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(isSelf ? { id: { not: actor.sessionId } } : {}),
        },
        data: {
          revokedAt: now,
          revokedReason: 'PLATFORM_ADMIN_REVOKED_SESSIONS',
        },
      });

      if (!isSelf) {
        await tx.user.update({
          where: { id: userId },
          data: { tokenVersion: { increment: 1 } },
        });
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PLATFORM_USER_SESSIONS_REVOKED',
          resourceType: 'user',
          resourceId: userId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            targetEmail: target.email,
            revokedCount: res.count,
            preservedCurrentAdminSession: isSelf,
          },
        },
        tx,
      );

      return { userId, revokedCount: res.count };
    });
  }

  async getSalesAndRevenue(query: PlatformTenantFilterQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const now = new Date();
    const isDemoScope = Boolean(actor?.isDemo);

    return this.prisma.withSystemContext(async (tx) => {
      const { tenants, tenantIds } = await this.resolveScopedTenants(tx, isDemoScope, query.tenantId);
      const filter = { tenantId: { in: tenantIds } };

      const [orders, allInvoices, invoicesPage, invoicesTotal, payments, posSales, travelBookings] =
        await Promise.all([
          tx.salesOrder.findMany({
            where: filter,
            select: {
              tenantId: true,
              status: true,
              baseTotalAmount: true,
              totalAmount: true,
            },
          }),
          tx.salesInvoice.findMany({
            where: filter,
            select: {
              tenantId: true,
              status: true,
              issueDate: true,
              dueDate: true,
              baseTotalAmount: true,
              totalAmount: true,
              paidAmount: true,
              balanceAmount: true,
            },
          }),
          tx.salesInvoice.findMany({
            where: filter,
            skip,
            take: limit,
            orderBy: [{ issueDate: 'desc' }, { createdAt: 'desc' }],
            select: {
              id: true,
              tenantId: true,
              invoiceNumber: true,
              status: true,
              issueDate: true,
              dueDate: true,
              currency: true,
              totalAmount: true,
              baseTotalAmount: true,
              paidAmount: true,
              balanceAmount: true,
            },
          }),
          tx.salesInvoice.count({ where: filter }),
          tx.salesPayment.findMany({
            where: filter,
            select: { tenantId: true, baseAmount: true, amount: true },
          }),
          tx.posSale.findMany({
            where: filter,
            select: { tenantId: true, totalAmount: true },
          }),
          tx.travelBooking.findMany({
            where: filter,
            select: { tenantId: true, totalSellingAmount: true, grossMarginAmount: true },
          }),
        ]);

      const tenantMap = new Map(tenants.map((t) => [t.id, t]));
      const byTenant = new Map<
        string,
        {
          tenantId: string;
          tenantName: string;
          tenantSlug: string;
          ordersCount: number;
          invoicedTotal: number;
          paidTotal: number;
          outstandingTotal: number;
          posTotal: number;
          travelRevenue: number;
        }
      >();

      const getBucket = (tid: string) => {
        const existing = byTenant.get(tid);
        if (existing) return existing;
        const meta = tenantMap.get(tid);
        const created = {
          tenantId: tid,
          tenantName: meta?.name ?? 'Unknown Tenant',
          tenantSlug: meta?.slug ?? tid.slice(0, 8),
          ordersCount: 0,
          invoicedTotal: 0,
          paidTotal: 0,
          outstandingTotal: 0,
          posTotal: 0,
          travelRevenue: 0,
        };
        byTenant.set(tid, created);
        return created;
      };

      for (const o of orders) {
        getBucket(o.tenantId).ordersCount += 1;
      }
      for (const i of allInvoices) {
        const b = getBucket(i.tenantId);
        b.invoicedTotal = roundTwo(b.invoicedTotal + toNumber(i.baseTotalAmount || i.totalAmount));
        b.paidTotal = roundTwo(b.paidTotal + toNumber(i.paidAmount));
        b.outstandingTotal = roundTwo(b.outstandingTotal + toNumber(i.balanceAmount));
      }
      for (const p of posSales) {
        const b = getBucket(p.tenantId);
        b.posTotal = roundTwo(b.posTotal + toNumber(p.totalAmount));
      }
      for (const tb of travelBookings) {
        const b = getBucket(tb.tenantId);
        b.travelRevenue = roundTwo(b.travelRevenue + toNumber(tb.totalSellingAmount));
      }

      const overdueInvoices = allInvoices.filter(
        (i) =>
          new Date(i.dueDate) < now &&
          toNumber(i.balanceAmount) > 0 &&
          i.status !== SalesInvoiceStatus.PAID &&
          i.status !== SalesInvoiceStatus.VOIDED,
      );

      return {
        summary: {
          ordersCount: orders.length,
          ordersTotal: roundTwo(orders.reduce((s, o) => s + toNumber(o.baseTotalAmount || o.totalAmount), 0)),
          invoicesCount: allInvoices.length,
          invoicesTotal: roundTwo(
            allInvoices.reduce((s, i) => s + toNumber(i.baseTotalAmount || i.totalAmount), 0),
          ),
          paidTotal: roundTwo(allInvoices.reduce((s, i) => s + toNumber(i.paidAmount), 0)),
          outstandingTotal: roundTwo(allInvoices.reduce((s, i) => s + toNumber(i.balanceAmount), 0)),
          overdueCount: overdueInvoices.length,
          overdueBalance: roundTwo(overdueInvoices.reduce((s, i) => s + toNumber(i.balanceAmount), 0)),
          paymentsCount: payments.length,
          paymentsTotal: roundTwo(payments.reduce((s, p) => s + toNumber(p.baseAmount || p.amount), 0)),
          posSalesCount: posSales.length,
          posSalesTotal: roundTwo(posSales.reduce((s, p) => s + toNumber(p.totalAmount), 0)),
          travelBookingsCount: travelBookings.length,
          travelRevenue: roundTwo(travelBookings.reduce((s, b) => s + toNumber(b.totalSellingAmount), 0)),
          travelMargin: roundTwo(travelBookings.reduce((s, b) => s + toNumber(b.grossMarginAmount), 0)),
        },
        tenantBreakdown: Array.from(byTenant.values()).sort((a, b) => b.invoicedTotal - a.invoicedTotal),
        recentInvoices: buildPaginatedResponse(
          invoicesPage.map((inv) => ({
            ...inv,
            tenantName: tenantMap.get(inv.tenantId)?.name ?? 'Unknown',
            totalAmount: toNumber(inv.baseTotalAmount || inv.totalAmount),
            paidAmount: toNumber(inv.paidAmount),
            balanceAmount: toNumber(inv.balanceAmount),
          })),
          invoicesTotal,
          page,
          limit,
        ),
      };
    });
  }

  async getInventoryOverview(query: PlatformTenantFilterQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const search = query.search?.trim().toLowerCase();
    const isDemoScope = Boolean(actor?.isDemo);

    return this.prisma.withSystemContext(async (tx) => {
      const { tenants, tenantIds } = await this.resolveScopedTenants(tx, isDemoScope, query.tenantId);
      const filter = { tenantId: { in: tenantIds } };
      const [
        productsCount,
        activeProductsCount,
        warehousesCount,
        allBalances,
        balancesPage,
        balancesTotal,
        openAlerts,
      ] = await Promise.all([
        tx.product.count({ where: filter }),
        tx.product.count({ where: { ...filter, isActive: true } }),
        tx.warehouse.count({ where: { ...filter, isActive: true } }),
        tx.stockBalance.findMany({
          where: filter,
          select: { quantityOnHand: true, quantityReserved: true, quantityIncoming: true, averageCost: true },
        }),
        tx.stockBalance.findMany({
          where: filter,
          skip,
          take: limit,
          orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }],
          include: {
            product: { select: { id: true, sku: true, name: true, reorderLevel: true } },
            warehouse: { select: { id: true, code: true, name: true } },
          },
        }),
        tx.stockBalance.count({ where: filter }),
        tx.lowStockAlert.findMany({
          where: { ...filter, status: LowStockAlertStatus.OPEN },
          take: 15,
          orderBy: { createdAt: 'desc' },
          include: {
            product: { select: { id: true, sku: true, name: true } },
            warehouse: { select: { id: true, code: true, name: true } },
          },
        }),
      ]);

      const tenantMap = new Map(tenants.map((t) => [t.id, t]));
      const filteredPage = search
        ? balancesPage.filter(
            (b) =>
              b.product?.sku?.toLowerCase().includes(search) ||
              b.product?.name?.toLowerCase().includes(search) ||
              b.warehouse?.name?.toLowerCase().includes(search),
          )
        : balancesPage;

      return {
        summary: {
          productsCount,
          activeProductsCount,
          warehousesCount,
          stockLinesCount: allBalances.length,
          totalOnHand: roundTwo(allBalances.reduce((s, b) => s + toNumber(b.quantityOnHand), 0)),
          totalReserved: roundTwo(allBalances.reduce((s, b) => s + toNumber(b.quantityReserved), 0)),
          totalIncoming: roundTwo(allBalances.reduce((s, b) => s + toNumber(b.quantityIncoming), 0)),
          estimatedValuation: roundTwo(
            allBalances.reduce((s, b) => s + toNumber(b.quantityOnHand) * toNumber(b.averageCost), 0),
          ),
          openAlertsCount: openAlerts.length,
        },
        openAlerts: openAlerts.map((a) => ({
          ...a,
          tenantName: tenantMap.get(a.tenantId)?.name ?? 'Unknown',
        })),
        stockBalances: buildPaginatedResponse(
          filteredPage.map((b) => ({
            id: b.id,
            tenantId: b.tenantId,
            tenantName: tenantMap.get(b.tenantId)?.name ?? 'Unknown',
            productSku: b.product?.sku ?? '-',
            productName: b.product?.name ?? 'Unknown Product',
            reorderLevel: toNumber(b.product?.reorderLevel ?? 0),
            warehouseCode: b.warehouse?.code ?? '-',
            warehouseName: b.warehouse?.name ?? 'Unknown Warehouse',
            quantityOnHand: toNumber(b.quantityOnHand),
            quantityReserved: toNumber(b.quantityReserved),
            quantityIncoming: toNumber(b.quantityIncoming),
            averageCost: toNumber(b.averageCost),
            valuation: roundTwo(toNumber(b.quantityOnHand) * toNumber(b.averageCost)),
          })),
          balancesTotal,
          page,
          limit,
        ),
      };
    });
  }

  async getAccountingOverview(query: PlatformTenantFilterQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const isDemoScope = Boolean(actor?.isDemo);

    return this.prisma.withSystemContext(async (tx) => {
      const { tenants, tenantIds } = await this.resolveScopedTenants(tx, isDemoScope, query.tenantId);
      const filter = { tenantId: { in: tenantIds } };

      const [allJournals, journalsPage, journalsTotal, arInvoices, apBills, payments] =
        await Promise.all([
          tx.journalEntry.findMany({
            where: filter,
            select: { status: true, baseTotalDebit: true, baseTotalCredit: true },
          }),
          tx.journalEntry.findMany({
            where: filter,
            skip,
            take: limit,
            orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
            select: {
              id: true,
              tenantId: true,
              entryNumber: true,
              entryDate: true,
              sourceType: true,
              description: true,
              currency: true,
              baseTotalDebit: true,
              baseTotalCredit: true,
              status: true,
            },
          }),
          tx.journalEntry.count({ where: filter }),
          tx.arInvoice.findMany({
            where: filter,
            select: { balanceAmount: true },
          }),
          tx.apBill.findMany({
            where: filter,
            select: { balanceAmount: true },
          }),
          tx.payment.findMany({
            where: filter,
            select: { baseAmount: true, amount: true },
          }),
        ]);

      const tenantMap = new Map(tenants.map((t) => [t.id, t]));
      const posted = allJournals.filter((j) => j.status === JournalEntryStatus.POSTED);
      const totalBaseDebit = roundTwo(posted.reduce((s, j) => s + toNumber(j.baseTotalDebit), 0));
      const totalBaseCredit = roundTwo(posted.reduce((s, j) => s + toNumber(j.baseTotalCredit), 0));

      return {
        summary: {
          journalEntriesTotal: allJournals.length,
          postedCount: posted.length,
          draftCount: allJournals.filter((j) => j.status === JournalEntryStatus.DRAFT).length,
          reversedCount: allJournals.filter((j) => j.status === JournalEntryStatus.REVERSED).length,
          totalBaseDebit,
          totalBaseCredit,
          balanceDiscrepancy: roundTwo(totalBaseDebit - totalBaseCredit),
          arOpenCount: arInvoices.filter((a) => toNumber(a.balanceAmount) > 0).length,
          arOpenBalance: roundTwo(arInvoices.reduce((s, a) => s + toNumber(a.balanceAmount), 0)),
          apOpenCount: apBills.filter((a) => toNumber(a.balanceAmount) > 0).length,
          apOpenBalance: roundTwo(apBills.reduce((s, a) => s + toNumber(a.balanceAmount), 0)),
          paymentsCount: payments.length,
          paymentsTotal: roundTwo(payments.reduce((s, p) => s + toNumber(p.baseAmount || p.amount), 0)),
        },
        journalEntries: buildPaginatedResponse(
          journalsPage.map((j) => ({
            ...j,
            tenantName: tenantMap.get(j.tenantId)?.name ?? 'Unknown',
            baseTotalDebit: toNumber(j.baseTotalDebit),
            baseTotalCredit: toNumber(j.baseTotalCredit),
          })),
          journalsTotal,
          page,
          limit,
        ),
      };
    });
  }

  async listModulesOverview(query: PlatformModulesQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const isDemoScope = Boolean(actor?.isDemo);

    return this.prisma.withSystemContext(async (tx) => {
      const { tenants, tenantIds } = await this.resolveScopedTenants(tx, isDemoScope, query.tenantId);
      const [catalog, allInstalls] = await Promise.all([
        tx.businessModule.findMany({
          orderBy: [{ isCore: 'desc' }, { category: 'asc' }, { key: 'asc' }],
        }),
        tx.tenantModule.findMany({
          where: { tenantId: { in: tenantIds } },
          include: { module: true },
        }),
      ]);

      const tenantMap = new Map(tenants.map((t) => [t.id, t]));
      const installCountsByModuleId = new Map<string, { enabled: number; trial: number; disabled: number }>();
      for (const inst of allInstalls) {
        const entry = installCountsByModuleId.get(inst.moduleId) ?? {
          enabled: 0,
          trial: 0,
          disabled: 0,
        };
        if (inst.status === ModuleInstallStatus.ENABLED) entry.enabled += 1;
        else if (inst.status === ModuleInstallStatus.TRIAL) entry.trial += 1;
        else entry.disabled += 1;
        installCountsByModuleId.set(inst.moduleId, entry);
      }

      const filteredInstalls = allInstalls.filter((inst) => {
        if (query.tenantId && inst.tenantId !== query.tenantId) return false;
        if (query.moduleKey && inst.module?.key !== query.moduleKey) return false;
        if (query.status && inst.status !== query.status) return false;
        return true;
      });

      const pagedInstalls = filteredInstalls
        .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
        .slice(skip, skip + limit)
        .map((inst) => ({
          ...inst,
          tenantName: tenantMap.get(inst.tenantId)?.name ?? 'Unknown',
          tenantSlug: tenantMap.get(inst.tenantId)?.slug ?? '-',
        }));

      return {
        catalog: catalog.map((mod) => ({
          ...mod,
          installStats: installCountsByModuleId.get(mod.id) ?? {
            enabled: 0,
            trial: 0,
            disabled: 0,
          },
        })),
        tenantModules: buildPaginatedResponse(pagedInstalls, filteredInstalls.length, page, limit),
      };
    });
  }

  async updateCatalogModule(
    moduleKey: string,
    actor: AuthenticatedUser,
    dto: UpdateCatalogModuleDto,
    meta: RequestClientMeta,
  ) {
    if (actor.isDemo) {
      throw new ForbiddenException(
        'Demo platform operator cannot modify the global platform module catalog',
      );
    }
    return this.prisma.withSystemContext(async (tx) => {
      const mod = await tx.businessModule.findUnique({ where: { key: moduleKey } });
      if (!mod) {
        throw new NotFoundException(`Business module '${moduleKey}' was not found`);
      }

      if (mod.isCore && !dto.isActive) {
        throw new UnprocessableEntityException(
          `Core platform module '${mod.key}' cannot be deactivated globally`,
        );
      }

      const updated = await tx.businessModule.update({
        where: { id: mod.id },
        data: { isActive: dto.isActive },
      });

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PLATFORM_MODULE_CATALOG_UPDATED',
          resourceType: 'business_module',
          resourceId: mod.key,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            moduleKey: mod.key,
            previousIsActive: mod.isActive,
            newIsActive: updated.isActive,
            reason: dto.reason ?? null,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async upsertTenantModuleAsOperator(
    tenantId: string,
    actor: AuthenticatedUser,
    dto: UpsertPlatformTenantModuleDto,
    meta: RequestClientMeta,
  ) {
    const isDemoScope = Boolean(actor.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const [tenant, mod] = await Promise.all([
        tx.tenant.findFirst({
          where: { id: tenantId, deletedAt: null },
          select: { id: true, name: true, isDemo: true },
        }),
        tx.businessModule.findUnique({ where: { key: dto.moduleKey } }),
      ]);

      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }
      if (Boolean(tenant.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot modify non-demo tenant module entitlements'
            : 'Non-demo platform operator cannot modify demo tenant module entitlements',
        );
      }
      if (!mod) {
        throw new NotFoundException(`Business module '${dto.moduleKey}' was not found`);
      }

      if (
        (dto.status === ModuleInstallStatus.ENABLED || dto.status === ModuleInstallStatus.TRIAL) &&
        !mod.isActive
      ) {
        throw new UnprocessableEntityException(
          `Global catalog module '${mod.key}' is currently inactive`,
        );
      }

      if (
        mod.isCore &&
        (dto.status === ModuleInstallStatus.DISABLED || dto.status === ModuleInstallStatus.SUSPENDED)
      ) {
        throw new UnprocessableEntityException(`Core module '${mod.key}' cannot be disabled`);
      }

      if (
        (dto.status === ModuleInstallStatus.ENABLED || dto.status === ModuleInstallStatus.TRIAL) &&
        mod.dependsOnKeys.length > 0
      ) {
        const enabledDeps = await tx.tenantModule.findMany({
          where: {
            tenantId,
            status: { in: [ModuleInstallStatus.ENABLED, ModuleInstallStatus.TRIAL] },
            module: { key: { in: mod.dependsOnKeys } },
          },
          include: { module: { select: { key: true } } },
        });
        const satisfied = new Set(enabledDeps.map((d) => d.module.key));
        const missing = mod.dependsOnKeys.filter((k) => !satisfied.has(k));
        if (missing.length > 0) {
          throw new BadRequestException(
            `Cannot enable '${mod.key}' before dependencies: ${missing.join(', ')}`,
          );
        }
      }

      const now = new Date();
      const updated = await tx.tenantModule.upsert({
        where: {
          tenantId_moduleId: {
            tenantId,
            moduleId: mod.id,
          },
        },
        update: {
          status: dto.status,
          enabledAt:
            dto.status === ModuleInstallStatus.ENABLED || dto.status === ModuleInstallStatus.TRIAL
              ? now
              : undefined,
          disabledAt: dto.status === ModuleInstallStatus.DISABLED ? now : null,
          ...(dto.config !== undefined ? { config: dto.config as Prisma.InputJsonValue } : {}),
        },
        create: {
          tenantId,
          moduleId: mod.id,
          status: dto.status,
          enabledAt:
            dto.status === ModuleInstallStatus.ENABLED || dto.status === ModuleInstallStatus.TRIAL
              ? now
              : null,
          disabledAt: dto.status === ModuleInstallStatus.DISABLED ? now : null,
          config: (dto.config ?? {}) as Prisma.InputJsonValue,
        },
        include: { module: true },
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PLATFORM_TENANT_MODULE_UPDATED',
          resourceType: 'tenant_module',
          resourceId: updated.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            moduleKey: mod.key,
            status: updated.status,
            reason: dto.reason ?? null,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async listAuditLogs(query: PlatformAuditQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const search = query.search?.trim();
    const isDemoScope = Boolean(actor?.isDemo);

    return this.prisma.withSystemContext(async (tx) => {
      const [{ tenants, tenantIds }, scopedUsers] = await Promise.all([
        this.resolveScopedTenants(tx, isDemoScope, query.tenantId),
        tx.user.findMany({
          where: { deletedAt: null, isDemo: isDemoScope },
          select: { id: true },
        }),
      ]);
      const scopedUserIds = scopedUsers.map((u) => u.id);

      const where: Prisma.AuditLogWhereInput = {
        AND: [
          {
            OR: [
              { tenantId: { in: tenantIds } },
              ...(query.tenantId ? [] : [{ actorUserId: { in: scopedUserIds } }]),
            ],
          },
          ...(query.actorUserId ? [{ actorUserId: query.actorUserId }] : []),
          ...(query.action ? [{ action: { contains: query.action, mode: 'insensitive' as const } }] : []),
          ...(query.outcome ? [{ outcome: query.outcome }] : []),
          ...(search
            ? [
                {
                  OR: [
                    { action: { contains: search, mode: 'insensitive' as const } },
                    { resourceType: { contains: search, mode: 'insensitive' as const } },
                    { resourceId: { contains: search, mode: 'insensitive' as const } },
                  ],
                },
              ]
            : []),
        ],
      };

      const [items, total] = await Promise.all([
        tx.auditLog.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          include: {
            actor: { select: { id: true, email: true, displayName: true } },
          },
        }),
        tx.auditLog.count({ where }),
      ]);

      const tenantMap = new Map(tenants.map((t) => [t.id, t]));
      const enriched = items.map((entry) => ({
        ...entry,
        tenant: entry.tenantId ? tenantMap.get(entry.tenantId) ?? null : null,
      }));

      return buildPaginatedResponse(enriched, total, page, limit);
    });
  }

  async getSecuritySummary(query: PaginationQueryDto, actor?: AuthenticatedUser) {
    const { page, limit, skip } = resolvePaginationParams(query);
    const now = new Date();
    const last24h = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const isDemoScope = Boolean(actor?.isDemo);

    return this.prisma.withSystemContext(async (tx) => {
      const [{ tenantIds }, scopedUsers] = await Promise.all([
        this.resolveScopedTenants(tx, isDemoScope),
        tx.user.findMany({
          where: { deletedAt: null, isDemo: isDemoScope },
          select: { id: true },
        }),
      ]);
      const scopedUserIds = scopedUsers.map((u) => u.id);
      const auditScopeWhere: Prisma.AuditLogWhereInput = {
        OR: [{ tenantId: { in: tenantIds } }, { actorUserId: { in: scopedUserIds } }],
      };

      const [
        activeSessions,
        totalActiveSessions,
        lockedOrFailedUsers,
        deniedAuditLast24h,
        deniedRecentEvents,
      ] = await Promise.all([
        tx.userSession.findMany({
          where: { userId: { in: scopedUserIds }, revokedAt: null, expiresAt: { gt: now } },
          skip,
          take: limit,
          orderBy: { lastActivityAt: 'desc' },
          include: {
            user: {
              select: {
                id: true,
                email: true,
                displayName: true,
                isPlatformOperator: true,
                isDemo: true,
                status: true,
              },
            },
          },
        }),
        tx.userSession.count({
          where: { userId: { in: scopedUserIds }, revokedAt: null, expiresAt: { gt: now } },
        }),
        tx.user.findMany({
          where: {
            deletedAt: null,
            isDemo: isDemoScope,
            OR: [
              { status: UserStatus.LOCKED },
              { status: UserStatus.SUSPENDED },
              { failedLoginCount: { gt: 0 } },
            ],
          },
          orderBy: { updatedAt: 'desc' },
          take: 20,
          select: {
            id: true,
            email: true,
            displayName: true,
            status: true,
            isPlatformOperator: true,
            failedLoginCount: true,
            lockedUntil: true,
            lastLoginAt: true,
          },
        }),
        tx.auditLog.count({
          where: {
            ...auditScopeWhere,
            outcome: { in: [AuditOutcome.DENIED, AuditOutcome.FAILURE] },
            createdAt: { gte: last24h },
          },
        }),
        tx.auditLog.findMany({
          where: {
            ...auditScopeWhere,
            outcome: { in: [AuditOutcome.DENIED, AuditOutcome.FAILURE] },
          },
          take: 15,
          orderBy: { createdAt: 'desc' },
          include: {
            actor: { select: { id: true, email: true, displayName: true } },
          },
        }),
      ]);

      return {
        metrics: {
          activeSessionsCount: totalActiveSessions,
          lockedOrFailedCount: lockedOrFailedUsers.length,
          deniedAuditLast24h,
        },
        activeSessions: buildPaginatedResponse(activeSessions, totalActiveSessions, page, limit),
        lockedOrFailedUsers,
        deniedRecentEvents,
      };
    });
  }

  async revokeSessionById(
    sessionId: string,
    actor: AuthenticatedUser,
    meta: RequestClientMeta,
  ) {
    if (actor.sessionId === sessionId) {
      throw new BadRequestException('Use sign out (/logout) to end your current session');
    }

    const isDemoScope = Boolean(actor.isDemo);
    return this.prisma.withSystemContext(async (tx) => {
      const session = await tx.userSession.findUnique({
        where: { id: sessionId },
        include: {
          user: { select: { id: true, email: true, isDemo: true } },
        },
      });
      if (!session) {
        throw new NotFoundException(`Session ${sessionId} was not found`);
      }
      if (Boolean(session.user?.isDemo) !== isDemoScope) {
        throw new ForbiddenException(
          isDemoScope
            ? 'Demo platform operator cannot revoke non-demo user sessions'
            : 'Non-demo platform operator cannot revoke demo user sessions',
        );
      }

      if (!session.revokedAt) {
        await tx.userSession.update({
          where: { id: sessionId },
          data: {
            revokedAt: new Date(),
            revokedReason: 'PLATFORM_ADMIN_SESSION_REVOKED',
          },
        });
      }

      await this.auditService.record(
        {
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'PLATFORM_SESSION_REVOKED',
          resourceType: 'session',
          resourceId: sessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            targetUserId: session.userId,
            targetEmail: session.user?.email ?? null,
          },
        },
        tx,
      );

      return { sessionId, revoked: true };
    });
  }

  async getSystemMonitoring(_actor?: AuthenticatedUser) {
    const dbStart = Date.now();
    const dbHealthy = await this.prisma.ping().catch(() => false);
    const dbLatencyMs = Date.now() - dbStart;

    const redisStart = Date.now();
    const redisHealthy = await this.redisService
      .ping()
      .then((pong) => pong === 'PONG')
      .catch(() => false);
    const redisLatencyMs = Date.now() - redisStart;

    const [queues, monitoring] = await Promise.all([
      this.queueService.getSystemQueueMetrics().catch(() => ({
        queue: 'system-tasks',
        counts: {},
        error: 'Queue inspection unavailable',
      })),
      Promise.resolve(this.errorMonitoring.getSnapshot()),
    ]);

    return {
      dependencies: {
        database: { status: dbHealthy ? 'up' : 'down', latencyMs: dbLatencyMs },
        redis: { status: redisHealthy ? 'up' : 'down', latencyMs: redisLatencyMs },
      },
      queues,
      monitoring,
    };
  }

  async getGlobalSettings(actor?: AuthenticatedUser) {
    const isDemoScope = Boolean(actor?.isDemo);
    const demoEval = this.appConfig.evaluateDemoAuth();
    const aiPoliciesCount = await this.prisma.withSystemContext(async (tx) => {
      const { tenantIds } = await this.resolveScopedTenants(tx, isDemoScope);
      return tx.aiUsagePolicy.count({ where: { tenantId: { in: tenantIds } } });
    });

    return {
      application: {
        name: this.appConfig.appName,
        version: this.appConfig.appVersion,
        environment: this.appConfig.nodeEnv,
        apiPrefix: this.appConfig.globalPrefix,
        apiVersion: this.appConfig.defaultVersion,
        webUrl: this.appConfig.webUrl,
      },
      security: {
        rlsEnabled: this.appConfig.rlsEnabled,
        cookieSecure: this.appConfig.cookieSecure,
        cookieDomainConfigured: Boolean(this.appConfig.cookieDomain),
        swaggerEnabled: this.appConfig.swaggerEnabled,
        corsOrigins: this.appConfig.corsOrigins,
        jwtAccessTtlSeconds: this.appConfig.jwtAccessTtlSeconds,
        jwtRefreshTtlSeconds: this.appConfig.jwtRefreshTtlSeconds,
        maxFailedLogins: this.appConfig.maxFailedLogins,
        lockoutMinutes: this.appConfig.lockoutMinutes,
        emailVerificationTtlMinutes: this.appConfig.emailVerificationTtlMinutes,
        passwordResetTtlMinutes: this.appConfig.passwordResetTtlMinutes,
        invitationTtlHours: this.appConfig.invitationTtlHours,
        googleOAuthConfigured: Boolean(
          this.appConfig.googleClientId && this.appConfig.googleClientSecret,
        ),
        demoAuthEnabled: demoEval.enabled,
        demoOperatorSession: isDemoScope,
        demoEnvironment: demoEval.environment,
      },
      runtime: {
        workerEnabled: this.appConfig.workerEnabled,
        queuePrefix: this.appConfig.bullmqPrefix,
        logLevel: this.appConfig.logLevel,
        otelEnabled: this.appConfig.otelEnabled,
        slowRequestThresholdMs: this.appConfig.slowRequestThresholdMs,
        errorMonitoringWebhookConfigured: Boolean(this.appConfig.errorMonitoringWebhookUrl),
      },
      aiGovernance: {
        defaultProvider: this.appConfig.aiDefaultProvider,
        defaultModel: this.appConfig.aiDefaultModel,
        requestTimeoutMs: this.appConfig.aiRequestTimeoutMs,
        gatewayEndpointConfigured: Boolean(this.appConfig.aiGatewayUrl),
        gatewayApiKeyConfigured: Boolean(this.appConfig.aiGatewayApiKey),
        configuredTenantPoliciesCount: aiPoliciesCount,
      },
    };
  }
}
