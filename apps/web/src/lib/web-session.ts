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
let sharedBrowserRefresh: Promise<ActiveWebSession | null> | null = null;
let sharedBrowserRefreshError: string | null = null;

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
  private readonly usesDefaultFetch: boolean;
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
  private lastRefreshError: string | null = null;
  private authChannel: BroadcastChannel | null = null;
  private disposed = false;

  constructor(options: WebSessionManagerOptions = {}) {
    this.usesDefaultFetch = !options.fetchImpl;
    this.fetchImpl = options.fetchImpl ?? ((...args) => fetch(...args));
    this.readDocumentCookie =
      options.readDocumentCookie ?? (() => (typeof document !== 'undefined' ? document.cookie : ''));
    this.now = options.now ?? (() => Date.now());
    this.scheduleTimer = options.scheduleTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.cancelTimer = options.cancelTimer ?? ((handle) => clearTimeout(handle));
    this.onSessionChanged = options.onSessionChanged;
    this.refreshLeadTimeMs = options.refreshLeadTimeMs ?? 30_000;

    if (this.usesDefaultFetch && typeof BroadcastChannel !== 'undefined') {
      try {
        this.authChannel = new BroadcastChannel('salesflow_auth_sync');
        this.authChannel.onmessage = (event) => {
          if (event?.data && typeof event.data === 'object' && event.data.type === 'logout') {
            this.clearLocalSession('Signed out in another browser tab.');
          }
        };
      } catch {
        this.authChannel = null;
      }
    }
  }

  getLastRefreshError(): string | null {
    return this.lastRefreshError;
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
      return {
        ok: false,
        message: json?.error?.message || `Authentication failed (HTTP ${res.status})`,
      };
    }

    if (json.csrfToken) {
      this.csrfToken = json.csrfToken;
    }

    this.lastRefreshError = null;
    const active = this.commitSession(json.data);
    return { ok: true, session: active };
  }

  async demoLogin(input: {
    accountType: 'WORKSPACE_ADMIN' | 'PLATFORM_ADMIN';
    resetBeforeLogin?: boolean;
    deviceName?: string;
    deviceType?: string;
  }): Promise<{ ok: true; session: ActiveWebSession } | { ok: false; message: string }> {
    const res = await this.fetchImpl('/api/auth/demo/login', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountType: input.accountType,
        resetBeforeLogin: Boolean(input.resetBeforeLogin),
        deviceType: input.deviceType ?? 'WEB',
        ...(input.deviceName?.trim() ? { deviceName: input.deviceName.trim() } : {}),
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      csrfToken?: string;
      data?: AuthSessionResponse;
      error?: { message?: string };
    } | null;

    if (!res.ok || !json?.success || !json.data) {
      return {
        ok: false,
        message: json?.error?.message || `Demo login failed (HTTP ${res.status})`,
      };
    }

    if (json.csrfToken) {
      this.csrfToken = json.csrfToken;
    }

    this.lastRefreshError = null;
    const active = this.commitSession(json.data);
    return { ok: true, session: active };
  }

  async resetDemoWorkspace(): Promise<
    { ok: true; tenantId?: string; resetAt?: string } | { ok: false; message: string }
  > {
    const accessToken = this.session?.accessToken;
    if (!accessToken) {
      return { ok: false, message: 'Active demo session is required to reset demo data.' };
    }

    const csrf = await this.ensureCsrfToken();
    const res = await this.fetchImpl('/api/auth/demo/reset', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...(csrf ? { [WEB_CSRF_HEADER]: csrf } : {}),
      },
      body: JSON.stringify({}),
    });

    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: { tenantId?: string; resetAt?: string };
      error?: { message?: string };
    } | null;

    if (!res.ok || !json?.success) {
      return {
        ok: false,
        message: json?.error?.message || `Failed to reset demo data (HTTP ${res.status})`,
      };
    }

    return {
      ok: true,
      tenantId: json.data?.tenantId,
      resetAt: json.data?.resetAt,
    };
  }

  async emergencyLogin(input: {
    email: string;
    emergencyCode: string;
    deviceName: string;
    deviceType?: string;
  }): Promise<
    | { ok: true; session: ActiveWebSession; remediationRequired: boolean }
    | { ok: false; message: string }
  > {
    const res = await this.fetchImpl('/api/auth/emergency-access', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: input.email,
        emergencyCode: input.emergencyCode,
        deviceName: input.deviceName,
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
      return {
        ok: false,
        message: json?.error?.message || `Emergency access failed (HTTP ${res.status})`,
      };
    }

    if (json.csrfToken) {
      this.csrfToken = json.csrfToken;
    }

    this.lastRefreshError = null;
    const active = this.commitSession(json.data);
    return {
      ok: true,
      session: active,
      remediationRequired: Boolean(json.data.remediationRequired ?? true),
    };
  }

  async initializeFirstPlatformAdmin(input: {
    bootstrapSecret: string;
    reason?: string;
  }): Promise<{ ok: true; email: string } | { ok: false; message: string }> {
    const accessToken = this.session?.accessToken;
    if (!accessToken) {
      return {
        ok: false,
        message: 'Sign in with your verified account before initializing Platform Super Admin.',
      };
    }

    const csrf = await this.ensureCsrfToken();
    const res = await this.fetchImpl('/api/auth/platform-admin/bootstrap', {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
        ...(csrf ? { [WEB_CSRF_HEADER]: csrf } : {}),
      },
      body: JSON.stringify({
        bootstrapSecret: input.bootstrapSecret,
        ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
      }),
    });

    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: { email?: string };
      error?: { message?: string };
    } | null;

    if (!res.ok || !json?.success) {
      return {
        ok: false,
        message: json?.error?.message || `Platform Super Admin initialization failed (HTTP ${res.status})`,
      };
    }

    const promotedEmail = json.data?.email || this.session?.user.email || '';
    this.clearLocalSession(undefined, true);
    this.csrfToken = null;
    return { ok: true, email: promotedEmail };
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

    if (this.usesDefaultFetch && sharedBrowserRefresh) {
      const joined = await sharedBrowserRefresh;
      if (this.disposed) {
        return null;
      }
      if (joined) {
        this.lastRefreshError = null;
        return this.commitSession(joined);
      }
      this.lastRefreshError = sharedBrowserRefreshError;
      return null;
    }

    const runRefresh = (async () => {
      try {
        this.lastRefreshError = null;
        if (this.usesDefaultFetch) {
          sharedBrowserRefreshError = null;
        }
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
          error?: { message?: string };
        } | null;

        if (!res.ok || !json?.success || !json.data) {
          const isAuthRejection = res.status === 401 || res.status === 403 || res.status === 400;
          if (!isAuthRejection) {
            const errMsg =
              json?.error?.message || `Authentication service unavailable (HTTP ${res.status})`;
            this.lastRefreshError = errMsg;
            if (this.usesDefaultFetch) {
              sharedBrowserRefreshError = errMsg;
            }
            if (this.session) {
              // Preserve current in-memory session on transient 5xx and retry sooner.
              this.scheduleNextRefresh(30_000);
            }
            return null;
          }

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
      } catch (err) {
        const errMsg =
          err instanceof Error && err.message
            ? err.message
            : 'Unable to reach authentication service';
        this.lastRefreshError = errMsg;
        if (this.usesDefaultFetch) {
          sharedBrowserRefreshError = errMsg;
        }
        return null;
      } finally {
        this.inflightRefresh = null;
        if (this.usesDefaultFetch) {
          sharedBrowserRefresh = null;
        }
      }
    })();

    this.inflightRefresh = runRefresh;
    if (this.usesDefaultFetch) {
      sharedBrowserRefresh = runRefresh;
    }
    return runRefresh;
  }

  async logout(): Promise<void> {
    const currentAccess = this.session?.accessToken;
    this.clearLocalSession();
    try {
      this.authChannel?.postMessage({ type: 'logout' });
    } catch {
      // Ignore broadcast channel errors
    }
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
    this.disposed = true;
    if (this.refreshTimer) {
      this.cancelTimer(this.refreshTimer);
      this.refreshTimer = null;
    }
    if (this.authChannel) {
      try {
        this.authChannel.close();
      } catch {
        // Ignore close errors
      }
      this.authChannel = null;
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
    if (this.disposed) {
      return next;
    }
    this.session = next;
    this.scheduleNextRefresh(ttlMs);
    this.onSessionChanged?.(next);
    return next;
  }

  private clearLocalSession(notice?: string, suppressCallback = false): void {
    if (this.refreshTimer) {
      this.cancelTimer(this.refreshTimer);
      this.refreshTimer = null;
    }
    this.session = null;
    if (!this.disposed && !suppressCallback) {
      this.onSessionChanged?.(null, notice);
    }
  }

  private scheduleNextRefresh(ttlMs: number): void {
    if (this.disposed) {
      return;
    }
    if (this.refreshTimer) {
      this.cancelTimer(this.refreshTimer);
      this.refreshTimer = null;
    }
    const delayMs = Math.max(5_000, ttlMs - this.refreshLeadTimeMs);
    this.refreshTimer = this.scheduleTimer(() => {
      void this.refreshSession();
    }, delayMs);
  }
}
