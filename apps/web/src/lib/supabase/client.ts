'use client';

import { createBrowserClient } from '@supabase/ssr';
import { getBrowserPublicConfig } from '@/lib/runtime-config';

let browserClient: ReturnType<typeof createBrowserClient> | null = null;
let browserClientKey = '';

export function isSupabaseConfiguredInBrowser(): boolean {
  const { supabaseUrl, supabasePublishableKey } = getBrowserPublicConfig();
  return Boolean(supabaseUrl && supabasePublishableKey);
}

export function createClient() {
  const { supabaseUrl: url, supabasePublishableKey: key } =
    getBrowserPublicConfig();
  if (!url || !key) {
    throw new Error(
      'Supabase client environment variables (NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY) are not configured.',
    );
  }
  const cacheKey = `${url}::${key}`;
  if (!browserClient || browserClientKey !== cacheKey) {
    browserClient = createBrowserClient(url, key);
    browserClientKey = cacheKey;
  }
  return browserClient;
}
