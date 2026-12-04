import { Injectable, NotFoundException } from '@nestjs/common';
import { AuditOutcome, Prisma } from '@prisma/client';
import { PERMISSION_KEYS } from '@salesflow/shared';
import { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RequestClientMeta } from '../../auth/services/auth.service';
import { CreateCompanyDto, UpdateCompanyDto } from '../dto/company.dto';

@Injectable()
export class CompaniesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async findAllByTenant(
    tenantId: string,
    userId: string,
    scope: ResolvedAuthorizationScope,
    query: PaginationQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const hasTenantRead = scope.tenantPermissions.includes(PERMISSION_KEYS.COMPANY_READ);
    const allowedCompanyIds = new Set<string>();
    if (!hasTenantRead) {
      for (const [companyId, perms] of Object.entries(scope.companyPermissions)) {
        if (perms.includes(PERMISSION_KEYS.COMPANY_READ)) {
          allowedCompanyIds.add(companyId);
        }
      }
      for (const [branchId, perms] of Object.entries(scope.branchPermissions)) {
        if (perms.includes(PERMISSION_KEYS.COMPANY_READ)) {
          const cid = scope.branchToCompany[branchId];
          if (cid) allowedCompanyIds.add(cid);
        }
      }
    }

    const where: Prisma.CompanyWhereInput = {
      tenantId,
      deletedAt: null,
      ...(!hasTenantRead
        ? {
            id: {
              in:
                allowedCompanyIds.size > 0
                  ? Array.from(allowedCompanyIds)
                  : ['00000000-0000-0000-0000-000000000000'],
            },
          }
        : {}),
      ...(query.search
        ? {
            OR: [
              { code: { contains: query.search, mode: 'insensitive' } },
              { displayName: { contains: query.search, mode: 'insensitive' } },
              { legalName: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    return this.prisma.withRlsContext({ userId, tenantId }, async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }

      const [items, total] = await Promise.all([
        tx.company.findMany({
          where,
          skip,
          take: limit,
          orderBy: { createdAt: 'asc' },
          include: {
            _count: {
              select: {
                branches: { where: { deletedAt: null } },
              },
            },
          },
        }),
        tx.company.count({ where }),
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

  async findOne(tenantId: string, companyId: string, userId: string) {
    return this.prisma.withRlsContext({ userId, tenantId, companyId }, async (tx) => {
      const company = await tx.company.findFirst({
        where: { id: companyId, tenantId, deletedAt: null },
        include: {
          branches: {
            where: { deletedAt: null },
            orderBy: { createdAt: 'asc' },
          },
        },
      });

      if (!company) {
        throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
      }

      return company;
    });
  }

  async create(
    tenantId: string,
    actor: AuthenticatedUser,
    dto: CreateCompanyDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }

      const created = await tx.company.create({
        data: {
          tenantId,
          code: dto.code,
          legalName: dto.legalName,
          displayName: dto.displayName,
          taxId: dto.taxId,
          registrationNo: dto.registrationNo,
          countryCode: dto.countryCode,
          baseCurrency: dto.baseCurrency,
          fiscalYearStartMonth: dto.fiscalYearStartMonth,
          timezone: dto.timezone,
          status: dto.status,
          settings: (dto.settings ?? {}) as Prisma.InputJsonValue,
        },
      });

      await this.auditService.record(
        {
          tenantId,
          companyId: created.id,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'COMPANY_CREATED',
          resourceType: 'company',
          resourceId: created.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { code: created.code },
        },
        tx,
      );

      return created;
    });
  }

  async update(
    tenantId: string,
    companyId: string,
    actor: AuthenticatedUser,
    dto: UpdateCompanyDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId },
      async (tx) => {
        const existing = await tx.company.findFirst({
          where: { id: companyId, tenantId, deletedAt: null },
          select: { id: true },
        });
        if (!existing) {
          throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
        }

        const updated = await tx.company.update({
          where: { id: companyId },
          data: {
            ...(dto.code !== undefined ? { code: dto.code } : {}),
            ...(dto.legalName !== undefined ? { legalName: dto.legalName } : {}),
            ...(dto.displayName !== undefined ? { displayName: dto.displayName } : {}),
            ...(dto.taxId !== undefined ? { taxId: dto.taxId } : {}),
            ...(dto.registrationNo !== undefined ? { registrationNo: dto.registrationNo } : {}),
            ...(dto.countryCode !== undefined ? { countryCode: dto.countryCode } : {}),
            ...(dto.baseCurrency !== undefined ? { baseCurrency: dto.baseCurrency } : {}),
            ...(dto.fiscalYearStartMonth !== undefined
              ? { fiscalYearStartMonth: dto.fiscalYearStartMonth }
              : {}),
            ...(dto.timezone !== undefined ? { timezone: dto.timezone } : {}),
            ...(dto.status !== undefined ? { status: dto.status } : {}),
            ...(dto.settings !== undefined
              ? { settings: dto.settings as Prisma.InputJsonValue }
              : {}),
          },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'COMPANY_UPDATED',
            resourceType: 'company',
            resourceId: companyId,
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
