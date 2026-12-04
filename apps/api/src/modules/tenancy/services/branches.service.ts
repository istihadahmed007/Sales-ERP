import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditOutcome, Prisma } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { CreateBranchDto, UpdateBranchDto } from '../dto/branch.dto';

@Injectable()
export class BranchesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async findAllByCompany(
    tenantId: string,
    companyId: string,
    userId: string,
    scope: ResolvedAuthorizationScope,
    query: PaginationQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const hasCompanyWideRead =
      scope.tenantPermissions.includes(PERMISSION_KEYS.BRANCH_READ) ||
      (scope.companyPermissions[companyId]?.includes(PERMISSION_KEYS.BRANCH_READ) ?? false);

    const allowedBranchIds = new Set<string>();
    if (!hasCompanyWideRead) {
      for (const [branchId, perms] of Object.entries(scope.branchPermissions)) {
        if (
          perms.includes(PERMISSION_KEYS.BRANCH_READ) &&
          scope.branchToCompany[branchId] === companyId
        ) {
          allowedBranchIds.add(branchId);
        }
      }
    }

    const where: Prisma.BranchWhereInput = {
      tenantId,
      companyId,
      deletedAt: null,
      ...(!hasCompanyWideRead
        ? {
            id: {
              in:
                allowedBranchIds.size > 0
                  ? Array.from(allowedBranchIds)
                  : ['00000000-0000-0000-0000-000000000000'],
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { name: { contains: query.search, mode: 'insensitive' } },
              { city: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext({ userId, tenantId, companyId }, async (tx) => {
      const company = await tx.company.findFirst({
        where: { id: companyId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
      }

      const [items, total] = await Promise.all([
        tx.branch.findMany({
          where,
          skip,
          take: limit,
          orderBy: [{ isHeadquarters: 'desc' }, { createdAt: 'asc' }],
        }),
        tx.branch.count({ where }),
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

  async findOne(tenantId: string, companyId: string, branchId: string, userId: string) {
    return this.prisma.withRlsContext(
      { userId, tenantId, companyId, branchId },
      async (tx) => {
        const branch = await tx.branch.findFirst({
          where: { id: branchId, companyId, tenantId, deletedAt: null },
        });

        if (!branch) {
          throw new NotFoundException(
            `Branch ${branchId} was not found for company ${companyId} in tenant ${tenantId}`,
          );
        }

        return branch;
      },
    );
  }

  async create(
    tenantId: string,
    companyId: string,
    actor: AuthenticatedUser,
    dto: CreateBranchDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId },
      async (tx) => {
        const company = await tx.company.findFirst({
          where: { id: companyId, tenantId, deletedAt: null },
          select: { id: true },
        });
        if (!company) {
          throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
        }

        if (dto.isHeadquarters) {
          await tx.branch.updateMany({
            where: { tenantId, companyId, isHeadquarters: true },
            data: { isHeadquarters: false },
          });
        }

        const created = await tx.branch.create({
          data: {
            tenantId,
            companyId,
            code: dto.code,
            name: dto.name,
            type: dto.type,
            status: dto.status,
            isHeadquarters: dto.isHeadquarters ?? false,
            timezone: dto.timezone,
            phone: dto.phone,
            email: dto.email,
            addressLine1: dto.addressLine1,
            addressLine2: dto.addressLine2,
            city: dto.city,
            stateProvince: dto.stateProvince,
            postalCode: dto.postalCode,
            countryCode: dto.countryCode,
            settings: (dto.settings ?? {}) as Prisma.InputJsonValue,
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId,
            branchId: created.id,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'BRANCH_CREATED',
            resourceType: 'branch',
            resourceId: created.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { code: created.code, type: created.type },
          },
          tx,
        );

        return created;
      },
    );
  }

  async update(
    tenantId: string,
    companyId: string,
    branchId: string,
    actor: AuthenticatedUser,
    dto: UpdateBranchDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId, branchId },
      async (tx) => {
        const existing = await tx.branch.findFirst({
          where: { id: branchId, companyId, tenantId, deletedAt: null },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException(
            `Branch ${branchId} was not found for company ${companyId} in tenant ${tenantId}`,
          );
        }

        if (dto.isHeadquarters) {
          await tx.branch.updateMany({
            where: { tenantId, companyId, isHeadquarters: true, NOT: { id: branchId } },
            data: { isHeadquarters: false },
          });
        }

        const updated = await tx.branch.update({
          where: { id: branchId },
          data: {
            ...(dto.code !== undefined ? { code: dto.code } : {}),
            ...(dto.name !== undefined ? { name: dto.name } : {}),
            ...(dto.type !== undefined ? { type: dto.type } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.isHeadquarters !== undefined ? { isHeadquarters: dto.isHeadquarters } : {}),
            ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
            ...(dto.phone !== undefined ? { phone: dto.phone } : {}),
            ...(dto.email !== undefined ? { email: dto.email } : {}),
            ...(dto.addressLine1 !== undefined ? { addressLine1: dto.addressLine1 } : {}),
            ...(dto.addressLine2 !== undefined ? { addressLine2: dto.addressLine2 } : {}),
            ...(dto.city !== undefined ? { city: dto.city } : {}),
            ...(dto.stateProvince !== undefined ? { stateProvince: dto.stateProvince } : {}),
            ...(dto.postalCode !== undefined ? { postalCode: dto.postalCode } : {}),
            ...(dto.countryCode !== undefined ? { countryCode: dto.countryCode } : {}),
            ...(dto.settings !== undefined
              ? { settings: dto.settings as Prisma.InputJsonValue }
              : {}),
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId,
            branchId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'BRANCH_UPDATED',
            resourceType: 'branch',
            resourceId: branchId,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
          },
          tx,
        );

        return updated;
      },
    );
  }
}
