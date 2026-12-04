import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Response } from 'express';
import { Observable } from 'rxjs';
import { RequestWithContext } from '../../common/decorators/tenant-context.decorator';
import { ErrorMonitoringService } from './error-monitoring.service';

@Injectable()
export class HttpTelemetryInterceptor implements NestInterceptor {
  constructor(private readonly errorMonitoring: ErrorMonitoringService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const httpCtx = context.switchToHttp();
    const request = httpCtx.getRequest<RequestWithContext>();
    const response = httpCtx.getResponse<Response>();
    const startedAt = process.hrtime.bigint();

    response.once('finish', () => {
      const elapsedMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      const path = (request.originalUrl || request.url || '/').split('?')[0] ?? '/';
      this.errorMonitoring.recordHttpRequest({
        method: request.method,
        path,
        statusCode: response.statusCode,
        durationMs: elapsedMs,
        requestId: request.correlationId,
        userId: request.authUser?.userId,
        tenantId: request.tenantContext?.tenantId,
      });
    });

    return next.handle();
  }
}
