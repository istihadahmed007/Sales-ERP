import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { NotificationCategory, Prisma } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../common/decorators/tenant-context.decorator';
import {
  assertRecordScopeAccess,
  buildScopedLocationFilter,
} from '../../common/utils/scope-helper';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { RbacService } from '../rbac/services/rbac.service';

export interface EmitNotificationInput {
  tenantId: string;
  companyId?: string | null;
  branchId?: string | null;
  recipientUserId?: string | null;
  category?: NotificationCategory;
  eventType: string;
  title: string;
  message: string;
  resourceType?: string | null;
  resourceId?: string | null;
}

@Injectable()
export class NotificationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * Records an in-app operational notification atomically inside the caller's DB transaction
   * so rolled-back business operations never leave phantom alerts.
   */
  async emitInTx(tx: Prisma.TransactionClient, input: EmitNotificationInput) {
    return tx.appNotification.create({
      data: {
        tenantId: input.tenantId,
        companyId: input.companyId ?? null,
        branchId: input.branchId ?? null,
        recipientUserId: input.recipientUserId ?? null,
        category: input.category ?? NotificationCategory.SALES,
        eventType: input.eventType,
        title: input.title,
        message: input.message,
        resourceType: input.resourceType ?? null,
        resourceId: input.resourceId ?? null,
      },
    });
  }

  async listNotifications(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    query: { companyId?: string; branchId?: string; unreadOnly?: boolean; limit?: number },
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.NOTIFICATION_READ,
      query.companyId,
      query.branchId,
    );

    const where: Prisma.AppNotificationWhereInput = {
      tenantId,
      ...locationFilter,
      OR: [{ recipientUserId: null }, { recipientUserId: actor.userId }],
      ...(query.unreadOnly ? { isRead: false } : {}),
    };

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: query.companyId ?? null, branchId: query.branchId ?? null },
      async (tx) => {
        const [items, unreadCount] = await Promise.all([
          tx.appNotification.findMany({
            where,
            orderBy: { createdAt: 'desc' },
            take: query.limit ?? 50,
          }),
          tx.appNotification.count({
            where: {
              tenantId,
              ...locationFilter,
              OR: [{ recipientUserId: null }, { recipientUserId: actor.userId }],
              isRead: false,
            },
          }),
        ]);

        return { items, unreadCount };
      },
    );
  }

  async markAsRead(
    tenantId: string,
    notificationId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.appNotification.findFirst({
        where: { id: notificationId, tenantId },
      });
      if (!existing) {
        throw new NotFoundException('Notification was not found');
      }

      if (existing.companyId) {
        assertRecordScopeAccess(this.rbacService, scope, PERMISSION_KEYS.NOTIFICATION_MANAGE, {
          companyId: existing.companyId,
          branchId: existing.branchId,
        });
      } else if (!this.rbacService.hasPermissions(scope, [PERMISSION_KEYS.NOTIFICATION_MANAGE])) {
        throw new ForbiddenException('Missing permission to update notification');
      }

      return tx.appNotification.update({
        where: { id: existing.id },
        data: { isRead: true, readAt: new Date() },
      });
    });
  }

  async markAllRead(
    tenantId: string,
    actor: AuthenticatedUser,
    scope: ResolvedAuthorizationScope,
    companyId?: string,
  ) {
    const locationFilter = buildScopedLocationFilter(
      this.rbacService,
      scope,
      PERMISSION_KEYS.NOTIFICATION_MANAGE,
      companyId,
    );

    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId: companyId ?? null },
      async (tx) => {
        const res = await tx.appNotification.updateMany({
          where: {
            tenantId,
            ...locationFilter,
            OR: [{ recipientUserId: null }, { recipientUserId: actor.userId }],
            isRead: false,
          },
          data: { isRead: true, readAt: new Date() },
        });
        return { updated: res.count };
      },
    );
  }
}
