import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ApiSuccessEnvelope, PaginationMeta } from '@salesflow/shared';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { AppConfigService } from '../../config/app-config.service';
import { BYPASS_ENVELOPE_KEY } from '../decorators/bypass-envelope.decorator';
import { RequestWithContext } from '../decorators/tenant-context.decorator';

interface PaginatedPayload<T> {
  items: T;
  pagination: PaginationMeta;
}

function isPaginatedPayload(value: unknown): value is PaginatedPayload<unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    'items' in value &&
    'pagination' in value &&
    typeof (value as PaginatedPayload<unknown>).pagination === 'object'
  );
}

@Injectable()
export class ResponseEnvelopeInterceptor<T>
  implements NestInterceptor<T, ApiSuccessEnvelope<T> | T>
{
  constructor(
    private readonly reflector: Reflector,
    private readonly appConfig: AppConfigService,
  ) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<ApiSuccessEnvelope<T> | T> {
    const bypass = this.reflector.getAllAndOverride<boolean>(BYPASS_ENVELOPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (bypass) {
      return next.handle();
    }

    const req = context.switchToHttp().getRequest<RequestWithContext>();
    const requestId = req.correlationId ?? 'unknown';

    return next.handle().pipe(
      map((payload) => {
        const meta = {
          requestId,
          timestamp: new Date().toISOString(),
          version: this.appConfig.defaultVersion,
        };

        if (isPaginatedPayload(payload)) {
          return {
            success: true as const,
            data: payload.items as T,
            pagination: payload.pagination,
            meta,
          };
        }

        return {
          success: true as const,
          data: payload,
          meta,
        };
      }),
    );
  }
}
