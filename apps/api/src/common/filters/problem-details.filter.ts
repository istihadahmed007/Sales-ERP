import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ProblemDetails } from '@salesflow/shared-types';
import type { Request, Response } from 'express';

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    const requestIdHeader = req.headers['x-request-id'];
    const requestId =
      typeof requestIdHeader === 'string' ? requestIdHeader : undefined;

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let title = 'Internal Server Error';
    let detail = 'An unexpected server error occurred.';
    let type = 'https://salesflow.erp/errors/internal-error';
    let fieldErrors: Record<string, string[]> | undefined;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const body = exception.getResponse();
      title = HttpStatus[status]
        ? String(HttpStatus[status]).replace(/_/g, ' ')
        : 'Request Error';
      type = `https://salesflow.erp/errors/http-${status}`;

      if (typeof body === 'string') {
        detail = body;
      } else if (typeof body === 'object' && body !== null) {
        const record = body as Record<string, unknown>;
        if (typeof record.title === 'string') title = record.title;
        if (typeof record.type === 'string') type = record.type;
        if (Array.isArray(record.message)) {
          detail = 'One or more request fields failed validation.';
          fieldErrors = { request: record.message.map(String) };
        } else if (typeof record.message === 'string') {
          detail = record.message;
        } else if (typeof record.detail === 'string') {
          detail = record.detail;
        }
      }
    } else if (exception instanceof Error) {
      this.logger.error(
        { err: exception.message, requestId, path: req.originalUrl },
        'Unhandled exception caught by ProblemDetailsFilter',
      );
      if (process.env.NODE_ENV !== 'production') {
        detail = exception.message;
      }
    }

    const problem: ProblemDetails = {
      type,
      title,
      status,
      detail,
      instance: req.originalUrl,
      ...(requestId ? { requestId } : {}),
      ...(fieldErrors ? { fieldErrors } : {}),
    };

    res.status(status).type('application/problem+json').json(problem);
  }
}
