import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditOutcome, MembershipStatus, ModuleInstallStatus, Prisma, ScopeType } from '@prisma/client';
import { BUSINESS_MODULE_KEYS } from '@salesflow/shared';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { QueueService } from '../../../infrastructure/queue/queue.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { RbacService } from '../../rbac/services/rbac.service';
import { CreateTenantDto, UpdateTenantDto } from '../dto/tenant.dto';

@Injectable()
export class TenantsService {
  constructor(
    @InjectPinoLogger(TenantsService.name)
    private readonly logger: PinoLogger,
    private readonly prisma: PrismaService,
    private readonly queueService: QueueService,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
  ) {}

  async findAllForUser(userId: string, query: PaginationQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.TenantWhereInput = {
      deletedAt: null,
      memberships: {
        some: {
          userId,
          status: MembershipStatus.ACTIVE,
        },
      },
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { slug: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext({ userId }, async (tx) => {
      const [items, total] = await Promise.all([
        tx.tenant.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'desc' },
          include: {
            _count: {
              select: {
                companies: { where: { deletedAt: null } },
                branches: { where: { deletedAt: null } },
                tenantModules: true,
              },
            },
          },
        }),
        tx.tenant.count({ where }),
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
    });
  }

  async findOne(tenantId: string, userId: string) {
    return this.prisma.withRlsContext({ userId, tenantId }, async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        include: {
          companies: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
          },
          tenantModules: {
            include: { module: true },
          },
        },
      });

      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }

      return tenant;
    });
  }

  async create(actor: AuthenticatedUser, dto: CreateTenantDto, meta: RequestClientMeta) {
    const created = await this.prisma.withRlsContext({ userId: actor.userId }, async (tx) => {
      const existing = await tx.tenant.findUnique({
        where: { slug: dto.slug },
        select: { id: true },
      });

      if (existing) {
        throw new ConflictException(`Tenant slug '${dto.slug}' is already in use`);
      }

      const tenant = await tx.tenant.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          plan: dto.plan,
          status: dto.status,
          defaultLocale: dto.defaultLocale,
          defaultTimezone: dto.defaultTimezone,
          defaultCurrency: dto.defaultCurrency,
          isDemo: Boolean(actor.isDemo),
          metadata: (dto.metadata ?? {}) as Prisma.InputJsonValue,
        },
      });

      const coreModule = await tx.businessModule.findUnique({
        where: { key: BUSINESS_MODULE_KEYS.CORE_PLATFORM },
      });

      if (coreModule) {
        await tx.tenantModule.create({
          data: {
            tenantId: tenant.id,
            moduleId: coreModule.id,
            status: ModuleInstallStatus.ENABLED,
            enabledAt: new Date(),
          },
        });
      }

      const { ownerRoleId } = await this.rbacService.seedTenantDefaultRoles(tx, tenant.id);

      const membership = await tx.tenantMembership.create({
        data: {
          tenantId: tenant.id,
          userId: actor.userId,
          status: MembershipStatus.ACTIVE,
          isOwner: true,
        },
      });

      await tx.membershipRoleAssignment.create({
        data: {
          tenantId: tenant.id,
          membershipId: membership.id,
          roleId: ownerRoleId,
          scopeType: ScopeType.TENANT,
          assignedByUserId: actor.userId,
        },
      });

      await this.auditService.record(
        {
          tenantId: tenant.id,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TENANT_CREATED',
          resourceType: 'tenant',
          resourceId: tenant.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { slug: tenant.slug, plan: tenant.plan },
        },
        tx,
      );

      return tenant;
    });

    try {
      await Promise.race([
        this.queueService.enqueueTenantProvisioned(created.id, created.slug),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Queue enqueue timed out')), 1000),
        ),
      ]);
    } catch (error) {
      this.logger.warn(
        {
          tenantId: created.id,
          err: error instanceof Error ? error.message : error,
        },
        'Tenant provisioned event enqueue skipped (queue unavailable)',
      );
    }

    return created;
  }

  async update(
    tenantId: string,
    actor: AuthenticatedUser,
    dto: UpdateTenantDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }

      const updated = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name } : {}),
          ...(dto.slug !== undefined ? { slug: dto.slug } : {}),
          ...(dto.plan !== undefined ? { plan: dto.plan } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
          ...(dto.defaultLocale !== undefined ? { defaultLocale: dto.defaultLocale } : {}),
          ...(dto.defaultTimezone !== undefined ? { defaultTimezone: dto.defaultTimezone } : {}),
          ...(dto.defaultCurrency !== undefined ? { defaultCurrency: dto.defaultCurrency } : {}),
          ...(dto.metadata !== undefined ? { metadata: dto.metadata as Prisma.InputJsonValue } : {}),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TENANT_UPDATED',
          resourceType: 'tenant',
          resourceId: tenantId,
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

  async archive(tenantId: string, actor: AuthenticatedUser, meta: RequestClientMeta) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const existing = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!existing) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }

      const archived = await tx.tenant.update({
        where: { id: tenantId },
        data: {
          status: 'ARCHIVED',
          deletedAt: new Date(),
        },
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TENANT_ARCHIVED',
          resourceType: 'tenant',
          resourceId: tenantId,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
        },
        tx,
      );

      return archived;
    });
  }
}
