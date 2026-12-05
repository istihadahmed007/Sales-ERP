import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  buildClearSessionCookies,
  buildForwardClientHeaders,
  parseCookies,
  validateDoubleSubmitCsrf,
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

  const forwardHeaders = buildForwardClientHeaders(req);
  const authHeader = req.headers.get('authorization');
  let revokedUpstream = false;

  if (authHeader) {
    const logoutRes = await fetch(buildServerApiUrl('/api/v1/auth/logout'), {
      method: 'POST',
      headers: { Authorization: authHeader, ...forwardHeaders },
      cache: 'no-store',
    }).catch(() => null);
    revokedUpstream = Boolean(logoutRes?.ok);
  }

  // If access token was missing or just expired, exchange refresh cookie once to revoke server session cleanly.
  if (!revokedUpstream) {
    const cookies = parseCookies(req.headers.get('cookie'));
    const refreshToken = cookies[WEB_REFRESH_COOKIE];
    if (refreshToken) {
      const refreshRes = await fetch(buildServerApiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...forwardHeaders },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
      }).catch(() => null);
      const refreshJson = (await refreshRes?.json().catch(() => null)) as {
        data?: { accessToken?: string };
      } | null;
      const freshToken = refreshJson?.data?.accessToken;
      if (freshToken) {
        await fetch(buildServerApiUrl('/api/v1/auth/logout'), {
          method: 'POST',
          headers: { Authorization: `Bearer ${freshToken}`, ...forwardHeaders },
          cache: 'no-store',
        }).catch(() => {});
      }
    }
  }

  const res = NextResponse.json({ success: true, data: { loggedOut: true } });
  for (const clearStr of buildClearSessionCookies(req)) {
    res.headers.append('Set-Cookie', clearStr);
  }
  return res;
}
