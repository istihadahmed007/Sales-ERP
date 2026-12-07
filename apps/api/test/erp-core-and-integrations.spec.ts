import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  decryptSecretJson,
  encryptSecretJson,
} from '../src/common/utils/crypto.util';
import {
  diffDaysBetween,
  getDueDaysForTerms,
  isIdentifiableSeedRecord,
  isSeededRepName,
  normalizeEmail,
  normalizePhone,
  roundCurrency,
  todayISOInTimezone,
} from '../src/common/utils/normalization.util';
import type { CompanyContext } from '../src/modules/auth/auth.types';
import { AutomationService } from '../src/modules/automation/automation.service';
import { ContactsService } from '../src/modules/contacts/contacts.service';
import {
  buildRawMimeMessage,
  interpolateTemplate,
  type EmailService,
} from '../src/modules/email/email.service';
import { PdfService } from '../src/modules/email/pdf.service';
import { ErpCrmService } from '../src/modules/erp/erp-crm.service';
import {
  calculateDocumentTotals,
  deriveInvoiceStatus,
  deriveOrderPaymentStatus,
} from '../src/modules/erp/erp-math';
import { ErpSalesService } from '../src/modules/erp/erp-sales.service';
import { PrismaService } from '../src/modules/prisma/prisma.service';

// Load root .env when executed directly by Vitest outside Nest runtime
function hydrateDatabaseUrlFromRootEnv() {
  if (process.env.DATABASE_URL) return;
  try {
    const envPath = path.resolve(__dirname, '../../../.env');
    const raw = readFileSync(envPath, 'utf8');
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
    // No .env present in CI unless env vars are injected directly
  }
}

hydrateDatabaseUrlFromRootEnv();

