import { BadRequestException, HttpStatus, ServiceUnavailableException } from '@nestjs/common';
import { ApiErrorCode } from '@salesflow/contracts';
import { Response } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { ZodError, z } from 'zod';
import { AppConfigService } from '../../config/app-config.service';
import { GlobalExceptionFilter } from './global-exception.filter';

describe('GlobalExceptionFilter', () => {
  const mockLogger = {
    warn: jest.fn(),
    error: jest.fn(),
  } as unknown as PinoLogger;

  const createFilter = (isProduction = false) =>
    new GlobalExceptionFilter(mockLogger, {
      isProduction,
      defaultVersion: '1',
    } as AppConfigService);

  const createHost = () => {
    const json = jest.fn();
    const status = jest.fn().mockReturnValue({ json });
    const host = {
      switchToHttp: () => ({
        getRequest: () => ({
          correlationId: 'req-123',
          originalUrl: '/api/v1/tenants',
          method: 'POST',
        }),
        getResponse: () => ({ status }) as unknown as Response,
      }),
    };
    return { host: host as never, status, json };
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('normalizes ZodError into structured VALIDATION_ERROR envelope', () => {
    const filter = createFilter(false);
    const { host, status, json } = createHost();

    let zodErr!: ZodError;
    try {
      z.object({ slug: z.string().min(3) }).parse({ slug: 'a' });
    } catch (err) {
      zodErr = err as ZodError;
    }

    filter.catch(zodErr, host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: ApiErrorCode.VALIDATION_ERROR,
          statusCode: HttpStatus.BAD_REQUEST,
          details: expect.arrayContaining([
            expect.objectContaining({ field: 'slug' }),
          ]),
        }),
        meta: expect.objectContaining({
          requestId: 'req-123',
          version: '1',
        }),
      }),
    );
  });

  it('masks unexpected internal error messages in production', () => {
    const filter = createFilter(true);
    const { host, status, json } = createHost();

    filter.catch(new Error('raw db credential leak'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        error: expect.objectContaining({
          code: ApiErrorCode.INTERNAL_SERVER_ERROR,
          message: 'An unexpected internal error occurred',
        }),
      }),
    );
  });

  it('preserves structured validation payload from BadRequestException', () => {
    const filter = createFilter(false);
    const { host, status, json } = createHost();

    filter.catch(
      new BadRequestException({
        code: ApiErrorCode.VALIDATION_ERROR,
        message: 'Request validation failed',
        details: [{ field: 'name', message: 'name must be longer than 2 characters' }],
      }),
      host,
    );

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        error: expect.objectContaining({
          code: ApiErrorCode.VALIDATION_ERROR,
          details: [{ field: 'name', message: 'name must be longer than 2 characters' }],
        }),
      }),
    );
  });

  it('preserves native Terminus health check payload on 503 responses', () => {
    const filter = createFilter(false);
    const { host, status, json } = createHost();

    const terminusPayload = {
      status: 'error',
      info: {},
      error: { database: { status: 'down' } },
      details: { database: { status: 'down' } },
    };

    filter.catch(new ServiceUnavailableException(terminusPayload), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.SERVICE_UNAVAILABLE);
    expect(json).toHaveBeenCalledWith(terminusPayload);
  });
});
