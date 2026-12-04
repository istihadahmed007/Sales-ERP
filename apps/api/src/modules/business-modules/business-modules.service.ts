import {
  BadRequestException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { AuditOutcome, ModuleInstallStatus, Prisma } from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { RequestClientMeta } from '../auth/services/auth.service';
import { UpsertCompanyModuleDto, UpsertTenantModuleDto } from './dto/business-module.dto';

@Injectable()
export class BusinessModulesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  listCatalog() {
    return this.prisma.withSystemContext((tx) =>
      tx.businessModule.findMany({
        where: { isActive: true },
        orderBy: [{ isCore: 'desc' }, { category: 'asc' }, { key: 'asc' }],
      }),
    );
  }

  async listTenantModules(tenantId: string, userId: string) {
    return this.prisma.withRlsContext({ userId, tenantId }, async (tx) => {
      const tenant = await tx.tenant.findFirst({
        where: { id: tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }

      return tx.tenantModule.findMany({
        where: { tenantId },
        include: { module: true },
        orderBy: { createdAt: 'asc' },
      });
    });
  }

  async upsertTenantModule(
    tenantId: string,
    actor: AuthenticatedUser,
    dto: UpsertTenantModuleDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext({ userId: actor.userId, tenantId }, async (tx) => {
      const [tenant, mod] = await Promise.all([
        tx.tenant.findFirst({
          where: { id: tenantId, deletedAt: null },
          select: { id: true },
        }),
        tx.businessModule.findUnique({
          where: { key: dto.moduleKey },
        }),
      ]);

      if (!tenant) {
        throw new NotFoundException(`Tenant ${tenantId} was not found`);
      }
      if (!mod || !mod.isActive) {
        throw new NotFoundException(`Business module '${dto.moduleKey}' was not found or inactive`);
      }

      const nextStatus = dto.status ?? ModuleInstallStatus.ENABLED;
      if (mod.isCore && nextStatus === ModuleInstallStatus.DISABLED) {
        throw new UnprocessableEntityException(
          `Core platform module '${mod.key}' cannot be disabled`,
        );
      }

      if (
        (nextStatus === ModuleInstallStatus.ENABLED || nextStatus === ModuleInstallStatus.TRIAL) &&
        mod.dependsOnKeys.length > 0
      ) {
        const enabledDependencies = await tx.tenantModule.findMany({
          where: {
            tenantId,
            status: { in: [ModuleInstallStatus.ENABLED, ModuleInstallStatus.TRIAL] },
            module: { key: { in: mod.dependsOnKeys } },
          },
          include: { module: { select: { key: true } } },
        });

        const satisfied = new Set(enabledDependencies.map((d) => d.module.key));
        const missing = mod.dependsOnKeys.filter((k) => !satisfied.has(k));
        if (missing.length > 0) {
          throw new BadRequestException(
            `Cannot enable '${mod.key}' before required modules: ${missing.join(', ')}`,
          );
        }
      }

      const now = new Date();
      const result = await tx.tenantModule.upsert({
        where: {
          tenantId_moduleId: {
            tenantId,
            moduleId: mod.id,
          },
        },
        update: {
          status: nextStatus,
          enabledAt:
            nextStatus === ModuleInstallStatus.ENABLED || nextStatus === ModuleInstallStatus.TRIAL
              ? now
              : undefined,
          disabledAt: nextStatus === ModuleInstallStatus.DISABLED ? now : null,
          ...(dto.config !== undefined ? { config: dto.config as Prisma.InputJsonValue } : {}),
        },
        create: {
          tenantId,
          moduleId: mod.id,
          status: nextStatus,
          enabledAt:
            nextStatus === ModuleInstallStatus.ENABLED || nextStatus === ModuleInstallStatus.TRIAL
              ? now
              : null,
          disabledAt: nextStatus === ModuleInstallStatus.DISABLED ? now : null,
          config: (dto.config ?? {}) as Prisma.InputJsonValue,
        },
        include: { module: true },
      });

      await this.auditService.record(
        {
          tenantId,
          actorUserId: actor.userId,
          actorSessionId: actor.sessionId,
          action: 'TENANT_MODULE_UPDATED',
          resourceType: 'tenant_module',
          resourceId: result.id,
          outcome: AuditOutcome.SUCCESS,
          ipAddress: meta.ipAddress,
          userAgent: meta.userAgent,
          requestId: meta.requestId,
          metadata: { moduleKey: mod.key, status: nextStatus },
        },
        tx,
      );

      return result;
    });
  }

  async listCompanyModules(tenantId: string, companyId: string, userId: string) {
    return this.prisma.withRlsContext({ userId, tenantId, companyId }, async (tx) => {
      const company = await tx.company.findFirst({
        where: { id: companyId, tenantId, deletedAt: null },
        select: { id: true },
      });
      if (!company) {
        throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
      }

      return tx.companyModule.findMany({
        where: { tenantId, companyId },
        include: { module: true },
        orderBy: { createdAt: 'asc' },
      });
    });
  }

  async upsertCompanyModule(
    tenantId: string,
    companyId: string,
    actor: AuthenticatedUser,
    dto: UpsertCompanyModuleDto,
    meta: RequestClientMeta,
  ) {
    return this.prisma.withRlsContext(
      { userId: actor.userId, tenantId, companyId },
      async (tx) => {
        const [company, mod] = await Promise.all([
          tx.company.findFirst({
            where: { id: companyId, tenantId, deletedAt: null },
            select: { id: true },
          }),
          tx.businessModule.findUnique({
            where: { key: dto.moduleKey },
          }),
        ]);

        if (!company) {
          throw new NotFoundException(`Company ${companyId} was not found in tenant ${tenantId}`);
        }
        if (!mod || !mod.isActive) {
          throw new NotFoundException(
            `Business module '${dto.moduleKey}' was not found or inactive`,
          );
        }

        if (dto.isEnabled) {
          const tenantModule = await tx.tenantModule.findUnique({
            where: {
              tenantId_moduleId: {
                tenantId,
                moduleId: mod.id,
              },
            },
          });
          if (
            !tenantModule ||
            (tenantModule.status !== ModuleInstallStatus.ENABLED &&
              tenantModule.status !== ModuleInstallStatus.TRIAL)
          ) {
            await tx.tenantModule.upsert({
              where: {
                tenantId_moduleId: {
                  tenantId,
                  moduleId: mod.id,
                },
              },
              update: {
                status: ModuleInstallStatus.ENABLED,
                enabledAt: new Date(),
                disabledAt: null,
              },
              create: {
                tenantId,
                moduleId: mod.id,
                status: ModuleInstallStatus.ENABLED,
                enabledAt: new Date(),
                config: {},
              },
            });
          }
        }

        const result = await tx.companyModule.upsert({
          where: {
            companyId_moduleId: {
              companyId,
              moduleId: mod.id,
            },
          },
          update: {
            isEnabled: dto.isEnabled,
            ...(dto.configOverride !== undefined
              ? { configOverride: dto.configOverride as Prisma.InputJsonValue }
              : {}),
          },
          create: {
            tenantId,
            companyId,
            moduleId: mod.id,
            isEnabled: dto.isEnabled,
            configOverride: (dto.configOverride ?? {}) as Prisma.InputJsonValue,
          },
          include: { module: true },
        });

        await this.auditService.record(
          {
            tenantId,
            companyId,
            actorUserId: actor.userId,
            actorSessionId: actor.sessionId,
            action: 'COMPANY_MODULE_UPDATED',
            resourceType: 'company_module',
            resourceId: result.id,
            outcome: AuditOutcome.SUCCESS,
            ipAddress: meta.ipAddress,
            userAgent: meta.userAgent,
            requestId: meta.requestId,
            metadata: { moduleKey: mod.key, isEnabled: dto.isEnabled },
          },
          tx,
        );

        return result;
      },
    );
  }
}
