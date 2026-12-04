import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AiActionProposal,
  AiPromptStatus,
  AiProviderKind,
  AiProposalStatus,
  AuditOutcome,
  NotificationCategory,
  Prisma,
  TravelVisaStatus,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS, DOMAIN_EVENT_NAMES, PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { assertCompanyModuleActiveInTx } from '../../../common/guards/module-entitlement.guard';
import {
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { roundMoney } from '../../accounting/utils/accounting-math';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { ProcurementService } from '../../procurement/services/procurement.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AiProposalActionType,
  AiScopeQueryDto,
  CreateAiPromptTemplateDto,
  CreateAiProposalDto,
  DecideAiProposalDto,
  UpsertAiUsagePolicyDto,
} from '../dto/ai.dto';
import { AiToolRegistryService } from '../tools/ai-tool-registry.service';

export const PROPOSAL_REQUIRED_PERMISSION_MAP: Record<AiProposalActionType, string> = {
  CREATE_PURCHASE_REQUEST: PERMISSION_KEYS.PROCUREMENT_PR_CREATE,
  CREATE_CRM_FOLLOWUP_TASK: PERMISSION_KEYS.CRM_TASK_CREATE,
  ASSIGN_CRM_LEAD_OWNER: PERMISSION_KEYS.CRM_LEAD_ASSIGN,
  SEND_OVERDUE_REMINDER_NOTIFICATION: PERMISSION_KEYS.NOTIFICATION_MANAGE,
  UPDATE_TRAVEL_VISA_STATUS: PERMISSION_KEYS.TRAVEL_VISA_MANAGE,
};

