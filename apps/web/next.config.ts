import type { NextConfig } from 'next';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

function loadRootPublicEnv(): Record<string, string> {
  const result: Record<string, string> = {};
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
      const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      if (key.startsWith('NEXT_PUBLIC_') && val) {
        result[key] = val;
      }
    }
  }
  return result;
}

const rootPublicEnv = loadRootPublicEnv();

const nextConfig: NextConfig = {
  // This app uses dynamic routes, cookie-backed auth, and a route handler;
  // it must be served by a Node.js runtime rather than exported as static files.
  output: 'standalone',
  transpilePackages: ['@salesflow/shared-types'],
  env: {
    NEXT_PUBLIC_API_URL:
      process.env.NEXT_PUBLIC_API_URL ||
      rootPublicEnv.NEXT_PUBLIC_API_URL ||
      'http://localhost:4000',
    NEXT_PUBLIC_SUPABASE_URL:
      process.env.NEXT_PUBLIC_SUPABASE_URL ||
      rootPublicEnv.NEXT_PUBLIC_SUPABASE_URL ||
      '',
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY:
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      rootPublicEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      '',
  },
};

export default nextConfig;
