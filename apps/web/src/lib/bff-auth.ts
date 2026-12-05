import crypto from 'node:crypto';

export const WEB_REFRESH_COOKIE = 'sf_web_refresh';
export const WEB_CSRF_COOKIE = 'sf_web_csrf';
export const WEB_CSRF_HEADER = 'x-csrf-token';

export interface CookieSerializeOptions {
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'Lax' | 'Strict' | 'None';
  path?: string;
  maxAge?: number;
  expires?: Date;
}

export function generateCsrfToken(): string {
  return crypto.randomBytes(24).toString('hex');
}

export function serializeCookie(
  name: string,
  value: string,
  options: CookieSerializeOptions = {},
): string {
  const parts = [`${name}=${encodeURIComponent(value)}`];
  parts.push(`Path=${options.path ?? '/'}`);
  parts.push(`SameSite=${options.sameSite ?? 'Lax'}`);
  if (options.httpOnly) parts.push('HttpOnly');
  if (options.secure) parts.push('Secure');
  if (typeof options.maxAge === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(options.maxAge))}`);
  if (options.expires) parts.push(`Expires=${options.expires.toUTCString()}`);
  return parts.join('; ');
}

export function parseCookies(cookieHeader: string | null | undefined): Record<string, string> {
  if (!cookieHeader) return {};
  const result: Record<string, string> = {};
  for (const segment of cookieHeader.split(';')) {
    const trimmed = segment.trim();
    if (!trimmed) continue;
    const eq = trimmed.indexOf('=');
    if (eq <= 0) continue;
    const key = trimmed.slice(0, eq).trim();
    const rawVal = trimmed.slice(eq + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

export function getExpectedRequestOrigin(req: Request): string {
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.get('host');
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  if (host) {
    const proto = forwardedProto || (req.url.startsWith('https://') ? 'https' : 'http');
    return `${proto}://${host}`;
  }
  return new URL(req.url).origin;
}

export function assertSameOriginRequest(req: Request): { ok: true } | { ok: false; message: string } {
  const expectedOrigin = getExpectedRequestOrigin(req);
  const origin = req.headers.get('origin');
  if (origin && origin !== expectedOrigin) {
    return { ok: false, message: 'Cross-origin request blocked by BFF origin check' };
  }
  const referer = req.headers.get('referer');
  if (!origin && referer) {
    try {
      if (new URL(referer).origin !== expectedOrigin) {
        return { ok: false, message: 'Cross-origin referer blocked by BFF origin check' };
      }
    } catch {
      return { ok: false, message: 'Invalid referer header' };
    }
  }
  return { ok: true };
}

export function validateDoubleSubmitCsrf(
  req: Request,
): { ok: true } | { ok: false; message: string } {
  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.ok) return originCheck;

  const cookies = parseCookies(req.headers.get('cookie'));
  const cookieToken = cookies[WEB_CSRF_COOKIE] ?? '';
  const headerToken = req.headers.get(WEB_CSRF_HEADER) ?? '';

  if (!cookieToken || !headerToken || cookieToken.length !== headerToken.length) {
    return { ok: false, message: 'Missing or invalid CSRF token' };
  }

  const cookieBuf = Buffer.from(cookieToken, 'utf8');
  const headerBuf = Buffer.from(headerToken, 'utf8');
  if (!crypto.timingSafeEqual(cookieBuf, headerBuf)) {
    return { ok: false, message: 'CSRF token mismatch' };
  }

  return { ok: true };
}

export function shouldUseSecureCookies(req: Request): boolean {
  if (process.env.NODE_ENV === 'production') {
    const expectedOrigin = getExpectedRequestOrigin(req);
    return !expectedOrigin.startsWith('http://127.0.0.1') && !expectedOrigin.startsWith('http://localhost');
  }
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  return proto === 'https' || req.url.startsWith('https://');
}

export function sanitizeAuthPayloadForBrowser(data: Record<string, unknown>): Record<string, unknown> {
  const copy = { ...data };
  delete copy.refreshToken;
  return copy;
}

export function buildAuthSessionCookies(
  req: Request,
  refreshToken: string,
  refreshExpiresAtIso: string,
  csrfToken: string,
): string[] {
  const secure = shouldUseSecureCookies(req);
  const expiresAt = new Date(refreshExpiresAtIso);
  const maxAge = Number.isNaN(expiresAt.getTime())
    ? 604800
    : Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));

  return [
    serializeCookie(WEB_REFRESH_COOKIE, refreshToken, {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/api/auth',
      maxAge,
      expires: expiresAt,
    }),
    serializeCookie(WEB_CSRF_COOKIE, csrfToken, {
      httpOnly: false,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge,
      expires: expiresAt,
    }),
  ];
}

export function buildClearSessionCookies(req: Request): string[] {
  const secure = shouldUseSecureCookies(req);
  const epoch = new Date(0);
  return [
    serializeCookie(WEB_REFRESH_COOKIE, '', {
      httpOnly: true,
      secure,
      sameSite: 'Lax',
      path: '/api/auth',
      maxAge: 0,
      expires: epoch,
    }),
    serializeCookie(WEB_CSRF_COOKIE, '', {
      httpOnly: false,
      secure,
      sameSite: 'Lax',
      path: '/',
      maxAge: 0,
      expires: epoch,
    }),
  ];
}


export const WEB_GOOGLE_STATE_COOKIE = 'sf_google_oauth_state';
export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600;

export function buildGoogleOAuthStateCookie(req: Request, state: string): string {
  return serializeCookie(WEB_GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: '/api/auth/google',
    maxAge: GOOGLE_OAUTH_STATE_TTL_SECONDS,
  });
}

export function buildClearGoogleOAuthStateCookie(req: Request): string {
  return serializeCookie(WEB_GOOGLE_STATE_COOKIE, '', {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: '/api/auth/google',
    maxAge: 0,
    expires: new Date(0),
  });
}

export function validateGoogleOAuthState(
  cookieHeader: string | null | undefined,
  state: string | null | undefined,
): boolean {
  const expected = parseCookies(cookieHeader)[WEB_GOOGLE_STATE_COOKIE] ?? '';
  if (!expected || !state || expected.length !== state.length) return false;
  const expectedBytes = Buffer.from(expected, 'utf8');
  const actualBytes = Buffer.from(state, 'utf8');
  return expectedBytes.length === actualBytes.length && crypto.timingSafeEqual(expectedBytes, actualBytes);
}
