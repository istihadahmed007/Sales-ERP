import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  buildAuthSessionCookies,
  buildClearGoogleOAuthContextCookie,
  buildClearGoogleOAuthStateCookie,
  buildForwardClientHeaders,
  generateCsrfToken,
  getExpectedRequestOrigin,
  mapGoogleCallbackErrorCode,
  readGoogleOAuthContextCookie,
  validateGoogleOAuthState,
} from '@/lib/bff-auth';

interface GoogleCallbackEnvelope {
  success?: boolean;
  data?: Record<string, unknown>;
  error?: { message?: string };
}

function redirectWithError(
  req: Request,
  from: '/login' | '/admin/login' | '/',
  next: string,
  code: string,
) {
  const destination = new URL(from, getExpectedRequestOrigin(req));
  destination.searchParams.set('auth_error', code);
  const defaultNext = from === '/admin/login' ? '/admin' : '/';
  if (next && next !== defaultNext) {
    destination.searchParams.set('next', next);
  }
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.append('Set-Cookie', buildClearGoogleOAuthStateCookie(req));
  response.headers.append('Set-Cookie', buildClearGoogleOAuthContextCookie(req));
  return response;
}

export async function GET(req: Request) {
  const requestUrl = new URL(req.url);
  const cookieHeader = req.headers.get('cookie');
  const { from, next } = readGoogleOAuthContextCookie(cookieHeader);

  const providerError = requestUrl.searchParams.get('error');
  const code = requestUrl.searchParams.get('code');
  const state = requestUrl.searchParams.get('state');

  if (providerError) {
    return redirectWithError(
      req,
      from,
      next,
      providerError === 'access_denied' ? 'google_cancelled' : 'google_failed',
    );
  }
  if (!code || !state || code.length > 4096 || state.length > 256) {
    return redirectWithError(req, from, next, 'google_failed');
  }
  if (!validateGoogleOAuthState(cookieHeader, state)) {
    return redirectWithError(req, from, next, 'google_state_invalid');
  }

  try {
    const callbackUrl = new URL(buildServerApiUrl('/api/v1/auth/oauth/google/callback'));
    callbackUrl.searchParams.set('code', code);
    callbackUrl.searchParams.set('state', state);

    const upstream = await fetch(callbackUrl, {
      method: 'GET',
      headers: buildForwardClientHeaders(req),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    const payload = (await upstream.json().catch(() => null)) as GoogleCallbackEnvelope | null;
    const auth = payload?.data;
    const refreshToken = typeof auth?.refreshToken === 'string' ? auth.refreshToken : '';
    const refreshExpiresAt =
      typeof auth?.refreshExpiresAt === 'string' ? auth.refreshExpiresAt : '';

    if (!upstream.ok || !payload?.success || !refreshToken || !refreshExpiresAt) {
      const errCode = mapGoogleCallbackErrorCode(upstream.status, payload?.error?.message);
      return redirectWithError(req, from, next, errCode);
    }

    const response = NextResponse.redirect(new URL(next, getExpectedRequestOrigin(req)), 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.append('Set-Cookie', buildClearGoogleOAuthStateCookie(req));
    response.headers.append('Set-Cookie', buildClearGoogleOAuthContextCookie(req));

    const csrfToken = generateCsrfToken();
    for (const cookie of buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken)) {
      response.headers.append('Set-Cookie', cookie);
    }
    return response;
  } catch {
    return redirectWithError(req, from, next, 'google_unavailable');
  }
}
