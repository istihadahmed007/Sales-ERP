import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  buildAuthSessionCookies,
  buildClearSessionCookies,
  buildForwardClientHeaders,
  coalesceRefreshRequest,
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

  const outcome = await coalesceRefreshRequest(refreshToken, async () => {
    let upstream: Response;
    try {
      upstream = await fetch(buildServerApiUrl('/api/v1/auth/refresh'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildForwardClientHeaders(req),
        },
        body: JSON.stringify({ refreshToken }),
        cache: 'no-store',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      return {
        ok: false,
        status: 503,
        clearCookies: false,
        payload: {
          success: false,
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Authentication service is temporarily unreachable',
            statusCode: 503,
          },
        },
      };
    }

    const payload = (await upstream.json().catch(() => null)) as {
      success?: boolean;
      data?: Record<string, unknown>;
      error?: unknown;
      meta?: unknown;
    } | null;

    if (!upstream.ok || !payload?.success || !payload.data) {
      const normalizedStatus = upstream.status === 400 ? 401 : upstream.status || 401;
      const shouldClear = normalizedStatus === 401 || normalizedStatus === 403;
      return {
        ok: false,
        status: normalizedStatus,
        clearCookies: shouldClear,
        payload:
          payload ?? {
            success: false,
            error: {
              code: normalizedStatus >= 500 ? 'SERVICE_UNAVAILABLE' : 'UNAUTHORIZED',
              message:
                normalizedStatus >= 500
                  ? 'Authentication service returned an unexpected error'
                  : 'Session expired or revoked',
              statusCode: normalizedStatus,
            },
          },
      };
    }

    return {
      ok: true,
      status: 200,
      clearCookies: false,
      payload,
      refreshToken: String(payload.data.refreshToken ?? ''),
      refreshExpiresAt: String(
        payload.data.refreshExpiresAt ?? new Date(Date.now() + 604800_000).toISOString(),
      ),
    };
  });

  if (!outcome.ok) {
    const res = NextResponse.json(outcome.payload, { status: outcome.status });
    if (outcome.clearCookies) {
      for (const clearStr of buildClearSessionCookies(req)) {
        res.headers.append('Set-Cookie', clearStr);
      }
    }
    return res;
  }

  const nextCsrf = cookies[WEB_CSRF_COOKIE] || generateCsrfToken();
  const rawData = (outcome.payload.data ?? {}) as Record<string, unknown>;

  const res = NextResponse.json(
    {
      ...outcome.payload,
      csrfToken: nextCsrf,
      data: sanitizeAuthPayloadForBrowser(rawData),
    },
    { status: 200 },
  );

  for (const cookieStr of buildAuthSessionCookies(
    req,
    outcome.refreshToken ?? '',
    outcome.refreshExpiresAt ?? new Date(Date.now() + 604800_000).toISOString(),
    nextCsrf,
  )) {
    res.headers.append('Set-Cookie', cookieStr);
  }

  return res;
}
