import crypto from 'node:crypto';
import { buildServerApiUrl } from './api-client.ts';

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

export function buildForwardClientHeaders(req: Request): Record<string, string> {
  const headers: Record<string, string> = {};
  const forwardedFor = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip');
  if (forwardedFor) {
    headers['x-forwarded-for'] = forwardedFor.slice(0, 128);
  }
  const userAgent = req.headers.get('user-agent');
  if (userAgent) {
    headers['user-agent'] = userAgent.slice(0, 512);
  }
  return headers;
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
  const fetchSite = req.headers.get('sec-fetch-site');
  if (fetchSite === 'cross-site') {
    return { ok: false, message: 'Cross-site request blocked by BFF origin check' };
  }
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

export interface ForwardPublicAuthPostOptions {
  upstreamPath: string;
  fetchImpl?: typeof fetch;
  unreachableMessage?: string;
  fallbackErrorCode?: string;
  fallbackErrorMessage?: string;
}

export interface ForwardPublicAuthResult {
  ok: boolean;
  status: number;
  payload: Record<string, unknown>;
}

function extractPayloadErrorStatus(payload: Record<string, unknown> | null, fallback: number): number {
  const err = payload?.error;
  if (err && typeof err === 'object' && !Array.isArray(err)) {
    const code = (err as Record<string, unknown>).statusCode;
    if (typeof code === 'number' && code >= 400 && code <= 599) {
      return code;
    }
  }
  return fallback;
}

/**
 * Forward a public browser auth JSON POST through the Next.js same-origin BFF
 * so registration, verification, and login avoid cross-origin browser failures
 * and return structured JSON errors when the API is unreachable or non-JSON.
 */
export async function forwardPublicAuthPost(
  req: Request,
  options: ForwardPublicAuthPostOptions,
): Promise<ForwardPublicAuthResult> {
  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.ok) {
    return {
      ok: false,
      status: 403,
      payload: {
        success: false,
        error: { code: 'FORBIDDEN', message: originCheck.message, statusCode: 403 },
      },
    };
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return {
      ok: false,
      status: 400,
      payload: {
        success: false,
        error: { code: 'BAD_REQUEST', message: 'Invalid JSON payload', statusCode: 400 },
      },
    };
  }

  const fetchFn = options.fetchImpl ?? fetch;
  let upstream: Response;
  try {
    upstream = await fetchFn(buildServerApiUrl(options.upstreamPath), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildForwardClientHeaders(req),
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    return {
      ok: false,
      status: 503,
      payload: {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message:
            options.unreachableMessage ??
            'Authentication service is temporarily unreachable. Ensure the API server is running.',
          statusCode: 503,
        },
      },
    };
  }

  const rawText = await upstream.text();
  let payload: Record<string, unknown> | null = null;
  if (rawText) {
    try {
      const parsed: unknown = JSON.parse(rawText);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = null;
    }
  }

  if (!upstream.ok) {
    const status = upstream.status || 502;
    return {
      ok: false,
      status,
      payload: payload ?? {
        success: false,
        error: {
          code: options.fallbackErrorCode ?? 'UPSTREAM_ERROR',
          message: options.fallbackErrorMessage ?? `Request failed (HTTP ${status})`,
          statusCode: status,
        },
      },
    };
  }

  if (!payload || payload.success !== true) {
    const fallbackStatus = options.fallbackErrorCode === 'UNAUTHORIZED' ? 401 : 502;
    const status = extractPayloadErrorStatus(payload, fallbackStatus);
    return {
      ok: false,
      status,
      payload: payload ?? {
        success: false,
        error: {
          code: options.fallbackErrorCode ?? 'BAD_GATEWAY',
          message:
            options.fallbackErrorMessage ??
            'API returned an unexpected non-JSON response. Verify API deployment and API_URL configuration.',
          statusCode: status,
        },
      },
    };
  }

  return {
    ok: true,
    status: upstream.status,
    payload,
  };
}

