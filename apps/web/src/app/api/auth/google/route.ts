import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  buildForwardClientHeaders,
  buildGoogleOAuthContextCookie,
  buildGoogleOAuthStateCookie,
  getExpectedRequestOrigin,
  normalizeGoogleAuthLoginPath,
  normalizeSafeAppRedirectPath,
} from '@/lib/bff-auth';

interface GoogleStartEnvelope {
  success?: boolean;
  data?: {
    authorizationUrl?: string;
    state?: string;
  };
}

function returnToLogin(
  req: Request,
  from: '/login' | '/admin/login' | '/',
  next: string,
  errorCode: string,
) {
  const destination = new URL(from, getExpectedRequestOrigin(req));
  destination.searchParams.set('auth_error', errorCode);
  const defaultNext = from === '/admin/login' ? '/admin' : '/';
  if (next && next !== defaultNext) {
    destination.searchParams.set('next', next);
  }
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

export async function GET(req: Request) {
  const reqUrl = new URL(req.url);
  const from = normalizeGoogleAuthLoginPath(reqUrl.searchParams.get('from'));
  const defaultNext = from === '/admin/login' ? '/admin' : '/';
  const next = normalizeSafeAppRedirectPath(reqUrl.searchParams.get('next'), defaultNext);

  try {
    const upstream = await fetch(buildServerApiUrl('/api/v1/auth/oauth/google'), {
      method: 'GET',
      headers: buildForwardClientHeaders(req),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });

    const payload = (await upstream.json().catch(() => null)) as GoogleStartEnvelope | null;
    const authorizationUrl = payload?.data?.authorizationUrl;
    const state = payload?.data?.state;

    if (!upstream.ok || !payload?.success || !authorizationUrl || !state) {
      return returnToLogin(req, from, next, 'google_unavailable');
    }

    const googleUrl = new URL(authorizationUrl);
    if (
      googleUrl.origin !== 'https://accounts.google.com' ||
      googleUrl.pathname !== '/o/oauth2/v2/auth' ||
      googleUrl.searchParams.get('state') !== state
    ) {
      return returnToLogin(req, from, next, 'google_unavailable');
    }

    const response = NextResponse.redirect(googleUrl, 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.append('Set-Cookie', buildGoogleOAuthStateCookie(req, state));
    response.headers.append('Set-Cookie', buildGoogleOAuthContextCookie(req, { from, next }));
    return response;
  } catch {
    return returnToLogin(req, from, next, 'google_unavailable');
  }
}
