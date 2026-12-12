import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getServerPublicConfig } from '@/lib/runtime-config';
import { sanitizeRedirectPath } from './auth-redirect';

const PUBLIC_PATHS = [
  '/login',
  '/auth/callback',
  '/auth/reset-password',
  '/unsubscribe',
  '/api/runtime-config',
  '/api/v1',
];

function redirectWithCookies(
  targetUrl: URL,
  sourceResponse: NextResponse,
): NextResponse {
  const redirectRes = NextResponse.redirect(targetUrl);
  sourceResponse.cookies.getAll().forEach((cookie) => {
    redirectRes.cookies.set(cookie);
  });
  return redirectRes;
}

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const {
    supabaseUrl: url,
    supabasePublishableKey: key,
    authMode,
  } = getServerPublicConfig();

  // Direct ERP access mode: allow every ERP route without a login gateway and
  // redirect /login or /auth/* straight into the dashboard.
  if (authMode === 'disabled') {
    const p = request.nextUrl.pathname;
    if (p === '/login' || p.startsWith('/login/') || p === '/auth' || p.startsWith('/auth/')) {
      return NextResponse.redirect(new URL('/', request.url));
    }
    return supabaseResponse;
  }

  if (!url || !key) {
    return supabaseResponse;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
        Object.entries(headers).forEach(([k, v]) =>
          supabaseResponse.headers.set(k, v),
        );
      },
    },
  });

  let isAuthenticated = false;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (!error && data?.claims?.sub) {
      isAuthenticated = true;
    } else {
      const userRes = await supabase.auth.getUser();
      isAuthenticated = Boolean(!userRes.error && userRes.data?.user?.id);
    }
  } catch {
    isAuthenticated = false;
  }

  const { pathname, search } = request.nextUrl;

  const isPublic = PUBLIC_PATHS.some(
    (p) => pathname === p || pathname.startsWith(`${p}/`),
  );

  if (!isAuthenticated && !isPublic) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    loginUrl.search = '';
    const intended = sanitizeRedirectPath(`${pathname}${search}`, '/');
    if (intended !== '/') {
      loginUrl.searchParams.set('next', intended);
    }
    return redirectWithCookies(loginUrl, supabaseResponse);
  }

  if (isAuthenticated && pathname === '/login') {
    const safeNext = sanitizeRedirectPath(
      request.nextUrl.searchParams.get('next'),
      '/',
    );
    const targetUrl = new URL(safeNext, request.url);
    return redirectWithCookies(targetUrl, supabaseResponse);
  }

  return supabaseResponse;
}
