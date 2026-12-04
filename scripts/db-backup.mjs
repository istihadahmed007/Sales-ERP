#!/usr/bin/env node
/**
 * SalesFlow ERP PostgreSQL Backup Utility
 * Executes `pg_dump -Fc` (custom compressed format), writes a SHA-256 digest + JSON manifest,
 * and enforces retention pruning. Fails loudly if `pg_dump` or `DATABASE_URL` is unavailable.
 */

import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function parsePostgresConnection(databaseUrl) {
  const url = new URL(databaseUrl);
  if (!['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error(`Unsupported database protocol: ${url.protocol}`);
  }
  return {
    host: url.hostname || 'localhost',
    port: url.port || '5432',
    database: url.pathname.replace(/^\//, ''),
    user: decodeURIComponent(url.username || 'postgres'),
    password: decodeURIComponent(url.password || ''),
  };
}

export function sha256File(filePath) {
  const hash = crypto.createHash('sha256');
  const data = fs.readFileSync(filePath);
  hash.update(data);
  return hash.digest('hex');
}

export function writeBackupArtifacts(dumpFilePath, meta = {}) {
  const digest = sha256File(dumpFilePath);
  const fileName = path.basename(dumpFilePath);
  const shaPath = `${dumpFilePath}.sha256`;
  const manifestPath = `${dumpFilePath}.manifest.json`;

  fs.writeFileSync(shaPath, `${digest}  ${fileName}\n`, 'utf8');
  const manifest = {
    fileName,
    sha256: digest,
    bytes: fs.statSync(dumpFilePath).size,
    createdAt: new Date().toISOString(),
    ...meta,
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
  return { digest, shaPath, manifestPath, manifest };
}

export function verifyBackupIntegrity(dumpFilePath) {
  const shaPath = `${dumpFilePath}.sha256`;
  if (!fs.existsSync(dumpFilePath)) {
    return { valid: false, reason: `Backup file not found: ${dumpFilePath}` };
  }
  if (!fs.existsSync(shaPath)) {
    return { valid: false, reason: `Checksum file missing: ${shaPath}` };
  }
  const expectedLine = fs.readFileSync(shaPath, 'utf8').trim();
  const expectedHash = expectedLine.split(/\s+/)[0]?.toLowerCase();
  const actualHash = sha256File(dumpFilePath).toLowerCase();
  if (!expectedHash || expectedHash !== actualHash) {
    return {
      valid: false,
      reason: `SHA-256 mismatch (expected ${expectedHash ?? 'empty'}, got ${actualHash})`,
    };
  }
  return { valid: true, sha256: actualHash, bytes: fs.statSync(dumpFilePath).size };
}

export function computeExpiredBackups(files, nowMs, keepDays) {
  const cutoffMs = nowMs - keepDays * 86_400_000;
  return files.filter((f) => f.mtimeMs < cutoffMs);
}

function parseArgs(argv) {
  const opts = {
    databaseUrl: process.env.DATABASE_URL || '',
    outputDir: path.resolve('backups'),
    label: 'manual',
    keepDays: 14,
  };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--database-url' && argv[i + 1]) opts.databaseUrl = argv[++i];
    if (argv[i] === '--output-dir' && argv[i + 1]) opts.outputDir = path.resolve(argv[++i]);
    if (argv[i] === '--label' && argv[i + 1]) opts.label = argv[++i];
    if (argv[i] === '--keep-days' && argv[i + 1]) opts.keepDays = Number(argv[++i]);
  }
  return opts;
}

const isMain = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/'));
if (isMain || process.argv[1]?.endsWith('db-backup.mjs')) {
  const args = parseArgs(process.argv.slice(2));
  if (!args.databaseUrl) {
    console.error('ERROR: DATABASE_URL is required (env or --database-url).');
    process.exit(1);
  }

  const conn = parsePostgresConnection(args.databaseUrl);
  fs.mkdirSync(args.outputDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const dumpPath = path.join(args.outputDir, `salesflow-${args.label}-${stamp}.dump`);

  const res = spawnSync(
    'pg_dump',
    ['-h', conn.host, '-p', conn.port, '-U', conn.user, '-d', conn.database, '-Fc', '-f', dumpPath],
    {
      env: { ...process.env, PGPASSWORD: conn.password },
      encoding: 'utf8',
    },
  );

  if (res.error) {
    console.error(`ERROR: Failed to invoke pg_dump (${res.error.message}). Install postgresql-client tools.`);
    process.exit(1);
  }
  if (res.status !== 0) {
    console.error(`ERROR: pg_dump exited with code ${res.status}:\n${res.stderr}`);
    process.exit(res.status ?? 1);
  }

  const artifacts = writeBackupArtifacts(dumpPath, {
    label: args.label,
    database: conn.database,
    host: conn.host,
  });

  const existingDumps = fs
    .readdirSync(args.outputDir)
    .filter((f) => f.endsWith('.dump'))
    .map((f) => {
      const full = path.join(args.outputDir, f);
      return { path: full, mtimeMs: fs.statSync(full).mtimeMs };
    });
  for (const expired of computeExpiredBackups(existingDumps, Date.now(), args.keepDays)) {
    fs.rmSync(expired.path, { force: true });
    fs.rmSync(`${expired.path}.sha256`, { force: true });
    fs.rmSync(`${expired.path}.manifest.json`, { force: true });
  }

  console.log(JSON.stringify({ status: 'BACKUP_CREATED', dumpPath, ...artifacts.manifest }, null, 2));
}
