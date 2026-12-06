import assert from 'node:assert/strict';
import test from 'node:test';
import {
  evaluateWebDemoAuthEnvironment,
  executeDemoLoginPost,
  executeDemoResetPost,
  executeDemoStatusGet,
  WEB_CSRF_COOKIE,
  WEB_CSRF_HEADER,
  WEB_REFRESH_COOKIE,
} from './bff-auth.ts';
import { WebSessionManager } from './web-session.ts';

test('evaluateWebDemoAuthEnvironment enforces strict Vercel Preview & local dev gates', () => {
  assert.deepEqual(
    evaluateWebDemoAuthEnvironment({ DEMO_AUTH_ENABLED: 'false', NODE_ENV: 'development' }),
    { enabled: false, environment: 'disabled', reasonCode: 'demo_auth_disabled' },
  );

  assert.deepEqual(
    evaluateWebDemoAuthEnvironment({ DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'development' }),
    { enabled: true, environment: 'local-development', reasonCode: 'ok' },
  );

  assert.deepEqual(
    evaluateWebDemoAuthEnvironment({ DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'test' }),
    { enabled: true, environment: 'test', reasonCode: 'ok' },
  );

  // Vercel Preview builds run with NODE_ENV=production + VERCEL=1 + VERCEL_ENV=preview
  assert.deepEqual(
    evaluateWebDemoAuthEnvironment({
      DEMO_AUTH_ENABLED: 'true',
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'preview',
    }),
    { enabled: true, environment: 'vercel-preview', reasonCode: 'ok' },
  );

  // Production deployments MUST fail closed even if DEMO_AUTH_ENABLED=true
  assert.deepEqual(
    evaluateWebDemoAuthEnvironment({
      DEMO_AUTH_ENABLED: 'true',
      NODE_ENV: 'production',
      VERCEL: '1',
      VERCEL_ENV: 'production',
    }),
    { enabled: false, environment: 'disabled', reasonCode: 'demo_auth_blocked_in_production' },
  );

  assert.deepEqual(
    evaluateWebDemoAuthEnvironment({
      DEMO_AUTH_ENABLED: 'true',
      NODE_ENV: 'production',
    }),
    { enabled: false, environment: 'disabled', reasonCode: 'demo_auth_blocked_in_production' },
  );
});

