import { afterEach, describe, expect, it, vi } from 'vitest';
import { getApiBaseUrl } from '@/lib/api-client';
import {
  getBrowserPublicConfig,
  getServerPublicConfig,
  hydrateBrowserPublicConfig,
  serializePublicConfigScript,
} from '@/lib/runtime-config';
import { isSupabaseConfiguredInBrowser } from '@/lib/supabase/client';

describe('Runtime Public Configuration (Build-Time + Server-Injected Fallback)', () => {
  const originalEnv = { ...process.env };

  afterEach(() => {
    for (const key of Object.keys(process.env)) {
      if (!(key in originalEnv)) {
        delete process.env[key];
      }
    }
    Object.assign(process.env, originalEnv);
    if (typeof window !== 'undefined') {
      delete window.__SALESFLOW_PUBLIC_CONFIG__;
    }
  });

  it('resolves runtime SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY fallbacks on the server without exposing secrets', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    process.env.SUPABASE_URL = 'https://prod.supabase.co';
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon-key-123';
    process.env.API_URL = 'https://api.saleserp.example/';
    process.env.SUPABASE_SECRET_KEY = 'sb_secret_must_never_leak';

    const cfg = getServerPublicConfig();
    expect(cfg).toEqual({
      supabaseUrl: 'https://prod.supabase.co',
      supabasePublishableKey: 'anon-key-123',
      apiUrl: 'https://api.saleserp.example',
      authMode: 'supabase',
    });

    const script = serializePublicConfigScript(cfg);
    expect(script).toContain('https://prod.supabase.co');
    expect(script).not.toContain('sb_secret_must_never_leak');
  });

  it('reads window.__SALESFLOW_PUBLIC_CONFIG__ in the browser even when build-time NEXT_PUBLIC_* vars are absent', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;
    delete process.env.SUPABASE_ANON_KEY;
    delete process.env.NEXT_PUBLIC_API_URL;

    expect(isSupabaseConfiguredInBrowser()).toBe(false);

    window.__SALESFLOW_PUBLIC_CONFIG__ = {
      supabaseUrl: 'https://runtime.supabase.co',
      supabasePublishableKey: 'sb_publishable_runtime',
      apiUrl: 'https://saleserp.vartualtutor.com',
    };

    expect(isSupabaseConfiguredInBrowser()).toBe(true);
    expect(getBrowserPublicConfig().supabaseUrl).toBe(
      'https://runtime.supabase.co',
    );
    expect(getApiBaseUrl()).toBe('https://saleserp.vartualtutor.com');
  });

  it('hydrates browser config from /api/runtime-config when SSR injection is missing', async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_PUBLISHABLE_KEY;

    const fakeFetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          supabaseUrl: 'https://hydrated.supabase.co',
          supabasePublishableKey: 'sb_publishable_hydrated',
          apiUrl: 'https://saleserp.vartualtutor.com',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );

    const hydrated = await hydrateBrowserPublicConfig(
      fakeFetch as unknown as typeof fetch,
    );
    expect(hydrated.supabaseUrl).toBe('https://hydrated.supabase.co');
    expect(isSupabaseConfiguredInBrowser()).toBe(true);
  });

  it('defaults to direct ERP access (authMode=disabled) in production unless AUTH_MODE=supabase is explicitly set', () => {
    delete process.env.AUTH_MODE;
    delete process.env.NEXT_PUBLIC_AUTH_MODE;
    (process.env as Record<string, string | undefined>).NODE_ENV = 'production';

    expect(getServerPublicConfig().authMode).toBe('disabled');

    process.env.AUTH_MODE = 'supabase';
    expect(getServerPublicConfig().authMode).toBe('supabase');
  });
});
