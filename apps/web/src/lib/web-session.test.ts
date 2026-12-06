import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSameOriginRequest,
  buildAuthSessionCookies,
  buildClearSessionCookies,
  coalesceRefreshRequest,
  forwardPublicAuthPost,
  sanitizeAuthPayloadForBrowser,
  validateDoubleSubmitCsrf,
  WEB_CSRF_COOKIE,
  WEB_CSRF_HEADER,
  WEB_REFRESH_COOKIE,
} from './bff-auth.ts';
import {
  normalizeUserNextPath,
  postPublicAuthJson,
  resolveAuthErrorMessage,
  resolveAuthNoticeMessage,
} from '../components/auth/auth-feedback.ts';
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

test('forwardPublicAuthPost proxies registration via BFF and handles unreachable or non-JSON upstream errors', async () => {
  // 1. Cross-origin request is blocked with 403
  const crossOriginReq = new Request('https://erp.example.com/api/auth/register', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      origin: 'https://evil.example',
      'content-type': 'application/json',
    },
    body: JSON.stringify({ email: 'a@b.com' }),
  });
  const blocked = await forwardPublicAuthPost(crossOriginReq, {
    upstreamPath: '/api/v1/auth/register',
  });
  assert.equal(blocked.ok, false);
  assert.equal(blocked.status, 403);

  // 2. Malformed JSON request returns 400
  const badJsonReq = new Request('https://erp.example.com/api/auth/register', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      origin: 'https://erp.example.com',
      'content-type': 'application/json',
    },
    body: '{not-valid-json',
  });
  const badJson = await forwardPublicAuthPost(badJsonReq, {
    upstreamPath: '/api/v1/auth/register',
  });
  assert.equal(badJson.ok, false);
  assert.equal(badJson.status, 400);

  // 3. Network failure reaching upstream API returns 503 SERVICE_UNAVAILABLE
  const validReq = () =>
    new Request('https://erp.example.com/api/auth/register', {
      method: 'POST',
      headers: {
        host: 'erp.example.com',
        origin: 'https://erp.example.com',
        'content-type': 'application/json',
        'x-forwarded-for': '203.0.113.10',
        'user-agent': 'SalesFlow-Test/1.0',
      },
      body: JSON.stringify({ email: 'new@erp.test', password: 'StrongPassword#2026' }),
    });

  const unreachable = await forwardPublicAuthPost(validReq(), {
    upstreamPath: '/api/v1/auth/register',
    unreachableMessage: 'Registration API is unreachable',
    fetchImpl: async () => {
      throw new Error('connect ECONNREFUSED 127.0.0.1:4000');
    },
  });
  assert.equal(unreachable.ok, false);
  assert.equal(unreachable.status, 503);
  assert.deepEqual(unreachable.payload, {
    success: false,
    error: {
      code: 'SERVICE_UNAVAILABLE',
      message: 'Registration API is unreachable',
      statusCode: 503,
    },
  });

  // 4. Non-JSON HTML response (e.g. proxy misroute or HTML 502) does not throw SyntaxError
  const htmlBadGateway = await forwardPublicAuthPost(validReq(), {
    upstreamPath: '/api/v1/auth/register',
    fallbackErrorCode: 'REGISTRATION_FAILED',
    fallbackErrorMessage: 'Registration failed',
    fetchImpl: async () =>
      new Response('<html>502 Bad Gateway</html>', {
        status: 502,
        headers: { 'Content-Type': 'text/html' },
      }),
  });
  assert.equal(htmlBadGateway.ok, false);
  assert.equal(htmlBadGateway.status, 502);
  assert.equal((htmlBadGateway.payload.error as Record<string, unknown>).code, 'REGISTRATION_FAILED');

  const htmlUnexpected200 = await forwardPublicAuthPost(validReq(), {
    upstreamPath: '/api/v1/auth/register',
    fetchImpl: async () =>
      new Response('<!doctype html><html></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      }),
  });
  assert.equal(htmlUnexpected200.ok, false);
  assert.equal(htmlUnexpected200.status, 502);

  // 5. Upstream 201 JSON registration success is forwarded with client headers
  let capturedUrl = '';
  let capturedHeaders: Record<string, string> = {};
  const created = await forwardPublicAuthPost(validReq(), {
    upstreamPath: '/api/v1/auth/register',
    fetchImpl: async (input, init) => {
      capturedUrl = String(input);
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>;
      return jsonResponse(201, {
        success: true,
        data: { user: { id: 'u-new', email: 'new@erp.test' }, verificationRequired: true },
      });
    },
  });
  assert.equal(created.ok, true);
  assert.equal(created.status, 201);
  assert.match(capturedUrl, /\/api\/v1\/auth\/register$/);
  assert.equal(capturedHeaders['x-forwarded-for'], '203.0.113.10');
  assert.equal(capturedHeaders['user-agent'], 'SalesFlow-Test/1.0');

  // 6. Upstream structured JSON error (e.g. 409 Conflict or 500 DB error) preserves status & payload
  const conflict = await forwardPublicAuthPost(validReq(), {
    upstreamPath: '/api/v1/auth/register',
    fetchImpl: async () =>
      jsonResponse(409, {
        success: false,
        error: {
          code: 'CONFLICT',
          message: 'An account with this email already exists',
          statusCode: 409,
        },
      }),
  });
  assert.equal(conflict.ok, false);
  assert.equal(conflict.status, 409);
  assert.equal(
    (conflict.payload.error as Record<string, unknown>).message,
    'An account with this email already exists',
  );

  // 7. Plain-text 500 crash from upstream API (e.g. FUNCTION_INVOCATION_FAILED) surfaces AUTH_UPSTREAM_ERROR, never UNAUTHORIZED
  const plain500 = await forwardPublicAuthPost(validReq(), {
    upstreamPath: '/api/v1/auth/login',
    fallbackErrorCode: 'AUTH_UPSTREAM_ERROR',
    fallbackErrorMessage:
      'Authentication service returned an unexpected response. Verify API deployment and environment configuration.',
    fetchImpl: async () =>
      new Response('A server error has occurred FUNCTION_INVOCATION_FAILED', {
        status: 500,
        headers: { 'Content-Type': 'text/plain' },
      }),
  });
  assert.equal(plain500.ok, false);
  assert.equal(plain500.status, 500);
  assert.equal((plain500.payload.error as Record<string, unknown>).code, 'AUTH_UPSTREAM_ERROR');
});

