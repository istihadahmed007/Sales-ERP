import { NextResponse } from 'next/server';
import {
  buildClearSessionCookies,
  buildForwardClientHeaders,
  validateDoubleSubmitCsrf,
} from '@/lib/bff-auth';
import { buildServerApiUrl } from '@/lib/api-client';

export async function POST(req: Request) {
  const csrfCheck = validateDoubleSubmitCsrf(req);
  if (!csrfCheck.ok) {
    return NextResponse.json(
      { success: false, error: { code: 'CSRF_INVALID', message: csrfCheck.message, statusCode: 403 } },
      { status: 403 },
    );
  }

  const authHeader = req.headers.get('authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Active authenticated session is required before initializing Platform Super Admin',
          statusCode: 401,
        },
      },
      { status: 401 },
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json(
      { success: false, error: { code: 'BAD_REQUEST', message: 'Invalid JSON payload', statusCode: 400 } },
      { status: 400 },
    );
  }

  let upstream: Response;
  try {
    upstream = await fetch(buildServerApiUrl('/api/v1/auth/platform-admin/bootstrap'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
        ...buildForwardClientHeaders(req),
      },
      body: JSON.stringify(body),
      cache: 'no-store',
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    return NextResponse.json(
      {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Platform bootstrap endpoint is temporarily unreachable.',
          statusCode: 503,
        },
      },
      { status: 503 },
    );
  }

  const payload = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
  if (!upstream.ok || !payload || payload.success !== true) {
    return NextResponse.json(
      payload ?? {
        success: false,
        error: {
          code: 'BOOTSTRAP_FAILED',
          message: `Platform Super Admin initialization failed (HTTP ${upstream.status})`,
          statusCode: upstream.status || 502,
        },
      },
      { status: upstream.status || 502 },
    );
  }

  const res = NextResponse.json(payload, { status: 200 });
  for (const clearCookie of buildClearSessionCookies(req)) {
    res.headers.append('Set-Cookie', clearCookie);
  }
  return res;
}
