import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { TenantContext } from '@salesflow/shared';
import { Request } from 'express';
import { AuthenticatedUser } from './current-user.decorator';

export interface ResolvedAuthorizationScope {
  tenantId: string;
  membershipId: string;
  isOwner: boolean;
  maxRank: number;
  tenantPermissions: string[];
  companyPermissions: Record<string, string[]>;
  branchPermissions: Record<string, string[]>;
  branchToCompany: Record<string, string>;
}

export interface RequestWithContext extends Request {
  correlationId?: string;
  tenantContext?: TenantContext & { userId?: string };
  authUser?: AuthenticatedUser;
  authScope?: ResolvedAuthorizationScope;
}

export const CurrentTenantContext = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): TenantContext => {
    const request = ctx.switchToHttp().getRequest<RequestWithContext>();
    return (
      request.tenantContext ?? {
        requestId: request.correlationId ?? 'unknown',
      }
    );
  },
);
