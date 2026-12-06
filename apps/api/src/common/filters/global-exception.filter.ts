import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ApiErrorCode } from '@salesflow/contracts';
import { ApiErrorDetail, ApiErrorEnvelope } from '@salesflow/shared';
import { Response } from 'express';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { ZodError } from 'zod';
import { AppConfigService } from '../../config/app-config.service';
import { ErrorMonitoringService } from '../../modules/monitoring/error-monitoring.service';
import { RequestWithContext } from '../decorators/tenant-context.decorator';
import { formatZodIssues } from '../pipes/zod-validation.pipe';

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    @InjectPinoLogger(GlobalExceptionFilter.name)
    private readonly logger: PinoLogger,
    private readonly appConfig: AppConfigService,
    @Optional()
    private readonly errorMonitoring?: ErrorMonitoringService,
  ) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();

    const requestId = request.correlationId ?? 'unknown';
    const rawPath = request.originalUrl || request.url || '/';
    const safePath = rawPath.split('?')[0] || '/';

    if (exception instanceof HttpException) {
      const raw = exception.getResponse();
      if (
        typeof raw === 'object' &&
        raw !== null &&
        'status' in raw &&
        'details' in raw &&
        ('info' in raw || 'error' in raw)
      ) {
        const statusCode = exception.getStatus();
        this.logger.warn(
          { requestId, path: safePath, method: request.method, statusCode },
          'Health readiness check reported unhealthy dependencies',
        );
        response.status(statusCode).json(raw);
        return;
      }
    }

    const mapped = this.mapException(exception);

    if (mapped.statusCode >= 500) {
      this.logger.error(
        {
          err: exception,
          requestId,
          path: safePath,
          method: request.method,
          statusCode: mapped.statusCode,
        },
        mapped.message,
      );
      this.errorMonitoring?.captureException({
        error: exception,
        source: 'HTTP_FILTER',
        severity: 'ERROR',
        statusCode: mapped.statusCode,
        code: mapped.code,
        requestId,
        method: request.method,
        path: safePath,
        userId: request.authUser?.userId,
        tenantId: request.tenantContext?.tenantId,
      });
    } else {
      this.logger.warn(
        {
          requestId,
          path: safePath,
          method: request.method,
          statusCode: mapped.statusCode,
          errorCode: mapped.code,
        },
        mapped.message,
      );
    }

    const body: ApiErrorEnvelope = {
      success: false,
      error: {
        code: mapped.code,
        message: mapped.message,
        statusCode: mapped.statusCode,
        ...(mapped.details && mapped.details.length > 0 ? { details: mapped.details } : {}),
      },
      meta: {
        requestId,
        timestamp: new Date().toISOString(),
        version: this.appConfig.defaultVersion,
        path: safePath,
      },
    };

    response.status(mapped.statusCode).json(body);
  }

  private mapException(exception: unknown): {
    statusCode: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  } {
    if (exception instanceof ZodError) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: formatZodIssues(exception),
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.mapPrismaKnownError(exception);
    }

    if (exception instanceof Prisma.PrismaClientValidationError) {
      return {
        statusCode: HttpStatus.BAD_REQUEST,
        code: ApiErrorCode.BAD_REQUEST,
        message: 'Invalid persistence query payload',
      };
    }

    if (exception instanceof HttpException) {
      return this.mapHttpException(exception);
    }

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ApiErrorCode.INTERNAL_SERVER_ERROR,
      message: this.appConfig.isProduction
        ? 'An unexpected internal error occurred'
        : exception instanceof Error
          ? exception.message
          : 'An unexpected internal error occurred',
    };
  }

  private mapHttpException(exception: HttpException): {
    statusCode: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  } {
    const statusCode = exception.getStatus();
    const rawResponse = exception.getResponse();

    if (typeof rawResponse === 'string') {
      return {
        statusCode,
        code: this.statusToCode(statusCode),
        message: rawResponse,
      };
    }

    if (typeof rawResponse === 'object' && rawResponse !== null) {
      const payload = rawResponse as Record<string, unknown>;
      const customCode = typeof payload.code === 'string' ? payload.code : undefined;
      const details = Array.isArray(payload.details)
        ? (payload.details as ApiErrorDetail[])
        : Array.isArray(payload.message)
          ? payload.message.map((msg) => ({ message: String(msg) }))
          : undefined;

      const message =
        typeof payload.message === 'string'
          ? payload.message
          : Array.isArray(payload.message)
            ? 'Request validation failed'
            : exception.message;

      return {
        statusCode,
        code: customCode ?? (details ? ApiErrorCode.VALIDATION_ERROR : this.statusToCode(statusCode)),
        message,
        details,
      };
    }

    return {
      statusCode,
      code: this.statusToCode(statusCode),
      message: exception.message,
    };
  }

  private mapPrismaKnownError(exception: Prisma.PrismaClientKnownRequestError): {
    statusCode: number;
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  } {
    switch (exception.code) {
      case 'P2002': {
        const target = Array.isArray(exception.meta?.target)
          ? exception.meta?.target.map(String)
          : [];
        return {
          statusCode: HttpStatus.CONFLICT,
          code: ApiErrorCode.CONFLICT,
          message: 'Resource violates a unique constraint',
          details: target.map((field) => ({
            field,
            code: 'UNIQUE_VIOLATION',
            message: `${field} already exists`,
          })),
        };
      }
      case 'P2025':
        return {
          statusCode: HttpStatus.NOT_FOUND,
          code: ApiErrorCode.NOT_FOUND,
          message: 'Requested resource was not found',
        };
      case 'P2003':
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          code: ApiErrorCode.BAD_REQUEST,
          message: 'Referenced parent resource does not exist or cannot be modified',
        };
      default:
        return {
          statusCode: HttpStatus.BAD_REQUEST,
          code: ApiErrorCode.BAD_REQUEST,
          message: this.appConfig.isProduction
            ? 'Database operation could not be completed'
            : `Database error (${exception.code})`,
        };
    }
  }

  private statusToCode(statusCode: number): string {
    switch (statusCode) {
      case HttpStatus.BAD_REQUEST:
        return ApiErrorCode.BAD_REQUEST;
      case HttpStatus.UNAUTHORIZED:
        return ApiErrorCode.UNAUTHORIZED;
      case HttpStatus.FORBIDDEN:
        return ApiErrorCode.FORBIDDEN;
      case HttpStatus.NOT_FOUND:
        return ApiErrorCode.NOT_FOUND;
      case HttpStatus.CONFLICT:
        return ApiErrorCode.CONFLICT;
      case HttpStatus.UNPROCESSABLE_ENTITY:
        return ApiErrorCode.UNPROCESSABLE_ENTITY;
      case HttpStatus.TOO_MANY_REQUESTS:
        return ApiErrorCode.TOO_MANY_REQUESTS;
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ApiErrorCode.SERVICE_UNAVAILABLE;
      default:
        return statusCode >= 500 ? ApiErrorCode.INTERNAL_SERVER_ERROR : ApiErrorCode.BAD_REQUEST;
    }
  }
}
