import { NextResponse } from 'next/server';
import {
  buildAuthSessionCookies,
  forwardPublicAuthPost,
  generateCsrfToken,
  sanitizeAuthPayloadForBrowser,
} from '@/lib/bff-auth';

export async function POST(req: Request) {
  const result = await forwardPublicAuthPost(req, {
    upstreamPath: '/api/v1/auth/login',
    unreachableMessage: 'Authentication service is temporarily unreachable',
    fallbackErrorCode: 'UNAUTHORIZED',
    fallbackErrorMessage: 'Authentication failed',
  });

  if (!result.ok) {
    return NextResponse.json(result.payload, { status: result.status });
  }

  const rawData = result.payload.data;
  if (!rawData || typeof rawData !== 'object' || Array.isArray(rawData)) {
    return NextResponse.json(
      { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication failed', statusCode: 401 } },
      { status: 401 },
    );
  }
  const authData = rawData as Record<string, unknown>;

  const refreshToken = String(authData.refreshToken ?? '');
  const refreshExpiresAt = String(
    authData.refreshExpiresAt ?? new Date(Date.now() + 604800_000).toISOString(),
  );
  const csrfToken = generateCsrfToken();

  const res = NextResponse.json(
    {
      ...result.payload,
      csrfToken,
      data: sanitizeAuthPayloadForBrowser(authData),
    },
    { status: 200 },
  );

  for (const cookieStr of buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken)) {
    res.headers.append('Set-Cookie', cookieStr);
  }

  return res;
}
