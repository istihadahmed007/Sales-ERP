/**
 * Controls live infrastructure integration suites (`*.pg-spec.ts`, `*.live-spec.ts`).
 * - When `REQUIRE_LIVE_INFRA_TESTS=true` (used in CI), opt-in live flags MUST be enabled;
 *   missing flags throw an explicit error so live gates can never silently skip and pass.
 * - Locally when live services are not started, suites use `describe.skip` so Jest
 *   explicitly reports them as SKIPPED rather than passing.
 * - Refuses to run destructive test writes if DATABASE_URL looks like a production database.
 */
export function assertSafeNonProductionTestDb(databaseUrl: string | undefined): void {
  if (!databaseUrl) return;
  const lower = databaseUrl.toLowerCase();
  if (lower.includes('_prod') || lower.includes('/prod') || lower.includes('production')) {
    throw new Error(
      'SAFETY ABORT: Live test suite refused to connect to a DATABASE_URL that appears to target production.',
    );
  }
}

export function resolveLivePgDescribe(env: NodeJS.ProcessEnv = process.env): jest.Describe {
  if (env.RUN_PG_RLS_TESTS?.trim() === 'true') {
    assertSafeNonProductionTestDb(env.DATABASE_URL);
    return describe;
  }
  if (env.REQUIRE_LIVE_INFRA_TESTS?.trim() === 'true') {
    throw new Error(
      'REQUIRE_LIVE_INFRA_TESTS=true requires RUN_PG_RLS_TESTS=true and a disposable PostgreSQL test database.',
    );
  }
  return describe.skip;
}

export function resolveLiveRedisDescribe(env: NodeJS.ProcessEnv = process.env): jest.Describe {
  if (env.RUN_REDIS_INTEGRATION_TESTS?.trim() === 'true') {
    return describe;
  }
  if (env.REQUIRE_LIVE_INFRA_TESTS?.trim() === 'true') {
    throw new Error(
      'REQUIRE_LIVE_INFRA_TESTS=true requires RUN_REDIS_INTEGRATION_TESTS=true and a running Redis test server.',
    );
  }
  return describe.skip;
}
