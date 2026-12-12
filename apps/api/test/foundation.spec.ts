import { BadRequestException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import { AppModule } from '../src/app.module';
import { ProblemDetailsFilter } from '../src/common/filters/problem-details.filter';
import { validateEnv } from '../src/config/env.validation';
import {
  buildRedisConnectionOptions,
  HealthService,
} from '../src/modules/health/health.service';
import type { PrismaService } from '../src/modules/prisma/prisma.service';

describe('Phase 1 Foundation — Env Validation', () => {
  it('allows development boot with optional DB/Redis URLs and empty optional ports', () => {
    const parsed = validateEnv({
      NODE_ENV: 'development',
      API_PORT: '4000',
      SMTP_PORT: '',
    });
    expect(parsed.NODE_ENV).toBe('development');
    expect(parsed.API_PORT).toBe(4000);
    expect(parsed.SMTP_PORT).toBeUndefined();
    expect(parsed.DATABASE_URL).toBeUndefined();
  });

  it('rejects malformed DATABASE_URL and missing production secrets', () => {
    expect(() =>
      validateEnv({ NODE_ENV: 'development', DATABASE_URL: 'mysql://bad' }),
    ).toThrow(/DATABASE_URL/i);

    expect(() =>
      validateEnv({ NODE_ENV: 'production' }),
    ).toThrow(/DATABASE_URL is required in production/i);

    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
        REDIS_URL: 'redis://localhost:6379',
        SUPABASE_URL: 'https://demo.supabase.co',
        SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo',
        INTEGRATION_ENCRYPTION_KEY: 'short-key',
        APP_URL: 'https://app.example.com',
        API_URL: 'https://api.example.com',
      }),
    ).toThrow(/INTEGRATION_ENCRYPTION_KEY/i);

    const validProd = validateEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
      REDIS_URL: 'rediss://default:secret@redis.example.com:6379',
      SUPABASE_URL: 'https://demo.supabase.co',
      SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_demo',
      INTEGRATION_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
      APP_URL: 'https://app.example.com',
      API_URL: 'https://api.example.com',
    });
    expect(validProd.NODE_ENV).toBe('production');

    // Direct workspace access (AUTH_MODE=disabled or default) boots cleanly in
    // production without requiring Supabase auth keys.
    const validDirectProd = validateEnv({
      NODE_ENV: 'production',
      AUTH_MODE: 'disabled',
      DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
      REDIS_URL: 'rediss://default:secret@redis.example.com:6379',
      INTEGRATION_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
      APP_URL: 'https://app.example.com',
      API_URL: 'https://api.example.com',
    });
    expect(validDirectProd.NODE_ENV).toBe('production');
    expect(validDirectProd.AUTH_MODE).toBe('disabled');

    // Explicit AUTH_MODE=supabase in production requires Supabase URL & publishable key
    expect(() =>
      validateEnv({
        NODE_ENV: 'production',
        AUTH_MODE: 'supabase',
        DATABASE_URL: 'postgresql://user:pass@db.example.com:5432/postgres',
        REDIS_URL: 'rediss://default:secret@redis.example.com:6379',
        INTEGRATION_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef',
        APP_URL: 'https://app.example.com',
        API_URL: 'https://api.example.com',
      }),
    ).toThrow(/SUPABASE_URL is required in production/i);
  });
});

describe('Phase 1 Foundation — ProblemDetailsFilter', () => {
  function createMockHost() {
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
    return { json, type, status, mockHost };
  }

  it('formats validation errors as RFC 9457 application/problem+json', () => {
    const filter = new ProblemDetailsFilter();
    const { json, type, status, mockHost } = createMockHost();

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

  it('maps Prisma constraint/not-found errors to clean 409/404/400 problem payloads', () => {
    const filter = new ProblemDetailsFilter();

    const p2002 = createMockHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Unique violation', {
        code: 'P2002',
        clientVersion: '6.19.3',
        meta: { target: ['sku'] },
      }),
      p2002.mockHost as never,
    );
    expect(p2002.status).toHaveBeenCalledWith(409);

    const p2025 = createMockHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Record not found', {
        code: 'P2025',
        clientVersion: '6.19.3',
      }),
      p2025.mockHost as never,
    );
    expect(p2025.status).toHaveBeenCalledWith(404);

    const p2023 = createMockHost();
    filter.catch(
      new Prisma.PrismaClientKnownRequestError('Malformed UUID', {
        code: 'P2023',
        clientVersion: '6.19.3',
      }),
      p2023.mockHost as never,
    );
    expect(p2023.status).toHaveBeenCalledWith(400);
  });
});

describe('Phase 1 Foundation — HealthService, Redis Options & Nest AppModule DI', () => {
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

  it('compiles the full NestJS AppModule DI graph cleanly (HealthModule exports HealthService)', async () => {
    const prevEnv = {
      NODE_ENV: process.env.NODE_ENV,
      DATABASE_URL: process.env.DATABASE_URL,
      REDIS_URL: process.env.REDIS_URL,
      ENABLE_WORKERS: process.env.ENABLE_WORKERS,
      ENABLE_SCHEDULER: process.env.ENABLE_SCHEDULER,
    };
    process.env.NODE_ENV = 'test';
    process.env.DATABASE_URL = '';
    process.env.REDIS_URL = '';
    process.env.ENABLE_WORKERS = 'false';
    process.env.ENABLE_SCHEDULER = 'false';

    try {
      const moduleRef = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      const healthService = moduleRef.get(HealthService);
      expect(healthService).toBeDefined();
      await moduleRef.close();
    } finally {
      for (const [k, v] of Object.entries(prevEnv)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  }, 20_000);
});
