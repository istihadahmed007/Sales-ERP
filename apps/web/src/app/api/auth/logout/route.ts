import { NextResponse } from 'next/server';
import { buildServerApiUrl } from '@/lib/api-client';
import { buildClearSessionCookies, validateDoubleSubmitCsrf } from '@/lib/bff-auth';

export async function POST(req: Request) {
  const csrfCheck = validateDoubleSubmitCsrf(req);
  if (!csrfCheck.ok) {
    return NextResponse.json(
      { success: false, error: { code: 'CSRF_INVALID', message: csrfCheck.message, statusCode: 403 } },
      { status: 403 },
    );
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader) {
    await fetch(buildServerApiUrl('/api/v1/auth/logout'), {
      method: 'POST',
      headers: { Authorization: authHeader },
      cache: 'no-store',
    }).catch(() => {});
  }

  const res = NextResponse.json({ success: true, data: { loggedOut: true } });
  for (const clearStr of buildClearSessionCookies(req)) {
    res.headers.append('Set-Cookie', clearStr);
  }
  return res;
}
