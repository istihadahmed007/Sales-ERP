import { ForbiddenException } from '@nestjs/common';
import { ModuleInstallStatus, Prisma } from '@prisma/client';
import { BUSINESS_MODULE_KEYS } from '@salesflow/shared';
import { assertCompanyModuleActiveInTx } from './module-entitlement.guard';

function createMockTx(options: {
  tenantModuleStatus?: ModuleInstallStatus | null;
  companyOverrideIsEnabled?: boolean | null;
  activatedCompaniesCount?: number;
}) {
  return {
    tenantModule: {
      findFirst: jest.fn().mockResolvedValue(
        options.tenantModuleStatus
          ? { id: 'tm-1', moduleId: 'mod-1', status: options.tenantModuleStatus }
          : null,
      ),
    },
    companyModule: {
      findUnique: jest.fn().mockResolvedValue(
        options.companyOverrideIsEnabled !== undefined && options.companyOverrideIsEnabled !== null
          ? { isEnabled: options.companyOverrideIsEnabled }
          : null,
      ),
      count: jest.fn().mockResolvedValue(options.activatedCompaniesCount ?? 0),
    },
  } as unknown as Prisma.TransactionClient;
}

describe('assertCompanyModuleActiveInTx (Company-Level Module Activation)', () => {
  it('blocks access when module is not enabled at tenant level', async () => {
    const tx = createMockTx({ tenantModuleStatus: null });
    await expect(
      assertCompanyModuleActiveInTx(tx, 'tenant-1', 'comp-a', BUSINESS_MODULE_KEYS.RETAIL_POS),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows inheritance when tenant module is enabled and no company opted in yet', async () => {
    const tx = createMockTx({
      tenantModuleStatus: ModuleInstallStatus.ENABLED,
      companyOverrideIsEnabled: null,
      activatedCompaniesCount: 0,
    });
    await expect(
      assertCompanyModuleActiveInTx(tx, 'tenant-1', 'comp-a', BUSINESS_MODULE_KEYS.RETAIL_POS),
    ).resolves.toBeUndefined();
  });

  it('blocks sibling company when another company explicitly activated the module', async () => {
    const tx = createMockTx({
      tenantModuleStatus: ModuleInstallStatus.ENABLED,
      companyOverrideIsEnabled: null,
      activatedCompaniesCount: 1,
    });
    await expect(
      assertCompanyModuleActiveInTx(tx, 'tenant-1', 'comp-b', BUSINESS_MODULE_KEYS.RETAIL_POS),
    ).rejects.toThrow(ForbiddenException);
  });

  it('blocks company when explicit CompanyModule override sets isEnabled=false', async () => {
    const tx = createMockTx({
      tenantModuleStatus: ModuleInstallStatus.ENABLED,
      companyOverrideIsEnabled: false,
      activatedCompaniesCount: 1,
    });
    await expect(
      assertCompanyModuleActiveInTx(tx, 'tenant-1', 'comp-a', BUSINESS_MODULE_KEYS.RETAIL_POS),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows company when explicit CompanyModule override sets isEnabled=true', async () => {
    const tx = createMockTx({
      tenantModuleStatus: ModuleInstallStatus.ENABLED,
      companyOverrideIsEnabled: true,
      activatedCompaniesCount: 2,
    });
    await expect(
      assertCompanyModuleActiveInTx(tx, 'tenant-1', 'comp-c', BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS),
    ).resolves.toBeUndefined();
  });
});
