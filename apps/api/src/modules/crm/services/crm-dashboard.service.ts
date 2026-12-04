import { Injectable } from '@nestjs/common';
import {
  CrmLeadStatus,
  CrmPartyType,
  CrmStageType,
  CrmTaskStatus,
  Prisma,
} from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { RbacService } from '../../rbac/services/rbac.service';
import { CrmDashboardQueryDto } from '../dto/crm-engagement.dto';
import { buildScopedLocationFilter } from '../utils/scope-helper';
import { CrmDefaultsService } from './crm-defaults.service';

export interface DashboardLeadRecord {
  id: string;
  status: CrmLeadStatus;
  expectedValue: unknown;
  ownerUserId: string | null;
  sourceId: string | null;
  lostReasonId: string | null;
  stage: {
    id: string;
    key: string;
    name: string;
    stageType: CrmStageType;
    color: string;
    sortOrder: number;
  };
  source: { id: string; key: string; name: string; channel: string } | null;
  lostReason: { id: string; key: string; name: string } | null;
  owner: { id: string; displayName: string; email: string } | null;
}

export interface DashboardTaskRecord {
  id: string;
  title: string;
  taskType: string;
  priority: string;
  status: CrmTaskStatus;
  dueAt: Date;
  assignedToUserId: string;
  assignedTo: { id: string; displayName: string; email: string };
  lead: { id: string; code: string; title: string; fullName: string } | null;
  party: { id: string; code: string; name: string } | null;
}

