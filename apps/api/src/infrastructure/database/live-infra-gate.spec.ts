import {
  assertSafeNonProductionTestDb,
  resolveLivePgDescribe,
  resolveLiveRedisDescribe,
} from '../../../test/helpers/live-infra-gate';

describe('Live Infrastructure Test Gate Safety', () => {
  it('throws loudly when REQUIRE_LIVE_INFRA_TESTS=true but live flags are unset', () => {
    expect(() => resolveLivePgDescribe({ REQUIRE_LIVE_INFRA_TESTS: 'true' })).toThrow(
      /RUN_PG_RLS_TESTS=true/,
    );
    expect(() => resolveLiveRedisDescribe({ REQUIRE_LIVE_INFRA_TESTS: 'true' })).toThrow(
      /RUN_REDIS_INTEGRATION_TESTS=true/,
    );
  });

  it('returns describe.skip locally when live flags and strict requirement are unset', () => {
    expect(resolveLivePgDescribe({})).toBe(describe.skip);
    expect(resolveLiveRedisDescribe({})).toBe(describe.skip);
  });

  it('refuses live integration test execution against production-named DATABASE_URLs', () => {
    expect(() =>
      assertSafeNonProductionTestDb('postgresql://user:pass@db.prod.internal:5432/salesflow_prod'),
    ).toThrow(/SAFETY ABORT/);
    expect(() =>
      assertSafeNonProductionTestDb('postgresql://salesflow:salesflow_dev@localhost:5432/salesflow_test'),
    ).not.toThrow();
  });
});
