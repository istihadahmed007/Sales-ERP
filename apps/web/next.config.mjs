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
    'NEXT_PUBLIC_AUTH_MODE',
    'AUTH_MODE',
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

/**
 * Collects the exact production transitive runtime dependency folders required
 * by `@salesflow/api` so Next.js standalone builds (used by Hostinger hbuilds
 * and Docker) include NestJS, reflect-metadata, Prisma, PDFKit, etc. without
 * bundling NestJS through webpack or pulling in devDependencies.
 */
function collectApiRuntimeTraceGlobs() {
  const repoRoot = resolve(process.cwd(), '../..');
  const apiPkgPath = resolve(repoRoot, 'apps/api/package.json');
  const rootNodeModules = resolve(repoRoot, 'node_modules');
  const globs = new Set([
    '../../apps/api/dist/**/*',
    '../../apps/api/package.json',
    '../../node_modules/.prisma/**/*',
    '../../node_modules/@salesflow/shared-types/**/*',
    '../../packages/shared-types/dist/**/*',
    '../../packages/shared-types/package.json',
  ]);

  if (!existsSync(apiPkgPath) || !existsSync(rootNodeModules)) {
    return Array.from(globs);
  }

  const visited = new Set();
  const queue = [];

  try {
    const apiPkg = JSON.parse(readFileSync(apiPkgPath, 'utf8'));
    for (const dep of Object.keys(apiPkg.dependencies ?? {})) {
      if (!dep.startsWith('@salesflow/')) queue.push(dep);
    }
  } catch {
    return Array.from(globs);
  }

  while (queue.length > 0) {
    const pkgName = queue.shift();
    if (!pkgName || visited.has(pkgName)) continue;
    visited.add(pkgName);

    const pkgDir = resolve(rootNodeModules, pkgName);
    const pkgJsonPath = resolve(pkgDir, 'package.json');
    if (!existsSync(pkgJsonPath)) continue;

    globs.add(`../../node_modules/${pkgName}/**/*`);

    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf8'));
      for (const dep of Object.keys({
        ...(pkg.dependencies ?? {}),
        ...(pkg.optionalDependencies ?? {}),
      })) {
        if (!visited.has(dep)) queue.push(dep);
      }
    } catch {
      // ignore malformed package.json
    }
  }

  return Array.from(globs);
}

hydrateRootPublicEnvIntoProcess();

const apiTraceGlobs = collectApiRuntimeTraceGlobs();

const nextConfig = {
  ...(process.env.NEXT_STANDALONE === '1' ? { output: 'standalone' } : {}),
  transpilePackages: ['@salesflow/shared-types'],
  outputFileTracingRoot: resolve(process.cwd(), '../..'),
  outputFileTracingIncludes: {
    '/api/v1': apiTraceGlobs,
    '/api/v1/**': apiTraceGlobs,
  },
};

export default nextConfig;
