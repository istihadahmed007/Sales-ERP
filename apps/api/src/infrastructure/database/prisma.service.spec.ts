import fs from 'node:fs';
import path from 'node:path';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from './prisma.service';

describe('PrismaService RLS Defense-in-Depth', () => {
  it('sets SET LOCAL ROLE salesflow_app and transaction-local context without bypass for tenant work', async () => {
    const executeRawUnsafe = jest.fn().mockResolvedValue(0);
    const executeRaw = jest.fn().mockResolvedValue(0);
    const fakeTx = { executeRawUnsafe, $executeRawUnsafe: executeRawUnsafe, $executeRaw: executeRaw };

    const service = new PrismaService(
      { info: jest.fn(), error: jest.fn() } as never,
      {
        databaseUrl: 'postgresql://salesflow:salesflow_dev@localhost:5432/salesflow_test',
        nodeEnv: 'test',
        rlsEnabled: true,
      } as AppConfigService,
    );

    service.$transaction = jest.fn(async (cb: (tx: unknown) => Promise<unknown>) => cb(fakeTx)) as never;

    await service.withRlsContext(
      { userId: 'user-1', tenantId: 'tenant-a', companyId: 'comp-1', branchId: 'branch-1' },
      async () => 'ok',
    );

    expect(executeRawUnsafe).toHaveBeenCalledWith('SET LOCAL ROLE salesflow_app');
    expect(executeRaw).toHaveBeenCalledTimes(1);
    const interpolatedValues = executeRaw.mock.calls[0].slice(1);
    expect(interpolatedValues).toEqual(['user-1', 'tenant-a', 'comp-1', 'branch-1', 'off']);
  });

  it('enables and forces PostgreSQL Row-Level Security across all tenant-scoped tables in migration SQL', () => {
    const sqlPath = path.resolve(
      __dirname,
      '../../../prisma/migrations/202611300002_auth_rbac_rls/migration.sql',
    );
    const sql = fs.readFileSync(sqlPath, 'utf8');

    const protectedTables = [
      'tenants',
      'companies',
      'branches',
      'tenant_modules',
      'company_modules',
      'tenant_memberships',
      'roles',
      'role_permissions',
      'membership_role_assignments',
      'invitations',
      'audit_logs',
    ];

    for (const table of protectedTables) {
      expect(sql).toContain(`ALTER TABLE "${table}" ENABLE ROW LEVEL SECURITY;`);
      expect(sql).toContain(`ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY;`);
    }

    expect(sql).toContain('CREATE ROLE salesflow_app NOLOGIN NOBYPASSRLS');
  });
});
