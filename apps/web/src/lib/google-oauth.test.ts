import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertSameOriginRequest,
  buildClearGoogleOAuthContextCookie,
  buildClearGoogleOAuthStateCookie,
  buildGoogleOAuthContextCookie,
  buildGoogleOAuthStateCookie,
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
  assert.match(cookie, /Path=\/api\/auth\/google/);
  assert.match(cookie, /Max-Age=600/);
  assert.equal(validateGoogleOAuthState(cookie.split(';')[0], state), true);
  assert.equal(validateGoogleOAuthState(cookie.split(';')[0], 'attacker-state'), false);
  assert.equal(validateGoogleOAuthState(null, state), false);

  const clearedState = buildClearGoogleOAuthStateCookie(req);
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
