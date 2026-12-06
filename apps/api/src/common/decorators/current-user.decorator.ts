import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { RequestWithContext } from './tenant-context.decorator';

export interface AuthenticatedUser {
  userId: string;
  sessionId: string;
  email: string;
  displayName: string;
  tokenVersion: number;
  isPlatformOperator?: boolean;
  isDemo?: boolean;
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<RequestWithContext>();
    if (!request.authUser) {
      throw new Error('CurrentUser decorator accessed outside authenticated context');
    }
    return request.authUser;
  },
);
