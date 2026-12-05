import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildGoogleOAuthStateCookie,
  validateGoogleOAuthState,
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
});
