import { createServerClient } from '@supabase/ssr';
import { cookies } from 'next/headers';
import { getServerPublicConfig } from '@/lib/runtime-config';

export async function createClient() {
  const { supabaseUrl: url, supabasePublishableKey: key } =
    getServerPublicConfig();
  if (!url || !key) {
    throw new Error(
      'Supabase environment variables are not configured on the web server.',
    );
  }

  const cookieStore = await cookies();
  return createServerClient(url, key, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Server Components cannot mutate cookies directly; proxy handles refresh.
        }
      },
    },
  });
}
