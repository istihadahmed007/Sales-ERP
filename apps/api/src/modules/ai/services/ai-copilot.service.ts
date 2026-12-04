import {
  BadRequestException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import {
  AiToolExecutionStatus,
  AuditOutcome,
  Prisma,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS, DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { assertCompanyModuleActiveInTx } from '../../../common/guards/module-entitlement.guard';
import { assertRecordScopeAccess } from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { RbacService } from '../../rbac/services/rbac.service';
import { AskAiCopilotDto, AiProposalActionType, RunAiToolDto } from '../dto/ai.dto';
import { AiGatewayService } from '../gateway/ai-gateway.service';
import {
  detectDisallowedSqlOrBypassAttempt,
  redactSensitiveData,
} from '../security/sensitive-data-protector';
import { AiToolRegistryService } from '../tools/ai-tool-registry.service';
import { AiGovernanceService } from './ai-governance.service';

interface ExecutedToolOutcome {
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
}

@Injectable()
export class AiCopilotService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly toolRegistry: AiToolRegistryService,
    private readonly aiGateway: AiGatewayService,
    private readonly governanceService: AiGovernanceService,
  ) {}

  private planToolsForQuestion(question: string): string[] {
    const q = question.toLowerCase();
    const selected = new Set<string>();

    if (
      q.includes('sell') ||
      q.includes('sold') ||
      q.includes('daily sales') ||
      q.includes('this month') ||
      q.includes('sales summary')
    ) {
      selected.add('sales.monthly_summary');
    }

    if (q.includes('overdue') || q.includes('unpaid') || q.includes('past due')) {
      selected.add('finance.overdue_receivables');
    }

    if (
      q.includes('salesperson') ||
      q.includes('sales rep') ||
      q.includes('conversion') ||
      q.includes('top rep') ||
      q.includes('leaderboard')
    ) {
      selected.add('crm.salesperson_performance');
    }

    if (
      q.includes('replenish') ||
      q.includes('reorder') ||
      q.includes('low stock') ||
      q.includes('low-stock') ||
      q.includes('restock') ||
      (q.includes('product') && (q.includes('need') || q.includes('stock')))
    ) {
      selected.add('inventory.replenishment_suggestions');
    }

    if (
      q.includes('travel') &&
      (q.includes('profit') || q.includes('margin') || q.includes('cost') || q.includes('generate'))
    ) {
      selected.add('travel.profit_and_performance');
    } else if (
      q.includes('travel') ||
      q.includes('package') ||
      q.includes('visa') ||
      q.includes('booking') ||
      q.includes('itinerary')
    ) {
      selected.add('travel.booking_assistance');
    }

    if (q.includes('lead scor') || q.includes('score lead') || q.includes('hot lead')) {
      selected.add('crm.lead_scoring');
    }

    if (q.includes('forecast') || q.includes('projected') || q.includes('pipeline next')) {
      selected.add('sales.forecast_pipeline');
    }

    if (
      q.includes('revenue analysis') ||
      q.includes('revenue breakdown') ||
      q.includes('credit note')
    ) {
      selected.add('finance.revenue_analysis');
    }

    if (
      q.includes('follow up') ||
      q.includes('follow-up') ||
      q.includes('draft email') ||
      q.includes('draft message')
    ) {
      selected.add('crm.customer_followup_draft');
    }

    if (
      q.includes('anomal') ||
      q.includes('variance') ||
      q.includes('unusual') ||
      q.includes('audit risk')
    ) {
      selected.add('erp.anomaly_detection');
    }

    if (
      q.includes('explain') ||
      q.includes('performance') ||
      q.includes('profit and loss') ||
      q.includes('p&l') ||
      q.includes('net income')
    ) {
      if (!q.includes('travel')) {
        selected.add('finance.performance_explanation');
      }
    }

    if (selected.size === 0) {
      selected.add('sales.monthly_summary');
      selected.add('finance.overdue_receivables');
      selected.add('inventory.replenishment_suggestions');
      selected.add('erp.anomaly_detection');
    }

    return Array.from(selected);
  }

  private extractToolInputForQuestion(
    toolKey: string,
    question: string,
    companyId: string,
    branchId?: string,
  ): Record<string, unknown> {
    const base: Record<string, unknown> = { companyId, ...(branchId ? { branchId } : {}) };

    if (toolKey === 'crm.customer_followup_draft') {
      const match = /\b(?:for|with|to)\s+([A-Z][a-zA-Z0-9\s&.-]{2,40})/.exec(question);
      if (match?.[1]) {
        base.customerName = match[1].trim();
      }
      if (question.toLowerCase().includes('firm') || question.toLowerCase().includes('urgent')) {
        base.tone = 'FIRM';
      } else if (question.toLowerCase().includes('executive')) {
        base.tone = 'EXECUTIVE';
      }
    }

    if (toolKey === 'travel.booking_assistance') {
      const budgetMatch = /\$\s*(\d+(?:\.\d+)?)/.exec(question);
      if (budgetMatch?.[1]) {
        base.maxBudget = Number(budgetMatch[1]);
      }
      const destMatch = /\b(?:to|in|for)\s+([A-Z][a-zA-Z\s]{2,30})/.exec(question);
      if (destMatch?.[1]) {
        base.destination = destMatch[1].trim();
      }
    }

    return base;
  }

  private buildDeterministicSummary(results: ExecutedToolOutcome[]): string {
    const sections: string[] = [];

    for (const res of results) {
      const d = res.data;
      switch (res.toolKey) {
        case 'sales.monthly_summary': {
          const channels = (d.channels ?? {}) as Record<
            string,
            { count?: number; revenue?: number } | undefined
          >;
          sections.push(
            `Sales Summary: Total revenue is $${Number(d.totalRevenue ?? 0).toFixed(2)} (today: $${Number(d.dailySalesTotal ?? 0).toFixed(2)}). Breakdown — B2B Invoices (${channels.b2bSalesInvoices?.count ?? 0}): $${Number(channels.b2bSalesInvoices?.revenue ?? 0).toFixed(2)}, Retail POS (${channels.retailPos?.count ?? 0}): $${Number(channels.retailPos?.revenue ?? 0).toFixed(2)}, Retail Online (${channels.retailOnline?.count ?? 0}): $${Number(channels.retailOnline?.revenue ?? 0).toFixed(2)}, Travel Bookings (${channels.travelBookings?.count ?? 0}): $${Number(channels.travelBookings?.revenue ?? 0).toFixed(2)}.`,
          );
          break;
        }
        case 'finance.overdue_receivables': {
          const customers = (d.overdueCustomers ?? []) as Array<{
            customerName: string;
            overdueAmount: number;
            maxDaysOverdue: number;
          }>;
          const topList = customers
            .slice(0, 5)
            .map(
              (c) =>
                `${c.customerName} ($${Number(c.overdueAmount).toFixed(2)}, ${c.maxDaysOverdue}d overdue)`,
            )
            .join('; ');
          sections.push(
            `Overdue Receivables: Total overdue is $${Number(d.totalOverdue ?? 0).toFixed(2)} across ${customers.length} customer(s).${topList ? ` Top overdue: ${topList}.` : ' No customers currently have overdue balances.'}`,
          );
          break;
        }
        case 'crm.salesperson_performance': {
          const top = d.topPerformer as
            | {
                displayName: string;
                conversionRatePercent: number;
                convertedLeads: number;
                totalLeads: number;
                totalOrderRevenue: number;
              }
            | null
            | undefined;
          sections.push(
            top
              ? `Salesperson Conversion Ranking: Highest conversion belongs to ${top.displayName} at ${top.conversionRatePercent}% (${top.convertedLeads}/${top.totalLeads} leads converted, $${Number(top.totalOrderRevenue).toFixed(2)} order revenue).`
              : 'Salesperson Conversion Ranking: No salesperson lead records found yet.',
          );
          break;
        }
        case 'inventory.replenishment_suggestions': {
          const items = (d.suggestions ?? []) as Array<{
            sku: string;
            name: string;
            available: number;
            reorderLevel: number;
            suggestedOrderQty: number;
          }>;
          const preview = items
            .slice(0, 5)
            .map(
              (s) =>
                `${s.name} (${s.sku}: avail ${s.available} <= reorder ${s.reorderLevel}, suggest order ${s.suggestedOrderQty})`,
            )
            .join('; ');
          sections.push(
            `Inventory Replenishment: ${items.length} SKU(s) need replenishment (${Number(d.openAlertsCount ?? 0)} open alert(s), estimated cost $${Number(d.totalEstSpend ?? 0).toFixed(2)}).${preview ? ` Items: ${preview}.` : ''}`,
          );
          break;
        }
        case 'travel.profit_and_performance': {
          sections.push(
            `Travel Business Performance: ${Number(d.bookingsCount ?? 0)} active booking(s) generated $${Number(d.totalSelling ?? 0).toFixed(2)} gross revenue minus $${Number(d.totalSupplierCost ?? 0).toFixed(2)} supplier cost = $${Number(d.totalGrossProfit ?? 0).toFixed(2)} gross margin, and $${Number(d.netOperatingProfit ?? 0).toFixed(2)} net operating profit after $${Number(d.totalCommissions ?? 0).toFixed(2)} agent commissions (${Number(d.marginPercent ?? 0).toFixed(2)}% net margin; ${Number(d.visaApprovedCount ?? 0)} approved/issued visas).`,
          );
          break;
        }
        case 'crm.lead_scoring': {
          const leads = (d.scoredLeads ?? []) as Array<{
            code: string;
            title: string;
            score: number;
            band: string;
          }>;
          const list = leads
            .slice(0, 5)
            .map((l) => `${l.code} "${l.title}" (${l.score}/100 ${l.band})`)
            .join('; ');
          sections.push(
            `Lead Scoring: Scored ${leads.length} open lead(s).${list ? ` Top leads: ${list}.` : ''}`,
          );
          break;
        }
        case 'sales.forecast_pipeline': {
          sections.push(
            `Sales Forecast: Trailing 30-day revenue is $${Number(d.trailing30dRevenue ?? 0).toFixed(2)}, probability-weighted CRM pipeline across ${Number(d.openLeadsCount ?? 0)} open lead(s) is $${Number(d.weightedPipeline ?? 0).toFixed(2)}, yielding a 30-day projected total of $${Number(d.projectedNext30Days ?? 0).toFixed(2)}.`,
          );
          break;
        }
        case 'finance.revenue_analysis': {
          sections.push(
            `Revenue Analysis: Gross AR invoiced is $${Number(d.grossInvoiced ?? 0).toFixed(2)}, credit notes are $${Number(d.totalCredits ?? 0).toFixed(2)}, net invoiced is $${Number(d.netInvoiced ?? 0).toFixed(2)}, and General Ledger posted revenue is $${Number(d.ledgerRevenue ?? 0).toFixed(2)}.`,
          );
          break;
        }
        case 'erp.anomaly_detection': {
          const anomalies = (d.anomalies ?? []) as Array<{
            severity: string;
            domain: string;
            title: string;
          }>;
          const preview = anomalies
            .slice(0, 5)
            .map((a) => `[${a.severity}/${a.domain}] ${a.title}`)
            .join('; ');
          sections.push(
            `Anomaly Scan: Detected ${anomalies.length} operational/financial anomaly item(s).${preview ? ` Highlights: ${preview}.` : ' No active anomalies detected.'}`,
          );
          break;
        }
        case 'travel.booking_assistance': {
          const pkgs = (d.recommendedPackages ?? []) as Array<{
            code: string;
            name: string;
            destination: string;
            basePrice: number;
          }>;
          const list = pkgs
            .slice(0, 3)
            .map((p) => `${p.name} (${p.destination}, $${Number(p.basePrice).toFixed(2)})`)
            .join('; ');
          sections.push(
            `Travel Booking Assistance: Found ${pkgs.length} matching active package(s), ${Number(d.pendingVisaCasesCount ?? 0)} open/submitted visa case(s), and ${Number(d.expiringDocumentsCount ?? 0)} expiring travel document(s).${list ? ` Packages: ${list}.` : ''}`,
          );
          break;
        }
        case 'crm.customer_followup_draft': {
          sections.push(
            `Customer Follow-Up Draft (${String(d.tone ?? 'FRIENDLY')}) for ${String(d.customerName ?? 'Customer')}: Subject "${String(d.draftSubject ?? '')}" — ${String(d.draftMessage ?? '')}`,
          );
          break;
        }
        case 'finance.performance_explanation': {
          sections.push(
            `Ledger Performance Explanation: General Ledger shows $${Number(d.ledgerRevenue ?? 0).toFixed(2)} cumulative revenue vs $${Number(d.ledgerExpenses ?? 0).toFixed(2)} operating expenses across ${Number(d.postedExpensesCount ?? 0)} posted expense record(s), resulting in $${Number(d.netIncome ?? 0).toFixed(2)} net ledger income.`,
          );
          break;
        }
      }
    }

    return sections.join(' ');
  }

  private async resolveCompanyIdInTx(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    requestedCompanyId?: string,
  ): Promise<string> {
    if (requestedCompanyId) {
      return requestedCompanyId;
    }
    const scopedCompanyId = Object.keys(scope.companyPermissions)[0];
    if (scopedCompanyId) {
      return scopedCompanyId;
    }

    const firstCompany = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) =>
        tx.company.findFirst({
          where: { tenantId, deletedAt: null, isActive: true },
          orderBy: { createdAt: 'asc' },
          select: { id: true },
        }),
    );

    if (!firstCompany) {
      throw new BadRequestException('No active company found in tenant for AI Copilot context');
    }
    return firstCompany.id;
  }

  async listTools(scope: ResolvedAuthorizationScope) {
    return this.toolRegistry.listApprovedTools(scope);
  }

  async runApprovedTool(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: RunAiToolDto,
    meta: RequestClientMeta,
  ) {
    const serializedInput = JSON.stringify(dto.input ?? {});
    const sqlGuard = detectDisallowedSqlOrBypassAttempt(`${dto.toolKey} ${serializedInput}`);
    if (sqlGuard.blocked) {
      await this.auditService.record({
        tenantId,
        companyId:
          typeof dto.input.companyId === 'string'
            ? dto.input.companyId
            : Object.keys(scope.companyPermissions)[0] ?? null,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'ai.security.blocked',
        resourceType: 'AiToolExecutionLog',
        outcome: AuditOutcome.FAILURE,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { code: sqlGuard.code, reason: sqlGuard.reason },
      });
      throw new ForbiddenException(sqlGuard.reason);
    }

    return this.toolRegistry.executeTool({
      tenantId,
      actor,
      scope,
      toolKey: dto.toolKey,
      rawInput: dto.input,
    });
  }

  async ask(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: AskAiCopilotDto,
    meta: RequestClientMeta,
  ) {
    const startedAt = Date.now();
    const companyId = await this.resolveCompanyIdInTx(
      tenantId,
      actor,
      scope,
      dto.companyId,
    );

    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_COPILOT_ASK,
      { companyId, branchId: dto.branchId },
    );

    const sqlGuard = detectDisallowedSqlOrBypassAttempt(dto.question);
    const questionRedaction = redactSensitiveData(dto.question);

    if (sqlGuard.blocked) {
      await this.prisma.withRlsContext(
        { userId: actor.userId, tenantId, companyId, branchId: dto.branchId ?? null },
        async (tx) => {
          const blockedInteraction = await tx.aiInteractionLog.create({
            data: {
              tenantId,
              companyId,
              branchId: dto.branchId ?? null,
              userId: actor.userId,
              provider: dto.provider ?? 'LOCAL_DETERMINISTIC',
              modelName: 'sql-guardrail',
              questionRedacted: questionRedaction.redacted,
              answerText: sqlGuard.reason ?? 'Blocked by AI security guardrail',
              verifiedMetricsJson: {} as Prisma.InputJsonValue,
              redactionCount: questionRedaction.redactionCount,
              redactedFieldsJson: questionRedaction.redactedFields as Prisma.InputJsonValue,
              blockedReason: sqlGuard.code ?? 'SECURITY_BLOCKED',
              latencyMs: Date.now() - startedAt,
            },
          });

          await tx.aiToolExecutionLog.create({
            data: {
              tenantId,
              companyId,
              branchId: dto.branchId ?? null,
              interactionId: blockedInteraction.id,
              userId: actor.userId,
              toolKey: 'security.sql_guardrail',
              permissionChecked: 'ALLOWLIST_ONLY',
              status: AiToolExecutionStatus.DENIED,
              inputRedactedJson: {
                question: questionRedaction.redacted,
              } as Prisma.InputJsonValue,
              errorMessage: sqlGuard.reason ?? 'Blocked disallowed SQL/bypass attempt',
              durationMs: Date.now() - startedAt,
            },
          });

          await this.auditService.record(
            {
              tenantId,
              companyId,
              branchId: dto.branchId ?? null,
              actorUserId: actor.userId,
              actorSessionId: actor.sessionId,
              action: 'ai.security.blocked',
              resourceType: 'AiInteractionLog',
              resourceId: blockedInteraction.id,
              outcome: AuditOutcome.FAILURE,
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              requestId: meta.requestId,
              metadata: { code: sqlGuard.code, reason: sqlGuard.reason },
            },
            tx,
          );
        },
      );

      throw new ForbiddenException(sqlGuard.reason);
    }

    if (dto.idempotencyKey) {
      const replay = await this.prisma.withRlsContext(
        { userId: actor.userId, tenantId, companyId },
        async (tx) =>
          tx.aiInteractionLog.findFirst({
            where: { tenantId, idempotencyKey: dto.idempotencyKey, blockedReason: null },
            include: {
              toolExecutions: true,
              proposals: true,
            },
          }),
      );
      if (replay) {
        return {
          interactionId: replay.id,
          idempotentReplay: true,
          provider: replay.provider,
          modelName: replay.modelName,
          promptVersion: replay.promptVersion,
          questionRedacted: replay.questionRedacted,
          answerText: replay.answerText,
          verifiedMetrics: replay.verifiedMetricsJson,
          redactionSummary: {
            count: replay.redactionCount,
            fields: replay.redactedFieldsJson,
          },
          tokenUsage: {
            promptTokens: replay.promptTokens,
            completionTokens: replay.completionTokens,
            totalTokens: replay.totalTokens,
            estimatedCostUsd: Number(replay.estimatedCostUsd),
          },
          toolExecutions: replay.toolExecutions,
          proposalsCreated: replay.proposals,
        };
      }
    }

    await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId, branchId: dto.branchId ?? null },
      async (tx) =>
        assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          companyId,
          BUSINESS_MODULE_KEYS.AI_COPILOT,
        ),
    );

    const { policy, effectiveProvider } = await this.governanceService.enforceUsagePolicy(
      tenantId,
      companyId,
      actor,
      dto.provider,
      meta,
    );

    const { promptTemplate, interaction } = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        const prompt = await this.governanceService.resolvePromptForRunInTx(
          tx,
          tenantId,
          companyId,
          actor.userId,
          dto.promptKey,
          dto.promptVersion,
        );
        const created = await tx.aiInteractionLog.create({
          data: {
            tenantId,
            companyId,
            branchId: dto.branchId ?? null,
            userId: actor.userId,
            promptTemplateId: prompt.id,
            promptVersion: prompt.version,
            provider: effectiveProvider,
            modelName: prompt.modelName ?? 'erp-grounded-v1',
            questionRedacted: questionRedaction.redacted,
            answerText: 'PROCESSING',
            verifiedMetricsJson: {} as Prisma.InputJsonValue,
            redactionCount: questionRedaction.redactionCount,
            redactedFieldsJson: questionRedaction.redactedFields as Prisma.InputJsonValue,
            blockedReason: null,
            idempotencyKey: dto.idempotencyKey ?? null,
          },
        });
        return { promptTemplate: prompt, interaction: created };
      },
    );

    const plannedTools = this.planToolsForQuestion(dto.question);
    const executedResults: ExecutedToolOutcome[] = [];
    const permissionNotices: string[] = [];
    let lastForbiddenError: ForbiddenException | null = null;

    for (const toolKey of plannedTools) {
      const toolInput = this.extractToolInputForQuestion(
        toolKey,
        dto.question,
        companyId,
        dto.branchId,
      );
      try {
        const res = await this.toolRegistry.executeTool({
          tenantId,
          actor,
          scope,
          toolKey,
          rawInput: toolInput,
          interactionId: interaction.id,
        });
        executedResults.push(res);
      } catch (err) {
        if (err instanceof ForbiddenException) {
          lastForbiddenError = err;
          permissionNotices.push(`Skipped ${toolKey}: ${err.message}`);
        } else {
          await this.prisma.withRlsContext(
            { userId: actor.userId, tenantId, companyId },
            async (tx) =>
              tx.aiInteractionLog.update({
                where: { id: interaction.id },
                data: {
                  blockedReason: 'TOOL_EXECUTION_ERROR',
                  answerText: err instanceof Error ? err.message : 'Tool execution error',
                  latencyMs: Date.now() - startedAt,
                },
              }),
          );
          throw err;
        }
      }
    }

    if (executedResults.length === 0 && lastForbiddenError) {
      await this.prisma.withRlsContext(
        { userId: actor.userId, tenantId, companyId },
        async (tx) =>
          tx.aiInteractionLog.update({
            where: { id: interaction.id },
            data: {
              blockedReason: 'TOOL_PERMISSION_OR_MODULE_DENIED',
              answerText: lastForbiddenError.message,
              latencyMs: Date.now() - startedAt,
            },
          }),
      );
      throw lastForbiddenError;
    }

    const rawMetricsMap: Record<string, unknown> = {};
    for (const res of executedResults) {
      rawMetricsMap[res.toolKey] = res.data;
    }

    const shouldRedact = policy.redactSensitiveFields ?? true;
    const contextRedaction = shouldRedact
      ? redactSensitiveData(rawMetricsMap)
      : { redacted: rawMetricsMap, redactionCount: 0, redactedFields: [] };

    const rawDeterministicAnswer = this.buildDeterministicSummary(executedResults);
    const answerRedaction = shouldRedact
      ? redactSensitiveData(rawDeterministicAnswer)
      : { redacted: rawDeterministicAnswer, redactionCount: 0, redactedFields: [] };

    const combinedSummary =
      permissionNotices.length > 0
        ? `${answerRedaction.redacted} Note: ${permissionNotices.join(' ')}`
        : answerRedaction.redacted;

    const totalRedactions =
      questionRedaction.redactionCount +
      contextRedaction.redactionCount +
      answerRedaction.redactionCount;
    const redactedFields = Array.from(
      new Set([
        ...questionRedaction.redactedFields,
        ...contextRedaction.redactedFields,
        ...answerRedaction.redactedFields,
      ]),
    );

    const renderedUserPrompt = promptTemplate.userPromptTemplate
      .replace('{{question}}', questionRedaction.redacted)
      .replace('{{metrics}}', JSON.stringify(contextRedaction.redacted));

    const gatewayResponse = await this.aiGateway.complete({
      provider: effectiveProvider,
      allowExternalProvider: policy.allowExternalProvider,
      systemPrompt: promptTemplate.systemPrompt,
      userPrompt: renderedUserPrompt,
      modelName: promptTemplate.modelName,
      temperature: Number(promptTemplate.temperature ?? 0),
      verifiedContextJson: contextRedaction.redacted,
      deterministicSummary: combinedSummary,
    });

    const latencyMs = Date.now() - startedAt;
    const canCreateProposals =
      scope.isOwner ||
      this.rbacService.hasPermissions(
        scope,
        [PERMISSION_KEYS.AI_PROPOSAL_CREATE],
        { companyId, branchId: dto.branchId },
      );

    const committed = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        const updatedInteraction = await tx.aiInteractionLog.update({
          where: { id: interaction.id },
          data: {
            provider: gatewayResponse.provider,
            modelName: gatewayResponse.modelName,
            answerText: gatewayResponse.answerText,
            verifiedMetricsJson: contextRedaction.redacted as Prisma.InputJsonValue,
            redactionCount: totalRedactions,
            redactedFieldsJson: redactedFields as Prisma.InputJsonValue,
            promptTokens: gatewayResponse.promptTokens,
            completionTokens: gatewayResponse.completionTokens,
            totalTokens: gatewayResponse.totalTokens,
            estimatedCostUsd: gatewayResponse.estimatedCostUsd,
            latencyMs,
          },
        });

        const proposalsCreated: Array<Record<string, unknown>> = [];
        const eventsToDispatch = [];

        if (dto.autoProposeActions && canCreateProposals) {
          for (const res of executedResults) {
            if (!res.suggestedProposal) continue;
            const createdProp = await this.governanceService.createProposalInTx(
              tx,
              tenantId,
              actor,
              {
                companyId,
                branchId: dto.branchId,
                interactionId: updatedInteraction.id,
                actionType: res.suggestedProposal.actionType as AiProposalActionType,
                sourceToolKey: res.toolKey,
                title: res.suggestedProposal.title,
                rationale: res.suggestedProposal.rationale,
                payload: res.suggestedProposal.payload,
              },
              meta,
            );
            proposalsCreated.push(createdProp.proposal as unknown as Record<string, unknown>);
            eventsToDispatch.push(createdProp.domainEvent);
          }
        }

        await this.auditService.record(
          {
            tenantId,
            companyId,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'ai.copilot.ask',
            resourceType: 'AiInteractionLog',
            resourceId: updatedInteraction.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              provider: gatewayResponse.provider,
              promptKey: promptTemplate.key,
              promptVersion: promptTemplate.version,
              toolsExecuted: executedResults.map((r) => r.toolKey),
              totalTokens: gatewayResponse.totalTokens,
              redactionCount: totalRedactions,
            },
          },
          tx,
        );

        const queryEvent = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId,
          branchId: dto.branchId ?? null,
          aggregateType: 'AiInteractionLog',
          aggregateId: updatedInteraction.id,
          eventName: DOMAIN_EVENT_NAMES.AI_QUERY_COMPLETED,
          correlationId: meta.requestId ?? undefined,
          payload: {
            interactionId: updatedInteraction.id,
            toolsExecuted: executedResults.map((r) => r.toolKey),
            provider: gatewayResponse.provider,
            totalTokens: gatewayResponse.totalTokens,
          },
        });
        eventsToDispatch.push(queryEvent);

        const anomalyRes = executedResults.find((r) => r.toolKey === 'erp.anomaly_detection');
        const anomaliesList = (anomalyRes?.data?.anomalies as unknown[] | undefined) ?? [];
        if (anomaliesList.length > 0) {
          const anomalyEvent = await this.domainEventsService.recordInTransaction(tx, {
            tenantId,
            companyId,
            branchId: dto.branchId ?? null,
            aggregateType: 'AiInteractionLog',
            aggregateId: updatedInteraction.id,
            eventName: DOMAIN_EVENT_NAMES.AI_ANOMALY_DETECTED,
            correlationId: meta.requestId ?? undefined,
            payload: {
              interactionId: updatedInteraction.id,
              anomalyCount: anomaliesList.length,
            },
          });
          eventsToDispatch.push(anomalyEvent);
        }

        return { updatedInteraction, proposalsCreated, eventsToDispatch };
      },
    );

    for (const ev of committed.eventsToDispatch) {
      await this.domainEventsService.dispatchCommittedEvent(ev);
    }

    return {
      interactionId: committed.updatedInteraction.id,
      companyId,
      provider: gatewayResponse.provider,
      modelName: gatewayResponse.modelName,
      promptKey: promptTemplate.key,
      promptVersion: promptTemplate.version,
      questionRedacted: questionRedaction.redacted,
      answerText: gatewayResponse.answerText,
      verifiedMetrics: contextRedaction.redacted,
      permissionNotices,
      redactionSummary: {
        count: totalRedactions,
        fields: redactedFields,
      },
      tokenUsage: {
        promptTokens: gatewayResponse.promptTokens,
        completionTokens: gatewayResponse.completionTokens,
        totalTokens: gatewayResponse.totalTokens,
        estimatedCostUsd: gatewayResponse.estimatedCostUsd,
      },
      latencyMs,
      toolExecutions: executedResults.map((r) => ({
        toolKey: r.toolKey,
        recordCount: r.recordCount,
        durationMs: r.durationMs,
        suggestedProposal: r.suggestedProposal ?? null,
      })),
      proposalsCreated: committed.proposalsCreated,
    };
  }
}
