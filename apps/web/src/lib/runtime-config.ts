export type AuthMode = 'disabled' | 'supabase';

export interface PublicRuntimeConfig {
  supabaseUrl: string;
  supabasePublishableKey: string;
  apiUrl: string;
  authMode: AuthMode;
}

declare global {
  interface Window {
    __SALESFLOW_PUBLIC_CONFIG__?: Partial<PublicRuntimeConfig>;
  }
}

function clean(value: string | undefined | null): string {
  return typeof value === 'string' ? value.trim() : '';
}

function cleanPublicKey(value: string | undefined | null): string {
  const trimmed = clean(value);
  if (!trimmed) return '';
  // Defense-in-depth: never expose Supabase secret or service_role keys to the browser
  if (trimmed.startsWith('sb_secret_')) return '';
  if (trimmed.startsWith('eyJ') && trimmed.split('.').length === 3) {
    try {
      const payloadSegment = trimmed.split('.')[1] ?? '';
      const padded = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
      const decoded =
        typeof Buffer !== 'undefined'
          ? Buffer.from(padded, 'base64').toString('utf8')
          : atob(padded);
      const parsed = JSON.parse(decoded) as { role?: string };
      if (parsed.role && parsed.role !== 'anon') {
        return '';
      }
    } catch {
      // Not a standard JSON JWT payload; reject to fail closed
      return '';
    }
  }
  return trimmed;
}

function readServerEnv(key: string): string {
  const env = globalThis.process?.env as Record<string, string | undefined> | undefined;
  if (!env) return '';
  return clean(env[key]);
}

function scanPublicSupabaseKeyFromServerEnv(): string {
  const env = globalThis.process?.env as Record<string, string | undefined> | undefined;
  if (!env) return '';
  for (const [key, rawVal] of Object.entries(env)) {
    if (!/SUPABASE/i.test(key)) continue;
    if (/SECRET|SERVICE_ROLE|PASSWORD|DB|DATABASE|JWT/i.test(key)) continue;
    if (!/(PUBLISHABLE|ANON|PUBLIC|KEY)/i.test(key)) continue;
    const candidate = cleanPublicKey(rawVal);
    if (
      candidate.startsWith('sb_publishable_') ||
      (candidate.startsWith('eyJ') && candidate.split('.').length === 3)
    ) {
      return candidate;
    }
  }
  return '';
}

function resolveAuthModeValue(
  explicitMode: string | undefined | null,
  nodeEnv: string | undefined,
): AuthMode {
  const mode = clean(explicitMode).toLowerCase();
  if (mode === 'disabled') return 'disabled';
  if (mode === 'supabase') return 'supabase';
  // Direct ERP access without login gateway by default in development & production;
  // keep strict `supabase` default in automated test runs unless explicitly disabled.
  if (nodeEnv === 'test') return 'supabase';
  return 'disabled';
}

/**
 * Reads ONLY strictly public, browser-safe configuration at server runtime.
 * Uses a helper with dynamic key lookup on `globalThis.process.env` so Next.js/
 * SWC/webpack cannot fold or statically replace runtime env vars during `next build`.
 * Never reads or returns secret keys (service-role, DB URL, encryption keys, SMTP pass).
 */
