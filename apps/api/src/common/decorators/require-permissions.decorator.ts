import { SetMetadata } from '@nestjs/common';
import { ScopeType } from '@prisma/client';

export const REQUIRED_PERMISSIONS_KEY = 'salesflow:required_permissions';
export const REQUIRED_SCOPE_TYPE_KEY = 'salesflow:required_scope_type';
export const SKIP_TENANT_SCOPE_KEY = 'salesflow:skip_tenant_scope';

export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(REQUIRED_PERMISSIONS_KEY, permissions);

export const RequireScopeType = (scopeType: ScopeType) =>
  SetMetadata(REQUIRED_SCOPE_TYPE_KEY, scopeType);

export const SkipTenantScope = () => SetMetadata(SKIP_TENANT_SCOPE_KEY, true);
