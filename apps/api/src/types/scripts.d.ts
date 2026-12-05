declare module '*db-backup.mjs' {
  export function parsePostgresConnection(databaseUrl: string): {
    host: string;
    port: string;
    database: string;
    user: string;
    password: string;
  };
  export function sha256File(filePath: string): string;
  export function writeBackupArtifacts(
    dumpFilePath: string,
    meta?: Record<string, unknown>,
  ): {
    digest: string;
    shaPath: string;
    manifestPath: string;
    manifest: Record<string, unknown>;
  };
  export function verifyBackupIntegrity(dumpFilePath: string): {
    valid: boolean;
    sha256?: string;
    bytes?: number;
    reason?: string;
  };
  export function computeExpiredBackups(
    files: Array<{ path: string; mtimeMs: number }>,
    nowMs: number,
    keepDays: number,
  ): Array<{ path: string; mtimeMs: number }>;
}

declare module '*load-test.mjs' {
  export function runLoadBenchmark(options: {
    baseUrl: string;
    paths?: string[];
    headers?: Record<string, string>;
    concurrency?: number;
    durationMs?: number;
    maxRequests?: number;
  }): Promise<{
    baseUrl: string;
    concurrency: number;
    totalRequests: number;
    transportErrors: number;
    rps: number;
    latencyMs: { min: number; p50: number; p95: number; p99: number; max: number };
    statusCounts: Record<string, number>;
  }>;
}

declare module '*validate-prod-config.mjs' {
  export function parseDotEnv(content: string): Record<string, string>;
  export function auditComposePrecedence(baseComposeContent: string, prodComposeContent: string): string[];
  export function validateProductionEnv(
    env: Record<string, string>,
    options?: { baseComposeContent?: string; prodComposeContent?: string },
  ): {
    valid: boolean;
    checks: Array<{ name: string; ok: boolean; summary: string }>;
    errors: string[];
  };
}

declare module '*check-deploy-gate.mjs' {
  export function evaluateDeployReadiness(env: Record<string, string | undefined>): {
    ready: boolean;
    missingSecrets: string[];
    missingVars: string[];
    issues: string[];
  };
}