export const WEB_GOOGLE_STATE_COOKIE = 'sf_google_oauth_state';
export const WEB_GOOGLE_CONTEXT_COOKIE = 'sf_google_oauth_ctx';
export const GOOGLE_OAUTH_STATE_TTL_SECONDS = 600;

export function normalizeSafeAppRedirectPath(
  raw: string | null | undefined,
  fallback = '/',
): string {
  if (!raw || typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.includes('\\') || trimmed.includes('://')) return fallback;
  if (/[\u0000-\u001F\u007F]/.test(trimmed)) return fallback;
  if (trimmed.startsWith('/api/')) return fallback;
  return trimmed;
}

export function normalizeGoogleAuthLoginPath(raw: string | null | undefined): '/login' | '/admin/login' | '/' {
  if (raw === '/admin/login') return '/admin/login';
  if (raw === '/login') return '/login';
  if (raw === '/') return '/';
  return '/login';
}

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

export function buildGoogleOAuthContextCookie(
  req: Request,
  context: { from: '/login' | '/admin/login' | '/'; next: string },
): string {
  return serializeCookie(WEB_GOOGLE_CONTEXT_COOKIE, JSON.stringify(context), {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: '/api/auth/google',
    maxAge: GOOGLE_OAUTH_STATE_TTL_SECONDS,
  });
}

export function buildClearGoogleOAuthContextCookie(req: Request): string {
  return serializeCookie(WEB_GOOGLE_CONTEXT_COOKIE, '', {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: '/api/auth/google',
    maxAge: 0,
    expires: new Date(0),
  });
}

export function readGoogleOAuthContextCookie(cookieHeader: string | null | undefined): {
  from: '/login' | '/admin/login' | '/';
  next: string;
} {
  const raw = parseCookies(cookieHeader)[WEB_GOOGLE_CONTEXT_COOKIE];
  if (!raw) {
    return { from: '/login', next: '/' };
  }
  try {
    const parsed = JSON.parse(raw) as { from?: unknown; next?: unknown };
    const from = normalizeGoogleAuthLoginPath(typeof parsed.from === 'string' ? parsed.from : null);
    const defaultNext = from === '/admin/login' ? '/admin' : '/';
    const next = normalizeSafeAppRedirectPath(
      typeof parsed.next === 'string' ? parsed.next : null,
      defaultNext,
    );
    return { from, next };
  } catch {
    return { from: '/login', next: '/' };
  }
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

export interface CoalescedRefreshOutcome {
  ok: boolean;
  status: number;
  clearCookies: boolean;
  payload: Record<string, unknown>;
  refreshToken?: string;
  refreshExpiresAt?: string;
}

const inflightRefreshRequests = new Map<string, Promise<CoalescedRefreshOutcome>>();

/**
 * Coalesces simultaneous refresh requests presenting the exact same refresh token
 * (for example, React StrictMode double-mounts or concurrent browser tabs)
 * while removing the entry immediately upon completion so replay after rotation still fails closed.
 */
export async function coalesceRefreshRequest(
  refreshToken: string,
  executor: () => Promise<CoalescedRefreshOutcome>,
): Promise<CoalescedRefreshOutcome> {
  const key = crypto.createHash('sha256').update(refreshToken, 'utf8').digest('hex');
  const existing = inflightRefreshRequests.get(key);
  if (existing) {
    return existing;
  }

  const promise = executor().finally(() => {
    inflightRefreshRequests.delete(key);
  });
  inflightRefreshRequests.set(key, promise);
  return promise;
}

export function mapGoogleCallbackErrorCode(status: number, message?: string | null): string {
  if (status === 403) return 'account_suspended';
  if (status === 409) return 'google_account_conflict';
  if (status === 400) return 'google_state_invalid';
  if (status === 503 || status >= 500) return 'google_unavailable';
  if (status === 401) {
    if (message && /verified/i.test(message)) return 'google_email_unverified';
    if (message && /nonce/i.test(message)) return 'google_state_invalid';
  }
  return 'google_failed';
}
