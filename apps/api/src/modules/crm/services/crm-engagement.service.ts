import crypto from 'node:crypto';
import {
  BadRequestException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common';
import {
  AuditOutcome,
  CrmActivityType,
  CrmLeadStatus,
  CrmTaskPriority,
  CrmTaskStatus,
  CrmTaskType,
  Prisma,
} from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateCrmActivityDto,
  CreateCrmAttachmentDto,
  CreateCrmNoteDto,
  CreateCrmTaskDto,
  CrmActivityQueryDto,
  CrmTaskQueryDto,
  UpdateCrmTaskDto,
} from '../dto/crm-engagement.dto';
import { sanitizeFileName } from '../utils/normalization';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  assertTenantMemberUser,
  buildScopedLocationFilter,
} from '../utils/scope-helper';

const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

@Injectable()
export class CrmEngagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
  ) {}

  private async resolveTargetEntity(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
    leadId?: string,
    partyId?: string,
  ): Promise<{ branchId: string | null }> {
    if (!leadId && !partyId) {
      throw new BadRequestException('Either leadId or partyId must be supplied');
    }

    let resolvedBranchId: string | null = null;

    if (leadId) {
      const lead = await tx.crmLead.findFirst({
        where: { id: leadId, tenantId, companyId, deletedAt: null },
        select: { id: true, branchId: true },
      });
      if (!lead) {
        throw new NotFoundException('Target lead was not found in this company');
      }
      resolvedBranchId = lead.branchId;
    }

    if (partyId) {
      const party = await tx.crmParty.findFirst({
        where: { id: partyId, tenantId, companyId, deletedAt: null },
        select: { id: true, branchId: true },
      });
      if (!party) {
        throw new NotFoundException('Target customer/supplier was not found in this company');
      }
      if (!resolvedBranchId) {
        resolvedBranchId = party.branchId;
      }
    }

    return { branchId: resolvedBranchId };
  }

  private async resolveLinkedBranchId(
    tx: Prisma.TransactionClient,
    leadId?: string | null,
    partyId?: string | null,
  ): Promise<string | null> {
    if (leadId) {
      const lead = await tx.crmLead.findUnique({ where: { id: leadId }, select: { branchId: true } });
      if (lead?.branchId) return lead.branchId;
    }
    if (partyId) {
      const party = await tx.crmParty.findUnique({ where: { id: partyId }, select: { branchId: true } });
      if (party?.branchId) return party.branchId;
    }
    return null;
  }

  private async syncLeadNextFollowUp(tx: Prisma.TransactionClient, leadId?: string | null) {
    if (!leadId) return;
    const nextTask = await tx.crmTask.findFirst({
      where: {
        leadId,
        status: { in: [CrmTaskStatus.PENDING, CrmTaskStatus.IN_PROGRESS] },
      },
      orderBy: { dueAt: 'asc' },
      select: { dueAt: true },
    });

    await tx.crmLead.update({
      where: { id: leadId },
      data: { nextFollowUpAt: nextTask?.dueAt ?? null },
    });
  }

  async listActivities(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CrmActivityQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_ACTIVITY_READ,
      query.companyId,
    );

    const where: Prisma.CrmActivityWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.leadId ? { leadId: query.leadId } : {}),
      ...(query.partyId ? { partyId: query.partyId } : {}),
      ...(query.activityType ? { activityType: query.activityType } : {}),
      ...(query.search
        ? {
            OR: [
              { subject: { contains: query.search, mode: 'insensitive' } },
              { body: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.crmActivity.findMany({
            where,
            skip,
            take: limit,
            orderBy: { occurredAt: 'desc' },
            include: {
              createdBy: { select: { id: true, displayName: true, email: true } },
              lead: { select: { id: true, code: true, title: true, fullName: true } },
              party: { select: { id: true, code: true, name: true, partyType: true } },
            },
          }),
          tx.crmActivity.count({ where }),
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

  async createActivity(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmActivityDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);
        const entityTarget = await this.resolveTargetEntity(
          tx,
          tenantId,
          dto.companyId,
          dto.leadId,
          dto.partyId,
        );

        const occurredAt = dto.occurredAt ? new Date(dto.occurredAt) : new Date();
        const branchId = dto.branchId ?? entityTarget.branchId;
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_ACTIVITY_CREATE, {
          companyId: dto.companyId,
          branchId,
        });

        const activity = await tx.crmActivity.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId,
            leadId: dto.leadId ?? null,
            partyId: dto.partyId ?? null,
            activityType: dto.activityType,
            subject: dto.subject.trim(),
            body: dto.body?.trim() ?? null,
            direction: dto.direction ?? null,
            callOutcome: dto.callOutcome ?? null,
            durationMinutes: dto.durationMinutes ?? null,
            meetingLocation: dto.meetingLocation?.trim() ?? null,
            meetingLink: dto.meetingLink?.trim() ?? null,
            attendees: (dto.attendees ?? []) as Prisma.InputJsonValue,
            occurredAt,
            createdByUserId: actor.userId,
          },
          include: {
            createdBy: { select: { id: true, displayName: true, email: true } },
          },
        });

        if (dto.leadId) {
          const lead = await tx.crmLead.findUnique({
            where: { id: dto.leadId },
            select: { status: true, lastContactedAt: true },
          });
          if (lead) {
            const shouldContacted =
              lead.status === CrmLeadStatus.NEW &&
              (dto.activityType === CrmActivityType.CALL ||
                dto.activityType === CrmActivityType.MEETING ||
                dto.activityType === CrmActivityType.EMAIL);

            const isNewerContact =
              !lead.lastContactedAt || occurredAt.getTime() >= lead.lastContactedAt.getTime();

            await tx.crmLead.update({
              where: { id: dto.leadId },
              data: {
                ...(isNewerContact ? { lastContactedAt: occurredAt } : {}),
                ...(shouldContacted ? { status: CrmLeadStatus.CONTACTED } : {}),
              },
            });
          }
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_ACTIVITY_CREATED',
            resourceType: 'crm_activity',
            resourceId: activity.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              activityType: dto.activityType,
              leadId: dto.leadId ?? null,
              partyId: dto.partyId ?? null,
            },
          },
          tx,
        );

        return activity;
      },
    );
  }

  async listTasks(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: CrmTaskQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_TASK_READ,
      query.companyId,
    );

    const where: Prisma.CrmTaskWhereInput = {
      tenantId,
      ...locationFilter,
      ...(query.leadId ? { leadId: query.leadId } : {}),
      ...(query.partyId ? { partyId: query.partyId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.taskType ? { taskType: query.taskType } : {}),
      ...(query.assignedToUserId ? { assignedToUserId: query.assignedToUserId } : {}),
      ...(query.search
        ? {
            OR: [
              { title: { contains: query.search, mode: 'insensitive' } },
              { description: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        const [items, total] = await Promise.all([
          tx.crmTask.findMany({
            where,
            skip,
            take: limit,
            orderBy: { dueAt: 'asc' },
            include: {
              assignedTo: { select: { id: true, displayName: true, email: true } },
              createdBy: { select: { id: true, displayName: true, email: true } },
              lead: { select: { id: true, code: true, title: true, fullName: true } },
              party: { select: { id: true, code: true, name: true, partyType: true } },
            },
          }),
          tx.crmTask.count({ where }),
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

  async createTask(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmTaskDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId, branchId: dto.branchId ?? null },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId, dto.branchId);

        let entityBranchId: string | null = null;
        if (dto.leadId || dto.partyId) {
          const target = await this.resolveTargetEntity(
            tx,
            tenantId,
            dto.companyId,
            dto.leadId,
            dto.partyId,
          );
          entityBranchId = target.branchId;
        }

        const branchId = dto.branchId ?? entityBranchId;
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_TASK_CREATE, {
          companyId: dto.companyId,
          branchId,
        });

        const assignedToUserId = dto.assignedToUserId ?? actor.userId;
        await assertTenantMemberUser(tx, tenantId, assignedToUserId);

        const taskType = dto.taskType ?? CrmTaskType.FOLLOW_UP;

        const task = await tx.crmTask.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId,
            leadId: dto.leadId ?? null,
            partyId: dto.partyId ?? null,
            title: dto.title.trim(),
            description: dto.description?.trim() ?? null,
            taskType,
            priority: dto.priority ?? CrmTaskPriority.MEDIUM,
            status: CrmTaskStatus.PENDING,
            dueAt: new Date(dto.dueAt),
            reminderAt: dto.reminderAt ? new Date(dto.reminderAt) : null,
            assignedToUserId,
            createdByUserId: actor.userId,
          },
          include: {
            assignedTo: { select: { id: true, displayName: true, email: true } },
            lead: { select: { id: true, code: true, title: true, fullName: true } },
            party: { select: { id: true, code: true, name: true } },
          },
        });

        await this.syncLeadNextFollowUp(tx, dto.leadId);

        if (dto.leadId || dto.partyId) {
          await tx.crmActivity.create({
            data: {
              tenantId,
              companyId: dto.companyId,
              branchId,
              leadId: dto.leadId ?? null,
              partyId: dto.partyId ?? null,
              activityType:
                taskType === CrmTaskType.FOLLOW_UP
                  ? CrmActivityType.FOLLOW_UP
                  : CrmActivityType.TASK,
              subject: `Scheduled ${taskType.toLowerCase()}: ${task.title}`,
              body: `Due ${task.dueAt.toISOString()}`,
              createdByUserId: actor.userId,
            },
          });
        }

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_TASK_CREATED',
            resourceType: 'crm_task',
            resourceId: task.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              taskType,
              dueAt: task.dueAt.toISOString(),
              assignedToUserId,
            },
          },
          tx,
        );

        return task;
      },
    );
  }

  async updateTask(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    taskId: string,
    dto: UpdateCrmTaskDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.crmTask.findFirst({
        where: { id: taskId, tenantId },
      });
      if (!existing) {
        throw new NotFoundException('Task record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_TASK_UPDATE, existing);

      if (dto.assignedToUserId && dto.assignedToUserId !== existing.assignedToUserId) {
        await assertTenantMemberUser(tx, tenantId, dto.assignedToUserId);
      }

      const nextStatus = dto.status ?? existing.status;
      const completedAt =
        nextStatus === CrmTaskStatus.COMPLETED
          ? existing.completedAt ?? new Date()
          : dto.status
            ? null
            : existing.completedAt;

      const updated = await tx.crmTask.update({
        where: { id: taskId },
        data: {
          ...(dto.title !== undefined ? { title: dto.title.trim() } : {}),
          ...(dto.description !== undefined ? { description: dto.description?.trim() ?? null } : {}),
          ...(dto.taskType !== undefined ? { taskType: dto.taskType } : {}),
          ...(dto.priority !== undefined ? { priority: dto.priority } : {}),
          ...(dto.status !== undefined ? { status: dto.status, completedAt } : {}),
          ...(dto.dueAt !== undefined ? { dueAt: new Date(dto.dueAt) } : {}),
          ...(dto.reminderAt !== undefined
            ? { reminderAt: dto.reminderAt ? new Date(dto.reminderAt) : null }
            : {}),
          ...(dto.assignedToUserId !== undefined ? { assignedToUserId: dto.assignedToUserId } : {}),
        },
        include: {
          assignedTo: { select: { id: true, displayName: true, email: true } },
          lead: { select: { id: true, code: true, title: true } },
          party: { select: { id: true, code: true, name: true } },
        },
      });

      await this.syncLeadNextFollowUp(tx, existing.leadId);

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          branchId: existing.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_TASK_UPDATED',
          resourceType: 'crm_task',
          resourceId: existing.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { status: updated.status },
        },
        tx,
      );

      return updated;
    });
  }

  async completeTask(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    taskId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.crmTask.findFirst({
        where: { id: taskId, tenantId },
      });
      if (!existing) {
        throw new NotFoundException('Task record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_TASK_UPDATE, existing);

      const updated = await tx.crmTask.update({
        where: { id: taskId },
        data: {
          status: CrmTaskStatus.COMPLETED,
          completedAt: new Date(),
        },
        include: {
          assignedTo: { select: { id: true, displayName: true, email: true } },
        },
      });

      await this.syncLeadNextFollowUp(tx, existing.leadId);

      if (existing.leadId || existing.partyId) {
        await tx.crmActivity.create({
          data: {
            tenantId,
            companyId: existing.companyId,
            branchId: existing.branchId,
            leadId: existing.leadId,
            partyId: existing.partyId,
            activityType: CrmActivityType.TASK,
            subject: `Completed task: ${existing.title}`,
            createdByUserId: actor.userId,
          },
        });
      }

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          branchId: existing.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_TASK_COMPLETED',
          resourceType: 'crm_task',
          resourceId: existing.id,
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

  async deleteTask(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    taskId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.crmTask.findFirst({
        where: { id: taskId, tenantId },
      });
      if (!existing) {
        throw new NotFoundException('Task record was not found');
      }

      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_TASK_DELETE, existing);

      await tx.crmTask.delete({ where: { id: taskId } });
      await this.syncLeadNextFollowUp(tx, existing.leadId);

      await this.auditService.record(
        {
          tenantId,
          companyId: existing.companyId,
          branchId: existing.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_TASK_DELETED',
          resourceType: 'crm_task',
          resourceId: existing.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { deleted: true, id: taskId };
    });
  }

  async listNotes(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; leadId?: string; partyId?: string },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.CRM_ACTIVITY_READ,
      query.companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      async (tx) => {
        return tx.crmNote.findMany({
          where: {
            tenantId,
            ...(locationFilter.companyId ? { companyId: locationFilter.companyId } : {}),
            ...(query.leadId ? { leadId: query.leadId } : {}),
            ...(query.partyId ? { partyId: query.partyId } : {}),
          },
          orderBy: [{ isPinned: 'desc' }, { createdAt: 'desc' }],
          include: {
            author: { select: { id: true, displayName: true, email: true } },
          },
        });
      },
    );
  }

  async createNote(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmNoteDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
        const entityTarget = await this.resolveTargetEntity(
          tx,
          tenantId,
          dto.companyId,
          dto.leadId,
          dto.partyId,
        );

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_ACTIVITY_CREATE, {
          companyId: dto.companyId,
          branchId: entityTarget.branchId,
        });

        const note = await tx.crmNote.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            leadId: dto.leadId ?? null,
            partyId: dto.partyId ?? null,
            content: dto.content.trim(),
            isPinned: dto.isPinned ?? false,
            authorUserId: actor.userId,
          },
          include: {
            author: { select: { id: true, displayName: true, email: true } },
          },
        });

        await tx.crmActivity.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            branchId: entityTarget.branchId,
            leadId: dto.leadId ?? null,
            partyId: dto.partyId ?? null,
            activityType: CrmActivityType.NOTE,
            subject: dto.isPinned ? 'Pinned customer note added' : 'Note added',
            body: dto.content.trim().slice(0, 500),
            createdByUserId: actor.userId,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: entityTarget.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_NOTE_CREATED',
            resourceType: 'crm_note',
            resourceId: note.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return note;
      },
    );
  }

  async deleteNote(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    noteId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const note = await tx.crmNote.findFirst({ where: { id: noteId, tenantId } });
      if (!note) {
        throw new NotFoundException('Note was not found');
      }

      const branchId = await this.resolveLinkedBranchId(tx, note.leadId, note.partyId);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_ACTIVITY_CREATE, {
        companyId: note.companyId,
        branchId,
      });

      await tx.crmNote.delete({ where: { id: noteId } });

      await this.auditService.record(
        {
          tenantId,
          companyId: note.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_NOTE_DELETED',
          resourceType: 'crm_note',
          resourceId: note.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { deleted: true, id: noteId };
    });
  }

  async createAttachment(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmAttachmentDto,
    meta: RequestClientMeta,
  ) {
    if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(dto.mimeType)) {
      throw new BadRequestException(
        `Unsupported file MIME type '${dto.mimeType}'. Allowed types: PDF, plain text, CSV, PNG, JPEG, WEBP, DOCX, XLSX`,
      );
    }

    const bytes = Buffer.from(dto.contentBase64, 'base64');
    if (bytes.length === 0) {
      throw new BadRequestException('Attachment content cannot be empty');
    }
    if (bytes.length > MAX_ATTACHMENT_BYTES) {
      throw new PayloadTooLargeException('Attachment exceeds maximum size of 5 MB');
    }

    const safeFileName = sanitizeFileName(dto.fileName);
    const checksumSha256 = crypto.createHash('sha256').update(bytes).digest('hex');

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId },
      async (tx) => {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
        const entityTarget = await this.resolveTargetEntity(
          tx,
          tenantId,
          dto.companyId,
          dto.leadId,
          dto.partyId,
        );

        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_ACTIVITY_CREATE, {
          companyId: dto.companyId,
          branchId: entityTarget.branchId,
        });

        const created = await tx.crmAttachment.create({
          data: {
            tenantId,
            companyId: dto.companyId,
            leadId: dto.leadId ?? null,
            partyId: dto.partyId ?? null,
            fileName: safeFileName,
            mimeType: dto.mimeType,
            sizeBytes: bytes.length,
            checksumSha256,
            contentBytes: bytes,
            uploadedByUserId: actor.userId,
          },
          select: {
            id: true,
            tenantId: true,
            companyId: true,
            leadId: true,
            partyId: true,
            fileName: true,
            mimeType: true,
            sizeBytes: true,
            checksumSha256: true,
            createdAt: true,
            uploadedByUserId: true,
            uploadedBy: { select: { id: true, displayName: true, email: true } },
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId,
            branchId: entityTarget.branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'CRM_ATTACHMENT_UPLOADED',
            resourceType: 'crm_attachment',
            resourceId: created.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: {
              fileName: safeFileName,
              mimeType: dto.mimeType,
              sizeBytes: bytes.length,
            },
          },
          tx,
        );

        return created;
      },
    );
  }

  async getAttachmentForDownload(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    attachmentId: string,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const attachment = await tx.crmAttachment.findFirst({
        where: { id: attachmentId, tenantId },
      });
      if (!attachment) {
        throw new NotFoundException('Attachment was not found');
      }

      const branchId = await this.resolveLinkedBranchId(tx, attachment.leadId, attachment.partyId);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_ACTIVITY_READ, {
        companyId: attachment.companyId,
        branchId,
      });

      return attachment;
    });
  }

  async deleteAttachment(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    attachmentId: string,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const attachment = await tx.crmAttachment.findFirst({
        where: { id: attachmentId, tenantId },
        select: { id: true, companyId: true, leadId: true, partyId: true, fileName: true },
      });
      if (!attachment) {
        throw new NotFoundException('Attachment was not found');
      }

      const branchId = await this.resolveLinkedBranchId(tx, attachment.leadId, attachment.partyId);
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_ACTIVITY_CREATE, {
        companyId: attachment.companyId,
        branchId,
      });

      await tx.crmAttachment.delete({ where: { id: attachmentId } });

      await this.auditService.record(
        {
          tenantId,
          companyId: attachment.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_ATTACHMENT_DELETED',
          resourceType: 'crm_attachment',
          resourceId: attachment.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { fileName: attachment.fileName },
        },
        tx,
      );

      return { deleted: true, id: attachmentId };
    });
  }
}