@Injectable()
export class AiGovernanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly procurementService: ProcurementService,
    private readonly notificationsService: NotificationsService,
    private readonly toolRegistry: AiToolRegistryService,
  ) {}

  private generateProposalNumber(): string {
    const suffix = Math.floor(1000 + Math.random() * 9000);
    return `AIP-${Date.now()}-${suffix}`;
  }

  async ensureDefaultPromptsInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorUserId: string,
  ) {
    const existingCount = await tx.aiPromptTemplate.count({ where: { tenantId } });
    if (existingCount > 0) return;

    await tx.aiPromptTemplate.create({
      data: {
        tenantId,
        companyId: null,
        key: 'copilot.general',
        name: 'SalesFlow Grounded ERP Copilot (Default)',
        version: 1,
        status: AiPromptStatus.ACTIVE,
        systemPrompt:
          'You are SalesFlow ERP Copilot. Answer strictly from verified ERP tool outputs. Never fabricate financial figures, never claim unverified records, and never bypass human approval gates.',
        userPromptTemplate:
          'Business Question: {{question}}\nVerified Tool Metrics: {{metrics}}',
        modelName: 'erp-grounded-v1',
        temperature: 0,
        isDefault: true,
        createdByUserId: actorUserId,
        activatedByUserId: actorUserId,
        activatedAt: new Date(),
      },
    });
  }

  async resolvePromptForRunInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string | undefined,
    actorUserId: string,
    promptKey?: string,
    promptVersion?: number,
  ) {
    await this.ensureDefaultPromptsInTx(tx, tenantId, actorUserId);

    const allPrompts = await tx.aiPromptTemplate.findMany({
      where: { tenantId },
      orderBy: { version: 'desc' },
    });

    if (promptKey && promptVersion !== undefined) {
      const exact = allPrompts.find(
        (p) => p.key === promptKey && p.version === promptVersion,
      );
      if (!exact) {
        throw new NotFoundException(
          `Prompt template '${promptKey}' version ${promptVersion} not found`,
        );
      }
      return exact;
    }

    const scopeMatches = (p: (typeof allPrompts)[number]) =>
      !companyId || !p.companyId || p.companyId === companyId;

    if (promptKey) {
      const byKey = allPrompts
        .filter((p) => p.key === promptKey && p.status === AiPromptStatus.ACTIVE && scopeMatches(p))
        .sort(
          (a, b) =>
            Number(Boolean(b.companyId)) - Number(Boolean(a.companyId)) ||
            b.version - a.version,
        )[0];
      if (!byKey) {
        throw new NotFoundException(`No ACTIVE prompt template found for key '${promptKey}'`);
      }
      return byKey;
    }

    const activeDefault = allPrompts
      .filter((p) => p.status === AiPromptStatus.ACTIVE && scopeMatches(p))
      .sort(
        (a, b) =>
          Number(b.isDefault) - Number(a.isDefault) ||
          Number(Boolean(b.companyId)) - Number(Boolean(a.companyId)) ||
          b.version - a.version,
      )[0];

    if (activeDefault) return activeDefault;
    if (allPrompts[0]) return allPrompts[0];

    throw new NotFoundException('No AI prompt templates configured for tenant');
  }

  async listPrompts(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AiScopeQueryDto,
  ) {
    if (query.companyId) {
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.AI_COPILOT_ASK,
        { companyId: query.companyId },
      );
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        await this.ensureDefaultPromptsInTx(tx, tenantId, actor.userId);
        const rows = await tx.aiPromptTemplate.findMany({
          where: {
            tenantId,
            ...(query.status ? { status: query.status as AiPromptStatus } : {}),
          },
          orderBy: [{ key: 'asc' }, { version: 'desc' }],
        });
        return query.companyId
          ? rows.filter((p) => !p.companyId || p.companyId === query.companyId)
          : rows;
      },
    );
  }

  async createPromptVersion(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateAiPromptTemplateDto,
    meta: RequestClientMeta,
  ) {
    if (dto.companyId) {
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.AI_PROMPT_MANAGE,
        { companyId: dto.companyId },
      );
    } else if (!scope.isOwner) {
      assertRecordScopeAccess(
        this.rbacService,
        scope,
        PERMISSION_KEYS.AI_PROMPT_MANAGE,
        {},
      );
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId ?? null },
      async (tx) => {
        if (dto.companyId) {
          await assertCompanyModuleActiveInTx(
            tx,
            tenantId,
            dto.companyId,
            BUSINESS_MODULE_KEYS.AI_COPILOT,
          );
        }

        const existingVersions = await tx.aiPromptTemplate.findMany({
          where: { tenantId, key: dto.key },
          orderBy: { version: 'desc' },
          take: 1,
        });
        const nextVersion = existingVersions[0] ? existingVersions[0].version + 1 : 1;

        if (dto.activateNow) {
          await tx.aiPromptTemplate.updateMany({
            where: { tenantId, key: dto.key, status: AiPromptStatus.ACTIVE },
            data: { status: AiPromptStatus.ARCHIVED, isDefault: false },
          });
        }

        const created = await tx.aiPromptTemplate.create({
          data: {
            tenantId,
            companyId: dto.companyId ?? null,
            key: dto.key,
            name: dto.name,
            version: nextVersion,
            status: dto.activateNow ? AiPromptStatus.ACTIVE : AiPromptStatus.DRAFT,
            systemPrompt: dto.systemPrompt,
            userPromptTemplate: dto.userPromptTemplate,
            modelName: dto.modelName ?? null,
            temperature: dto.temperature ?? 0,
            isDefault: Boolean(dto.activateNow && dto.key === 'copilot.general'),
            createdByUserId: actor.userId,
            ...(dto.activateNow
              ? { activatedByUserId: actor.userId, activatedAt: new Date() }
              : {}),
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: dto.activateNow ? 'ai.prompt.activated' : 'ai.prompt.created',
            resourceType: 'AiPromptTemplate',
            resourceId: created.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { key: created.key, version: created.version, status: created.status },
          },
          tx,
        );

        return created;
      },
    );
  }

  async activatePromptVersion(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    promptId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: null },
      async (tx) => {
        const target = await tx.aiPromptTemplate.findFirst({
          where: { id: promptId, tenantId },
        });
        if (!target) {
          throw new NotFoundException('Prompt template version not found');
        }

        if (target.companyId) {
          assertRecordScopeAccess(
            this.rbacService,
            scope,
            PERMISSION_KEYS.AI_PROMPT_MANAGE,
            { companyId: target.companyId },
          );
        } else if (!scope.isOwner) {
          assertRecordScopeAccess(
            this.rbacService,
            scope,
            PERMISSION_KEYS.AI_PROMPT_MANAGE,
            {},
          );
        }

        await tx.aiPromptTemplate.updateMany({
          where: { tenantId, key: target.key, status: AiPromptStatus.ACTIVE, id: { not: target.id } },
          data: { status: AiPromptStatus.ARCHIVED, isDefault: false },
        });

        const activated = await tx.aiPromptTemplate.update({
          where: { id: target.id },
          data: {
            status: AiPromptStatus.ACTIVE,
            isDefault: target.key === 'copilot.general' ? true : target.isDefault,
            activatedByUserId: actor.userId,
            activatedAt: new Date(),
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: target.companyId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'ai.prompt.activated',
            resourceType: 'AiPromptTemplate',
            resourceId: activated.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { key: activated.key, version: activated.version },
          },
          tx,
        );

        return activated;
      },
    );
  }

  private async computeUsageStatsInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
  ) {
    const now = new Date();
    const todayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));

    const monthLogs = await tx.aiInteractionLog.findMany({
      where: {
        tenantId,
        companyId,
        blockedReason: null,
        createdAt: { gte: monthStart },
      },
      select: {
        createdAt: true,
        totalTokens: true,
        estimatedCostUsd: true,
      },
    });

    let requestsToday = 0;
    let tokensToday = 0;
    let requestsThisMonth = 0;
    let tokensThisMonth = 0;
    let estimatedCostUsdThisMonth = 0;

    for (const log of monthLogs) {
      requestsThisMonth += 1;
      tokensThisMonth += log.totalTokens;
      estimatedCostUsdThisMonth = roundMoney(
        estimatedCostUsdThisMonth + Number(log.estimatedCostUsd),
      );
      if (new Date(log.createdAt) >= todayStart) {
        requestsToday += 1;
        tokensToday += log.totalTokens;
      }
    }

    return {
      requestsToday,
      tokensToday,
      requestsThisMonth,
      tokensThisMonth,
      estimatedCostUsdThisMonth,
    };
  }

  async getUsagePolicy(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    companyId: string,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_COPILOT_ASK,
      { companyId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId },
      async (tx) => {
        const [policy, usage] = await Promise.all([
          tx.aiUsagePolicy.findUnique({ where: { companyId } }),
          this.computeUsageStatsInTx(tx, tenantId, companyId),
        ]);

        return {
          policy: policy ?? {
            id: null,
            tenantId,
            companyId,
            isEnabled: true,
            preferredProvider: AiProviderKind.LOCAL_DETERMINISTIC,
            allowExternalProvider: false,
            redactSensitiveFields: true,
            dailyRequestLimit: 200,
            dailyTokenLimit: 250000,
            monthlyCostLimitUsd: 50,
          },
          usage,
        };
      },
    );
  }

  async updateUsagePolicy(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpsertAiUsagePolicyDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_USAGE_MANAGE,
      { companyId: dto.companyId },
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          dto.companyId,
          BUSINESS_MODULE_KEYS.AI_COPILOT,
        );

        const existing = await tx.aiUsagePolicy.findUnique({
          where: { companyId: dto.companyId },
        });

        const policy = existing
          ? await tx.aiUsagePolicy.update({
              where: { id: existing.id },
              data: {
                ...(dto.isEnabled !== undefined ? { isEnabled: dto.isEnabled } : {}),
                ...(dto.preferredProvider !== undefined
                  ? { preferredProvider: dto.preferredProvider }
                  : {}),
                ...(dto.allowExternalProvider !== undefined
                  ? { allowExternalProvider: dto.allowExternalProvider }
                  : {}),
                ...(dto.redactSensitiveFields !== undefined
                  ? { redactSensitiveFields: dto.redactSensitiveFields }
                  : {}),
                ...(dto.dailyRequestLimit !== undefined
                  ? { dailyRequestLimit: dto.dailyRequestLimit }
                  : {}),
                ...(dto.dailyTokenLimit !== undefined
                  ? { dailyTokenLimit: dto.dailyTokenLimit }
                  : {}),
                ...(dto.monthlyCostLimitUsd !== undefined
                  ? { monthlyCostLimitUsd: dto.monthlyCostLimitUsd }
                  : {}),
                updatedByUserId: actor.userId,
              },
            })
          : await tx.aiUsagePolicy.create({
              data: {
                tenantId,
                companyId: dto.companyId,
                isEnabled: dto.isEnabled ?? true,
                preferredProvider: dto.preferredProvider ?? AiProviderKind.LOCAL_DETERMINISTIC,
                allowExternalProvider: dto.allowExternalProvider ?? false,
                redactSensitiveFields: dto.redactSensitiveFields ?? true,
                dailyRequestLimit: dto.dailyRequestLimit ?? 200,
                dailyTokenLimit: dto.dailyTokenLimit ?? 250000,
                monthlyCostLimitUsd: dto.monthlyCostLimitUsd ?? 50,
                updatedByUserId: actor.userId,
              },
            });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'ai.usage_policy.updated',
            resourceType: 'AiUsagePolicy',
            resourceId: policy.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              isEnabled: policy.isEnabled,
              preferredProvider: policy.preferredProvider,
              allowExternalProvider: policy.allowExternalProvider,
              dailyRequestLimit: policy.dailyRequestLimit,
              dailyTokenLimit: policy.dailyTokenLimit,
              monthlyCostLimitUsd: Number(policy.monthlyCostLimitUsd),
            },
          },
          tx,
        );

        const usage = await this.computeUsageStatsInTx(tx, tenantId, dto.companyId);
        return { policy, usage };
      },
    );
  }

  private async persistPolicyViolation(
    tenantId: string,
    companyId: string,
    actor: AuthenticatedUser,
    meta: RequestClientMeta,
    code: string,
    reason: string,
    emitDomainEvent: boolean,
  ) {
    try {
      await this.prisma.withRlsContext(
        { userId: actor.userId, tenantId, companyId },
        async (logTx) => {
          await this.auditService.record(
            {
              tenantId,
              companyId,
              actorUserId: actor.userId,
              actorSessionId: actor.sessionId,
              action: code === 'AI_USAGE_LIMIT_EXCEEDED' ? 'ai.usage.limit_exceeded' : 'ai.usage.blocked',
              resourceType: 'AiUsagePolicy',
              resourceId: companyId,
              outcome: AuditOutcome.FAILURE,
              ipAddress: meta.ipAddress,
              userAgent: meta.userAgent,
              requestId: meta.requestId,
              metadata: { code, reason },
            },
            logTx,
          );
          if (emitDomainEvent) {
            await this.domainEventsService.recordInTransaction(logTx, {
              tenantId,
              companyId,
              aggregateType: 'AiUsagePolicy',
              aggregateId: companyId,
              eventName: DOMAIN_EVENT_NAMES.AI_USAGE_LIMIT_EXCEEDED,
              correlationId: meta.requestId ?? undefined,
              payload: { code, reason, userId: actor.userId },
            });
          }
        },
      );
    } catch {
      // Best-effort security/quota logging must never mask HTTP error response.
    }
  }

  async enforceUsagePolicy(
    tenantId: string,
    companyId: string,
    actor: AuthenticatedUser,
    requestedProvider: AiProviderKind | undefined,
    meta: RequestClientMeta,
  ) {
    const { policy, usage } = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId },
      async (tx) => {
        const stored = await tx.aiUsagePolicy.findUnique({ where: { companyId } });
        const stats = await this.computeUsageStatsInTx(tx, tenantId, companyId);
        return {
          policy: stored ?? {
            id: null,
            tenantId,
            companyId,
            isEnabled: true,
            preferredProvider: AiProviderKind.LOCAL_DETERMINISTIC,
            allowExternalProvider: false,
            redactSensitiveFields: true,
            dailyRequestLimit: 200,
            dailyTokenLimit: 250000,
            monthlyCostLimitUsd: new Prisma.Decimal(50),
          },
          usage: stats,
        };
      },
    );

    if (!policy.isEnabled) {
      const reason = 'AI Copilot is disabled for this company by usage policy';
      await this.persistPolicyViolation(tenantId, companyId, actor, meta, 'AI_DISABLED', reason, false);
      throw new ForbiddenException(reason);
    }

    const effectiveProvider = requestedProvider ?? policy.preferredProvider;
    if (
      effectiveProvider !== AiProviderKind.LOCAL_DETERMINISTIC &&
      !policy.allowExternalProvider
    ) {
      const reason =
        'External AI providers are disabled by company usage policy; enable allowExternalProvider or use LOCAL_DETERMINISTIC';
      await this.persistPolicyViolation(
        tenantId,
        companyId,
        actor,
        meta,
        'EXTERNAL_PROVIDER_DISABLED',
        reason,
        false,
      );
      throw new ForbiddenException(reason);
    }

    if (usage.requestsToday >= policy.dailyRequestLimit) {
      const reason = `Daily AI request limit (${policy.dailyRequestLimit}) reached for this company`;
      await this.persistPolicyViolation(
        tenantId,
        companyId,
        actor,
        meta,
        'AI_USAGE_LIMIT_EXCEEDED',
        reason,
        true,
      );
      throw new HttpException(
        { message: reason, code: 'AI_USAGE_LIMIT_EXCEEDED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    if (usage.tokensToday >= policy.dailyTokenLimit) {
      const reason = `Daily AI token limit (${policy.dailyTokenLimit}) reached for this company`;
      await this.persistPolicyViolation(
        tenantId,
        companyId,
        actor,
        meta,
        'AI_USAGE_LIMIT_EXCEEDED',
        reason,
        true,
      );
      throw new HttpException(
        { message: reason, code: 'AI_USAGE_LIMIT_EXCEEDED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const costCap = Number(policy.monthlyCostLimitUsd);
    if (costCap > 0 && usage.estimatedCostUsdThisMonth >= costCap) {
      const reason = `Monthly AI cost cap ($${costCap.toFixed(2)}) reached for this company`;
      await this.persistPolicyViolation(
        tenantId,
        companyId,
        actor,
        meta,
        'AI_USAGE_LIMIT_EXCEEDED',
        reason,
        true,
      );
      throw new HttpException(
        { message: reason, code: 'AI_USAGE_LIMIT_EXCEEDED' },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    return { policy, usage, effectiveProvider };
  }

  private validateProposalActionAndPayload(
    actionType: AiProposalActionType,
    payload: Record<string, unknown>,
  ): string {
    const requiredPerm = PROPOSAL_REQUIRED_PERMISSION_MAP[actionType];
    if (!requiredPerm) {
      throw new BadRequestException(`Unsupported AI proposal actionType '${actionType}'`);
    }

    switch (actionType) {
      case 'CREATE_PURCHASE_REQUEST': {
        if (typeof payload.warehouseId !== 'string' || !payload.warehouseId) {
          throw new BadRequestException('CREATE_PURCHASE_REQUEST payload requires warehouseId');
        }
        if (!Array.isArray(payload.items) || payload.items.length === 0) {
          throw new BadRequestException('CREATE_PURCHASE_REQUEST payload requires non-empty items array');
        }
        break;
      }
      case 'CREATE_CRM_FOLLOWUP_TASK': {
        if (typeof payload.title !== 'string' || !payload.title.trim()) {
          throw new BadRequestException('CREATE_CRM_FOLLOWUP_TASK payload requires title');
        }
        if (!payload.partyId && !payload.leadId) {
          throw new BadRequestException('CREATE_CRM_FOLLOWUP_TASK payload requires partyId or leadId');
        }
        break;
      }
      case 'ASSIGN_CRM_LEAD_OWNER': {
        if (typeof payload.leadId !== 'string' || typeof payload.ownerUserId !== 'string') {
          throw new BadRequestException('ASSIGN_CRM_LEAD_OWNER payload requires leadId and ownerUserId');
        }
        break;
      }
      case 'SEND_OVERDUE_REMINDER_NOTIFICATION': {
        if (typeof payload.customerId !== 'string' || typeof payload.customerName !== 'string') {
          throw new BadRequestException(
            'SEND_OVERDUE_REMINDER_NOTIFICATION payload requires customerId and customerName',
          );
        }
        break;
      }
      case 'UPDATE_TRAVEL_VISA_STATUS': {
        const status = payload.status;
        if (
          typeof payload.visaCaseId !== 'string' ||
          typeof status !== 'string' ||
          !(Object.values(TravelVisaStatus) as string[]).includes(status)
        ) {
          throw new BadRequestException(
            'UPDATE_TRAVEL_VISA_STATUS payload requires valid visaCaseId and TravelVisaStatus',
          );
        }
        break;
      }
    }

    return requiredPerm;
  }

  async createProposalInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreateAiProposalDto,
    meta: RequestClientMeta,
  ) {
    await assertCompanyModuleActiveInTx(
      tx,
      tenantId,
      dto.companyId,
      BUSINESS_MODULE_KEYS.AI_COPILOT,
    );

    const requiredPermission = this.validateProposalActionAndPayload(dto.actionType, dto.payload);
    const proposal = await tx.aiActionProposal.create({
      data: {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        interactionId: dto.interactionId ?? null,
        requestedByUserId: actor.userId,
        proposalNumber: this.generateProposalNumber(),
        actionType: dto.actionType,
        sourceToolKey: dto.sourceToolKey ?? null,
        title: dto.title,
        rationale: dto.rationale,
        payloadJson: dto.payload as Prisma.InputJsonValue,
        requiredPermission,
        status: AiProposalStatus.PENDING,
      },
    });

    await this.auditService.record(
      {
        tenantId,
        companyId: dto.companyId,
        branchId: dto.branchId ?? null,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'ai.proposal.created',
        resourceType: 'AiActionProposal',
        resourceId: proposal.id,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: {
          proposalNumber: proposal.proposalNumber,
          actionType: proposal.actionType,
          requiredPermission: proposal.requiredPermission,
        },
      },
      tx,
    );

    const domainEvent = await this.domainEventsService.recordInTransaction(tx, {
      tenantId,
      companyId: dto.companyId,
      branchId: dto.branchId ?? null,
      aggregateType: 'AiActionProposal',
      aggregateId: proposal.id,
      eventName: DOMAIN_EVENT_NAMES.AI_PROPOSAL_CREATED,
      correlationId: meta.requestId ?? undefined,
      payload: {
        proposalId: proposal.id,
        proposalNumber: proposal.proposalNumber,
        actionType: proposal.actionType,
        status: proposal.status,
      },
    });

    return { proposal, domainEvent };
  }

  async createProposal(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateAiProposalDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_PROPOSAL_CREATE,
      { companyId: dto.companyId, branchId: dto.branchId },
    );

    const result = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => this.createProposalInTx(tx, tenantId, actor, dto, meta),
    );

    await this.domainEventsService.dispatchCommittedEvent(result.domainEvent);
    return result.proposal;
  }

  async decideProposal(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    proposalId: string,
    dto: DecideAiProposalDto,
    meta: RequestClientMeta,
  ) {
    if (dto.decision !== 'APPROVE' && dto.decision !== 'REJECT') {
      throw new BadRequestException("decision must be 'APPROVE' or 'REJECT'");
    }

    const decided = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: null },
      async (tx) => {
        const proposal = await tx.aiActionProposal.findFirst({
          where: { id: proposalId, tenantId },
        });
        if (!proposal) {
          throw new NotFoundException('AI action proposal not found');
        }

        assertRecordScopeAccess(
          this.rbacService,
          scope,
          PERMISSION_KEYS.AI_PROPOSAL_APPROVE,
          { companyId: proposal.companyId, branchId: proposal.branchId },
        );

        if (proposal.status !== AiProposalStatus.PENDING) {
          throw new BadRequestException(
            `Proposal '${proposal.proposalNumber}' is already ${proposal.status} and cannot be decided again`,
          );
        }

        const nextStatus =
          dto.decision === 'APPROVE' ? AiProposalStatus.APPROVED : AiProposalStatus.REJECTED;

        const updated = await tx.aiActionProposal.update({
          where: { id: proposal.id },
          data: {
            status: nextStatus,
            reviewedByUserId: actor.userId,
            reviewedAt: new Date(),
            ...(dto.decision === 'REJECT' && dto.comment
              ? { errorMessage: dto.comment }
              : {}),
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: proposal.companyId,
            branchId: proposal.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action:
              dto.decision === 'APPROVE' ? 'ai.proposal.approved' : 'ai.proposal.rejected',
            resourceType: 'AiActionProposal',
            resourceId: proposal.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              proposalNumber: proposal.proposalNumber,
              decision: dto.decision,
              comment: dto.comment ?? null,
            },
          },
          tx,
        );

        const domainEvent = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: proposal.companyId,
          branchId: proposal.branchId ?? null,
          aggregateType: 'AiActionProposal',
          aggregateId: proposal.id,
          eventName:
            dto.decision === 'APPROVE'
              ? DOMAIN_EVENT_NAMES.AI_PROPOSAL_APPROVED
              : DOMAIN_EVENT_NAMES.AI_PROPOSAL_REJECTED,
          correlationId: meta.requestId ?? undefined,
          payload: {
            proposalId: proposal.id,
            proposalNumber: proposal.proposalNumber,
            actionType: proposal.actionType,
            decision: dto.decision,
          },
        });

        return { updated, domainEvent };
      },
    );

    await this.domainEventsService.dispatchCommittedEvent(decided.domainEvent);

    if (dto.decision === 'APPROVE' && dto.executeImmediately) {
      return this.executeProposal(tenantId, actor, scope, proposalId, meta);
    }

    return decided.updated;
  }

  private async executeProposalActionInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    proposal: AiActionProposal,
    meta: RequestClientMeta,
  ): Promise<Record<string, unknown>> {
    const payload = (proposal.payloadJson ?? {}) as Record<string, unknown>;
    const actionType = proposal.actionType as AiProposalActionType;

    switch (actionType) {
      case 'CREATE_PURCHASE_REQUEST': {
        const warehouseId = String(payload.warehouseId ?? '');
        const rawItems = Array.isArray(payload.items) ? payload.items : [];
        const mappedItems = rawItems.map((entry) => {
          const item = (entry ?? {}) as Record<string, unknown>;
          return {
            productId: String(item.productId ?? ''),
            variantId: typeof item.variantId === 'string' ? item.variantId : undefined,
            requestedQuantity: Number(item.requestedQuantity ?? item.quantity ?? 1),
            estimatedUnitCost:
              item.estimatedUnitCost !== undefined ? Number(item.estimatedUnitCost) : 0,
            notes:
              typeof item.notes === 'string'
                ? item.notes
                : `Generated from AI proposal ${proposal.proposalNumber}`,
          };
        });

        const pr = await this.procurementService.createPurchaseRequestInTx(
          tx,
          tenantId,
          actor,
          {
            companyId: proposal.companyId,
            warehouseId,
            preferredSupplierId:
              typeof payload.preferredSupplierId === 'string'
                ? payload.preferredSupplierId
                : undefined,
            neededByDate:
              typeof payload.neededByDate === 'string' ? payload.neededByDate : undefined,
            notes:
              typeof payload.notes === 'string'
                ? `${payload.notes} (AI Proposal ${proposal.proposalNumber})`
                : `AI Proposal ${proposal.proposalNumber}`,
            submitImmediately: false,
            items: mappedItems,
          },
          meta,
          (whBranchId) => {
            assertRecordScopeAccess(
              this.rbacService,
              scope,
              PERMISSION_KEYS.PROCUREMENT_PR_CREATE,
              { companyId: proposal.companyId, branchId: whBranchId },
            );
          },
        );

        if (!pr) {
          throw new NotFoundException('Purchase request could not be created');
        }

        return {
          createdResource: 'PurchaseRequest',
          purchaseRequestId: pr.id,
          requestNumber: pr.requestNumber,
          status: pr.status,
          itemsCount: pr.items?.length ?? mappedItems.length,
        };
      }

      case 'CREATE_CRM_FOLLOWUP_TASK': {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          proposal.companyId,
          BUSINESS_MODULE_KEYS.CRM,
        );

        const partyId = typeof payload.partyId === 'string' ? payload.partyId : null;
        const leadId = typeof payload.leadId === 'string' ? payload.leadId : null;

        if (partyId) {
          const party = await tx.crmParty.findFirst({
            where: { id: partyId, tenantId, companyId: proposal.companyId, deletedAt: null },
          });
          if (!party) throw new NotFoundException('Target CRM customer not found in company');
        }
        if (leadId) {
          const lead = await tx.crmLead.findFirst({
            where: { id: leadId, tenantId, companyId: proposal.companyId, deletedAt: null },
          });
          if (!lead) throw new NotFoundException('Target CRM lead not found in company');
        }

        const dueAt =
          typeof payload.dueAt === 'string'
            ? new Date(payload.dueAt)
            : new Date(Date.now() + 2 * 86_400_000);

        const task = await tx.crmTask.create({
          data: {
            tenantId,
            companyId: proposal.companyId,
            branchId: proposal.branchId ?? null,
            partyId,
            leadId,
            title: String(payload.title ?? proposal.title).slice(0, 160),
            description:
              typeof payload.description === 'string'
                ? payload.description.slice(0, 2000)
                : proposal.rationale.slice(0, 2000),
            dueAt,
            assignedToUserId:
              typeof payload.assignedToUserId === 'string'
                ? payload.assignedToUserId
                : actor.userId,
            createdByUserId: actor.userId,
          },
        });

        return {
          createdResource: 'CrmTask',
          taskId: task.id,
          title: task.title,
          dueAt: task.dueAt.toISOString(),
        };
      }

      case 'ASSIGN_CRM_LEAD_OWNER': {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          proposal.companyId,
          BUSINESS_MODULE_KEYS.CRM,
        );

        const leadId = String(payload.leadId ?? '');
        const ownerUserId = String(payload.ownerUserId ?? '');
        const lead = await tx.crmLead.findFirst({
          where: { id: leadId, tenantId, companyId: proposal.companyId, deletedAt: null },
        });
        if (!lead) throw new NotFoundException('CRM lead not found in proposal company');

        const updatedLead = await tx.crmLead.update({
          where: { id: lead.id },
          data: {
            ownerUserId,
            assignedByUserId: actor.userId,
            assignedAt: new Date(),
          },
        });

        return {
          updatedResource: 'CrmLead',
          leadId: updatedLead.id,
          ownerUserId: updatedLead.ownerUserId,
        };
      }

      case 'SEND_OVERDUE_REMINDER_NOTIFICATION': {
        const customerId = String(payload.customerId ?? '');
        const customerName = String(payload.customerName ?? 'Customer');
        const overdueAmount = Number(payload.overdueAmount ?? 0);
        const maxDaysOverdue = Number(payload.maxDaysOverdue ?? 0);

        const notification = await this.notificationsService.emitInTx(tx, {
          tenantId,
          companyId: proposal.companyId,
          branchId: proposal.branchId ?? null,
          category: NotificationCategory.SALES,
          eventType: 'ai.overdue_reminder',
          title: `Overdue Payment Reminder: ${customerName}`,
          message: `Approved AI action for ${customerName}: $${overdueAmount.toFixed(2)} overdue (${maxDaysOverdue} day(s) past due).`,
          resourceType: 'CrmParty',
          resourceId: customerId,
        });

        return {
          createdResource: 'AppNotification',
          notificationId: notification.id,
          customerId,
          overdueAmount,
        };
      }

      case 'UPDATE_TRAVEL_VISA_STATUS': {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          proposal.companyId,
          BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
        );

        const visaCaseId = String(payload.visaCaseId ?? '');
        const nextStatus = String(payload.status ?? '') as TravelVisaStatus;
        const visaCase = await tx.travelVisaCase.findFirst({
          where: { id: visaCaseId, tenantId, companyId: proposal.companyId },
        });
        if (!visaCase) {
          throw new NotFoundException('Travel visa case not found in proposal company');
        }

        const now = new Date();
        const updatedVisa = await tx.travelVisaCase.update({
          where: { id: visaCase.id },
          data: {
            status: nextStatus,
            ...(nextStatus === TravelVisaStatus.SUBMITTED ? { submittedAt: now } : {}),
            ...(nextStatus === TravelVisaStatus.APPROVED ||
            nextStatus === TravelVisaStatus.REJECTED ||
            nextStatus === TravelVisaStatus.ISSUED
              ? { decisionAt: now }
              : {}),
            ...(typeof payload.notes === 'string' ? { notes: payload.notes } : {}),
          },
        });

        await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: proposal.companyId,
          branchId: updatedVisa.branchId ?? null,
          aggregateType: 'TravelVisaCase',
          aggregateId: updatedVisa.id,
          eventName: DOMAIN_EVENT_NAMES.TRAVEL_VISA_STATUS_CHANGED,
          correlationId: meta.requestId ?? undefined,
          payload: {
            visaCaseId: updatedVisa.id,
            caseNumber: updatedVisa.caseNumber,
            previousStatus: visaCase.status,
            status: updatedVisa.status,
            triggeredByAiProposalId: proposal.id,
          },
        });

        return {
          updatedResource: 'TravelVisaCase',
          visaCaseId: updatedVisa.id,
          caseNumber: updatedVisa.caseNumber,
          status: updatedVisa.status,
        };
      }

      default:
        throw new BadRequestException(`Unsupported AI proposal actionType '${proposal.actionType}'`);
    }
  }

  async executeProposal(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    proposalId: string,
    meta: RequestClientMeta,
  ) {
    const existing = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: null },
      async (tx) => tx.aiActionProposal.findFirst({ where: { id: proposalId, tenantId } }),
    );
    if (!existing) {
      throw new NotFoundException('AI action proposal not found');
    }

    assertRecordScopeAccess(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_PROPOSAL_EXECUTE,
      { companyId: existing.companyId, branchId: existing.branchId },
    );

    assertRecordScopeAccess(
      this.rbacService,
      scope,
      existing.requiredPermission,
      { companyId: existing.companyId, branchId: existing.branchId },
    );

    if (existing.status !== AiProposalStatus.APPROVED) {
      await this.auditService.record({
        tenantId,
        companyId: existing.companyId,
        branchId: existing.branchId ?? null,
        actorUserId: actor.userId,
        actorSessionId: actor.sessionId,
        action: 'ai.proposal.execution_blocked',
        resourceType: 'AiActionProposal',
        resourceId: existing.id,
        outcome: AuditOutcome.FAILURE,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { currentStatus: existing.status, reason: 'HUMAN_APPROVAL_REQUIRED' },
      });

      throw new BadRequestException(
        `AI proposal '${existing.proposalNumber}' is ${existing.status}; explicit human APPROVED status is required before execution`,
      );
    }

    const outcome = await this.prisma.withRlsContext(
      {
        userId: actor.userId,
        tenantId,
        companyId: existing.companyId,
        branchId: existing.branchId ?? null,
      },
      async (tx) => {
        await assertCompanyModuleActiveInTx(
          tx,
          tenantId,
          existing.companyId,
          BUSINESS_MODULE_KEYS.AI_COPILOT,
        );

        const fresh = await tx.aiActionProposal.findFirst({
          where: { id: existing.id, tenantId },
        });
        if (!fresh || fresh.status !== AiProposalStatus.APPROVED) {
          throw new BadRequestException(
            'Proposal is no longer in APPROVED status for execution',
          );
        }

        const executionResult = await this.executeProposalActionInTx(
          tx,
          tenantId,
          actor,
          scope,
          fresh,
          meta,
        );

        const updated = await tx.aiActionProposal.update({
          where: { id: fresh.id },
          data: {
            status: AiProposalStatus.EXECUTED,
            executedByUserId: actor.userId,
            executedAt: new Date(),
            executionResultJson: executionResult as Prisma.InputJsonValue,
            errorMessage: null,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: fresh.companyId,
            branchId: fresh.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'ai.proposal.executed',
            resourceType: 'AiActionProposal',
            resourceId: fresh.id,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              proposalNumber: fresh.proposalNumber,
              actionType: fresh.actionType,
              executionResult,
            },
          },
          tx,
        );

        const domainEvent = await this.domainEventsService.recordInTransaction(tx, {
          tenantId,
          companyId: fresh.companyId,
          branchId: fresh.branchId ?? null,
          aggregateType: 'AiActionProposal',
          aggregateId: fresh.id,
          eventName: DOMAIN_EVENT_NAMES.AI_PROPOSAL_EXECUTED,
          correlationId: meta.requestId ?? undefined,
          payload: {
            proposalId: fresh.id,
            proposalNumber: fresh.proposalNumber,
            actionType: fresh.actionType,
            executionResult,
          },
        });

        return { updated, domainEvent };
      },
    );

    await this.domainEventsService.dispatchCommittedEvent(outcome.domainEvent);
    return outcome.updated;
  }

  async listProposals(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AiScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_COPILOT_ASK,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) =>
        tx.aiActionProposal.findMany({
          where: {
            tenantId,
            ...locationFilter,
            ...(query.status ? { status: query.status as AiProposalStatus } : {}),
          },
          include: {
            requestedBy: { select: { id: true, displayName: true, email: true } },
            reviewedBy: { select: { id: true, displayName: true } },
            executedBy: { select: { id: true, displayName: true } },
          },
          orderBy: { createdAt: 'desc' },
          take: 100,
        }),
    );
  }

  async listInteractions(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AiScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_COPILOT_ASK,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) =>
        tx.aiInteractionLog.findMany({
          where: {
            tenantId,
            ...locationFilter,
          },
          include: {
            user: { select: { id: true, displayName: true } },
            promptTemplate: { select: { id: true, key: true, version: true } },
            toolExecutions: {
              select: { id: true, toolKey: true, status: true, durationMs: true, recordCount: true },
            },
            proposals: {
              select: { id: true, proposalNumber: true, actionType: true, status: true, title: true },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        }),
    );
  }

  async getMonitoringSummary(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: AiScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.AI_MONITORING_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [interactions, toolLogs, proposals] = await Promise.all([
          tx.aiInteractionLog.findMany({
            where: { tenantId, ...locationFilter },
            orderBy: { createdAt: 'desc' },
            take: 100,
          }),
          tx.aiToolExecutionLog.findMany({
            where: { tenantId, ...locationFilter },
            orderBy: { executedAt: 'desc' },
            take: 150,
          }),
          tx.aiActionProposal.findMany({
            where: { tenantId, ...locationFilter },
            orderBy: { createdAt: 'desc' },
            take: 100,
          }),
        ]);

        let totalTokens = 0;
        let totalCostUsd = 0;
        let totalLatencyMs = 0;
        let totalRedactions = 0;
        for (const i of interactions) {
          totalTokens += i.totalTokens;
          totalCostUsd = roundMoney(totalCostUsd + Number(i.estimatedCostUsd));
          totalLatencyMs += i.latencyMs;
          totalRedactions += i.redactionCount;
        }

        const toolBreakdown = new Map<
          string,
          { toolKey: string; total: number; success: number; denied: number; error: number; avgDurationMs: number }
        >();
        for (const t of toolLogs) {
          const prev = toolBreakdown.get(t.toolKey) ?? {
            toolKey: t.toolKey,
            total: 0,
            success: 0,
            denied: 0,
            error: 0,
            avgDurationMs: 0,
          };
          const prevDurationSum = prev.avgDurationMs * prev.total;
          prev.total += 1;
          if (t.status === 'SUCCESS') prev.success += 1;
          else if (t.status === 'DENIED') prev.denied += 1;
          else prev.error += 1;
          prev.avgDurationMs = Math.round((prevDurationSum + t.durationMs) / prev.total);
          toolBreakdown.set(t.toolKey, prev);
        }

        return {
          overview: {
            approvedToolsCount: this.toolRegistry.listApprovedTools(scope).length,
            totalInteractions: interactions.length,
            blockedInteractions: interactions.filter((i) => Boolean(i.blockedReason)).length,
            totalTokens,
            estimatedCostUsd: totalCostUsd,
            avgLatencyMs:
              interactions.length > 0 ? Math.round(totalLatencyMs / interactions.length) : 0,
            totalPiiRedactions: totalRedactions,
            totalToolCalls: toolLogs.length,
            deniedToolCalls: toolLogs.filter((t) => t.status === 'DENIED').length,
            proposalsByStatus: {
              pending: proposals.filter((p) => p.status === AiProposalStatus.PENDING).length,
              approved: proposals.filter((p) => p.status === AiProposalStatus.APPROVED).length,
              executed: proposals.filter((p) => p.status === AiProposalStatus.EXECUTED).length,
              rejected: proposals.filter((p) => p.status === AiProposalStatus.REJECTED).length,
            },
          },
          toolBreakdown: Array.from(toolBreakdown.values()).sort((a, b) => b.total - a.total),
          recentToolLogs: toolLogs.slice(0, 30),
        };
      },
    );
  }
}
