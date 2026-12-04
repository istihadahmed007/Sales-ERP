import { BadRequestException, UnprocessableEntityException } from '@nestjs/common';
import { ModuleInstallStatus } from '@prisma/client';
import { AuthenticatedUser } from '../../common/decorators/current-user.decorator';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { BusinessModulesService } from './business-modules.service';

describe('BusinessModulesService', () => {
  const mockTx = {
    tenant: {
      findFirst: jest.fn(),
    },
    businessModule: {
      findUnique: jest.fn(),
      findMany: jest.fn(),
    },
    tenantModule: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      upsert: jest.fn(),
    },
    company: {
      findFirst: jest.fn(),
    },
    companyModule: {
      findMany: jest.fn(),
      upsert: jest.fn(),
    },
  };

  const mockPrisma = {
    withRlsContext: jest.fn(async (_ctx: unknown, fn: (tx: typeof mockTx) => Promise<unknown>) =>
      fn(mockTx),
    ),
    withSystemContext: jest.fn(async (fn: (tx: typeof mockTx) => Promise<unknown>) => fn(mockTx)),
  };

  const mockAudit = {
    record: jest.fn().mockResolvedValue(undefined),
  };

  const actor: AuthenticatedUser = {
    userId: 'user-1',
    sessionId: 'sess-1',
    email: 'owner@acme.example',
    displayName: 'Owner',
    tokenVersion: 1,
  };

  let service: BusinessModulesService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new BusinessModulesService(
      mockPrisma as unknown as PrismaService,
      mockAudit as unknown as AuditService,
    );
  });

  it('prevents disabling a core platform module', async () => {
    mockTx.tenant.findFirst.mockResolvedValue({ id: 'tenant-1' });
    mockTx.businessModule.findUnique.mockResolvedValue({
      id: 'mod-core',
      key: 'CORE_PLATFORM',
      isCore: true,
      isActive: true,
      dependsOnKeys: [],
    });

    await expect(
      service.upsertTenantModule(
        'tenant-1',
        actor,
        {
          moduleKey: 'CORE_PLATFORM',
          status: ModuleInstallStatus.DISABLED,
        },
        {},
      ),
    ).rejects.toThrow(UnprocessableEntityException);
  });

  it('requires declared module dependencies to be enabled first', async () => {
    mockTx.tenant.findFirst.mockResolvedValue({ id: 'tenant-1' });
    mockTx.businessModule.findUnique.mockResolvedValue({
      id: 'mod-retail',
      key: 'RETAIL_POS',
      isCore: false,
      isActive: true,
      dependsOnKeys: ['CORE_PLATFORM'],
    });
    mockTx.tenantModule.findMany.mockResolvedValue([]);

    await expect(
      service.upsertTenantModule(
        'tenant-1',
        actor,
        {
          moduleKey: 'RETAIL_POS',
          status: ModuleInstallStatus.ENABLED,
        },
        {},
      ),
    ).rejects.toThrow(BadRequestException);
  });
});
