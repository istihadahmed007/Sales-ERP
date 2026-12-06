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

export function getOrCreateRequestId(req: Request): string {
  const incoming = req.headers.get('x-request-id')?.trim();
  if (incoming && incoming.length <= 128 && !/[\r\n]/.test(incoming)) {
    return incoming;
  }
  return crypto.randomUUID();
}

export function isHttpsRequest(req: Request): boolean {
  const proto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (proto) {
    return proto === 'https';
  }
  return req.url.startsWith('https://');
}

export function buildForwardClientHeaders(req: Request, requestId?: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const forwardedFor = req.headers.get('x-forwarded-for') || req.headers.get('x-real-ip');
  if (forwardedFor) {
    headers['x-forwarded-for'] = forwardedFor.slice(0, 128);
  }
  const userAgent = req.headers.get('user-agent');
  if (userAgent) {
    headers['user-agent'] = userAgent.slice(0, 512);
  }
  if (requestId) {
    headers['x-request-id'] = requestId;
  }
  headers['x-forwarded-proto'] = isHttpsRequest(req) ? 'https' : 'http';
  const origin = req.headers.get('origin');
  if (origin) {
    headers.origin = origin.slice(0, 256);
  }
  const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET?.trim();
  if (bypassSecret) {
    headers['x-vercel-protection-bypass'] = bypassSecret;
  }
  return headers;
}

