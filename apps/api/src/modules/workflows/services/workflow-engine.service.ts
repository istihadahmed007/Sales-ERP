import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import {
  AuditOutcome,
  CrmActivityType,
  CrmLeadStatus,
  CrmTaskPriority,
  CrmTaskStatus,
  CrmTaskType,
  ModuleInstallStatus,
  NotificationCategory,
  Prisma,
  SalesInvoiceStatus,
  WorkflowApprovalStatus,
  WorkflowExecutionStatus,
  WorkflowNodeType,
  WorkflowStatus,
  WorkflowStepStatus,
  WorkflowTriggerType,
} from '@prisma/client';
import { WorkflowGraph, WorkflowNode } from '@salesflow/contracts';
import {
  buildPaginatedResponse,
  resolvePaginationParams,
} from '../../../common/utils/pagination';
import {
  BUSINESS_MODULE_KEYS,
  PERMISSION_KEYS,
  WORKFLOW_EVENT_KEYS,
  expandWorkflowEventAliases,
} from '@salesflow/shared';
import crypto from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  assertTenantMemberUser,
  buildScopedLocationFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { QueueService } from '../../../infrastructure/queue/queue.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { generateRecordCode } from '../../crm/utils/normalization';
import {
  DispatchedDomainEventPayload,
  DomainEventsService,
} from '../../domain-events/domain-events.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateWorkflowDefinitionDto,
  DecideWorkflowApprovalDto,
  DispatchWorkflowEventDto,
  TestWorkflowDto,
  UpdateWorkflowDefinitionDto,
  WorkflowScopeQueryDto,
} from '../dto/workflows.dto';
import {
  computeNextScheduledRun,
  evaluateConditionConfig,
  isSensitiveActionNode,
  renderTemplateString,
  resolveRequiredPermissionForNode,
  validateWorkflowGraph,
} from '../utils/workflow-evaluator';
import { WorkflowChannelsService } from './workflow-channels.service';

