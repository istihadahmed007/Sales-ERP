import { ResolvedAuthorizationScope } from '../../../common/decorators/tenant-context.decorator';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AuditService } from '../../audit/audit.service';
import { RbacService } from './rbac.service';

describe('RbacService Scoped Permissions', () => {
  const rbac = new RbacService({} as PrismaService, {} as AuditService);

  const scope: ResolvedAuthorizationScope = {
    tenantId: 'tenant-1',
    membershipId: 'mem-1',
    isOwner: false,
    maxRank: 60,
    tenantPermissions: ['tenant:read'],
    companyPermissions: {
      'comp-1': ['company:read', 'company:update', 'branch:read', 'branch:create'],
    },
    branchPermissions: {
      'branch-2a': ['branch:read', 'branch:update'],
    },
    branchToCompany: {
      'branch-1a': 'comp-1',
      'branch-2a': 'comp-2',
    },
  };

  it('grants company-scoped permissions to child branches of that company only', () => {
    expect(
      rbac.hasPermissions(scope, ['company:read', 'branch:create'], {
        companyId: 'comp-1',
        branchId: 'branch-1a',
      }),
    ).toBe(true);

    expect(
      rbac.hasPermissions(scope, ['company:update'], {
        companyId: 'comp-2',
      }),
    ).toBe(false);
  });

  it('grants branch-scoped permissions strictly to the assigned branch', () => {
    expect(
      rbac.hasPermissions(scope, ['branch:update'], {
        companyId: 'comp-2',
        branchId: 'branch-2a',
      }),
    ).toBe(true);

    expect(
      rbac.hasPermissions(scope, ['branch:update'], {
        companyId: 'comp-1',
        branchId: 'branch-2a',
      }),
    ).toBe(false);
  });
});
