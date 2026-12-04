import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuditOutcome } from '@prisma/client';
import { API_CONSTANTS } from '@salesflow/shared';
import { ALLOW_SCOPED_COLLECTION_KEY } from '../../../common/decorators/auth-scope.decorator';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import {
  REQUIRED_PERMISSIONS_KEY,
  SKIP_TENANT_SCOPE_KEY,
} from '../../../common/decorators/require-permissions.decorator';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { AuditService } from '../../audit/audit.service';
import { RbacService } from '../services/rbac.service';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbacService: RbacService,
    private readonly auditService: AuditService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const skipTenantScope = this.reflector.getAllAndOverride<boolean>(SKIP_TENANT_SCOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    const requiredPermissions =
      this.reflector.getAllAndOverride<string[]>(REQUIRED_PERMISSIONS_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? [];

    const allowScopedCollection =
      this.reflector.getAllAndOverride<boolean>(ALLOW_SCOPED_COLLECTION_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    if (skipTenantScope && requiredPermissions.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const authUser = request.authUser;
    if (!authUser) {
      throw new ForbiddenException('Missing authenticated user context');
    }

    const params = (request.params ?? {}) as Record<string, unknown>;
    const query = (request.query ?? {}) as Record<string, unknown>;
    const body = (request.body && typeof request.body === 'object'
      ? request.body
      : {}) as Record<string, unknown>;

    const readUuidField = (source: Record<string, unknown>, key: string): string | undefined => {
      const value = source[key];
      return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;
    };

    const paramTenantId = readUuidField(params, 'tenantId');
    const explicitCompanyId =
      readUuidField(params, 'companyId') ??
      readUuidField(query, 'companyId') ??
      readUuidField(body, 'companyId');
    const explicitBranchId =
      readUuidField(params, 'branchId') ??
      readUuidField(query, 'branchId') ??
      readUuidField(body, 'branchId');

    const headerTenantId = request.header(API_CONSTANTS.HEADER_TENANT_ID)?.trim() || undefined;
    const headerCompanyId = request.header(API_CONSTANTS.HEADER_COMPANY_ID)?.trim() || undefined;
    const headerBranchId = request.header(API_CONSTANTS.HEADER_BRANCH_ID)?.trim() || undefined;

    // Reject spoofed/conflicting context headers when route parameters, query, or payload specify scope
    if (
      (paramTenantId && headerTenantId && paramTenantId !== headerTenantId) ||
      (explicitCompanyId && headerCompanyId && explicitCompanyId !== headerCompanyId) ||
      (explicitBranchId && headerBranchId && explicitBranchId !== headerBranchId)
    ) {
      await this.auditService.record({
        tenantId: paramTenantId ?? headerTenantId ?? null,
        companyId: explicitCompanyId ?? headerCompanyId ?? null,
        branchId: explicitBranchId ?? headerBranchId ?? null,
        actorUserId: authUser.userId,
        actorSessionId: authUser.sessionId,
        action: 'AUTHZ_CONTEXT_MISMATCH',
        resourceType: 'route',
        resourceId: request.originalUrl || request.url,
        outcome: AuditOutcome.DENIED,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
        requestId: request.correlationId,
      });
      throw new ForbiddenException('Scope header does not match target resource scope');
    }

    const tenantId = paramTenantId ?? headerTenantId;
    const companyId = explicitCompanyId ?? headerCompanyId;
    const branchId = explicitBranchId ?? headerBranchId;

    if (!tenantId) {
      if (requiredPermissions.length === 0) {
        return true;
      }
      throw new ForbiddenException('Tenant scope is required for this operation');
    }

    const scope = await this.rbacService.resolveScopeForUser(authUser.userId, tenantId);
    if (!scope) {
      await this.auditService.record({
        tenantId,
        companyId: companyId ?? null,
        branchId: branchId ?? null,
        actorUserId: authUser.userId,
        actorSessionId: authUser.sessionId,
        action: 'AUTHZ_TENANT_ACCESS_DENIED',
        resourceType: 'tenant',
        resourceId: tenantId,
        outcome: AuditOutcome.DENIED,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
        requestId: request.correlationId,
      });
      throw new ForbiddenException('You do not have active access to this tenant');
    }

    let authorized = this.rbacService.hasPermissions(scope, requiredPermissions, {
      companyId,
      branchId,
    });

    if (!authorized && allowScopedCollection && requiredPermissions.length > 0) {
      if (!companyId) {
        const companyIds = Object.keys(scope.companyPermissions);
        const branchIds = Object.keys(scope.branchPermissions);
        authorized =
          companyIds.some((cid) =>
            this.rbacService.hasPermissions(scope, requiredPermissions, { companyId: cid }),
          ) ||
          branchIds.some((bid) =>
            this.rbacService.hasPermissions(scope, requiredPermissions, { branchId: bid }),
          );
      } else if (!branchId) {
        const branchesInCompany = Object.entries(scope.branchToCompany)
          .filter(([, cid]) => cid === companyId)
          .map(([bid]) => bid);
        authorized = branchesInCompany.some((bid) =>
          this.rbacService.hasPermissions(scope, requiredPermissions, {
            companyId,
            branchId: bid,
          }),
        );
      }
    }

    if (!authorized) {
      await this.auditService.record({
        tenantId,
        companyId: companyId ?? null,
        branchId: branchId ?? null,
        actorUserId: authUser.userId,
        actorSessionId: authUser.sessionId,
        action: 'AUTHZ_PERMISSION_DENIED',
        resourceType: 'route',
        resourceId: request.originalUrl || request.url,
        outcome: AuditOutcome.DENIED,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
        requestId: request.correlationId,
        metadata: { requiredPermissions },
      });
      throw new ForbiddenException('Insufficient permissions for the requested resource scope');
    }

    request.authScope = scope;
    request.tenantContext = {
      requestId: request.correlationId ?? 'unknown',
      userId: authUser.userId,
      tenantId,
      companyId,
      branchId,
    };

    return true;
  }
}
