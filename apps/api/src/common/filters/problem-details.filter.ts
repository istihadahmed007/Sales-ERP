import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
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
    let extra: Record<string, unknown> | undefined;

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
        if (Array.isArray(record.conflicts)) {
          extra = { ...(extra ?? {}), conflicts: record.conflicts };
        }
        if (record.dependencies && typeof record.dependencies === 'object') {
          extra = { ...(extra ?? {}), dependencies: record.dependencies };
        }
      }
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      if (exception.code === 'P2002') {
        status = HttpStatus.CONFLICT;
        title = 'Conflict';
        type = 'https://salesflow.erp/errors/unique-violation';
        detail = 'A record with the same unique identifier already exists.';
      } else if (exception.code === 'P2003') {
        status = HttpStatus.BAD_REQUEST;
        title = 'Invalid Reference';
        type = 'https://salesflow.erp/errors/foreign-key-violation';
        detail = 'Referenced record does not exist or cannot be removed while in use.';
      } else if (exception.code === 'P2023') {
        status = HttpStatus.BAD_REQUEST;
        title = 'Invalid Identifier';
        type = 'https://salesflow.erp/errors/invalid-identifier';
        detail = 'The provided record identifier is not a valid UUID.';
      } else if (exception.code === 'P2025') {
        status = HttpStatus.NOT_FOUND;
        title = 'Not Found';
        type = 'https://salesflow.erp/errors/not-found';
        detail = 'The requested record could not be found.';
      } else {
        this.logger.error(
          { code: exception.code, requestId, path: req.originalUrl },
          'Unhandled Prisma error caught by ProblemDetailsFilter',
        );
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

    const problem: ProblemDetails & Record<string, unknown> = {
      type,
      title,
      status,
      detail,
      instance: req.originalUrl,
      ...(requestId ? { requestId } : {}),
      ...(fieldErrors ? { fieldErrors } : {}),
      ...(extra ?? {}),
    };

    res.status(status).type('application/problem+json').json(problem);
  }
}
