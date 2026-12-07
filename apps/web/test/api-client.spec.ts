import { describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  fetchPlatformHealth,
  triggerWorkerPing,
} from '../src/lib/api-client';

describe('SalesFlow Web API Client', () => {
  it('returns parsed health payload on 200 OK', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          status: 'ok',
          service: 'salesflow-api',
          version: '0.1.0',
          environment: 'test',
          timestamp: '2026-12-07T00:00:00Z',
          dependencies: {
            postgres: { status: 'up', latencyMs: 4, detail: 'ok' },
            redis: { status: 'up', latencyMs: 2, detail: 'ok' },
          },
        }),
        { status: 200 },
      ),
    );

    const res = await fetchPlatformHealth(fakeFetch as unknown as typeof fetch);
    expect(res.status).toBe('ok');
    expect(res.dependencies.postgres.status).toBe('up');
  });

  it('throws ApiClientError preserving RFC 9457 ProblemDetails on 503', async () => {
    const fakeFetch = vi.fn().mockImplementation(async () =>
      new Response(
        JSON.stringify({
          type: 'https://salesflow.erp/errors/redis-unconfigured',
          title: 'Queue Service Unavailable',
          status: 503,
          detail: 'REDIS_URL is not configured.',
          instance: '/api/v1/health/worker-ping',
          requestId: 'req-abc',
        }),
        { status: 503 },
      ),
    );

    await expect(
      triggerWorkerPing(fakeFetch as unknown as typeof fetch),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 503,
      message: 'REDIS_URL is not configured.',
    });

    try {
      await triggerWorkerPing(fakeFetch as unknown as typeof fetch);
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect((err as ApiClientError).problem?.requestId).toBe('req-abc');
    }
  });
});
