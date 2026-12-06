import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  executeEmergencyAccessPost,
  WEB_CSRF_COOKIE,
  WEB_REFRESH_COOKIE,
} from './bff-auth.ts';
import { WebSessionManager } from './web-session.ts';

test('executeEmergencyAccessPost enforces origin, production HTTPS, HttpOnly session cookies, and never logs emergency code', async () => {
  const capturedLogs: string[] = [];
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;
  const env = process.env as Record<string, string | undefined>;
  const origNodeEnv = env.NODE_ENV;
  console.info = (msg?: unknown) => capturedLogs.push(String(msg));
  console.warn = (msg?: unknown) => capturedLogs.push(String(msg));
  console.error = (msg?: unknown) => capturedLogs.push(String(msg));

  const secretEmergencyCode = 'TestEmergencyCode#9876543210-Random';
  const refreshSecret = 'rt-emergency-secret-value-1111';
  const accessSecret = 'at-emergency-secret-value-2222';

  try {
    // 1. Cross-origin rejected with 403
    const crossOrigin = await executeEmergencyAccessPost(
      new Request('https://erp.example.com/api/auth/emergency-access', {
        method: 'POST',
        headers: {
          host: 'erp.example.com',
          origin: 'https://attacker.example',
          'x-forwarded-proto': 'https',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          email: 'user@erp.example',
          emergencyCode: secretEmergencyCode,
          deviceName: 'Browser',
        }),
      }),
    );
    assert.equal(crossOrigin.status, 403);

    // 2. HTTP rejected in production
    env.NODE_ENV = 'production';
    const httpInProd = await executeEmergencyAccessPost(
      new Request('http://erp.example.com/api/auth/emergency-access', {
        method: 'POST',
        headers: {
          host: 'erp.example.com',
          origin: 'http://erp.example.com',
          'x-forwarded-proto': 'http',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          email: 'user@erp.example',
          emergencyCode: secretEmergencyCode,
          deviceName: 'Browser',
        }),
      }),
    );
    assert.equal(httpInProd.status, 403);

    // 3. Valid HTTPS same-origin request strips refreshToken from JSON, sets HttpOnly cookie, and returns remediationRequired
    const successRes = await executeEmergencyAccessPost(
      new Request('https://erp.example.com/api/auth/emergency-access', {
        method: 'POST',
        headers: {
          host: 'erp.example.com',
          origin: 'https://erp.example.com',
          'x-forwarded-proto': 'https',
          'content-type': 'application/json',
        },
        body: JSON.stringify({
          email: 'user@erp.example',
          emergencyCode: secretEmergencyCode,
          deviceName: 'Recovery Browser',
        }),
      }),
      async (url, init) => {
        assert.match(String(url), /\/api\/v1\/auth\/emergency-access$/);
        const sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        assert.equal(sent.deviceName, 'Recovery Browser');
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              user: {
                id: 'u-1',
                email: 'user@erp.example',
                firstName: 'Verified',
                lastName: 'User',
                displayName: 'Verified User',
                avatarUrl: null,
                emailVerified: true,
                isPlatformOperator: false,
              },
              sessionId: 'sess-em-1',
              accessToken: accessSecret,
              refreshToken: refreshSecret,
              expiresInSeconds: 900,
              refreshExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
              emergencyAccessUsed: true,
              remediationRequired: true,
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    );

    assert.equal(successRes.status, 200);
    const data = successRes.body.data as Record<string, unknown>;
    assert.equal('refreshToken' in data, false);
    assert.equal(data.emergencyAccessUsed, true);
    assert.equal(data.remediationRequired, true);
    assert.ok(successRes.setCookies.some((c) => c.startsWith(`${WEB_REFRESH_COOKIE}=`) && c.includes('HttpOnly') && c.includes('Secure')));
    assert.ok(successRes.setCookies.some((c) => c.startsWith(`${WEB_CSRF_COOKIE}=`)));

    const serializedBody = JSON.stringify(successRes.body);
    assert.doesNotMatch(serializedBody, new RegExp(secretEmergencyCode));

    const joinedLogs = capturedLogs.join('\n');
    assert.doesNotMatch(joinedLogs, new RegExp(secretEmergencyCode));
    assert.doesNotMatch(joinedLogs, new RegExp(refreshSecret));
    assert.doesNotMatch(joinedLogs, new RegExp(accessSecret));
  } finally {
    env.NODE_ENV = origNodeEnv;
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
  }
});

test('WebSessionManager.emergencyLogin establishes active session and login/warning pages render required text without leaking code', async () => {
  const mgr = new WebSessionManager({
    fetchImpl: async (input) => {
      assert.equal(String(input), '/api/auth/emergency-access');
      return new Response(
        JSON.stringify({
          success: true,
          csrfToken: 'csrf-em-1',
          data: {
            user: {
              id: 'u-1',
              email: 'user@erp.example',
              firstName: 'Verified',
              lastName: 'User',
              displayName: 'Verified User',
              avatarUrl: null,
              emailVerified: true,
            },
            sessionId: 'sess-em-2',
            accessToken: 'at-em-2',
            expiresInSeconds: 900,
            refreshExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
            emergencyAccessUsed: true,
            remediationRequired: true,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    },
    readDocumentCookie: () => '',
    scheduleTimer: () => 1 as unknown as ReturnType<typeof setTimeout>,
    cancelTimer: () => {},
  });

  try {
    const res = await mgr.emergencyLogin({
      email: 'user@erp.example',
      emergencyCode: 'any-code',
      deviceName: 'Browser',
    });
    assert.equal(res.ok, true);
    if (res.ok) {
      assert.equal(res.remediationRequired, true);
      assert.equal(mgr.getAccessToken(), 'at-em-2');
    }
  } finally {
    mgr.dispose();
  }

  const webAppDir = path.resolve(import.meta.dirname, '..', 'app');
  const loginPage = fs.readFileSync(path.join(webAppDir, 'login', 'page.tsx'), 'utf8');
  const warningPage = fs.readFileSync(
    path.join(webAppDir, 'emergency-access', 'warning', 'page.tsx'),
    'utf8',
  );
  const emergencyPage = fs.readFileSync(
    path.join(webAppDir, 'emergency-access', 'page.tsx'),
    'utf8',
  );

  assert.match(loginPage, /Emergency access/);
  assert.match(
    warningPage,
    /Emergency access was used\. Disable emergency access and configure Google OAuth before[\s\S]*continuing\./,
  );
  const forbidden = String.fromCharCode(49, 49, 54, 51);
  assert.equal(loginPage.includes(forbidden), false);
  assert.equal(warningPage.includes(forbidden), false);
  assert.equal(emergencyPage.includes(forbidden), false);
});
