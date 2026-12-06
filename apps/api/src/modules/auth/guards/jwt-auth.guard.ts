import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { UserStatus } from '@prisma/client';
import { ApiErrorCode } from '@salesflow/contracts';
import { IS_PUBLIC_KEY } from '../../../common/decorators/public.decorator';
import { RequestWithContext } from '../../../common/decorators/tenant-context.decorator';
import { AppConfigService } from '../../../config/app-config.service';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { TokenService } from '../services/token.service';

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokenService: TokenService,
    private readonly prisma: PrismaService,
    private readonly appConfig: AppConfigService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithContext>();
    const authHeader = request.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Authentication required',
      });
    }

    const rawToken = authHeader.slice('Bearer '.length).trim();
    if (!rawToken) {
      throw new UnauthorizedException('Missing bearer token');
    }

    const claims = await this.tokenService.verifyAccessToken(rawToken);
    const now = new Date();

    const session = await this.prisma.withSystemContext((tx) =>
      tx.userSession.findUnique({
        where: { id: claims.sid },
        include: {
          user: {
            select: {
              id: true,
              email: true,
              displayName: true,
              status: true,
              tokenVersion: true,
              isPlatformOperator: true,
              isDemo: true,
              emailVerifiedAt: true,
              deletedAt: true,
            },
          },
        },
      }),
    );

    if (
      !session ||
      session.userId !== claims.sub ||
      session.revokedAt !== null ||
      session.expiresAt <= now ||
      session.user.deletedAt !== null ||
      session.user.status !== UserStatus.ACTIVE ||
      !session.user.emailVerifiedAt ||
      session.user.tokenVersion !== claims.tv ||
      (session.user.isDemo && !this.appConfig.isDemoAuthAllowed)
    ) {
      throw new UnauthorizedException({
        code: ApiErrorCode.UNAUTHORIZED,
        message: 'Session is expired, revoked, or no longer valid',
      });
    }

    request.authUser = {
      userId: session.user.id,
      sessionId: session.id,
      email: session.user.email,
      displayName: session.user.displayName,
      tokenVersion: session.user.tokenVersion,
      isPlatformOperator: Boolean(session.user.isPlatformOperator),
      isDemo: Boolean(session.user.isDemo),
    };

    if (request.tenantContext) {
      request.tenantContext.userId = session.user.id;
    } else {
      request.tenantContext = {
        requestId: request.correlationId ?? 'unknown',
        userId: session.user.id,
      };
    }

    return true;
  }
}
