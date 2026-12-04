import { ConflictException, Injectable } from '@nestjs/common';
import { AuditOutcome } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  CreateCrmLeadSourceDto,
  CreateCrmLostReasonDto,
  CreateCrmPipelineDto,
} from '../dto/crm-pipeline.dto';
import { assertCompanyAndBranchBelongToTenant, assertRecordScopeAccess } from '../utils/scope-helper';
import { CrmDefaultsService } from './crm-defaults.service';

@Injectable()
export class CrmPipelinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly defaultsService: CrmDefaultsService,
    private readonly auditService: AuditService,
  ) {}

  async listPipelines(tenantId: string, actor: AuthenticatedUser, companyId?: string) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      await this.defaultsService.ensureTenantDefaults(tx, tenantId);
      return tx.crmPipeline.findMany({
        where: {
          tenantId,
          isActive: true,
          ...(companyId ? { OR: [{ companyId: null }, { companyId }] } : {}),
        },
        include: {
          stages: { orderBy: { sortOrder: 'asc' } },
        },
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
      });
    });
  }

  async createPipeline(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmPipelineDto,
    meta: RequestClientMeta,
  ) {
    if (dto.companyId) {
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PIPELINE_MANAGE, {
        companyId: dto.companyId,
      });
    }

    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      if (dto.companyId) {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
      }

      const existing = await tx.crmPipeline.findUnique({
        where: { tenantId_key: { tenantId, key: dto.key } },
      });
      if (existing) {
        throw new ConflictException(`Pipeline key '${dto.key}' already exists`);
      }

      if (dto.isDefault) {
        await tx.crmPipeline.updateMany({
          where: { tenantId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const pipeline = await tx.crmPipeline.create({
        data: {
          tenantId,
          companyId: dto.companyId ?? null,
          key: dto.key,
          name: dto.name,
          vertical: dto.vertical ?? 'GENERAL',
          isDefault: dto.isDefault ?? false,
          isActive: true,
        },
      });

      const sorted = [...dto.stages].sort((a, b) => a.sortOrder - b.sortOrder);
      for (const stage of sorted) {
        await tx.crmPipelineStage.create({
          data: {
            tenantId,
            pipelineId: pipeline.id,
            key: stage.key,
            name: stage.name,
            stageType: stage.stageType,
            sortOrder: stage.sortOrder,
            probability: stage.probability,
            color: stage.color ?? '#334155',
            wipLimit: stage.wipLimit ?? null,
          },
        });
      }

      await this.auditService.record(
        {
          tenantId,
          companyId: dto.companyId ?? null,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_PIPELINE_CREATED',
          resourceType: 'crm_pipeline',
          resourceId: pipeline.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { key: pipeline.key, stageCount: sorted.length },
        },
        tx,
      );

      return tx.crmPipeline.findUnique({
        where: { id: pipeline.id },
        include: { stages: { orderBy: { sortOrder: 'asc' } } },
      });
    });
  }

  async listLeadSources(tenantId: string, actor: AuthenticatedUser, companyId?: string) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      await this.defaultsService.ensureTenantDefaults(tx, tenantId);
      return tx.crmLeadSource.findMany({
        where: {
          tenantId,
          isActive: true,
          ...(companyId ? { OR: [{ companyId: null }, { companyId }] } : {}),
        },
        orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      });
    });
  }

  async createLeadSource(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmLeadSourceDto,
    meta: RequestClientMeta,
  ) {
    if (dto.companyId) {
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PIPELINE_MANAGE, {
        companyId: dto.companyId,
      });
    }

    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      if (dto.companyId) {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
      }

      const source = await tx.crmLeadSource.create({
        data: {
          tenantId,
          companyId: dto.companyId ?? null,
          key: dto.key,
          name: dto.name,
          channel: dto.channel ?? 'DIRECT',
          isSystem: false,
          isActive: true,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: dto.companyId ?? null,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LEAD_SOURCE_CREATED',
          resourceType: 'crm_lead_source',
          resourceId: source.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return source;
    });
  }

  async listLostReasons(tenantId: string, actor: AuthenticatedUser, companyId?: string) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      await this.defaultsService.ensureTenantDefaults(tx, tenantId);
      return tx.crmLostReason.findMany({
        where: {
          tenantId,
          isActive: true,
          ...(companyId ? { OR: [{ companyId: null }, { companyId }] } : {}),
        },
        orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
      });
    });
  }

  async createLostReason(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateCrmLostReasonDto,
    meta: RequestClientMeta,
  ) {
    if (dto.companyId) {
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.CRM_PIPELINE_MANAGE, {
        companyId: dto.companyId,
      });
    }

    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      if (dto.companyId) {
        await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
      }

      const reason = await tx.crmLostReason.create({
        data: {
          tenantId,
          companyId: dto.companyId ?? null,
          key: dto.key,
          name: dto.name,
          description: dto.description,
          isSystem: false,
          isActive: true,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: dto.companyId ?? null,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'CRM_LOST_REASON_CREATED',
          resourceType: 'crm_lost_reason',
          resourceId: reason.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return reason;
    });
  }
}
