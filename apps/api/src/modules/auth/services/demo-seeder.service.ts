import crypto from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import {
  AccountSubType,
  AccountType,
  AiPromptStatus,
  AiProposalStatus,
  AiProviderKind,
  AiToolExecutionStatus,
  ArApDocumentStatus,
  ArApDocumentType,
  BranchStatus,
  BranchType,
  CashFlowCategory,
  CashierSessionStatus,
  CompanyStatus,
  CrmActivityType,
  CrmLeadStatus,
  CrmPartyKind,
  CrmPartyStatus,
  CrmPartyType,
  CrmStageType,
  CrmTaskPriority,
  CrmTaskStatus,
  DeliveryAssignmentStatus,
  ExpenseStatus,
  FiscalPeriodStatus,
  JournalEntryStatus,
  JournalSourceType,
  LowStockAlertStatus,
  MembershipStatus,
  ModuleInstallStatus,
  NormalBalance,
  NotificationCategory,
  NotificationChannel,
  OnlineOrderStatus,
  PaymentDirection,
  PaymentMethod,
  PaymentStatus,
  PaymentType,
  Prisma,
  ProductItemType,
  PurchaseOrderStatus,
  PurchaseRequestStatus,
  RetailPaymentMethod,
  RetailPromotionType,
  SalesCommissionStatus,
  SalesCommissionTrigger,
  SalesDeliveryStatus,
  SalesInvoiceStatus,
  SalesOrderStatus,
  SalesQuotationStatus,
  ScopeType,
  StockMovementType,
  SubscriptionPlan,
  TenantStatus,
  TravelBookingStatus,
  TravelInquiryStatus,
  TravelPackageCategory,
  TravelQuotationStatus,
  TravelSegmentStatus,
  TravelVisaStatus,
  User,
  UserStatus,
  WhatsAppApprovalStatus,
  WorkflowExecutionStatus,
  WorkflowStatus,
  WorkflowTriggerType,
} from '@prisma/client';
import { BUSINESS_MODULE_KEYS } from '@salesflow/shared';
import { BASE_BUSINESS_MODULES } from '../../../common/constants/business-modules.catalog';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { AccountingLedgerService } from '../../accounting/services/accounting-ledger.service';
import { CrmDefaultsService } from '../../crm/services/crm-defaults.service';
import { normalizeEmail, normalizePhone } from '../../crm/utils/normalization';
import {
  PLATFORM_PERMISSIONS_CATALOG,
  SYSTEM_ROLE_DEFINITIONS,
} from '../../rbac/constants/default-roles';
import {
  DEMO_PLATFORM_ADMIN_EMAIL,
  DEMO_SALES_MGR_EMAIL,
  DEMO_SALES_REP_EMAIL,
  DEMO_TENANT_SLUG,
  DEMO_WORKSPACE_ADMIN_EMAIL,
} from './demo-constants';

export interface DemoSeedOutcome {
  workspaceAdmin: User;
  platformAdmin: User;
  tenantId: string;
  tenantName: string;
  seededNow: boolean;
  archivedTenantsCount?: number;
}

interface DemoUsersBundle {
  workspaceAdmin: User;
  platformAdmin: User;
  salesManager: User;
  salesRep: User;
}

interface DemoOrgBundle {
  tenantId: string;
  tenantName: string;
  companyHqId: string;
  companyTravelId: string;
  branchHqId: string;
  branchRetailId: string;
  branchWhId: string;
  branchTravelId: string;
}

const TX_OPTIONS = { maxWait: 10000, timeout: 30000 };