describe('Security, Normalization, Math & Email Formatting Units', () => {
  it('encrypts and decrypts integration secrets with AES-256-GCM and rejects tampering', () => {
    const secret =
      '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
    const payload = {
      accessToken: 'ya29.real-token',
      refreshToken: '1//09real-refresh',
      smtpPass: 'super-secret-smtp-password',
    };

    const ciphertext = encryptSecretJson(payload, secret);
    expect(ciphertext.startsWith('v1.')).toBe(true);
    expect(ciphertext).not.toContain('super-secret-smtp-password');

    const decoded = decryptSecretJson<typeof payload>(ciphertext, secret);
    expect(decoded).toEqual(payload);

    // Wrong key must fail authentication tag verification
    expect(() =>
      decryptSecretJson(
        ciphertext,
        'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210',
      ),
    ).toThrow();
  });

  it('normalizes email & phone numbers and accurately identifies Northstar seed fixtures only', () => {
    expect(normalizeEmail('  Owner@Example.COM  ')).toBe('owner@example.com');
    expect(normalizeEmail('not-an-email')).toBeNull();
    expect(normalizePhone('+1 (555) 202-3344')).toBe('+15552023344');
    expect(normalizePhone('123')).toBeNull();
    expect(diffDaysBetween('2026-12-01', '2026-12-08')).toBe(7);
    expect(getDueDaysForTerms('Net 15')).toBe(15);
    expect(getDueDaysForTerms('Due on Receipt')).toBe(0);
    expect(todayISOInTimezone('UTC', new Date('2026-12-07T08:00:00Z'))).toBe(
      '2026-12-07',
    );

    expect(
      isIdentifiableSeedRecord('customer', {
        id: 'cust-1',
        companyName: 'FreshCart Regional Grocers',
      }),
    ).toBe(true);
    expect(
      isIdentifiableSeedRecord('customer', {
        id: 'cust-real-99',
        companyName: 'Dhaka Precision Logistics Ltd.',
        email: 'procurement@dhakalogistics.example',
      }),
    ).toBe(false);
    expect(isSeededRepName('Maya Lin')).toBe(true);
    expect(isSeededRepName('Istihad Ahmed')).toBe(false);
  });

  it('calculates document totals and derives invoice & payment statuses accurately', () => {
    const totals = calculateDocumentTotals(
      [
        { quantity: 3, unitPrice: 120.5 },
        { quantity: 2, unitPrice: 49.25 },
      ],
      10,
      8.5,
    );
    expect(totals.subtotal).toBe(roundCurrency(361.5 + 98.5));
    expect(totals.discountAmount).toBe(46);
    expect(totals.taxableSubtotal).toBe(414);
    expect(totals.taxAmount).toBe(35.19);
    expect(totals.total).toBe(449.19);

    expect(
      deriveInvoiceStatus(
        {
          status: 'Unpaid',
          dueDate: '2026-12-01',
          total: 500,
          amountPaid: 0,
          balanceDue: 500,
        },
        '2026-12-07',
      ),
    ).toBe('Overdue');

    expect(
      deriveInvoiceStatus(
        {
          status: 'Unpaid',
          dueDate: '2026-12-20',
          total: 500,
          amountPaid: 200,
          balanceDue: 300,
        },
        '2026-12-07',
      ),
    ).toBe('Partially Paid');

    expect(
      deriveOrderPaymentStatus({
        total: 500,
        amountPaid: 500,
        balanceDue: 0,
      }),
    ).toBe('Paid');
  });

  it('interpolates templates and formats RFC-compliant multipart MIME emails with PDF attachments', () => {
    const rendered = interpolateTemplate(
      'Hello {{recipientName}}, Quote {{documentNumber}} total {{total}}.',
      {
        recipientName: 'Tariq',
        documentNumber: 'QT-2026-0001',
        total: '$1,250.00',
      },
    );
    expect(rendered).toBe('Hello Tariq, Quote QT-2026-0001 total $1,250.00.');

    const rawMime = buildRawMimeMessage({
      from: 'Sales <sales@company.com>',
      to: 'buyer@client.com',
      subject: 'Quotation QT-2026-0001',
      text: rendered,
      html: `<p>${rendered}</p>`,
      attachment: {
        filename: 'QT-2026-0001.pdf',
        content: Buffer.from('%PDF-1.4\ntest-pdf', 'utf8'),
        contentType: 'application/pdf',
      },
    });
    expect(rawMime).toContain('multipart/mixed');
    expect(rawMime).toContain('filename="QT-2026-0001.pdf"');
    expect(rawMime).toContain('Content-Transfer-Encoding: base64');
  });

  it('renders a real binary PDF buffer for a quote via PdfService', async () => {
    const fakePrisma = {
      quote: {
        findFirst: vi.fn().mockResolvedValue({
          id: 'q-1',
          quoteNumber: 'QT-2026-0009',
          status: 'Sent',
          issueDate: '2026-12-07',
          expiryDate: '2026-12-21',
          owner: 'Nadia Karim',
          subtotal: 1000,
          discountAmount: 50,
          taxAmount: 95,
          total: 1045,
          notes: 'Delivery within 5 business days.',
          company: {
            name: 'Apex Hardware Exports',
            legalName: 'Apex Hardware Exports Ltd.',
            taxId: 'BIN-9988',
            email: 'billing@apex.example',
            phone: '+8801700000000',
            address: 'Gulshan Ave, Dhaka',
            baseCurrency: 'BDT',
          },
          customer: {
            name: 'Hasan Mahmud',
            companyName: 'Metro Builders',
            email: 'hasan@metro.example',
            phone: '+8801800000000',
            billingAddress: 'Banani, Dhaka',
            shippingAddress: 'Uttara Warehouse, Dhaka',
            paymentTerms: 'Net 30',
          },
          lineItems: [
            {
              sku: 'HDW-500',
              productName: 'Industrial Fastener Box',
              unit: 'box',
              quantity: 10,
              unitPrice: 100,
              lineTotal: 1000,
            },
          ],
        }),
      },
    } as unknown as PrismaService;

    const pdfService = new PdfService(fakePrisma);
    const { filename, buffer } = await pdfService.generateQuotePdf(
      'comp-1',
      'q-1',
    );
    expect(filename).toBe('QT-2026-0009.pdf');
    expect(buffer.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(buffer.byteLength).toBeGreaterThan(500);
  });
});

const hasDatabaseUrl = Boolean(process.env.DATABASE_URL);

describe.skipIf(!hasDatabaseUrl)(
  'Real PostgreSQL Transactions, Contacts Dedupe & Automation Integration Tests',
  () => {
    let prisma: PrismaService;
    let contactsService: ContactsService;
    let crmService: ErpCrmService;
    let salesService: ErpSalesService;
    let automationService: AutomationService;
    let mockEmailService: {
      sendOrScheduleEmail: ReturnType<typeof vi.fn>;
      createTemplate?: ReturnType<typeof vi.fn>;
    };

    const testAccountId = randomUUID();
    const testCompanyId = randomUUID();
    const testUserId = randomUUID();
    const testRoleId = randomUUID();
    const testMembershipId = randomUUID();
    let ctx: CompanyContext;

    beforeAll(async () => {
      const configStub = {
        get: (key: string) =>
          key === 'REDIS_URL' ? undefined : process.env[key],
      } as unknown as ConfigService;

      prisma = new PrismaService(configStub);
      await prisma.onModuleInit();

      mockEmailService = {
        sendOrScheduleEmail: vi.fn().mockResolvedValue({
          status: 'SENT',
          providerMessageId: 'test-msg-id',
          lastError: null,
        }),
      };

      contactsService = new ContactsService(prisma);
      automationService = new AutomationService(
        prisma,
        configStub,
        mockEmailService as unknown as EmailService,
      );
      crmService = new ErpCrmService(
        prisma,
        contactsService,
        automationService,
      );
      salesService = new ErpSalesService(prisma, automationService);

      await prisma.user.create({
        data: {
          id: testUserId,
          email: `test-owner-${testCompanyId.slice(0, 8)}@salesflow.test`,
          fullName: 'Integration Test Owner',
        },
      });

      await prisma.account.create({
        data: {
          id: testAccountId,
          name: `Test Account ${testCompanyId.slice(0, 6)}`,
          ownerUserId: testUserId,
        },
      });

      await prisma.company.create({
        data: {
          id: testCompanyId,
          accountId: testAccountId,
          name: `Test Co ${testCompanyId.slice(0, 6)}`,
          baseCurrency: 'USD',
          timezone: 'UTC',
          defaultTaxRate: 10,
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
        userEmail: `test-owner-${testCompanyId.slice(0, 8)}@salesflow.test`,
        userName: 'Integration Test Owner',
        currency: 'USD',
        timezone: 'UTC',
      };
    }, 30_000);

    afterAll(async () => {
      if (prisma) {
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
      }
    }, 30_000);

    it(
      'deduplicates contacts by normalized email/phone and protects manually edited CRM fields',
      async () => {
      const created = await contactsService.createManual(ctx, {
        fullName: 'Manual Edited Buyer',
        companyName: 'Real Logistics Ltd',
        email: 'Buyer.Team@RealLogistics.example',
        phone: '+1 (415) 890-1234',
        notes: 'Manually verified procurement contact',
      });

      expect(created.emailNormalized).toBe('buyer.team@reallogistics.example');
      expect(created.phoneNormalized).toBe('+14158901234');
      expect(created.manuallyEditedFields).toContain('fullName');

      // Sync same contact by differently cased email WITHOUT overwriteManual -> must NOT overwrite fullName
      const syncProtected = await contactsService.upsertWithDedupe(
        testCompanyId,
        {
          fullName: 'Google Synced Override Name',
          jobTitle: 'VP Supply Chain',
          email: 'buyer.team@reallogistics.example',
        },
        { source: 'GOOGLE_CONTACTS', overwriteManual: false },
      );

      expect(syncProtected.action).toBe('updated');
      expect(syncProtected.contact.id).toBe(created.id);
      expect(syncProtected.contact.fullName).toBe('Manual Edited Buyer');
      expect(syncProtected.contact.jobTitle).toBe('VP Supply Chain');
      expect(syncProtected.skippedManualFields).toContain('fullName');

      // Explicit overwriteManual: true updates even manually edited fields
      const syncForced = await contactsService.upsertWithDedupe(
        testCompanyId,
        {
          fullName: 'Updated By Permission',
          phone: '415-890-1234',
        },
        { source: 'CSV_IMPORT', overwriteManual: true },
      );

      expect(syncForced.contact.id).toBe(created.id);
      expect(syncForced.contact.fullName).toBe('Updated By Permission');
    }, 30_000);

    it(
      'enforces atomic inventory allocation, oversell rollback, cancellation restock, and transactional payments',
      async () => {
      const customer = await crmService.createCustomer(ctx, {
        type: 'company',
        name: 'Amina Rahman',
        companyName: 'Rahman Distribution',
        email: 'amina@rahman.example',
        phone: '+8801711223344',
        paymentTerms: 'Net 15',
      });

      const product = await salesService.createProduct(ctx, {
        sku: 'TEST-VALVE-01',
        name: 'Brass Control Valve',
        category: 'Industrial',
        unit: 'unit',
        unitPrice: 100,
        cost: 60,
        stockQuantity: 10,
        reorderLevel: 3,
      });

      // Allocate 4 units -> stock must drop atomically to 6
      const order1 = await salesService.createOrder(ctx, {
        customerId: customer.id,
        taxRate: 0,
        discountPercent: 0,
        lineItems: [{ productId: product.id, quantity: 4, unitPrice: 100 }],
      });

      let freshProduct = await prisma.product.findUniqueOrThrow({
        where: { id: product.id },
      });
      expect(freshProduct.stockQuantity).toBe(6);

      // Oversell attempt for 7 units when 6 remain -> must throw ConflictException and keep stock at 6
      await expect(
        salesService.createOrder(ctx, {
          customerId: customer.id,
          lineItems: [{ productId: product.id, quantity: 7, unitPrice: 100 }],
        }),
      ).rejects.toBeInstanceOf(ConflictException);

      freshProduct = await prisma.product.findUniqueOrThrow({
        where: { id: product.id },
      });
      expect(freshProduct.stockQuantity).toBe(6);

      // Place a second valid order for 2 units (stock -> 4) & cancel order1 (stock -> 8)
      const order2 = await salesService.createOrder(ctx, {
        customerId: customer.id,
        taxRate: 0,
        discountPercent: 0,
        lineItems: [{ productId: product.id, quantity: 2, unitPrice: 100 }],
      });
      await salesService.updateOrderStatus(ctx, order1.id, 'Cancelled');

      freshProduct = await prisma.product.findUniqueOrThrow({
        where: { id: product.id },
      });
      expect(freshProduct.stockQuantity).toBe(8);

      // Invoice order2 ($200 total), record partial payment ($80), block overpayment ($150), then settle ($120)
      const invoice = await salesService.createInvoiceFromOrder(ctx, order2.id, {
        issueDate: '2026-12-07',
        dueDate: '2026-12-22',
      });
      expect(Number(invoice.total)).toBe(200);

      const partial = await salesService.recordPayment(ctx, invoice.id, {
        amount: 80,
        date: '2026-12-07',
        method: 'Wire Transfer',
        reference: 'WT-1001',
      });
      expect(Number(partial.invoice.balanceDue)).toBe(120);
      expect(partial.invoice.status).toBe('Partially Paid');

      await expect(
        salesService.recordPayment(ctx, invoice.id, {
          amount: 150,
          date: '2026-12-07',
          method: 'Wire Transfer',
          reference: 'WT-OVERPAY',
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      const finalPay = await salesService.recordPayment(ctx, invoice.id, {
        amount: 120,
        date: '2026-12-07',
        method: 'Wire Transfer',
        reference: 'WT-1002',
      });
      expect(Number(finalPay.invoice.balanceDue)).toBe(0);
      expect(finalPay.invoice.status).toBe('Paid');

      const freshOrder2 = await prisma.salesOrder.findUniqueOrThrow({
        where: { id: order2.id },
      });
      expect(freshOrder2.paymentStatus).toBe('Paid');
    }, 45_000);

    it(
      'requires explicit consent before auto-emailing and skips unsubscribed contacts during automation runs',
      async () => {
      // Attempting to enable newLeadAutoEmail without explicit consent confirmation must fail
      await expect(
        automationService.updateConfig(ctx, {
          newLeadAutoEmail: true,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);

      // Approve automatic customer emails explicitly
      const cfg = await automationService.updateConfig(ctx, {
        autoSendCustomerEmailsApproved: true,
        confirmAutoEmailConsent: true,
        enableNewLeadNotification: true,
        newLeadAutoEmail: true,
        enableLowStockAlert: true,
      });
      expect(cfg.autoSendCustomerEmailsApproved).toBe(true);
      expect(cfg.newLeadAutoEmail).toBe(true);

      // Create 1 unsubscribed lead + 1 opted-in lead
      const unsubscribedLead = await crmService.createLead(ctx, {
        name: 'Opted Out Lead',
        company: 'Quiet Co',
        email: 'optedout@quiet.example',
        source: 'Inbound Web',
        estimatedValue: 1500,
        expectedCloseDate: '2026-12-31',
        status: 'New',
        marketingOptIn: false,
      });

      const optedInLead = await crmService.createLead(ctx, {
        name: 'Opted In Lead',
        company: 'Active Co',
        email: 'optedin@active.example',
        source: 'Inbound Web',
        estimatedValue: 3000,
        expectedCloseDate: '2026-12-31',
        status: 'New',
        marketingOptIn: true,
      });

      // Seed a low-stock SKU to verify scheduled cycle picks up new alerts without duplicating createLead jobs
      await salesService.createProduct(ctx, {
        sku: 'LOW-STOCK-TEST',
        name: 'Low Stock Sensor',
        category: 'Sensors',
        unit: 'unit',
        unitPrice: 50,
        cost: 20,
        stockQuantity: 1,
        reorderLevel: 5,
      });

      const firstCycle =
        await automationService.runCompanyAutomationCycle(testCompanyId);
      expect(firstCycle.evaluatedAlerts).toBeGreaterThanOrEqual(3);
      expect(firstCycle.newlyQueuedJobs).toBe(1);

      // Idempotency / duplicate prevention: running immediately again must queue 0 duplicate jobs
      const secondCycle =
        await automationService.runCompanyAutomationCycle(testCompanyId);
      expect(secondCycle.newlyQueuedJobs).toBe(0);

      // Verify execution logs show opted-out lead was skipped for email and opted-in lead triggered email
      const logs = await prisma.automationExecutionLog.findMany({
        where: { companyId: testCompanyId },
      });
      const skippedOptOut = logs.find(
        (l) =>
          l.entityId === unsubscribedLead.id &&
          l.actionType === 'SKIPPED_CONSENT',
      );
      const sentOptIn = logs.find(
        (l) =>
          l.entityId === optedInLead.id && l.actionType === 'EMAIL_SENT',
      );

      expect(skippedOptOut?.status).toBe('SKIPPED');
      expect(sentOptIn?.status).toBe('SUCCEEDED');
      expect(mockEmailService.sendOrScheduleEmail).toHaveBeenCalledTimes(1);
      expect(mockEmailService.sendOrScheduleEmail).toHaveBeenCalledWith(
        testCompanyId,
        expect.objectContaining({
          toEmail: 'optedin@active.example',
        }),
      );
    }, 45_000);
  },
);
