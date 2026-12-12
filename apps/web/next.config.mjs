import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadRootPublicEnv() {
  const result = {};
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
      if (allowedKeys.has(key) && val) {
        result[key] = val;
      }
    }
  }
  return result;
}

const rootEnv = loadRootPublicEnv();

// Only populate build-time env values when genuinely present; never bake empty
// strings or hardcoded localhost URLs that would shadow runtime env vars.
const buildEnv = {};
const resolvedApiUrl =
  process.env.NEXT_PUBLIC_API_URL || rootEnv.NEXT_PUBLIC_API_URL || '';
const resolvedSupabaseUrl =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  rootEnv.NEXT_PUBLIC_SUPABASE_URL ||
  rootEnv.SUPABASE_URL ||
  '';
const resolvedSupabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_PUBLISHABLE_KEY ||
  process.env.SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  rootEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  rootEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  rootEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
  rootEnv.SUPABASE_PUBLISHABLE_KEY ||
  rootEnv.SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
  rootEnv.SUPABASE_ANON_KEY ||
  '';

if (resolvedApiUrl) buildEnv.NEXT_PUBLIC_API_URL = resolvedApiUrl;
if (resolvedSupabaseUrl) buildEnv.NEXT_PUBLIC_SUPABASE_URL = resolvedSupabaseUrl;
if (resolvedSupabaseKey) {
  buildEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = resolvedSupabaseKey;
}

const nextConfig = {
  ...(process.env.NEXT_STANDALONE === '1' ? { output: 'standalone' } : {}),
  transpilePackages: ['@salesflow/shared-types'],
  ...(Object.keys(buildEnv).length > 0 ? { env: buildEnv } : {}),
};

export default nextConfig;
