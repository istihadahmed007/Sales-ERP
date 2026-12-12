import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import nodemailer from 'nodemailer';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { encryptSecretJson } from '../src/common/utils/crypto.util';
import type { CompanyContext } from '../src/modules/auth/auth.types';
import { AutomationService } from '../src/modules/automation/automation.service';
import { ContactsService } from '../src/modules/contacts/contacts.service';
import { EmailService } from '../src/modules/email/email.service';
import { PdfService } from '../src/modules/email/pdf.service';
import { ErpCrmService } from '../src/modules/erp/erp-crm.service';
import { ErpSalesService } from '../src/modules/erp/erp-sales.service';
import type { HealthService } from '../src/modules/health/health.service';
import {
  assertSafeSmtpHost,
  IntegrationsService,
} from '../src/modules/integrations/integrations.service';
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

describe('SMTP SSRF Host Guard Units', () => {
  it('blocks loopback, private RFC1918, link-local metadata, and malformed hosts', () => {
    for (const host of [
      'localhost',
      '127.0.0.1',
      '169.254.169.254',
      '10.0.0.5',
      '172.16.0.1',
      '192.168.1.10',
      '::1',
      'metadata.google.internal',
      'bad host/path',
    ]) {
      expect(() => assertSafeSmtpHost(host, false)).toThrow(BadRequestException);
    }

    expect(assertSafeSmtpHost('smtp.mailgun.org', false)).toBe('smtp.mailgun.org');
    expect(assertSafeSmtpHost('127.0.0.1', true)).toBe('127.0.0.1');
  });
});

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabaseUrl)(
  'ERP Concurrency, Financial Invariants & Real Integrations Suite',
  () => {
    let prisma: PrismaService;
    let contactsService: ContactsService;
    let crmService: ErpCrmService;
    let salesService: ErpSalesService;
    let integrationsService: IntegrationsService;
    let emailService: EmailService;
    let automationService: AutomationService;

    const encKey =
      'integration-test-key-0123456789abcdef0123456789abcdef';
    const testAccountId = randomUUID();
    const testCompanyId = randomUUID();
    const testUserId = randomUUID();
    const testRoleId = randomUUID();
    const testMembershipId = randomUUID();
    let ctx: CompanyContext;

    beforeAll(async () => {
      const configStub = {
        get: (key: string) => {
          if (key === 'REDIS_URL') return undefined;
          if (key === 'INTEGRATION_ENCRYPTION_KEY') return encKey;
          if (key === 'APP_URL') return 'https://erp.salesflow.test';
          if (key === 'API_URL') return 'https://api.salesflow.test';
          if (key === 'GOOGLE_CLIENT_ID') return 'test-google-client-id';
          if (key === 'GOOGLE_CLIENT_SECRET') return 'test-google-client-secret';
          if (key === 'ALLOW_PRIVATE_SMTP') return 'false';
          return process.env[key];
        },
      } as unknown as ConfigService;

      prisma = new PrismaService(configStub);
      await prisma.onModuleInit();

      const healthStub = {
        getHealth: vi.fn().mockResolvedValue({
          status: 'ok',
          dependencies: {
            postgres: { status: 'up', latencyMs: 1, detail: 'ok' },
            redis: { status: 'unconfigured', latencyMs: null, detail: 'off' },
          },
        }),
      } as unknown as HealthService;

      contactsService = new ContactsService(prisma);
      integrationsService = new IntegrationsService(
        prisma,
        configStub,
        contactsService,
        healthStub,
      );
      const pdfService = new PdfService(prisma);
      emailService = new EmailService(
        prisma,
        configStub,
        integrationsService,
        pdfService,
      );
      automationService = new AutomationService(prisma, configStub, emailService);
      crmService = new ErpCrmService(prisma, contactsService, automationService);
      salesService = new ErpSalesService(prisma, automationService);

      await prisma.user.create({
        data: {
          id: testUserId,
          email: `ops-${testCompanyId.slice(0, 8)}@salesflow.test`,
          fullName: 'ERP Ops Owner',
        },
      });
      await prisma.account.create({
        data: {
          id: testAccountId,
          name: `Ops Account ${testCompanyId.slice(0, 6)}`,
          ownerUserId: testUserId,
        },
      });
      await prisma.company.create({
        data: {
          id: testCompanyId,
          accountId: testAccountId,
          name: `Ops Co ${testCompanyId.slice(0, 6)}`,
          baseCurrency: 'USD',
          timezone: 'UTC',
          defaultTaxRate: 8,
          defaultPaymentTerms: 'Net 30',
        },
      });
      await prisma.role.create({
        data: {
          id: testRoleId,
          companyId: testCompanyId,
          name: 'Owner',
          scope: 'COMPANY',
          isSystem: true,
        },
      });
      await prisma.companyMembership.create({
        data: {
          id: testMembershipId,
          companyId: testCompanyId,
          userId: testUserId,
          roleId: testRoleId,
          status: 'ACTIVE',
        },
      });

      ctx = {
        companyId: testCompanyId,
        membershipId: testMembershipId,
        roleId: testRoleId,
        roleName: 'Owner',
        userId: testUserId,
        userEmail: `ops-${testCompanyId.slice(0, 8)}@salesflow.test`,
        userName: 'ERP Ops Owner',
        currency: 'USD',
        timezone: 'UTC',
      };
    }, 30_000);

    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    afterAll(async () => {
      if (!prisma) return;
      await prisma.companyMembership
        .deleteMany({ where: { companyId: testCompanyId } })
        .catch(() => undefined);
      await prisma.paymentRecord
        .deleteMany({ where: { companyId: testCompanyId } })
        .catch(() => undefined);
      await prisma.invoice
        .deleteMany({ where: { companyId: testCompanyId } })
        .catch(() => undefined);
      await prisma.salesOrder
        .deleteMany({ where: { companyId: testCompanyId } })
        .catch(() => undefined);
      await prisma.quote
        .deleteMany({ where: { companyId: testCompanyId } })
        .catch(() => undefined);
      await prisma.company
        .deleteMany({ where: { id: testCompanyId } })
        .catch(() => undefined);
      await prisma.account
        .deleteMany({ where: { id: testAccountId } })
        .catch(() => undefined);
      await prisma.user
        .deleteMany({ where: { id: testUserId } })
        .catch(() => undefined);
      await prisma.onModuleDestroy();
    }, 30_000);

    it('recalculates lead follow-up dates and serializes concurrent lead-to-customer conversions', async () => {
      const lead = await crmService.createLead(ctx, {
        name: 'Sadia Khan',
        company: 'Khan Textiles',
        email: `sadia-${testCompanyId.slice(0, 6)}@khantextiles.test`,
        phone: '+8801712345678',
        source: 'Referral',
        estimatedValue: 5000,
        expectedCloseDate: '2026-12-30',
        status: 'Qualified',
      });

      const task1 = await crmService.addFollowUp(ctx, lead.id, {
        title: 'Send technical datasheet',
        dueDate: '2026-12-20',
        priority: 'High',
      });
      const task2 = await crmService.addFollowUp(ctx, lead.id, {
        title: 'Pricing review call',
        dueDate: '2026-12-15',
        priority: 'Urgent',
      });

      let refreshedLead = await prisma.lead.findUniqueOrThrow({
        where: { id: lead.id },
      });
      expect(refreshedLead.nextFollowUp).toBe('2026-12-15');

      // Completing earlier task advances nextFollowUp to 2026-12-20
      await crmService.toggleFollowUp(ctx, task2.id);
      refreshedLead = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
      expect(refreshedLead.nextFollowUp).toBe('2026-12-20');

      // Deleting remaining task clears nextFollowUp
      await crmService.deleteFollowUp(ctx, task1.id);
      refreshedLead = await prisma.lead.findUniqueOrThrow({ where: { id: lead.id } });
      expect(refreshedLead.nextFollowUp).toBe('');

      // Concurrent lead conversions must produce ONLY 1 customer
      const [c1, c2] = await Promise.all([
        crmService.convertLeadToCustomer(ctx, lead.id),
        crmService.convertLeadToCustomer(ctx, lead.id),
      ]);
      expect(c1.customerId).toBe(c2.customerId);

      const matchingCustomers = await prisma.customer.findMany({
        where: {
          companyId: testCompanyId,
          emailNormalized: `sadia-${testCompanyId.slice(0, 6)}@khantextiles.test`,
        },
      });
      expect(matchingCustomers).toHaveLength(1);
    }, 30_000);

    it('validates stock adjustments, prevents negative stock under concurrent orders, and prevents double-restock on cancel', async () => {
      const customer = await crmService.createCustomer(ctx, {
        type: 'company',
        name: 'Warehouse Buyer',
        companyName: 'Concurrent Supply Co',
        email: `concurrent-${testCompanyId.slice(0, 6)}@supply.test`,
        paymentTerms: 'Net 30',
      });

      const product = await salesService.createProduct(ctx, {
        sku: `CONC-${testCompanyId.slice(0, 6)}`,
        name: 'High-Demand Compressor',
        category: 'Equipment',
        unit: 'unit',
        unitPrice: 250,
        cost: 150,
        stockQuantity: 4,
        reorderLevel: 2,
      });

      // Sign & negative stock validations on adjustStock
      await expect(
        salesService.adjustStock(ctx, product.id, {
          type: 'Restock',
          quantityChange: -2,
          reason: 'Invalid negative restock',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await expect(
        salesService.adjustStock(ctx, product.id, {
          type: 'Damage / Shrinkage',
          quantityChange: 2,
          reason: 'Invalid positive shrinkage',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      await expect(
        salesService.adjustStock(ctx, product.id, {
          type: 'Damage / Shrinkage',
          quantityChange: -10,
          reason: 'Exceeds stock',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      // Valid restock +1 -> stock = 5
      await salesService.adjustStock(ctx, product.id, {
        type: 'Restock',
        quantityChange: 1,
        reason: 'Received shipment',
      });

      // Fire 3 concurrent orders each requesting 3 units out of 5 available -> strictly 1 succeeds, 2 fail with 409!
      const results = await Promise.allSettled([
        salesService.createOrder(ctx, {
          customerId: customer.id,
          lineItems: [{ productId: product.id, quantity: 3, unitPrice: 250 }],
        }),
        salesService.createOrder(ctx, {
          customerId: customer.id,
          lineItems: [{ productId: product.id, quantity: 3, unitPrice: 250 }],
        }),
        salesService.createOrder(ctx, {
          customerId: customer.id,
          lineItems: [{ productId: product.id, quantity: 3, unitPrice: 250 }],
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(2);
      for (const rej of rejected) {
        expect((rej as PromiseRejectedResult).reason).toBeInstanceOf(
          ConflictException,
        );
      }

      let freshProd = await prisma.product.findUniqueOrThrow({
        where: { id: product.id },
      });
      expect(freshProd.stockQuantity).toBe(2);

      // Concurrent double-cancellation must restore +3 ONLY ONCE (back to 5, never 8!)
      const wonOrder = (fulfilled[0] as PromiseFulfilledResult<{ id: string }>).value;
      await Promise.all([
        salesService.updateOrderStatus(ctx, wonOrder.id, 'Cancelled'),
        salesService.updateOrderStatus(ctx, wonOrder.id, 'Cancelled'),
      ]);

      freshProd = await prisma.product.findUniqueOrThrow({
        where: { id: product.id },
      });
      expect(freshProd.stockQuantity).toBe(5);
    }, 30_000);

    it('enforces quote conversion lifecycle, invoice uniqueness, and idempotent / duplicate-safe payments', async () => {
      const taxExemptCustomer = await crmService.createCustomer(ctx, {
        type: 'company',
        name: 'Export Buyer',
        companyName: 'Zero-Tax Exports',
        email: `export-${testCompanyId.slice(0, 6)}@exports.test`,
        paymentTerms: 'Net 30',
        taxExempt: true,
      });

      const product = await salesService.createProduct(ctx, {
        sku: `QFIN-${testCompanyId.slice(0, 6)}`,
        name: 'Precision Sensor',
        category: 'Sensors',
        unit: 'unit',
        unitPrice: 125,
        cost: 70,
        stockQuantity: 20,
        reorderLevel: 5,
      });

      // Rejected quote cannot be converted
      const rejectedQuote = await salesService.createQuote(ctx, {
        customerId: taxExemptCustomer.id,
        issueDate: '2026-12-12',
        expiryDate: '2026-12-31',
        status: 'Rejected',
        discountPercent: 0,
        taxRate: 15, // Must be overridden to 0 for tax-exempt customer!
        lineItems: [{ productId: product.id, quantity: 2, unitPrice: 125 }],
      });
      expect(Number(rejectedQuote.taxRate)).toBe(0);
      expect(Number(rejectedQuote.total)).toBe(250);

      await expect(
        salesService.convertQuoteToOrder(ctx, rejectedQuote.id),
      ).rejects.toBeInstanceOf(ConflictException);

      // Accepted quote converts cleanly once even under concurrent requests
      const acceptedQuote = await salesService.createQuote(ctx, {
        customerId: taxExemptCustomer.id,
        issueDate: '2026-12-12',
        expiryDate: '2026-12-31',
        status: 'Accepted',
        discountPercent: 0,
        taxRate: 0,
        lineItems: [{ productId: product.id, quantity: 4, unitPrice: 125 }],
      });

      const convResults = await Promise.allSettled([
        salesService.convertQuoteToOrder(ctx, acceptedQuote.id),
        salesService.convertQuoteToOrder(ctx, acceptedQuote.id),
      ]);
      const convOk = convResults.filter((r) => r.status === 'fulfilled');
      const convErr = convResults.filter((r) => r.status === 'rejected');
      expect(convOk).toHaveLength(1);
      expect(convErr).toHaveLength(1);

      const order = (convOk[0] as PromiseFulfilledResult<{ id: string }>).value;

      // Converted quote cannot be edited
      await expect(
        salesService.updateQuote(ctx, acceptedQuote.id, { notes: 'Tamper after convert' }),
      ).rejects.toBeInstanceOf(ConflictException);

      // Invoice date validation (dueDate < issueDate -> 400)
      await expect(
        salesService.createInvoiceFromOrder(ctx, order.id, {
          issueDate: '2026-12-15',
          dueDate: '2026-12-10',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Create valid invoice, then ensure duplicate invoice per order is rejected
      const invoice = await salesService.createInvoiceFromOrder(ctx, order.id, {
        issueDate: '2026-12-12',
        dueDate: '2026-12-30',
      });
      await expect(
        salesService.createInvoiceFromOrder(ctx, order.id, {
          issueDate: '2026-12-12',
          dueDate: '2026-12-30',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      // Invoiced order cannot be cancelled
      await expect(
        salesService.updateOrderStatus(ctx, order.id, 'Cancelled'),
      ).rejects.toBeInstanceOf(ConflictException);

      // Payment on Draft invoice is rejected
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: 'Draft' },
      });
      await expect(
        salesService.recordPayment(ctx, invoice.id, {
          amount: 100,
          date: '2026-12-12',
          method: 'Wire Transfer',
          reference: 'WT-DRAFT',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      // Issue invoice (Draft -> Unpaid)
      await prisma.invoice.update({
        where: { id: invoice.id },
        data: { status: 'Unpaid' },
      });

      // Partial payment with Idempotency-Key ($200 of $500)
      const idemKey = `pay-idem-${randomUUID()}`;
      const p1 = await salesService.recordPayment(ctx, invoice.id, {
        amount: 200,
        date: '2026-12-12',
        method: 'Wire Transfer',
        reference: 'WT-PARTIAL-1',
        idempotencyKey: idemKey,
      });
      expect(Number(p1.invoice.balanceDue)).toBe(300);

      // Replay with same Idempotency-Key + same payload returns cached payment (no duplicate!)
      const p1Replay = await salesService.recordPayment(ctx, invoice.id, {
        amount: 200,
        date: '2026-12-12',
        method: 'Wire Transfer',
        reference: 'WT-PARTIAL-1',
        idempotencyKey: idemKey,
      });
      expect(p1Replay.payment.id).toBe(p1.payment.id);
      expect(Number(p1Replay.invoice.balanceDue)).toBe(300);

      // Reuse same Idempotency-Key with DIFFERENT payload -> 409 ConflictException
      await expect(
        salesService.recordPayment(ctx, invoice.id, {
          amount: 150,
          date: '2026-12-12',
          method: 'Wire Transfer',
          reference: 'WT-PARTIAL-1',
          idempotencyKey: idemKey,
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      // Exact-reference duplicate payment without Idempotency-Key -> 409 ConflictException
      await expect(
        salesService.recordPayment(ctx, invoice.id, {
          amount: 200,
          date: '2026-12-12',
          method: 'Wire Transfer',
          reference: 'WT-PARTIAL-1',
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      // Verify only 1 payment row exists so far
      const payRows = await prisma.paymentRecord.findMany({
        where: { invoiceId: invoice.id },
      });
      expect(payRows).toHaveLength(1);
    }, 30_000);

    it('verifies SMTP handshake failures & test email delivery, Gmail failure handling, Google Contacts 410 sync/export, unsubscribe compliance, and automation retries', async () => {
      // 1. SMTP verification failure must reject cleanly and NOT mark connection CONNECTED
      const verifyMock = vi
        .fn()
        .mockRejectedValueOnce(new Error('535 5.7.8 Authentication credentials invalid'));
      const sendMailMock = vi.fn().mockResolvedValue({ messageId: '<test-smtp-1@salesflow.test>' });
      const closeMock = vi.fn();
      vi.spyOn(nodemailer, 'createTransport').mockReturnValue({
        verify: verifyMock,
        sendMail: sendMailMock,
        close: closeMock,
      } as unknown as ReturnType<typeof nodemailer.createTransport>);

      await expect(
        integrationsService.saveSmtpConfig(ctx, {
          host: 'smtp.mailgun.org',
          port: 587,
          secure: false,
          user: 'postmaster@salesflow.test',
          pass: 'wrong-pass',
          fromEmail: 'billing@salesflow.test',
          fromName: 'Ops Co Billing',
        }),
      ).rejects.toThrow(/Authentication credentials invalid/i);

      // Valid SMTP verify succeeds and test email uses Nodemailer transport
      verifyMock.mockResolvedValueOnce(true);
      const savedSmtp = await integrationsService.saveSmtpConfig(ctx, {
        host: 'smtp.mailgun.org',
        port: 587,
        secure: false,
        user: 'postmaster@salesflow.test',
        pass: 'valid-pass',
        fromEmail: 'billing@salesflow.test',
        fromName: 'Ops Co Billing',
      });
      expect(savedSmtp.ok).toBe(true);

      const testEmailRes = await integrationsService.sendSmtpTestEmail(
        ctx,
        'recipient@client.test',
      );
      expect(testEmailRes.messageId).toBe('<test-smtp-1@salesflow.test>');
      expect(sendMailMock).toHaveBeenCalledTimes(1);

      // 2. Gmail failure marks EmailMessage FAILED (never stuck SENDING)
      await prisma.integrationConnection.upsert({
        where: {
          companyId_provider: { companyId: testCompanyId, provider: 'GMAIL' },
        },
        create: {
          companyId: testCompanyId,
          provider: 'GMAIL',
          status: 'CONNECTED',
          accountEmail: 'sales@ops.test',
          encryptedCredentials: encryptSecretJson(
            {
              accessToken: 'ya29.fake-access',
              refreshToken: '1//fake-refresh',
              expiresAt: Date.now() + 3600_000,
            },
            encKey,
          ),
        },
        update: {
          status: 'CONNECTED',
          encryptedCredentials: encryptSecretJson(
            {
              accessToken: 'ya29.fake-access',
              refreshToken: '1//fake-refresh',
              expiresAt: Date.now() + 3600_000,
            },
            encKey,
          ),
        },
      });

      const fetchMock = vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { message: 'Daily Gmail quota exceeded' } }), {
          status: 429,
          headers: { 'content-type': 'application/json' },
        }),
      );
      vi.stubGlobal('fetch', fetchMock);

      const gmailFail = await emailService.sendOrScheduleEmail(testCompanyId, {
        provider: 'GMAIL',
        toEmail: 'buyer@client.test',
        subject: 'Quote Follow-up',
        bodyText: 'Checking in on your quote.',
      });
      expect(gmailFail.status).toBe('FAILED');
      expect(gmailFail.lastError).toContain('Daily Gmail quota exceeded');

      // 3. Google Contacts Sync with expired syncToken (410 GONE) recovers via full sync + Export
      await prisma.integrationConnection.upsert({
        where: {
          companyId_provider: {
            companyId: testCompanyId,
            provider: 'GOOGLE_CONTACTS',
          },
        },
        create: {
          companyId: testCompanyId,
          provider: 'GOOGLE_CONTACTS',
          status: 'CONNECTED',
          accountEmail: 'contacts@ops.test',
          syncCursor: 'expired-sync-token-123',
          encryptedCredentials: encryptSecretJson(
            {
              accessToken: 'ya29.contacts-access',
              refreshToken: '1//contacts-refresh',
              expiresAt: Date.now() + 3600_000,
            },
            encKey,
          ),
        },
        update: {
          status: 'CONNECTED',
          syncCursor: 'expired-sync-token-123',
        },
      });

      const googleFetch = vi
        .fn()
        // First call with stale syncToken returns 410 GONE
        .mockResolvedValueOnce(
          new Response(JSON.stringify({ error: { message: 'Sync token expired' } }), {
            status: 410,
            headers: { 'content-type': 'application/json' },
          }),
        )
        // Automatic retry without syncToken returns active contact + deleted contact
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              connections: [
                {
                  resourceName: 'people/c1001',
                  etag: 'etag-1',
                  names: [{ displayName: 'Nabila Hasan' }],
                  emailAddresses: [{ value: 'nabila@partner.test' }],
                  phoneNumbers: [{ canonicalForm: '+8801811223344' }],
                  organizations: [{ name: 'Partner Imports', title: 'Director' }],
                },
                {
                  resourceName: 'people/c_deleted',
                  metadata: { deleted: true },
                  names: [{ displayName: 'Deleted Contact' }],
                },
              ],
              nextSyncToken: 'fresh-sync-token-456',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        )
        // Export call to People API createContact
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({
              resourceName: 'people/c_exported_99',
              etag: 'etag-exp-99',
            }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          ),
        );
      vi.stubGlobal('fetch', googleFetch);

      const syncRes = await integrationsService.syncGoogleContacts(ctx, false);
      expect(syncRes.importedCount).toBe(1);
      expect(syncRes.skippedCount).toBe(1);

      const updatedConn = await prisma.integrationConnection.findUniqueOrThrow({
        where: {
          companyId_provider: {
            companyId: testCompanyId,
            provider: 'GOOGLE_CONTACTS',
          },
        },
      });
      expect(updatedConn.syncCursor).toBe('fresh-sync-token-456');

      // Create a manual contact without googleResourceName and export it
      const localContact = await contactsService.createManual(ctx, {
        fullName: 'Local Export Contact',
        companyName: 'Export Target Ltd',
        email: `export-contact-${testCompanyId.slice(0, 6)}@target.test`,
      });
      const exportRes = await integrationsService.exportContactsToGoogle(ctx, [
        localContact.id,
      ]);
      expect(exportRes.exportedCount).toBe(1);
      const exportedRow = await prisma.contact.findUniqueOrThrow({
        where: { id: localContact.id },
      });
      expect(exportedRow.googleResourceName).toBe('people/c_exported_99');

      // 4. Two-step scanner-safe Unsubscribe compliance (GET preview doesn't mutate; POST mutates across entities)
      const unsubToken = exportedRow.unsubscribeToken!;
      const preview = await contactsService.previewUnsubscribeToken(unsubToken);
      expect(preview.valid).toBe(true);
      expect(preview.alreadyUnsubscribed).toBe(false);
      const stillSubscribed = await prisma.contact.findUniqueOrThrow({
        where: { id: localContact.id },
      });
      expect(stillSubscribed.marketingOptIn).toBe(true);

      const unsub = await contactsService.processUnsubscribeToken(unsubToken);
      expect(unsub.unsubscribed).toBe(true);
      const nowUnsubscribed = await prisma.contact.findUniqueOrThrow({
        where: { id: localContact.id },
      });
      expect(nowUnsubscribed.marketingOptIn).toBe(false);
      expect(nowUnsubscribed.unsubscribedAt).not.toBeNull();

      // 5. Automation duplicate job prevention, retry failure throwing, live consent re-check & consent revocation
      await automationService.updateConfig(ctx, {
        autoSendCustomerEmailsApproved: true,
        confirmAutoEmailConsent: true,
        enableNewLeadNotification: true,
        newLeadAutoEmail: true,
      });

      // Mock email failure -> executeAutomationJob MUST mark job FAILED and throw (for BullMQ retry)
      vi.spyOn(emailService, 'sendOrScheduleEmail').mockResolvedValueOnce({
        id: randomUUID(),
        status: 'FAILED',
        providerMessageId: null,
        lastError: 'SMTP 421 temporary failure',
      } as never);

      const failEntityId = randomUUID();
      const failJob = await prisma.automationJob.create({
        data: {
          companyId: testCompanyId,
          ruleKey: 'new_lead',
          dedupeKey: `retry-test-${randomUUID()}`,
          entityType: 'lead',
          entityId: failEntityId,
          status: 'PENDING',
        },
      });

      await expect(
        automationService.executeAutomationJob({
          jobId: failJob.id,
          companyId: testCompanyId,
          ruleKey: 'new_lead',
          entityType: 'lead',
          entityId: failEntityId,
          title: 'New lead retry test',
          description: 'Testing BullMQ retry propagation',
          recipientEmail: 'retry-target@client.test',
          marketingOptIn: true,
          autoEmailEnabled: true,
          templateKey: 'welcome',
        }),
      ).rejects.toThrow(/SMTP 421 temporary failure/i);

      const failedJobRow = await prisma.automationJob.findUniqueOrThrow({
        where: { id: failJob.id },
      });
      expect(failedJobRow.status).toBe('FAILED');
      expect(failedJobRow.lastError).toContain('SMTP 421 temporary failure');

      // Live DB consent re-check: job created with marketingOptIn=true for a contact that is NOW unsubscribed -> skipped!
      const sendSpy = vi.spyOn(emailService, 'sendOrScheduleEmail');
      sendSpy.mockClear();
      const liveConsentJob = await prisma.automationJob.create({
        data: {
          companyId: testCompanyId,
          ruleKey: 'new_lead',
          dedupeKey: `live-consent-${randomUUID()}`,
          entityType: 'contact',
          entityId: localContact.id,
          status: 'PENDING',
        },
      });
      await automationService.executeAutomationJob({
        jobId: liveConsentJob.id,
        companyId: testCompanyId,
        ruleKey: 'new_lead',
        entityType: 'contact',
        entityId: localContact.id,
        title: 'Stale consent snapshot',
        description: 'Contact unsubscribed after enqueue',
        contactId: localContact.id,
        recipientEmail: exportedRow.email,
        marketingOptIn: true,
        autoEmailEnabled: true,
        templateKey: 'welcome',
      });
      expect(sendSpy).not.toHaveBeenCalled();

      // Revoking master consent auto-clears all per-rule auto-email flags
      const revokedCfg = await automationService.updateConfig(ctx, {
        autoSendCustomerEmailsApproved: false,
      });
      expect(revokedCfg.autoSendCustomerEmailsApproved).toBe(false);
      expect(revokedCfg.newLeadAutoEmail).toBe(false);
    }, 45_000);
  },
);
