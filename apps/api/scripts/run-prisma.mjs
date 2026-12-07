import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const require = createRequire(import.meta.url);

// Match NestJS ConfigModule priority so monorepo root .env.local/.env work from apps/api.
const envCandidates = ['../../.env.local', '../../.env', '.env.local', '.env'];
for (const relPath of envCandidates) {
  const fullPath = resolve(process.cwd(), relPath);
  if (existsSync(fullPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(fullPath);
    for (const key of ['DATABASE_URL', 'DIRECT_URL']) {
      if (process.env[key] === '') {
        delete process.env[key];
      }
    }
  }
}

const prismaEntry = require.resolve('prisma/build/index.js');
const args = process.argv.slice(2);
const result = spawnSync(process.execPath, [prismaEntry, ...args], {
  stdio: 'inherit',
  env: process.env,
});

process.exit(result.status ?? 1);
