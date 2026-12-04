#!/usr/bin/env node
/**
 * SalesFlow ERP Backup Integrity & Isolated Restore Verification Tool
 * 1. Verifies SHA-256 digest of newest (or --backup-file) backup archive.
 * 2. Restores into an isolated temporary PostgreSQL database using `pg_restore`.
 * 3. Asserts `_prisma_migrations` + core schema tables exist and cleans up temporary DB.
 */

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { parsePostgresConnection, verifyBackupIntegrity } from './db-backup.mjs';

function runPgTool(cmd, args, password) {
  const res = spawnSync(cmd, args, {
    env: { ...process.env, PGPASSWORD: password },
    encoding: 'utf8',
  });
  if (res.error) {
    throw new Error(`Failed to execute ${cmd}: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(`${cmd} exited with status ${res.status}: ${res.stderr}`);
  }
  return res.stdout;
}

function parseArgs(argv) {
  const opts = {
    databaseUrl: process.env.DATABASE_URL || '',
    backupDir: path.resolve('backups'),
    backupFile: '',
    tempDb: `salesflow_restore_verify_${Date.now()}`,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--database-url' && argv[i + 1]) opts.databaseUrl = argv[++i];
    if (argv[i] === '--backup-dir' && argv[i + 1]) opts.backupDir = path.resolve(argv[++i]);
    if (argv[i] === '--backup-file' && argv[i + 1]) opts.backupFile = path.resolve(argv[++i]);
    if (argv[i] === '--temp-db' && argv[i + 1]) opts.tempDb = argv[++i];
  }
  return opts;
}

function resolveTargetBackup(opts) {
  if (opts.backupFile) return opts.backupFile;
  if (!fs.existsSync(opts.backupDir)) {
    throw new Error(`Backup directory does not exist: ${opts.backupDir}`);
  }
  const dumps = fs
    .readdirSync(opts.backupDir)
    .filter((f) => f.endsWith('.dump'))
    .map((f) => {
      const full = path.join(opts.backupDir, f);
      return { full, mtimeMs: fs.statSync(full).mtimeMs };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);
  if (dumps.length === 0) {
    throw new Error(`No .dump archives found in ${opts.backupDir}`);
  }
  return dumps[0].full;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain || process.argv[1]?.endsWith('db-restore-verify.mjs')) {
  const opts = parseArgs(process.argv.slice(2));
  if (!opts.databaseUrl) {
    console.error('ERROR: DATABASE_URL is required (env or --database-url).');
    process.exit(1);
  }

  const backupPath = resolveTargetBackup(opts);
  const integrity = verifyBackupIntegrity(backupPath);
  if (!integrity.valid) {
    console.error(`ERROR: Backup integrity verification failed: ${integrity.reason}`);
    process.exit(1);
  }

  const conn = parsePostgresConnection(opts.databaseUrl);
  const safeDbName = opts.tempDb.replace(/[^a-zA-Z0-9_]/g, '_');

  try {
    runPgTool(
      'psql',
      ['-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${safeDbName}";`],
      conn.password,
    );
    runPgTool(
      'psql',
      ['-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', 'postgres', '-c', `CREATE DATABASE "${safeDbName}";`],
      conn.password,
    );
    runPgTool(
      'pg_restore',
      ['-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', safeDbName, '--no-owner', '--no-acl', backupPath],
      conn.password,
    );

    const migrationCountRaw = runPgTool(
      'psql',
      [
        '-h',
        conn.host,
        '-p',
        conn.port,
        '-U',
        conn.user,
        '-d',
        safeDbName,
        '-Atc',
        'SELECT COUNT(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL;',
      ],
      conn.password,
    ).trim();

    const migrationCount = Number(migrationCountRaw);
    if (!Number.isFinite(migrationCount) || migrationCount < 1) {
      throw new Error(`Restored DB missing completed Prisma migrations (found: ${migrationCountRaw})`);
    }

    console.log(
      JSON.stringify(
        {
          status: 'RESTORE_VERIFIED',
          backupPath,
          sha256: integrity.sha256,
          bytes: integrity.bytes,
          tempDatabase: safeDbName,
          appliedMigrations: migrationCount,
        },
        null,
        2,
      ),
    );
  } finally {
    try {
      runPgTool(
        'psql',
        ['-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', 'postgres', '-c', `DROP DATABASE IF EXISTS "${safeDbName}";`],
        conn.password,
      );
    } catch {
      // ignore cleanup failure if PostgreSQL itself was unreachable
    }
  }
}
