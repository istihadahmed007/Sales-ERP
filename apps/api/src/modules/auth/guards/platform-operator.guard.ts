import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuditOutcome } from '@prisma/client';
import { PLATFORM_OPERATOR_ONLY_KEY } from '../../../common/decorators/platform-operator.decorator';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { AuditService } from '../../audit/audit.service';

@Injectable()
export class PlatformOperatorGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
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

    const requiresPlatformOperator = this.reflector.getAllAndOverride<boolean>(
      PLATFORM_OPERATOR_ONLY_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!requiresPlatformOperator) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const authUser = request.authUser;
    if (authUser?.isPlatformOperator === true) {
      return true;
    }

    if (authUser) {
      await this.auditService.record({
        tenantId: null,
        companyId: null,
        branchId: null,
        actorUserId: authUser.userId,
        actorSessionId: authUser.sessionId,
        action: 'SYSTEM_OPERATOR_ACCESS_DENIED',
        resourceType: 'system_endpoint',
        resourceId: request.originalUrl || request.url,
        outcome: AuditOutcome.DENIED,
        ipAddress: request.ip,
        userAgent: request.headers['user-agent'],
        requestId: request.correlationId,
      });
    }

    throw new ForbiddenException(
      'Platform operator privileges are required to access this operational endpoint',
    );
  }
}
