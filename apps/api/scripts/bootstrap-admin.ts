#!/usr/bin/env tsx
import { PrismaClient } from '@prisma/client';
import fs from 'node:fs';
import { resolveEnvFilePaths } from '../src/config/configuration';
import {
  bootstrapFirstPlatformAdmin,
  PlatformBootstrapError,
} from '../src/modules/platform-admin/bootstrap-platform-admin';

function hydrateDatabaseUrlFromEnvFiles(): void {
  if (process.env.DATABASE_URL?.trim()) {
    return;
  }
  for (const filePath of resolveEnvFilePaths()) {
    if (!fs.existsSync(filePath)) continue;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      if (key !== 'DATABASE_URL') continue;
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (val) {
        process.env.DATABASE_URL = val;
        return;
      }
    }
  }
}

function readArg(flag: string): string | undefined {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (!arg) continue;
    if (arg === flag) {
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      return arg.slice(flag.length + 1);
    }
  }
  return undefined;
}

async function main(): Promise<void> {
  const envFile = readArg('--env-file');
  if (envFile) {
    process.env.ENV_FILE = envFile;
  }
  hydrateDatabaseUrlFromEnvFiles();

  if (!process.env.DATABASE_URL?.trim()) {
    throw new PlatformBootstrapError(
      'DATABASE_URL environment variable is required to run admin:bootstrap in a trusted server environment.',
    );
  }

  const email = readArg('--email');
  const reason = readArg('--reason');

  if (!email) {
    throw new PlatformBootstrapError(
      'Usage: npm run admin:bootstrap -- --email <verified-user@domain> [--reason "initial operator"]',
    );
  }

  const prisma = new PrismaClient();
  try {
    await prisma.$connect();
    const result = await bootstrapFirstPlatformAdmin(prisma, { email, reason });
    console.log(
      `[PASS] Platform Super Admin bootstrapped for ${result.email} (userId=${result.userId}, revokedSessions=${result.revokedPreExistingSessions}). Sign in at /admin/login to establish an admin session.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err: unknown) => {
  const message =
    err instanceof PlatformBootstrapError
      ? err.message
      : err instanceof Error
        ? err.message
        : 'Unexpected bootstrap failure';
  console.error(`[FAIL] ${message}`);
  process.exit(1);
});
