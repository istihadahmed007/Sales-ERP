import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSameOriginRequest,
  buildClearGoogleOAuthContextCookie,
  buildClearGoogleOAuthStateCookie,
  buildGoogleOAuthContextCookie,
  buildGoogleOAuthStateCookie,
  executeGoogleOAuthCallback,
  executeGoogleOAuthStart,
  mapGoogleCallbackErrorCode,
  normalizeGoogleAuthLoginPath,
  normalizeSafeAppRedirectPath,
  readGoogleOAuthContextCookie,
  validateGoogleOAuthState,
  WEB_GOOGLE_CONTEXT_COOKIE,
  WEB_GOOGLE_STATE_COOKIE,
} from './bff-auth.ts';

test('Google OAuth state is bound to a short-lived HttpOnly same-origin cookie', () => {
  const req = new Request('https://erp.example.com/api/auth/google', {
    headers: { host: 'erp.example.com', 'x-forwarded-proto': 'https' },
  });
  const state = 'a-random-one-time-state-value-123456789';
  const cookie = buildGoogleOAuthStateCookie(req, state);

  assert.match(cookie, new RegExp(`^${WEB_GOOGLE_STATE_COOKIE}=`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Path=\/api\/auth\/google\/callback/);
  assert.match(cookie, /Max-Age=600/);
  assert.equal(validateGoogleOAuthState(cookie.split(';')[0], state), true);
  assert.equal(validateGoogleOAuthState(cookie.split(';')[0], 'attacker-state'), false);
  assert.equal(validateGoogleOAuthState(null, state), false);

  const clearedState = buildClearGoogleOAuthStateCookie(req);
  assert.match(clearedState, /Path=\/api\/auth\/google\/callback/);
  assert.match(clearedState, /Max-Age=0/);
});

test('Google OAuth context cookie preserves safe login origin and return path without open redirects', () => {
  const req = new Request('https://erp.example.com/api/auth/google', {
    headers: { host: 'erp.example.com', 'x-forwarded-proto': 'https' },
  });

  assert.equal(normalizeGoogleAuthLoginPath('/admin/login'), '/admin/login');
  assert.equal(normalizeGoogleAuthLoginPath('/login'), '/login');
  assert.equal(normalizeGoogleAuthLoginPath('https://evil.example/phish'), '/login');

  assert.equal(normalizeSafeAppRedirectPath('/admin/tenants'), '/admin/tenants');
  assert.equal(normalizeSafeAppRedirectPath('https://evil.example'), '/');
  assert.equal(normalizeSafeAppRedirectPath('//evil.example'), '/');
  assert.equal(normalizeSafeAppRedirectPath('/api/auth/google'), '/');
  assert.equal(normalizeSafeAppRedirectPath('/admin\\evil'), '/');

  const ctxCookie = buildGoogleOAuthContextCookie(req, {
    from: '/admin/login',
    next: '/admin/tenants',
  });
  assert.match(ctxCookie, new RegExp(`^${WEB_GOOGLE_CONTEXT_COOKIE}=`));
  assert.match(ctxCookie, /HttpOnly/);
  assert.match(ctxCookie, /Secure/);
  assert.deepEqual(readGoogleOAuthContextCookie(ctxCookie.split(';')[0]), {
    from: '/admin/login',
    next: '/admin/tenants',
  });

  const clearedCtx = buildClearGoogleOAuthContextCookie(req);
  assert.match(clearedCtx, /Max-Age=0/);
});

test('mapGoogleCallbackErrorCode and sec-fetch-site origin enforcement surface truthful errors', () => {
  assert.equal(mapGoogleCallbackErrorCode(403, 'Account access is suspended'), 'account_suspended');
  assert.equal(mapGoogleCallbackErrorCode(400, 'Invalid or expired OAuth state'), 'google_state_invalid');
  assert.equal(mapGoogleCallbackErrorCode(401, 'Google account email must be verified'), 'google_email_unverified');
  assert.equal(mapGoogleCallbackErrorCode(401, 'Google ID token nonce validation failed'), 'google_state_invalid');
  assert.equal(mapGoogleCallbackErrorCode(409, 'Conflict'), 'google_account_conflict');
  assert.equal(mapGoogleCallbackErrorCode(503, 'Unavailable'), 'google_unavailable');

  const crossSiteReq = new Request('https://erp.example.com/api/auth/login', {
    method: 'POST',
    headers: {
      host: 'erp.example.com',
      'sec-fetch-site': 'cross-site',
    },
  });
  assert.equal(assertSameOriginRequest(crossSiteReq).ok, false);
});

test('executeGoogleOAuthStart & executeGoogleOAuthCallback enforce redirect URI, clear cookies, map errors, and never log secrets', async () => {
  const capturedLogs: string[] = [];
  const origInfo = console.info;
  const origWarn = console.warn;
  const origError = console.error;
  console.info = (msg?: unknown) => capturedLogs.push(String(msg));
  console.warn = (msg?: unknown) => capturedLogs.push(String(msg));
  console.error = (msg?: unknown) => capturedLogs.push(String(msg));

  const authCode = '4/0AcvDMr-SECRET-AUTH-CODE';
  const refreshSecret = 'rt-secret-cookie-value-9999';
  const accessSecret = 'at-secret-token-value-8888';

  try {
    // 1. Start rejects API callback redirect_uri with google_redirect_mismatch
    const startMismatchReq = new Request('https://erp.example.com/api/auth/google?from=/login&next=/sales', {
      headers: { host: 'erp.example.com', 'x-forwarded-proto': 'https' },
    });
    const mismatchRes = await executeGoogleOAuthStart(startMismatchReq, async () => {
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('state', 'st-1');
      authUrl.searchParams.set('redirect_uri', 'https://api.example.com/api/v1/auth/oauth/google/callback');
      return new Response(
        JSON.stringify({ success: true, data: { authorizationUrl: authUrl.toString(), state: 'st-1' } }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    assert.match(mismatchRes.location, /auth_error=google_redirect_mismatch/);
    assert.ok(mismatchRes.setCookies.some((c) => c.includes(`${WEB_GOOGLE_STATE_COOKIE}=`) && c.includes('Max-Age=0')));

    // 2. Start surfaces google_not_configured and google_redis_unavailable accurately
    const notConfiguredRes = await executeGoogleOAuthStart(startMismatchReq, async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'google_not_configured', message: 'Google OAuth is not configured' },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    assert.match(notConfiguredRes.location, /auth_error=google_not_configured/);

    const redisDownRes = await executeGoogleOAuthStart(startMismatchReq, async () =>
      new Response(
        JSON.stringify({
          success: false,
          error: { code: 'google_redis_unavailable', message: 'Redis down' },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    assert.match(redisDownRes.location, /auth_error=google_redis_unavailable/);

    const nonJson503Res = await executeGoogleOAuthStart(startMismatchReq, async () =>
      new Response('<html>Service Unavailable</html>', {
        status: 503,
        headers: { 'Content-Type': 'text/html' },
      }),
    );
    assert.match(nonJson503Res.location, /auth_error=google_unavailable/);

    const unreachableRes = await executeGoogleOAuthStart(startMismatchReq, async () => {
      throw new Error('ECONNREFUSED');
    });
    assert.match(unreachableRes.location, /auth_error=google_api_unreachable/);

    // 3. Valid start sets HttpOnly, SameSite=Lax, Secure, Path=/api/auth/google/callback, Max-Age=600 cookies
    const validStartRes = await executeGoogleOAuthStart(startMismatchReq, async () => {
      const authUrl = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      authUrl.searchParams.set('state', 'st-valid-123');
      authUrl.searchParams.set('redirect_uri', 'https://erp.example.com/api/auth/google/callback');
      return new Response(
        JSON.stringify({
          success: true,
          data: { authorizationUrl: authUrl.toString(), state: 'st-valid-123' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    });
    assert.ok(validStartRes.location.startsWith('https://accounts.google.com/o/oauth2/v2/auth'));
    const stateCookieHeader = validStartRes.setCookies[0]!;
    const ctxCookieHeader = validStartRes.setCookies[1]!;
    assert.match(stateCookieHeader, /HttpOnly/);
    assert.match(stateCookieHeader, /Secure/);
    assert.match(stateCookieHeader, /SameSite=Lax/);
    assert.match(stateCookieHeader, /Path=\/api\/auth\/google\/callback/);
    assert.match(stateCookieHeader, /Max-Age=600/);

    // 4. Invalid state rejected and clears OAuth cookies
    const badStateCallback = await executeGoogleOAuthCallback(
      new Request(
        `https://erp.example.com/api/auth/google/callback?code=${encodeURIComponent(authCode)}&state=tampered`,
        {
          headers: {
            host: 'erp.example.com',
            'x-forwarded-proto': 'https',
            cookie: `${stateCookieHeader.split(';')[0]}; ${ctxCookieHeader.split(';')[0]}`,
          },
        },
      ),
    );
    assert.match(badStateCallback.location, /auth_error=google_state_invalid/);
    assert.ok(badStateCallback.setCookies.some((c) => c.includes(`${WEB_GOOGLE_STATE_COOKIE}=`) && c.includes('Max-Age=0')));
    assert.ok(badStateCallback.setCookies.some((c) => c.includes(`${WEB_GOOGLE_CONTEXT_COOKIE}=`) && c.includes('Max-Age=0')));

    // 5. Successful callback issues HttpOnly session cookies, clears OAuth cookies, and redirects to next
    const validCallback = await executeGoogleOAuthCallback(
      new Request(
        `https://erp.example.com/api/auth/google/callback?code=${encodeURIComponent(authCode)}&state=st-valid-123`,
        {
          headers: {
            host: 'erp.example.com',
            'x-forwarded-proto': 'https',
            cookie: `${stateCookieHeader.split(';')[0]}; ${ctxCookieHeader.split(';')[0]}`,
          },
        },
      ),
      async (url) => {
        assert.match(String(url), /\/api\/v1\/auth\/oauth\/google\/callback\?/);
        return new Response(
          JSON.stringify({
            success: true,
            data: {
              accessToken: accessSecret,
              refreshToken: refreshSecret,
              refreshExpiresAt: new Date(Date.now() + 3600_000).toISOString(),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    );
    assert.equal(validCallback.location, 'https://erp.example.com/sales');
    assert.ok(validCallback.setCookies.some((c) => c.includes(`${WEB_GOOGLE_STATE_COOKIE}=`) && c.includes('Max-Age=0')));
    assert.ok(validCallback.setCookies.some((c) => c.includes(`${WEB_GOOGLE_CONTEXT_COOKIE}=`) && c.includes('Max-Age=0')));
    assert.ok(validCallback.setCookies.some((c) => c.includes('sf_web_refresh=') && c.includes('HttpOnly')));

    // 6. Verify structured logs never contain auth codes, tokens, or cookie values
    const joinedLogs = capturedLogs.join('\n');
    assert.doesNotMatch(joinedLogs, new RegExp(authCode));
    assert.doesNotMatch(joinedLogs, new RegExp(refreshSecret));
    assert.doesNotMatch(joinedLogs, new RegExp(accessSecret));
    assert.doesNotMatch(joinedLogs, /st-valid-123/);
    for (const line of capturedLogs) {
      const parsed = JSON.parse(line) as Record<string, unknown>;
      assert.deepEqual(Object.keys(parsed).sort(), ['errorCode', 'requestId', 'route', 'status', 'timestamp']);
    }
  } finally {
    console.info = origInfo;
    console.warn = origWarn;
    console.error = origError;
  }
});
