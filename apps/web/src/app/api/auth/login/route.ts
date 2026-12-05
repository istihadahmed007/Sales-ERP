import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import {
  assertSameOriginRequest,
  buildAuthSessionCookies,
  generateCsrfToken,
  sanitizeAuthPayloadForBrowser,
} from '@/lib/bff-auth';

export async function POST(req: Request) {
  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.ok) {
    return NextResponse.json(
      { success: false, error: { code: 'FORBIDDEN', message: originCheck.message, statusCode: 403 } },
      { status: 403 },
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

  const upstream = await fetch(buildServerApiUrl('/api/v1/auth/login'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });

  const payload = (await upstream.json().catch(() => null)) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: unknown;
    meta?: unknown;
  } | null;

  if (!upstream.ok || !payload?.success || !payload.data) {
    return NextResponse.json(
      payload ?? { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication failed', statusCode: upstream.status } },
      { status: upstream.status || 401 },
    );
  }

  const refreshToken = String(payload.data.refreshToken ?? '');
  const refreshExpiresAt = String(payload.data.refreshExpiresAt ?? new Date(Date.now() + 604800_000).toISOString());
  const csrfToken = generateCsrfToken();

  const res = NextResponse.json(
    {
      ...payload,
      csrfToken,
      data: sanitizeAuthPayloadForBrowser(payload.data),
    },
    { status: 200 },
  );

  for (const cookieStr of buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken)) {
    res.headers.append('Set-Cookie', cookieStr);
  }

  return res;
}
