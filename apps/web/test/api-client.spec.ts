import { describe, expect, it, vi } from 'vitest';
import {
  ApiClientError,
  apiRequest,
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

  it('throws ApiClientError preserving RFC 9457 ProblemDetails on 503 and sends auth headers', async () => {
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
      triggerWorkerPing({
        accessToken: 'tok-123',
        companyId: 'comp-1',
        fetchImpl: fakeFetch as unknown as typeof fetch,
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 503,
      message: 'REDIS_URL is not configured.',
    });

    const firstCallInit = fakeFetch.mock.calls[0]?.[1] as RequestInit;
    expect(firstCallInit.headers).toMatchObject({
      Authorization: 'Bearer tok-123',
      'X-Company-Id': 'comp-1',
    });

    try {
      await triggerWorkerPing({
        accessToken: 'tok-123',
        companyId: 'comp-1',
        fetchImpl: fakeFetch as unknown as typeof fetch,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(ApiClientError);
      expect((err as ApiClientError).problem?.requestId).toBe('req-abc');
    }
  });

  it('forwards Idempotency-Key and X-Company-Id headers on apiRequest mutations', async () => {
    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 201,
        headers: { 'content-type': 'application/json' },
      }),
    );

    const res = await apiRequest<{ ok: boolean }>('/erp/invoices/inv-1/payments', {
      method: 'POST',
      accessToken: 'tok-abc',
      companyId: 'comp-9',
      idempotencyKey: 'pay-idem-1',
      body: { amount: 100 },
      fetchImpl: fakeFetch as unknown as typeof fetch,
    });

    expect(res.ok).toBe(true);
    const callInit = fakeFetch.mock.calls[0]?.[1] as RequestInit;
    expect(callInit.headers).toMatchObject({
      Authorization: 'Bearer tok-abc',
      'X-Company-Id': 'comp-9',
      'Idempotency-Key': 'pay-idem-1',
      'Content-Type': 'application/json',
    });
  });
});
