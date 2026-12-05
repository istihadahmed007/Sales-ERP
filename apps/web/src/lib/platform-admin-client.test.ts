import assert from 'node:assert/strict';
import test from 'node:test';
import { buildForwardClientHeaders } from './bff-auth.ts';
import {
  adminFetch,
  fetchPlatformAuditLogs,
  fetchPlatformTenants,
  fetchPlatformUsers,
  normalizeAdminNextPath,
  PlatformAdminApiError,
  verifyPlatformAdminIdentity,
} from './platform-admin-client.ts';
import { configureSessionBridge, type SessionBridge } from './web-session.ts';

test('normalizeAdminNextPath rejects open redirects and preserves safe /admin routes', () => {
  assert.equal(normalizeAdminNextPath(undefined), '/admin');
  assert.equal(normalizeAdminNextPath('https://evil.attacker.example/admin'), '/admin');
  assert.equal(normalizeAdminNextPath('//evil.attacker.example'), '/admin');
  assert.equal(normalizeAdminNextPath('/dashboard'), '/admin');
  assert.equal(normalizeAdminNextPath('/admin\\tenants'), '/admin');

  assert.equal(normalizeAdminNextPath('/admin'), '/admin');
  assert.equal(normalizeAdminNextPath('/admin/tenants?section=modules'), '/admin/tenants?section=modules');
  assert.equal(normalizeAdminNextPath('/admin/security'), '/admin/security');
});

test('verifyPlatformAdminIdentity surfaces 403 Forbidden cleanly for ordinary users without masking error', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'Platform operator privileges are required to access this operational endpoint',
          statusCode: 403,
        },
      }),
      { status: 403, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  try {
    await assert.rejects(
      () => verifyPlatformAdminIdentity('ordinary-user-jwt'),
      (err: unknown) =>
        err instanceof PlatformAdminApiError &&
        err.status === 403 &&
        /Platform operator privileges/.test(err.message),
    );
  } finally {
    globalThis.fetch = originalFetch;
    configureSessionBridge(null);
  }
});

test('adminFetch rotates expired access token via SessionBridge and invalidates when refresh fails', async () => {
  const originalFetch = globalThis.fetch;
  let invalidatedReason: string | undefined;
  let currentToken = 'expired-admin-at';

  const bridge: SessionBridge = {
    getAccessToken: () => currentToken,
    refreshAccessToken: async () => {
      if (currentToken === 'expired-admin-at') {
        currentToken = 'fresh-admin-at';
        return currentToken;
      }
      return null;
    },
    onSessionInvalidated: (reason) => {
      invalidatedReason = reason;
    },
  };
  configureSessionBridge(bridge);

  let attempt = 0;
  globalThis.fetch = (async (_input, init) => {
    attempt += 1;
    const auth = new Headers(init?.headers).get('authorization');
    if (auth === 'Bearer expired-admin-at') {
      return new Response(
        JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Expired', statusCode: 401 } }),
        { status: 401, headers: { 'Content-Type': 'application/json' } },
      );
    }
    if (auth === 'Bearer fresh-admin-at' && attempt === 2) {
      return new Response(JSON.stringify({ success: true, data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response(
      JSON.stringify({ success: false, error: { code: 'UNAUTHORIZED', message: 'Revoked', statusCode: 401 } }),
      { status: 401, headers: { 'Content-Type': 'application/json' } },
    );
  }) as typeof fetch;

  try {
    const okRes = await adminFetch<{ ok: boolean }>('expired-admin-at', '/overview');
    assert.equal(okRes.ok, true);
    assert.equal(attempt, 2);

    await assert.rejects(
      () => adminFetch('fresh-admin-at', '/overview'),
      (err: unknown) => err instanceof PlatformAdminApiError && err.status === 401,
    );
    assert.match(invalidatedReason ?? '', /Session expired or revoked/);
  } finally {
    globalThis.fetch = originalFetch;
    configureSessionBridge(null);
  }
});

test('buildForwardClientHeaders preserves client IP and User-Agent headers cleanly', () => {
  const req = new Request('https://erp.example.com/api/auth/login', {
    method: 'POST',
    headers: {
      'x-forwarded-for': '203.0.113.10',
      'user-agent': 'Mozilla/5.0 SalesFlowAdminTest',
    },
  });
  const headers = buildForwardClientHeaders(req);
  assert.equal(headers['x-forwarded-for'], '203.0.113.10');
  assert.equal(headers['user-agent'], 'Mozilla/5.0 SalesFlowAdminTest');
});

test('paginated platform admin loaders unwrap ResponseEnvelopeInterceptor arrays and pagination metadata', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        success: true,
        data: [{ id: 'row-1', email: 'ops@acme.com' }],
        pagination: { page: 2, limit: 15, total: 22, totalPages: 2 },
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch;

  try {
    const [tenantsRes, usersRes, auditRes] = await Promise.all([
      fetchPlatformTenants('admin-jwt', { page: 2 }),
      fetchPlatformUsers('admin-jwt', { page: 2 }),
      fetchPlatformAuditLogs('admin-jwt', { page: 2 }),
    ]);

    assert.equal(tenantsRes.items.length, 1);
    assert.equal(tenantsRes.pagination.total, 22);
    assert.equal(usersRes.pagination.totalPages, 2);
    assert.equal(auditRes.items[0]!.id, 'row-1');
  } finally {
    globalThis.fetch = originalFetch;
    configureSessionBridge(null);
  }
});
