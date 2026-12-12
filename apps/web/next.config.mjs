import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Hydrate missing public env vars from monorepo root .env into Node process.env
// for local development, WITHOUT using Next.js `env: {}` (which statically
// inlines build-time values via webpack DefinePlugin and shadows runtime env vars).
function hydrateRootPublicEnvIntoProcess() {
  const allowedKeys = new Set([
    'NEXT_PUBLIC_API_URL',
    'API_URL',
    'NEXT_PUBLIC_SUPABASE_URL',
    'SUPABASE_URL',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
    'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY',
    'NEXT_PUBLIC_SUPABASE_ANON_KEY',
    'SUPABASE_PUBLISHABLE_KEY',
    'SUPABASE_PUBLISHABLE_DEFAULT_KEY',
    'SUPABASE_ANON_KEY',
  ]);
  const candidates = [
    resolve(process.cwd(), '../../.env'),
    resolve(process.cwd(), '../../.env.local'),
  ];
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    const raw = readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (allowedKeys.has(key) && val && !process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

hydrateRootPublicEnvIntoProcess();

const nextConfig = {
  ...(process.env.NEXT_STANDALONE === '1' ? { output: 'standalone' } : {}),
  transpilePackages: ['@salesflow/shared-types'],
};

export default nextConfig;
