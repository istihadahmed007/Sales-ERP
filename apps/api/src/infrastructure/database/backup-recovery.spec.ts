import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

describe('Database Backup & Restore Verification Utilities', () => {
  it('writes SHA-256 backup manifest, validates authentic dumps, and detects archive tampering', async () => {
    const mod = await import('../../../../../scripts/db-backup.mjs');

    const parsed = mod.parsePostgresConnection(
      'postgresql://salesflow_prod:Strong%23Pass@db.internal:5433/salesflow_prod?schema=public',
    );
    expect(parsed).toEqual({
      host: 'db.internal',
      port: '5433',
      database: 'salesflow_prod',
      user: 'salesflow_prod',
      password: 'Strong#Pass',
    });

    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sf-backup-test-'));
    try {
      const dumpPath = path.join(tmpDir, 'salesflow-test.dump');
      fs.writeFileSync(dumpPath, Buffer.from('PGDMP-TEST-BINARY-PAYLOAD-SALESFLOW'));

      const artifacts = mod.writeBackupArtifacts(dumpPath, { label: 'jest' });
      expect(artifacts.digest).toHaveLength(64);
      expect(fs.existsSync(artifacts.shaPath)).toBe(true);
      expect(fs.existsSync(artifacts.manifestPath)).toBe(true);

      const okCheck = mod.verifyBackupIntegrity(dumpPath);
      expect(okCheck.valid).toBe(true);
      expect(okCheck.sha256).toBe(artifacts.digest);

      // Corrupt 1 byte in dump file -> verification MUST fail cleanly
      fs.writeFileSync(dumpPath, Buffer.from('PGDMP-CORRUPTED-BINARY-PAYLOAD'));
      const tamperedCheck = mod.verifyBackupIntegrity(dumpPath);
      expect(tamperedCheck.valid).toBe(false);
      expect(tamperedCheck.reason).toContain('SHA-256 mismatch');

      // Retention pruning check
      const now = 1_700_000_000_000;
      const expired = mod.computeExpiredBackups(
        [
          { path: 'recent.dump', mtimeMs: now - 3 * 86_400_000 },
          { path: 'old.dump', mtimeMs: now - 20 * 86_400_000 },
        ],
        now,
        14,
      );
      expect(expired.map((e) => e.path)).toEqual(['old.dump']);
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
