import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  getServerPublicConfig,
  type PublicRuntimeConfig,
} from './runtime-config';

const ALLOWED_PUBLIC_KEYS = new Set([
  'NEXT_PUBLIC_SUPABASE_URL',
  'SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_KEY',
  'SUPABASE_PUBLISHABLE_KEY',
  'SUPABASE_PUBLISHABLE_DEFAULT_KEY',
  'SUPABASE_PUBLIC_KEY',
  'SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_API_URL',
  'API_URL',
  'NEXT_PUBLIC_AUTH_MODE',
  'AUTH_MODE',
]);

function readPublicEnvFromFiles(): Record<string, string> {
  const cwd = process.cwd();
  const candidates = [
    resolve(cwd, '.env'),
    resolve(cwd, '.env.local'),
    resolve(cwd, '.env.production'),
    resolve(cwd, '.env.production.local'),
    resolve(cwd, '../../.env'),
    resolve(cwd, '../../.env.local'),
    resolve(cwd, '../../.env.production'),
    resolve(cwd, '../../.env.production.local'),
  ];

  const found: Record<string, string> = {};
  for (const filePath of candidates) {
    if (!existsSync(filePath)) continue;
    try {
      const raw = readFileSync(filePath, 'utf8');
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eq = trimmed.indexOf('=');
        if (eq <= 0) continue;
        const key = trimmed.slice(0, eq).trim();
        if (!ALLOWED_PUBLIC_KEYS.has(key)) continue;
        const val = trimmed
          .slice(eq + 1)
          .trim()
          .replace(/^['"]|['"]$/g, '');
        if (val) {
          found[key] = val;
        }
      }
    } catch {
      // Ignore unreadable env files
    }
  }
  return found;
}

/**
 * Node.js-only server helper: reads live `process.env` first, and if any public
 * Supabase/API variable is still empty (common in monorepo deploys where `.env`
 * lives at the repository root instead of `apps/web/`), reads strictly public
 * keys from root/app `.env` files. Never reads secret keys.
 */
export function resolveServerPublicConfig(): PublicRuntimeConfig {
  const isUnified =
    globalThis.process?.env?.['SALESFLOW_UNIFIED_SERVER'] === 'true';
  const fromEnv = getServerPublicConfig();
  const explicitEnvAuthMode = (
    globalThis.process?.env?.['NEXT_PUBLIC_AUTH_MODE'] ||
    globalThis.process?.env?.['AUTH_MODE'] ||
    ''
  ).trim();
  if (
    fromEnv.supabaseUrl &&
    fromEnv.supabasePublishableKey &&
    (isUnified || fromEnv.apiUrl) &&
    explicitEnvAuthMode
  ) {
    return fromEnv;
  }

  const fromFiles = readPublicEnvFromFiles();
  const fileAuthMode = (
    fromFiles.NEXT_PUBLIC_AUTH_MODE ||
    fromFiles.AUTH_MODE ||
    ''
  )
    .trim()
    .toLowerCase();
  const authMode =
    explicitEnvAuthMode
      ? fromEnv.authMode
      : fileAuthMode === 'disabled'
        ? 'disabled'
        : fileAuthMode === 'supabase'
          ? 'supabase'
          : fromEnv.authMode;

  return {
    supabaseUrl:
      fromEnv.supabaseUrl ||
      fromFiles.NEXT_PUBLIC_SUPABASE_URL ||
      fromFiles.SUPABASE_URL ||
      '',
    supabasePublishableKey:
      fromEnv.supabasePublishableKey ||
      fromFiles.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      fromFiles.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
      fromFiles.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
      fromFiles.NEXT_PUBLIC_SUPABASE_KEY ||
      fromFiles.SUPABASE_PUBLISHABLE_KEY ||
      fromFiles.SUPABASE_PUBLISHABLE_DEFAULT_KEY ||
      fromFiles.SUPABASE_PUBLIC_KEY ||
      fromFiles.SUPABASE_ANON_KEY ||
      '',
    apiUrl: isUnified
      ? ''
      : (
          fromEnv.apiUrl ||
          fromFiles.NEXT_PUBLIC_API_URL ||
          fromFiles.API_URL ||
          ''
        ).replace(/\/+$/, ''),
    authMode,
  };
}
