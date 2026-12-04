import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  AuditOutcome,
  CrmActivityType,
  CrmLeadStatus,
  CrmPartyKind,
  CrmPartyStatus,
  CrmPartyType,
  CrmStageType,
  CrmTaskPriority,
  CrmTaskStatus,
  CrmTaskType,
  Prisma,
} from '@prisma/client';
import { PERMISSION_KEYS, WORKFLOW_EVENT_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { DomainEventsService } from '../../domain-events/domain-events.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  AssignCrmLeadDto,
  CheckDuplicatesDto,
  ConvertLeadDto,
  CreateCrmLeadDto,
  CrmLeadQueryDto,
  ImportCrmLeadsDto,
  ImportLeadRowDto,
  MarkLeadLostDto,
  MoveLeadStageDto,
  UpdateCrmLeadDto,
} from '../dto/crm-lead.dto';
import {
  generateRecordCode,
  normalizeEmail,
  normalizePhone,
  parseCsvToObjects,
} from '../utils/normalization';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  assertTenantMemberUser,
  buildScopedLocationFilter,
} from '../utils/scope-helper';
import { CrmDefaultsService } from './crm-defaults.service';

@Injectable()
export class CrmLeadsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly defaultsService: CrmDefaultsService,
    private readonly auditService: AuditService,
    @Optional()
    private readonly domainEventsService?: DomainEventsService,
  ) {}

  async checkDuplicates(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CheckDuplicatesDto,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_READ, {
      companyId: dto.companyId,
    });

    const normEmail = normalizeEmail(dto.email);
    const normPhone = normalizePhone(dto.phone);

    if (!normEmail && !normPhone && !dto.fullName?.trim()) {
      return {
        hasDuplicates: false,
        duplicateLeads: [],
        duplicateParties: [],
      };
    }

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        const leadOr: Prisma.CrmLeadWhereInput[] = [];
        if (normEmail) leadOr.push({ normalizedEmail: normEmail });
        if (normPhone) leadOr.push({ normalizedPhone: normPhone });
        if (dto.fullName?.trim()) {
          leadOr.push({
            AND: [
              { fullName: { equals: dto.fullName.trim(), mode: 'insensitive' } },
              ...(dto.companyName?.trim()
                ? [{ companyName: { equals: dto.companyName.trim(), mode: 'insensitive' as const } }]
                : []),
            ],
          });
        }

        const partyOr: Prisma.CrmPartyWhereInput[] = [];
        if (normEmail) partyOr.push({ normalizedEmail: normEmail });
        if (normPhone) partyOr.push({ normalizedPhone: normPhone });

        const [duplicateLeads, duplicateParties] = await Promise.all([
          leadOr.length > 0
            ? tx.crmLead.findMany({
                where: {
                  tenantId,
                  companyId: dto.companyId,
                  deletedAt: null,
                  OR: leadOr,
                },
                select: {
                  id: true,
                  code: true,
                  title: true,
                  fullName: true,
                  companyName: true,
                  email: true,
                  phone: true,
                  status: true,
                  ownerUserId: true,
                },
                take: 10,
              })
            : Promise.resolve([]),
          partyOr.length > 0
            ? tx.crmParty.findMany({
                where: {
                  tenantId,
                  companyId: dto.companyId,
                  deletedAt: null,
                  OR: partyOr,
                },
                select: {
                  id: true,
                  code: true,
                  name: true,
                  partyType: true,
                  email: true,
                  phone: true,
                },
                take: 10,
              })
            : Promise.resolve([]),
        ]);

        return {
          hasDuplicates: duplicateLeads.length > 0 || duplicateParties.length > 0,
          duplicateLeads,
          duplicateParties,
        };
      },
    );
  }

  async listLeads(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CrmLeadQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_LEAD_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.CrmLeadWhereInput = {
      tenantId,
      deletedAt: null,
      ...locationFilter,
      ...(query.pipelineId ? { pipelineId: query.pipelineId } : {}),
      ...(query.stageId ? { stageId: query.stageId } : {}),
      ...(query.sourceId ? { sourceId: query.sourceId } : {}),
      ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { title: { contains: query.search, mode: 'insensitive' } },
              { fullName: { contains: query.search, mode: 'insensitive' } },
              { companyName: { contains: query.search, mode: 'insensitive' } },
              { email: { contains: query.search, mode: 'insensitive' } },
              { phone: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        await this.defaultsService.ensureTenantDefaults(tx, tenantId);

        const [items, total] = await Promise.all([
          tx.crmLead.findMany({
            where,
            skip,
            take: limit,
            orderBy: { createdAt: 'desc' },
            include: {
              pipeline: { select: { id: true, key: true, name: true } },
              stage: { select: { id: true, key: true, name: true, stageType: true, color: true, probability: true } },
              source: { select: { id: true, key: true, name: true, channel: true } },
              lostReason: { select: { id: true, key: true, name: true } },
              owner: { select: { id: true, displayName: true, email: true } },
              convertedParty: { select: { id: true, code: true, name: true, partyType: true } },
              _count: {
                select: {
                  activities: true,
                  tasks: true,
                  notes: true,
                  attachments: true,
                },
              },
            },
          }),
          tx.crmLead.count({ where }),
        ]);

        return {
          items,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.max(1, Math.ceil(total / limit)),
          },
        };
      },
    );
  }

  async getKanbanBoard(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CrmLeadQueryDto,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_LEAD_READ,
      query.companyId,
      query.branchId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const { defaultPipeline } = await this.defaultsService.ensureTenantDefaults(tx, tenantId);

        const pipeline = query.pipelineId
          ? await tx.crmPipeline.findFirst({
              where: { id: query.pipelineId, tenantId, isActive: true },
              include: { stages: { orderBy: { sortOrder: 'asc' } } },
            })
          : defaultPipeline;

        if (!pipeline) {
          throw new NotFoundException('Requested CRM pipeline was not found');
        }

        const leads = await tx.crmLead.findMany({
          where: {
            tenantId,
            pipelineId: pipeline.id,
            deletedAt: null,
            ...locationFilter,
            ...(query.sourceId ? { sourceId: query.sourceId } : {}),
            ...(query.ownerUserId ? { ownerUserId: query.ownerUserId } : {}),
            ...(query.search
              ? {
                  OR: [
                    { code: { contains: query.search, mode: 'insensitive' } },
                    { title: { contains: query.search, mode: 'insensitive' } },
                    { fullName: { contains: query.search, mode: 'insensitive' } },
                    { companyName: { contains: query.search, mode: 'insensitive' } },
                  ],
                }
              : {}),
          },
          orderBy: [{ updatedAt: 'desc' }],
          include: {
            source: { select: { id: true, key: true, name: true } },
            lostReason: { select: { id: true, key: true, name: true } },
            owner: { select: { id: true, displayName: true, email: true } },
            _count: { select: { tasks: true, notes: true, activities: true } },
          },
        });

        const columns = pipeline.stages.map((stage) => {
          const stageLeads = leads.filter((lead) => lead.stageId === stage.id);
          const totalExpectedValue = stageLeads.reduce(
            (sum, lead) => sum + Number(lead.expectedValue ?? 0),
            0,
          );
          return {
            stage,
            count: stageLeads.length,
            totalExpectedValue: Number(totalExpectedValue.toFixed(2)),
            leads: stageLeads,
          };
        });

        return {
          pipeline,
          totalLeads: leads.length,
          columns,
        };
      },
    );
  }

  async findOne(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
        include: {
          pipeline: { include: { stages: { orderBy: { sortOrder: 'asc' } } } },
          stage: true,
          source: true,
          lostReason: true,
          owner: { select: { id: true, displayName: true, email: true } },
          assignedBy: { select: { id: true, displayName: true, email: true } },
          convertedBy: { select: { id: true, displayName: true, email: true } },
          convertedParty: true,
          importBatch: { select: { id: true, fileName: true, createdAt: true } },
          activities: {
            orderBy: { occurredAt: 'desc' },
            take: 50,
            include: {
              createdBy: { select: { id: true, displayName: true, email: true } },
            },
          },
          tasks: {
            orderBy: { dueAt: 'asc' },
            include: {
              assignedTo: { select: { id: true, displayName: true, email: true } },
            },
          },
          notes: {
            orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
            include: {
              author: { select: { id: true, displayName: true, email: true } },
            },
          },
          attachments: {
            orderBy: { createdAt: 'desc' },
            select: {
              id: true,
              fileName: true,
              mimeType: true,
              sizeBytes: true,
              checksumSha256: true,
              createdAt: true,
              uploadedByUserId: true,
              uploadedBy: { select: { id: true, displayName: true, email: true } },
            },
          },
        },
      });

      if (!lead) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_READ, lead);
      return lead;
    });
  }

  async createLead(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmLeadDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_CREATE, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    if (dto.ownerUserId && dto.ownerUserId !== actor.userId) {
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_ASSIGN, {
        companyId: dto.companyId,
        branchId: dto.branchId,
      });
    }

    const normEmail = normalizeEmail(dto.email);
    const normPhone = normalizePhone(dto.phone);

    const txOutcome = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const { defaultPipeline } = await this.defaultsService.ensureTenantDefaults(tx, tenantId);

        const pipeline = dto.pipelineId
          ? await tx.crmPipeline.findFirst({
              where: {
                id: dto.pipelineId,
                tenantId,
                isActive: true,
                OR: [{ companyId: null }, { companyId: dto.companyId }],
              },
              include: { stages: { orderBy: { sortOrder: 'asc' } } },
            })
          : defaultPipeline;

        if (!pipeline || pipeline.stages.length === 0) {
          throw new BadRequestException('Selected sales pipeline is invalid or has no stages');
        }

        const stage = dto.stageId
          ? pipeline.stages.find((s) => s.id === dto.stageId)
          : pipeline.stages[0];

        if (!stage) {
          throw new BadRequestException('Selected pipeline stage does not belong to pipeline');
        }

        if (dto.sourceId) {
          const source = await tx.crmLeadSource.findFirst({
            where: { id: dto.sourceId, tenantId, isActive: true },
            select: { id: true },
          });
          if (!source) {
            throw new BadRequestException('Selected lead source was not found in this tenant');
          }
        }

        const ownerUserId = dto.ownerUserId ?? actor.userId;
        await assertTenantMemberUser(tx, tenantId, ownerUserId);

        let duplicateMatch: { id: string; code: string; fullName: string } | null = null;
        if (normEmail || normPhone) {
          duplicateMatch = await tx.crmLead.findFirst({
            where: {
              tenantId,
              companyId: dto.companyId,
              deletedAt: null,
              OR: [
                ...(normEmail ? [{ normalizedEmail: normEmail }] : []),
                ...(normPhone ? [{ normalizedPhone: normPhone }] : []),
              ],
            },
            select: { id: true, code: true, fullName: true },
          });
        }

        const strategy = dto.duplicateHandling ?? 'REJECT';
        if (duplicateMatch) {
          if (strategy === 'REJECT') {
            throw new ConflictException(
              `Duplicate lead detected (${duplicateMatch.code}: ${duplicateMatch.fullName})`,
            );
          }
          if (strategy === 'SKIP') {
            await this.auditService.record(
              {
                tenantId,
                companyId: dto.companyId,
                branchId: dto.branchId ?? null,
                actorUserId: actor.userId,
                actorSessionId: actor.sessionId,
                action: 'CRM_LEAD_DUPLICATE_SKIPPED',
                resourceType: 'crm_lead',
                resourceId: duplicateMatch.id,
                outcome: AuditOutcome.SUCCESS,
                ipAddress: meta.ipAddress,
                userAgent: meta.userAgent,
                requestId: meta.requestId,
                metadata: { duplicateCode: duplicateMatch.code, email: normEmail, phone: normPhone },
              },
              tx,
            );
            return { response: { skipped: true, duplicateOf: duplicateMatch, lead: null }, event: null };
          }
        }

        const initialStatus =
          stage.stageType === CrmStageType.QUALIFIED
            ? CrmLeadStatus.QUALIFIED
            : stage.stageType === CrmStageType.LOST
              ? CrmLeadStatus.LOST
              : CrmLeadStatus.NEW;

        const lead = await tx.crmLead.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            code: generateRecordCode('LD'),
            title: dto.title.trim(),
            fullName: dto.fullName.trim(),
            companyName: dto.companyName?.trim() ?? null,
            email: dto.email?.trim() ?? null,
            normalizedEmail: normEmail,
            phone: dto.phone?.trim() ?? null,
            normalizedPhone: normPhone,
            sourceId: dto.sourceId ?? null,
            pipelineId: pipeline.id,
            stageId: stage.id,
            ownerUserId,
            assignedByUserId: actor.userId,
            assignedAt: new Date(),
            status: initialStatus,
            qualificationScore: dto.qualificationScore ?? stage.probability,
            expectedValue: dto.expectedValue ?? 0,
            currency: dto.currency ?? 'USD',
            expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null,
            nextFollowUpAt: dto.nextFollowUpAt ? new Date(dto.nextFollowUpAt) : null,
            isDuplicateFlagged: Boolean(duplicateMatch && strategy === 'FLAG'),
            duplicateOfLeadId: duplicateMatch && strategy === 'FLAG' ? duplicateMatch.id : null,
            tags: dto.tags ?? [],
            customFields: (dto.customFields ?? {}) as Prisma.InputJsonValue,
          },
          include: {
            stage: true,
            pipeline: { select: { id: true, key: true, name: true } },
            source: true,
            owner: { select: { id: true, displayName: true, email: true } },
          },
        });

        await tx.crmActivity.create({
          data: {
            tenantId,
            companyId: lead.companyId,
            branchId: lead.branchId,
            leadId: lead.id,
            activityType: CrmActivityType.NOTE,
            subject: `Lead ${lead.code} created in stage ${stage.name}`,
            createdByUserId: actor.userId,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: lead.companyId,
            branchId: lead.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_LEAD_CREATED',
            resourceType: 'crm_lead',
            resourceId: lead.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              code: lead.code,
              pipelineId: pipeline.id,
              stageKey: stage.key,
              isDuplicateFlagged: lead.isDuplicateFlagged,
            },
          },
          tx,
        );

        const domainEvent = this.domainEventsService
          ? await this.domainEventsService.recordInTransaction(tx, {
              tenantId,
              companyId: lead.companyId,
              branchId: lead.branchId,
              aggregateType: 'CRM_LEAD',
              aggregateId: lead.id,
              eventName: WORKFLOW_EVENT_KEYS.LEAD_CREATED,
              correlationId: meta.requestId,
              idempotencyKey: `EVT:LEAD:${lead.id}`,
              payload: {
                leadId: lead.id,
                code: lead.code,
                title: lead.title,
                fullName: lead.fullName,
                email: lead.email,
                phone: lead.phone,
                companyName: lead.companyName,
                expectedValue: Number(lead.expectedValue),
                currency: lead.currency,
                ownerUserId: lead.ownerUserId,
              },
            })
          : null;

        return { response: lead, event: domainEvent };
      },
    );

    if (txOutcome.event && this.domainEventsService) {
      await this.domainEventsService.dispatchCommittedEvent(txOutcome.event);
    }

    return txOutcome.response;
  }

  async updateLead(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
    dto: UpdateCrmLeadDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_UPDATE, existing);

      if (dto.branchId !== undefined && dto.branchId !== existing.branchId) {
        await assertCompanyAndBranchBelongToTenant(
          tx,
          tenantId,
          existing.companyId,
          dto.branchId ?? undefined,
        );
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_UPDATE, {
          companyId: existing.companyId,
          branchId: dto.branchId,
        });
      }

      if (dto.ownerUserId && dto.ownerUserId !== existing.ownerUserId) {
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_ASSIGN, existing);
        await assertTenantMemberUser(tx, tenantId, dto.ownerUserId);
      }

      if (dto.sourceId) {
        const source = await tx.crmLeadSource.findFirst({
          where: { id: dto.sourceId, tenantId },
          select: { id: true },
        });
        if (!source) {
          throw new BadRequestException('Selected lead source was not found');
        }
      }

      const normEmail =
        dto.email !== undefined ? normalizeEmail(dto.email) : existing.normalizedEmail;
      const normPhone =
        dto.phone !== undefined ? normalizePhone(dto.phone) : existing.normalizedPhone;

      const updated = await tx.crmLead.update({
        where: { id: leadId },
        data: {
          ...(dto.branchId !== undefined ? { branchId: dto.branchId } : {}),
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.fullName !== undefined ? { fullName: dto.fullName.trim() } : {}),
          ...(dto.companyName !== undefined ? { companyName: dto.companyName?.trim() ?? null } : {}),
          ...(dto.email !== undefined ? { email: dto.email?.trim() ?? null, normalizedEmail: normEmail } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone?.trim() ?? null, normalizedPhone: normPhone } : {}),
          ...(dto.sourceId !== undefined ? { sourceId: dto.sourceId } : {}),
          ...(dto.ownerUserId !== undefined
            ? {
                ownerUserId: dto.ownerUserId,
                assignedByUserId: actor.userId,
                assignedAt: new Date(),
              }
            : {}),
          ...(dto.qualificationScore !== undefined ? { qualificationScore: dto.qualificationScore } : {}),
          ...(dto.expectedValue !== undefined ? { expectedValue: dto.expectedValue } : {}),
          ...(dto.currency !== undefined ? { currency: dto.currency } : {}),
          ...(dto.expectedCloseDate !== undefined
            ? { expectedCloseDate: dto.expectedCloseDate ? new Date(dto.expectedCloseDate) : null }
            : {}),
          ...(dto.nextFollowUpAt !== undefined
            ? { nextFollowUpAt: dto.nextFollowUpAt ? new Date(dto.nextFollowUpAt) : null }
            : {}),
          ...(dto.tags !== undefined ? { tags: dto.tags } : {}),
          ...(dto.customFields !== undefined
            ? { customFields: dto.customFields as Prisma.InputJsonValue }
            : {}),
        },
        include: {
          stage: true,
          pipeline: { select: { id: true, key: true, name: true } },
          source: true,
          owner: { select: { id: true, displayName: true, email: true } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          branchId: updated.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_UPDATED',
          resourceType: 'crm_lead',
          resourceId: updated.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return updated;
    });
  }

  async assignLead(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
    dto: AssignCrmLeadDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
      });
      if (!lead) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_ASSIGN, lead);
      await assertTenantMemberUser(tx, tenantId, dto.ownerUserId);

      const assignee = await tx.user.findUnique({
        where: { id: dto.ownerUserId },
        select: { id: true, displayName: true, email: true },
      });
      if (!assignee) {
        throw new NotFoundException('Assignee user was not found');
      }

      const updated = await tx.crmLead.update({
        where: { id: leadId },
        data: {
          ownerUserId: dto.ownerUserId,
          assignedByUserId: actor.userId,
          assignedAt: new Date(),
        },
        include: {
          stage: true,
          owner: { select: { id: true, displayName: true, email: true } },
        },
      });

      await tx.crmActivity.create({
        data: {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          leadId: lead.id,
          activityType: CrmActivityType.ASSIGNMENT,
          subject: `Assigned to ${assignee.displayName}`,
          body: `Lead ownership transferred by ${actor.displayName}`,
          createdByUserId: actor.userId,
          metadata: {
            previousOwnerUserId: lead.ownerUserId,
            newOwnerUserId: dto.ownerUserId,
          },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_ASSIGNED',
          resourceType: 'crm_lead',
          resourceId: lead.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            previousOwnerUserId: lead.ownerUserId,
            newOwnerUserId: dto.ownerUserId,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async moveLeadStage(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
    dto: MoveLeadStageDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
        include: { stage: true },
      });
      if (!lead) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_UPDATE, lead);

      if (lead.status === CrmLeadStatus.CONVERTED) {
        throw new BadRequestException(
          'Converted leads cannot change pipeline stage; manage the customer or supplier record instead',
        );
      }

      const targetStage = await tx.crmPipelineStage.findFirst({
        where: { id: dto.stageId, tenantId, pipelineId: lead.pipelineId },
      });
      if (!targetStage) {
        throw new BadRequestException('Target stage does not belong to this lead pipeline');
      }

      if (targetStage.stageType === CrmStageType.WON) {
        throw new BadRequestException(
          'Use the lead conversion endpoint to convert and mark a lead as Won',
        );
      }

      let lostReasonId: string | null = null;
      let lostNotes: string | null = null;
      let lostAt: Date | null = null;
      let nextStatus: CrmLeadStatus;

      if (targetStage.stageType === CrmStageType.LOST) {
        if (!dto.lostReasonId) {
          throw new BadRequestException('lostReasonId is required when moving a lead to a Lost stage');
        }
        const reason = await tx.crmLostReason.findFirst({
          where: { id: dto.lostReasonId, tenantId, isActive: true },
          select: { id: true },
        });
        if (!reason) {
          throw new BadRequestException('Selected lost reason was not found');
        }
        lostReasonId = reason.id;
        lostNotes = dto.lostNotes?.trim() ?? null;
        lostAt = new Date();
        nextStatus = CrmLeadStatus.LOST;
      } else if (targetStage.stageType === CrmStageType.QUALIFIED) {
        nextStatus = CrmLeadStatus.QUALIFIED;
      } else {
        nextStatus = targetStage.sortOrder === 1 ? CrmLeadStatus.NEW : CrmLeadStatus.CONTACTED;
      }

      const updated = await tx.crmLead.update({
        where: { id: leadId },
        data: {
          stageId: targetStage.id,
          status: nextStatus,
          lostReasonId,
          lostNotes,
          lostAt,
        },
        include: {
          stage: true,
          lostReason: true,
          owner: { select: { id: true, displayName: true, email: true } },
        },
      });

      await tx.crmActivity.create({
        data: {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          leadId: lead.id,
          activityType: CrmActivityType.STAGE_CHANGE,
          subject: `Stage moved from ${lead.stage.name} to ${targetStage.name}`,
          body: lostNotes ?? undefined,
          createdByUserId: actor.userId,
          metadata: {
            fromStageId: lead.stageId,
            fromStageKey: lead.stage.key,
            toStageId: targetStage.id,
            toStageKey: targetStage.key,
            nextStatus,
          },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_STAGE_CHANGED',
          resourceType: 'crm_lead',
          resourceId: lead.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            fromStageKey: lead.stage.key,
            toStageKey: targetStage.key,
            nextStatus,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async markLeadLost(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
    dto: MarkLeadLostDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
        include: { stage: true },
      });
      if (!lead) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_UPDATE, lead);

      if (lead.status === CrmLeadStatus.CONVERTED) {
        throw new BadRequestException('Already converted leads cannot be marked as lost');
      }

      const reason = await tx.crmLostReason.findFirst({
        where: { id: dto.lostReasonId, tenantId, isActive: true },
      });
      if (!reason) {
        throw new BadRequestException('Selected lost reason was not found');
      }

      const lostStage = await tx.crmPipelineStage.findFirst({
        where: { tenantId, pipelineId: lead.pipelineId, stageType: CrmStageType.LOST },
        orderBy: { sortOrder: 'asc' },
      });

      const updated = await tx.crmLead.update({
        where: { id: leadId },
        data: {
          ...(lostStage ? { stageId: lostStage.id } : {}),
          status: CrmLeadStatus.LOST,
          lostReasonId: reason.id,
          lostNotes: dto.lostNotes?.trim() ?? null,
          lostAt: new Date(),
        },
        include: {
          stage: true,
          lostReason: true,
          owner: { select: { id: true, displayName: true, email: true } },
        },
      });

      await tx.crmActivity.create({
        data: {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          leadId: lead.id,
          activityType: CrmActivityType.STAGE_CHANGE,
          subject: `Lead marked Lost (${reason.name})`,
          body: dto.lostNotes?.trim() ?? undefined,
          createdByUserId: actor.userId,
          metadata: { lostReasonId: reason.id, lostReasonKey: reason.key },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_LOST',
          resourceType: 'crm_lead',
          resourceId: lead.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { lostReasonKey: reason.key },
        },
        tx,
      );

      return updated;
    });
  }

  async convertLead(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
    dto: ConvertLeadDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
        include: { stage: true },
      });
      if (!lead) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_CONVERT, lead);

      if (lead.status === CrmLeadStatus.CONVERTED || lead.convertedPartyId) {
        throw new ConflictException('Lead has already been converted');
      }

      // Atomically claim conversion lock on the lead before creating customer/supplier party
      const conversionClaim = await tx.crmLead.updateMany({
        where: {
          id: lead.id,
          status: { not: CrmLeadStatus.CONVERTED },
          convertedPartyId: null,
        },
        data: { status: CrmLeadStatus.CONVERTED },
      });
      if (conversionClaim.count === 0) {
        throw new ConflictException('Lead has already been converted');
      }

      if (!dto.existingPartyId) {
        if (!this.rbacService.hasPermissions(scope, [PERMISSION_KEYS.CRM_PARTY_CREATE], {
          companyId: lead.companyId,
          branchId: lead.branchId ?? undefined,
        })) {
          throw new ForbiddenException('Missing crm:party:create permission to create converted record');
        }
      }

      let party;
      if (dto.existingPartyId) {
        party = await tx.crmParty.findFirst({
          where: {
            id: dto.existingPartyId,
            tenantId,
            companyId: lead.companyId,
            deletedAt: null,
          },
        });
        if (!party) {
          throw new NotFoundException('Target customer/supplier record was not found in this company');
        }
      } else {
        const partyType = dto.partyType ?? CrmPartyType.CUSTOMER;
        const codePrefix = partyType === CrmPartyType.SUPPLIER ? 'SUP' : 'CUST';
        party = await tx.crmParty.create({
          data: {
            tenantId,
            companyId: lead.companyId,
            branchId: lead.branchId,
            code: generateRecordCode(codePrefix),
            partyType,
            kind: lead.companyName ? CrmPartyKind.ORGANIZATION : CrmPartyKind.INDIVIDUAL,
            name: dto.partyName?.trim() || lead.companyName || lead.fullName,
            email: lead.email,
            normalizedEmail: lead.normalizedEmail,
            phone: lead.phone,
            normalizedPhone: lead.normalizedPhone,
            currency: lead.currency,
            ownerUserId: lead.ownerUserId ?? actor.userId,
            status: CrmPartyStatus.ACTIVE,
            tags: lead.tags,
            convertedFromLeadId: lead.id,
          },
        });
      }

      const wonStage = await tx.crmPipelineStage.findFirst({
        where: { tenantId, pipelineId: lead.pipelineId, stageType: CrmStageType.WON },
        orderBy: { sortOrder: 'desc' },
      });

      const convertedLead = await tx.crmLead.update({
        where: { id: lead.id },
        data: {
          ...(wonStage ? { stageId: wonStage.id } : {}),
          status: CrmLeadStatus.CONVERTED,
          convertedPartyId: party.id,
          convertedAt: new Date(),
          convertedByUserId: actor.userId,
          lostReasonId: null,
          lostNotes: null,
          lostAt: null,
        },
        include: {
          stage: true,
          convertedParty: true,
          owner: { select: { id: true, displayName: true, email: true } },
        },
      });

      if (dto.createOnboardingFollowUp) {
        const dueAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
        await tx.crmTask.create({
          data: {
            tenantId,
            companyId: lead.companyId,
            branchId: lead.branchId,
            leadId: lead.id,
            partyId: party.id,
            title: `Onboarding follow-up: ${party.name}`,
            taskType: CrmTaskType.FOLLOW_UP,
            priority: CrmTaskPriority.HIGH,
            status: CrmTaskStatus.PENDING,
            dueAt,
            assignedToUserId: lead.ownerUserId ?? actor.userId,
            createdByUserId: actor.userId,
          },
        });
      }

      await tx.crmActivity.create({
        data: {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          leadId: lead.id,
          partyId: party.id,
          activityType: CrmActivityType.CONVERSION,
          subject: `Lead ${lead.code} converted to ${party.partyType} (${party.code})`,
          createdByUserId: actor.userId,
          metadata: {
            partyId: party.id,
            partyCode: party.code,
            partyType: party.partyType,
          },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_CONVERTED',
          resourceType: 'crm_lead',
          resourceId: lead.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            partyId: party.id,
            partyCode: party.code,
            partyType: party.partyType,
          },
        },
        tx,
      );

      return { lead: convertedLead, party };
    });
  }

  async importLeads(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ImportCrmLeadsDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_IMPORT, {
      companyId: dto.companyId,
      branchId: dto.branchId,
    });

    const parsedRows: Array<Partial<ImportLeadRowDto>> = [];
    if (dto.rows && dto.rows.length > 0) {
      parsedRows.push(...dto.rows);
    } else if (dto.csvContent?.trim()) {
      const csvObjects = parseCsvToObjects(dto.csvContent);
      for (const obj of csvObjects) {
        parsedRows.push({
          title: obj.title || obj.Title || obj.subject || '',
          fullName: obj.fullName || obj.full_name || obj.name || obj.Name || '',
          companyName: obj.companyName || obj.company_name || obj.company || undefined,
          email: obj.email || obj.Email || undefined,
          phone: obj.phone || obj.Phone || undefined,
          sourceKey: obj.sourceKey || obj.source_key || obj.source || undefined,
          expectedValue: obj.expectedValue
            ? Number(obj.expectedValue)
            : obj.expected_value
              ? Number(obj.expected_value)
              : undefined,
        });
      }
    }

    if (parsedRows.length === 0) {
      throw new BadRequestException('Provide at least one lead row or valid CSV payload with headers');
    }
    if (parsedRows.length > 1000) {
      throw new BadRequestException('Bulk import supports up to 1000 rows per batch');
    }

    const duplicateStrategy = dto.duplicateStrategy ?? 'SKIP';

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const { defaultPipeline } = await this.defaultsService.ensureTenantDefaults(tx, tenantId);

        const pipeline = dto.pipelineId
          ? await tx.crmPipeline.findFirst({
              where: { id: dto.pipelineId, tenantId, isActive: true },
              include: { stages: { orderBy: { sortOrder: 'asc' } } },
            })
          : defaultPipeline;

        if (!pipeline || pipeline.stages.length === 0) {
          throw new BadRequestException('Target sales pipeline is invalid or has no stages');
        }

        const firstStage = pipeline.stages[0]!;
        const sources = await tx.crmLeadSource.findMany({
          where: { tenantId, isActive: true },
        });
        const sourceByKey = new Map<string, string>();
        for (const src of sources) {
          sourceByKey.set(src.key.toUpperCase(), src.id);
          sourceByKey.set(src.name.toUpperCase(), src.id);
        }
        const defaultImportSourceId = sourceByKey.get('IMPORT') ?? null;

        const batch = await tx.crmImportBatch.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            uploadedByUserId: actor.userId,
            fileName: dto.fileName?.trim() || 'manual-import.csv',
            duplicateStrategy,
            totalRows: parsedRows.length,
          },
        });

        let createdCount = 0;
        let skippedCount = 0;
        let flaggedCount = 0;
        let errorCount = 0;
        const errors: Array<{ row: number; message: string }> = [];
        const createdLeadIds: string[] = [];

        for (let idx = 0; idx < parsedRows.length; idx++) {
          const row = parsedRows[idx]!;
          const title = row.title?.trim();
          const fullName = row.fullName?.trim();

          if (!title || title.length < 2 || !fullName || fullName.length < 2) {
            errorCount++;
            errors.push({ row: idx + 1, message: 'Both title and fullName (min 2 chars) are required' });
            continue;
          }

          const normEmail = normalizeEmail(row.email);
          const normPhone = normalizePhone(row.phone);

          let duplicateLead: { id: string } | null = null;
          if (normEmail || normPhone) {
            duplicateLead = await tx.crmLead.findFirst({
              where: {
                tenantId,
                companyId: dto.companyId,
                deletedAt: null,
                OR: [
                  ...(normEmail ? [{ normalizedEmail: normEmail }] : []),
                  ...(normPhone ? [{ normalizedPhone: normPhone }] : []),
                ],
              },
              select: { id: true },
            });
          }

          if (duplicateLead && duplicateStrategy === 'SKIP') {
            skippedCount++;
            continue;
          }

          const resolvedSourceId = row.sourceKey
            ? sourceByKey.get(row.sourceKey.trim().toUpperCase()) ?? defaultImportSourceId
            : defaultImportSourceId;

          const numericValue =
            typeof row.expectedValue === 'number' && Number.isFinite(row.expectedValue) && row.expectedValue >= 0
              ? row.expectedValue
              : 0;

          const isDuplicateFlagged = Boolean(duplicateLead && duplicateStrategy === 'FLAG');
          if (isDuplicateFlagged) {
            flaggedCount++;
          }

          const created = await tx.crmLead.create({
            data: {
              tenantId,
              companyId: dto.companyId,
              branchId: dto.branchId ?? null,
              code: generateRecordCode('LD'),
              title: title.slice(0, 160),
              fullName: fullName.slice(0, 120),
              companyName: row.companyName?.trim()?.slice(0, 160) ?? null,
              email: row.email?.trim() ?? null,
              normalizedEmail: normEmail,
              phone: row.phone?.trim() ?? null,
              normalizedPhone: normPhone,
              sourceId: resolvedSourceId,
              pipelineId: pipeline.id,
              stageId: firstStage.id,
              ownerUserId: actor.userId,
              assignedByUserId: actor.userId,
              assignedAt: new Date(),
              status: CrmLeadStatus.NEW,
              qualificationScore: firstStage.probability,
              expectedValue: numericValue,
              currency: 'USD',
              isDuplicateFlagged,
              duplicateOfLeadId: duplicateLead?.id ?? null,
              importBatchId: batch.id,
            },
          });

          createdCount++;
          createdLeadIds.push(created.id);
        }

        const updatedBatch = await tx.crmImportBatch.update({
          where: { id: batch.id },
          data: {
            createdCount,
            skippedCount,
            flaggedCount,
            errorCount,
            errorsJson: errors as Prisma.InputJsonValue,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_LEADS_IMPORTED',
            resourceType: 'crm_import_batch',
            resourceId: batch.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              fileName: updatedBatch.fileName,
              totalRows: updatedBatch.totalRows,
              createdCount,
              skippedCount,
              flaggedCount,
              errorCount,
            },
          },
          tx,
        );

        return {
          batch: updatedBatch,
          createdLeadIds,
        };
      },
    );
  }

  async deleteLead(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    leadId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, deletedAt: null },
      });
      if (!lead) {
        throw new NotFoundException('Lead record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_LEAD_DELETE, lead);

      await tx.crmLead.update({
        where: { id: leadId },
        data: { deletedAt: new Date() },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: lead.companyId,
          branchId: lead.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_DELETED',
          resourceType: 'crm_lead',
          resourceId: lead.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { code: lead.code },
        },
        tx,
      );

      return { deleted: true, id: lead.id };
    });
  }
}
