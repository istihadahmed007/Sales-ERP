import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import { buildGoogleOAuthStateCookie } from '@/lib/bff-auth';

interface GoogleStartEnvelope {
  success?: boolean;
  data?: {
    authorizationUrl?: string;
    state?: string;
  };
}

function returnToLogin(req: Request) {
  const destination = new URL('/', req.url);
  destination.searchParams.set('auth_error', 'google_unavailable');
  const response = NextResponse.redirect(destination, 303);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}

export async function GET(req: Request) {
  try {
    const upstream = await fetch(buildServerApiUrl('/api/v1/auth/oauth/google'), {
      method: 'GET',
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });

    const payload = (await upstream.json().catch(() => null)) as GoogleStartEnvelope | null;
    const authorizationUrl = payload?.data?.authorizationUrl;
    const state = payload?.data?.state;

    if (!upstream.ok || !payload?.success || !authorizationUrl || !state) {
      return returnToLogin(req);
    }

    const googleUrl = new URL(authorizationUrl);
    if (
      googleUrl.origin !== 'https://accounts.google.com' ||
      googleUrl.pathname !== '/o/oauth2/v2/auth' ||
      googleUrl.searchParams.get('state') !== state
    ) {
      return returnToLogin(req);
    }

    const response = NextResponse.redirect(googleUrl, 303);
    response.headers.set('Cache-Control', 'no-store');
    response.headers.set('Referrer-Policy', 'no-referrer');
    response.headers.append('Set-Cookie', buildGoogleOAuthStateCookie(req, state));
    return response;
  } catch {
    return returnToLogin(req);
  }
}