test('WebSessionManager and BFF coalesceRefreshRequest handle simultaneous refresh requests safely', async () => {
  let refreshFetchCount = 0;
  const mockFetch: typeof fetch = async (input) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url === '/api/auth/refresh') {
      refreshFetchCount += 1;
      await new Promise((r) => setTimeout(r, 15));
      return jsonResponse(200, {
        success: true,
        csrfToken: 'csrf-sync',
        data: {
          user: {
            id: 'u-sync',
            email: 'sync@erp.test',
            firstName: 'Sync',
            lastName: 'User',
            displayName: 'Sync User',
            avatarUrl: null,
            emailVerified: true,
          },
          sessionId: 'sess-sync',
          accessToken: 'at-coalesced',
          expiresInSeconds: 300,
          refreshExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      });
    }
    return jsonResponse(404, { success: false });
  };

  const manager = new WebSessionManager({
    fetchImpl: mockFetch,
    readDocumentCookie: () => `${WEB_CSRF_COOKIE}=csrf-sync`,
    scheduleTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    cancelTimer: () => {},
  });

  try {
    const [t1, t2, t3] = await Promise.all([
      manager.refreshAccessToken(),
      manager.refreshAccessToken(),
      manager.refreshAccessToken(),
    ]);
    assert.equal(t1, 'at-coalesced');
    assert.equal(t2, 'at-coalesced');
    assert.equal(t3, 'at-coalesced');
    assert.equal(refreshFetchCount, 1);
  } finally {
    manager.dispose();
  }

  // Server-side BFF coalescing shares in-flight upstream refresh for identical token,
  // then removes entry after completion so subsequent replay still reaches upstream.
  let upstreamCalls = 0;
  const runUpstream = () =>
    coalesceRefreshRequest('rt-concurrent-token', async () => {
      upstreamCalls += 1;
      await new Promise((r) => setTimeout(r, 15));
      return {
        ok: true,
        status: 200,
        clearCookies: false,
        payload: { success: true, data: { accessToken: `at-${upstreamCalls}` } },
        refreshToken: `rt-next-${upstreamCalls}`,
        refreshExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
      };
    });

  const [rA, rB] = await Promise.all([runUpstream(), runUpstream()]);
  assert.equal(upstreamCalls, 1);
  assert.equal(rA.refreshToken, 'rt-next-1');
  assert.equal(rB.refreshToken, 'rt-next-1');

  const rAfter = await runUpstream();
  assert.equal(upstreamCalls, 2);
  assert.equal(rAfter.refreshToken, 'rt-next-2');
});