test('Demo BFF routes enforce environment gate, origin, CSRF, and cookie stripping', async () => {
  const prodStatus = await executeDemoStatusGet(
    new Request('https://erp.example.com/api/auth/demo/status'),
    async () => {
      throw new Error('Should not reach upstream in production');
    },
    { DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'production' },
  );
  assert.equal(prodStatus.status, 200);
  assert.equal((prodStatus.body.data as Record<string, unknown>).enabled, false);

  const prodLogin = await executeDemoLoginPost(
    new Request('https://erp.example.com/api/auth/demo/login', {
      method: 'POST',
      headers: { host: 'erp.example.com', origin: 'https://erp.example.com', 'content-type': 'application/json' },
      body: JSON.stringify({ accountType: 'WORKSPACE_ADMIN' }),
    }),
    async () => {
      throw new Error('Should not reach upstream in production');
    },
    { DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'production' },
  );
  assert.equal(prodLogin.status, 403);

  const crossOriginLogin = await executeDemoLoginPost(
    new Request('https://preview.vercel.app/api/auth/demo/login', {
      method: 'POST',
      headers: { host: 'preview.vercel.app', origin: 'https://evil.example', 'content-type': 'application/json' },
      body: JSON.stringify({ accountType: 'WORKSPACE_ADMIN' }),
    }),
    fetch,
    { DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'preview' },
  );
  assert.equal(crossOriginLogin.status, 403);

  const previewLogin = await executeDemoLoginPost(
    new Request('https://preview.vercel.app/api/auth/demo/login', {
      method: 'POST',
      headers: {
        host: 'preview.vercel.app',
        origin: 'https://preview.vercel.app',
        'x-forwarded-proto': 'https',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ accountType: 'WORKSPACE_ADMIN' }),
    }),
    async (url, init) => {
      assert.match(String(url), /\/api\/v1\/auth\/demo\/login$/);
      assert.equal(JSON.parse(String(init?.body)).accountType, 'WORKSPACE_ADMIN');
      return new Response(
        JSON.stringify({
          success: true,
          data: {
            user: {
              id: 'demo-user-1',
              email: 'demo-admin@demo.salesflow.dev',
              firstName: 'Alex',
              lastName: 'Mercer',
              displayName: 'Alex Mercer [DEMO]',
              avatarUrl: null,
              emailVerified: true,
              isPlatformOperator: false,
              isDemo: true,
            },
            sessionId: 'demo-sess-1',
            accessToken: 'demo-access-jwt',
            refreshToken: 'demo-refresh-secret',
            expiresInSeconds: 900,
            refreshExpiresAt: new Date(Date.now() + 604800_000).toISOString(),
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
    { DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'preview' },
  );

  assert.equal(previewLogin.status, 200);
  const browserData = previewLogin.body.data as Record<string, unknown>;
  assert.equal(browserData.accessToken, 'demo-access-jwt');
  assert.equal('refreshToken' in browserData, false);
  assert.equal((browserData.user as Record<string, unknown>).isDemo, true);
  assert.equal(previewLogin.setCookies.length, 2);
  assert.match(previewLogin.setCookies[0]!, new RegExp(`^${WEB_REFRESH_COOKIE}=`));
  assert.match(previewLogin.setCookies[0]!, /HttpOnly/);
  assert.match(previewLogin.setCookies[1]!, new RegExp(`^${WEB_CSRF_COOKIE}=`));

  const resetWithoutCsrf = await executeDemoResetPost(
    new Request('https://preview.vercel.app/api/auth/demo/reset', {
      method: 'POST',
      headers: {
        host: 'preview.vercel.app',
        origin: 'https://preview.vercel.app',
        authorization: 'Bearer demo-access-jwt',
      },
    }),
    fetch,
    { DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'preview' },
  );
  assert.equal(resetWithoutCsrf.status, 403);

  const resetSuccess = await executeDemoResetPost(
    new Request('https://preview.vercel.app/api/auth/demo/reset', {
      method: 'POST',
      headers: {
        host: 'preview.vercel.app',
        origin: 'https://preview.vercel.app',
        authorization: 'Bearer demo-access-jwt',
        cookie: `${WEB_CSRF_COOKIE}=csrf-demo-123`,
        [WEB_CSRF_HEADER]: 'csrf-demo-123',
      },
    }),
    async (url, init) => {
      assert.match(String(url), /\/api\/v1\/auth\/demo\/reset$/);
      assert.equal((init?.headers as Record<string, string>).Authorization, 'Bearer demo-access-jwt');
      return new Response(
        JSON.stringify({ success: true, data: { reset: true, tenantId: 'demo-t-2' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
    { DEMO_AUTH_ENABLED: 'true', NODE_ENV: 'production', VERCEL: '1', VERCEL_ENV: 'preview' },
  );
  assert.equal(resetSuccess.status, 200);
});

test('WebSessionManager.demoLogin and resetDemoWorkspace update session state cleanly', async () => {
  const manager = new WebSessionManager({
    fetchImpl: async (url) => {
      const target = String(url);
      if (target === '/api/auth/demo/login') {
        return new Response(
          JSON.stringify({
            success: true,
            csrfToken: 'csrf-tok-demo',
            data: {
              user: {
                id: 'demo-user-1',
                email: 'demo-admin@demo.salesflow.dev',
                firstName: 'Alex',
                lastName: 'Mercer',
                displayName: 'Alex Mercer [DEMO]',
                avatarUrl: null,
                emailVerified: true,
                isPlatformOperator: false,
                isDemo: true,
              },
              sessionId: 'sess-demo-1',
              accessToken: 'at-demo-1',
              expiresInSeconds: 900,
              refreshExpiresAt: new Date(Date.now() + 604800_000).toISOString(),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (target === '/api/auth/demo/reset') {
        return new Response(
          JSON.stringify({ success: true, data: { tenantId: 'demo-tenant-2', resetAt: '2026-12-06T00:00:00Z' } }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      throw new Error(`Unexpected fetch target: ${target}`);
    },
  });

  const loginRes = await manager.demoLogin({ accountType: 'WORKSPACE_ADMIN' });
  assert.equal(loginRes.ok, true);
  if (loginRes.ok) {
    assert.equal(loginRes.session.user.isDemo, true);
    assert.equal(loginRes.session.user.email, 'demo-admin@demo.salesflow.dev');
  }

  const resetRes = await manager.resetDemoWorkspace();
  assert.equal(resetRes.ok, true);
  if (resetRes.ok) {
    assert.equal(resetRes.tenantId, 'demo-tenant-2');
  }
  manager.dispose();
});
