import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  AuditOutcome,
  InvitationStatus,
  MembershipStatus,
  ScopeType,
} from '@prisma/client';
import { PERMISSION_KEYS, SYSTEM_JOB_NAMES } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { QueueService } from '../../../infrastructure/queue/queue.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { PasswordHasherService } from '../../auth/services/password-hasher.service';
import { CreateInvitationDto } from '../dto/rbac.dto';
import { RbacService } from './rbac.service';

@Injectable()
export class InvitationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly appConfig: AppConfigService,
    private readonly hasher: PasswordHasherService,
    private readonly rbacService: RbacService,
    private readonly queueService: QueueService,
    private readonly auditService: AuditService,
  ) {}

  listForTenant(tenantId: string, actorUserId: string) {
    return this.prisma.withRlsContext({ userId: actorUserId, tenantId }, (tx) =>
      tx.invitation.findMany({
        where: { tenantId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          tenantId: true,
          email: true,
          roleId: true,
          scopeType: true,
          companyId: true,
          branchId: true,
          status: true,
          expiresAt: true,
          acceptedAt: true,
          revokedAt: true,
          createdAt: true,
          role: {
            select: { id: true, key: true, name: true },
          },
          company: {
            select: { id: true, code: true, displayName: true },
          },
          branch: {
            select: { id: true, code: true, name: true },
          },
        },
      }),
    );
  }

  async createInvitation(
    tenantId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    dto: CreateInvitationDto,
    meta: RequestClientMeta,
  ) {
    const scopeType = dto.scopeType ?? ScopeType.TENANT;
    const email = dto.email.trim().toLowerCase();

    if (
      !this.rbacService.hasPermissions(actorScope, [PERMISSION_KEYS.MEMBER_INVITE], {
        companyId: dto.companyId,
        branchId: dto.branchId,
      })
    ) {
      throw new ForbiddenException('Insufficient permissions to invite members at this scope');
    }

    const rawToken = this.hasher.generateOpaqueToken();
    const tokenHash = this.hasher.hashToken(rawToken);
    const expiresAt = new Date(Date.now() + this.appConfig.invitationTtlHours * 60 * 60 * 1000);

    const invitation = await this.prisma.withRlsContext(
      { userId: actor.userId, tenantId },
      async (tx) => {
        const role = await this.rbacService.validateScopeTargetAndEscalation(tx, {
          tenantId,
          roleId: dto.roleId,
          scopeType,
          companyId: dto.companyId,
          branchId: dto.branchId,
          actorScope,
        });

        const existingPending = await tx.invitation.findFirst({
          where: {
            tenantId,
            email,
            status: InvitationStatus.PENDING,
            expiresAt: { gt: new Date() },
          },
        });
        if (existingPending) {
          throw new ConflictException(`A pending invitation already exists for ${email}`);
        }

        const created = await tx.invitation.create({
          data: {
            tenantId,
            email,
            tokenHash,
            roleId: role.id,
            scopeType,
            companyId: dto.companyId ?? null,
            branchId: dto.branchId ?? null,
            invitedByUserId: actor.userId,
            status: InvitationStatus.PENDING,
            expiresAt,
          },
          select: {
            id: true,
            tenantId: true,
            email: true,
            roleId: true,
            scopeType: true,
            companyId: true,
            branchId: true,
            status: true,
            expiresAt: true,
            createdAt: true,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId: dto.companyId ?? null,
            branchId: dto.branchId ?? null,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'INVITATION_CREATED',
            resourceType: 'invitation',
            resourceId: created.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { email, roleKey: role.key, scopeType },
          },
          tx,
        );

        return created;
      },
    );

    await this.queueService.enqueueAuthEmail(SYSTEM_JOB_NAMES.SEND_INVITATION_EMAIL, {
      to: email,
      subject: 'You have been invited to join SalesFlow ERP',
      template: 'tenant-invitation',
      actionUrl: `${this.appConfig.webUrl}/invitations/accept?token=${rawToken}`,
      expiresAt: expiresAt.toISOString(),
      metadata: { tenantId },
    });

    return invitation;
  }

  async revokeInvitation(
    tenantId: string,
    invitationId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const invitation = await tx.invitation.findFirst({
        where: { id: invitationId, tenantId },
      });
      if (!invitation) {
        throw new NotFoundException('Invitation not found');
      }

      if (
        !this.rbacService.hasPermissions(actorScope, [PERMISSION_KEYS.MEMBER_INVITE], {
          companyId: invitation.companyId ?? undefined,
          branchId: invitation.branchId ?? undefined,
        })
      ) {
        throw new ForbiddenException('Insufficient permissions to revoke this invitation');
      }

      const updated = await tx.invitation.update({
        where: { id: invitation.id },
        data: {
          status: InvitationStatus.REVOKED,
          revokedAt: new Date(),
        },
        select: { id: true, status: true, revokedAt: true },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: invitation.companyId,
          branchId: invitation.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'INVITATION_REVOKED',
          resourceType: 'invitation',
          resourceId: invitation.id,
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

  async acceptInvitation(user: AuthenticatedUser, rawToken: string, meta: RequestClientMeta) {
    const tokenHash = this.hasher.hashToken(rawToken);
    const now = new Date();

    const lookup = await this.prisma.withSystemContext((tx) =>
      tx.invitation.findUnique({
        where: { tokenHash },
      }),
    );

    if (!lookup || lookup.status !== InvitationStatus.PENDING || lookup.expiresAt <= now) {
      throw new BadRequestException('Invitation token is invalid, revoked, or expired');
    }

    if (lookup.email.toLowerCase() !== user.email.toLowerCase()) {
      await this.auditService.record({
        tenantId: lookup.tenantId,
        actorUserId: user.userId,
        actorSessionId: user.sessionId,
        action: 'INVITATION_ACCEPT_DENIED',
        resourceType: 'invitation',
        resourceId: lookup.id,
        outcome: AuditOutcome.DENIED,
        ipAddress: meta.ipAddress,
        userAgent: meta.userAgent,
        requestId: meta.requestId,
        metadata: { reason: 'email_mismatch' },
      });
      throw new ForbiddenException('This invitation was issued for a different email address');
    }

    return this.prisma.withRlsContext(
      { userId: user.userId, tenantId: lookup.tenantId },
      async (tx) => {
        const claimed = await tx.invitation.updateMany({
          where: {
            id: lookup.id,
            status: InvitationStatus.PENDING,
            expiresAt: { gt: now },
          },
          data: {
            status: InvitationStatus.ACCEPTED,
            acceptedAt: now,
            acceptedByUserId: user.userId,
          },
        });

        if (claimed.count !== 1) {
          throw new BadRequestException('Invitation is no longer available');
        }

        const membership = await tx.tenantMembership.upsert({
          where: {
            tenantId_userId: {
              tenantId: lookup.tenantId,
              userId: user.userId,
            },
          },
          update: {
            status: MembershipStatus.ACTIVE,
            defaultCompanyId: lookup.companyId ?? undefined,
            defaultBranchId: lookup.branchId ?? undefined,
          },
          create: {
            tenantId: lookup.tenantId,
            userId: user.userId,
            status: MembershipStatus.ACTIVE,
            isOwner: false,
            defaultCompanyId: lookup.companyId,
            defaultBranchId: lookup.branchId,
            invitedByUserId: lookup.invitedByUserId,
          },
        });

        const existingAssignment = await tx.membershipRoleAssignment.findFirst({
          where: {
            membershipId: membership.id,
            roleId: lookup.roleId,
            scopeType: lookup.scopeType,
            companyId: lookup.companyId,
            branchId: lookup.branchId,
          },
        });

        if (!existingAssignment) {
          await tx.membershipRoleAssignment.create({
            data: {
              tenantId: lookup.tenantId,
              membershipId: membership.id,
              roleId: lookup.roleId,
              scopeType: lookup.scopeType,
              companyId: lookup.companyId,
              branchId: lookup.branchId,
              assignedByUserId: lookup.invitedByUserId,
            },
          });
        }

        await this.auditService.record(
          {
            tenantId: lookup.tenantId,
            companyId: lookup.companyId,
            branchId: lookup.branchId,
            actorUserId: user.userId,
            actorSessionId: user.sessionId,
            action: 'INVITATION_ACCEPTED',
            resourceType: 'invitation',
            resourceId: lookup.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return {
          accepted: true,
          tenantId: lookup.tenantId,
          membershipId: membership.id,
          scopeType: lookup.scopeType,
          companyId: lookup.companyId,
          branchId: lookup.branchId,
        };
      },
    );
  }
}