@Injectable()
export class DemoSeederService {
  private operationQueue: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly prisma: PrismaService,
    private readonly moduleRef: ModuleRef,
  ) {}

  async getActiveDemoTenantSummary(): Promise<{ id: string; name: string; slug: string } | null> {
    return this.prisma.withSystemContext((tx) =>
      tx.tenant.findFirst({
        where: { isDemo: true, deletedAt: null },
        orderBy: { createdAt: 'desc' },
        select: { id: true, name: true, slug: true },
      }),
    );
  }

  async ensureDemoSeeded(): Promise<DemoSeedOutcome> {
    return this.enqueueOperation(async () => {
      const existing = await this.prisma.withSystemContext(async (tx) => {
        const [tenant, workspaceAdmin, platformAdmin] = await Promise.all([
          tx.tenant.findFirst({
            where: { slug: DEMO_TENANT_SLUG, isDemo: true, deletedAt: null },
            include: {
              companies: { where: { deletedAt: null }, select: { id: true } },
            },
          }),
          tx.user.findFirst({
            where: { email: DEMO_WORKSPACE_ADMIN_EMAIL, isDemo: true, deletedAt: null },
          }),
          tx.user.findFirst({
            where: { email: DEMO_PLATFORM_ADMIN_EMAIL, isDemo: true, deletedAt: null },
          }),
        ]);
        return { tenant, workspaceAdmin, platformAdmin };
      });

      if (
        existing.tenant &&
        existing.tenant.companies.length > 0 &&
        existing.workspaceAdmin &&
        existing.platformAdmin &&
        existing.workspaceAdmin.status === UserStatus.ACTIVE &&
        existing.platformAdmin.status === UserStatus.ACTIVE &&
        existing.platformAdmin.isPlatformOperator &&
        !existing.workspaceAdmin.isPlatformOperator &&
        existing.workspaceAdmin.emailVerifiedAt &&
        existing.platformAdmin.emailVerifiedAt
      ) {
        return {
          workspaceAdmin: existing.workspaceAdmin,
          platformAdmin: existing.platformAdmin,
          tenantId: existing.tenant.id,
          tenantName: existing.tenant.name,
          seededNow: false,
        };
      }

      return this.seedCleanDemoSandbox({});
    });
  }

  async resetDemoData(options: {
    preserveUserId?: string;
    preserveSessionId?: string;
  } = {}): Promise<DemoSeedOutcome> {
    return this.enqueueOperation(() => this.seedCleanDemoSandbox(options));
  }

  private enqueueOperation<T>(task: () => Promise<T>): Promise<T> {
    const run = this.operationQueue.then(task, task);
    this.operationQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private resolveOptionalService<T>(token: abstract new (...args: never[]) => T): T | null {
    try {
      return this.moduleRef.get(token as never, { strict: false }) ?? null;
    } catch {
      return null;
    }
  }

  private async seedCleanDemoSandbox(options: {
    preserveUserId?: string;
    preserveSessionId?: string;
  }): Promise<DemoSeedOutcome> {
    const now = new Date();

    const { users, org, archivedTenantsCount } = await this.prisma.withSystemContext(
      async (tx) => {
        const archivedCount = await this.archiveExistingDemoTenantsInTx(tx, now, options);
        await this.ensureGlobalCatalogsInTx(tx);
        const ensuredUsers = await this.upsertDemoUsersInTx(tx, now, options.preserveUserId);
        const createdOrg = await this.createDemoOrganizationInTx(tx, ensuredUsers, now);
        return {
          users: ensuredUsers,
          org: createdOrg,
          archivedTenantsCount: archivedCount,
        };
      },
      TX_OPTIONS,
    );

    const { customers, suppliers, leads, products, warehouses, defaultPriceListId, standardTaxId } =
      await this.prisma.withSystemContext(
        (tx) => this.seedCrmAndInventoryInTx(tx, org, users, now),
        TX_OPTIONS,
      );

    const accountingCtx = await this.prisma.withSystemContext(
      (tx) =>
        this.seedAccountingAndProcurementInTx(
          tx,
          org,
          users,
          customers,
          suppliers,
          products,
          warehouses,
          now,
        ),
      TX_OPTIONS,
    );

    await this.prisma.withSystemContext(
      (tx) =>
        this.seedSalesAndBillingInTx(
          tx,
          org,
          users,
          customers,
          leads,
          products,
          warehouses,
          defaultPriceListId,
          standardTaxId,
          accountingCtx,
          now,
        ),
      TX_OPTIONS,
    );

    await this.prisma.withSystemContext(
      (tx) =>
        this.seedExtensionsInTx(
          tx,
          org,
          users,
          customers,
          products,
          warehouses,
          now,
        ),
      TX_OPTIONS,
    );

    return {
      workspaceAdmin: users.workspaceAdmin,
      platformAdmin: users.platformAdmin,
      tenantId: org.tenantId,
      tenantName: org.tenantName,
      seededNow: true,
      archivedTenantsCount,
    };
  }

  private async archiveExistingDemoTenantsInTx(
    tx: Prisma.TransactionClient,
    now: Date,
    options: { preserveUserId?: string; preserveSessionId?: string },
  ): Promise<number> {
    const existingDemoTenants = await tx.tenant.findMany({
      where: { isDemo: true, deletedAt: null },
      select: { id: true, name: true },
    });

    const suffixBase = `${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
    for (let i = 0; i < existingDemoTenants.length; i++) {
      const tenant = existingDemoTenants[i]!;
      const archivedName = tenant.name.startsWith('[ARCHIVED]')
        ? tenant.name
        : `[ARCHIVED] ${tenant.name}`.slice(0, 120);
      await tx.tenant.update({
        where: { id: tenant.id },
        data: {
          status: TenantStatus.SUSPENDED,
          deletedAt: now,
          slug: `demo-archived-${suffixBase}-${i}`.slice(0, 64),
          name: archivedName,
        },
      });
    }

    const demoUsers = await tx.user.findMany({
      where: { isDemo: true },
      select: { id: true },
    });
    const demoUserIds = demoUsers.map((u) => u.id);

    if (demoUserIds.length > 0 || existingDemoTenants.length > 0) {
      const demoTenantIds = existingDemoTenants.map((t) => t.id);
      const matchingMemberships = await tx.tenantMembership.findMany({
        where: {
          OR: [
            ...(demoTenantIds.length > 0 ? [{ tenantId: { in: demoTenantIds } }] : []),
            ...(demoUserIds.length > 0 ? [{ userId: { in: demoUserIds } }] : []),
          ],
        },
        select: { id: true },
      });
      const membershipIds = matchingMemberships.map((m) => m.id);
      if (membershipIds.length > 0) {
        await tx.membershipRoleAssignment.deleteMany({
          where: { membershipId: { in: membershipIds } },
        });
        await tx.tenantMembership.deleteMany({
          where: { id: { in: membershipIds } },
        });
      }
    }

    if (demoUserIds.length > 0) {
      await tx.userSession.updateMany({
        where: {
          userId: { in: demoUserIds },
          revokedAt: null,
          ...(options.preserveSessionId ? { id: { not: options.preserveSessionId } } : {}),
        },
        data: {
          revokedAt: now,
          revokedReason: 'DEMO_SANDBOX_RESET',
        },
      });
      await tx.authToken.deleteMany({
        where: { userId: { in: demoUserIds } },
      });
    }

    return existingDemoTenants.length;
  }

  private async ensureGlobalCatalogsInTx(tx: Prisma.TransactionClient): Promise<void> {
    const existingModules = await tx.businessModule.findMany({ select: { key: true } });
    const moduleKeys = new Set(existingModules.map((m) => m.key));
    for (const mod of BASE_BUSINESS_MODULES) {
      if (!moduleKeys.has(mod.key)) {
        await tx.businessModule.upsert({
          where: { key: mod.key },
          update: { isActive: true },
          create: {
            key: mod.key,
            name: mod.name,
            description: mod.description,
            category: mod.category,
            version: mod.version,
            isCore: mod.isCore,
            isActive: mod.isActive,
            dependsOnKeys: mod.dependsOnKeys,
            defaultConfig: mod.defaultConfig as Prisma.InputJsonValue,
          },
        });
      }
    }

    const existingPerms = await tx.permission.findMany({ select: { key: true } });
    const permKeys = new Set(existingPerms.map((p) => p.key));
    for (const perm of PLATFORM_PERMISSIONS_CATALOG) {
      if (!permKeys.has(perm.key)) {
        await tx.permission.upsert({
          where: { key: perm.key },
          update: {},
          create: perm,
        });
      }
    }
  }

  private async upsertDemoUsersInTx(
    tx: Prisma.TransactionClient,
    now: Date,
    preserveUserId?: string,
  ): Promise<DemoUsersBundle> {
    const specs: Array<{
      key: keyof DemoUsersBundle;
      email: string;
      firstName: string;
      lastName: string;
      displayName: string;
      isPlatformOperator: boolean;
    }> = [
      {
        key: 'workspaceAdmin',
        email: DEMO_WORKSPACE_ADMIN_EMAIL,
        firstName: 'Alex',
        lastName: 'Mercer',
        displayName: 'Alex Mercer [DEMO]',
        isPlatformOperator: false,
      },
      {
        key: 'platformAdmin',
        email: DEMO_PLATFORM_ADMIN_EMAIL,
        firstName: 'Elena',
        lastName: 'Vance',
        displayName: 'Elena Vance [DEMO]',
        isPlatformOperator: true,
      },
      {
        key: 'salesManager',
        email: DEMO_SALES_MGR_EMAIL,
        firstName: 'Maya',
        lastName: 'Lin',
        displayName: 'Maya Lin [DEMO]',
        isPlatformOperator: false,
      },
      {
        key: 'salesRep',
        email: DEMO_SALES_REP_EMAIL,
        firstName: 'Daniel',
        lastName: 'Ortiz',
        displayName: 'Daniel Ortiz [DEMO]',
        isPlatformOperator: false,
      },
    ];

    const result = {} as DemoUsersBundle;
    for (const spec of specs) {
      const existing = await tx.user.findUnique({ where: { email: spec.email } });
      if (existing) {
        const shouldBumpVersion = preserveUserId && existing.id !== preserveUserId;
        result[spec.key] = await tx.user.update({
          where: { id: existing.id },
          data: {
            passwordHash: null,
            firstName: spec.firstName,
            lastName: spec.lastName,
            displayName: spec.displayName,
            status: UserStatus.ACTIVE,
            isPlatformOperator: spec.isPlatformOperator,
            isDemo: true,
            emailVerifiedAt: existing.emailVerifiedAt ?? now,
            failedLoginCount: 0,
            lockedUntil: null,
            deletedAt: null,
            ...(shouldBumpVersion ? { tokenVersion: { increment: 1 } } : {}),
          },
        });
      } else {
        result[spec.key] = await tx.user.create({
          data: {
            email: spec.email,
            passwordHash: null,
            firstName: spec.firstName,
            lastName: spec.lastName,
            displayName: spec.displayName,
            locale: 'en-US',
            timezone: 'UTC',
            status: UserStatus.ACTIVE,
            isPlatformOperator: spec.isPlatformOperator,
            isDemo: true,
            emailVerifiedAt: now,
          },
        });
      }
    }

    return result;
  }

  private async createDemoOrganizationInTx(
    tx: Prisma.TransactionClient,
    users: DemoUsersBundle,
    now: Date,
  ): Promise<DemoOrgBundle> {
    const tenant = await tx.tenant.create({
      data: {
        name: '[DEMO] Meridian Commerce Group',
        slug: DEMO_TENANT_SLUG,
        plan: SubscriptionPlan.ENTERPRISE,
        status: TenantStatus.ACTIVE,
        defaultLocale: 'en-US',
        defaultTimezone: 'UTC',
        defaultCurrency: 'USD',
        isDemo: true,
        metadata: {
          demoSandbox: true,
          seededAt: now.toISOString(),
        },
      },
    });

    const [companyHq, companyTravel] = await Promise.all([
      tx.company.create({
        data: {
          tenantId: tenant.id,
          code: 'DEMO-HQ',
          legalName: '[DEMO] Meridian Commerce & Distribution Ltd',
          displayName: '[DEMO] Meridian Commerce HQ',
          taxId: 'DEMO-US-90412',
          baseCurrency: 'USD',
          countryCode: 'US',
          timezone: 'UTC',
          status: CompanyStatus.ACTIVE,
        },
      }),
      tx.company.create({
        data: {
          tenantId: tenant.id,
          code: 'DEMO-TRV',
          legalName: '[DEMO] Meridian Holiday & Visa Services Ltd',
          displayName: '[DEMO] Meridian Travel & Tours',
          taxId: 'DEMO-TRV-44108',
          baseCurrency: 'USD',
          countryCode: 'US',
          timezone: 'UTC',
          status: CompanyStatus.ACTIVE,
        },
      }),
    ]);

    const [branchHq, branchRetail, branchWh, branchTravel] = await Promise.all([
      tx.branch.create({
        data: {
          tenantId: tenant.id,
          companyId: companyHq.id,
          code: 'HQ-01',
          name: '[DEMO] Manhattan Flagship HQ',
          type: BranchType.HEADQUARTERS,
          status: BranchStatus.ACTIVE,
          isHeadquarters: true,
          city: 'New York',
          countryCode: 'US',
        },
      }),
      tx.branch.create({
        data: {
          tenantId: tenant.id,
          companyId: companyHq.id,
          code: 'RET-01',
          name: '[DEMO] SoHo Retail Flagship',
          type: BranchType.RETAIL_STORE,
          status: BranchStatus.ACTIVE,
          city: 'New York',
          countryCode: 'US',
        },
      }),
      tx.branch.create({
        data: {
          tenantId: tenant.id,
          companyId: companyHq.id,
          code: 'WH-WEST',
          name: '[DEMO] New Jersey Fulfillment Hub',
          type: BranchType.WAREHOUSE,
          status: BranchStatus.ACTIVE,
          city: 'Newark',
          countryCode: 'US',
        },
      }),
      tx.branch.create({
        data: {
          tenantId: tenant.id,
          companyId: companyTravel.id,
          code: 'TRV-01',
          name: '[DEMO] Midtown Travel & Visa Desk',
          type: BranchType.TRAVEL_DESK,
          status: BranchStatus.ACTIVE,
          isHeadquarters: true,
          city: 'New York',
          countryCode: 'US',
        },
      }),
    ]);

    const allModules = await tx.businessModule.findMany({ select: { id: true, key: true } });
    if (allModules.length > 0) {
      await tx.tenantModule.createMany({
        data: allModules.map((mod) => ({
          tenantId: tenant.id,
          moduleId: mod.id,
          status: ModuleInstallStatus.ENABLED,
          enabledAt: now,
          config: { demoEnabled: true },
        })),
        skipDuplicates: true,
      });

      const companyOverrideKeys = new Set<string>([
        BUSINESS_MODULE_KEYS.RETAIL_POS,
        BUSINESS_MODULE_KEYS.TRAVEL_OPERATIONS,
      ]);
      const companyOverrides = allModules
        .filter((m) => companyOverrideKeys.has(m.key))
        .flatMap((mod) => [
          {
            tenantId: tenant.id,
            companyId: companyHq.id,
            moduleId: mod.id,
            isEnabled: true,
            configOverride: {},
          },
          {
            tenantId: tenant.id,
            companyId: companyTravel.id,
            moduleId: mod.id,
            isEnabled: true,
            configOverride: {},
          },
        ]);
      if (companyOverrides.length > 0) {
        await tx.companyModule.createMany({ data: companyOverrides, skipDuplicates: true });
      }
    }

    const perms = await tx.permission.findMany({ select: { id: true, key: true } });
    const permMap = new Map(perms.map((p) => [p.key, p.id]));
    const roleIdsByKey = new Map<string, string>();
    const rolePermissionRows: Array<{ tenantId: string; roleId: string; permissionId: string }> = [];

    for (const roleDef of SYSTEM_ROLE_DEFINITIONS) {
      const role = await tx.role.create({
        data: {
          tenantId: tenant.id,
          key: roleDef.key,
          name: roleDef.name,
          description: roleDef.description,
          isSystem: true,
          rank: roleDef.rank,
        },
      });
      roleIdsByKey.set(roleDef.key, role.id);
      for (const permKey of roleDef.permissions) {
        const permId = permMap.get(permKey);
        if (permId) {
          rolePermissionRows.push({
            tenantId: tenant.id,
            roleId: role.id,
            permissionId: permId,
          });
        }
      }
    }
    if (rolePermissionRows.length > 0) {
      await tx.rolePermission.createMany({ data: rolePermissionRows, skipDuplicates: true });
    }

    const memberAssignments: Array<{ userId: string; roleKey: string; isOwner: boolean }> = [
      { userId: users.workspaceAdmin.id, roleKey: 'OWNER', isOwner: true },
      { userId: users.salesManager.id, roleKey: 'MANAGER', isOwner: false },
      { userId: users.salesRep.id, roleKey: 'SALES_REP', isOwner: false },
    ];
    for (const entry of memberAssignments) {
      const membership = await tx.tenantMembership.create({
        data: {
          tenantId: tenant.id,
          userId: entry.userId,
          defaultCompanyId: companyHq.id,
          defaultBranchId: branchHq.id,
          status: MembershipStatus.ACTIVE,
          isOwner: entry.isOwner,
        },
      });
      const roleId = roleIdsByKey.get(entry.roleKey);
      if (roleId) {
        await tx.membershipRoleAssignment.create({
          data: {
            tenantId: tenant.id,
            membershipId: membership.id,
            roleId,
            scopeType: ScopeType.TENANT,
          },
        });
      }
    }

    return {
      tenantId: tenant.id,
      tenantName: tenant.name,
      companyHqId: companyHq.id,
      companyTravelId: companyTravel.id,
      branchHqId: branchHq.id,
      branchRetailId: branchRetail.id,
      branchWhId: branchWh.id,
      branchTravelId: branchTravel.id,
    };
  }

  private async seedCrmAndInventoryInTx(
    tx: Prisma.TransactionClient,
    org: DemoOrgBundle,
    users: DemoUsersBundle,
    now: Date,
  ) {
    const crmDefaults = this.resolveOptionalService(CrmDefaultsService);
    let pipelineId = '';
    let stages: Array<{ id: string; key: string; stageType: CrmStageType }> = [];

    if (crmDefaults) {
      const defaults = await crmDefaults.ensureTenantDefaults(tx, org.tenantId);
      pipelineId = defaults.defaultPipeline.id;
      stages = defaults.defaultPipeline.stages;
    } else {
      const pipeline = await tx.crmPipeline.create({
        data: {
          tenantId: org.tenantId,
          key: 'STANDARD_SALES',
          name: 'Standard Sales Pipeline',
          vertical: 'GENERAL',
          isDefault: true,
          isActive: true,
        },
      });
      pipelineId = pipeline.id;
      const fallbackStages = [
        { key: 'NEW', name: 'New Lead', stageType: CrmStageType.OPEN, sortOrder: 1, probability: 10 },
        { key: 'QUALIFIED', name: 'Qualified', stageType: CrmStageType.QUALIFIED, sortOrder: 2, probability: 50 },
        { key: 'PROPOSAL', name: 'Proposal Sent', stageType: CrmStageType.QUALIFIED, sortOrder: 3, probability: 75 },
        { key: 'WON', name: 'Converted / Won', stageType: CrmStageType.WON, sortOrder: 4, probability: 100 },
      ];
      for (const s of fallbackStages) {
        const created = await tx.crmPipelineStage.create({
          data: {
            tenantId: org.tenantId,
            pipelineId,
            ...s,
            color: '#0f766e',
          },
        });
        stages.push(created);
      }
    }

    const stageByKey = new Map(stages.map((s) => [s.key, s.id]));
    const firstStageId = stages[0]!.id;
    const qualifiedStageId = stageByKey.get('QUALIFIED') ?? firstStageId;
    const proposalStageId = stageByKey.get('PROPOSAL') ?? qualifiedStageId;
    const wonStageId = stageByKey.get('WON') ?? stages[stages.length - 1]!.id;

    const webSource = await tx.crmLeadSource.findFirst({
      where: { tenantId: org.tenantId },
      select: { id: true },
    });

    const [vipSegment, retailSegment] = await Promise.all([
      tx.crmSegment.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          key: 'DEMO-ENTERPRISE-VIP',
          name: '[DEMO] Enterprise B2B VIP',
          description: 'Priority wholesale & multi-branch enterprise buyers',
          color: '#4f46e5',
        },
      }),
      tx.crmSegment.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          key: 'DEMO-RETAIL-MEMBERS',
          name: '[DEMO] Retail & Loyalty Members',
          description: 'Walk-in and online repeat customers',
          color: '#0f766e',
        },
      }),
    ]);

    const customers = await Promise.all([
      tx.crmParty.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'CUST-DEMO-01',
          partyType: CrmPartyType.CUSTOMER,
          kind: CrmPartyKind.ORGANIZATION,
          name: '[DEMO] Horizon Retail Group',
          legalName: '[DEMO] Horizon Retail Group LLC',
          email: 'procurement@horizon-demo.invalid',
          normalizedEmail: normalizeEmail('procurement@horizon-demo.invalid'),
          phone: '+1-212-555-0141',
          normalizedPhone: normalizePhone('+1-212-555-0141'),
          industry: 'Multi-Store Retail',
          creditLimit: 50000,
          paymentTermsDays: 30,
          ownerUserId: users.workspaceAdmin.id,
          status: CrmPartyStatus.ACTIVE,
          addressLine1: '350 Hudson St, Suite 400',
          city: 'New York',
          countryCode: 'US',
          tags: ['demo', 'vip', 'wholesale'],
        },
      }),
      tx.crmParty.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'CUST-DEMO-02',
          partyType: CrmPartyType.CUSTOMER,
          kind: CrmPartyKind.ORGANIZATION,
          name: '[DEMO] Crestline Hospitality Co',
          legalName: '[DEMO] Crestline Hospitality Co.',
          email: 'ap@crestline-demo.invalid',
          normalizedEmail: normalizeEmail('ap@crestline-demo.invalid'),
          phone: '+1-415-555-0188',
          normalizedPhone: normalizePhone('+1-415-555-0188'),
          industry: 'Hospitality & Travel',
          creditLimit: 35000,
          paymentTermsDays: 15,
          ownerUserId: users.salesManager.id,
          status: CrmPartyStatus.ACTIVE,
          addressLine1: '780 Market St',
          city: 'San Francisco',
          countryCode: 'US',
          tags: ['demo', 'hospitality'],
        },
      }),
      tx.crmParty.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchRetailId,
          code: 'CUST-DEMO-03',
          partyType: CrmPartyType.CUSTOMER,
          kind: CrmPartyKind.INDIVIDUAL,
          name: '[DEMO] Nadia Rahman',
          email: 'nadia.rahman@demo-customer.invalid',
          normalizedEmail: normalizeEmail('nadia.rahman@demo-customer.invalid'),
          phone: '+1-646-555-0193',
          normalizedPhone: normalizePhone('+1-646-555-0193'),
          creditLimit: 5000,
          paymentTermsDays: 0,
          ownerUserId: users.salesRep.id,
          status: CrmPartyStatus.ACTIVE,
          city: 'Brooklyn',
          countryCode: 'US',
          tags: ['demo', 'loyalty'],
        },
      }),
    ]);

    const suppliers = await Promise.all([
      tx.crmParty.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'SUP-DEMO-01',
          partyType: CrmPartyType.SUPPLIER,
          kind: CrmPartyKind.ORGANIZATION,
          name: '[DEMO] Apex Hardware Distributors',
          legalName: '[DEMO] Apex Hardware Distributors Inc.',
          email: 'orders@apex-supplier-demo.invalid',
          normalizedEmail: normalizeEmail('orders@apex-supplier-demo.invalid'),
          phone: '+1-312-555-0174',
          normalizedPhone: normalizePhone('+1-312-555-0174'),
          industry: 'Wholesale Distribution',
          paymentTermsDays: 30,
          ownerUserId: users.workspaceAdmin.id,
          status: CrmPartyStatus.ACTIVE,
          city: 'Chicago',
          countryCode: 'US',
          tags: ['demo', 'supplier'],
        },
      }),
      tx.crmParty.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'SUP-DEMO-02',
          partyType: CrmPartyType.SUPPLIER,
          kind: CrmPartyKind.ORGANIZATION,
          name: '[DEMO] Atlas Cloud & Air Consolidation',
          email: 'settlements@atlas-demo.invalid',
          normalizedEmail: normalizeEmail('settlements@atlas-demo.invalid'),
          phone: '+1-305-555-0122',
          normalizedPhone: normalizePhone('+1-305-555-0122'),
          paymentTermsDays: 15,
          ownerUserId: users.salesManager.id,
          status: CrmPartyStatus.ACTIVE,
          city: 'Miami',
          countryCode: 'US',
          tags: ['demo', 'travel-supplier'],
        },
      }),
    ]);

    await tx.crmPartySegment.createMany({
      data: [
        { tenantId: org.tenantId, partyId: customers[0]!.id, segmentId: vipSegment.id },
        { tenantId: org.tenantId, partyId: customers[1]!.id, segmentId: vipSegment.id },
        { tenantId: org.tenantId, partyId: customers[2]!.id, segmentId: retailSegment.id },
      ],
      skipDuplicates: true,
    });

    const leads = await Promise.all([
      tx.crmLead.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'LEAD-DEMO-01',
          title: '[DEMO] Q4 Terminal Rollout — Horizon',
          fullName: 'Marcus Vance [DEMO]',
          companyName: '[DEMO] Horizon Retail Group',
          email: 'mvance@horizon-demo.invalid',
          normalizedEmail: normalizeEmail('mvance@horizon-demo.invalid'),
          sourceId: webSource?.id ?? null,
          pipelineId,
          stageId: wonStageId,
          ownerUserId: users.workspaceAdmin.id,
          status: CrmLeadStatus.CONVERTED,
          qualificationScore: 95,
          expectedValue: 18500,
          convertedPartyId: customers[0]!.id,
          convertedAt: new Date(now.getTime() - 10 * 86400_000),
          convertedByUserId: users.workspaceAdmin.id,
        },
      }),
      tx.crmLead.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'LEAD-DEMO-02',
          title: '[DEMO] Multi-Branch POS Refresh',
          fullName: 'Claire Bennett [DEMO]',
          companyName: '[DEMO] Beacon Pharmacy Network',
          email: 'cbennett@beacon-demo.invalid',
          normalizedEmail: normalizeEmail('cbennett@beacon-demo.invalid'),
          sourceId: webSource?.id ?? null,
          pipelineId,
          stageId: proposalStageId,
          ownerUserId: users.salesManager.id,
          status: CrmLeadStatus.QUALIFIED,
          qualificationScore: 82,
          expectedValue: 24000,
          expectedCloseDate: new Date(now.getTime() + 14 * 86400_000),
          nextFollowUpAt: new Date(now.getTime() + 2 * 86400_000),
        },
      }),
      tx.crmLead.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          code: 'LEAD-DEMO-03',
          title: '[DEMO] Corporate Retreats & Visa Desk',
          fullName: 'Tariq Hassan [DEMO]',
          companyName: '[DEMO] Crestline Hospitality Co',
          email: 'thassan@crestline-demo.invalid',
          normalizedEmail: normalizeEmail('thassan@crestline-demo.invalid'),
          sourceId: webSource?.id ?? null,
          pipelineId,
          stageId: qualifiedStageId,
          ownerUserId: users.salesRep.id,
          status: CrmLeadStatus.QUALIFIED,
          qualificationScore: 70,
          expectedValue: 14200,
          expectedCloseDate: new Date(now.getTime() + 21 * 86400_000),
        },
      }),
      tx.crmLead.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchRetailId,
          code: 'LEAD-DEMO-04',
          title: '[DEMO] Inbound Barcode Hardware Demo',
          fullName: 'Sophia Kim [DEMO]',
          companyName: '[DEMO] Metro Goods NYC',
          email: 'skim@metrogoods-demo.invalid',
          normalizedEmail: normalizeEmail('skim@metrogoods-demo.invalid'),
          sourceId: webSource?.id ?? null,
          pipelineId,
          stageId: firstStageId,
          ownerUserId: users.salesRep.id,
          status: CrmLeadStatus.NEW,
          qualificationScore: 55,
          expectedValue: 6800,
          nextFollowUpAt: new Date(now.getTime() + 86400_000),
        },
      }),
    ]);

    await Promise.all([
      tx.crmActivity.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          leadId: leads[1]!.id,
          activityType: CrmActivityType.MEETING,
          subject: '[DEMO] Pricing & deployment walkthrough with Beacon Pharmacy',
          body: 'Reviewed 12-store POS hardware bundle and inventory sync SLAs.',
          createdByUserId: users.salesManager.id,
          occurredAt: new Date(now.getTime() - 86400_000),
        },
      }),
      tx.crmTask.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          leadId: leads[1]!.id,
          partyId: customers[0]!.id,
          title: '[DEMO] Send revised annual maintenance schedule',
          description: 'Prepare multi-branch SLA addendum ahead of final signature.',
          priority: CrmTaskPriority.HIGH,
          status: CrmTaskStatus.PENDING,
          dueAt: new Date(now.getTime() + 3 * 86400_000),
          assignedToUserId: users.workspaceAdmin.id,
          createdByUserId: users.salesManager.id,
        },
      }),
    ]);

    const [catHardware, catSoftware, catTravel] = await Promise.all([
      tx.productCategory.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          code: 'DEMO-POS-HW',
          name: '[DEMO] POS & Store Hardware',
        },
      }),
      tx.productCategory.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          code: 'DEMO-SAAS',
          name: '[DEMO] Managed Software & Support',
        },
      }),
      tx.productCategory.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          code: 'DEMO-TRV-SVC',
          name: '[DEMO] Travel & Concierge Services',
        },
      }),
    ]);

    const brandMeridian = await tx.productBrand.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        code: 'DEMO-MERIDIAN',
        name: '[DEMO] Meridian Gear',
      },
    });

    const standardTax = await tx.taxRate.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        code: 'DEMO-VAT-8',
        name: '[DEMO] Standard Sales Tax (8%)',
        ratePercent: 8,
        isInclusive: false,
      },
    });

    const products = await Promise.all([
      tx.product.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          categoryId: catHardware.id,
          brandId: brandMeridian.id,
          taxRateId: standardTax.id,
          sku: 'DEMO-POS-PRO',
          barcode: '890100000101',
          name: '[DEMO] Meridian Dual-Screen POS Terminal',
          description: 'All-in-one capacitive retail checkout station with NFC reader',
          itemType: ProductItemType.STOCKED_GOOD,
          unitOfMeasure: 'PCS',
          trackInventory: true,
          costPrice: 520,
          sellingPrice: 890,
          reorderLevel: 10,
          reorderQuantity: 20,
          currency: 'USD',
        },
      }),
      tx.product.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          categoryId: catHardware.id,
          brandId: brandMeridian.id,
          taxRateId: standardTax.id,
          sku: 'DEMO-PRN-02',
          barcode: '890100000102',
          name: '[DEMO] High-Speed Thermal Receipt Printer',
          description: 'USB/Ethernet 80mm autocutter receipt printer',
          itemType: ProductItemType.STOCKED_GOOD,
          unitOfMeasure: 'PCS',
          trackInventory: true,
          costPrice: 110,
          sellingPrice: 220,
          reorderLevel: 12,
          reorderQuantity: 25,
          currency: 'USD',
        },
      }),
      tx.product.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          categoryId: catHardware.id,
          brandId: brandMeridian.id,
          taxRateId: standardTax.id,
          sku: 'DEMO-SCN-03',
          barcode: '890100000103',
          name: '[DEMO] Wireless 2D Barcode Scanner',
          description: 'Long-range Bluetooth 2D/QR warehouse scanner (low stock demo item)',
          itemType: ProductItemType.STOCKED_GOOD,
          unitOfMeasure: 'PCS',
          trackInventory: true,
          costPrice: 65,
          sellingPrice: 145,
          reorderLevel: 15,
          reorderQuantity: 30,
          currency: 'USD',
        },
      }),
      tx.product.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          categoryId: catSoftware.id,
          taxRateId: standardTax.id,
          sku: 'DEMO-IMP-SVC',
          name: '[DEMO] Store Onboarding & ERP Configuration',
          description: 'Fixed-scope implementation and staff training package',
          itemType: ProductItemType.SERVICE,
          unitOfMeasure: 'PKG',
          trackInventory: false,
          costPrice: 350,
          sellingPrice: 1200,
          currency: 'USD',
        },
      }),
      tx.product.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          categoryId: catTravel.id,
          taxRateId: standardTax.id,
          sku: 'DEMO-TRV-CORP',
          name: '[DEMO] Executive Travel Concierge Retainer',
          description: 'Dedicated itinerary & visa management retainer',
          itemType: ProductItemType.SERVICE,
          unitOfMeasure: 'MO',
          trackInventory: false,
          costPrice: 150,
          sellingPrice: 450,
          currency: 'USD',
        },
      }),
    ]);

    const defaultPriceList = await tx.priceList.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        code: 'DEMO-STD-USD',
        name: '[DEMO] Standard Retail & B2B Price List',
        currency: 'USD',
        isDefault: true,
      },
    });

    await tx.priceListItem.createMany({
      data: products.map((p) => ({
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        priceListId: defaultPriceList.id,
        productId: p.id,
        unitPrice: p.sellingPrice,
      })),
      skipDuplicates: true,
    });

    const warehouses = await Promise.all([
      tx.warehouse.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchWhId,
          code: 'DEMO-WH-01',
          name: '[DEMO] Newark Main Fulfillment Center',
          city: 'Newark',
          isDefault: true,
        },
      }),
      tx.warehouse.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchRetailId,
          code: 'DEMO-STR-01',
          name: '[DEMO] SoHo Store Backroom',
          city: 'New York',
          isDefault: false,
        },
      }),
    ]);

    const mainWh = warehouses[0]!;
    const storeWh = warehouses[1]!;

    await Promise.all([
      tx.stockBalance.createMany({
        data: [
          {
            tenantId: org.tenantId,
            companyId: org.companyHqId,
            warehouseId: mainWh.id,
            productId: products[0]!.id,
            quantityOnHand: 42,
            quantityReserved: 4,
            quantityIncoming: 15,
            averageCost: 520,
            lastMovementAt: now,
          },
          {
            tenantId: org.tenantId,
            companyId: org.companyHqId,
            warehouseId: mainWh.id,
            productId: products[1]!.id,
            quantityOnHand: 36,
            quantityReserved: 2,
            quantityIncoming: 0,
            averageCost: 110,
            lastMovementAt: now,
          },
          {
            tenantId: org.tenantId,
            companyId: org.companyHqId,
            warehouseId: mainWh.id,
            productId: products[2]!.id,
            quantityOnHand: 6,
            quantityReserved: 1,
            quantityIncoming: 20,
            averageCost: 65,
            lastMovementAt: now,
          },
          {
            tenantId: org.tenantId,
            companyId: org.companyHqId,
            warehouseId: storeWh.id,
            productId: products[0]!.id,
            quantityOnHand: 8,
            quantityReserved: 0,
            quantityIncoming: 0,
            averageCost: 520,
            lastMovementAt: now,
          },
        ],
        skipDuplicates: true,
      }),
      tx.stockMovement.createMany({
        data: [
          {
            tenantId: org.tenantId,
            companyId: org.companyHqId,
            branchId: org.branchWhId,
            warehouseId: mainWh.id,
            productId: products[0]!.id,
            movementType: StockMovementType.OPENING_STOCK,
            quantityDelta: 42,
            beforeOnHand: 0,
            afterOnHand: 42,
            unitCost: 520,
            totalCost: 21840,
            referenceType: 'DEMO_OPENING_STOCK',
            referenceId: 'DEMO-OPEN-01',
            idempotencyKey: 'DEMO-MOV-01',
            notes: '[DEMO] Initial stocked POS terminals',
            performedByUserId: users.workspaceAdmin.id,
          },
          {
            tenantId: org.tenantId,
            companyId: org.companyHqId,
            branchId: org.branchWhId,
            warehouseId: mainWh.id,
            productId: products[2]!.id,
            movementType: StockMovementType.OPENING_STOCK,
            quantityDelta: 6,
            beforeOnHand: 0,
            afterOnHand: 6,
            unitCost: 65,
            totalCost: 390,
            referenceType: 'DEMO_OPENING_STOCK',
            referenceId: 'DEMO-OPEN-02',
            idempotencyKey: 'DEMO-MOV-02',
            notes: '[DEMO] Scanner stock below reorder threshold',
            performedByUserId: users.workspaceAdmin.id,
          },
        ],
        skipDuplicates: true,
      }),
      tx.lowStockAlert.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchWhId,
          warehouseId: mainWh.id,
          productId: products[2]!.id,
          currentAvailable: 5,
          reorderLevel: 15,
          status: LowStockAlertStatus.OPEN,
        },
      }),
    ]);

    return {
      customers,
      suppliers,
      leads,
      products,
      warehouses,
      defaultPriceListId: defaultPriceList.id,
      standardTaxId: standardTax.id,
    };
  }

  private async bootstrapCompanyAccountingFallbackInTx(
    tx: Prisma.TransactionClient,
    tenantId: string,
    companyId: string,
    userId: string,
    now: Date,
  ) {
    const accountsSeed: Array<{
      code: string;
      name: string;
      accountType: AccountType;
      accountSubType: AccountSubType;
      normalBalance: NormalBalance;
      cashFlowCategory: CashFlowCategory;
    }> = [
      { code: '1000', name: 'Cash on Hand', accountType: AccountType.ASSET, accountSubType: AccountSubType.CASH, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.CASH_EQUIVALENT },
      { code: '1010', name: 'Operating Bank Account', accountType: AccountType.ASSET, accountSubType: AccountSubType.BANK, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.CASH_EQUIVALENT },
      { code: '1100', name: 'Accounts Receivable', accountType: AccountType.ASSET, accountSubType: AccountSubType.ACCOUNTS_RECEIVABLE, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '1200', name: 'Inventory Asset', accountType: AccountType.ASSET, accountSubType: AccountSubType.INVENTORY_ASSET, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '1250', name: 'Input Tax Recoverable', accountType: AccountType.ASSET, accountSubType: AccountSubType.INPUT_TAX_ASSET, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '2000', name: 'Accounts Payable', accountType: AccountType.LIABILITY, accountSubType: AccountSubType.ACCOUNTS_PAYABLE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '2100', name: 'Output Tax Payable', accountType: AccountType.LIABILITY, accountSubType: AccountSubType.TAX_PAYABLE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '3000', name: 'Owner Capital', accountType: AccountType.EQUITY, accountSubType: AccountSubType.OWNER_EQUITY, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.FINANCING },
      { code: '4000', name: 'Sales Revenue', accountType: AccountType.REVENUE, accountSubType: AccountSubType.OPERATING_REVENUE, normalBalance: NormalBalance.CREDIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '5000', name: 'Cost of Goods Sold', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.COGS, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
      { code: '6000', name: 'Operating Expenses', accountType: AccountType.EXPENSE, accountSubType: AccountSubType.OPERATING_EXPENSE, normalBalance: NormalBalance.DEBIT, cashFlowCategory: CashFlowCategory.OPERATING },
    ];

    for (const acc of accountsSeed) {
      await tx.account.create({
        data: {
          tenantId,
          companyId,
          code: acc.code,
          name: acc.name,
          accountType: acc.accountType,
          accountSubType: acc.accountSubType,
          normalBalance: acc.normalBalance,
          cashFlowCategory: acc.cashFlowCategory,
          currency: 'USD',
          isSystem: true,
          allowDirectPosting: true,
        },
      });
    }

    const year = now.getUTCFullYear();
    const fy = await tx.fiscalYear.create({
      data: {
        tenantId,
        companyId,
        code: `FY-${year}`,
        name: `Fiscal Year ${year}`,
        startDate: new Date(Date.UTC(year, 0, 1)),
        endDate: new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999)),
      },
    });

    await tx.fiscalPeriod.create({
      data: {
        tenantId,
        companyId,
        fiscalYearId: fy.id,
        periodNumber: now.getUTCMonth() + 1,
        code: `${year}-P${String(now.getUTCMonth() + 1).padStart(2, '0')}`,
        name: `Period ${now.getUTCMonth() + 1}`,
        startDate: new Date(Date.UTC(year, now.getUTCMonth(), 1)),
        endDate: new Date(Date.UTC(year, now.getUTCMonth() + 1, 0, 23, 59, 59, 999)),
        status: FiscalPeriodStatus.OPEN,
      },
    });

    const bankAcc = await tx.account.findFirst({
      where: { companyId, code: '1010' },
      select: { id: true },
    });
    if (!bankAcc) {
      throw new Error(`Bank GL account 1010 missing for company ${companyId}`);
    }

    await tx.bankAccount.create({
      data: {
        tenantId,
        companyId,
        glAccountId: bankAcc.id,
        code: 'BANK-MAIN',
        name: '[DEMO] Meridian Operating Bank',
        bankName: 'Primary Settlement Bank',
        accountNumberLast4: '0001',
        currency: 'USD',
        isDefault: true,
        isActive: true,
      },
    });

    void userId;
  }

  private async createBalancedPostedJournalInTx(
    tx: Prisma.TransactionClient,
    accountingLedger: AccountingLedgerService | null,
    params: {
      tenantId: string;
      companyId: string;
      branchId?: string;
      entryDate: Date;
      entryNumber: string;
      sourceType: JournalSourceType;
      sourceId?: string;
      referenceNumber?: string;
      description: string;
      userId: string;
      idempotencyKey: string;
      lines: Array<{
        accountId: string;
        debitAmount: number;
        creditAmount: number;
        description: string;
        partyId?: string;
      }>;
    },
  ) {
    if (accountingLedger) {
      return accountingLedger.createAndPostJournalInTx(tx, {
        tenantId: params.tenantId,
        companyId: params.companyId,
        branchId: params.branchId,
        entryDate: params.entryDate,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        referenceNumber: params.referenceNumber,
        description: params.description,
        currency: 'USD',
        exchangeRate: 1,
        requiresApproval: false,
        postImmediately: true,
        idempotencyKey: params.idempotencyKey,
        createdByUserId: params.userId,
        lines: params.lines,
      });
    }

    const fiscalPeriod = await tx.fiscalPeriod.findFirst({
      where: {
        companyId: params.companyId,
        startDate: { lte: params.entryDate },
        endDate: { gte: params.entryDate },
      },
      select: { id: true },
    });
    if (!fiscalPeriod) {
      throw new Error(`Open fiscal period missing for company ${params.companyId}`);
    }

    const totalDebit = params.lines.reduce((s, l) => s + l.debitAmount, 0);
    const totalCredit = params.lines.reduce((s, l) => s + l.creditAmount, 0);

    const createdEntry = await tx.journalEntry.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId,
        branchId: params.branchId,
        fiscalPeriodId: fiscalPeriod.id,
        entryNumber: params.entryNumber,
        entryDate: params.entryDate,
        postingDate: params.entryDate,
        sourceType: params.sourceType,
        sourceId: params.sourceId,
        referenceNumber: params.referenceNumber,
        description: params.description,
        currency: 'USD',
        exchangeRate: 1,
        totalDebit,
        totalCredit,
        baseTotalDebit: totalDebit,
        baseTotalCredit: totalCredit,
        status: JournalEntryStatus.POSTED,
        postedAt: params.entryDate,
        postedByUserId: params.userId,
        createdByUserId: params.userId,
        idempotencyKey: params.idempotencyKey,
      },
    });

    const createdLines = [];
    for (let index = 0; index < params.lines.length; index++) {
      const line = params.lines[index]!;
      const savedLine = await tx.journalLine.create({
        data: {
          companyId: params.companyId,
          journalEntryId: createdEntry.id,
          lineNumber: index + 1,
          accountId: line.accountId,
          partyId: line.partyId,
          description: line.description,
          currency: 'USD',
          exchangeRate: 1,
          debitAmount: line.debitAmount,
          creditAmount: line.creditAmount,
          baseDebitAmount: line.debitAmount,
          baseCreditAmount: line.creditAmount,
        },
      });
      createdLines.push(savedLine);
    }

    const entry = { ...createdEntry, lines: createdLines, fiscalPeriod };

    for (const line of entry.lines) {
      await tx.generalLedgerEntry.create({
        data: {
          tenantId: entry.tenantId,
          companyId: entry.companyId,
          branchId: entry.branchId,
          fiscalPeriodId: entry.fiscalPeriodId,
          journalEntryId: entry.id,
          journalLineId: line.id,
          accountId: line.accountId,
          partyId: line.partyId,
          entryNumber: entry.entryNumber,
          postingDate: entry.postingDate ?? entry.entryDate,
          sourceType: entry.sourceType,
          sourceId: entry.sourceId,
          currency: 'USD',
          exchangeRate: 1,
          debitAmount: Number(line.debitAmount),
          creditAmount: Number(line.creditAmount),
          baseDebitAmount: Number(line.baseDebitAmount),
          baseCreditAmount: Number(line.baseCreditAmount),
          signedBaseAmount: Number(line.baseDebitAmount) - Number(line.baseCreditAmount),
          description: line.description,
        },
      });
    }

    return { entry, committedEvents: [] };
  }

  private async seedAccountingAndProcurementInTx(
    tx: Prisma.TransactionClient,
    org: DemoOrgBundle,
    users: DemoUsersBundle,
    customers: Array<{ id: string }>,
    suppliers: Array<{ id: string }>,
    products: Array<{ id: string; costPrice: Prisma.Decimal }>,
    warehouses: Array<{ id: string }>,
    now: Date,
  ) {
    const accountingLedger = this.resolveOptionalService(AccountingLedgerService);
    const fiscalYear = now.getUTCFullYear();

    if (accountingLedger) {
      await accountingLedger.bootstrapCompanyCoaAndRulesInTx(tx, {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        userId: users.workspaceAdmin.id,
        fiscalYear,
      });
      await accountingLedger.bootstrapCompanyCoaAndRulesInTx(tx, {
        tenantId: org.tenantId,
        companyId: org.companyTravelId,
        userId: users.workspaceAdmin.id,
        fiscalYear,
      });
    } else {
      await this.bootstrapCompanyAccountingFallbackInTx(
        tx,
        org.tenantId,
        org.companyHqId,
        users.workspaceAdmin.id,
        now,
      );
      await this.bootstrapCompanyAccountingFallbackInTx(
        tx,
        org.tenantId,
        org.companyTravelId,
        users.workspaceAdmin.id,
        now,
      );
    }

    const [accounts, bankAccount] = await Promise.all([
      tx.account.findMany({ where: { companyId: org.companyHqId } }),
      tx.bankAccount.findFirst({
        where: { companyId: org.companyHqId },
        select: { id: true },
      }),
    ]);
    if (!bankAccount) {
      throw new Error(`Demo bank account missing for company ${org.companyHqId}`);
    }
    const accountByCode = new Map(accounts.map((a) => [a.code, a.id]));

    const openingJournal = await this.createBalancedPostedJournalInTx(tx, accountingLedger, {
      tenantId: org.tenantId,
      companyId: org.companyHqId,
      branchId: org.branchHqId,
      entryDate: new Date(now.getTime() - 15 * 86400_000),
      entryNumber: 'JE-DEMO-OPEN-01',
      sourceType: JournalSourceType.MANUAL,
      referenceNumber: 'DEMO-OPEN-01',
      description: '[DEMO] Opening Operating Bank & Inventory Capitalization',
      userId: users.workspaceAdmin.id,
      idempotencyKey: 'DEMO-JE-OPEN-01',
      lines: [
        {
          accountId: accountByCode.get('1010')!,
          debitAmount: 65000,
          creditAmount: 0,
          description: '[DEMO] Opening Operating Bank Balance',
        },
        {
          accountId: accountByCode.get('1200')!,
          debitAmount: 30350,
          creditAmount: 0,
          description: '[DEMO] Initial Inventory Asset Valuation',
        },
        {
          accountId: accountByCode.get('3000')!,
          debitAmount: 0,
          creditAmount: 95350,
          description: '[DEMO] Owner Capital Contribution',
        },
      ],
    });

    const mainWh = warehouses[0]!;
    const supplier = suppliers[0]!;

    const pr = await tx.purchaseRequest.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchWhId,
        warehouseId: mainWh.id,
        preferredSupplierId: supplier.id,
        requestNumber: 'PR-DEMO-001',
        status: PurchaseRequestStatus.CONVERTED,
        neededByDate: new Date(now.getTime() + 7 * 86400_000),
        notes: '[DEMO] Replenishment request for 2D barcode scanners and receipt printers',
        requestedByUserId: users.salesManager.id,
        approvedByUserId: users.workspaceAdmin.id,
        approvedAt: new Date(now.getTime() - 9 * 86400_000),
      },
    });
    await tx.purchaseRequestItem.create({
      data: {
        companyId: org.companyHqId,
        purchaseRequestId: pr.id,
        productId: products[2]!.id,
        requestedQuantity: 20,
        estimatedUnitCost: 65,
        notes: 'Restock below reorder threshold',
      },
    });

    const po = await tx.purchaseOrder.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchWhId,
        warehouseId: mainWh.id,
        supplierId: supplier.id,
        purchaseRequestId: pr.id,
        poNumber: 'PO-DEMO-001',
        status: PurchaseOrderStatus.PARTIALLY_RECEIVED,
        currency: 'USD',
        expectedDeliveryDate: new Date(now.getTime() + 4 * 86400_000),
        subtotal: 2600,
        taxTotal: 208,
        grandTotal: 2808,
        notes: '[DEMO] Partial stock replenishment in transit from Apex Hardware',
        createdByUserId: users.workspaceAdmin.id,
        approvedByUserId: users.workspaceAdmin.id,
        approvedAt: new Date(now.getTime() - 8 * 86400_000),
        issuedAt: new Date(now.getTime() - 8 * 86400_000),
      },
    });
    const poItem = await tx.purchaseOrderItem.create({
      data: {
        companyId: org.companyHqId,
        purchaseOrderId: po.id,
        productId: products[0]!.id,
        quantityOrdered: 5,
        quantityReceived: 3,
        unitCost: 520,
        taxRatePercent: 8,
        lineTotal: 2808,
      },
    });

    const grn = await tx.goodsReceipt.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchWhId,
        warehouseId: mainWh.id,
        purchaseOrderId: po.id,
        supplierId: supplier.id,
        grnNumber: 'GRN-DEMO-001',
        supplierInvoiceNo: 'APEX-INV-4491',
        notes: '[DEMO] Initial partial warehouse receipt',
        idempotencyKey: 'DEMO-GRN-001',
        receivedByUserId: users.workspaceAdmin.id,
        receivedAt: new Date(now.getTime() - 5 * 86400_000),
      },
    });
    await tx.goodsReceiptItem.create({
      data: {
        companyId: org.companyHqId,
        goodsReceiptId: grn.id,
        purchaseOrderItemId: poItem.id,
        productId: products[0]!.id,
        receivedQuantity: 3,
        unitCost: 520,
      },
    });

    const expenseJournal = await this.createBalancedPostedJournalInTx(tx, accountingLedger, {
      tenantId: org.tenantId,
      companyId: org.companyHqId,
      branchId: org.branchHqId,
      entryDate: new Date(now.getTime() - 4 * 86400_000),
      entryNumber: 'JE-DEMO-EXP-01',
      sourceType: JournalSourceType.EXPENSE,
      referenceNumber: 'EXP-DEMO-001',
      description: '[DEMO] Monthly Warehouse & Cloud Operations Bill',
      userId: users.workspaceAdmin.id,
      idempotencyKey: 'DEMO-JE-EXP-01',
      lines: [
        {
          accountId: accountByCode.get('6000')!,
          debitAmount: 1680,
          creditAmount: 0,
          description: '[DEMO] Warehouse logistics & hosting expense',
        },
        {
          accountId: accountByCode.get('2000')!,
          debitAmount: 0,
          creditAmount: 1680,
          partyId: supplier.id,
          description: '[DEMO] Accounts Payable — Apex Hardware / Operations',
        },
      ],
    });

    const apBill = await tx.apBill.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        partyId: supplier.id,
        purchaseOrderId: po.id,
        goodsReceiptId: grn.id,
        documentType: ArApDocumentType.INVOICE,
        billNumber: 'BILL-DEMO-001',
        vendorInvoiceNo: 'APEX-INV-4491',
        issueDate: new Date(now.getTime() - 5 * 86400_000),
        dueDate: new Date(now.getTime() + 25 * 86400_000),
        currency: 'USD',
        subtotal: 1560,
        taxAmount: 120,
        totalAmount: 1680,
        baseTotalAmount: 1680,
        paidAmount: 0,
        balanceAmount: 1680,
        status: ArApDocumentStatus.OPEN,
        journalEntryId: expenseJournal.entry.id,
        notes: '[DEMO] Open supplier bill awaiting net-30 settlement',
        idempotencyKey: 'DEMO-BILL-001',
      },
    });

    await tx.expense.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        expenseNumber: 'EXP-DEMO-001',
        vendorPartyId: supplier.id,
        submittedByUserId: users.salesManager.id,
        expenseAccountId: accountByCode.get('6000')!,
        paymentBankAccountId: bankAccount.id,
        expenseDate: new Date(now.getTime() - 4 * 86400_000),
        currency: 'USD',
        netAmount: 1560,
        taxAmount: 120,
        totalAmount: 1680,
        baseTotalAmount: 1680,
        description: '[DEMO] Q4 Store Packaging & Shipping Supplies',
        receiptRef: 'RCPT-DEMO-881',
        status: ExpenseStatus.POSTED,
        approvedByUserId: users.workspaceAdmin.id,
        approvedAt: new Date(now.getTime() - 3 * 86400_000),
        apBillId: apBill.id,
        journalEntryId: expenseJournal.entry.id,
        idempotencyKey: 'DEMO-EXP-001',
      },
    });

    void customers;
    void openingJournal;
    return {
      accountingLedger,
      accountByCode,
      bankAccountId: bankAccount.id,
    };
  }

  private async seedSalesAndBillingInTx(
    tx: Prisma.TransactionClient,
    org: DemoOrgBundle,
    users: DemoUsersBundle,
    customers: Array<{ id: string; name: string }>,
    leads: Array<{ id: string }>,
    products: Array<{ id: string; name: string; sellingPrice: Prisma.Decimal }>,
    warehouses: Array<{ id: string }>,
    defaultPriceListId: string,
    standardTaxId: string,
    accountingCtx: {
      accountingLedger: AccountingLedgerService | null;
      accountByCode: Map<string, string>;
      bankAccountId: string;
    },
    now: Date,
  ) {
    const mainWh = warehouses[0]!;
    const { accountingLedger, accountByCode, bankAccountId } = accountingCtx;

    const [quote1, quote2] = await Promise.all([
      tx.salesQuotation.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          quotationNumber: 'QT-DEMO-001',
          customerId: customers[0]!.id,
          leadId: leads[0]!.id,
          salespersonUserId: users.workspaceAdmin.id,
          priceListId: defaultPriceListId,
          warehouseId: mainWh.id,
          status: SalesQuotationStatus.CONVERTED,
          issueDate: new Date(now.getTime() - 12 * 86400_000),
          validUntil: new Date(now.getTime() + 18 * 86400_000),
          subtotal: 5650,
          taxAmount: 452,
          totalAmount: 6102,
          baseTotalAmount: 6102,
          approvedByUserId: users.workspaceAdmin.id,
          approvedAt: new Date(now.getTime() - 11 * 86400_000),
          notes: '[DEMO] Converted POS rollout quotation for Horizon Retail Group',
          createdByUserId: users.workspaceAdmin.id,
        },
      }),
      tx.salesQuotation.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          quotationNumber: 'QT-DEMO-002',
          customerId: customers[1]!.id,
          leadId: leads[1]!.id,
          salespersonUserId: users.salesManager.id,
          priceListId: defaultPriceListId,
          warehouseId: mainWh.id,
          status: SalesQuotationStatus.PENDING_APPROVAL,
          requiresApproval: true,
          issueDate: new Date(now.getTime() - 2 * 86400_000),
          validUntil: new Date(now.getTime() + 28 * 86400_000),
          subtotal: 3780,
          taxAmount: 302.4,
          totalAmount: 4082.4,
          baseTotalAmount: 4082.4,
          notes: '[DEMO] Pending discount approval quote for Crestline Hospitality',
          createdByUserId: users.salesManager.id,
        },
      }),
    ]);

    await tx.salesQuotationItem.createMany({
      data: [
        {
          companyId: org.companyHqId,
          quotationId: quote1.id,
          lineNumber: 1,
          productId: products[0]!.id,
          taxRateId: standardTaxId,
          description: '[DEMO] Meridian Dual-Screen POS Terminal',
          quantity: 5,
          unitPrice: 890,
          netAmount: 4450,
          taxAmount: 356,
          lineTotal: 4806,
        },
        {
          companyId: org.companyHqId,
          quotationId: quote1.id,
          lineNumber: 2,
          productId: products[3]!.id,
          taxRateId: standardTaxId,
          description: '[DEMO] Store Onboarding & ERP Configuration',
          quantity: 1,
          unitPrice: 1200,
          netAmount: 1200,
          taxAmount: 96,
          lineTotal: 1296,
        },
        {
          companyId: org.companyHqId,
          quotationId: quote2.id,
          lineNumber: 1,
          productId: products[0]!.id,
          taxRateId: standardTaxId,
          description: '[DEMO] Meridian Dual-Screen POS Terminal (4 Units)',
          quantity: 4,
          unitPrice: 890,
          netAmount: 3560,
          taxAmount: 284.8,
          lineTotal: 3844.8,
        },
      ],
    });

    const order1 = await tx.salesOrder.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        orderNumber: 'SO-DEMO-001',
        customerId: customers[0]!.id,
        leadId: leads[0]!.id,
        salespersonUserId: users.workspaceAdmin.id,
        warehouseId: mainWh.id,
        priceListId: defaultPriceListId,
        status: SalesOrderStatus.COMPLETED,
        orderDate: new Date(now.getTime() - 10 * 86400_000),
        expectedDeliveryDate: new Date(now.getTime() - 7 * 86400_000),
        subtotal: 5650,
        taxAmount: 452,
        totalAmount: 6102,
        baseTotalAmount: 6102,
        invoicedAmount: 6102,
        paidAmount: 6102,
        confirmedAt: new Date(now.getTime() - 10 * 86400_000),
        confirmedByUserId: users.workspaceAdmin.id,
        shippingAddress: '350 Hudson St, Suite 400, New York, NY',
        notes: '[DEMO] Fulfilled & paid B2B hardware deployment',
        idempotencyKey: 'DEMO-SO-001',
        createdByUserId: users.workspaceAdmin.id,
      },
    });
    const order1Item1 = await tx.salesOrderItem.create({
      data: {
        companyId: org.companyHqId,
        salesOrderId: order1.id,
        lineNumber: 1,
        productId: products[0]!.id,
        taxRateId: standardTaxId,
        description: '[DEMO] Meridian Dual-Screen POS Terminal',
        orderedQuantity: 5,
        deliveredQuantity: 5,
        invoicedQuantity: 5,
        unitPrice: 890,
        netAmount: 4450,
        taxAmount: 356,
        lineTotal: 4806,
      },
    });
    await tx.salesOrderItem.create({
      data: {
        companyId: org.companyHqId,
        salesOrderId: order1.id,
        lineNumber: 2,
        productId: products[3]!.id,
        taxRateId: standardTaxId,
        description: '[DEMO] Store Onboarding & ERP Configuration',
        orderedQuantity: 1,
        deliveredQuantity: 1,
        invoicedQuantity: 1,
        unitPrice: 1200,
        netAmount: 1200,
        taxAmount: 96,
        lineTotal: 1296,
      },
    });

    const order2 = await tx.salesOrder.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        orderNumber: 'SO-DEMO-002',
        customerId: customers[1]!.id,
        salespersonUserId: users.salesManager.id,
        warehouseId: mainWh.id,
        priceListId: defaultPriceListId,
        status: SalesOrderStatus.INVOICED,
        orderDate: new Date(now.getTime() - 6 * 86400_000),
        expectedDeliveryDate: new Date(now.getTime() - 2 * 86400_000),
        subtotal: 2670,
        taxAmount: 213.6,
        totalAmount: 2883.6,
        baseTotalAmount: 2883.6,
        invoicedAmount: 2883.6,
        paidAmount: 1500,
        confirmedAt: new Date(now.getTime() - 6 * 86400_000),
        confirmedByUserId: users.workspaceAdmin.id,
        shippingAddress: '780 Market St, San Francisco, CA',
        notes: '[DEMO] Delivered & partially collected invoice',
        idempotencyKey: 'DEMO-SO-002',
        createdByUserId: users.salesManager.id,
      },
    });
    await tx.salesOrderItem.create({
      data: {
        companyId: org.companyHqId,
        salesOrderId: order2.id,
        lineNumber: 1,
        productId: products[0]!.id,
        taxRateId: standardTaxId,
        description: '[DEMO] Meridian Dual-Screen POS Terminal (3 Units)',
        orderedQuantity: 3,
        deliveredQuantity: 3,
        invoicedQuantity: 3,
        unitPrice: 890,
        netAmount: 2670,
        taxAmount: 213.6,
        lineTotal: 2883.6,
      },
    });

    const order3 = await tx.salesOrder.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        orderNumber: 'SO-DEMO-003',
        customerId: customers[0]!.id,
        salespersonUserId: users.salesRep.id,
        warehouseId: mainWh.id,
        priceListId: defaultPriceListId,
        status: SalesOrderStatus.CONFIRMED,
        orderDate: new Date(now.getTime() - 1 * 86400_000),
        expectedDeliveryDate: new Date(now.getTime() + 5 * 86400_000),
        subtotal: 2655,
        taxAmount: 212.4,
        totalAmount: 2867.4,
        baseTotalAmount: 2867.4,
        confirmedAt: now,
        confirmedByUserId: users.workspaceAdmin.id,
        shippingAddress: '350 Hudson St, Suite 400, New York, NY',
        notes: '[DEMO] Open confirmed order ready for dispatch & invoicing',
        idempotencyKey: 'DEMO-SO-003',
        createdByUserId: users.salesRep.id,
      },
    });
    await tx.salesOrderItem.create({
      data: {
        companyId: org.companyHqId,
        salesOrderId: order3.id,
        lineNumber: 1,
        productId: products[1]!.id,
        taxRateId: standardTaxId,
        description: '[DEMO] High-Speed Thermal Receipt Printer',
        orderedQuantity: 10,
        reservedQuantity: 10,
        unitPrice: 220,
        netAmount: 2200,
        taxAmount: 176,
        lineTotal: 2376,
      },
    });

    const delivery = await tx.salesDelivery.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchWhId,
        deliveryNumber: 'DEL-DEMO-001',
        salesOrderId: order1.id,
        warehouseId: mainWh.id,
        customerId: customers[0]!.id,
        status: SalesDeliveryStatus.DELIVERED,
        carrierName: 'FedEx Priority Freight',
        trackingNumber: 'FDX-DEMO-900412',
        dispatchedAt: new Date(now.getTime() - 8 * 86400_000),
        deliveredAt: new Date(now.getTime() - 7 * 86400_000),
        totalCostOfGoodsSold: 2950,
        notes: '[DEMO] Signed proof of delivery attached',
        createdByUserId: users.workspaceAdmin.id,
      },
    });
    await tx.salesDeliveryItem.create({
      data: {
        companyId: org.companyHqId,
        deliveryId: delivery.id,
        salesOrderItemId: order1Item1.id,
        productId: products[0]!.id,
        quantity: 5,
        unitCost: 520,
        totalCost: 2600,
      },
    });

    const invJournal1 = await this.createBalancedPostedJournalInTx(tx, accountingLedger, {
      tenantId: org.tenantId,
      companyId: org.companyHqId,
      branchId: org.branchHqId,
      entryDate: new Date(now.getTime() - 8 * 86400_000),
      entryNumber: 'JE-DEMO-INV-01',
      sourceType: JournalSourceType.SALES,
      referenceNumber: 'INV-DEMO-001',
      description: '[DEMO] Sales Invoice INV-DEMO-001 Posting',
      userId: users.workspaceAdmin.id,
      idempotencyKey: 'DEMO-JE-INV-01',
      lines: [
        {
          accountId: accountByCode.get('1100')!,
          debitAmount: 6102,
          creditAmount: 0,
          partyId: customers[0]!.id,
          description: '[DEMO] AR — Horizon Retail Group',
        },
        {
          accountId: accountByCode.get('4000')!,
          debitAmount: 0,
          creditAmount: 5650,
          description: '[DEMO] Hardware & Onboarding Revenue',
        },
        {
          accountId: accountByCode.get('2100')!,
          debitAmount: 0,
          creditAmount: 452,
          description: '[DEMO] Output Tax Payable',
        },
      ],
    });

    const arInvoice1 = await tx.arInvoice.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        partyId: customers[0]!.id,
        documentType: ArApDocumentType.INVOICE,
        invoiceNumber: 'INV-DEMO-001',
        issueDate: new Date(now.getTime() - 8 * 86400_000),
        dueDate: new Date(now.getTime() + 22 * 86400_000),
        currency: 'USD',
        subtotal: 5650,
        taxAmount: 452,
        totalAmount: 6102,
        baseTotalAmount: 6102,
        paidAmount: 6102,
        balanceAmount: 0,
        status: ArApDocumentStatus.PAID,
        journalEntryId: invJournal1.entry.id,
        idempotencyKey: 'DEMO-AR-001',
      },
    });

    const salesInvoice1 = await tx.salesInvoice.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        invoiceNumber: 'INV-DEMO-001',
        salesOrderId: order1.id,
        customerId: customers[0]!.id,
        status: SalesInvoiceStatus.PAID,
        issueDate: new Date(now.getTime() - 8 * 86400_000),
        dueDate: new Date(now.getTime() + 22 * 86400_000),
        subtotal: 5650,
        taxAmount: 452,
        totalAmount: 6102,
        baseTotalAmount: 6102,
        cogsAmount: 2950,
        paidAmount: 6102,
        balanceAmount: 0,
        arInvoiceId: arInvoice1.id,
        journalEntryId: invJournal1.entry.id,
        notes: '[DEMO] Paid in full via wire transfer',
        idempotencyKey: 'DEMO-SINV-001',
        createdByUserId: users.workspaceAdmin.id,
      },
    });
    await tx.salesInvoiceItem.create({
      data: {
        companyId: org.companyHqId,
        salesInvoiceId: salesInvoice1.id,
        lineNumber: 1,
        productId: products[0]!.id,
        taxRateId: standardTaxId,
        description: '[DEMO] Meridian Dual-Screen POS Terminal (5 Units) + Setup',
        quantity: 5,
        unitPrice: 1130,
        netAmount: 5650,
        taxAmount: 452,
        lineTotal: 6102,
        cogsAmount: 2950,
      },
    });

    const invJournal2 = await this.createBalancedPostedJournalInTx(tx, accountingLedger, {
      tenantId: org.tenantId,
      companyId: org.companyHqId,
      branchId: org.branchHqId,
      entryDate: new Date(now.getTime() - 18 * 86400_000),
      entryNumber: 'JE-DEMO-INV-02',
      sourceType: JournalSourceType.SALES,
      referenceNumber: 'INV-DEMO-002',
      description: '[DEMO] Sales Invoice INV-DEMO-002 Posting',
      userId: users.salesManager.id,
      idempotencyKey: 'DEMO-JE-INV-02',
      lines: [
        {
          accountId: accountByCode.get('1100')!,
          debitAmount: 2883.6,
          creditAmount: 0,
          partyId: customers[1]!.id,
          description: '[DEMO] AR — Crestline Hospitality Co',
        },
        {
          accountId: accountByCode.get('4000')!,
          debitAmount: 0,
          creditAmount: 2670,
          description: '[DEMO] POS Hardware Sales Revenue',
        },
        {
          accountId: accountByCode.get('2100')!,
          debitAmount: 0,
          creditAmount: 213.6,
          description: '[DEMO] Output Tax Payable',
        },
      ],
    });

    const arInvoice2 = await tx.arInvoice.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        partyId: customers[1]!.id,
        documentType: ArApDocumentType.INVOICE,
        invoiceNumber: 'INV-DEMO-002',
        issueDate: new Date(now.getTime() - 18 * 86400_000),
        dueDate: new Date(now.getTime() - 3 * 86400_000),
        currency: 'USD',
        subtotal: 2670,
        taxAmount: 213.6,
        totalAmount: 2883.6,
        baseTotalAmount: 2883.6,
        paidAmount: 1500,
        balanceAmount: 1383.6,
        status: ArApDocumentStatus.PARTIALLY_PAID,
        journalEntryId: invJournal2.entry.id,
        idempotencyKey: 'DEMO-AR-002',
      },
    });

    const salesInvoice2 = await tx.salesInvoice.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        invoiceNumber: 'INV-DEMO-002',
        salesOrderId: order2.id,
        customerId: customers[1]!.id,
        status: SalesInvoiceStatus.PARTIALLY_PAID,
        issueDate: new Date(now.getTime() - 18 * 86400_000),
        dueDate: new Date(now.getTime() - 3 * 86400_000),
        subtotal: 2670,
        taxAmount: 213.6,
        totalAmount: 2883.6,
        baseTotalAmount: 2883.6,
        cogsAmount: 1560,
        paidAmount: 1500,
        balanceAmount: 1383.6,
        arInvoiceId: arInvoice2.id,
        journalEntryId: invJournal2.entry.id,
        notes: '[DEMO] Partial deposit collected; remaining balance past due for aging demo',
        idempotencyKey: 'DEMO-SINV-002',
        createdByUserId: users.salesManager.id,
      },
    });
    await tx.salesInvoiceItem.create({
      data: {
        companyId: org.companyHqId,
        salesInvoiceId: salesInvoice2.id,
        lineNumber: 1,
        productId: products[0]!.id,
        taxRateId: standardTaxId,
        description: '[DEMO] Meridian Dual-Screen POS Terminal (3 Units)',
        quantity: 3,
        unitPrice: 890,
        netAmount: 2670,
        taxAmount: 213.6,
        lineTotal: 2883.6,
        cogsAmount: 1560,
      },
    });

    const payJournal = await this.createBalancedPostedJournalInTx(tx, accountingLedger, {
      tenantId: org.tenantId,
      companyId: org.companyHqId,
      branchId: org.branchHqId,
      entryDate: new Date(now.getTime() - 5 * 86400_000),
      entryNumber: 'JE-DEMO-PAY-01',
      sourceType: JournalSourceType.PAYMENT,
      referenceNumber: 'RCPT-DEMO-001',
      description: '[DEMO] Customer Settlement Receipts',
      userId: users.workspaceAdmin.id,
      idempotencyKey: 'DEMO-JE-PAY-01',
      lines: [
        {
          accountId: accountByCode.get('1010')!,
          debitAmount: 7602,
          creditAmount: 0,
          description: '[DEMO] Operating Bank Deposits',
        },
        {
          accountId: accountByCode.get('1100')!,
          debitAmount: 0,
          creditAmount: 7602,
          partyId: customers[0]!.id,
          description: '[DEMO] AR Customer Settlements',
        },
      ],
    });

    const accPayment1 = await tx.payment.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        paymentNumber: 'PAY-DEMO-001',
        direction: PaymentDirection.INBOUND,
        paymentType: PaymentType.CUSTOMER_RECEIPT,
        partyId: customers[0]!.id,
        bankAccountId,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentDate: new Date(now.getTime() - 5 * 86400_000),
        amount: 6102,
        baseAmount: 6102,
        unallocatedAmount: 0,
        referenceNumber: 'WIRE-DEMO-6102',
        status: PaymentStatus.POSTED,
        journalEntryId: payJournal.entry.id,
        idempotencyKey: 'DEMO-PAY-001',
        createdByUserId: users.workspaceAdmin.id,
      },
    });
    await tx.paymentAllocation.create({
      data: {
        companyId: org.companyHqId,
        paymentId: accPayment1.id,
        arInvoiceId: arInvoice1.id,
        allocatedAmount: 6102,
        baseAllocatedAmount: 6102,
      },
    });

    const salesPay1 = await tx.salesPayment.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        receiptNumber: 'SR-DEMO-001',
        customerId: customers[0]!.id,
        bankAccountId,
        paymentMethod: PaymentMethod.BANK_TRANSFER,
        paymentDate: new Date(now.getTime() - 5 * 86400_000),
        amount: 6102,
        baseAmount: 6102,
        unallocatedAmount: 0,
        referenceNumber: 'WIRE-DEMO-6102',
        notes: '[DEMO] Full invoice settlement',
        accountingPaymentId: accPayment1.id,
        idempotencyKey: 'DEMO-SPAY-001',
        createdByUserId: users.workspaceAdmin.id,
      },
    });
    await tx.salesPaymentAllocation.create({
      data: {
        companyId: org.companyHqId,
        salesPaymentId: salesPay1.id,
        salesInvoiceId: salesInvoice1.id,
        allocatedAmount: 6102,
        baseAllocatedAmount: 6102,
      },
    });

    const accPayment2 = await tx.payment.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        paymentNumber: 'PAY-DEMO-002',
        direction: PaymentDirection.INBOUND,
        paymentType: PaymentType.CUSTOMER_RECEIPT,
        partyId: customers[1]!.id,
        bankAccountId,
        paymentMethod: PaymentMethod.CARD,
        paymentDate: new Date(now.getTime() - 10 * 86400_000),
        amount: 1500,
        baseAmount: 1500,
        unallocatedAmount: 0,
        referenceNumber: 'CARD-DEMO-1500',
        status: PaymentStatus.POSTED,
        journalEntryId: payJournal.entry.id,
        idempotencyKey: 'DEMO-PAY-002',
        createdByUserId: users.salesManager.id,
      },
    });
    await tx.paymentAllocation.create({
      data: {
        companyId: org.companyHqId,
        paymentId: accPayment2.id,
        arInvoiceId: arInvoice2.id,
        allocatedAmount: 1500,
        baseAllocatedAmount: 1500,
      },
    });

    const salesPay2 = await tx.salesPayment.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        receiptNumber: 'SR-DEMO-002',
        customerId: customers[1]!.id,
        bankAccountId,
        paymentMethod: PaymentMethod.CARD,
        paymentDate: new Date(now.getTime() - 10 * 86400_000),
        amount: 1500,
        baseAmount: 1500,
        unallocatedAmount: 0,
        referenceNumber: 'CARD-DEMO-1500',
        notes: '[DEMO] Deposit payment collected',
        accountingPaymentId: accPayment2.id,
        idempotencyKey: 'DEMO-SPAY-002',
        createdByUserId: users.salesManager.id,
      },
    });
    await tx.salesPaymentAllocation.create({
      data: {
        companyId: org.companyHqId,
        salesPaymentId: salesPay2.id,
        salesInvoiceId: salesInvoice2.id,
        allocatedAmount: 1500,
        baseAllocatedAmount: 1500,
      },
    });

    const periodStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const periodEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59));
    await Promise.all([
      tx.salesTarget.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          userId: users.salesManager.id,
          name: '[DEMO] Monthly Flagship B2B Revenue Target',
          periodStart,
          periodEnd,
          targetAmount: 30000,
          currency: 'USD',
          notes: 'Seeded monthly sales target for attainment tracking',
        },
      }),
      tx.salesCommissionRule.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          code: 'DEMO-STD-5PCT',
          name: '[DEMO] Standard 5% Invoiced Sales Commission',
          ratePercent: 5,
          triggerOn: SalesCommissionTrigger.ON_INVOICE,
          isActive: true,
        },
      }),
      tx.salesCommission.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          commissionNumber: 'COM-DEMO-001',
          salespersonUserId: users.workspaceAdmin.id,
          salesOrderId: order1.id,
          salesInvoiceId: salesInvoice1.id,
          baseAmount: 5650,
          commissionRatePercent: 5,
          commissionAmount: 282.5,
          currency: 'USD',
          status: SalesCommissionStatus.APPROVED,
        },
      }),
      tx.appNotification.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          recipientUserId: users.workspaceAdmin.id,
          category: NotificationCategory.SALES,
          eventType: 'DEMO_WELCOME',
          title: '[DEMO] Interactive ERP Sandbox Ready',
          message:
            'Explore CRM leads, inventory alerts, double-entry accounting, POS checkout, travel bookings, workflows, and AI tools safely. Changes stay isolated and can be reset anytime.',
          resourceType: 'tenant',
          resourceId: org.tenantId,
        },
      }),
    ]);
  }

  private async seedExtensionsInTx(
    tx: Prisma.TransactionClient,
    org: DemoOrgBundle,
    users: DemoUsersBundle,
    customers: Array<{ id: string }>,
    products: Array<{ id: string; sku: string; barcode: string | null; name: string }>,
    warehouses: Array<{ id: string }>,
    now: Date,
  ) {
    const storeWh = warehouses[1]!;

    const [terminal, promo, loyaltyProgram] = await Promise.all([
      tx.posTerminal.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchRetailId,
          warehouseId: storeWh.id,
          code: 'POS-DEMO-REG1',
          name: '[DEMO] SoHo Front Register #1',
          isActive: true,
        },
      }),
      tx.retailPromotion.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          code: 'DEMO10',
          name: '[DEMO] 10% Store Launch Promo',
          promotionType: RetailPromotionType.PERCENTAGE,
          discountValue: 10,
          minOrderAmount: 100,
          maxDiscountAmount: 250,
          isActive: true,
          usageCount: 1,
        },
      }),
      tx.loyaltyProgram.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          name: '[DEMO] Meridian Rewards Club',
          pointsPerCurrency: 1,
          currencyPerPoint: 0.05,
          minRedeemPoints: 20,
          isActive: true,
        },
      }),
    ]);
    void loyaltyProgram;

    await tx.loyaltyAccount.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        customerId: customers[2]!.id,
        pointsBalance: 320,
        lifetimeEarned: 420,
        lifetimeRedeemed: 100,
        tier: 'GOLD',
      },
    });

    const cashierSession = await tx.cashierSession.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchRetailId,
        terminalId: terminal.id,
        cashierUserId: users.workspaceAdmin.id,
        sessionNumber: 'CS-DEMO-001',
        status: CashierSessionStatus.OPEN,
        openingFloat: 500,
        expectedCash: 720,
        totalSalesAmount: 1126.4,
        notes: '[DEMO] Active open cashier shift ready for POS checkout testing',
      },
    });

    const [posSale, onlineOrder] = await Promise.all([
      tx.posSale.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchRetailId,
          warehouseId: storeWh.id,
          sessionId: cashierSession.id,
          cashierUserId: users.workspaceAdmin.id,
          customerId: customers[2]!.id,
          promotionId: promo.id,
          receiptNumber: 'POS-DEMO-1001',
          subtotalAmount: 890,
          discountAmount: 89,
          taxAmount: 64.08,
          totalAmount: 865.08,
          cogsAmount: 520,
          paymentMethod: RetailPaymentMethod.CARD,
          tenderedAmount: 865.08,
          changeAmount: 0,
          loyaltyPointsEarned: 86,
          notes: '[DEMO] Walk-in store checkout receipt',
          soldAt: new Date(now.getTime() - 2 * 3600_000),
        },
      }),
      tx.onlineOrder.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchRetailId,
          warehouseId: storeWh.id,
          customerId: customers[2]!.id,
          createdByUserId: users.workspaceAdmin.id,
          orderNumber: 'WEB-DEMO-2001',
          status: OnlineOrderStatus.DISPATCHED,
          deliveryStatus: DeliveryAssignmentStatus.OUT_FOR_DELIVERY,
          shippingAddress: '112 Montague St, Brooklyn, NY 11201',
          trackingCode: 'TRK-DEMO-7712',
          vehicleInfo: 'Van #04 — Express Courier',
          subtotalAmount: 220,
          taxAmount: 17.6,
          totalAmount: 237.6,
          cogsAmount: 110,
          paidAmount: 237.6,
          paymentMethod: RetailPaymentMethod.CARD,
          loyaltyPointsEarned: 24,
          placedAt: new Date(now.getTime() - 5 * 3600_000),
          dispatchedAt: new Date(now.getTime() - 1 * 3600_000),
          notes: '[DEMO] Online storefront dispatch in progress',
        },
      }),
    ]);

    await Promise.all([
      tx.posSaleItem.create({
        data: {
          companyId: org.companyHqId,
          posSaleId: posSale.id,
          lineNumber: 1,
          productId: products[0]!.id,
          skuSnapshot: products[0]!.sku,
          barcodeSnapshot: products[0]!.barcode,
          nameSnapshot: products[0]!.name,
          quantity: 1,
          unitPrice: 890,
          taxRatePercent: 8,
          taxAmount: 64.08,
          lineTotal: 865.08,
          unitCost: 520,
          totalCost: 520,
        },
      }),
      tx.onlineOrderItem.create({
        data: {
          companyId: org.companyHqId,
          onlineOrderId: onlineOrder.id,
          lineNumber: 1,
          productId: products[1]!.id,
          skuSnapshot: products[1]!.sku,
          nameSnapshot: products[1]!.name,
          quantity: 1,
          unitPrice: 220,
          taxRatePercent: 8,
          taxAmount: 17.6,
          lineTotal: 237.6,
          unitCost: 110,
          totalCost: 110,
        },
      }),
    ]);

    const pkg = await tx.travelPackage.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        code: 'PKG-DEMO-KYOTO',
        name: '[DEMO] 7-Day Kyoto & Tokyo Executive Tour',
        category: TravelPackageCategory.CORPORATE,
        destination: 'Tokyo & Kyoto, Japan',
        durationDays: 7,
        currency: 'USD',
        basePrice: 3650,
        estimatedCost: 2790,
        inclusionsJson: ['Round-trip Business Flight', '5-Star Hotel', 'Airport Transfers', 'Visa Assistance'],
        itineraryTemplateJson: [
          { day: 1, title: 'Arrival at Haneda & Ginza Check-in' },
          { day: 2, title: 'Shinkansen to Kyoto & Arashiyama Tour' },
        ],
      },
    });

    const inquiry = await tx.travelInquiry.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        customerId: customers[1]!.id,
        assignedAgentUserId: users.workspaceAdmin.id,
        createdByUserId: users.workspaceAdmin.id,
        inquiryNumber: 'TRV-INQ-DEMO-01',
        status: TravelInquiryStatus.BOOKED,
        customerName: '[DEMO] Crestline Hospitality Executives',
        customerEmail: 'ap@crestline-demo.invalid',
        destination: 'Tokyo & Kyoto, Japan',
        departureDate: new Date(now.getTime() + 28 * 86400_000),
        returnDate: new Date(now.getTime() + 35 * 86400_000),
        adultsCount: 2,
        estimatedBudget: 7500,
        notes: '[DEMO] Executive leadership travel inquiry converted to booking',
      },
    });

    const travelQuote = await tx.travelQuotation.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        inquiryId: inquiry.id,
        packageId: pkg.id,
        customerId: customers[1]!.id,
        createdByUserId: users.workspaceAdmin.id,
        approvedByUserId: users.workspaceAdmin.id,
        quotationNumber: 'TRV-QT-DEMO-01',
        status: TravelQuotationStatus.CONVERTED,
        destination: 'Tokyo & Kyoto, Japan',
        departureDate: new Date(now.getTime() + 28 * 86400_000),
        returnDate: new Date(now.getTime() + 35 * 86400_000),
        travelerCount: 2,
        sellingPrice: 7300,
        estimatedCost: 5580,
        taxAmount: 292,
        totalAmount: 7592,
        approvedAt: new Date(now.getTime() - 3 * 86400_000),
      },
    });

    const booking = await tx.travelBooking.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        inquiryId: inquiry.id,
        packageId: pkg.id,
        quotationId: travelQuote.id,
        customerId: customers[1]!.id,
        agentUserId: users.salesManager.id,
        createdByUserId: users.workspaceAdmin.id,
        bookingNumber: 'TRV-BK-DEMO-01',
        status: TravelBookingStatus.CONFIRMED,
        destination: 'Tokyo & Kyoto, Japan',
        departureDate: new Date(now.getTime() + 28 * 86400_000),
        returnDate: new Date(now.getTime() + 35 * 86400_000),
        totalSellingAmount: 7592,
        taxAmount: 292,
        totalSupplierCost: 5580,
        grossMarginAmount: 1720,
        paidAmount: 4000,
        balanceDue: 3592,
        confirmedAt: new Date(now.getTime() - 2 * 86400_000),
        notes: '[DEMO] Confirmed corporate travel package booking',
      },
    });

    const passenger = await tx.travelBookingPassenger.create({
      data: {
        companyId: org.companyHqId,
        bookingId: booking.id,
        fullName: 'Claire Bennett [DEMO]',
        passengerType: 'ADULT',
        passportNumber: 'DEMO-P88192',
        nationality: 'US',
        seatPreference: 'WINDOW',
        isLeadPassenger: true,
      },
    });

    await Promise.all([
      tx.travelFlightSegment.create({
        data: {
          companyId: org.companyHqId,
          bookingId: booking.id,
          airlineCode: 'JL',
          flightNumber: 'JL005',
          pnrCode: 'DEMOJL8',
          originAirport: 'JFK',
          destinationAirport: 'HND',
          departureAt: new Date(now.getTime() + 28 * 86400_000),
          arrivalAt: new Date(now.getTime() + 29 * 86400_000),
          cabinClass: 'BUSINESS',
          status: TravelSegmentStatus.TICKETED,
        },
      }),
      tx.travelVisaCase.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          bookingId: booking.id,
          passengerId: passenger.id,
          customerId: customers[1]!.id,
          assignedAgentUserId: users.salesManager.id,
          caseNumber: 'VISA-DEMO-01',
          country: 'Japan',
          visaType: 'Business Short-Term eVisa',
          embassyName: 'Consulate General of Japan in NY',
          applicationRef: 'JPN-DEMO-4410',
          status: TravelVisaStatus.SUBMITTED,
          submittedAt: new Date(now.getTime() - 86400_000),
          notes: '[DEMO] Digital visa application under review',
        },
      }),
    ]);

    await tx.notificationTemplate.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        key: 'DEMO_INVOICE_ISSUED',
        name: '[DEMO] Invoice Issued Alert',
        description: 'Automated notification when a sales invoice is issued',
        channel: NotificationChannel.IN_APP,
        subjectTemplate: 'Invoice {{invoiceNumber}} ready ({{totalAmount}} {{currency}})',
        bodyTemplate: 'Hello {{customerName}}, invoice {{invoiceNumber}} has been issued.',
        whatsappApprovalStatus: WhatsAppApprovalStatus.NOT_APPLICABLE,
        createdByUserId: users.workspaceAdmin.id,
      },
    });

    const workflow = await tx.workflowDefinition.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        key: 'DEMO_LOW_STOCK_ESCALATION',
        name: '[DEMO] Low Stock Alert & Buyer Notification',
        description: 'Sends an internal alert whenever warehouse inventory falls below reorder level',
        triggerType: WorkflowTriggerType.EVENT,
        eventName: 'INVENTORY_LOW_STOCK_DETECTED',
        status: WorkflowStatus.ACTIVE,
        graphDefinition: {
          nodes: [
            { id: 'trigger-1', type: 'TRIGGER', label: 'Low Stock Event' },
            { id: 'action-1', type: 'ACTION', actionType: 'SEND_NOTIFICATION', label: 'Alert Purchasing Manager' },
          ],
          edges: [{ from: 'trigger-1', to: 'action-1' }],
        },
        createdByUserId: users.workspaceAdmin.id,
      },
    });

    await tx.workflowExecution.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        workflowId: workflow.id,
        executionNumber: 'WF-RUN-DEMO-01',
        triggerType: WorkflowTriggerType.EVENT,
        eventName: 'INVENTORY_LOW_STOCK_DETECTED',
        idempotencyKey: 'DEMO-WF-RUN-01',
        status: WorkflowExecutionStatus.COMPLETED,
        isTestRun: true,
        triggeredByUserId: users.workspaceAdmin.id,
        triggerPayload: { sku: 'DEMO-SCN-03', available: 5, reorderLevel: 15 },
        completedAt: now,
        durationMs: 120,
      },
    });

    const [aiPrompt] = await Promise.all([
      tx.aiPromptTemplate.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          key: 'DEMO_EXEC_SUMMARY',
          name: '[DEMO] Executive ERP Revenue & Risk Analyst',
          version: 1,
          status: AiPromptStatus.ACTIVE,
          systemPrompt:
            'You are a permission-scoped ERP analyst. Summarize verified sales, inventory, and AR metrics clearly.',
          userPromptTemplate: 'Analyze {{question}} for company {{companyId}}.',
          modelName: 'deterministic-erp-analyst',
          isDefault: true,
          createdByUserId: users.workspaceAdmin.id,
          activatedByUserId: users.workspaceAdmin.id,
          activatedAt: now,
        },
      }),
      tx.aiUsagePolicy.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          isEnabled: true,
          preferredProvider: AiProviderKind.LOCAL_DETERMINISTIC,
          allowExternalProvider: false,
          redactSensitiveFields: true,
          dailyRequestLimit: 250,
          dailyTokenLimit: 250000,
          monthlyCostLimitUsd: 50,
          updatedByUserId: users.workspaceAdmin.id,
        },
      }),
    ]);

    const interaction = await tx.aiInteractionLog.create({
      data: {
        tenantId: org.tenantId,
        companyId: org.companyHqId,
        branchId: org.branchHqId,
        userId: users.workspaceAdmin.id,
        promptTemplateId: aiPrompt.id,
        promptVersion: 1,
        provider: AiProviderKind.LOCAL_DETERMINISTIC,
        modelName: 'deterministic-erp-analyst',
        questionRedacted: 'Summarize overdue receivables and open low stock alerts in this demo workspace.',
        answerText:
          '[DEMO INSIGHT] Total B2B + POS sales stand at $9,850.68 with $1,383.60 overdue on INV-DEMO-002 (Crestline Hospitality) and 1 low-stock alert for DEMO-SCN-03 (5 available vs reorder level 15).',
        verifiedMetricsJson: {
          overdueReceivablesUsd: 1383.6,
          openLowStockAlerts: 1,
          activePosSalesCount: 1,
        },
        promptTokens: 84,
        completionTokens: 62,
        totalTokens: 146,
        latencyMs: 38,
        idempotencyKey: 'DEMO-AI-INT-01',
      },
    });

    await Promise.all([
      tx.aiToolExecutionLog.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          interactionId: interaction.id,
          userId: users.workspaceAdmin.id,
          toolKey: 'inventory.low_stock_summary',
          permissionChecked: 'inventory.stock.read',
          moduleChecked: BUSINESS_MODULE_KEYS.INVENTORY,
          status: AiToolExecutionStatus.SUCCESS,
          recordCount: 1,
          durationMs: 14,
        },
      }),
      tx.aiActionProposal.create({
        data: {
          tenantId: org.tenantId,
          companyId: org.companyHqId,
          branchId: org.branchHqId,
          interactionId: interaction.id,
          requestedByUserId: users.workspaceAdmin.id,
          proposalNumber: 'AIP-DEMO-001',
          actionType: 'CREATE_FOLLOWUP_TASK',
          sourceToolKey: 'crm.task.create',
          title: '[DEMO] Create AR Follow-up Task for Overdue INV-DEMO-002',
          rationale:
            'INV-DEMO-002 ($1,383.60 remaining) is 3 days past due. Proposing an approved CRM follow-up task.',
          payloadJson: {
            customerCode: 'CUST-DEMO-02',
            invoiceNumber: 'INV-DEMO-002',
            amountDueUsd: 1383.6,
          },
          requiredPermission: 'crm.tasks.write',
          status: AiProposalStatus.PENDING,
        },
      }),
    ]);
  }
}