export function logBffAuthEvent(event: {
  requestId: string;
  route: string;
  status: number;
  errorCode: string | null;
  timestamp?: string;
}): void {
  const safeEntry = {
    requestId: event.requestId,
    route: event.route,
    status: event.status,
    errorCode: event.errorCode,
    timestamp: event.timestamp ?? new Date().toISOString(),
  };
  const serialized = JSON.stringify(safeEntry);
  if (event.status >= 500) {
    console.error(serialized);
  } else if (event.status >= 400 || event.errorCode) {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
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
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim().toLowerCase();
  if (host) {
    let proto = forwardedProto;
    if (!proto) {
      if (req.url.startsWith('https://')) {
        proto = 'https';
      } else if (
        process.env.NODE_ENV === 'production' &&
        !host.startsWith('localhost') &&
        !host.startsWith('127.0.0.1') &&
        (Boolean(process.env.VERCEL) || process.env.APP_WEB_URL?.startsWith('https://'))
      ) {
        proto = 'https';
      } else {
        proto = 'http';
      }
    }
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
export const GOOGLE_OAUTH_CALLBACK_PATH = '/api/auth/google/callback';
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
  const expires = new Date(Date.now() + GOOGLE_OAUTH_STATE_TTL_SECONDS * 1000);
  return serializeCookie(WEB_GOOGLE_STATE_COOKIE, state, {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: GOOGLE_OAUTH_CALLBACK_PATH,
    maxAge: GOOGLE_OAUTH_STATE_TTL_SECONDS,
    expires,
  });
}

export function buildClearGoogleOAuthStateCookie(req: Request): string {
  return serializeCookie(WEB_GOOGLE_STATE_COOKIE, '', {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: GOOGLE_OAUTH_CALLBACK_PATH,
    maxAge: 0,
    expires: new Date(0),
  });
}

export function buildGoogleOAuthContextCookie(
  req: Request,
  context: { from: '/login' | '/admin/login' | '/'; next: string },
): string {
  const expires = new Date(Date.now() + GOOGLE_OAUTH_STATE_TTL_SECONDS * 1000);
  return serializeCookie(WEB_GOOGLE_CONTEXT_COOKIE, JSON.stringify(context), {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: GOOGLE_OAUTH_CALLBACK_PATH,
    maxAge: GOOGLE_OAUTH_STATE_TTL_SECONDS,
    expires,
  });
}

export function buildClearGoogleOAuthContextCookie(req: Request): string {
  return serializeCookie(WEB_GOOGLE_CONTEXT_COOKIE, '', {
    httpOnly: true,
    secure: shouldUseSecureCookies(req),
    sameSite: 'Lax',
    path: GOOGLE_OAUTH_CALLBACK_PATH,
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

export function mapGoogleStartErrorCode(
  status: number,
  message?: string | null,
  upstreamCode?: string | null,
): string {
  const normalizedCode = typeof upstreamCode === 'string' ? upstreamCode.trim().toLowerCase() : '';
  if (
    normalizedCode === 'google_not_configured' ||
    normalizedCode === 'google_redirect_mismatch' ||
    normalizedCode === 'google_redis_unavailable' ||
    normalizedCode === 'google_state_invalid' ||
    normalizedCode === 'google_callback_failed' ||
    normalizedCode === 'google_unavailable' ||
    normalizedCode === 'google_api_unreachable'
  ) {
    return normalizedCode;
  }
  if (message) {
    if (/redis/i.test(message)) return 'google_redis_unavailable';
    if (/redirect/i.test(message)) return 'google_redirect_mismatch';
    if (/not configured|client_id|client id|client_secret|client secret/i.test(message)) {
      return 'google_not_configured';
    }
  }
  if (status === 400) return 'google_redirect_mismatch';
  if (status === 503 || status === 502 || status === 504 || status === 404) {
    return 'google_unavailable';
  }
  return 'google_callback_failed';
}

export function mapGoogleCallbackErrorCode(
  status: number,
  message?: string | null,
  upstreamCode?: string | null,
): string {
  const normalizedCode = typeof upstreamCode === 'string' ? upstreamCode.trim().toLowerCase() : '';
  if (
    normalizedCode === 'google_not_configured' ||
    normalizedCode === 'google_redirect_mismatch' ||
    normalizedCode === 'google_redis_unavailable' ||
    normalizedCode === 'google_state_invalid' ||
    normalizedCode === 'google_callback_failed' ||
    normalizedCode === 'google_email_unverified' ||
    normalizedCode === 'google_account_conflict' ||
    normalizedCode === 'account_suspended'
  ) {
    return normalizedCode;
  }

  if (status === 403) return 'account_suspended';
  if (status === 409) return 'google_account_conflict';
  if (status === 400) {
    if (message && /redirect/i.test(message)) return 'google_redirect_mismatch';
    return 'google_state_invalid';
  }
  if (status === 503 || status >= 500) {
    if (message && /redis/i.test(message)) return 'google_redis_unavailable';
    if (message && /not configured|client/i.test(message)) return 'google_not_configured';
    if (message && /redirect/i.test(message)) return 'google_redirect_mismatch';
    if (message === 'Unavailable') return 'google_unavailable';
    return 'google_callback_failed';
  }
  if (status === 401) {
    if (message && /verified/i.test(message)) return 'google_email_unverified';
    if (message && /nonce|state/i.test(message)) return 'google_state_invalid';
    if (message && /redirect/i.test(message)) return 'google_redirect_mismatch';
  }
  return 'google_callback_failed';
}

export interface BffRedirectResult {
  location: string;
  status: 303;
  headers: Record<string, string>;
  setCookies: string[];
}

function buildLoginErrorRedirectResult(
  req: Request,
  from: '/login' | '/admin/login' | '/',
  next: string,
  errorCode: string,
  requestId: string,
): BffRedirectResult {
  const destination = new URL(from, getExpectedRequestOrigin(req));
  destination.searchParams.set('auth_error', errorCode);
  const defaultNext = from === '/admin/login' ? '/admin' : '/';
  if (next && next !== defaultNext) {
    destination.searchParams.set('next', next);
  }
  return {
    location: destination.toString(),
    status: 303,
    headers: {
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'no-referrer',
      'x-request-id': requestId,
    },
    setCookies: [buildClearGoogleOAuthStateCookie(req), buildClearGoogleOAuthContextCookie(req)],
  };
}

export async function executeGoogleOAuthStart(
  req: Request,
  fetchImpl: typeof fetch = fetch,
): Promise<BffRedirectResult> {
  const requestId = getOrCreateRequestId(req);
  const route = '/api/auth/google';
  const reqUrl = new URL(req.url);
  const from = normalizeGoogleAuthLoginPath(reqUrl.searchParams.get('from'));
  const defaultNext = from === '/admin/login' ? '/admin' : '/';
  const next = normalizeSafeAppRedirectPath(reqUrl.searchParams.get('next'), defaultNext);

  try {
    const upstream = await fetchImpl(buildServerApiUrl('/api/v1/auth/oauth/google'), {
      method: 'GET',
      headers: buildForwardClientHeaders(req, requestId),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(15_000),
    });

    const payload = (await upstream.json().catch(() => null)) as {
      success?: boolean;
      data?: { authorizationUrl?: string; state?: string };
      error?: { code?: string; message?: string };
    } | null;

    const authorizationUrl = payload?.data?.authorizationUrl;
    const state = payload?.data?.state;

    if (!upstream.ok || !payload?.success || !authorizationUrl || !state) {
      const errorCode = mapGoogleStartErrorCode(
        upstream.status || 502,
        payload?.error?.message,
        payload?.error?.code,
      );
      logBffAuthEvent({ requestId, route, status: upstream.status || 502, errorCode });
      return buildLoginErrorRedirectResult(req, from, next, errorCode, requestId);
    }

    let googleUrl: URL;
    try {
      googleUrl = new URL(authorizationUrl);
    } catch {
      logBffAuthEvent({ requestId, route, status: 502, errorCode: 'google_callback_failed' });
      return buildLoginErrorRedirectResult(req, from, next, 'google_callback_failed', requestId);
    }

    if (
      googleUrl.origin !== 'https://accounts.google.com' ||
      googleUrl.pathname !== '/o/oauth2/v2/auth' ||
      googleUrl.searchParams.get('state') !== state
    ) {
      logBffAuthEvent({ requestId, route, status: 502, errorCode: 'google_callback_failed' });
      return buildLoginErrorRedirectResult(req, from, next, 'google_callback_failed', requestId);
    }

    const redirectUriParam = googleUrl.searchParams.get('redirect_uri') ?? '';
    let redirectMismatch = false;
    try {
      const parsedRedirectUri = new URL(redirectUriParam);
      const expectedOrigin = getExpectedRequestOrigin(req);
      if (
        parsedRedirectUri.pathname !== GOOGLE_OAUTH_CALLBACK_PATH ||
        parsedRedirectUri.origin !== expectedOrigin
      ) {
        redirectMismatch = true;
      }
    } catch {
      redirectMismatch = true;
    }

    if (redirectMismatch) {
      logBffAuthEvent({ requestId, route, status: 400, errorCode: 'google_redirect_mismatch' });
      return buildLoginErrorRedirectResult(req, from, next, 'google_redirect_mismatch', requestId);
    }

    logBffAuthEvent({ requestId, route, status: 303, errorCode: null });
    return {
      location: googleUrl.toString(),
      status: 303,
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'x-request-id': requestId,
      },
      setCookies: [
        buildGoogleOAuthStateCookie(req, state),
        buildGoogleOAuthContextCookie(req, { from, next }),
      ],
    };
  } catch {
    logBffAuthEvent({ requestId, route, status: 503, errorCode: 'google_api_unreachable' });
    return buildLoginErrorRedirectResult(req, from, next, 'google_api_unreachable', requestId);
  }
}

export async function executeGoogleOAuthCallback(
  req: Request,
  fetchImpl: typeof fetch = fetch,
): Promise<BffRedirectResult> {
  const requestId = getOrCreateRequestId(req);
  const route = '/api/auth/google/callback';
  const requestUrl = new URL(req.url);
  const cookieHeader = req.headers.get('cookie');
  const { from, next } = readGoogleOAuthContextCookie(cookieHeader);

  const providerError = requestUrl.searchParams.get('error');
  const code = requestUrl.searchParams.get('code');
  const state = requestUrl.searchParams.get('state');

  if (providerError) {
    const errorCode =
      providerError === 'access_denied'
        ? 'google_cancelled'
        : providerError === 'redirect_uri_mismatch'
          ? 'google_redirect_mismatch'
          : 'google_callback_failed';
    logBffAuthEvent({ requestId, route, status: 400, errorCode });
    return buildLoginErrorRedirectResult(req, from, next, errorCode, requestId);
  }

  if (!code || !state || code.length > 4096 || state.length > 256) {
    const errorCode = !state ? 'google_state_invalid' : 'google_callback_failed';
    logBffAuthEvent({ requestId, route, status: 400, errorCode });
    return buildLoginErrorRedirectResult(req, from, next, errorCode, requestId);
  }

  if (!validateGoogleOAuthState(cookieHeader, state)) {
    logBffAuthEvent({ requestId, route, status: 400, errorCode: 'google_state_invalid' });
    return buildLoginErrorRedirectResult(req, from, next, 'google_state_invalid', requestId);
  }

  try {
    const callbackUrl = new URL(buildServerApiUrl('/api/v1/auth/oauth/google/callback'));
    callbackUrl.searchParams.set('code', code);
    callbackUrl.searchParams.set('state', state);

    const upstream = await fetchImpl(callbackUrl.toString(), {
      method: 'GET',
      headers: buildForwardClientHeaders(req, requestId),
      cache: 'no-store',
      redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    });

    const payload = (await upstream.json().catch(() => null)) as {
      success?: boolean;
      data?: Record<string, unknown>;
      error?: { code?: string; message?: string };
    } | null;

    const auth = payload?.data;
    const refreshToken = typeof auth?.refreshToken === 'string' ? auth.refreshToken : '';
    const refreshExpiresAt =
      typeof auth?.refreshExpiresAt === 'string' ? auth.refreshExpiresAt : '';

    if (!upstream.ok || !payload?.success || !refreshToken || !refreshExpiresAt) {
      const errorCode = mapGoogleCallbackErrorCode(
        upstream.status || 502,
        payload?.error?.message,
        payload?.error?.code,
      );
      logBffAuthEvent({ requestId, route, status: upstream.status || 502, errorCode });
      return buildLoginErrorRedirectResult(req, from, next, errorCode, requestId);
    }

    const csrfToken = generateCsrfToken();
    const destination = new URL(next, getExpectedRequestOrigin(req));
    logBffAuthEvent({ requestId, route, status: 303, errorCode: null });

    return {
      location: destination.toString(),
      status: 303,
      headers: {
        'Cache-Control': 'no-store',
        'Referrer-Policy': 'no-referrer',
        'x-request-id': requestId,
      },
      setCookies: [
        buildClearGoogleOAuthStateCookie(req),
        buildClearGoogleOAuthContextCookie(req),
        ...buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken),
      ],
    };
  } catch {
    logBffAuthEvent({ requestId, route, status: 503, errorCode: 'google_api_unreachable' });
    return buildLoginErrorRedirectResult(req, from, next, 'google_api_unreachable', requestId);
  }
}

export interface BffJsonResult {
  status: number;
  body: Record<string, unknown>;
  headers: Record<string, string>;
  setCookies: string[];
}

export async function executeEmergencyAccessPost(
  req: Request,
  fetchImpl: typeof fetch = fetch,
): Promise<BffJsonResult> {
  const requestId = getOrCreateRequestId(req);
  const route = '/api/auth/emergency-access';

  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.ok) {
    logBffAuthEvent({ requestId, route, status: 403, errorCode: 'cross_origin_rejected' });
    return {
      status: 403,
      body: {
        success: false,
        error: { code: 'FORBIDDEN', message: originCheck.message, statusCode: 403 },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  if (process.env.NODE_ENV === 'production' && !isHttpsRequest(req)) {
    logBffAuthEvent({ requestId, route, status: 403, errorCode: 'https_required' });
    return {
      status: 403,
      body: {
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: 'HTTPS is required for emergency access in production',
          statusCode: 403,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  let parsedBody: Record<string, unknown> | null = null;
  try {
    const raw: unknown = await req.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      parsedBody = raw as Record<string, unknown>;
    }
  } catch {
    parsedBody = null;
  }

  const email = typeof parsedBody?.email === 'string' ? parsedBody.email.trim().toLowerCase() : '';
  const emergencyCode =
    typeof parsedBody?.emergencyCode === 'string' ? parsedBody.emergencyCode : '';
  const deviceName =
    typeof parsedBody?.deviceName === 'string' ? parsedBody.deviceName.trim() : '';
  const deviceType = typeof parsedBody?.deviceType === 'string' ? parsedBody.deviceType : 'WEB';

  if (!email || !emergencyCode.trim() || !deviceName) {
    logBffAuthEvent({ requestId, route, status: 400, errorCode: 'validation_error' });
    return {
      status: 400,
      body: {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Email, emergency code, and device name are required',
          statusCode: 400,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  let upstream: Response;
  try {
    upstream = await fetchImpl(buildServerApiUrl('/api/v1/auth/emergency-access'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildForwardClientHeaders(req, requestId),
      },
      body: JSON.stringify({
        email,
        emergencyCode,
        deviceName,
        deviceType,
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
  } catch {
    logBffAuthEvent({ requestId, route, status: 503, errorCode: 'service_unavailable' });
    return {
      status: 503,
      body: {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Authentication service is temporarily unreachable',
          statusCode: 503,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const payload = (await upstream.json().catch(() => null)) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string; statusCode?: number };
  } | null;

  if (!upstream.ok || !payload?.success || !payload.data) {
    const status = upstream.status || 401;
    const errorCode =
      typeof payload?.error?.code === 'string' ? payload.error.code.toLowerCase() : `http_${status}`;
    logBffAuthEvent({ requestId, route, status, errorCode });
    return {
      status,
      body: payload ?? {
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Emergency access authentication failed',
          statusCode: status,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const authData = payload.data;
  const refreshToken = typeof authData.refreshToken === 'string' ? authData.refreshToken : '';
  const refreshExpiresAt =
    typeof authData.refreshExpiresAt === 'string'
      ? authData.refreshExpiresAt
      : new Date(Date.now() + 604800_000).toISOString();

  if (!refreshToken) {
    logBffAuthEvent({ requestId, route, status: 502, errorCode: 'invalid_session_payload' });
    return {
      status: 502,
      body: {
        success: false,
        error: {
          code: 'BAD_GATEWAY',
          message: 'Upstream authentication response missing refresh token',
          statusCode: 502,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const csrfToken = generateCsrfToken();
  logBffAuthEvent({ requestId, route, status: 200, errorCode: null });

  return {
    status: 200,
    body: {
      ...payload,
      csrfToken,
      data: sanitizeAuthPayloadForBrowser(authData),
    },
    headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
    setCookies: buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken),
  };
}

export interface WebDemoAuthEvaluation {
  enabled: boolean;
  environment: 'local-development' | 'test' | 'vercel-preview' | 'disabled';
  reasonCode:
    | 'ok'
    | 'demo_auth_disabled'
    | 'demo_auth_blocked_in_production'
    | 'demo_auth_unsupported_environment';
}

export function evaluateWebDemoAuthEnvironment(
  env: Record<string, string | undefined> = process.env,
): WebDemoAuthEvaluation {
  const rawEnabled = (env.DEMO_AUTH_ENABLED ?? '').trim().toLowerCase();
  if (rawEnabled !== 'true') {
    return {
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_disabled',
    };
  }

  const rawVercel = (env.VERCEL ?? '').trim().toLowerCase();
  const isVercel = Boolean(rawVercel && rawVercel !== '0' && rawVercel !== 'false');
  const vercelEnv = (env.VERCEL_ENV ?? '').trim().toLowerCase();
  const nodeEnv = (env.NODE_ENV ?? '').trim().toLowerCase();

  if (isVercel) {
    if (vercelEnv === 'preview' || vercelEnv === 'development') {
      return {
        enabled: true,
        environment: 'vercel-preview',
        reasonCode: 'ok',
      };
    }
    if (vercelEnv === 'production') {
      return {
        enabled: false,
        environment: 'disabled',
        reasonCode: 'demo_auth_blocked_in_production',
      };
    }
    return {
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_unsupported_environment',
    };
  }

  if (nodeEnv === 'development') {
    return {
      enabled: true,
      environment: 'local-development',
      reasonCode: 'ok',
    };
  }

  if (nodeEnv === 'test') {
    return {
      enabled: true,
      environment: 'test',
      reasonCode: 'ok',
    };
  }

  if (nodeEnv === 'production') {
    return {
      enabled: false,
      environment: 'disabled',
      reasonCode: 'demo_auth_blocked_in_production',
    };
  }

  return {
    enabled: false,
    environment: 'disabled',
    reasonCode: 'demo_auth_unsupported_environment',
  };
}

export async function executeDemoStatusGet(
  req: Request,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<BffJsonResult> {
  const requestId = getOrCreateRequestId(req);
  const envCheck = evaluateWebDemoAuthEnvironment(env);

  if (!envCheck.enabled) {
    return {
      status: 200,
      body: {
        success: true,
        data: {
          enabled: false,
          environment: 'disabled',
          reasonCode: envCheck.reasonCode,
          accounts: [],
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  try {
    const upstream = await fetchImpl(buildServerApiUrl('/api/v1/auth/demo/status'), {
      method: 'GET',
      headers: buildForwardClientHeaders(req, requestId),
      cache: 'no-store',
      signal: AbortSignal.timeout(10_000),
    });

    const payload = (await upstream.json().catch(() => null)) as {
      success?: boolean;
      data?: Record<string, unknown>;
    } | null;

    if (!upstream.ok || !payload?.success || !payload.data) {
      return {
        status: 200,
        body: {
          success: true,
          data: {
            enabled: false,
            environment: envCheck.environment,
            apiReachable: upstream.ok,
            accounts: [],
          },
        },
        headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
        setCookies: [],
      };
    }

    return {
      status: 200,
      body: {
        success: true,
        data: {
          ...payload.data,
          apiReachable: true,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  } catch {
    return {
      status: 200,
      body: {
        success: true,
        data: {
          enabled: false,
          environment: envCheck.environment,
          apiReachable: false,
          accounts: [],
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }
}

export async function executeDemoLoginPost(
  req: Request,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<BffJsonResult> {
  const requestId = getOrCreateRequestId(req);
  const route = '/api/auth/demo/login';

  const originCheck = assertSameOriginRequest(req);
  if (!originCheck.ok) {
    logBffAuthEvent({ requestId, route, status: 403, errorCode: 'cross_origin_rejected' });
    return {
      status: 403,
      body: {
        success: false,
        error: { code: 'FORBIDDEN', message: originCheck.message, statusCode: 403 },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const envCheck = evaluateWebDemoAuthEnvironment(env);
  if (!envCheck.enabled) {
    logBffAuthEvent({ requestId, route, status: 403, errorCode: envCheck.reasonCode });
    return {
      status: 403,
      body: {
        success: false,
        error: {
          code: 'DEMO_AUTH_DISABLED',
          message:
            'Demo login is disabled. Enable DEMO_AUTH_ENABLED=true in a Vercel Preview or local development environment.',
          statusCode: 403,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  let parsedBody: Record<string, unknown> | null = null;
  try {
    const raw: unknown = await req.json();
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      parsedBody = raw as Record<string, unknown>;
    }
  } catch {
    parsedBody = null;
  }

  const accountType =
    parsedBody?.accountType === 'PLATFORM_ADMIN'
      ? 'PLATFORM_ADMIN'
      : parsedBody?.accountType === 'WORKSPACE_ADMIN'
        ? 'WORKSPACE_ADMIN'
        : null;
  if (!accountType) {
    return {
      status: 400,
      body: {
        success: false,
        error: {
          code: 'VALIDATION_ERROR',
          message: 'accountType must be WORKSPACE_ADMIN or PLATFORM_ADMIN',
          statusCode: 400,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  let upstream: Response;
  try {
    upstream = await fetchImpl(buildServerApiUrl('/api/v1/auth/demo/login'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...buildForwardClientHeaders(req, requestId),
      },
      body: JSON.stringify({
        accountType,
        resetBeforeLogin: Boolean(parsedBody?.resetBeforeLogin),
        deviceType: typeof parsedBody?.deviceType === 'string' ? parsedBody.deviceType : 'WEB',
        ...(typeof parsedBody?.deviceName === 'string' && parsedBody.deviceName.trim()
          ? { deviceName: parsedBody.deviceName.trim().slice(0, 120) }
          : {}),
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    logBffAuthEvent({ requestId, route, status: 503, errorCode: 'service_unavailable' });
    return {
      status: 503,
      body: {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Authentication service is temporarily unreachable',
          statusCode: 503,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const payload = (await upstream.json().catch(() => null)) as {
    success?: boolean;
    data?: Record<string, unknown>;
    error?: { code?: string; message?: string; statusCode?: number };
  } | null;

  if (!upstream.ok || !payload?.success || !payload.data) {
    const status = upstream.status || 403;
    const errorCode =
      typeof payload?.error?.code === 'string' ? payload.error.code.toLowerCase() : `http_${status}`;
    logBffAuthEvent({ requestId, route, status, errorCode });
    return {
      status,
      body: payload ?? {
        success: false,
        error: {
          code: 'DEMO_LOGIN_FAILED',
          message: `Demo login failed (HTTP ${status})`,
          statusCode: status,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const authData = payload.data;
  const refreshToken = typeof authData.refreshToken === 'string' ? authData.refreshToken : '';
  const refreshExpiresAt =
    typeof authData.refreshExpiresAt === 'string'
      ? authData.refreshExpiresAt
      : new Date(Date.now() + 604800_000).toISOString();

  if (!refreshToken) {
    logBffAuthEvent({ requestId, route, status: 502, errorCode: 'invalid_session_payload' });
    return {
      status: 502,
      body: {
        success: false,
        error: {
          code: 'BAD_GATEWAY',
          message: 'Upstream demo authentication response missing refresh token',
          statusCode: 502,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const csrfToken = generateCsrfToken();
  logBffAuthEvent({ requestId, route, status: 200, errorCode: null });

  return {
    status: 200,
    body: {
      ...payload,
      csrfToken,
      data: sanitizeAuthPayloadForBrowser(authData),
    },
    headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
    setCookies: buildAuthSessionCookies(req, refreshToken, refreshExpiresAt, csrfToken),
  };
}

export async function executeDemoResetPost(
  req: Request,
  fetchImpl: typeof fetch = fetch,
  env: Record<string, string | undefined> = process.env,
): Promise<BffJsonResult> {
  const requestId = getOrCreateRequestId(req);
  const route = '/api/auth/demo/reset';

  const csrfCheck = validateDoubleSubmitCsrf(req);
  if (!csrfCheck.ok) {
    logBffAuthEvent({ requestId, route, status: 403, errorCode: 'csrf_invalid' });
    return {
      status: 403,
      body: {
        success: false,
        error: { code: 'CSRF_INVALID', message: csrfCheck.message, statusCode: 403 },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const envCheck = evaluateWebDemoAuthEnvironment(env);
  if (!envCheck.enabled) {
    logBffAuthEvent({ requestId, route, status: 403, errorCode: envCheck.reasonCode });
    return {
      status: 403,
      body: {
        success: false,
        error: {
          code: 'DEMO_AUTH_DISABLED',
          message: 'Demo reset is disabled outside active demo preview environments.',
          statusCode: 403,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  const authHeader = req.headers.get('authorization')?.trim() ?? '';
  if (!authHeader.startsWith('Bearer ')) {
    return {
      status: 401,
      body: {
        success: false,
        error: { code: 'UNAUTHORIZED', message: 'Authentication required', statusCode: 401 },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }

  try {
    const upstream = await fetchImpl(buildServerApiUrl('/api/v1/auth/demo/reset'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeader,
        ...buildForwardClientHeaders(req, requestId),
      },
      body: JSON.stringify({}),
      cache: 'no-store',
      signal: AbortSignal.timeout(30_000),
    });

    const payload = (await upstream.json().catch(() => null)) as Record<string, unknown> | null;
    if (!upstream.ok || !payload) {
      const status = upstream.status || 502;
      logBffAuthEvent({ requestId, route, status, errorCode: `http_${status}` });
      return {
        status,
        body: payload ?? {
          success: false,
          error: { code: 'DEMO_RESET_FAILED', message: 'Failed to reset demo workspace', statusCode: status },
        },
        headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
        setCookies: [],
      };
    }

    logBffAuthEvent({ requestId, route, status: 200, errorCode: null });
    return {
      status: 200,
      body: payload,
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  } catch {
    logBffAuthEvent({ requestId, route, status: 503, errorCode: 'service_unavailable' });
    return {
      status: 503,
      body: {
        success: false,
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'Demo reset service is temporarily unreachable',
          statusCode: 503,
        },
      },
      headers: { 'Cache-Control': 'no-store', 'x-request-id': requestId },
      setCookies: [],
    };
  }
}
