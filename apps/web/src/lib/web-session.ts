import { parseCookies, WEB_CSRF_COOKIE, WEB_CSRF_HEADER } from './bff-auth.ts';
import type { AuthSessionResponse } from './api-client.ts';

export interface ActiveWebSession {
  user: AuthSessionResponse['user'];
  sessionId: string;
  accessToken: string;
  expiresInSeconds: number;
  refreshExpiresAt: string;
  accessTokenExpiresAtMs: number;
}

export interface SessionBridge {
  getAccessToken(): string | null;
  refreshAccessToken(): Promise<string | null>;
  onSessionInvalidated(reason?: string): void;
}

let activeBridge: SessionBridge | null = null;

export function configureSessionBridge(bridge: SessionBridge | null): void {
  activeBridge = bridge;
}

export function getSessionBridge(): SessionBridge | null {
  return activeBridge;
}

export interface WebSessionManagerOptions {
  fetchImpl?: typeof fetch;
  readDocumentCookie?: () => string;
  now?: () => number;
  scheduleTimer?: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  cancelTimer?: (handle: ReturnType<typeof setTimeout>) => void;
  onSessionChanged?: (session: ActiveWebSession | null, notice?: string) => void;
  refreshLeadTimeMs?: number;
}

export class WebSessionManager implements SessionBridge {
  private readonly fetchImpl: typeof fetch;
  private readonly readDocumentCookie: () => string;
  private readonly now: () => number;
  private readonly scheduleTimer: (fn: () => void, delayMs: number) => ReturnType<typeof setTimeout>;
  private readonly cancelTimer: (handle: ReturnType<typeof setTimeout>) => void;
  private readonly onSessionChanged?: (session: ActiveWebSession | null, notice?: string) => void;
  private readonly refreshLeadTimeMs: number;

  private session: ActiveWebSession | null = null;
  private csrfToken: string | null = null;
  private inflightRefresh: Promise<ActiveWebSession | null> | null = null;
  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: WebSessionManagerOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.readDocumentCookie =
      options.readDocumentCookie ?? (() => (typeof document !== 'undefined' ? document.cookie : ''));
    this.now = options.now ?? (() => Date.now());
    this.scheduleTimer = options.scheduleTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancelTimer = options.cancelTimer ?? ((handle) => clearTimeout(handle));
    this.onSessionChanged = options.onSessionChanged;
    this.refreshLeadTimeMs = options.refreshLeadTimeMs ?? 30_000;
  }

  getCurrentSession(): ActiveWebSession | null {
    return this.session;
  }

  getAccessToken(): string | null {
    if (!this.session) return null;
    return this.session.accessToken;
  }

  isAccessTokenExpiring(): boolean {
    if (!this.session) return false;
    return this.now() >= this.session.accessTokenExpiresAtMs - this.refreshLeadTimeMs;
  }

  async ensureCsrfToken(): Promise<string> {
    const fromCookie = parseCookies(this.readDocumentCookie())[WEB_CSRF_COOKIE];
    if (fromCookie) {
      this.csrfToken = fromCookie;
      return fromCookie;
    }
    if (this.csrfToken) {
      return this.csrfToken;
    }
    const res = await this.fetchImpl('/api/auth/csrf', {
      method: 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as { csrfToken?: string } | null;
    const minted = json?.csrfToken || '';
    this.csrfToken = minted || null;
    return minted;
  }

  async login(input: {
    email: string;
    password: string;
    deviceType?: string;
  }): Promise<{ ok: true; session: ActiveWebSession } | { ok: false; message: string }> {
    const res = await this.fetchImpl('/api/auth/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: input.email,
        password: input.password,
        deviceType: input.deviceType ?? 'WEB',
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      csrfToken?: string;
      data?: AuthSessionResponse;
      error?: { message?: string };
    } | null;

    if (!res.ok || !json?.success || !json.data) {
      return { ok: false, message: json?.error?.message || 'Authentication failed' };
    }

    if (json.csrfToken) {
      this.csrfToken = json.csrfToken;
    }

    const active = this.commitSession(json.data);
    return { ok: true, session: active };
  }

  async restoreSession(): Promise<ActiveWebSession | null> {
    return this.refreshSession();
  }

  async refreshAccessToken(): Promise<string | null> {
    const refreshed = await this.refreshSession();
    return refreshed?.accessToken ?? null;
  }

  async refreshSession(): Promise<ActiveWebSession | null> {
    if (this.inflightRefresh) {
      return this.inflightRefresh;
    }

    this.inflightRefresh = (async () => {
      try {
        const csrf = await this.ensureCsrfToken();
        const res = await this.fetchImpl('/api/auth/refresh', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...(csrf ? { [WEB_CSRF_HEADER]: csrf } : {}),
          },
          body: JSON.stringify({}),
        });

        const json = (await res.json().catch(() => null)) as {
          success?: boolean;
          csrfToken?: string;
          data?: AuthSessionResponse;
        } | null;

        if (!res.ok || !json?.success || !json.data) {
          const hadSession = this.session !== null;
          this.clearLocalSession(
            hadSession ? 'Session expired or revoked. Please sign in again.' : undefined,
          );
          return null;
        }

        if (json.csrfToken) {
          this.csrfToken = json.csrfToken;
        }

        return this.commitSession(json.data);
      } catch {
        return null;
      } finally {
        this.inflightRefresh = null;
      }
    })();

    return this.inflightRefresh;
  }

  async logout(): Promise<void> {
    const currentAccess = this.session?.accessToken;
    this.clearLocalSession();
    try {
      const csrf = await this.ensureCsrfToken();
      await this.fetchImpl('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          ...(currentAccess ? { Authorization: `Bearer ${currentAccess}` } : {}),
          ...(csrf ? { [WEB_CSRF_HEADER]: csrf } : {}),
        },
      });
    } catch {
      // Cookie and in-memory state are cleared locally even if network fails on sign-out.
    }
    this.csrfToken = null;
  }

  onSessionInvalidated(reason?: string): void {
    this.clearLocalSession(reason ?? 'Your session is no longer valid. Please sign in again.');
  }

  dispose(): void {
    if (this.refreshTimer) {
      this.cancelTimer(this.refreshTimer);
      this.refreshTimer = null;
    }
  }

  private commitSession(data: AuthSessionResponse): ActiveWebSession {
    const ttlMs = Math.max(10_000, Number(data.expiresInSeconds || 900) * 1000);
    const next: ActiveWebSession = {
      user: data.user,
      sessionId: data.sessionId,
      accessToken: data.accessToken,
      expiresInSeconds: data.expiresInSeconds,
      refreshExpiresAt: data.refreshExpiresAt,
      accessTokenExpiresAtMs: this.now() + ttlMs,
    };
    this.session = next;
    this.scheduleNextRefresh(ttlMs);
    this.onSessionChanged?.(next);
    return next;
  }

  private clearLocalSession(notice?: string): void {
    this.dispose();
    this.session = null;
    this.onSessionChanged?.(null, notice);
  }

  private scheduleNextRefresh(ttlMs: number): void {
    this.dispose();
    const delayMs = Math.max(5_000, ttlMs - this.refreshLeadTimeMs);
    this.refreshTimer = this.scheduleTimer(() => {
      void this.refreshSession();
    }, delayMs);
  }
}
