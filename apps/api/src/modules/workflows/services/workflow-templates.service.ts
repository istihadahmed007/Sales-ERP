import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  NotificationChannel,
  Prisma,
  WhatsAppApprovalStatus,
} from '@prisma/client';
import crypto from 'node:crypto';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import {
  assertCompanyAndBranchBelongToTenant,
  assertRecordScopeAccess,
  buildScopedCompanyFilter,
} from '../../../common/utils/scope-helper';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import {
  ApproveWhatsAppTemplateDto,
  CreateNotificationTemplateDto,
  CreateWebhookEndpointDto,
  WorkflowScopeQueryDto,
} from '../dto/workflows.dto';

export function assertSafeWebhookUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new BadRequestException(`Invalid webhook URL '${rawUrl}'`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new BadRequestException('Webhook URL must use http:// or https:// protocol');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.startsWith('169.254.')
  ) {
    throw new BadRequestException('Cloud metadata endpoints are blocked for webhook delivery');
  }

  const allowPrivate =
    process.env.ALLOW_PRIVATE_WEBHOOKS === 'true' || process.env.NODE_ENV === 'test';
  if (!allowPrivate) {
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      throw new BadRequestException(
        'Private/loopback webhook destinations require explicit ALLOW_PRIVATE_WEBHOOKS=true',
      );
    }
  }

  return parsed;
}

function maskSecret(secret: string): string {
  if (!secret || secret.length <= 4) return '••••';
  return `••••••••${secret.slice(-4)}`;
}

