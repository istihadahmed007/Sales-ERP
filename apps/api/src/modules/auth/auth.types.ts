import { createParamDecorator, SetMetadata, type ExecutionContext } from '@nestjs/common';
import type { SystemRoleName } from '@salesflow/shared-types';
import type { Request } from 'express';

export interface AuthenticatedUser {
  id: string;
  email: string;
  fullName: string;
  emailVerified: boolean;
}

export interface CompanyContext {
  companyId: string;
  membershipId: string;
  roleId: string;
  roleName: SystemRoleName;
  userId: string;
  userEmail: string;
  userName: string;
  currency: string;
  timezone: string;
}

export interface AuthenticatedRequest extends Request {
  authUser?: AuthenticatedUser;
  companyContext?: CompanyContext;
}

export const ROLES_METADATA_KEY = 'salesflow:roles';
export const Roles = (...roles: SystemRoleName[]) =>
  SetMetadata(ROLES_METADATA_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.authUser) {
      throw new Error('AuthGuard must run before @CurrentUser()');
    }
    return req.authUser;
  },
);

export const CurrentCompany = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): CompanyContext => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!req.companyContext) {
      throw new Error('CompanyGuard must run before @CurrentCompany()');
    }
    return req.companyContext;
  },
);
