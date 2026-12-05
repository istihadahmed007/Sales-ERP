import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSameOriginRequest,
  buildAuthSessionCookies,
  buildClearSessionCookies,
  sanitizeAuthPayloadForBrowser,
  validateDoubleSubmitCsrf,
  WEB_CSRF_COOKIE,
  WEB_CSRF_HEADER,
  WEB_REFRESH_COOKIE,
} from './bff-auth.ts';
import { apiRequest } from './crm-client.ts';
import { configureSessionBridge, WebSessionManager } from './web-session.ts';

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('BFF cookie helpers keep refreshToken in HttpOnly SameSite=Lax cookie and strip it from browser JSON', () => {
  const req = new Request('https://erp.example.com/api/auth/login', {
    method: 'POST',
    headers: { host: 'erp.example.com', origin: 'https://erp.example.com' },
  });

  const cookies = buildAuthSessionCookies(
    req,
    'rt-secret-token-value-1234',
    new Date(Date.now() + 60_000).toISOString(),
    'csrf-token-value-abc',
  );

  assert.equal(cookies.length, 2);
  assert.match(cookies[0]!, new RegExp(`^${WEB_REFRESH_COOKIE}=`));
  assert.match(cookies[0]!, /HttpOnly/);
  assert.match(cookies[0]!, /SameSite=Lax/);
  assert.match(cookies[0]!, /Secure/);
  assert.match(cookies[0]!, /Path=\/api\/auth/);

  assert.match(cookies[1]!, new RegExp(`^${WEB_CSRF_COOKIE}=csrf-token-value-abc`));
  assert.doesNotMatch(cookies[1]!, /HttpOnly/);

  const sanitized = sanitizeAuthPayloadForBrowser({
    accessToken: 'at-123',
    refreshToken: 'rt-secret-token-value-1234',
    sessionId: 'sess-1',
  });
  assert.equal(sanitized.accessToken, 'at-123');
  assert.equal('refreshToken' in sanitized, false);

  const cleared = buildClearSessionCookies(req);
  assert.match(cleared[0]!, /Max-Age=0/);
  assert.match(cleared[1]!, /Max-Age=0/);
});

test('BFF CSRF and Origin checks reject cross-origin or mismatched CSRF tokens with errors', () => {
  const crossOriginReq = new Request('https://erp.example.com/api/auth/login', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      origin: 'https://evil.attacker.example',
    },
  });
  assert.equal(assertSameOriginRequest(crossOriginReq).ok, false);

  const missingCsrfReq = new Request('https://erp.example.com/api/auth/refresh', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      origin: 'https://erp.example.com',
      cookie: `${WEB_CSRF_COOKIE}=expected-csrf; ${WEB_REFRESH_COOKIE}=rt-1`,
    },
  });
  assert.equal(validateDoubleSubmitCsrf(missingCsrfReq).ok, false);

  const mismatchedCsrfReq = new Request('https://erp.example.com/api/auth/refresh', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      origin: 'https://erp.example.com',
      cookie: `${WEB_CSRF_COOKIE}=expected-csrf`,
      [WEB_CSRF_HEADER]: 'wrong-token-1',
    },
  });
  assert.equal(validateDoubleSubmitCsrf(mismatchedCsrfReq).ok, false);

  const validCsrfReq = new Request('https://erp.example.com/api/auth/refresh', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      origin: 'https://erp.example.com',
      cookie: `${WEB_CSRF_COOKIE}=expected-csrf`,
      [WEB_CSRF_HEADER]: 'expected-csrf',
    },
  });
  assert.equal(validateDoubleSubmitCsrf(validCsrfReq).ok, true);
});

