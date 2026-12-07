import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { validateEnv } from '../src/config/env.validation';
import {
  buildRedisConnectionOptions,
  HealthService,
} from '../src/modules/health/health.service';
import type { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Phase 1 Foundation — Env Validation', () => {
  it('allows development boot with optional DB/Redis URLs', () => {
    const parsed = validateEnv({ NODE_ENV: 'development', API_PORT: '4000' });
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.API_PORT).toBe(4000);
    expect(parsed.DATABASE_URL).toBeUndefined();
  });

  it('rejects malformed DATABASE_URL and missing production secrets', () => {
    expect(() =>
      validateEnv({ NODE_ENV: 'development', DATABASE_URL: 'mysql://bad' }),
    ).toThrow(/DATABASE_URL/i);

    expect(() =>
      validateEnv({ NODE_ENV: 'production' }),
    ).toThrow(/DATABASE_URL is required in production/i);
  });
});

describe('Phase 1 Foundation — ProblemDetailsFilter', () => {
  it('formats validation errors as RFC 9457 application/problem+json', () => {
    const filter = new ProblemDetailsFilter();
    const json = vi.fn();
    const type = vi.fn().mockReturnValue({ json });
    const status = vi.fn().mockReturnValue({ type });

    const mockHost = {
      switchToHttp: () => ({
        getRequest: () => ({
          originalUrl: '/api/v1/health/worker-ping',
          headers: { 'x-request-id': 'req-123' },
        }),
        getResponse: () => ({ status }),
      }),
    };

    filter.catch(
      new BadRequestException({ message: ['field must not be empty'] }),
      mockHost as never,
    );

    expect(status).toHaveBeenCalledWith(400);
    expect(type).toHaveBeenCalledWith('application/problem+json');
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 400,
        requestId: 'req-123',
        fieldErrors: { request: ['field must not be empty'] },
      }),
    );
  });
});

describe('Phase 1 Foundation — HealthService & Redis Options', () => {
  it('parses TLS rediss:// connection URLs accurately', () => {
    const opts = buildRedisConnectionOptions(
      'rediss://default:secret@redis.example.com:6380/2',
    );
    expect(opts.host).toBe('redis.example.com');
    expect(opts.port).toBe(6380);
    expect(opts.password).toBe('secret');
    expect(opts.db).toBe(2);
    expect(opts.tls).toEqual({});
  });

  it('reports unconfigured dependencies truthfully and rejects worker ping with 503', async () => {
    const fakePrisma = {
      isConfigured: () => false,
      ping: async () => ({
        ok: false,
        latencyMs: null,
        detail: 'DATABASE_URL is not configured.',
      }),
    } as unknown as PrismaService;

    const fakeConfig = {
      get: (key: string) => (key === 'NODE_ENV' ? 'test' : undefined),
    } as unknown as ConfigService;

    const service = new HealthService(fakePrisma, fakeConfig);
    service.onModuleInit();

    const health = await service.getHealth();
    expect(health.status).toBe('degraded');
    expect(health.dependencies.postgres.status).toBe('unconfigured');
    expect(health.dependencies.redis.status).toBe('unconfigured');

    await expect(service.enqueueWorkerPing('req-1')).rejects.toBeInstanceOf(
      ServiceUnavailableException,
    );
  });
});
