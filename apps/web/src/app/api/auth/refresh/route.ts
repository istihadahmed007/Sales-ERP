import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  buildAuthSessionCookies,
  buildClearSessionCookies,
  generateCsrfToken,
  parseCookies,
  sanitizeAuthPayloadForBrowser,
  validateDoubleSubmitCsrf,
  WEB_CSRF_COOKIE,
  WEB_REFRESH_COOKIE,
} from '@/lib/bff-auth';

export async function POST(req: Request) {
  const csrfCheck = validateDoubleSubmitCsrf(req);
  if (!csrfCheck.ok) {
    return NextResponse.json(
      { success: false, error: { code: 'CSRF_INVALID', message: csrfCheck.message, statusCode: 403 } },
      { status: 403 },
    );
  }

  const cookies = parseCookies(req.headers.get('cookie'));
  const refreshToken = cookies[WEB_REFRESH_COOKIE];
  if (!refreshToken) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'No active web session cookie', statusCode: 401 } },
      { status: 401 },
    );
  }

  const upstream = await fetch(buildServerApiUrl('/api/v1/auth/refresh'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refreshToken }),
    cache: 'no-store',
  });

  const payload = (await upstream.json().catch(() => null)) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: unknown;
    meta?: unknown;
  } | null;

  if (!upstream.ok || !payload?.success || !payload.data) {
    const res = NextResponse.json(
      payload ?? { success: false, error: { code: 'UNAUTHORIZED', message: 'Session expired or revoked', statusCode: 401 } },
      { status: upstream.status === 400 ? 401 : upstream.status || 401 },
    );
    for (const clearStr of buildClearSessionCookies(req)) {
      res.headers.append('Set-Cookie', clearStr);
    }
    return res;
  }

  const nextRefreshToken = String(payload.data.refreshToken ?? '');
  const nextRefreshExpiresAt = String(
    payload.data.refreshExpiresAt ?? new Date(Date.now() + 604800_000).toISOString(),
  );
  const nextCsrf = cookies[WEB_CSRF_COOKIE] || generateCsrfToken();

  const res = NextResponse.json(
    {
      ...payload,
      csrfToken: nextCsrf,
      data: sanitizeAuthPayloadForBrowser(payload.data),
    },
    { status: 200 },
  );

  for (const cookieStr of buildAuthSessionCookies(req, nextRefreshToken, nextRefreshExpiresAt, nextCsrf)) {
    res.headers.append('Set-Cookie', cookieStr);
  }

  return res;
}