test('WebSessionManager restores session on reload, rotates expiring token, retries 401 once, and clears on logout', async () => {
  let virtualNow = 1_000_000;
  let scheduledCallback: (() => void) | null = null;
  const cookieJar = `${WEB_CSRF_COOKIE}=csrf-abc123`;
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  const changes: Array<{ hasSession: boolean; notice?: string }> = [];

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const hdrObj: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => {
      hdrObj[k.toLowerCase()] = v;
    });
    calls.push({ url, headers: hdrObj });

    if (url === '/api/auth/refresh') {
      assert.equal(hdrObj[WEB_CSRF_HEADER], 'csrf-abc123');
      const tokenNum = calls.filter((c) => c.url === '/api/auth/refresh').length;
      return jsonResponse(200, {
        success: true,
        csrfToken: 'csrf-abc123',
        data: {
          user: {
            id: 'u-1',
            email: 'ops@erp.test',
            firstName: 'Ops',
            lastName: 'User',
            displayName: 'Ops User',
            avatarUrl: null,
            emailVerified: true,
          },
          sessionId: 'sess-99',
          accessToken: `access-token-v${tokenNum}`,
          expiresInSeconds: 120,
          refreshExpiresAt: new Date(virtualNow + 3_600_000).toISOString(),
        },
      });
    }

    if (url.endsWith('/api/v1/tenants')) {
      if (hdrObj.authorization === 'Bearer access-token-v1') {
        return jsonResponse(401, {
          success: false,
          error: { code: 'UNAUTHORIZED', message: 'Expired', statusCode: 401 },
        });
      }
      if (hdrObj.authorization === 'Bearer access-token-v2') {
        return jsonResponse(200, {
          success: true,
          data: [{ id: 't-1', name: 'Acme', slug: 'acme' }],
        });
      }
    }

    if (url === '/api/auth/logout') {
      return jsonResponse(200, { success: true, data: { loggedOut: true } });
    }

    return jsonResponse(404, { success: false, error: { code: 'NOT_FOUND', message: 'Not found', statusCode: 404 } });
  };

  const manager = new WebSessionManager({
    fetchImpl: mockFetch,
    readDocumentCookie: () => cookieJar,
    now: () => virtualNow,
    scheduleTimer: (cb) => {
      scheduledCallback = cb;
      return 1 as unknown as ReturnType<typeof setTimeout>;
    },
    cancelTimer: () => {
      scheduledCallback = null;
    },
    onSessionChanged: (s, notice) => {
      changes.push({ hasSession: Boolean(s), notice });
    },
  });

  // 1. Page reload triggers session restoration via HttpOnly cookie + CSRF header
  const restored = await manager.restoreSession();
  assert.ok(restored);
  assert.equal(restored.accessToken, 'access-token-v1');
  assert.equal(manager.isAccessTokenExpiring(), false);

  // Advance clock past access token lead-time window
  virtualNow += 100_000;
  assert.equal(manager.isAccessTokenExpiring(), true);

  // 2. Wire apiRequest bridge -> 401 on expired access-token-v1 refreshes once and retries cleanly
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  configureSessionBridge(manager);
  try {
    const tenants = await apiRequest<Array<{ id: string }>>(restored.accessToken, '/tenants');
    assert.equal(tenants.length, 1);
    assert.equal(tenants[0]!.id, 't-1');
    assert.equal(manager.getAccessToken(), 'access-token-v2');
    assert.ok(scheduledCallback !== null);

    // 3. Logout revokes session, cancels timer, clears state
    await manager.logout();
    assert.equal(manager.getCurrentSession(), null);
    assert.equal(scheduledCallback, null);
    const logoutCall = calls.find((c) => c.url === '/api/auth/logout');
    assert.ok(logoutCall);
    assert.equal(logoutCall.headers.authorization, 'Bearer access-token-v2');
    assert.equal(logoutCall.headers[WEB_CSRF_HEADER], 'csrf-abc123');
  } finally {
    configureSessionBridge(null);
    globalThis.fetch = originalFetch;
    manager.dispose();
  }
});

test('WebSessionManager invalidates active session cleanly when refresh fails (revoked/expired refresh)', async () => {
  const notices: string[] = [];
  let failRefresh = false;

  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/auth/csrf') {
      return jsonResponse(200, { success: true, csrfToken: 'csrf-fresh' });
    }
    if (url === '/api/auth/login') {
      return jsonResponse(200, {
        success: true,
        csrfToken: 'csrf-fresh',
        data: {
          user: {
            id: 'u-1',
            email: 'ops@erp.test',
            firstName: 'Ops',
            lastName: 'User',
            displayName: 'Ops User',
            avatarUrl: null,
            emailVerified: true,
          },
          sessionId: 'sess-1',
          accessToken: 'stale-access',
          expiresInSeconds: 60,
          refreshExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      });
    }
    if (url === '/api/auth/refresh') {
      return jsonResponse(401, {
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Refresh revoked', statusCode: 401 },
      });
    }
    if (failRefresh) {
      return jsonResponse(401, {
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Unauthorized', statusCode: 401 },
      });
    }
    return jsonResponse(200, { success: true, data: {} });
  };

  const manager = new WebSessionManager({
    fetchImpl: mockFetch,
    readDocumentCookie: () => '',
    scheduleTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    cancelTimer: () => {},
    onSessionChanged: (_s, notice) => {
      if (notice) notices.push(notice);
    },
  });

  const loginRes = await manager.login({ email: 'ops@erp.test', password: 'StrongPassword#2026' });
  assert.equal(loginRes.ok, true);

  failRefresh = true;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = mockFetch;
  configureSessionBridge(manager);
  try {
    await assert.rejects(() => apiRequest('stale-access', '/tenants'), /Unauthorized|401/);
    assert.equal(manager.getCurrentSession(), null);
    assert.ok(notices.length >= 1);
  } finally {
    configureSessionBridge(null);
    globalThis.fetch = originalFetch;
    manager.dispose();
  }
});