export function getServerPublicConfig(): PublicRuntimeConfig {
  const supabaseUrl =
    readServerEnv('NEXT_PUBLIC_SUPABASE_URL') ||
    readServerEnv('SUPABASE_URL') ||
    clean(process.env.NEXT_PUBLIC_SUPABASE_URL);

  const supabasePublishableKey =
    cleanPublicKey(readServerEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY')) ||
    cleanPublicKey(readServerEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY')) ||
    cleanPublicKey(readServerEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY')) ||
    cleanPublicKey(readServerEnv('NEXT_PUBLIC_SUPABASE_KEY')) ||
    cleanPublicKey(readServerEnv('SUPABASE_PUBLISHABLE_KEY')) ||
    cleanPublicKey(readServerEnv('SUPABASE_PUBLISHABLE_DEFAULT_KEY')) ||
    cleanPublicKey(readServerEnv('SUPABASE_PUBLIC_KEY')) ||
    cleanPublicKey(readServerEnv('SUPABASE_ANON_KEY')) ||
    cleanPublicKey(readServerEnv('SUPABASE_KEY')) ||
    scanPublicSupabaseKeyFromServerEnv() ||
    cleanPublicKey(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

  const isUnified = readServerEnv('SALESFLOW_UNIFIED_SERVER') === 'true';
  const apiUrl = isUnified
    ? ''
    : (
        readServerEnv('NEXT_PUBLIC_API_URL') ||
        readServerEnv('API_URL') ||
        clean(process.env.NEXT_PUBLIC_API_URL)
      ).replace(/\/+$/, '');

  const authMode = resolveAuthModeValue(
    readServerEnv('NEXT_PUBLIC_AUTH_MODE') ||
      readServerEnv('AUTH_MODE') ||
      clean(process.env.NEXT_PUBLIC_AUTH_MODE),
    readServerEnv('NODE_ENV') || process.env.NODE_ENV,
  );

  return {
    supabaseUrl,
    supabasePublishableKey,
    apiUrl,
    authMode,
  };
}

/**
 * Reads public configuration in the browser, preferring the live server-injected
 * runtime config (`window.__SALESFLOW_PUBLIC_CONFIG__`) over build-time inlined
 * `NEXT_PUBLIC_*` values.
 */
export function getBrowserPublicConfig(): PublicRuntimeConfig {
  const runtime =
    typeof window !== 'undefined' ? window.__SALESFLOW_PUBLIC_CONFIG__ : undefined;

  const supabaseUrl =
    clean(runtime?.supabaseUrl) ||
    clean(process.env.NEXT_PUBLIC_SUPABASE_URL) ||
    clean(
      (process.env as Record<string, string | undefined>)['SUPABASE_URL'],
    );

  const supabasePublishableKey =
    clean(runtime?.supabasePublishableKey) ||
    clean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) ||
    clean(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY) ||
    clean(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) ||
    clean(
      (process.env as Record<string, string | undefined>)[
        'SUPABASE_PUBLISHABLE_KEY'
      ],
    ) ||
    clean(
      (process.env as Record<string, string | undefined>)[
        'SUPABASE_PUBLISHABLE_DEFAULT_KEY'
      ],
    ) ||
    clean(
      (process.env as Record<string, string | undefined>)['SUPABASE_ANON_KEY'],
    );

  const apiUrl = (
    runtime && typeof runtime.apiUrl === 'string'
      ? clean(runtime.apiUrl)
      : clean(process.env.NEXT_PUBLIC_API_URL)
  ).replace(/\/+$/, '');

  const authMode = resolveAuthModeValue(
    runtime?.authMode ??
      clean(process.env.NEXT_PUBLIC_AUTH_MODE) ??
      clean((process.env as Record<string, string | undefined>)['AUTH_MODE']),
    process.env.NODE_ENV,
  );

  return {
    supabaseUrl,
    supabasePublishableKey,
    apiUrl,
    authMode,
  };
}

export function isAuthDisabledInBrowser(): boolean {
  return getBrowserPublicConfig().authMode === 'disabled';
}

export function serializePublicConfigScript(
  config: PublicRuntimeConfig,
): string {
  const safeJson = JSON.stringify({
    supabaseUrl: config.supabaseUrl,
    supabasePublishableKey: config.supabasePublishableKey,
    apiUrl: config.apiUrl,
    authMode: config.authMode,
  })
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  return `window.__SALESFLOW_PUBLIC_CONFIG__=${safeJson};`;
}

let hydratePromise: Promise<PublicRuntimeConfig> | null = null;

/**
 * Fallback runtime loader for client components when build-time vars and SSR
 * script injection did not supply Supabase config (e.g., cached HTML or CDN).
 */
export async function hydrateBrowserPublicConfig(
  fetchImpl: typeof fetch = fetch,
): Promise<PublicRuntimeConfig> {
  const current = getBrowserPublicConfig();
  if (current.supabaseUrl && current.supabasePublishableKey) {
    return current;
  }
  if (typeof window === 'undefined') {
    return current;
  }
  if (!hydratePromise) {
    hydratePromise = (async () => {
      try {
        const res = await fetchImpl('/api/runtime-config', {
          method: 'GET',
          cache: 'no-store',
        });
        if (!res.ok) return getBrowserPublicConfig();
        const data = (await res.json()) as Partial<PublicRuntimeConfig>;
        window.__SALESFLOW_PUBLIC_CONFIG__ = {
          supabaseUrl: clean(data.supabaseUrl) || current.supabaseUrl,
          supabasePublishableKey:
            clean(data.supabasePublishableKey) ||
            current.supabasePublishableKey,
          apiUrl: clean(data.apiUrl) || current.apiUrl,
          authMode: data.authMode ?? current.authMode,
        };
      } catch {
        // Ignore network errors; caller handles missing config cleanly
      }
      return getBrowserPublicConfig();
    })().finally(() => {
      hydratePromise = null;
    });
  }
  return hydratePromise;
}