@Injectable()
export class WorkflowEngineService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
    private readonly domainEventsService: DomainEventsService,
    private readonly notificationsService: NotificationsService,
    private readonly channelsService: WorkflowChannelsService,
    @InjectPinoLogger(WorkflowEngineService.name)
    private readonly logger: PinoLogger,
    @Optional()
    private readonly queueService?: QueueService,
  ) {}

  onModuleInit(): void {
    this.domainEventsService.registerEventListener(async (evt) => {
      await this.handleIncomingDomainEvent(evt);
    });
  }

  private async isWorkflowModuleEnabled(tenantId: string): Promise<boolean> {
    const install = await this.prisma.withSystemContext((tx) =>
      tx.tenantModule.findFirst({
        where: {
          tenantId,
          module: { key: BUSINESS_MODULE_KEYS.WORKFLOW_AUTOMATION },
        },
        select: { status: true },
      }),
    );
    if (!install) return false;
    return (
      install.status === ModuleInstallStatus.ENABLED ||
      install.status === ModuleInstallStatus.TRIAL
    );
  }

  // ===========================================================================
  // Workflow Definition CRUD & Lifecycle Controls (Enable / Disable / TestMode)
  // ===========================================================================

  async listWorkflows(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WorkflowScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.WORKFLOW_READ,
      query.companyId,
      query.branchId,
    );

    const effectiveFilter: Prisma.WorkflowDefinitionWhereInput = query.companyId
      ? { AND: [locationFilter, { OR: [{ companyId: null }, { companyId: query.companyId }] }] }
      : {};
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.WorkflowDefinitionWhereInput = {
      tenantId,
      ...effectiveFilter,
      ...(query.status ? { status: query.status } : {}),
      ...(query.eventName ? { eventName: query.eventName } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.workflowDefinition.findMany({
            where,
            skip,
            take: limit,
            include: {
              createdBy: { select: { id: true, displayName: true, email: true } },
              _count: { select: { executions: true, approvals: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.workflowDefinition.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async getWorkflow(
    tenantId: string,
    workflowId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const wf = await tx.workflowDefinition.findFirst({
        where: { id: workflowId, tenantId },
        include: {
          createdBy: { select: { id: true, displayName: true, email: true } },
          executions: {
            take: 15,
            orderBy: { createdAt: 'desc' },
          },
        },
      });
      if (!wf) throw new NotFoundException('Workflow definition was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_READ, {
        companyId: wf.companyId ?? undefined,
        branchId: wf.branchId ?? undefined,
      });
      return wf;
    });
  }

  async createWorkflow(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateWorkflowDefinitionDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_MANAGE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const graph = dto.graphDefinition as WorkflowGraph;
    validateWorkflowGraph(graph);

    if (dto.triggerType === WorkflowTriggerType.EVENT && !dto.eventName?.trim()) {
      throw new BadRequestException('EVENT trigger workflows must specify eventName');
    }

    if (dto.activateNow) {
      this.assertActorPermissionsForSensitiveNodes(scope, graph, dto.companyId, dto.branchId);
    }

    const normalizedKey = dto.key.trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, '_');
    const now = new Date();
    const nextRunAt =
      dto.triggerType === WorkflowTriggerType.SCHEDULED
        ? computeNextScheduledRun(now, dto.scheduleCron, dto.scheduleIntervalMinutes)
        : null;

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId ?? null, branchId: dto.branchId ?? null },
      async (tx) => {
        if (dto.companyId) {
          await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        }

        const dup = await tx.workflowDefinition.findUnique({
          where: { tenantId_key: { tenantId, key: normalizedKey } },
        });
        if (dup) {
          throw new ConflictException(`Workflow '${normalizedKey}' already exists`);
        }

        const wf = await tx.workflowDefinition.create({
          data: {
            tenantId,
            companyId: dto.companyId ?? null,
            branchId: dto.branchId ?? null,
            key: normalizedKey,
            name: dto.name.trim(),
            description: dto.description?.trim() ?? null,
            triggerType: dto.triggerType,
            eventName: dto.eventName?.trim().toLowerCase() ?? null,
            scheduleCron: dto.scheduleCron?.trim() ?? null,
            scheduleIntervalMinutes: dto.scheduleIntervalMinutes ?? null,
            nextRunAt,
            timezone: dto.timezone ?? 'UTC',
            status: dto.activateNow ? WorkflowStatus.ACTIVE : WorkflowStatus.DRAFT,
            testModeEnabled: dto.testModeEnabled ?? false,
            defaultMaxRetries: dto.defaultMaxRetries ?? 3,
            defaultBackoffSeconds: dto.defaultBackoffSeconds ?? 30,
            graphDefinition: graph as unknown as Prisma.InputJsonValue,
            createdByUserId: actor.userId,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId ?? null,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'WORKFLOW_DEFINITION_CREATED',
            resourceType: 'workflow_definition',
            resourceId: wf.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { key: wf.key, triggerType: wf.triggerType, status: wf.status },
          },
          tx,
        );

        return wf;
      },
    );
  }

  async updateWorkflow(
    tenantId: string,
    workflowId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: UpdateWorkflowDefinitionDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const wf = await tx.workflowDefinition.findFirst({ where: { id: workflowId, tenantId } });
      if (!wf) throw new NotFoundException('Workflow definition was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_MANAGE, {
        companyId: wf.companyId ?? undefined,
        branchId: wf.branchId ?? undefined,
      });

      const nextGraph = (dto.graphDefinition ?? wf.graphDefinition) as WorkflowGraph;
      validateWorkflowGraph(nextGraph);

      if (wf.status === WorkflowStatus.ACTIVE) {
        this.assertActorPermissionsForSensitiveNodes(
          scope,
          nextGraph,
          wf.companyId ?? undefined,
          wf.branchId ?? undefined,
        );
      }

      const triggerType = dto.triggerType ?? wf.triggerType;
      const cron = dto.scheduleCron !== undefined ? dto.scheduleCron : wf.scheduleCron;
      const interval =
        dto.scheduleIntervalMinutes !== undefined
          ? dto.scheduleIntervalMinutes
          : wf.scheduleIntervalMinutes;

      const updated = await tx.workflowDefinition.update({
        where: { id: wf.id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description.trim() } : {}),
          ...(dto.triggerType !== undefined ? { triggerType: dto.triggerType } : {}),
          ...(dto.eventName !== undefined ? { eventName: dto.eventName.trim().toLowerCase() } : {}),
          ...(dto.scheduleCron !== undefined ? { scheduleCron: dto.scheduleCron } : {}),
          ...(dto.scheduleIntervalMinutes !== undefined
            ? { scheduleIntervalMinutes: dto.scheduleIntervalMinutes }
            : {}),
          ...(dto.testModeEnabled !== undefined ? { testModeEnabled: dto.testModeEnabled } : {}),
          ...(dto.defaultMaxRetries !== undefined
            ? { defaultMaxRetries: dto.defaultMaxRetries }
            : {}),
          ...(dto.defaultBackoffSeconds !== undefined
            ? { defaultBackoffSeconds: dto.defaultBackoffSeconds }
            : {}),
          ...(dto.graphDefinition !== undefined
            ? {
                graphDefinition: nextGraph as unknown as Prisma.InputJsonValue,
                version: wf.version + 1,
              }
            : {}),
          ...(triggerType === WorkflowTriggerType.SCHEDULED
            ? { nextRunAt: computeNextScheduledRun(new Date(), cron, interval) }
            : {}),
          updatedByUserId: actor.userId,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: wf.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'WORKFLOW_DEFINITION_UPDATED',
          resourceType: 'workflow_definition',
          resourceId: wf.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { version: updated.version },
        },
        tx,
      );

      return updated;
    });
  }

  async setWorkflowStatus(
    tenantId: string,
    workflowId: string,
    status: WorkflowStatus,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const wf = await tx.workflowDefinition.findFirst({ where: { id: workflowId, tenantId } });
      if (!wf) throw new NotFoundException('Workflow definition was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_MANAGE, {
        companyId: wf.companyId ?? undefined,
        branchId: wf.branchId ?? undefined,
      });

      const graph = wf.graphDefinition as unknown as WorkflowGraph;
      validateWorkflowGraph(graph);

      if (status === WorkflowStatus.ACTIVE) {
        this.assertActorPermissionsForSensitiveNodes(
          scope,
          graph,
          wf.companyId ?? undefined,
          wf.branchId ?? undefined,
        );
      }

      const nextRunAt =
        status === WorkflowStatus.ACTIVE && wf.triggerType === WorkflowTriggerType.SCHEDULED
          ? computeNextScheduledRun(new Date(), wf.scheduleCron, wf.scheduleIntervalMinutes)
          : wf.nextRunAt;

      const updated = await tx.workflowDefinition.update({
        where: { id: wf.id },
        data: { status, nextRunAt, updatedByUserId: actor.userId },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: wf.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: status === WorkflowStatus.ACTIVE ? 'WORKFLOW_ENABLED' : 'WORKFLOW_DISABLED',
          resourceType: 'workflow_definition',
          resourceId: wf.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { status },
        },
        tx,
      );

      return updated;
    });
  }

  private assertActorPermissionsForSensitiveNodes(
    scope: ResolvedAuthorizationScope,
    graph: WorkflowGraph,
    companyId?: string,
    branchId?: string,
  ): void {
    for (const node of graph.nodes) {
      if (isSensitiveActionNode(node)) {
        const requiredPerm = resolveRequiredPermissionForNode(node);
        if (!this.rbacService.hasPermissions(scope, [requiredPerm], { companyId, branchId })) {
          throw new ForbiddenException(
            `Cannot activate workflow containing sensitive action '${node.label}' without permission '${requiredPerm}'`,
          );
        }
      }
    }
  }

  // ===========================================================================
  // Event Triggering, Test Mode & Idempotent Execution Initiation
  // ===========================================================================

  async handleIncomingDomainEvent(event: DispatchedDomainEventPayload): Promise<void> {
    const payload = event.payload ?? {};
    const depth = Number(payload._workflowDepth ?? 0);
    if (depth >= 4) {
      this.logger.warn(
        { tenantId: event.tenantId, eventName: event.eventName, depth },
        'Stopped recursive workflow domain event fan-out at max depth',
      );
      return;
    }

    const enabled = await this.isWorkflowModuleEnabled(event.tenantId);
    if (!enabled) return;

    await this.dispatchEventInternal({
      tenantId: event.tenantId,
      companyId: event.companyId,
      branchId: event.branchId ?? null,
      eventName: event.eventName,
      domainEventId: event.id,
      aggregateType: event.aggregateType,
      aggregateId: event.aggregateId,
      idempotencyKey: `EVT:${event.id}`,
      payload: {
        ...payload,
        aggregateType: event.aggregateType,
        aggregateId: event.aggregateId,
      },
      triggeredByUserId: null,
    });
  }

  async dispatchEventEndpoint(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: DispatchWorkflowEventDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_EXECUTE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const idemKey = dto.idempotencyKey?.trim() || `MAN:${crypto.randomUUID()}`;
    const eventName = dto.eventName.trim().toLowerCase();

    const domainEvent = dto.companyId
      ? await this.prisma.withRlsContext(
          { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
          async (tx) => {
            await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId!, dto.branchId);
            return this.domainEventsService.recordInTransaction(tx, {
              tenantId,
              companyId: dto.companyId!,
              branchId: dto.branchId ?? null,
              aggregateType: dto.aggregateType ?? 'WORKFLOW_EVENT',
              aggregateId: dto.aggregateId ?? idemKey,
              eventName,
              correlationId: meta.requestId,
              idempotencyKey: idemKey,
              payload: dto.payload,
            });
          },
        )
      : null;

    return this.dispatchEventInternal({
      tenantId,
      companyId: dto.companyId ?? null,
      branchId: dto.branchId ?? null,
      eventName,
      domainEventId: domainEvent?.id ?? null,
      aggregateType: dto.aggregateType ?? 'WORKFLOW_EVENT',
      aggregateId: dto.aggregateId ?? idemKey,
      idempotencyKey: idemKey,
      payload: dto.payload,
      triggeredByUserId: actor.userId,
    });
  }

  async runTestWorkflow(
    tenantId: string,
    workflowId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: TestWorkflowDto,
  ) {
    const wf = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const found = await tx.workflowDefinition.findFirst({ where: { id: workflowId, tenantId } });
      if (!found) throw new NotFoundException('Workflow definition was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_MANAGE, {
        companyId: dto.companyId ?? found.companyId ?? undefined,
        branchId: found.branchId ?? undefined,
      });
      return found;
    });

    const simulateOnly = dto.simulateOnly ?? true;
    const companyId = dto.companyId ?? wf.companyId ?? null;

    return this.startWorkflowExecution({
      workflow: wf,
      companyId,
      branchId: wf.branchId,
      triggerType: WorkflowTriggerType.MANUAL,
      eventName: wf.eventName ?? 'workflow.test',
      domainEventId: null,
      idempotencyKey: `TEST:${crypto.randomUUID()}`,
      payload: dto.payload,
      isTestRun: true,
      simulateOnly,
      triggeredByUserId: actor.userId,
    });
  }

  private async dispatchEventInternal(params: {
    tenantId: string;
    companyId: string | null;
    branchId: string | null;
    eventName: string;
    domainEventId: string | null;
    aggregateType: string;
    aggregateId: string;
    idempotencyKey: string;
    payload: Record<string, unknown>;
    triggeredByUserId: string | null;
  }) {
    const aliases = expandWorkflowEventAliases(params.eventName);

    const matchingWorkflows = await this.prisma.withSystemContext((tx) =>
      tx.workflowDefinition.findMany({
        where: {
          tenantId: params.tenantId,
          status: WorkflowStatus.ACTIVE,
          triggerType: WorkflowTriggerType.EVENT,
          eventName: { in: aliases },
        },
      }),
    );

    const scoped = matchingWorkflows.filter((wf) => {
      if (wf.companyId && params.companyId && wf.companyId !== params.companyId) return false;
      if (wf.branchId && params.branchId && wf.branchId !== params.branchId) return false;
      return true;
    });

    const results = [];
    for (const wf of scoped) {
      const run = await this.startWorkflowExecution({
        workflow: wf,
        companyId: params.companyId ?? wf.companyId ?? null,
        branchId: params.branchId ?? wf.branchId ?? null,
        triggerType: WorkflowTriggerType.EVENT,
        eventName: params.eventName,
        domainEventId: params.domainEventId,
        idempotencyKey: params.idempotencyKey,
        payload: params.payload,
        isTestRun: wf.testModeEnabled,
        simulateOnly: wf.testModeEnabled,
        triggeredByUserId: params.triggeredByUserId,
      });
      results.push(run);
    }

    return {
      eventName: params.eventName,
      matchedWorkflows: scoped.length,
      executions: results,
    };
  }

  private async startWorkflowExecution(params: {
    workflow: {
      id: string;
      tenantId: string;
      companyId: string | null;
      branchId: string | null;
      key: string;
      name: string;
      version: number;
      graphDefinition: unknown;
      defaultMaxRetries: number;
      defaultBackoffSeconds: number;
    };
    companyId: string | null;
    branchId: string | null;
    triggerType: WorkflowTriggerType;
    eventName: string;
    domainEventId: string | null;
    idempotencyKey: string;
    payload: Record<string, unknown>;
    isTestRun: boolean;
    simulateOnly: boolean;
    triggeredByUserId: string | null;
  }) {
    const tenantId = params.workflow.tenantId;
    const graph = params.workflow.graphDefinition as WorkflowGraph;
    const triggerNode = graph.nodes.find((n) => n.type === 'TRIGGER');
    if (!triggerNode) {
      throw new BadRequestException('Workflow definition has no TRIGGER node');
    }

    const created = await this.prisma.withSystemContext(async (tx) => {
      const existing = await tx.workflowExecution.findUnique({
        where: {
          tenantId_workflowId_idempotencyKey: {
            tenantId,
            workflowId: params.workflow.id,
            idempotencyKey: params.idempotencyKey,
          },
        },
        include: { steps: { orderBy: { sequenceNumber: 'asc' } }, approvals: true },
      });

      if (existing) {
        return { deduplicated: true, execution: existing };
      }

      const initialContext: Record<string, unknown> = {
        event: {
          name: params.eventName,
          id: params.domainEventId,
          occurredAt: new Date().toISOString(),
        },
        payload: params.payload,
        steps: {},
        variables: {},
      };

      const exec = await tx.workflowExecution.create({
        data: {
          tenantId,
          companyId: params.companyId,
          branchId: params.branchId,
          workflowId: params.workflow.id,
          workflowVersion: params.workflow.version,
          executionNumber: generateRecordCode('WFR'),
          triggerType: params.triggerType,
          eventName: params.eventName,
          domainEventId: params.domainEventId,
          idempotencyKey: params.idempotencyKey,
          status: WorkflowExecutionStatus.RUNNING,
          isTestRun: params.isTestRun,
          simulateOnly: params.simulateOnly,
          triggeredByUserId: params.triggeredByUserId,
          triggerPayload: params.payload as Prisma.InputJsonValue,
          contextSnapshot: initialContext as Prisma.InputJsonValue,
          currentNodeId: triggerNode.id,
        },
      });

      return { deduplicated: false, execution: exec };
    });

    if (created.deduplicated) {
      return { deduplicated: true, ...created.execution };
    }

    return this.executeFromQueue(created.execution.id, [{ nodeId: triggerNode.id }], false);
  }

  // ===========================================================================
  // Core DAG Executor, Conditional Branching, Delays, Approvals & Retries
  // ===========================================================================

  private async executeFromQueue(
    executionId: string,
    initialQueue: Array<{ nodeId: string; approvedAncestor?: boolean }>,
    resumingFromApproval: boolean,
  ) {
    const queue = [...initialQueue];
    let guardSteps = 0;

    while (queue.length > 0 && guardSteps < 100) {
      guardSteps += 1;
      const item = queue.shift()!;

      const exec = await this.prisma.withSystemContext((tx) =>
        tx.workflowExecution.findUnique({
          where: { id: executionId },
          include: {
            workflow: true,
            steps: { orderBy: { sequenceNumber: 'asc' } },
            approvals: true,
          },
        }),
      );
      if (!exec) break;
      if (exec.status === WorkflowExecutionStatus.CANCELLED) break;

      const graph = exec.workflow.graphDefinition as unknown as WorkflowGraph;
      const node = graph.nodes.find((n) => n.id === item.nodeId);
      if (!node) continue;

      const context = (exec.contextSnapshot ?? {}) as Record<string, unknown>;
      const outgoing = graph.edges.filter((e) => e.sourceNodeId === node.id);
      const nextSequence = exec.steps.length + 1;

      if (node.type === WorkflowNodeType.TRIGGER) {
        await this.prisma.withSystemContext((tx) =>
          tx.workflowStepExecution.create({
            data: {
              tenantId: exec.tenantId,
              companyId: exec.companyId,
              workflowId: exec.workflowId,
              executionId: exec.id,
              nodeId: node.id,
              nodeType: WorkflowNodeType.TRIGGER,
              sequenceNumber: nextSequence,
              idempotencyKey: `${exec.id}:${node.id}:1`,
              status: WorkflowStepStatus.COMPLETED,
              startedAt: new Date(),
              completedAt: new Date(),
              inputSnapshot: exec.triggerPayload as Prisma.InputJsonValue,
              outputSnapshot: { triggered: true, eventName: exec.eventName } as Prisma.InputJsonValue,
            },
          }),
        );
        for (const edge of outgoing) {
          queue.push({ nodeId: edge.targetNodeId, approvedAncestor: item.approvedAncestor });
        }
        continue;
      }

      if (node.type === WorkflowNodeType.CONDITION) {
        const evalRes = evaluateConditionConfig(node.config ?? {}, context);
        const branchKey = evalRes.passed ? 'TRUE' : 'FALSE';
        await this.prisma.withSystemContext(async (tx) => {
          await tx.workflowStepExecution.create({
            data: {
              tenantId: exec.tenantId,
              companyId: exec.companyId,
              workflowId: exec.workflowId,
              executionId: exec.id,
              nodeId: node.id,
              nodeType: WorkflowNodeType.CONDITION,
              sequenceNumber: nextSequence,
              idempotencyKey: `${exec.id}:${node.id}:1`,
              status: WorkflowStepStatus.COMPLETED,
              startedAt: new Date(),
              completedAt: new Date(),
              inputSnapshot: node.config as Prisma.InputJsonValue,
              outputSnapshot: evalRes as unknown as Prisma.InputJsonValue,
            },
          });
          const stepsMap = ((context.steps as Record<string, unknown>) ?? {});
          stepsMap[node.id] = evalRes;
          context.steps = stepsMap;
          await tx.workflowExecution.update({
            where: { id: exec.id },
            data: {
              currentNodeId: node.id,
              contextSnapshot: context as Prisma.InputJsonValue,
            },
          });
        });

        for (const edge of outgoing) {
          if (edge.branch === branchKey || edge.branch === 'NEXT') {
            queue.push({ nodeId: edge.targetNodeId, approvedAncestor: item.approvedAncestor });
          }
        }
        continue;
      }

      if (node.type === WorkflowNodeType.DELAY) {
        const delaySeconds = Math.max(0, Number(node.config?.delaySeconds ?? 0));
        const scheduledFor = node.config?.delayUntil
          ? new Date(String(node.config.delayUntil))
          : new Date(Date.now() + delaySeconds * 1000);
        const nextNodeIds = outgoing.map((e) => e.targetNodeId);

        const step = await this.prisma.withSystemContext(async (tx) => {
          const createdStep = await tx.workflowStepExecution.create({
            data: {
              tenantId: exec.tenantId,
              companyId: exec.companyId,
              workflowId: exec.workflowId,
              executionId: exec.id,
              nodeId: node.id,
              nodeType: WorkflowNodeType.DELAY,
              sequenceNumber: nextSequence,
              idempotencyKey: `${exec.id}:${node.id}:1`,
              status: WorkflowStepStatus.SCHEDULED,
              scheduledFor,
              startedAt: new Date(),
              inputSnapshot: { delaySeconds, nextNodeIds } as Prisma.InputJsonValue,
            },
          });
          await tx.workflowExecution.update({
            where: { id: exec.id },
            data: {
              status: WorkflowExecutionStatus.WAITING_DELAY,
              currentNodeId: node.id,
            },
          });
          return createdStep;
        });

        await this.queueService?.enqueueWorkflowStep(
          { tenantId: exec.tenantId, executionId: exec.id, stepExecutionId: step.id },
          Math.max(0, scheduledFor.getTime() - Date.now()),
        );
        continue;
      }

      if (node.type === WorkflowNodeType.APPROVAL) {
        const existingApproval = exec.approvals.find((a) => a.nodeId === node.id);
        if (existingApproval?.status === WorkflowApprovalStatus.APPROVED) {
          for (const edge of outgoing) {
            if (edge.branch === 'APPROVED' || edge.branch === 'NEXT') {
              queue.push({ nodeId: edge.targetNodeId, approvedAncestor: true });
            }
          }
          continue;
        }
        if (existingApproval?.status === WorkflowApprovalStatus.REJECTED) {
          for (const edge of outgoing) {
            if (edge.branch === 'REJECTED') {
              queue.push({ nodeId: edge.targetNodeId, approvedAncestor: false });
            }
          }
          continue;
        }

        if (exec.simulateOnly) {
          await this.prisma.withSystemContext((tx) =>
            tx.workflowStepExecution.create({
              data: {
                tenantId: exec.tenantId,
                companyId: exec.companyId,
                workflowId: exec.workflowId,
                executionId: exec.id,
                nodeId: node.id,
                nodeType: WorkflowNodeType.APPROVAL,
                sequenceNumber: nextSequence,
                idempotencyKey: `${exec.id}:${node.id}:1`,
                status: WorkflowStepStatus.COMPLETED,
                startedAt: new Date(),
                completedAt: new Date(),
                isSensitive: true,
                requiredPermission: resolveRequiredPermissionForNode(node),
                outputSnapshot: { simulated: true, approvalGateChecked: true } as Prisma.InputJsonValue,
              },
            }),
          );
          for (const edge of outgoing) {
            if (edge.branch === 'APPROVED' || edge.branch === 'NEXT') {
              queue.push({ nodeId: edge.targetNodeId, approvedAncestor: true });
            }
          }
          continue;
        }

        await this.pauseForApproval(exec, node, nextSequence, outgoing.map((e) => e.targetNodeId));
        continue;
      }

      if (node.type === WorkflowNodeType.ACTION) {
        const sensitive = isSensitiveActionNode(node);
        const requiredPerm = resolveRequiredPermissionForNode(node);
        const hasStepApproval = exec.approvals.some(
          (a) =>
            a.status === WorkflowApprovalStatus.APPROVED &&
            (a.nodeId === node.id || this.hasApprovedAncestorNode(graph, exec.approvals, node.id)),
        );

        const isApproved =
          item.approvedAncestor === true ||
          resumingFromApproval ||
          hasStepApproval ||
          this.hasApprovedAncestorNode(graph, exec.approvals, node.id);

        if (sensitive && !exec.simulateOnly && !isApproved) {
          await this.pauseForApproval(exec, node, nextSequence, [node.id]);
          continue;
        }

        if (sensitive && !exec.simulateOnly) {
          const approvingRecord =
            exec.approvals.find(
              (a) => a.nodeId === node.id && a.status === WorkflowApprovalStatus.APPROVED,
            ) ??
            exec.approvals.find((a) => a.status === WorkflowApprovalStatus.APPROVED);

          const approverUserId = approvingRecord?.decidedByUserId;
          const approverScope = approverUserId
            ? await this.rbacService.resolveScopeForUser(approverUserId, exec.tenantId)
            : null;

          if (
            !approverScope ||
            !this.rbacService.hasPermissions(approverScope, [requiredPerm], {
              companyId: exec.companyId ?? undefined,
              branchId: exec.branchId ?? undefined,
            })
          ) {
            await this.prisma.withSystemContext(async (tx) => {
              await tx.workflowStepExecution.create({
                data: {
                  tenantId: exec.tenantId,
                  companyId: exec.companyId,
                  workflowId: exec.workflowId,
                  executionId: exec.id,
                  nodeId: node.id,
                  nodeType: WorkflowNodeType.ACTION,
                  actionType: node.actionType ?? null,
                  sequenceNumber: nextSequence,
                  idempotencyKey: `${exec.id}:${node.id}:blocked`,
                  status: WorkflowStepStatus.BLOCKED,
                  isSensitive: true,
                  requiredPermission: requiredPerm,
                  errorCode: 'PERMISSION_DENIED',
                  errorMessage: `Approver lacks required permission '${requiredPerm}' for sensitive action`,
                  completedAt: new Date(),
                },
              });
              await tx.workflowExecution.update({
                where: { id: exec.id },
                data: {
                  status: WorkflowExecutionStatus.FAILED,
                  errorMessage: `Blocked sensitive action '${node.label}': missing '${requiredPerm}'`,
                  completedAt: new Date(),
                },
              });
            });
            continue;
          }
        }

        const attemptNumber =
          exec.steps.filter((s) => s.nodeId === node.id && s.status === WorkflowStepStatus.FAILED)
            .length + 1;
        const maxRetries = node.maxRetries ?? exec.workflow.defaultMaxRetries;
        const backoffSeconds = node.backoffSeconds ?? exec.workflow.defaultBackoffSeconds;

        const actionOutcome = await this.executeActionStep(
          exec,
          node,
          context,
          nextSequence,
          attemptNumber,
          maxRetries,
          backoffSeconds,
        );

        if (actionOutcome.status === 'COMPLETED') {
          for (const edge of outgoing) {
            if (edge.branch === 'NEXT' || edge.branch === 'APPROVED') {
              queue.push({ nodeId: edge.targetNodeId, approvedAncestor: item.approvedAncestor });
            }
          }
        } else if (actionOutcome.status === 'EXHAUSTED_WITH_FAILURE') {
          const fallbackEdges = outgoing.filter((e) => e.branch === 'ON_FAILURE');
          if (fallbackEdges.length > 0) {
            for (const edge of fallbackEdges) {
              queue.push({ nodeId: edge.targetNodeId, approvedAncestor: item.approvedAncestor });
            }
          }
        }
      }
    }

    return this.finalizeExecutionStatus(executionId);
  }

  private hasApprovedAncestorNode(
    graph: WorkflowGraph,
    approvals: Array<{ nodeId: string; status: WorkflowApprovalStatus }>,
    targetNodeId: string,
  ): boolean {
    const approvedNodes = new Set(
      approvals.filter((a) => a.status === WorkflowApprovalStatus.APPROVED).map((a) => a.nodeId),
    );
    if (approvedNodes.size === 0) return false;

    const visited = new Set<string>();
    const reverseQueue = [targetNodeId];
    while (reverseQueue.length > 0) {
      const curr = reverseQueue.shift()!;
      for (const edge of graph.edges) {
        if (edge.targetNodeId === curr && !visited.has(edge.sourceNodeId)) {
          visited.add(edge.sourceNodeId);
          if (approvedNodes.has(edge.sourceNodeId)) return true;
          reverseQueue.push(edge.sourceNodeId);
        }
      }
    }
    return false;
  }

  private async pauseForApproval(
    exec: {
      id: string;
      tenantId: string;
      companyId: string | null;
      branchId: string | null;
      workflowId: string;
      triggeredByUserId: string | null;
      triggerPayload: unknown;
      workflow: { name: string };
    },
    node: WorkflowNode,
    sequenceNumber: number,
    resumeNodeIds: string[],
  ): Promise<void> {
    const requiredPerm = resolveRequiredPermissionForNode(node);

    await this.prisma.withSystemContext(async (tx) => {
      const step = await tx.workflowStepExecution.create({
        data: {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          workflowId: exec.workflowId,
          executionId: exec.id,
          nodeId: node.id,
          nodeType: node.type === 'APPROVAL' ? WorkflowNodeType.APPROVAL : WorkflowNodeType.ACTION,
          actionType: node.actionType ?? node.type,
          sequenceNumber,
          attemptNumber: 0,
          idempotencyKey: `${exec.id}:${node.id}:approval`,
          status: WorkflowStepStatus.WAITING_APPROVAL,
          isSensitive: true,
          requiredPermission: requiredPerm,
          startedAt: new Date(),
          inputSnapshot: { resumeNodeIds, config: node.config } as Prisma.InputJsonValue,
        },
      });

      await tx.workflowApprovalRequest.create({
        data: {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          branchId: exec.branchId,
          workflowId: exec.workflowId,
          executionId: exec.id,
          stepExecutionId: step.id,
          nodeId: node.id,
          targetActionType: node.actionType ?? 'APPROVAL_GATE',
          requiredPermission: requiredPerm,
          title: `Approval Required: ${node.label} (${exec.workflow.name})`,
          summary: `Sensitive workflow step '${node.label}' requires permission '${requiredPerm}' & human approval before execution.`,
          payloadPreview: exec.triggerPayload as Prisma.InputJsonValue,
          status: WorkflowApprovalStatus.PENDING,
          requestedByUserId: exec.triggeredByUserId,
        },
      });

      await tx.workflowExecution.update({
        where: { id: exec.id },
        data: {
          status: WorkflowExecutionStatus.WAITING_APPROVAL,
          currentNodeId: node.id,
        },
      });

      await this.notificationsService.emitInTx(tx, {
        tenantId: exec.tenantId,
        companyId: exec.companyId,
        branchId: exec.branchId,
        category: NotificationCategory.SYSTEM,
        eventType: 'workflow.approval_required',
        title: `Workflow Approval Pending: ${node.label}`,
        message: `${exec.workflow.name} is paused waiting for '${requiredPerm}' approval.`,
        resourceType: 'workflow_execution',
        resourceId: exec.id,
      });
    });
  }

  private async executeActionStep(
    exec: {
      id: string;
      tenantId: string;
      companyId: string | null;
      branchId: string | null;
      workflowId: string;
      eventName: string | null;
      simulateOnly: boolean;
      triggeredByUserId: string | null;
    },
    node: WorkflowNode,
    context: Record<string, unknown>,
    sequenceNumber: number,
    attemptNumber: number,
    maxRetries: number,
    backoffSeconds: number,
  ): Promise<{ status: 'COMPLETED' | 'RETRY_SCHEDULED' | 'EXHAUSTED_WITH_FAILURE' | 'BLOCKED' }> {
    const existingScheduled = await this.prisma.withSystemContext((tx) =>
      tx.workflowStepExecution.findUnique({
        where: {
          executionId_nodeId_attemptNumber: {
            executionId: exec.id,
            nodeId: node.id,
            attemptNumber,
          },
        },
      }),
    );

    const stepRecord = existingScheduled
      ? await this.prisma.withSystemContext((tx) =>
          tx.workflowStepExecution.update({
            where: { id: existingScheduled.id },
            data: { status: WorkflowStepStatus.RUNNING, startedAt: new Date() },
          }),
        )
      : await this.prisma.withSystemContext((tx) =>
          tx.workflowStepExecution.create({
            data: {
              tenantId: exec.tenantId,
              companyId: exec.companyId,
              workflowId: exec.workflowId,
              executionId: exec.id,
              nodeId: node.id,
              nodeType: WorkflowNodeType.ACTION,
              actionType: node.actionType ?? null,
              sequenceNumber,
              idempotencyKey: `${exec.id}:${node.id}:a${attemptNumber}`,
              status: WorkflowStepStatus.RUNNING,
              attemptNumber,
              maxRetries,
              backoffSeconds,
              isSensitive: isSensitiveActionNode(node),
              requiredPermission: resolveRequiredPermissionForNode(node),
              startedAt: new Date(),
              inputSnapshot: node.config as Prisma.InputJsonValue,
            },
          }),
        );

    try {
      const outcome = await this.prisma.withSystemContext(async (tx) => {
        const res = await this.performActionInTx(tx, exec, node, context);
        if (res.ok === false) {
          return res;
        }
        await tx.workflowStepExecution.update({
          where: { id: stepRecord.id },
          data: {
            status: WorkflowStepStatus.COMPLETED,
            completedAt: new Date(),
            outputSnapshot: res as Prisma.InputJsonValue,
          },
        });
        const stepsMap = (context.steps as Record<string, unknown>) ?? {};
        stepsMap[node.id] = res;
        context.steps = stepsMap;
        await tx.workflowExecution.update({
          where: { id: exec.id },
          data: {
            currentNodeId: node.id,
            contextSnapshot: context as Prisma.InputJsonValue,
          },
        });
        return res;
      });

      if (outcome.ok !== false) {
        return { status: 'COMPLETED' };
      }

      const isBlocked = outcome.blocked === true;
      const errCode = String(outcome.errorCode ?? 'CHANNEL_ERROR');
      const errMsg = String(outcome.errorMessage ?? 'Action failed');
      const canRetry = !isBlocked && attemptNumber <= maxRetries;

      const scheduledRetryStep = await this.prisma.withSystemContext(async (tx) => {
        await tx.workflowStepExecution.update({
          where: { id: stepRecord.id },
          data: {
            status: isBlocked ? WorkflowStepStatus.BLOCKED : WorkflowStepStatus.FAILED,
            errorCode: errCode,
            errorMessage: errMsg.slice(0, 600),
            outputSnapshot: outcome as Prisma.InputJsonValue,
            completedAt: new Date(),
          },
        });

        if (canRetry) {
          const delaySec = backoffSeconds * Math.pow(2, attemptNumber - 1);
          const nextRetryAt = new Date(Date.now() + delaySec * 1000);
          const nextAttempt = await tx.workflowStepExecution.create({
            data: {
              tenantId: exec.tenantId,
              companyId: exec.companyId,
              workflowId: exec.workflowId,
              executionId: exec.id,
              nodeId: node.id,
              nodeType: WorkflowNodeType.ACTION,
              actionType: node.actionType ?? null,
              sequenceNumber: sequenceNumber + 1,
              idempotencyKey: `${exec.id}:${node.id}:a${attemptNumber + 1}`,
              status: WorkflowStepStatus.SCHEDULED,
              attemptNumber: attemptNumber + 1,
              maxRetries,
              backoffSeconds,
              scheduledFor: nextRetryAt,
              nextRetryAt,
              inputSnapshot: { isRetry: true, config: node.config } as Prisma.InputJsonValue,
            },
          });
          await tx.workflowExecution.update({
            where: { id: exec.id },
            data: {
              status: WorkflowExecutionStatus.WAITING_DELAY,
              retryCount: attemptNumber,
              errorMessage: errMsg.slice(0, 600),
            },
          });
          return { nextAttempt, delaySec };
        }

        await tx.workflowExecution.update({
          where: { id: exec.id },
          data: {
            status: WorkflowExecutionStatus.FAILED,
            errorMessage: errMsg.slice(0, 600),
          },
        });
        return null;
      });

      if (scheduledRetryStep) {
        await this.queueService?.enqueueWorkflowStep(
          {
            tenantId: exec.tenantId,
            executionId: exec.id,
            stepExecutionId: scheduledRetryStep.nextAttempt.id,
          },
          scheduledRetryStep.delaySec * 1000,
        );
      }

      if (isBlocked) return { status: 'BLOCKED' };
      return { status: canRetry ? 'RETRY_SCHEDULED' : 'EXHAUSTED_WITH_FAILURE' };
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Action step failed';
      const isForbidden = error instanceof ForbiddenException;
      const canRetry = !isForbidden && attemptNumber <= maxRetries;

      const scheduledRetry = await this.prisma.withSystemContext(async (tx) => {
        await tx.workflowStepExecution.update({
          where: { id: stepRecord.id },
          data: {
            status: isForbidden ? WorkflowStepStatus.BLOCKED : WorkflowStepStatus.FAILED,
            errorCode: isForbidden ? 'POLICY_BLOCKED' : 'ACTION_ERROR',
            errorMessage: errMsg.slice(0, 600),
            completedAt: new Date(),
          },
        });

        if (canRetry) {
          const delaySec = backoffSeconds * Math.pow(2, attemptNumber - 1);
          const nextRetryAt = new Date(Date.now() + delaySec * 1000);
          const nextAttempt = await tx.workflowStepExecution.create({
            data: {
              tenantId: exec.tenantId,
              companyId: exec.companyId,
              workflowId: exec.workflowId,
              executionId: exec.id,
              nodeId: node.id,
              nodeType: WorkflowNodeType.ACTION,
              actionType: node.actionType ?? null,
              sequenceNumber: sequenceNumber + 1,
              idempotencyKey: `${exec.id}:${node.id}:a${attemptNumber + 1}`,
              status: WorkflowStepStatus.SCHEDULED,
              attemptNumber: attemptNumber + 1,
              maxRetries,
              backoffSeconds,
              scheduledFor: nextRetryAt,
              nextRetryAt,
              inputSnapshot: { isRetry: true, config: node.config } as Prisma.InputJsonValue,
            },
          });
          await tx.workflowExecution.update({
            where: { id: exec.id },
            data: {
              status: WorkflowExecutionStatus.WAITING_DELAY,
              retryCount: attemptNumber,
              errorMessage: errMsg.slice(0, 600),
            },
          });
          return { nextAttempt, delaySec };
        }

        await tx.workflowExecution.update({
          where: { id: exec.id },
          data: {
            status: WorkflowExecutionStatus.FAILED,
            errorMessage: errMsg.slice(0, 600),
          },
        });
        return null;
      });

      if (scheduledRetry) {
        await this.queueService?.enqueueWorkflowStep(
          {
            tenantId: exec.tenantId,
            executionId: exec.id,
            stepExecutionId: scheduledRetry.nextAttempt.id,
          },
          scheduledRetry.delaySec * 1000,
        );
      }

      if (isForbidden) return { status: 'BLOCKED' };
      return { status: canRetry ? 'RETRY_SCHEDULED' : 'EXHAUSTED_WITH_FAILURE' };
    }
  }

  private async performActionInTx(
    tx: Prisma.TransactionClient,
    exec: {
      id: string;
      tenantId: string;
      companyId: string | null;
      branchId: string | null;
      workflowId: string;
      eventName: string | null;
      simulateOnly: boolean;
      triggeredByUserId: string | null;
    },
    node: WorkflowNode,
    context: Record<string, unknown>,
  ): Promise<Record<string, unknown>> {
    const config = node.config ?? {};
    const eventName = exec.eventName ?? 'workflow.event';

    switch (node.actionType) {
      case 'SEND_NOTIFICATION': {
        const res = await this.channelsService.sendInAppNotificationInTx(tx, {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          branchId: exec.branchId,
          workflowId: exec.workflowId,
          executionId: exec.id,
          eventName,
          simulateOnly: exec.simulateOnly,
          config,
          context,
        });
        return { channel: 'IN_APP', ...res };
      }

      case 'SEND_EMAIL': {
        const res = await this.channelsService.sendEmailInTx(tx, {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          workflowId: exec.workflowId,
          executionId: exec.id,
          simulateOnly: exec.simulateOnly,
          config,
          context,
        });
        return { channel: 'EMAIL', ...res };
      }

      case 'SEND_WHATSAPP_TEMPLATE': {
        const res = await this.channelsService.sendApprovedWhatsAppInTx(tx, {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          workflowId: exec.workflowId,
          executionId: exec.id,
          simulateOnly: exec.simulateOnly,
          config,
          context,
        });
        return { channel: 'WHATSAPP', ...res };
      }

      case 'CALL_WEBHOOK': {
        const res = await this.channelsService.dispatchWebhookInTx(tx, {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          workflowId: exec.workflowId,
          executionId: exec.id,
          eventName,
          simulateOnly: exec.simulateOnly,
          config,
          context,
        });
        return { channel: 'WEBHOOK', ...res };
      }

      case 'CREATE_CRM_TASK': {
        const title = renderTemplateString(
          String(config.title ?? 'Follow up: {{event.name}}'),
          context,
        );
        const dueOffsetHours = Number(config.dueOffsetHours ?? 24);
        const dueAt = new Date(Date.now() + dueOffsetHours * 3600_000);
        const leadId = config.leadId
          ? renderTemplateString(String(config.leadId), context) || null
          : ((context.payload as Record<string, unknown>)?.leadId as string | undefined) ?? null;

        if (exec.simulateOnly) {
          return { simulated: true, action: 'CREATE_CRM_TASK', title, leadId, dueAt };
        }
        if (!exec.companyId) {
          throw new BadRequestException('CREATE_CRM_TASK requires a companyId on the execution/workflow');
        }

        const membership = await tx.tenantMembership.findFirst({
          where: { tenantId: exec.tenantId, isOwner: true },
        });
        const assigneeId =
          (config.assignedToUserId ? String(config.assignedToUserId) : null) ??
          exec.triggeredByUserId ??
          membership?.userId;
        if (!assigneeId) {
          throw new BadRequestException('No assignee user resolved for CREATE_CRM_TASK');
        }

        const task = await tx.crmTask.create({
          data: {
            tenantId: exec.tenantId,
            companyId: exec.companyId,
            branchId: exec.branchId,
            leadId,
            title: title.slice(0, 180),
            description: renderTemplateString(String(config.description ?? ''), context) || null,
            taskType: CrmTaskType.FOLLOW_UP,
            priority: CrmTaskPriority.HIGH,
            status: CrmTaskStatus.PENDING,
            dueAt,
            assignedToUserId: assigneeId,
            createdByUserId: exec.triggeredByUserId ?? assigneeId,
          },
        });
        return { taskId: task.id, title: task.title, assignedToUserId: assigneeId };
      }

      case 'ASSIGN_LEAD_OWNER': {
        const leadId = renderTemplateString(
          String(config.leadId ?? '{{payload.leadId}}'),
          context,
        ).trim();
        const ownerUserId = renderTemplateString(
          String(config.ownerUserId ?? ''),
          context,
        ).trim();

        if (!leadId || !ownerUserId) {
          throw new BadRequestException('ASSIGN_LEAD_OWNER requires leadId and ownerUserId');
        }
        if (exec.simulateOnly) {
          return { simulated: true, action: 'ASSIGN_LEAD_OWNER', leadId, ownerUserId };
        }

        await assertTenantMemberUser(tx, exec.tenantId, ownerUserId);
        const lead = await tx.crmLead.findFirst({
          where: { id: leadId, tenantId: exec.tenantId, deletedAt: null },
        });
        if (!lead) throw new NotFoundException('Target CRM Lead was not found');

        await tx.crmLead.update({
          where: { id: lead.id },
          data: { ownerUserId, assignedAt: new Date() },
        });
        await tx.crmActivity.create({
          data: {
            tenantId: exec.tenantId,
            companyId: lead.companyId,
            branchId: lead.branchId,
            leadId: lead.id,
            activityType: CrmActivityType.NOTE,
            subject: 'Lead owner reassigned by approved Workflow Automation',
            createdByUserId: ownerUserId,
          },
        });
        return { leadId: lead.id, ownerUserId };
      }

      case 'UPDATE_RECORD_STATUS': {
        const entityType = String(config.entityType ?? 'CRM_LEAD').toUpperCase();
        const recordId = renderTemplateString(
          String(config.recordId ?? '{{payload.leadId}}'),
          context,
        ).trim();
        const nextStatus = String(config.nextStatus ?? '').trim();
        if (!recordId || !nextStatus) {
          throw new BadRequestException('UPDATE_RECORD_STATUS requires recordId and nextStatus');
        }
        if (exec.simulateOnly) {
          return { simulated: true, entityType, recordId, nextStatus };
        }
        if (entityType === 'CRM_LEAD') {
          const lead = await tx.crmLead.findFirst({
            where: { id: recordId, tenantId: exec.tenantId },
          });
          if (!lead) throw new NotFoundException('Target lead not found');
          await tx.crmLead.update({
            where: { id: lead.id },
            data: { status: nextStatus as CrmLeadStatus },
          });
          return { entityType, recordId, status: nextStatus };
        }
        throw new BadRequestException(`Unsupported entityType '${entityType}'`);
      }

      case 'EMIT_DOMAIN_EVENT': {
        const targetEvent = String(config.eventName ?? '').trim().toLowerCase();
        if (!targetEvent) {
          throw new BadRequestException('EMIT_DOMAIN_EVENT requires eventName');
        }
        const currDepth = Number((context.payload as Record<string, unknown>)?._workflowDepth ?? 0);
        if (exec.simulateOnly) {
          return { simulated: true, targetEvent, depth: currDepth + 1 };
        }
        if (!exec.companyId) {
          throw new BadRequestException('EMIT_DOMAIN_EVENT requires companyId');
        }
        const ev = await this.domainEventsService.recordInTransaction(tx, {
          tenantId: exec.tenantId,
          companyId: exec.companyId,
          branchId: exec.branchId,
          aggregateType: 'WORKFLOW_AUTOMATION',
          aggregateId: exec.id,
          eventName: targetEvent,
          idempotencyKey: `WF-EVT:${exec.id}:${node.id}`,
          payload: {
            ...(context.payload as Record<string, unknown>),
            _workflowDepth: currDepth + 1,
          },
        });
        return { domainEventId: ev.id, eventName: targetEvent };
      }

      default:
        throw new BadRequestException(`Unsupported workflow action type '${node.actionType}'`);
    }
  }

  private async finalizeExecutionStatus(executionId: string) {
    return this.prisma.withSystemContext(async (tx) => {
      const exec = await tx.workflowExecution.findUnique({
        where: { id: executionId },
        include: {
          workflow: { select: { id: true, key: true, name: true } },
          steps: { orderBy: { sequenceNumber: 'asc' } },
          approvals: true,
        },
      });
      if (!exec) return null;

      if (exec.status === WorkflowExecutionStatus.CANCELLED) {
        return exec;
      }

      const latestByNode = new Map<string, (typeof exec.steps)[number]>();
      for (const s of exec.steps) {
        const prev = latestByNode.get(s.nodeId);
        if (
          !prev ||
          s.attemptNumber > prev.attemptNumber ||
          (s.attemptNumber === prev.attemptNumber && s.sequenceNumber > prev.sequenceNumber)
        ) {
          latestByNode.set(s.nodeId, s);
        }
      }
      const latestSteps = Array.from(latestByNode.values());

      const hasPendingApproval = latestSteps.some(
        (s) => s.status === WorkflowStepStatus.WAITING_APPROVAL,
      );
      const hasScheduled = latestSteps.some((s) => s.status === WorkflowStepStatus.SCHEDULED);
      const hasFailedOrBlocked = latestSteps.some(
        (s) =>
          s.status === WorkflowStepStatus.FAILED || s.status === WorkflowStepStatus.BLOCKED,
      );
      const hasSuccess = latestSteps.some(
        (s) => s.status === WorkflowStepStatus.COMPLETED && s.nodeType === WorkflowNodeType.ACTION,
      );

      let nextStatus: WorkflowExecutionStatus = exec.status;
      if (hasPendingApproval) {
        nextStatus = WorkflowExecutionStatus.WAITING_APPROVAL;
      } else if (hasScheduled) {
        nextStatus = WorkflowExecutionStatus.WAITING_DELAY;
      } else if (hasFailedOrBlocked && hasSuccess) {
        nextStatus = WorkflowExecutionStatus.PARTIALLY_FAILED;
      } else if (hasFailedOrBlocked) {
        nextStatus = WorkflowExecutionStatus.FAILED;
      } else {
        nextStatus = WorkflowExecutionStatus.COMPLETED;
      }

      const isTerminal =
        nextStatus === WorkflowExecutionStatus.COMPLETED ||
        nextStatus === WorkflowExecutionStatus.FAILED ||
        nextStatus === WorkflowExecutionStatus.PARTIALLY_FAILED;

      const updated = await tx.workflowExecution.update({
        where: { id: exec.id },
        data: {
          status: nextStatus,
          ...(nextStatus === WorkflowExecutionStatus.COMPLETED ? { errorMessage: null } : {}),
          ...(isTerminal
            ? {
                completedAt: new Date(),
                durationMs: Math.max(1, Date.now() - exec.startedAt.getTime()),
              }
            : {}),
        },
        include: {
          workflow: { select: { id: true, key: true, name: true } },
          steps: { orderBy: { sequenceNumber: 'asc' } },
          approvals: true,
        },
      });
      return updated;
    });
  }

  // ===========================================================================
  // Approvals, Delayed Continuation, Retries & Scheduled Sweeps
  // ===========================================================================

  async decideApproval(
    tenantId: string,
    approvalId: string,
    decision: 'APPROVED' | 'REJECTED',
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: DecideWorkflowApprovalDto,
    meta: RequestClientMeta,
  ) {
    const approval = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const req = await tx.workflowApprovalRequest.findFirst({
        where: { id: approvalId, tenantId },
        include: { stepExecution: true, execution: { include: { workflow: true } } },
      });
      if (!req) throw new NotFoundException('Workflow approval request was not found');
      if (req.status !== WorkflowApprovalStatus.PENDING) {
        throw new BadRequestException(`Approval request is already '${req.status}'`);
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_APPROVE, {
        companyId: req.companyId ?? undefined,
        branchId: req.branchId ?? undefined,
      });

      const targetScope = {
        companyId: req.companyId ?? undefined,
        branchId: req.branchId ?? undefined,
      };
      if (!this.rbacService.hasPermissions(scope, [req.requiredPermission], targetScope)) {
        await this.auditService.record(
          {
            tenantId,
            companyId: req.companyId,
            branchId: req.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'WORKFLOW_APPROVAL_DENIED_MISSING_PERMISSION',
            resourceType: 'workflow_approval_request',
            resourceId: req.id,
            outcome: AuditOutcome.DENIED,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { requiredPermission: req.requiredPermission },
          },
          tx,
        );
        throw new ForbiddenException(
          `Approver must also hold sensitive permission '${req.requiredPermission}' to authorize this action`,
        );
      }

      const nextApprovalStatus =
        decision === 'APPROVED'
          ? WorkflowApprovalStatus.APPROVED
          : WorkflowApprovalStatus.REJECTED;

      await tx.workflowApprovalRequest.update({
        where: { id: req.id },
        data: {
          status: nextApprovalStatus,
          decidedByUserId: actor.userId,
          decidedAt: new Date(),
          decisionReason: dto.reason?.trim() ?? null,
        },
      });

      await tx.workflowStepExecution.update({
        where: { id: req.stepExecutionId },
        data: {
          status:
            decision === 'APPROVED'
              ? WorkflowStepStatus.COMPLETED
              : WorkflowStepStatus.BLOCKED,
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
          approvalNote: dto.reason?.trim() ?? null,
          completedAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: req.companyId,
          branchId: req.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action:
            decision === 'APPROVED' ? 'WORKFLOW_APPROVAL_GRANTED' : 'WORKFLOW_APPROVAL_REJECTED',
          resourceType: 'workflow_approval_request',
          resourceId: req.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { executionId: req.executionId, nodeId: req.nodeId },
        },
        tx,
      );

      return req;
    });

    const graph = approval.execution.workflow.graphDefinition as unknown as WorkflowGraph;
    const node = graph.nodes.find((n) => n.id === approval.nodeId);
    if (!node) return this.finalizeExecutionStatus(approval.executionId);

    const outgoing = graph.edges.filter((e) => e.sourceNodeId === node.id);

    if (decision === 'APPROVED') {
      await this.prisma.withSystemContext((tx) =>
        tx.workflowExecution.update({
          where: { id: approval.executionId },
          data: { status: WorkflowExecutionStatus.RUNNING },
        }),
      );

      if (node.type === 'APPROVAL') {
        const nextNodes = outgoing
          .filter((e) => e.branch === 'APPROVED' || e.branch === 'NEXT')
          .map((e) => ({ nodeId: e.targetNodeId, approvedAncestor: true }));
        return this.executeFromQueue(approval.executionId, nextNodes, true);
      }
      return this.executeFromQueue(
        approval.executionId,
        [{ nodeId: node.id, approvedAncestor: true }],
        true,
      );
    }

    const rejectedEdges = outgoing.filter((e) => e.branch === 'REJECTED');
    if (rejectedEdges.length > 0) {
      return this.executeFromQueue(
        approval.executionId,
        rejectedEdges.map((e) => ({ nodeId: e.targetNodeId })),
        false,
      );
    }

    return this.prisma.withSystemContext((tx) =>
      tx.workflowExecution.update({
        where: { id: approval.executionId },
        data: {
          status: WorkflowExecutionStatus.CANCELLED,
          completedAt: new Date(),
          errorMessage: dto.reason?.trim() || 'Rejected at workflow approval gate',
        },
        include: { steps: true, approvals: true },
      }),
    );
  }

  async processDueSteps(tenantId?: string, asOfInput?: string) {
    const asOf = asOfInput ? new Date(asOfInput) : new Date();
    const dueSteps = await this.prisma.withSystemContext((tx) =>
      tx.workflowStepExecution.findMany({
        where: {
          ...(tenantId ? { tenantId } : {}),
          status: WorkflowStepStatus.SCHEDULED,
          OR: [{ scheduledFor: { lte: asOf } }, { nextRetryAt: { lte: asOf } }],
        },
        include: { execution: { include: { workflow: true } } },
        orderBy: { scheduledFor: 'asc' },
        take: 50,
      }),
    );

    const resumedExecutionIds: string[] = [];
    for (const step of dueSteps) {
      const exec = step.execution;
      if (exec.status === WorkflowExecutionStatus.CANCELLED) continue;

      if (step.nodeType === WorkflowNodeType.DELAY) {
        const input = (step.inputSnapshot ?? {}) as { nextNodeIds?: string[] };
        await this.prisma.withSystemContext(async (tx) => {
          await tx.workflowStepExecution.update({
            where: { id: step.id },
            data: {
              status: WorkflowStepStatus.COMPLETED,
              completedAt: new Date(),
              outputSnapshot: { resumedAt: new Date().toISOString() } as Prisma.InputJsonValue,
            },
          });
          await tx.workflowExecution.update({
            where: { id: exec.id },
            data: { status: WorkflowExecutionStatus.RUNNING },
          });
        });

        const nextNodes = (input.nextNodeIds ?? []).map((nodeId) => ({ nodeId }));
        await this.executeFromQueue(exec.id, nextNodes, false);
        resumedExecutionIds.push(exec.id);
      } else {
        await this.prisma.withSystemContext((tx) =>
          tx.workflowExecution.update({
            where: { id: exec.id },
            data: { status: WorkflowExecutionStatus.RUNNING },
          }),
        );
        await this.executeFromQueue(exec.id, [{ nodeId: step.nodeId }], false);
        resumedExecutionIds.push(exec.id);
      }
    }

    return {
      processedCount: resumedExecutionIds.length,
      executionIds: resumedExecutionIds,
    };
  }

  async retryExecution(
    tenantId: string,
    executionId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    const exec = await this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const found = await tx.workflowExecution.findFirst({
        where: { id: executionId, tenantId },
        include: { steps: { orderBy: { sequenceNumber: 'asc' } }, workflow: true },
      });
      if (!found) throw new NotFoundException('Workflow execution was not found');
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_EXECUTE, {
        companyId: found.companyId ?? undefined,
        branchId: found.branchId ?? undefined,
      });
      return found;
    });

    const failedOrScheduled = exec.steps.find(
      (s) =>
        s.status === WorkflowStepStatus.FAILED || s.status === WorkflowStepStatus.SCHEDULED,
    );
    if (!failedOrScheduled) {
      throw new BadRequestException('No failed or pending retry step found on this execution');
    }

    await this.prisma.withSystemContext((tx) =>
      tx.workflowExecution.update({
        where: { id: exec.id },
        data: { status: WorkflowExecutionStatus.RUNNING, errorMessage: null },
      }),
    );

    if (failedOrScheduled.nodeType === WorkflowNodeType.DELAY) {
      const input = (failedOrScheduled.inputSnapshot ?? {}) as { nextNodeIds?: string[] };
      await this.prisma.withSystemContext((tx) =>
        tx.workflowStepExecution.update({
          where: { id: failedOrScheduled.id },
          data: { status: WorkflowStepStatus.COMPLETED, completedAt: new Date() },
        }),
      );
      return this.executeFromQueue(
        exec.id,
        (input.nextNodeIds ?? []).map((nodeId) => ({ nodeId })),
        false,
      );
    }

    return this.executeFromQueue(exec.id, [{ nodeId: failedOrScheduled.nodeId }], false);
  }

  async runDueSchedules(tenantId: string, actor: AuthenticatedUser, scope: ResolvedAuthorizationScope) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_EXECUTE, {});

    const now = new Date();
    const bucket = now.toISOString().slice(0, 16);

    const dueSchedules = await this.prisma.withSystemContext((tx) =>
      tx.workflowDefinition.findMany({
        where: {
          tenantId,
          status: WorkflowStatus.ACTIVE,
          triggerType: WorkflowTriggerType.SCHEDULED,
          nextRunAt: { lte: now },
        },
      }),
    );

    const triggeredScheduleRuns = [];
    for (const wf of dueSchedules) {
      const nextAt = computeNextScheduledRun(now, wf.scheduleCron, wf.scheduleIntervalMinutes);
      await this.prisma.withSystemContext((tx) =>
        tx.workflowDefinition.update({
          where: { id: wf.id },
          data: { lastScheduledRunAt: now, nextRunAt: nextAt },
        }),
      );
      const exec = await this.startWorkflowExecution({
        workflow: wf,
        companyId: wf.companyId,
        branchId: wf.branchId,
        triggerType: WorkflowTriggerType.SCHEDULED,
        eventName: 'workflow.scheduled',
        domainEventId: null,
        idempotencyKey: `SCH:${wf.id}:${bucket}`,
        payload: { scheduledAt: now.toISOString(), workflowKey: wf.key },
        isTestRun: wf.testModeEnabled,
        simulateOnly: wf.testModeEnabled,
        triggeredByUserId: actor.userId,
      });
      triggeredScheduleRuns.push(exec);
    }

    // Also sweep real ERP records for SLA events: task.overdue, lead.unassigned, payment.overdue
    const [overdueTasks, unassignedLeads, overdueInvoices] = await this.prisma.withSystemContext(
      (tx) =>
        Promise.all([
          tx.crmTask.findMany({
            where: {
              tenantId,
              dueAt: { lt: now },
              status: { in: [CrmTaskStatus.PENDING, CrmTaskStatus.IN_PROGRESS] },
            },
            take: 25,
          }),
          tx.crmLead.findMany({
            where: {
              tenantId,
              deletedAt: null,
              ownerUserId: null,
              status: { in: [CrmLeadStatus.NEW, CrmLeadStatus.CONTACTED, CrmLeadStatus.QUALIFIED] },
            },
            take: 25,
          }),
          tx.salesInvoice.findMany({
            where: {
              tenantId,
              dueDate: { lt: now },
              balanceAmount: { gt: 0 },
              status: {
                in: [
                  SalesInvoiceStatus.ISSUED,
                  SalesInvoiceStatus.PARTIALLY_PAID,
                ],
              },
            },
            take: 25,
          }),
        ]),
    );

    let slaEventsDispatched = 0;
    for (const t of overdueTasks) {
      await this.dispatchEventInternal({
        tenantId,
        companyId: t.companyId,
        branchId: t.branchId,
        eventName: WORKFLOW_EVENT_KEYS.TASK_OVERDUE,
        domainEventId: null,
        aggregateType: 'CRM_TASK',
        aggregateId: t.id,
        idempotencyKey: `SLA:TASK_OVERDUE:${t.id}`,
        payload: { taskId: t.id, title: t.title, dueAt: t.dueAt, assignedToUserId: t.assignedToUserId },
        triggeredByUserId: null,
      });
      slaEventsDispatched += 1;
    }

    for (const l of unassignedLeads) {
      await this.dispatchEventInternal({
        tenantId,
        companyId: l.companyId,
        branchId: l.branchId,
        eventName: WORKFLOW_EVENT_KEYS.LEAD_UNASSIGNED,
        domainEventId: null,
        aggregateType: 'CRM_LEAD',
        aggregateId: l.id,
        idempotencyKey: `SLA:LEAD_UNASSIGNED:${l.id}`,
        payload: { leadId: l.id, code: l.code, fullName: l.fullName, email: l.email },
        triggeredByUserId: null,
      });
      slaEventsDispatched += 1;
    }

    for (const inv of overdueInvoices) {
      await this.dispatchEventInternal({
        tenantId,
        companyId: inv.companyId,
        branchId: inv.branchId,
        eventName: WORKFLOW_EVENT_KEYS.PAYMENT_OVERDUE,
        domainEventId: null,
        aggregateType: 'SALES_INVOICE',
        aggregateId: inv.id,
        idempotencyKey: `SLA:PAYMENT_OVERDUE:${inv.id}`,
        payload: {
          salesInvoiceId: inv.id,
          invoiceNumber: inv.invoiceNumber,
          balanceAmount: Number(inv.balanceAmount),
          dueDate: inv.dueDate,
        },
        triggeredByUserId: null,
      });
      slaEventsDispatched += 1;
    }

    const dueStepsResult = await this.processDueSteps(tenantId);

    return {
      scheduledWorkflowsTriggered: triggeredScheduleRuns.length,
      slaEventsDispatched,
      delayedStepsProcessed: dueStepsResult.processedCount,
    };
  }

  // ===========================================================================
  // Monitoring Views: Execution History, Approvals Queue & Delivery Logs
  // ===========================================================================

  async listExecutions(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WorkflowScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.WORKFLOW_READ,
      query.companyId,
      query.branchId,
    );
    const effectiveFilter: Prisma.WorkflowExecutionWhereInput = query.companyId
      ? { AND: [locationFilter, { OR: [{ companyId: null }, { companyId: query.companyId }] }] }
      : {};
    const { page, limit, skip } = resolvePaginationParams({
      ...query,
      limit: query.limit ?? 50,
    });
    const where: Prisma.WorkflowExecutionWhereInput = {
      tenantId,
      ...effectiveFilter,
      ...(query.workflowId ? { workflowId: query.workflowId } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.workflowExecution.findMany({
            where,
            skip,
            take: limit,
            include: {
              workflow: { select: { id: true, key: true, name: true, triggerType: true } },
              steps: { orderBy: { sequenceNumber: 'asc' } },
              approvals: true,
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.workflowExecution.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async listApprovals(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WorkflowScopeQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.WORKFLOW_READ,
      query.companyId,
      query.branchId,
    );
    const effectiveFilter: Prisma.WorkflowApprovalRequestWhereInput = query.companyId
      ? { AND: [locationFilter, { OR: [{ companyId: null }, { companyId: query.companyId }] }] }
      : {};
    const { page, limit, skip } = resolvePaginationParams(query);
    const where: Prisma.WorkflowApprovalRequestWhereInput = { tenantId, ...effectiveFilter };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.workflowApprovalRequest.findMany({
            where,
            skip,
            take: limit,
            include: {
              workflow: { select: { id: true, key: true, name: true } },
              decidedBy: { select: { id: true, displayName: true, email: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.workflowApprovalRequest.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async listDeliveryLogs(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WorkflowScopeQueryDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_READ, {
      companyId: query.companyId,
    });
    const { page, limit, skip } = resolvePaginationParams({
      ...query,
      limit: query.limit ?? 60,
    });
    const where: Prisma.CommunicationDeliveryLogWhereInput = {
      tenantId,
      ...(query.companyId ? { OR: [{ companyId: null }, { companyId: query.companyId }] } : {}),
      ...(query.channel ? { channel: query.channel } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.communicationDeliveryLog.findMany({
            where,
            skip,
            take: limit,
            include: {
              template: { select: { id: true, key: true, name: true, whatsappApprovalStatus: true } },
            },
            orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          }),
          tx.communicationDeliveryLog.count({ where }),
        ]);

        return buildPaginatedResponse(items, total, page, limit);
      },
    );
  }

  async getMonitoringStats(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WorkflowScopeQueryDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WORKFLOW_READ, {
      companyId: query.companyId,
    });

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [workflows, executions, approvals, deliveries] = await Promise.all([
          tx.workflowDefinition.findMany({ where: { tenantId } }),
          tx.workflowExecution.findMany({ where: { tenantId } }),
          tx.workflowApprovalRequest.findMany({ where: { tenantId } }),
          tx.communicationDeliveryLog.findMany({ where: { tenantId } }),
        ]);

        const completedRuns = executions.filter(
          (e) => e.status === WorkflowExecutionStatus.COMPLETED && e.durationMs != null,
        );
        const avgDurationMs =
          completedRuns.length > 0
            ? Math.round(
                completedRuns.reduce((sum, e) => sum + (e.durationMs ?? 0), 0) /
                  completedRuns.length,
              )
            : 0;

        return {
          totalWorkflows: workflows.length,
          activeWorkflows: workflows.filter((w) => w.status === WorkflowStatus.ACTIVE).length,
          totalExecutions: executions.length,
          completedExecutions: executions.filter(
            (e) => e.status === WorkflowExecutionStatus.COMPLETED,
          ).length,
          failedExecutions: executions.filter((e) => e.status === WorkflowExecutionStatus.FAILED)
            .length,
          waitingApprovalExecutions: executions.filter(
            (e) => e.status === WorkflowExecutionStatus.WAITING_APPROVAL,
          ).length,
          waitingDelayExecutions: executions.filter(
            (e) => e.status === WorkflowExecutionStatus.WAITING_DELAY,
          ).length,
          testExecutions: executions.filter((e) => e.isTestRun).length,
          pendingApprovals: approvals.filter((a) => a.status === WorkflowApprovalStatus.PENDING)
            .length,
          deliveriesSent: deliveries.filter((d) => d.status === 'SENT').length,
          deliveriesBlocked: deliveries.filter((d) => d.status === 'BLOCKED').length,
          deliveriesFailed: deliveries.filter((d) => d.status === 'FAILED').length,
          avgDurationMs,
        };
      },
    );
  }
}
