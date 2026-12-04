import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ModuleInstallStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { REQUIRED_MODULE_KEY } from '../decorators/require-module.decorator';
import { RequestWithContext } from '../decorators/tenant-context.decorator';

/**
 * Enforces tenant and company-level business module activation.
 * Once any company in the tenant activates a module via CompanyModule,
 * sibling companies without explicit activation are blocked unless they opt in.
 */
export async function assertCompanyModuleActiveInTx(
  tx: Prisma.TransactionClient,
  tenantId: string,
  companyId: string | null | undefined,
  requiredModuleKey: string,
): Promise<void> {
  const tenantModule = await tx.tenantModule.findFirst({
    where: {
      tenantId,
      status: { in: [ModuleInstallStatus.ENABLED, ModuleInstallStatus.TRIAL] },
      module: { key: requiredModuleKey, isActive: true },
    },
    select: { id: true, moduleId: true },
  });

  if (!tenantModule) {
    throw new ForbiddenException(
      `Business module '${requiredModuleKey}' is not enabled for this tenant`,
    );
  }

  if (companyId) {
    const companyOverride = await tx.companyModule.findUnique({
      where: {
        companyId_moduleId: {
          companyId,
          moduleId: tenantModule.moduleId,
        },
      },
      select: { isEnabled: true },
    });

    if (companyOverride) {
      if (!companyOverride.isEnabled) {
        throw new ForbiddenException(
          `Business module '${requiredModuleKey}' is disabled for company ${companyId}`,
        );
      }
      return;
    }

    const activatedCompaniesCount = await tx.companyModule.count({
      where: {
        tenantId,
        moduleId: tenantModule.moduleId,
        isEnabled: true,
      },
    });

    if (activatedCompaniesCount > 0) {
      throw new ForbiddenException(
        `Business module '${requiredModuleKey}' is not activated for company ${companyId}`,
      );
    }
  }
}

@Injectable()
export class ModuleEntitlementGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const requiredModuleKey = this.reflector.getAllAndOverride<string>(REQUIRED_MODULE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredModuleKey) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const params = (request.params ?? {}) as Record<string, string | undefined>;
    const query = (request.query ?? {}) as Record<string, string | undefined>;
    const body = (request.body ?? {}) as Record<string, unknown>;
    const tenantId = request.tenantContext?.tenantId ?? params.tenantId;
    const bodyCompanyId =
      typeof body.companyId === 'string' && body.companyId.trim().length > 0
        ? body.companyId.trim()
        : undefined;
    const companyId =
      request.tenantContext?.companyId ??
      params.companyId ??
      query.companyId ??
      bodyCompanyId;
    const userId = request.authUser?.userId;

    if (!tenantId || typeof tenantId !== 'string') {
      throw new ForbiddenException(`Tenant context required for module '${requiredModuleKey}'`);
    }

    return this.prisma.withRlsContext({ userId, tenantId }, async (tx) => {
      await assertCompanyModuleActiveInTx(tx, tenantId, companyId, requiredModuleKey);
      return true;
    });
  }
}
