import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { AuditOutcome } from '@prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { ChangePasswordDto, RegisterPushTokenDto, UpdateProfileDto } from '../dto/auth.dto';
import { RequestClientMeta } from './auth.service';
import { PasswordHasherService } from './password-hasher.service';

@Injectable()
export class ProfileSessionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly hasher: PasswordHasherService,
    private readonly auditService: AuditService,
  ) {}

  async getMe(userId: string) {
    const user = await this.prisma.withSystemContext((tx) =>
      tx.user.findFirst({
        where: { id: userId, deletedAt: null },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          displayName: true,
          phone: true,
          avatarUrl: true,
          locale: true,
          timezone: true,
          status: true,
          isPlatformOperator: true,
          isDemo: true,
          emailVerifiedAt: true,
          lastLoginAt: true,
          createdAt: true,
        },
      }),
    );

    if (!user) {
      throw new NotFoundException('User profile not found');
    }

    const memberships = await this.prisma.withRlsContext({ userId }, (tx) =>
      tx.tenantMembership.findMany({
        where: { userId, status: 'ACTIVE' },
        include: {
          tenant: {
            select: {
              id: true,
              name: true,
              slug: true,
              plan: true,
              status: true,
              isDemo: true,
            },
          },
          roleAssignments: {
            where: {
              OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
            },
            include: {
              role: {
                select: {
                  id: true,
                  key: true,
                  name: true,
                  rank: true,
                },
              },
            },
          },
        },
        orderBy: { joinedAt: 'asc' },
      }),
    );

    return {
      profile: user,
      memberships,
    };
  }

  async updateProfile(userId: string, dto: UpdateProfileDto, meta: RequestClientMeta) {
    const updated = await this.prisma.withSystemContext(async (tx) => {
      const existing = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
      });
      if (!existing) {
        throw new NotFoundException('User profile not found');
      }

      const nextFirst = dto.firstName ?? existing.firstName;
      const nextLast = dto.lastName ?? existing.lastName;
      const nextDisplay =
        dto.displayName ??
        (dto.firstName !== undefined || dto.lastName !== undefined
          ? `${nextFirst} ${nextLast}`.trim()
          : existing.displayName);

      const user = await tx.user.update({
        where: { id: userId },
        data: {
          firstName: nextFirst,
          lastName: nextLast,
          displayName: nextDisplay,
          ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
          ...(dto.avatarUrl !== undefined ? { avatarUrl: dto.avatarUrl } : {}),
          ...(dto.locale !== undefined ? { locale: dto.locale } : {}),
          ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
        },
        select: {
          id: true,
          email: true,
          firstName: true,
          lastName: true,
          displayName: true,
          phone: true,
          avatarUrl: true,
          locale: true,
          timezone: true,
          updatedAt: true,
        },
      });

      await this.auditService.record(
        {
          actorUserId: userId,
          action: 'USER_PROFILE_UPDATED',
          resourceType: 'user',
          resourceId: userId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return user;
    });

    return updated;
  }

  async changePassword(
    userId: string,
    currentSessionId: string,
    dto: ChangePasswordDto,
    meta: RequestClientMeta,
  ) {
    const newHash = await this.hasher.hashPassword(dto.newPassword);
    const now = new Date();

    await this.prisma.withSystemContext(async (tx) => {
      const user = await tx.user.findFirst({
        where: { id: userId, deletedAt: null },
      });
      if (!user || !user.passwordHash) {
        throw new BadRequestException('Password authentication is not enabled for this account');
      }

      const valid = await this.hasher.verifyPassword(dto.currentPassword, user.passwordHash);
      if (!valid) {
        throw new UnauthorizedException('Current password is incorrect');
      }

      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: newHash,
          passwordChangedAt: now,
          tokenVersion: { increment: 1 },
        },
      });

      await tx.userSession.updateMany({
        where: {
          userId,
          revokedAt: null,
          ...(dto.revokeOtherSessions !== false ? { NOT: { id: currentSessionId } } : {}),
        },
        data: {
          revokedAt: now,
          revokedReason: 'PASSWORD_CHANGED',
        },
      });

      await this.auditService.record(
        {
          actorUserId: userId,
          actorSessionId: currentSessionId,
          action: 'USER_PASSWORD_CHANGED',
          resourceType: 'user',
          resourceId: userId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );
    });

    return { changed: true, reauthenticationRequired: true };
  }

  async listSessions(userId: string, currentSessionId: string) {
    const sessions = await this.prisma.withSystemContext((tx) =>
      tx.userSession.findMany({
        where: { userId },
        orderBy: { lastActivityAt: 'desc' },
        select: {
          id: true,
          deviceName: true,
          deviceType: true,
          userAgent: true,
          ipAddress: true,
          lastActiveTenantId: true,
          lastActiveCompanyId: true,
          lastActiveBranchId: true,
          expiresAt: true,
          lastActivityAt: true,
          revokedAt: true,
          revokedReason: true,
          createdAt: true,
        },
      }),
    );

    return sessions.map((session) => ({
      ...session,
      isCurrent: session.id === currentSessionId,
    }));
  }

  async revokeSession(
    userId: string,
    targetSessionId: string,
    actorSessionId: string,
    meta: RequestClientMeta,
  ) {
    const now = new Date();
    const revoked = await this.prisma.withSystemContext(async (tx) => {
      const target = await tx.userSession.findFirst({
        where: { id: targetSessionId, userId },
      });

      if (!target) {
        throw new NotFoundException('Session was not found');
      }

      if (!target.revokedAt) {
        await tx.userSession.update({
          where: { id: target.id },
          data: {
            revokedAt: now,
            revokedReason: 'REVOKED_BY_USER',
          },
        });
      }

      await this.auditService.record(
        {
          actorUserId: userId,
          actorSessionId,
          action: 'USER_SESSION_REVOKED',
          resourceType: 'session',
          resourceId: targetSessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { sessionId: targetSessionId, revoked: true };
    });

    return revoked;
  }

  async revokeOtherSessions(
    userId: string,
    currentSessionId: string,
    meta: RequestClientMeta,
  ) {
    const now = new Date();
    const result = await this.prisma.withSystemContext(async (tx) => {
      const updated = await tx.userSession.updateMany({
        where: {
          userId,
          revokedAt: null,
          NOT: { id: currentSessionId },
        },
        data: {
          revokedAt: now,
          revokedReason: 'REVOKE_OTHER_DEVICES',
        },
      });

      await this.auditService.record(
        {
          actorUserId: userId,
          actorSessionId: currentSessionId,
          action: 'USER_OTHER_SESSIONS_REVOKED',
          resourceType: 'session',
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { revokedCount: updated.count },
        },
        tx,
      );

      return { revokedCount: updated.count };
    });

    return result;
  }

  async registerPushToken(
    userId: string,
    sessionId: string,
    dto: RegisterPushTokenDto,
    meta: RequestClientMeta,
  ) {
    const now = new Date();
    const provider = dto.provider?.trim().toUpperCase() || 'FCM';

    return this.prisma.withSystemContext(async (tx) => {
      const session = await tx.userSession.findFirst({
        where: { id: sessionId, userId, revokedAt: null },
      });
      if (!session) {
        throw new UnauthorizedException('Active session not found');
      }

      const updated = await tx.userSession.update({
        where: { id: sessionId },
        data: {
          pushToken: dto.pushToken.trim(),
          pushProvider: provider,
          pushRegisteredAt: now,
          ...(dto.deviceName ? { deviceName: dto.deviceName.trim() } : {}),
        },
        select: {
          id: true,
          deviceName: true,
          deviceType: true,
          pushProvider: true,
          pushRegisteredAt: true,
        },
      });

      await this.auditService.record(
        {
          actorUserId: userId,
          actorSessionId: sessionId,
          action: 'USER_PUSH_TOKEN_REGISTERED',
          resourceType: 'session',
          resourceId: sessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { provider },
        },
        tx,
      );

      return { registered: true, session: updated };
    });
  }

  async unregisterPushToken(userId: string, sessionId: string, meta: RequestClientMeta) {
    return this.prisma.withSystemContext(async (tx) => {
      await tx.userSession.updateMany({
        where: { id: sessionId, userId },
        data: { pushToken: null, pushProvider: null, pushRegisteredAt: null },
      });

      await this.auditService.record(
        {
          actorUserId: userId,
          actorSessionId: sessionId,
          action: 'USER_PUSH_TOKEN_UNREGISTERED',
          resourceType: 'session',
          resourceId: sessionId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { unregistered: true };
    });
  }
}