export function buildDashboardSummary(params: {
  leads: DashboardLeadRecord[];
  tasks: DashboardTaskRecord[];
  activityCountByUser: Map<string, number>;
  partyCounts: { total: number; customers: number; suppliers: number };
  now?: Date;
}) {
  const { leads, tasks, activityCountByUser, partyCounts } = params;
  const now = params.now ?? new Date();

  let newLeadsCount = 0;
  let contactedLeadsCount = 0;
  let qualifiedLeadsCount = 0;
  let convertedLeadsCount = 0;
  let lostLeadsCount = 0;
  let totalPipelineValue = 0;
  let wonPipelineValue = 0;

  const stageMap = new Map<
    string,
    {
      stageId: string;
      stageKey: string;
      stageName: string;
      stageType: CrmStageType;
      color: string;
      sortOrder: number;
      count: number;
      expectedValue: number;
    }
  >();

  const sourceMap = new Map<
    string,
    {
      sourceId: string;
      sourceName: string;
      channel: string;
      totalLeads: number;
      convertedLeads: number;
      expectedValue: number;
    }
  >();

  const lostReasonMap = new Map<
    string,
    { lostReasonId: string; reasonName: string; count: number }
  >();

  const salespersonMap = new Map<
    string,
    {
      userId: string;
      displayName: string;
      email: string;
      totalLeads: number;
      newLeads: number;
      qualifiedLeads: number;
      convertedLeads: number;
      lostLeads: number;
      pipelineValue: number;
      wonValue: number;
      pendingTasks: number;
      completedTasks: number;
      activitiesLogged: number;
    }
  >();

  const ensureSalesperson = (user: { id: string; displayName: string; email: string }) => {
    let row = salespersonMap.get(user.id);
    if (!row) {
      row = {
        userId: user.id,
        displayName: user.displayName,
        email: user.email,
        totalLeads: 0,
        newLeads: 0,
        qualifiedLeads: 0,
        convertedLeads: 0,
        lostLeads: 0,
        pipelineValue: 0,
        wonValue: 0,
        pendingTasks: 0,
        completedTasks: 0,
        activitiesLogged: activityCountByUser.get(user.id) ?? 0,
      };
      salespersonMap.set(user.id, row);
    }
    return row;
  };

  for (const lead of leads) {
    const val = Number(lead.expectedValue ?? 0);

    if (lead.status === CrmLeadStatus.NEW) newLeadsCount++;
    else if (lead.status === CrmLeadStatus.CONTACTED) contactedLeadsCount++;
    else if (lead.status === CrmLeadStatus.CONVERTED) convertedLeadsCount++;
    else if (lead.status === CrmLeadStatus.LOST) lostLeadsCount++;

    if (
      lead.status === CrmLeadStatus.QUALIFIED ||
      (lead.status !== CrmLeadStatus.CONVERTED &&
        lead.status !== CrmLeadStatus.LOST &&
        lead.stage.stageType === CrmStageType.QUALIFIED)
    ) {
      qualifiedLeadsCount++;
    }

    if (lead.status === CrmLeadStatus.CONVERTED) {
      wonPipelineValue += val;
    } else if (lead.status !== CrmLeadStatus.LOST) {
      totalPipelineValue += val;
    }

    const stageEntry = stageMap.get(lead.stage.id) ?? {
      stageId: lead.stage.id,
      stageKey: lead.stage.key,
      stageName: lead.stage.name,
      stageType: lead.stage.stageType,
      color: lead.stage.color,
      sortOrder: lead.stage.sortOrder,
      count: 0,
      expectedValue: 0,
    };
    stageEntry.count++;
    stageEntry.expectedValue = Number((stageEntry.expectedValue + val).toFixed(2));
    stageMap.set(lead.stage.id, stageEntry);

    const srcKey = lead.source?.id ?? 'UNASSIGNED';
    const srcEntry = sourceMap.get(srcKey) ?? {
      sourceId: srcKey,
      sourceName: lead.source?.name ?? 'Unspecified Source',
      channel: lead.source?.channel ?? 'DIRECT',
      totalLeads: 0,
      convertedLeads: 0,
      expectedValue: 0,
    };
    srcEntry.totalLeads++;
    if (lead.status === CrmLeadStatus.CONVERTED) srcEntry.convertedLeads++;
    srcEntry.expectedValue = Number((srcEntry.expectedValue + val).toFixed(2));
    sourceMap.set(srcKey, srcEntry);

    if (lead.status === CrmLeadStatus.LOST) {
      const rKey = lead.lostReason?.id ?? 'UNSPECIFIED';
      const rEntry = lostReasonMap.get(rKey) ?? {
        lostReasonId: rKey,
        reasonName: lead.lostReason?.name ?? 'Unspecified Reason',
        count: 0,
      };
      rEntry.count++;
      lostReasonMap.set(rKey, rEntry);
    }

    if (lead.owner) {
      const sp = ensureSalesperson(lead.owner);
      sp.totalLeads++;
      if (lead.status === CrmLeadStatus.NEW) sp.newLeads++;
      if (
        lead.status === CrmLeadStatus.QUALIFIED ||
        (lead.status !== CrmLeadStatus.CONVERTED &&
          lead.status !== CrmLeadStatus.LOST &&
          lead.stage.stageType === CrmStageType.QUALIFIED)
      ) {
        sp.qualifiedLeads++;
      }
      if (lead.status === CrmLeadStatus.CONVERTED) {
        sp.convertedLeads++;
        sp.wonValue = Number((sp.wonValue + val).toFixed(2));
      } else if (lead.status === CrmLeadStatus.LOST) {
        sp.lostLeads++;
      } else {
        sp.pipelineValue = Number((sp.pipelineValue + val).toFixed(2));
      }
    }
  }

  let pendingFollowUpsCount = 0;
  let overdueFollowUpsCount = 0;
  const upcomingFollowUps: DashboardTaskRecord[] = [];

  for (const task of tasks) {
    const sp = ensureSalesperson(task.assignedTo);
    const isPending =
      task.status === CrmTaskStatus.PENDING || task.status === CrmTaskStatus.IN_PROGRESS;
    if (isPending) {
      pendingFollowUpsCount++;
      sp.pendingTasks++;
      if (task.dueAt.getTime() < now.getTime()) {
        overdueFollowUpsCount++;
      }
      if (upcomingFollowUps.length < 10) {
        upcomingFollowUps.push(task);
      }
    } else if (task.status === CrmTaskStatus.COMPLETED) {
      sp.completedTasks++;
    }
  }

  const totalLeadsCount = leads.length;
  const conversionRatePercent =
    totalLeadsCount > 0 ? Number(((convertedLeadsCount / totalLeadsCount) * 100).toFixed(2)) : 0;
  const decidedLeads = convertedLeadsCount + lostLeadsCount;
  const winRateOnDecidedPercent =
    decidedLeads > 0 ? Number(((convertedLeadsCount / decidedLeads) * 100).toFixed(2)) : 0;
  const lossRatePercent =
    totalLeadsCount > 0 ? Number(((lostLeadsCount / totalLeadsCount) * 100).toFixed(2)) : 0;

  return {
    kpis: {
      totalLeadsCount,
      newLeadsCount,
      contactedLeadsCount,
      qualifiedLeadsCount,
      convertedLeadsCount,
      lostLeadsCount,
      pendingFollowUpsCount,
      overdueFollowUpsCount,
      conversionRatePercent,
      winRateOnDecidedPercent,
      lossRatePercent,
      totalPipelineValue: Number(totalPipelineValue.toFixed(2)),
      wonPipelineValue: Number(wonPipelineValue.toFixed(2)),
      totalPartiesCount: partyCounts.total,
      customersCount: partyCounts.customers,
      suppliersCount: partyCounts.suppliers,
    },
    stageBreakdown: Array.from(stageMap.values()).sort((a, b) => a.sortOrder - b.sortOrder),
    sourceBreakdown: Array.from(sourceMap.values())
      .map((s) => ({
        ...s,
        conversionRatePercent:
          s.totalLeads > 0 ? Number(((s.convertedLeads / s.totalLeads) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.totalLeads - a.totalLeads),
    lostReasonBreakdown: Array.from(lostReasonMap.values()).sort((a, b) => b.count - a.count),
    salespersonPerformance: Array.from(salespersonMap.values())
      .map((sp) => ({
        ...sp,
        conversionRatePercent:
          sp.totalLeads > 0 ? Number(((sp.convertedLeads / sp.totalLeads) * 100).toFixed(2)) : 0,
      }))
      .sort((a, b) => b.convertedLeads - a.convertedLeads || b.wonValue - a.wonValue),
    upcomingFollowUps,
  };
}

@Injectable()
export class CrmDashboardService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly defaultsService: CrmDefaultsService,
  ) {}

  async getDashboard(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CrmDashboardQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_DASHBOARD_READ,
      query.companyId,
      query.branchId,
    );

    const dateRange =
      query.fromDate || query.toDate
        ? {
            createdAt: {
              ...(query.fromDate ? { gte: new Date(query.fromDate) } : {}),
              ...(query.toDate ? { lte: new Date(query.toDate) } : {}),
            },
          }
        : {};

    const leadWhere: Prisma.CrmLeadWhereInput = {
      tenantId,
      deletedAt: null,
      ...locationFilter,
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
      ...dateRange,
    };

    const taskWhere: Prisma.CrmTaskWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.ownerUserId ? { assignedToUserId: query.ownerUserId } : {}),
      ...dateRange,
    };

    const partyWhereBase: Prisma.CrmPartyWhereInput = {
      tenantId,
      deletedAt: null,
      ...locationFilter,
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        await this.defaultsService.ensureTenantDefaults(tx, tenantId);

        const [leads, tasks, activities, totalParties, customersCount, suppliersCount] =
          await Promise.all([
            tx.crmLead.findMany({
              where: leadWhere,
              select: {
                id: true,
                status: true,
                expectedValue: true,
                ownerUserId: true,
                sourceId: true,
                lostReasonId: true,
                stage: {
                  select: {
                    id: true,
                    key: true,
                    name: true,
                    stageType: true,
                    color: true,
                    sortOrder: true,
                  },
                },
                source: { select: { id: true, key: true, name: true, channel: true } },
                lostReason: { select: { id: true, key: true, name: true } },
                owner: { select: { id: true, displayName: true, email: true } },
              },
            }),
            tx.crmTask.findMany({
              where: taskWhere,
              orderBy: { dueAt: 'asc' },
              select: {
                id: true,
                title: true,
                taskType: true,
                priority: true,
                status: true,
                dueAt: true,
                assignedToUserId: true,
                assignedTo: { select: { id: true, displayName: true, email: true } },
                lead: { select: { id: true, code: true, title: true, fullName: true } },
                party: { select: { id: true, code: true, name: true } },
              },
            }),
            tx.crmActivity.findMany({
              where: {
                tenantId,
                ...locationFilter,
                ...(query.ownerUserId ? { createdByUserId: query.ownerUserId } : {}),
                ...dateRange,
              },
              select: { createdByUserId: true },
            }),
            tx.crmParty.count({ where: partyWhereBase }),
            tx.crmParty.count({
              where: { ...partyWhereBase, partyType: { in: [CrmPartyType.CUSTOMER, CrmPartyType.BOTH] } },
            }),
            tx.crmParty.count({
              where: { ...partyWhereBase, partyType: { in: [CrmPartyType.SUPPLIER, CrmPartyType.BOTH] } },
            }),
          ]);

        const activityCountByUser = new Map<string, number>();
        for (const act of activities) {
          activityCountByUser.set(
            act.createdByUserId,
            (activityCountByUser.get(act.createdByUserId) ?? 0) + 1,
          );
        }

        return buildDashboardSummary({
          leads,
          tasks,
          activityCountByUser,
          partyCounts: {
            total: totalParties,
            customers: customersCount,
            suppliers: suppliersCount,
          },
        });
      },
    );
  }
}