test('auth feedback helpers resolve OAuth/session errors, sanitize redirects, and never swallow API errors', async () => {
  assert.match(resolveAuthErrorMessage('google_cancelled') ?? '', /cancelled/i);
  assert.match(resolveAuthErrorMessage('google_api_unreachable') ?? '', /unreachable/i);
  assert.match(resolveAuthErrorMessage('account_suspended') ?? '', /suspended/i);
  assert.match(resolveAuthNoticeMessage('signed_out') ?? '', /signed out/i);

  assert.equal(normalizeUserNextPath('/sales'), '/sales');
  assert.equal(normalizeUserNextPath('/login'), '/');
  assert.equal(normalizeUserNextPath('/admin/login'), '/');
  assert.equal(normalizeUserNextPath('https://evil.example/steal'), '/');

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    jsonResponse(403, {
      success: false,
      error: { code: 'FORBIDDEN', message: 'Email address must be verified before logging in', statusCode: 403 },
    })) as typeof fetch;

  try {
    const res = await postPublicAuthJson('/api/auth/login', { email: 'u@x.com' }, 'Sign in failed');
    assert.equal(res.ok, false);
    if (!res.ok) {
      assert.match(res.message, /must be verified/i);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }

  // Transient 503 during background refresh preserves in-memory session and records refresh error
  let should503 = false;
  const resilientMgr = new WebSessionManager({
    fetchImpl: async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/login') {
        return jsonResponse(200, {
          success: true,
          csrfToken: 'csrf-resilient',
          data: {
            user: {
              id: 'u-r',
              email: 'r@erp.test',
              firstName: 'R',
              lastName: 'User',
              displayName: 'R User',
              avatarUrl: null,
              emailVerified: true,
            },
            sessionId: 'sess-r',
            accessToken: 'at-initial',
            expiresInSeconds: 120,
            refreshExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          },
        });
      }
      if (url === '/api/auth/refresh' && should503) {
        return jsonResponse(503, {
          success: false,
          error: { code: 'SERVICE_UNAVAILABLE', message: 'API temporarily unreachable', statusCode: 503 },
        });
      }
      return jsonResponse(404, { success: false });
    },
    readDocumentCookie: () => `${WEB_CSRF_COOKIE}=csrf-resilient`,
    scheduleTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    cancelTimer: () => {},
  });

  try {
    const logged = await resilientMgr.login({ email: 'r@erp.test', password: 'StrongPassword#2026' });
    assert.equal(logged.ok, true);
    should503 = true;
    const nextTok = await resilientMgr.refreshAccessToken();
    assert.equal(nextTok, null);
    assert.equal(resilientMgr.getAccessToken(), 'at-initial');
    assert.match(resilientMgr.getLastRefreshError() ?? '', /temporarily unreachable/i);
  } finally {
    resilientMgr.dispose();
  }
});

test('WebSessionManager prevents post-dispose timer leaks and supports authenticated first-time Platform Super Admin bootstrap', async () => {
  let scheduledAfterDispose = false;
  const bootstrapHeaders: Record<string, string> = {};

  const mgr = new WebSessionManager({
    fetchImpl: async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url === '/api/auth/login') {
        return jsonResponse(200, {
          success: true,
          csrfToken: 'csrf-init-1',
          data: {
            user: {
              id: 'u-init',
              email: 'founder@erp.test',
              firstName: 'Founder',
              lastName: 'User',
              displayName: 'Founder User',
              avatarUrl: null,
              emailVerified: true,
              isPlatformOperator: false,
            },
            sessionId: 'sess-init',
            accessToken: 'at-init',
            expiresInSeconds: 900,
            refreshExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
          },
        });
      }
      if (url === '/api/auth/platform-admin/bootstrap') {
        const hdrs = new Headers(init?.headers);
        bootstrapHeaders.authorization = hdrs.get('authorization') ?? '';
        bootstrapHeaders.csrf = hdrs.get(WEB_CSRF_HEADER) ?? '';
        return jsonResponse(200, {
          success: true,
          data: {
            userId: 'u-init',
            email: 'founder@erp.test',
            isPlatformOperator: true,
          },
        });
      }
      return jsonResponse(404, { success: false });
    },
    readDocumentCookie: () => `${WEB_CSRF_COOKIE}=csrf-init-1`,
    scheduleTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    cancelTimer: () => {},
  });

  const logged = await mgr.login({ email: 'founder@erp.test', password: 'StrongPassword#2026' });
  assert.equal(logged.ok, true);

  const bootRes = await mgr.initializeFirstPlatformAdmin({
    bootstrapSecret: 'BootStrap!Strong#Random$Secret998877',
    reason: 'Initial admin setup',
  });
  assert.equal(bootRes.ok, true);
  assert.equal(bootstrapHeaders.authorization, 'Bearer at-init');
  assert.equal(bootstrapHeaders.csrf, 'csrf-init-1');
  assert.equal(mgr.getCurrentSession(), null);

  // Verify disposed manager does not schedule refresh timers when an async refresh completes later
  const disposedMgr = new WebSessionManager({
    fetchImpl: async () =>
      jsonResponse(200, {
        success: true,
        csrfToken: 'csrf-late',
        data: {
          user: {
            id: 'u-late',
            email: 'late@erp.test',
            firstName: 'Late',
            lastName: 'User',
            displayName: 'Late User',
            avatarUrl: null,
            emailVerified: true,
          },
          sessionId: 'sess-late',
          accessToken: 'at-late',
          expiresInSeconds: 900,
          refreshExpiresAt: new Date(Date.now() + 3_600_000).toISOString(),
        },
      }),
    readDocumentCookie: () => `${WEB_CSRF_COOKIE}=csrf-late`,
    scheduleTimer: () => {
      scheduledAfterDispose = true;
      return 2 as unknown as ReturnType<typeof setTimeout>;
    },
    cancelTimer: () => {},
  });

  const pendingRestore = disposedMgr.restoreSession();
  disposedMgr.dispose();
  await pendingRestore;
  assert.equal(scheduledAfterDispose, false);
  assert.equal(disposedMgr.getCurrentSession(), null);
});
