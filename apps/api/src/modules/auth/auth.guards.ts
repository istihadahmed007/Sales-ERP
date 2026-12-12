import {
  BadRequestException,
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { SystemRoleName } from '@salesflow/shared-types';
import { PrismaService } from '../prisma/prisma.service';
import {
  ROLES_METADATA_KEY,
  type AuthenticatedRequest,
} from './auth.types';
import { DevWorkspaceService } from './dev-workspace.service';
import { SupabaseAuthService } from './supabase-auth.service';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly supabaseAuth: SupabaseAuthService,
    @Optional() private readonly devWorkspace?: DevWorkspaceService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (this.devWorkspace?.isAuthDisabled()) {
      req.authUser = await this.devWorkspace.resolveDevUser();
      return true;
    }

    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Authorization Bearer token is required.');
    }
    const token = authHeader.slice('Bearer '.length).trim();
    req.authUser = await this.supabaseAuth.verifyAccessToken(token);
    return true;
  }
}

@Injectable()
export class CompanyGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly devWorkspace?: DevWorkspaceService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const headerCompanyId = req.headers['x-company-id'];
    const requestedCompanyId =
      typeof headerCompanyId === 'string' && headerCompanyId.trim().length > 0
        ? headerCompanyId.trim()
        : undefined;

    if (this.devWorkspace?.isAuthDisabled()) {
      req.companyContext =
        await this.devWorkspace.resolveCompanyContext(requestedCompanyId);
      return true;
    }

    const authUser = req.authUser;
    if (!authUser) {
      throw new UnauthorizedException('Authentication required.');
    }

    if (requestedCompanyId && !UUID_RE.test(requestedCompanyId)) {
      throw new BadRequestException(
        'Invalid X-Company-Id header format; expected a valid company UUID.',
      );
    }

    const membership = await this.prisma.companyMembership.findFirst({
      where: {
        userId: authUser.id,
        status: 'ACTIVE',
        ...(requestedCompanyId ? { companyId: requestedCompanyId } : {}),
      },
      include: {
        role: true,
        company: true,
        user: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    if (!membership) {
      if (requestedCompanyId) {
        throw new ForbiddenException(
          'You do not have active access to the requested company workspace.',
        );
      }
      throw new ForbiddenException(
        'No active company workspace found. Complete company setup first.',
      );
    }

    if (!membership.user.isActive) {
      throw new ForbiddenException(
        'Your user account is inactive. Contact a workspace administrator.',
      );
    }

    req.companyContext = {
      companyId: membership.companyId,
      membershipId: membership.id,
      roleId: membership.roleId,
      roleName: membership.role.name as SystemRoleName,
      userId: authUser.id,
      userEmail: membership.user.email,
      userName: membership.user.fullName,
      currency: membership.company.baseCurrency,
      timezone: membership.company.timezone,
    };
    return true;
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<
      SystemRoleName[] | undefined
    >(ROLES_METADATA_KEY, [context.getHandler(), context.getClass()]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const req = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const roleName = req.companyContext?.roleName;
    if (!roleName || !requiredRoles.includes(roleName)) {
      throw new ForbiddenException(
        `Role "${roleName ?? 'None'}" is not authorized for this operation. Required: ${requiredRoles.join(', ')}.`,
      );
    }
    return true;
  }
}
