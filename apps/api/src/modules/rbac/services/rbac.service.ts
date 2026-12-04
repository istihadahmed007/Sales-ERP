import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AuditOutcome,
  MembershipStatus,
  Prisma,
  ScopeType,
} from '@prisma/client';
import { PERMISSION_KEYS, SYSTEM_ROLE_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import {
  PLATFORM_PERMISSIONS_CATALOG,
  SYSTEM_ROLE_DEFINITIONS,
} from '../constants/default-roles';
import {
  AssignRoleDto,
  CreateRoleDto,
  UpdateMemberStatusDto,
  UpdateRolePermissionsDto,
} from '../dto/rbac.dto';

@Injectable()
export class RbacService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async ensurePermissionsCatalog(tx: Prisma.TransactionClient): Promise<Map<string, string>> {
    const existing = await tx.permission.findMany({
      select: { id: true, key: true },
    });

    const map = new Map(existing.map((p) => [p.key, p.id]));
    for (const perm of PLATFORM_PERMISSIONS_CATALOG) {
      if (!map.has(perm.key)) {
        const upserted = await tx.permission.upsert({
          where: { key: perm.key },
          update: {},
          create: perm,
          select: { id: true, key: true },
        });
        map.set(upserted.key, upserted.id);
      }
    }
    return map;
  }

  async seedTenantDefaultRoles(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ): Promise<{ ownerRoleId: string }> {
    const permMap = await this.ensurePermissionsCatalog(tx);
    let ownerRoleId = '';

    for (const roleDef of SYSTEM_ROLE_DEFINITIONS) {
      const role = await tx.role.create({
        data: {
          tenantId,
          key: roleDef.key,
          name: roleDef.name,
          description: roleDef.description,
          isSystem: true,
          rank: roleDef.rank,
        },
      });

      if (roleDef.key === SYSTEM_ROLE_KEYS.OWNER) {
        ownerRoleId = role.id;
      }

      const rolePerms = roleDef.permissions
        .map((key) => permMap.get(key))
        .filter((id): id is string => Boolean(id))
        .map((permissionId) => ({
          tenantId,
          roleId: role.id,
          permissionId,
        }));

      if (rolePerms.length > 0) {
        await tx.rolePermission.createMany({ data: rolePerms, skipDuplicates: true });
      }
    }

    return { ownerRoleId };
  }

  async resolveScopeForUser(
    userId: string,
    tenantId: string,
  ): Promise<ResolvedAuthorizationScope | null> {
    const now = new Date();

    return this.prisma.withRlsContext({ userId, tenantId }, async (tx) => {
      const membership = await tx.tenantMembership.findFirst({
        where: {
          tenantId,
          userId,
          status: MembershipStatus.ACTIVE,
          tenant: { deletedAt: null },
        },
        include: {
          roleAssignments: {
            where: {
              OR: [{ expiresAt: null }, { expiresAt: { gt: now } }],
            },
            include: {
              role: {
                include: {
                  rolePermissions: {
                    include: {
                      permission: {
                        select: { key: true },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      });

      if (!membership) {
        return null;
      }

      const branches = await tx.branch.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, companyId: true },
      });
      const branchToCompany: Record<string, string> = {};
      for (const branch of branches) {
        branchToCompany[branch.id] = branch.companyId;
      }

      const tenantPermissions = new Set<string>();
      const companyPermissions: Record<string, Set<string>> = {};
      const branchPermissions: Record<string, Set<string>> = {};
      let maxRank = membership.isOwner ? 100 : 0;

      if (membership.isOwner) {
        for (const key of Object.values(PERMISSION_KEYS)) {
          tenantPermissions.add(key);
        }
      }

      for (const assignment of membership.roleAssignments) {
        if (assignment.role.rank > maxRank) {
          maxRank = assignment.role.rank;
        }
        const permKeys = assignment.role.rolePermissions.map((rp) => rp.permission.key);

        if (assignment.scopeType === ScopeType.TENANT) {
          for (const key of permKeys) {
            tenantPermissions.add(key);
          }
        } else if (assignment.scopeType === ScopeType.COMPANY && assignment.companyId) {
          companyPermissions[assignment.companyId] ??= new Set<string>();
          for (const key of permKeys) {
            companyPermissions[assignment.companyId]!.add(key);
          }
        } else if (assignment.scopeType === ScopeType.BRANCH && assignment.branchId) {
          branchPermissions[assignment.branchId] ??= new Set<string>();
          for (const key of permKeys) {
            branchPermissions[assignment.branchId]!.add(key);
          }
        }
      }

      return {
        tenantId,
        membershipId: membership.id,
        isOwner: membership.isOwner,
        maxRank,
        tenantPermissions: Array.from(tenantPermissions),
        companyPermissions: Object.fromEntries(
          Object.entries(companyPermissions).map(([k, set]) => [k, Array.from(set)]),
        ),
        branchPermissions: Object.fromEntries(
          Object.entries(branchPermissions).map(([k, set]) => [k, Array.from(set)]),
        ),
        branchToCompany,
      };
    });
  }

  getEffectivePermissions(
    scope: ResolvedAuthorizationScope,
    target?: { companyId?: string; branchId?: string },
  ): Set<string> {
    const effective = new Set<string>(scope.tenantPermissions);

    if (target?.branchId) {
      const actualCompanyId = scope.branchToCompany[target.branchId];
      if (target.companyId && actualCompanyId && actualCompanyId !== target.companyId) {
        // Branch does not belong to specified company; deny elevated scoped permissions
        return new Set<string>();
      }

      const resolvedCompanyId = target.companyId ?? actualCompanyId;
      if (resolvedCompanyId && scope.companyPermissions[resolvedCompanyId]) {
        for (const p of scope.companyPermissions[resolvedCompanyId]!) {
          effective.add(p);
        }
      }

      if (scope.branchPermissions[target.branchId]) {
        for (const p of scope.branchPermissions[target.branchId]!) {
          effective.add(p);
        }
      }
      return effective;
    }

    if (target?.companyId && scope.companyPermissions[target.companyId]) {
      for (const p of scope.companyPermissions[target.companyId]!) {
        effective.add(p);
      }
    }

    return effective;
  }

  hasPermissions(
    scope: ResolvedAuthorizationScope,
    required: string[],
    target?: { companyId?: string; branchId?: string },
  ): boolean {
    if (required.length === 0) {
      return true;
    }

    // Check strict branch->company hierarchy match when both are provided
    if (target?.branchId && target?.companyId) {
      const mappedCompany = scope.branchToCompany[target.branchId];
      if (mappedCompany && mappedCompany !== target.companyId) {
        return false;
      }
    }

    const effective = this.getEffectivePermissions(scope, target);
    return required.every((perm) => effective.has(perm));
  }

  listPlatformPermissions(_userId: string) {
    return this.prisma.withSystemContext(async (tx) => {
      await this.ensurePermissionsCatalog(tx);
      return tx.permission.findMany({
        where: {},
        orderBy: [{ category: 'asc' }, { key: 'asc' }],
      });
    });
  }

  listTenantRoles(tenantId: string, actorUserId: string) {
    return this.prisma.withRlsContext({ userId: actorUserId, tenantId }, (tx) =>
      tx.role.findMany({
        where: { tenantId },
        orderBy: { rank: 'desc' },
        include: {
          rolePermissions: {
            include: {
              permission: true,
            },
          },
          _count: {
            select: { assignments: true },
          },
        },
      }),
    );
  }

  async createRole(
    tenantId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    dto: CreateRoleDto,
    meta: RequestClientMeta,
  ) {
    const requestedRank = dto.rank ?? 20;
    if (!actorScope.isOwner && requestedRank >= actorScope.maxRank) {
      throw new ForbiddenException(
        'Cannot create a role with rank equal to or exceeding your own rank',
      );
    }

    const actorPerms = new Set(actorScope.tenantPermissions);
    if (!actorScope.isOwner) {
      const unauthorizedPerms = dto.permissionKeys.filter((p) => !actorPerms.has(p));
      if (unauthorizedPerms.length > 0) {
        throw new ForbiddenException(
          `Cannot grant permissions you do not hold: ${unauthorizedPerms.join(', ')}`,
        );
      }
    }

    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.role.findUnique({
        where: { tenantId_key: { tenantId, key: dto.key } },
      });
      if (existing) {
        throw new ConflictException(`Role '${dto.key}' already exists in this tenant`);
      }

      const permMap = await this.ensurePermissionsCatalog(tx);
      const unknownPerms = dto.permissionKeys.filter((k) => !permMap.has(k));
      if (unknownPerms.length > 0) {
        throw new BadRequestException(`Unknown permission keys: ${unknownPerms.join(', ')}`);
      }

      const role = await tx.role.create({
        data: {
          tenantId,
          key: dto.key,
          name: dto.name,
          description: dto.description,
          isSystem: false,
          rank: requestedRank,
        },
      });

      await tx.rolePermission.createMany({
        data: dto.permissionKeys.map((k) => ({
          tenantId,
          roleId: role.id,
          permissionId: permMap.get(k)!,
        })),
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'ROLE_CREATED',
          resourceType: 'role',
          resourceId: role.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { key: role.key, rank: role.rank, permissionKeys: dto.permissionKeys },
        },
        tx,
      );

      return tx.role.findUnique({
        where: { id: role.id },
        include: { rolePermissions: { include: { permission: true } } },
      });
    });
  }

  async updateRolePermissions(
    tenantId: string,
    roleId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    dto: UpdateRolePermissionsDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const role = await tx.role.findFirst({
        where: { id: roleId, tenantId },
      });
      if (!role) {
        throw new NotFoundException(`Role ${roleId} was not found in tenant ${tenantId}`);
      }
      if (role.key === SYSTEM_ROLE_KEYS.OWNER) {
        throw new UnprocessableEntityException('System OWNER role permissions cannot be altered');
      }
      if (!actorScope.isOwner && role.rank >= actorScope.maxRank) {
        throw new ForbiddenException('Cannot modify a role equal to or above your rank');
      }

      if (!actorScope.isOwner) {
        const actorPerms = new Set(actorScope.tenantPermissions);
        const disallowed = dto.permissionKeys.filter((k) => !actorPerms.has(k));
        if (disallowed.length > 0) {
          throw new ForbiddenException(
            `Cannot grant permissions you do not hold: ${disallowed.join(', ')}`,
          );
        }
      }

      const permMap = await this.ensurePermissionsCatalog(tx);
      const unknown = dto.permissionKeys.filter((k) => !permMap.has(k));
      if (unknown.length > 0) {
        throw new BadRequestException(`Unknown permission keys: ${unknown.join(', ')}`);
      }

      await tx.rolePermission.deleteMany({
        where: { tenantId, roleId: role.id },
      });

      await tx.rolePermission.createMany({
        data: dto.permissionKeys.map((k) => ({
          tenantId,
          roleId: role.id,
          permissionId: permMap.get(k)!,
        })),
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'ROLE_PERMISSIONS_UPDATED',
          resourceType: 'role',
          resourceId: role.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { permissionKeys: dto.permissionKeys },
        },
        tx,
      );

      return tx.role.findUnique({
        where: { id: role.id },
        include: { rolePermissions: { include: { permission: true } } },
      });
    });
  }

  async deleteRole(
    tenantId: string,
    roleId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const role = await tx.role.findFirst({ where: { id: roleId, tenantId } });
      if (!role) {
        throw new NotFoundException(`Role ${roleId} not found`);
      }
      if (role.isSystem) {
        throw new UnprocessableEntityException('System roles cannot be deleted');
      }
      if (!actorScope.isOwner && role.rank >= actorScope.maxRank) {
        throw new ForbiddenException('Cannot delete a role equal to or above your rank');
      }

      await tx.role.delete({ where: { id: role.id } });
      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'ROLE_DELETED',
          resourceType: 'role',
          resourceId: roleId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { deleted: true, roleId };
    });
  }

  listMembers(tenantId: string, actorUserId: string) {
    return this.prisma.withRlsContext({ userId: actorUserId, tenantId }, (tx) =>
      tx.tenantMembership.findMany({
        where: { tenantId },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              firstName: true,
              lastName: true,
              displayName: true,
              avatarUrl: true,
              status: true,
            },
          },
          roleAssignments: {
            include: {
              role: {
                select: { id: true, key: true, name: true, rank: true },
              },
              company: {
                select: { id: true, code: true, displayName: true },
              },
              branch: {
                select: { id: true, code: true, name: true },
              },
            },
          },
        },
        orderBy: { joinedAt: 'asc' },
      }),
    );
  }

  async validateScopeTargetAndEscalation(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      roleId: string;
      scopeType: ScopeType;
      companyId?: string;
      branchId?: string;
      actorScope: ResolvedAuthorizationScope;
    },
  ) {
    const { tenantId, roleId, scopeType, companyId, branchId, actorScope } = params;

    if (scopeType === ScopeType.TENANT && (companyId || branchId)) {
      throw new BadRequestException('TENANT scope assignment must not include companyId or branchId');
    }
    if (scopeType === ScopeType.COMPANY && (!companyId || branchId)) {
      throw new BadRequestException('COMPANY scope assignment requires companyId and no branchId');
    }
    if (scopeType === ScopeType.BRANCH && (!companyId || !branchId)) {
      throw new BadRequestException('BRANCH scope assignment requires both companyId and branchId');
    }

    if (companyId) {
      const company = await tx.company.findFirst({
        where: { id: companyId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new NotFoundException(`Company ${companyId} not found in tenant ${tenantId}`);
      }
    }

    if (branchId) {
      const branch = await tx.branch.findFirst({
        where: { id: branchId, companyId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!branch) {
        throw new NotFoundException(
          `Branch ${branchId} not found for company ${companyId} in tenant ${tenantId}`,
        );
      }
    }

    const role = await tx.role.findFirst({
      where: { id: roleId, tenantId },
      include: {
        rolePermissions: {
          include: { permission: { select: { key: true } } },
        },
      },
    });
    if (!role) {
      throw new NotFoundException(`Role ${roleId} not found in tenant ${tenantId}`);
    }

    // Actor must hold role:assign (or member:invite for invites) at the target scope
    const targetEffectivePerms = this.getEffectivePermissions(actorScope, { companyId, branchId });
    const rolePermKeys = role.rolePermissions.map((rp) => rp.permission.key);

    if (!actorScope.isOwner) {
      if (role.rank >= actorScope.maxRank) {
        throw new ForbiddenException(
          'Cannot assign or invite into a role with rank equal to or higher than your own',
        );
      }
      const unheld = rolePermKeys.filter((k) => !targetEffectivePerms.has(k));
      if (unheld.length > 0) {
        throw new ForbiddenException(
          `Role escalation denied: you lack permissions [${unheld.join(', ')}] at this scope`,
        );
      }
    }

    return role;
  }

  async assignRoleToMember(
    tenantId: string,
    membershipId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    dto: AssignRoleDto,
    meta: RequestClientMeta,
  ) {
    const scopeType = dto.scopeType ?? ScopeType.TENANT;

    if (
      !this.hasPermissions(actorScope, [PERMISSION_KEYS.ROLE_ASSIGN], {
        companyId: dto.companyId,
        branchId: dto.branchId,
      })
    ) {
      throw new ForbiddenException('Insufficient permissions to assign roles at the requested scope');
    }

    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const membership = await tx.tenantMembership.findFirst({
        where: { id: membershipId, tenantId },
      });
      if (!membership) {
        throw new NotFoundException(`Membership ${membershipId} not found in tenant ${tenantId}`);
      }

      const role = await this.validateScopeTargetAndEscalation(tx, {
        tenantId,
        roleId: dto.roleId,
        scopeType,
        companyId: dto.companyId,
        branchId: dto.branchId,
        actorScope,
      });

      const assignment = await tx.membershipRoleAssignment.create({
        data: {
          tenantId,
          membershipId: membership.id,
          roleId: role.id,
          scopeType,
          companyId: dto.companyId ?? null,
          branchId: dto.branchId ?? null,
          assignedByUserId: actor.userId,
          expiresAt: dto.expiresAt ? new Date(dto.expiresAt) : null,
        },
        include: {
          role: true,
          company: true,
          branch: true,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: dto.companyId ?? null,
          branchId: dto.branchId ?? null,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'MEMBER_ROLE_ASSIGNED',
          resourceType: 'membership_role_assignment',
          resourceId: assignment.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: {
            targetMembershipId: membership.id,
            roleKey: role.key,
            scopeType,
          },
        },
        tx,
      );

      return assignment;
    });
  }

  async revokeRoleAssignment(
    tenantId: string,
    membershipId: string,
    assignmentId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const assignment = await tx.membershipRoleAssignment.findFirst({
        where: { id: assignmentId, membershipId, tenantId },
        include: { role: true, membership: true },
      });
      if (!assignment) {
        throw new NotFoundException('Role assignment not found');
      }

      if (
        !this.hasPermissions(actorScope, [PERMISSION_KEYS.ROLE_ASSIGN], {
          companyId: assignment.companyId ?? undefined,
          branchId: assignment.branchId ?? undefined,
        })
      ) {
        throw new ForbiddenException('Insufficient scope permissions to revoke this role assignment');
      }

      if (!actorScope.isOwner && assignment.role.rank >= actorScope.maxRank) {
        throw new ForbiddenException('Cannot revoke a role equal to or above your own rank');
      }

      if (assignment.role.key === SYSTEM_ROLE_KEYS.OWNER) {
        const ownerCount = await tx.membershipRoleAssignment.count({
          where: { tenantId, role: { key: SYSTEM_ROLE_KEYS.OWNER } },
        });
        if (ownerCount <= 1) {
          throw new UnprocessableEntityException('Cannot remove the last OWNER of a tenant');
        }
      }

      await tx.membershipRoleAssignment.delete({ where: { id: assignment.id } });

      await this.auditService.record(
        {
          tenantId,
          companyId: assignment.companyId,
          branchId: assignment.branchId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'MEMBER_ROLE_REVOKED',
          resourceType: 'membership_role_assignment',
          resourceId: assignment.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return { revoked: true, assignmentId };
    });
  }

  async updateMemberStatus(
    tenantId: string,
    membershipId: string,
    actor: AuthenticatedUser,
    actorScope: ResolvedAuthorizationScope,
    dto: UpdateMemberStatusDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const target = await tx.tenantMembership.findFirst({
        where: { id: membershipId, tenantId },
      });
      if (!target) {
        throw new NotFoundException('Member not found');
      }
      if (target.userId === actor.userId && dto.status !== MembershipStatus.ACTIVE) {
        throw new UnprocessableEntityException('Cannot suspend or remove your own membership');
      }
      if (target.isOwner && !actorScope.isOwner) {
        throw new ForbiddenException('Only a tenant owner can modify an owner membership');
      }

      const updated = await tx.tenantMembership.update({
        where: { id: target.id },
        data: { status: dto.status },
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'MEMBER_STATUS_UPDATED',
          resourceType: 'tenant_membership',
          resourceId: target.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { status: dto.status },
        },
        tx,
      );

      return updated;
    });
  }
}
