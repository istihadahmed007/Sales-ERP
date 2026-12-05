import { NextResponse } from 'next/server';
import {
  generateCsrfToken,
  parseCookies,
  serializeCookie,
  shouldUseSecureCookies,
  WEB_CSRF_COOKIE,
} from '@/lib/bff-auth';

export async function GET(req: Request) {
  const cookies = parseCookies(req.headers.get('cookie'));
  const token = cookies[WEB_CSRF_COOKIE] || generateCsrfToken();
  const res = NextResponse.json({ success: true, csrfToken: token });
  res.headers.append(
    'Set-Cookie',
    serializeCookie(WEB_CSRF_COOKIE, token, {
      httpOnly: false,
      secure: shouldUseSecureCookies(req),
      sameSite: 'Lax',
      path: '/',
      maxAge: 604800,
    }),
  );
  return res;
}
