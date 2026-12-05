import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  buildAuthSessionCookies,
  buildClearGoogleOAuthStateCookie,
  generateCsrfToken,
  validateGoogleOAuthState,
} from '@/lib/bff-auth';

interface GoogleCallbackEnvelope {
  success?: boolean;
  data?: Record<string, unknown>;
  error?: { message?: string };
}

function redirectWithError(req: Request, code: string) {
  const destination = new URL('/', req.url);
  destination.searchParams.set('auth_error', code);
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  response.headers.append('Set-Cookie', buildClearGoogleOAuthStateCookie(req));
  return response;
}

export async function GET(req: Request) {
  const requestUrl = new URL(req.url);
  const providerError = requestUrl.searchParams.get('error');
  const code = requestUrl.searchParams.get('code');
  const state = requestUrl.searchParams.get('state');

  if (providerError) return redirectWithError(req, 'google_cancelled');
  if (!code || !state || code.length > 4096 || state.length > 256) {
    return redirectWithError(req, 'google_failed');
  }
  if (!validateGoogleOAuthState(req.headers.get('cookie'), state)) {
    return redirectWithError(req, 'google_failed');
  }

  try {
    const callbackUrl = new URL(buildServerApiUrl('/api/v1/auth/oauth/google/callback'));
    callbackUrl.searchParams.set('code', code);
    callbackUrl.searchParams.set('state', state);

    const upstream = await fetch(callbackUrl, {
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });
    const payload = (await upstream.json().catch(() => null)) as GoogleCallbackEnvelope | null;
    const auth = payload?.data;
    const refreshToken = typeof auth?.refreshToken === 'string' ? auth.refreshToken : '';
    const refreshExpiresAt = typeof auth?.refreshExpiresAt === 'string' ? auth.refreshExpiresAt : '';

    if (!upstream.ok || !payload?.success || !refreshToken || !refreshExpiresAt) {
      return redirectWithError(req, 'google_failed');
    }

    const response = NextResponse.redirect(new URL('/', req.url), 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.append(
      'Set-Cookie',
      buildClearGoogleOAuthStateCookie(req),
    );

    const csrfToken = generateCsrfToken();
    for (const cookie of buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken)) {
      response.headers.append('Set-Cookie', cookie);
    }
    return response;
  } catch {
    return redirectWithError(req, 'google_failed');
  }
}
