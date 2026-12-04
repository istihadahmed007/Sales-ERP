import { createParamDecorator, ExecutionContext, SetMetadata } from '@nestjs/common';
import { RequestWithContext, ResolvedAuthorizationScope } from './tenant-context.decorator';

export const ALLOW_SCOPED_COLLECTION_KEY = 'salesflow:allow_scoped_collection';

/**
 * Allows collection endpoints (like listing companies or branches) when the caller holds
 * the required permission on at least one company or branch, with service-level filtering.
 */
export const AllowScopedCollection = () => SetMetadata(ALLOW_SCOPED_COLLECTION_KEY, true);

export const CurrentAuthScope = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ResolvedAuthorizationScope => {
    const request = ctx.switchToHttp().getRequest<RequestWithContext>();
    if (!request.authScope) {
      throw new Error('CurrentAuthScope accessed without resolved tenant scope');
    }
    return request.authScope;
  },
);
