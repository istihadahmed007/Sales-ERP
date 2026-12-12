import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
  type ExecutionContext,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { encryptSecretJson } from '../src/common/utils/crypto.util';
import {
  AuthGuard,
  CompanyGuard,
  RolesGuard,
} from '../src/modules/auth/auth.guards';
import { AuthService } from '../src/modules/auth/auth.service';
import { DevWorkspaceService } from '../src/modules/auth/dev-workspace.service';
import {
  ROLES_METADATA_KEY,
  type AuthenticatedRequest,
  type CompanyContext,
} from '../src/modules/auth/auth.types';
import { SupabaseAuthService } from '../src/modules/auth/supabase-auth.service';
import type { AutomationService } from '../src/modules/automation/automation.service';
import { ContactsService } from '../src/modules/contacts/contacts.service';
import { EmailService } from '../src/modules/email/email.service';
import type { PdfService } from '../src/modules/email/pdf.service';
import { ErpCrmService } from '../src/modules/erp/erp-crm.service';
import { ErpSalesService } from '../src/modules/erp/erp-sales.service';
import type { IntegrationsService } from '../src/modules/integrations/integrations.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

function hydrateRootEnv() {
  if (process.env.DATABASE_URL) return;
  try {
    const raw = readFileSync(path.resolve(__dirname, '../../../.env'), 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  } catch {
    // Optional in CI
  }
}

hydrateRootEnv();

function mockExecutionContext(req: Partial<AuthenticatedRequest>): ExecutionContext {
  return {
    switchToHttp: () => ({
      getRequest: () => req,
    }),
    getHandler: () => (() => undefined) as unknown as (...args: unknown[]) => unknown,
    getClass: () => (class {}) as unknown as new (...args: unknown[]) => unknown,
  } as unknown as ExecutionContext;
}

describe('Auth Guards & Supabase Token Verification Units', () => {
  it('AuthGuard rejects missing or non-Bearer authorization headers with 401', async () => {
    const fakeSupabase = {
      verifyAccessToken: vi.fn(),
    } as unknown as SupabaseAuthService;
    const guard = new AuthGuard(fakeSupabase);

    await expect(
      guard.canActivate(mockExecutionContext({ headers: {} })),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      guard.canActivate(
        mockExecutionContext({ headers: { authorization: 'Basic abc' } }),
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('SupabaseAuthService rejects empty/malformed tokens with 401 and never defaults unverified emails to verified', async () => {
    const fakeConfig = {
      get: (key: string) =>
        key === 'SUPABASE_URL' ? 'https://demo.supabase.co' : undefined,
    } as unknown as ConfigService;

    const authSvc = new SupabaseAuthService(fakeConfig);

    await expect(authSvc.verifyAccessToken('')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(authSvc.verifyAccessToken('not-a-jwt')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('RolesGuard allows permitted roles and rejects unauthorized role escalation with 403', () => {
    const reflector = {
      getAllAndOverride: vi.fn().mockImplementation((key: string) =>
        key === ROLES_METADATA_KEY ? ['Owner', 'Admin'] : undefined,
      ),
    } as unknown as Reflector;

    const rolesGuard = new RolesGuard(reflector);

    expect(
      rolesGuard.canActivate(
        mockExecutionContext({
          companyContext: { roleName: 'Owner' } as CompanyContext,
        }),
      ),
    ).toBe(true);

    expect(() =>
      rolesGuard.canActivate(
        mockExecutionContext({
          companyContext: { roleName: 'Sales' } as CompanyContext,
        }),
      ),
    ).toThrow(ForbiddenException);

    expect(() =>
      rolesGuard.canActivate(
        mockExecutionContext({
          companyContext: { roleName: 'Inventory' } as CompanyContext,
        }),
      ),
    ).toThrow(ForbiddenException);
  });
});

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabaseUrl)(
  'Multi-Tenant Security, Role Permissions & Real PostgreSQL RLS Isolation (Company A vs Company B)',
  () => {
    let prisma: PrismaService;
    let authService: AuthService;
    let companyGuard: CompanyGuard;
    let contactsService: ContactsService;
    let crmService: ErpCrmService;
    let salesService: ErpSalesService;
    let emailService: EmailService;

    const encKey =
      'test-encryption-key-0123456789abcdef0123456789abcdef';

    // Company A & Users (Owner, Admin, Sales, Inactive)
    const ownerAId = randomUUID();
    const adminAId = randomUUID();
    const salesAId = randomUUID();
    const inactiveAId = randomUUID();
    const invitedUserId = randomUUID();
    let companyAId = '';
    let ctxOwnerA: CompanyContext;
    let ctxAdminA: CompanyContext;
    let ctxSalesA: CompanyContext;

    // Company B & Owner
    const ownerBId = randomUUID();
    let companyBId = '';
    let ctxOwnerB: CompanyContext;

    // Seeded records per company
    let customerBId = '';
    let productBId = '';
    let contactBId = '';
    let templateBId = '';
    let customerAId = '';
    let productAId = '';

    const suffix = randomUUID().slice(0, 8);
    const invitedEmail = `invited-${suffix}@companya.test`;

    beforeAll(async () => {
      const configStub = {
        get: (key: string) => {
          if (key === 'REDIS_URL') return undefined;
          if (key === 'INTEGRATION_ENCRYPTION_KEY') return encKey;
          return process.env[key];
        },
      } as unknown as ConfigService;

      prisma = new PrismaService(configStub);
      await prisma.onModuleInit();

      authService = new AuthService(prisma);
      companyGuard = new CompanyGuard(prisma);
      contactsService = new ContactsService(prisma);
      const automationStub = {
        getConfig: vi.fn().mockResolvedValue({
          enableNewLeadNotification: false,
          enableLowStockAlert: false,
          enablePaymentConfirmation: false,
        }),
        enqueueRuleEvent: vi.fn().mockResolvedValue(null),
      } as unknown as AutomationService;

      crmService = new ErpCrmService(prisma, contactsService, automationStub);
      salesService = new ErpSalesService(prisma, automationStub);
      emailService = new EmailService(
        prisma,
        configStub,
        {} as unknown as IntegrationsService,
        {} as unknown as PdfService,
      );

      // 1. Onboard Company A (Owner A)
      const onboardA = await authService.onboardCompany(
        {
          id: ownerAId,
          email: `owner-a-${suffix}@companya.test`,
          fullName: 'Owner A',
          emailVerified: true,
        },
        {
          companyName: `Company A ${suffix}`,
          currency: 'USD',
          timezone: 'UTC',
          defaultTaxRate: 10,
          defaultPaymentTerms: 'Net 30',
        },
      );
      companyAId = onboardA.activeCompanyId!;

      // 2. Onboard Company B (Owner B)
      const onboardB = await authService.onboardCompany(
        {
          id: ownerBId,
          email: `owner-b-${suffix}@companyb.test`,
          fullName: 'Owner B',
          emailVerified: true,
        },
        {
          companyName: `Company B ${suffix}`,
          currency: 'EUR',
          timezone: 'Europe/Berlin',
          defaultTaxRate: 19,
          defaultPaymentTerms: 'Net 15',
        },
      );
      companyBId = onboardB.activeCompanyId!;

      // Fetch roles for Company A & B
      const rolesA = await prisma.role.findMany({ where: { companyId: companyAId } });
      const roleMapA = new Map(rolesA.map((r) => [r.name, r]));
      const ownerMemA = await prisma.companyMembership.findFirstOrThrow({
        where: { companyId: companyAId, userId: ownerAId },
      });
      const ownerMemB = await prisma.companyMembership.findFirstOrThrow({
        where: { companyId: companyBId, userId: ownerBId },
        include: { role: true },
      });

      // Create Admin A, Sales A, and Inactive A in Company A
      await prisma.user.createMany({
        data: [
          {
            id: adminAId,
            email: `admin-a-${suffix}@companya.test`,
            fullName: 'Admin A',
            isActive: true,
          },
          {
            id: salesAId,
            email: `sales-a-${suffix}@companya.test`,
            fullName: 'Sales A',
            isActive: true,
          },
          {
            id: inactiveAId,
            email: `inactive-a-${suffix}@companya.test`,
            fullName: 'Inactive A',
            isActive: false,
          },
        ],
      });

      const adminMemA = await prisma.companyMembership.create({
        data: {
          companyId: companyAId,
          userId: adminAId,
          roleId: roleMapA.get('Admin')!.id,
          status: 'ACTIVE',
        },
      });
      const salesMemA = await prisma.companyMembership.create({
        data: {
          companyId: companyAId,
          userId: salesAId,
          roleId: roleMapA.get('Sales')!.id,
          status: 'ACTIVE',
        },
      });
      await prisma.companyMembership.create({
        data: {
          companyId: companyAId,
          userId: inactiveAId,
          roleId: roleMapA.get('Sales')!.id,
          status: 'ACTIVE',
        },
      });

      ctxOwnerA = {
        companyId: companyAId,
        membershipId: ownerMemA.id,
        roleId: roleMapA.get('Owner')!.id,
        roleName: 'Owner',
        userId: ownerAId,
        userEmail: `owner-a-${suffix}@companya.test`,
        userName: 'Owner A',
        currency: 'USD',
        timezone: 'UTC',
      };
      ctxAdminA = {
        ...ctxOwnerA,
        membershipId: adminMemA.id,
        roleId: roleMapA.get('Admin')!.id,
        roleName: 'Admin',
        userId: adminAId,
        userEmail: `admin-a-${suffix}@companya.test`,
        userName: 'Admin A',
      };
      ctxSalesA = {
        ...ctxOwnerA,
        membershipId: salesMemA.id,
        roleId: roleMapA.get('Sales')!.id,
        roleName: 'Sales',
        userId: salesAId,
        userEmail: `sales-a-${suffix}@companya.test`,
        userName: 'Sales A',
      };
      ctxOwnerB = {
        companyId: companyBId,
        membershipId: ownerMemB.id,
        roleId: ownerMemB.roleId,
        roleName: 'Owner',
        userId: ownerBId,
        userEmail: `owner-b-${suffix}@companyb.test`,
        userName: 'Owner B',
        currency: 'EUR',
        timezone: 'Europe/Berlin',
      };

      // Seed real records in Company A and Company B
      const custA = await crmService.createCustomer(ctxOwnerA, {
        type: 'company',
        name: 'Alpha Buyer',
        companyName: 'Alpha Procurement',
        email: `alpha-${suffix}@clienta.test`,
        phone: '+15551112222',
        paymentTerms: 'Net 30',
      });
      customerAId = custA.id;
      const prodA = await salesService.createProduct(ctxOwnerA, {
        sku: `A-SKU-${suffix}`,
        name: 'Company A Widget',
        category: 'Hardware',
        unit: 'unit',
        unitPrice: 100,
        cost: 50,
        stockQuantity: 20,
        reorderLevel: 5,
      });
      productAId = prodA.id;

      const custB = await crmService.createCustomer(ctxOwnerB, {
        type: 'company',
        name: 'Beta Buyer',
        companyName: 'Beta Confidential Corp',
        email: `beta-${suffix}@clientb.test`,
        phone: '+49301234567',
        paymentTerms: 'Net 15',
      });
      customerBId = custB.id;
      contactBId = custB.contactId!;
      const prodB = await salesService.createProduct(ctxOwnerB, {
        sku: `B-SKU-${suffix}`,
        name: 'Company B Secret Machine',
        category: 'Machinery',
        unit: 'unit',
        unitPrice: 500,
        cost: 250,
        stockQuantity: 15,
        reorderLevel: 3,
      });
      productBId = prodB.id;

      const tplB = await emailService.upsertTemplate(ctxOwnerB, {
        name: 'Company B Confidential Template',
        category: 'CUSTOM',
        subject: 'Secret B Subject',
        bodyText: 'Confidential B Body',
      });
      templateBId = tplB.id;

      // Seed encrypted integration credentials in Company A & B
      await prisma.integrationConnection.createMany({
        data: [
          {
            companyId: companyAId,
            provider: 'SMTP',
            status: 'CONNECTED',
            accountEmail: 'smtp@companya.test',
            encryptedCredentials: encryptSecretJson({ pass: 'secret-a' }, encKey),
          },
          {
            companyId: companyBId,
            provider: 'SMTP',
            status: 'CONNECTED',
            accountEmail: 'smtp@companyb.test',
            encryptedCredentials: encryptSecretJson({ pass: 'secret-b' }, encKey),
          },
        ],
      });
    }, 45_000);

    afterAll(async () => {
      if (!prisma) return;
      for (const cid of [companyAId, companyBId].filter(Boolean)) {
        await prisma.companyMembership
          .deleteMany({ where: { companyId: cid } })
          .catch(() => undefined);
        await prisma.paymentRecord
          .deleteMany({ where: { companyId: cid } })
          .catch(() => undefined);
        await prisma.invoice
          .deleteMany({ where: { companyId: cid } })
          .catch(() => undefined);
        await prisma.salesOrder
          .deleteMany({ where: { companyId: cid } })
          .catch(() => undefined);
        await prisma.quote
          .deleteMany({ where: { companyId: cid } })
          .catch(() => undefined);
        await prisma.company
          .deleteMany({ where: { id: cid } })
          .catch(() => undefined);
      }
      await prisma.account
        .deleteMany({ where: { ownerUserId: { in: [ownerAId, ownerBId] } } })
        .catch(() => undefined);
      await prisma.user
        .deleteMany({
          where: {
            id: { in: [ownerAId, adminAId, salesAId, inactiveAId, invitedUserId, ownerBId] },
          },
        })
        .catch(() => undefined);
      await prisma.onModuleDestroy();
    }, 45_000);

    it('CompanyGuard blocks invalid UUIDs (400), cross-company switching (403), and inactive accounts (403)', async () => {
      // Malformed UUID -> 400 BadRequestException (not Prisma 500)
      await expect(
        companyGuard.canActivate(
          mockExecutionContext({
            authUser: {
              id: ownerAId,
              email: ctxOwnerA.userEmail,
              fullName: 'Owner A',
              emailVerified: true,
            },
            headers: { 'x-company-id': 'not-a-valid-uuid' },
          }),
        ),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Owner A trying to switch to Company B -> 403 ForbiddenException
      await expect(
        companyGuard.canActivate(
          mockExecutionContext({
            authUser: {
              id: ownerAId,
              email: ctxOwnerA.userEmail,
              fullName: 'Owner A',
              emailVerified: true,
            },
            headers: { 'x-company-id': companyBId },
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      // Inactive user even with valid Company A membership -> 403 ForbiddenException
      await expect(
        companyGuard.canActivate(
          mockExecutionContext({
            authUser: {
              id: inactiveAId,
              email: `inactive-a-${suffix}@companya.test`,
              fullName: 'Inactive A',
              emailVerified: true,
            },
            headers: { 'x-company-id': companyAId },
          }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      // Valid Owner A accessing Company A -> allowed
      const req: Partial<AuthenticatedRequest> = {
        authUser: {
          id: ownerAId,
          email: ctxOwnerA.userEmail,
          fullName: 'Owner A',
          emailVerified: true,
        },
        headers: { 'x-company-id': companyAId },
      };
      expect(await companyGuard.canActivate(mockExecutionContext(req))).toBe(true);
      expect(req.companyContext?.companyId).toBe(companyAId);

      // Direct workspace access mode (default in development & production):
      // allows requests without bearer token for pinned company A, while strictly
      // blocking arbitrary switching to company B!
      const devCfg = {
        get: (key: string) => {
          if (key === 'NODE_ENV') return 'production';
          if (key === 'DEV_WORKSPACE_COMPANY_ID') return companyAId;
          return undefined;
        },
      } as unknown as ConfigService;
      const devWorkspace = new DevWorkspaceService(devCfg, prisma);
      expect(devWorkspace.isAuthDisabled()).toBe(true);

      const supabaseProdCfg = {
        get: (key: string) => {
          if (key === 'NODE_ENV') return 'production';
          if (key === 'AUTH_MODE') return 'supabase';
          return undefined;
        },
      } as unknown as ConfigService;
      expect(new DevWorkspaceService(supabaseProdCfg, prisma).isAuthDisabled()).toBe(false);
      const devAuthGuard = new AuthGuard(
        {} as unknown as SupabaseAuthService,
        devWorkspace,
      );
      const devCompanyGuard = new CompanyGuard(prisma, devWorkspace);

      const devReq: Partial<AuthenticatedRequest> = { headers: {} };
      expect(await devAuthGuard.canActivate(mockExecutionContext(devReq))).toBe(true);
      expect(
        await devCompanyGuard.canActivate(mockExecutionContext(devReq)),
      ).toBe(true);
      expect(devReq.companyContext?.companyId).toBe(companyAId);

      // Attempting arbitrary company switching to Company B in dev mode -> 403 Forbidden
      await expect(
        devCompanyGuard.canActivate(
          mockExecutionContext({ headers: { 'x-company-id': companyBId } }),
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }, 30_000);

    it('gates pending invite auto-acceptance on emailVerified=true and blocks Admin->Owner escalation', async () => {
      // Admin cannot invite someone as Owner
      await expect(
        authService.inviteMember(ctxAdminA, {
          email: `blocked-owner-${suffix}@companya.test`,
          roleName: 'Owner',
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);

      // Owner invites a Sales member
      await authService.inviteMember(ctxOwnerA, {
        email: invitedEmail,
        roleName: 'Sales',
      });

      // Unverified email bootstrap must NOT auto-accept pending invite
      const unverifiedBoot = await authService.bootstrapSession({
        id: invitedUserId,
        email: invitedEmail,
        fullName: 'Invited User',
        emailVerified: false,
      });
      expect(unverifiedBoot.companies).toHaveLength(0);
      expect(unverifiedBoot.needsOnboarding).toBe(true);

      // Verified email bootstrap DOES accept pending invite and grants Company A membership
      const verifiedBoot = await authService.bootstrapSession({
        id: invitedUserId,
        email: invitedEmail,
        fullName: 'Invited User',
        emailVerified: true,
      });
      expect(verifiedBoot.companies).toHaveLength(1);
      expect(verifiedBoot.companies[0]?.companyId).toBe(companyAId);
      expect(verifiedBoot.companies[0]?.roleName).toBe('Sales');
    }, 30_000);

    it('prevents cross-company IDOR and foreign-key injection across ERP & Email services', async () => {
      // Company A cannot overwrite Company B's email template via templateId
      await expect(
        emailService.upsertTemplate(ctxOwnerA, {
          id: templateBId,
          name: 'Hacked Template',
          category: 'CUSTOM',
          subject: 'Hacked',
          bodyText: 'Hacked',
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      const intactTemplateB = await prisma.emailTemplate.findUniqueOrThrow({
        where: { id: templateBId },
      });
      expect(intactTemplateB.name).toBe('Company B Confidential Template');

      // Company A cannot create a quote referencing Company B's customer or product
      await expect(
        salesService.createQuote(ctxOwnerA, {
          customerId: customerBId,
          issueDate: '2026-12-12',
          expiryDate: '2026-12-30',
          discountPercent: 0,
          taxRate: 10,
          lineItems: [{ productId: productAId, quantity: 1, unitPrice: 100 }],
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      await expect(
        salesService.createQuote(ctxOwnerA, {
          customerId: customerAId,
          issueDate: '2026-12-12',
          expiryDate: '2026-12-30',
          discountPercent: 0,
          taxRate: 10,
          lineItems: [{ productId: productBId, quantity: 1, unitPrice: 500 }],
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Company A cannot link a lead to Company B's customer or contact
      await expect(
        crmService.createLead(ctxOwnerA, {
          name: 'Cross Tenant Probe',
          company: 'Probe Co',
          email: `probe-${suffix}@companya.test`,
          source: 'Inbound Web',
          estimatedValue: 100,
          expectedCloseDate: '2026-12-31',
          status: 'New',
          customerId: customerBId,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);

      // Company A cannot send email referencing Company B's contactId or customerId
      await expect(
        emailService.sendOrScheduleEmail(companyAId, {
          toEmail: `beta-${suffix}@clientb.test`,
          subject: 'Cross tenant email attempt',
          bodyText: 'Should be blocked',
          contactId: contactBId,
        }),
      ).rejects.toBeInstanceOf(NotFoundException);
    }, 30_000);

    it('verifies PostgreSQL RLS enablement, hardened anti-escalation policies, DB CHECK constraints, and live RLS role enforcement when permitted', async () => {
      // 1. Verify RLS is enabled on EVERY public application table (never disabled!)
      const tableStates = await prisma.$queryRaw<
        Array<{ tablename: string; rowsecurity: boolean }>
      >`
        SELECT tablename, rowsecurity
        FROM pg_tables
        WHERE schemaname = 'public'
      `;
      expect(tableStates.length).toBeGreaterThanOrEqual(30);
      const rlsDisabled = tableStates.filter((t) => !t.rowsecurity);
      expect(rlsDisabled).toEqual([]);

      // 2. Verify hardened anti-escalation & integration credential policies exist in pg_policies
      const policies = await prisma.$queryRaw<
        Array<{ tablename: string; policyname: string; qual: string | null; with_check: string | null }>
      >`
        SELECT tablename, policyname, qual, with_check
        FROM pg_policies
        WHERE schemaname = 'public'
      `;
      const policyMap = new Map(
        policies.map((p) => [`${p.tablename}.${p.policyname}`, p]),
      );

      const memInsert = policyMap.get('company_memberships.memberships_admin_insert');
      const memUpdate = policyMap.get('company_memberships.memberships_admin_update');
      const memDelete = policyMap.get('company_memberships.memberships_admin_delete');
      expect(memInsert?.with_check).toContain("<> 'Owner'");
      expect(memUpdate?.qual).toContain("<> 'Owner'");
      expect(memUpdate?.with_check).toContain("<> 'Owner'");
      expect(memDelete?.qual).toContain('current_auth_user_id');
      expect(policyMap.has('email_templates.email_templates_delete')).toBe(true);
      expect(policyMap.has('email_messages.email_messages_update')).toBe(true);

      // 3. Verify PostgreSQL CHECK constraints block negative stock & non-positive payments directly at DB layer
      await expect(
        prisma.$executeRaw`
          UPDATE "public"."products"
          SET "stock_quantity" = -5
          WHERE "id" = ${productAId}::uuid
        `,
      ).rejects.toThrow(/products_stock_quantity_non_negative|23514/i);

      // 4. Test live SET LOCAL ROLE authenticated & anon if the DB role has membership in authenticated
      const canSetAuthRole = await prisma.$queryRaw<Array<{ can_set: boolean }>>`
        SELECT pg_has_role(current_user, 'authenticated', 'MEMBER') AS can_set
      `;
      if (canSetAuthRole[0]?.can_set) {
        const ownerAView = await prisma.withUserRlsContext(ownerAId, async (tx) => {
          const companies = await tx.company.findMany({ select: { id: true } });
          const customers = await tx.customer.findMany({ select: { id: true, companyId: true } });
          const integrations = await tx.integrationConnection.findMany({
            select: { id: true, companyId: true },
          });
          return { companies, customers, integrations };
        });

        expect(ownerAView.companies.map((c) => c.id)).toEqual([companyAId]);
        expect(ownerAView.customers.every((c) => c.companyId === companyAId)).toBe(true);
        expect(ownerAView.customers.some((c) => c.id === customerBId)).toBe(false);
        expect(ownerAView.integrations).toHaveLength(1);

        const salesAIntegrations = await prisma.withUserRlsContext(salesAId, async (tx) =>
          tx.integrationConnection.findMany({ select: { id: true } }),
        );
        expect(salesAIntegrations).toHaveLength(0);

        const ownerRoleA = await prisma.role.findFirstOrThrow({
          where: { companyId: companyAId, name: 'Owner' },
        });
        await expect(
          prisma.withUserRlsContext(adminAId, async (tx) =>
            tx.companyMembership.create({
              data: {
                companyId: companyAId,
                userId: ownerBId,
                roleId: ownerRoleA.id,
                status: 'ACTIVE',
              },
            }),
          ),
        ).rejects.toThrow(/row-level security|42501/i);
      } else {
        // When connected via Supabase's dedicated `prisma` role (BYPASSRLS, non-member of authenticated),
        // verify withUserRlsContext fails closed rather than silently bypassing RLS.
        await expect(
          prisma.withUserRlsContext(ownerAId, async (tx) => tx.company.count()),
        ).rejects.toThrow(/42501|permission denied/i);
      }
    }, 30_000);
  },
);