@Injectable()
export class WorkflowTemplatesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
  ) {}

  async listTemplates(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: WorkflowScopeQueryDto,
  ) {
    const companyFilter = buildScopedCompanyFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.NOTIFICATION_TEMPLATE_READ,
      query.companyId,
    );

    const effectiveFilter: Prisma.NotificationTemplateWhereInput = query.companyId
      ? {
          AND: [
            companyFilter,
            { OR: [{ companyId: null }, { companyId: query.companyId }] },
          ],
        }
      : { OR: [{ companyId: null }, companyFilter] };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null },
      (tx) =>
        tx.notificationTemplate.findMany({
          where: {
            tenantId,
            ...effectiveFilter,
            ...(query.channel ? { channel: query.channel } : {}),
          },
          include: {
            approvedBy: { select: { id: true, displayName: true, email: true } },
          },
          orderBy: [{ channel: 'asc' }, { key: 'asc' }],
        }),
    );
  }

  async createTemplate(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateNotificationTemplateDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.NOTIFICATION_TEMPLATE_MANAGE, {
      companyId: dto.companyId,
    });

    const normalizedKey = dto.key.trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, '_');

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId ?? null },
      async (tx) => {
        if (dto.companyId) {
          await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
        }

        const existing = await tx.notificationTemplate.findUnique({
          where: { tenantId_key: { tenantId, key: normalizedKey } },
        });
        if (existing) {
          throw new ConflictException(`Notification template '${normalizedKey}' already exists`);
        }

        const isWhatsApp = dto.channel === NotificationChannel.WHATSAPP;
        const whatsappStatus = !isWhatsApp
          ? WhatsAppApprovalStatus.NOT_APPLICABLE
          : dto.submitForWhatsAppApproval
            ? WhatsAppApprovalStatus.PENDING_APPROVAL
            : WhatsAppApprovalStatus.DRAFT;

        const tpl = await tx.notificationTemplate.create({
          data: {
            tenantId,
            companyId: dto.companyId ?? null,
            key: normalizedKey,
            name: dto.name.trim(),
            description: dto.description?.trim() ?? null,
            channel: dto.channel,
            subjectTemplate: dto.subjectTemplate?.trim() ?? null,
            bodyTemplate: dto.bodyTemplate,
            htmlTemplate: dto.htmlTemplate ?? null,
            variablesSchema: (dto.variablesSchema ?? {}) as Prisma.InputJsonValue,
            whatsappApprovalStatus: whatsappStatus,
            whatsappLanguage: isWhatsApp ? dto.whatsappLanguage?.trim() ?? 'en_US' : null,
            whatsappCategory: isWhatsApp ? dto.whatsappCategory?.trim() ?? 'UTILITY' : null,
            isActive: true,
            createdByUserId: actor.userId,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'NOTIFICATION_TEMPLATE_CREATED',
            resourceType: 'notification_template',
            resourceId: tpl.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { key: tpl.key, channel: tpl.channel, whatsappStatus },
          },
          tx,
        );

        return tpl;
      },
    );
  }

  async approveWhatsAppTemplate(
    tenantId: string,
    templateId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: ApproveWhatsAppTemplateDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const tpl = await tx.notificationTemplate.findFirst({
        where: { id: templateId, tenantId },
      });
      if (!tpl) {
        throw new NotFoundException('Notification template was not found');
      }
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WHATSAPP_TEMPLATE_APPROVE, {
        companyId: tpl.companyId ?? undefined,
      });

      if (tpl.channel !== NotificationChannel.WHATSAPP) {
        throw new BadRequestException('Only WHATSAPP channel templates require WhatsApp approval');
      }

      const updated = await tx.notificationTemplate.update({
        where: { id: tpl.id },
        data: {
          whatsappApprovalStatus: WhatsAppApprovalStatus.APPROVED,
          whatsappTemplateId: dto.whatsappTemplateId.trim(),
          whatsappLanguage: dto.whatsappLanguage?.trim() ?? tpl.whatsappLanguage ?? 'en_US',
          whatsappCategory: dto.whatsappCategory?.trim() ?? tpl.whatsappCategory ?? 'UTILITY',
          approvedByUserId: actor.userId,
          approvedAt: new Date(),
        },
        include: {
          approvedBy: { select: { id: true, displayName: true, email: true } },
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: tpl.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'WHATSAPP_TEMPLATE_APPROVED',
          resourceType: 'notification_template',
          resourceId: tpl.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            key: tpl.key,
            whatsappTemplateId: updated.whatsappTemplateId,
          },
        },
        tx,
      );

      return updated;
    });
  }

  async rejectWhatsAppTemplate(
    tenantId: string,
    templateId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    reason: string | undefined,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const tpl = await tx.notificationTemplate.findFirst({
        where: { id: templateId, tenantId },
      });
      if (!tpl) {
        throw new NotFoundException('Notification template was not found');
      }
      assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WHATSAPP_TEMPLATE_APPROVE, {
        companyId: tpl.companyId ?? undefined,
      });
      if (tpl.channel !== NotificationChannel.WHATSAPP) {
        throw new BadRequestException('Only WHATSAPP channel templates can be WhatsApp-rejected');
      }

      const updated = await tx.notificationTemplate.update({
        where: { id: tpl.id },
        data: {
          whatsappApprovalStatus: WhatsAppApprovalStatus.REJECTED,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: tpl.companyId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'WHATSAPP_TEMPLATE_REJECTED',
          resourceType: 'notification_template',
          resourceId: tpl.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { key: tpl.key, reason: reason ?? null },
        },
        tx,
      );

      return updated;
    });
  }

  async listWebhooks(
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
        const rows = await tx.webhookEndpoint.findMany({
          where: {
            tenantId,
            ...(query.companyId ? { OR: [{ companyId: null }, { companyId: query.companyId }] } : {}),
          },
          orderBy: { createdAt: 'desc' },
        });
        return rows.map((row) => ({
          ...row,
          signingSecret: undefined,
          signingSecretMasked: maskSecret(row.signingSecret),
        }));
      },
    );
  }

  async createWebhook(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    dto: CreateWebhookEndpointDto,
    meta: RequestClientMeta,
  ) {
    assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.WEBHOOK_MANAGE, {
      companyId: dto.companyId,
    });
    assertSafeWebhookUrl(dto.url);

    const normalizedKey = dto.key.trim().toUpperCase().replace(/[^A-Z0-9_.-]/g, '_');
    const secret = dto.signingSecret?.trim() || crypto.randomBytes(24).toString('hex');

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: dto.companyId ?? null },
      async (tx) => {
        if (dto.companyId) {
          await assertCompanyAndBranchBelongToTenant(tx, tenantId, dto.companyId);
        }

        const dup = await tx.webhookEndpoint.findUnique({
          where: { tenantId_key: { tenantId, key: normalizedKey } },
        });
        if (dup) {
          throw new ConflictException(`Webhook endpoint '${normalizedKey}' already exists`);
        }

        const endpoint = await tx.webhookEndpoint.create({
          data: {
            tenantId,
            companyId: dto.companyId ?? null,
            key: normalizedKey,
            name: dto.name.trim(),
            url: dto.url.trim(),
            httpMethod: (dto.httpMethod ?? 'POST').toUpperCase(),
            signingSecret: secret,
            headers: (dto.headers ?? {}) as Prisma.InputJsonValue,
            timeoutMs: dto.timeoutMs ?? 5000,
            isActive: true,
            createdByUserId: actor.userId,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'WEBHOOK_ENDPOINT_CREATED',
            resourceType: 'webhook_endpoint',
            resourceId: endpoint.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { key: endpoint.key, url: endpoint.url },
          },
          tx,
        );

        return {
          ...endpoint,
          signingSecret: undefined,
          signingSecretMasked: maskSecret(secret),
        };
      },
    );
  }
}
