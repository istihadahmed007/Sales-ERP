import { CrmLeadStatus, CrmStageType, CrmTaskStatus } from '@prisma/client';
import { buildDashboardSummary } from './crm-dashboard.service';

describe('buildDashboardSummary', () => {
  it('computes live CRM funnel, conversion rates, overdue follow-ups, and salesperson KPIs', () => {
    const now = new Date('2026-11-30T12:00:00.000Z');
    const alice = { id: 'u-alice', displayName: 'Alice Sales', email: 'alice@co.example' };
    const bob = { id: 'u-bob', displayName: 'Bob Closer', email: 'bob@co.example' };
    const stageNew = {
      id: 'st-1',
      key: 'NEW',
      name: 'New Lead',
      stageType: CrmStageType.OPEN,
      color: '#64748b',
      sortOrder: 1,
    };
    const stageQual = {
      id: 'st-3',
      key: 'QUALIFIED',
      name: 'Qualified',
      stageType: CrmStageType.QUALIFIED,
      color: '#0f766e',
      sortOrder: 3,
    };
    const stageWon = {
      id: 'st-6',
      key: 'WON',
      name: 'Won',
      stageType: CrmStageType.WON,
      color: '#16a34a',
      sortOrder: 6,
    };
    const stageLost = {
      id: 'st-7',
      key: 'LOST',
      name: 'Lost',
      stageType: CrmStageType.LOST,
      color: '#dc2626',
      sortOrder: 7,
    };

    const webSource = { id: 'src-1', key: 'WEBSITE', name: 'Website Inquiry', channel: 'INBOUND' };

    const result = buildDashboardSummary({
      now,
      leads: [
        {
          id: 'l-1',
          status: CrmLeadStatus.NEW,
          expectedValue: 5000,
          ownerUserId: alice.id,
          sourceId: webSource.id,
          lostReasonId: null,
          stage: stageNew,
          source: webSource,
          lostReason: null,
          owner: alice,
        },
        {
          id: 'l-2',
          status: CrmLeadStatus.QUALIFIED,
          expectedValue: 12000,
          ownerUserId: bob.id,
          sourceId: webSource.id,
          lostReasonId: null,
          stage: stageQual,
          source: webSource,
          lostReason: null,
          owner: bob,
        },
        {
          id: 'l-3',
          status: CrmLeadStatus.CONVERTED,
          expectedValue: 20000,
          ownerUserId: bob.id,
          sourceId: webSource.id,
          lostReasonId: null,
          stage: stageWon,
          source: webSource,
          lostReason: null,
          owner: bob,
        },
        {
          id: 'l-4',
          status: CrmLeadStatus.LOST,
          expectedValue: 3000,
          ownerUserId: alice.id,
          sourceId: null,
          lostReasonId: 'lr-1',
          stage: stageLost,
          source: null,
          lostReason: { id: 'lr-1', key: 'PRICE_TOO_HIGH', name: 'Price Too High' },
          owner: alice,
        },
      ],
      tasks: [
        {
          id: 't-1',
          title: 'Overdue callback',
          taskType: 'FOLLOW_UP',
          priority: 'HIGH',
          status: CrmTaskStatus.PENDING,
          dueAt: new Date('2026-11-30T10:00:00.000Z'),
          assignedToUserId: alice.id,
          assignedTo: alice,
          lead: { id: 'l-1', code: 'LD-1', title: 'Opp 1', fullName: 'Lead One' },
          party: null,
        },
        {
          id: 't-2',
          title: 'Contract review',
          taskType: 'MEETING',
          priority: 'MEDIUM',
          status: CrmTaskStatus.IN_PROGRESS,
          dueAt: new Date('2026-12-01T10:00:00.000Z'),
          assignedToUserId: bob.id,
          assignedTo: bob,
          lead: { id: 'l-2', code: 'LD-2', title: 'Opp 2', fullName: 'Lead Two' },
          party: null,
        },
        {
          id: 't-3',
          title: 'Completed discovery',
          taskType: 'CALL',
          priority: 'LOW',
          status: CrmTaskStatus.COMPLETED,
          dueAt: new Date('2026-11-29T10:00:00.000Z'),
          assignedToUserId: bob.id,
          assignedTo: bob,
          lead: null,
          party: null,
        },
      ],
      activityCountByUser: new Map([
        ['u-alice', 2],
        ['u-bob', 5],
      ]),
      partyCounts: { total: 4, customers: 3, suppliers: 2 },
    });

    expect(result.kpis).toEqual({
      totalLeadsCount: 4,
      newLeadsCount: 1,
      contactedLeadsCount: 0,
      qualifiedLeadsCount: 1,
      convertedLeadsCount: 1,
      lostLeadsCount: 1,
      pendingFollowUpsCount: 2,
      overdueFollowUpsCount: 1,
      conversionRatePercent: 25,
      winRateOnDecidedPercent: 50,
      lossRatePercent: 25,
      totalPipelineValue: 17000,
      wonPipelineValue: 20000,
      totalPartiesCount: 4,
      customersCount: 3,
      suppliersCount: 2,
    });

    expect(result.lostReasonBreakdown).toEqual([
      { lostReasonId: 'lr-1', reasonName: 'Price Too High', count: 1 },
    ]);

    expect(result.salespersonPerformance[0]?.userId).toBe(bob.id);
    expect(result.salespersonPerformance[0]?.convertedLeads).toBe(1);
    expect(result.salespersonPerformance[0]?.wonValue).toBe(20000);
    expect(result.salespersonPerformance[0]?.activitiesLogged).toBe(5);
  });
});
