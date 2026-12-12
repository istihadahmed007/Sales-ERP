import { BadRequestException, Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import {
  PAYMENT_TERMS,
  type ErpWorkspaceSnapshot,
  type PaymentTerms,
  type SystemRoleName,
} from '@salesflow/shared-types';
import {
  getPhoneMatchVariants,
  isIdentifiableSeedRecord,
  isSeededRepName,
  normalizeEmail,
  normalizePhone,
  roundCurrency,
  todayISOInTimezone,
} from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { AutomationService } from '../automation/automation.service';
import { ContactsService } from '../contacts/contacts.service';
import { EmailService } from '../email/email.service';
import { PrismaService } from '../prisma/prisma.service';
import { deriveInvoiceStatus } from './erp-math';

@Injectable()
export class ErpWorkspaceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contactsService: ContactsService,
    private readonly emailService: EmailService,
    private readonly automationService: AutomationService,
  ) {}

  async getSnapshot(ctx: CompanyContext): Promise<ErpWorkspaceSnapshot> {
    const [
      company,
      memberships,
      contacts,
      leads,
      followUps,
      customers,
      products,
      stockAdjustments,
      quotes,
      orders,
      invoices,
      activities,
      emailTemplates,
      recentEmails,
      automationConfig,
      automationLogs,
    ] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: ctx.companyId } }),
      this.prisma.companyMembership.findMany({
        where: { companyId: ctx.companyId, status: 'ACTIVE' },
        include: { user: true, role: true },
        orderBy: { createdAt: 'asc' },
      }),
      this.contactsService.list(ctx),
      this.prisma.lead.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.followUpTask.findMany({
        where: { companyId: ctx.companyId },
        orderBy: [{ completed: 'asc' }, { dueDate: 'asc' }],
      }),
      this.prisma.customer.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.product.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { sku: 'asc' },
      }),
      this.prisma.stockAdjustment.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
      this.prisma.quote.findMany({
        where: { companyId: ctx.companyId },
        include: { lineItems: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.salesOrder.findMany({
        where: { companyId: ctx.companyId },
        include: { lineItems: { orderBy: { sortOrder: 'asc' } } },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.invoice.findMany({
        where: { companyId: ctx.companyId },
        include: {
          lineItems: { orderBy: { sortOrder: 'asc' } },
          payments: { orderBy: { createdAt: 'desc' } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      this.prisma.activityLog.findMany({
        where: { companyId: ctx.companyId },
        orderBy: { createdAt: 'desc' },
        take: 150,
      }),
      this.emailService.listTemplates(ctx.companyId),
      this.emailService.listMessages(ctx.companyId),
      this.automationService.getConfig(ctx.companyId),
      this.automationService.listLogs(ctx.companyId),
    ]);

    const today = todayISOInTimezone(company.timezone);
    const teamMembers = memberships.map((m) => ({
      membershipId: m.id,
      userId: m.userId,
      email: m.user.email,
      fullName: m.user.fullName,
      roleName: m.role.name as SystemRoleName,
      status: m.status,
      jobTitle: m.jobTitle,
    }));

    return {
      settings: {
        companyId: company.id,
        companyName: company.name,
        legalName: company.legalName ?? company.name,
        taxId: company.taxId ?? '',
        companyAddress: company.address ?? '',
        companyPhone: company.phone ?? '',
        companyEmail: company.email ?? '',
        currency: company.baseCurrency,
        timezone: company.timezone,
        defaultTaxRate: Number(company.defaultTaxRate),
        defaultPaymentTerms: (company.defaultPaymentTerms || 'Net 30') as PaymentTerms,
        reps: teamMembers.map((m) => m.fullName),
        teamMembers,
        currentUser: ctx.userName,
        currentUserRole: ctx.roleName,
        automation: automationConfig,
      },
      contacts,
      leads: leads.map((l) => ({
        id: l.id,
        name: l.name,
        company: l.companyName,
        email: l.email,
        phone: l.phone,
        source: l.source as ErpWorkspaceSnapshot['leads'][number]['source'],
        owner: l.owner,
        ownerUserId: l.ownerUserId,
        contactId: l.contactId,
        estimatedValue: Number(l.estimatedValue),
        expectedCloseDate: l.expectedCloseDate,
        status: l.status as ErpWorkspaceSnapshot['leads'][number]['status'],
        notes: l.notes,
        nextFollowUp: l.nextFollowUp,
        customerId: l.customerId,
        archived: l.archived,
        marketingOptIn: l.marketingOptIn,
        unsubscribedAt: l.unsubscribedAt?.toISOString() ?? null,
        manuallyEditedFields: l.manuallyEditedFields ?? [],
        lastActivityAt: l.lastActivityAt.toISOString(),
        createdAt: l.createdAt.toISOString(),
        updatedAt: l.updatedAt.toISOString(),
      })),
      followUps: followUps.map((f) => ({
        id: f.id,
        leadId: f.leadId,
        title: f.title,
        dueDate: f.dueDate,
        priority: f.priority as ErpWorkspaceSnapshot['followUps'][number]['priority'],
        owner: f.owner,
        completed: f.completed,
        completedAt: f.completedAt?.toISOString() ?? null,
        createdAt: f.createdAt.toISOString(),
      })),
      customers: customers.map((c) => ({
        id: c.id,
        accountCode: c.accountCode,
        contactId: c.contactId,
        type: c.type as 'company' | 'individual',
        name: c.name,
        companyName: c.companyName,
        email: c.email,
        phone: c.phone,
        billingAddress: c.billingAddress,
        shippingAddress: c.shippingAddress,
        paymentTerms: c.paymentTerms as PaymentTerms,
        taxExempt: c.taxExempt,
        assignedRep: c.assignedRep,
        assignedUserId: c.assignedUserId,
        status: c.status as 'Active' | 'Inactive',
        marketingOptIn: c.marketingOptIn,
        unsubscribedAt: c.unsubscribedAt?.toISOString() ?? null,
        manuallyEditedFields: c.manuallyEditedFields ?? [],
        notes: c.notes,
        createdAt: c.createdAt.toISOString(),
        updatedAt: c.updatedAt.toISOString(),
      })),
      products: products.map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        category: p.category,
        unit: p.unit,
        unitPrice: Number(p.unitPrice),
        cost: Number(p.cost),
        stockQuantity: p.stockQuantity,
        reorderLevel: p.reorderLevel,
        active: p.active,
        updatedAt: p.updatedAt.toISOString(),
      })),
      stockAdjustments: stockAdjustments.map((s) => ({
        id: s.id,
        productId: s.productId,
        sku: s.sku,
        productName: s.productName,
        type: s.type as ErpWorkspaceSnapshot['stockAdjustments'][number]['type'],
        quantityChange: s.quantityChange,
        previousQuantity: s.previousQuantity,
        newQuantity: s.newQuantity,
        reason: s.reason,
        referenceId: s.referenceId,
        performedBy: s.performedBy,
        createdAt: s.createdAt.toISOString(),
      })),
      quotes: quotes.map((q) => ({
        id: q.id,
        quoteNumber: q.quoteNumber,
        customerId: q.customerId,
        contactId: q.contactId,
        leadId: q.leadId,
        owner: q.owner,
        issueDate: q.issueDate,
        expiryDate: q.expiryDate,
        status: q.status as ErpWorkspaceSnapshot['quotes'][number]['status'],
        lineItems: q.lineItems.map((li) => ({
          id: li.id,
          productId: li.productId,
          sku: li.sku,
          productName: li.productName,
          unit: li.unit,
          quantity: li.quantity,
          unitPrice: Number(li.unitPrice),
          lineTotal: Number(li.lineTotal),
        })),
        subtotal: Number(q.subtotal),
        discountPercent: Number(q.discountPercent),
        discountAmount: Number(q.discountAmount),
        taxRate: Number(q.taxRate),
        taxAmount: Number(q.taxAmount),
        total: Number(q.total),
        notes: q.notes,
        convertedOrderId: q.convertedOrderId,
        createdAt: q.createdAt.toISOString(),
        updatedAt: q.updatedAt.toISOString(),
      })),
      orders: orders.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        customerId: o.customerId,
        contactId: o.contactId,
        quoteId: o.quoteId,
        quoteNumber: o.quoteNumber,
        owner: o.owner,
        orderDate: o.orderDate,
        status: o.status as ErpWorkspaceSnapshot['orders'][number]['status'],
        paymentStatus: o.paymentStatus as ErpWorkspaceSnapshot['orders'][number]['paymentStatus'],
        deliveryStatus: o.deliveryStatus as ErpWorkspaceSnapshot['orders'][number]['deliveryStatus'],
        lineItems: o.lineItems.map((li) => ({
          id: li.id,
          productId: li.productId,
          sku: li.sku,
          productName: li.productName,
          unit: li.unit,
          quantity: li.quantity,
          unitPrice: Number(li.unitPrice),
          lineTotal: Number(li.lineTotal),
        })),
        subtotal: Number(o.subtotal),
        discountPercent: Number(o.discountPercent),
        discountAmount: Number(o.discountAmount),
        taxRate: Number(o.taxRate),
        taxAmount: Number(o.taxAmount),
        total: Number(o.total),
        notes: o.notes,
        createdAt: o.createdAt.toISOString(),
        updatedAt: o.updatedAt.toISOString(),
      })),
      invoices: invoices.map((i) => {
        const total = Number(i.total);
        const amountPaid = Number(i.amountPaid);
        const balanceDue = Number(i.balanceDue);
        return {
          id: i.id,
          invoiceNumber: i.invoiceNumber,
          orderId: i.orderId,
          orderNumber: i.orderNumber,
          customerId: i.customerId,
          contactId: i.contactId,
          issueDate: i.issueDate,
          dueDate: i.dueDate,
          status: deriveInvoiceStatus(
            { status: i.status, dueDate: i.dueDate, total, amountPaid, balanceDue },
            today,
          ),
          lineItems: i.lineItems.map((li) => ({
            id: li.id,
            productId: li.productId,
            sku: li.sku,
            productName: li.productName,
            unit: li.unit,
            quantity: li.quantity,
            unitPrice: Number(li.unitPrice),
            lineTotal: Number(li.lineTotal),
          })),
          subtotal: Number(i.subtotal),
          discountAmount: Number(i.discountAmount),
          taxAmount: Number(i.taxAmount),
          total,
          amountPaid,
          balanceDue,
          payments: i.payments.map((p) => ({
            id: p.id,
            invoiceId: p.invoiceId,
            amount: Number(p.amount),
            date: p.date,
            method: p.method as ErpWorkspaceSnapshot['invoices'][number]['payments'][number]['method'],
            reference: p.reference,
            notes: p.notes,
            recordedBy: p.recordedBy,
            createdAt: p.createdAt.toISOString(),
          })),
          notes: i.notes,
          createdAt: i.createdAt.toISOString(),
          updatedAt: i.updatedAt.toISOString(),
        };
      }),
      activities: activities.map((a) => ({
        id: a.id,
        entityType: a.entityType as ErpWorkspaceSnapshot['activities'][number]['entityType'],
        entityId: a.entityId,
        customerId: a.customerId,
        contactId: a.contactId,
        title: a.title,
        description: a.description,
        actor: a.actor,
        createdAt: a.createdAt.toISOString(),
      })),
      emailTemplates,
      recentEmails,
      automationLogs,
    };
  }

  async updateCompanySettings(
    ctx: CompanyContext,
    input: {
      companyName?: string;
      legalName?: string;
      taxId?: string;
      companyAddress?: string;
      companyPhone?: string;
      companyEmail?: string;
      currency?: string;
      timezone?: string;
      defaultTaxRate?: number;
      defaultPaymentTerms?: string;
    },
  ) {
    if (input.companyName !== undefined && !input.companyName.trim()) {
      throw new BadRequestException('Company name cannot be empty.');
    }
    if (
      input.defaultTaxRate !== undefined &&
      (!Number.isFinite(input.defaultTaxRate) ||
        input.defaultTaxRate < 0 ||
        input.defaultTaxRate > 100)
    ) {
      throw new BadRequestException('Default tax rate must be between 0% and 100%.');
    }

    let validatedCurrency: string | undefined;
    if (input.currency !== undefined) {
      const code = input.currency.trim().toUpperCase();
      if (!/^[A-Z]{3}$/.test(code)) {
        throw new BadRequestException(
          'Currency must be a valid 3-letter ISO 4217 code.',
        );
      }
      try {
        new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
      } catch {
        throw new BadRequestException(`Unsupported currency "${code}".`);
      }
      validatedCurrency = code;
    }

    let validatedTimezone: string | undefined;
    if (input.timezone !== undefined) {
      const tz = input.timezone.trim();
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: tz });
      } catch {
        throw new BadRequestException(`Invalid IANA timezone "${tz}".`);
      }
      validatedTimezone = tz;
    }

    if (
      input.defaultPaymentTerms !== undefined &&
      !PAYMENT_TERMS.includes(input.defaultPaymentTerms as PaymentTerms)
    ) {
      throw new BadRequestException(
        `Invalid default payment terms "${input.defaultPaymentTerms}".`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      const updated = await tx.company.update({
        where: { id: ctx.companyId },
        data: {
          ...(input.companyName !== undefined
            ? { name: input.companyName.trim() }
            : {}),
          ...(input.legalName !== undefined
            ? { legalName: input.legalName.trim() || null }
            : {}),
          ...(input.taxId !== undefined
            ? { taxId: input.taxId.trim() || null }
            : {}),
          ...(input.companyAddress !== undefined
            ? { address: input.companyAddress.trim() || null }
            : {}),
          ...(input.companyPhone !== undefined
            ? { phone: input.companyPhone.trim() || null }
            : {}),
          ...(input.companyEmail !== undefined
            ? { email: input.companyEmail.trim() || null }
            : {}),
          ...(validatedCurrency !== undefined
            ? { baseCurrency: validatedCurrency }
            : {}),
          ...(validatedTimezone !== undefined
            ? { timezone: validatedTimezone }
            : {}),
          ...(input.defaultTaxRate !== undefined
            ? { defaultTaxRate: input.defaultTaxRate }
            : {}),
          ...(input.defaultPaymentTerms !== undefined
            ? { defaultPaymentTerms: input.defaultPaymentTerms }
            : {}),
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'system',
          entityId: ctx.companyId,
          title: 'Company settings updated',
          description: `Updated profile (${updated.name}, ${updated.baseCurrency}, ${updated.timezone}).`,
          actor: ctx.userName,
        },
      });

      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: 'company.settings_updated',
          entityType: 'company',
          entityId: ctx.companyId,
          afterJson: {
            name: updated.name,
            baseCurrency: updated.baseCurrency,
            timezone: updated.timezone,
            defaultTaxRate: Number(updated.defaultTaxRate),
            defaultPaymentTerms: updated.defaultPaymentTerms,
          },
        },
      });
    });

    return { ok: true };
  }

  /**
   * Imports genuine user-created LocalStorage records after stripping any identifiable seeded fixtures.
   * Never imports Northstar Wholesale Supply fixtures.
   */
  async importFilteredLocalStorage(
    ctx: CompanyContext,
    rawLegacy: Record<string, unknown>,
  ) {
    const rawCustomers = Array.isArray(rawLegacy.customers)
      ? (rawLegacy.customers as Array<Record<string, unknown>>)
      : [];
    const rawLeads = Array.isArray(rawLegacy.leads)
      ? (rawLegacy.leads as Array<Record<string, unknown>>)
      : [];
    const rawProducts = Array.isArray(rawLegacy.products)
      ? (rawLegacy.products as Array<Record<string, unknown>>)
      : [];

    const validCustomers = rawCustomers.filter(
      (c) => !isIdentifiableSeedRecord('customer', c),
    );
    const validLeads = rawLeads.filter(
      (l) => !isIdentifiableSeedRecord('lead', l),
    );
    const validProducts = rawProducts.filter(
      (p) => !isIdentifiableSeedRecord('product', p),
    );

    let importedCustomers = 0;
    let importedLeads = 0;
    let importedProducts = 0;

    await this.prisma.$transaction(async (tx) => {
      let customerCount = await tx.customer.count({
        where: { companyId: ctx.companyId },
      });

      for (const c of validCustomers) {
        const name = String(c.name ?? '').trim();
        const companyName = String(c.companyName ?? '').trim();
        if (!name && !companyName) continue;
        const email = String(c.email ?? '').trim();
        const phone = String(c.phone ?? '').trim();
        const emailNormalized = normalizeEmail(email);
        const phoneNormalized = normalizePhone(phone);

        const requestedCode = String(c.accountCode ?? '').trim();
        let accountCode = requestedCode;
        if (requestedCode) {
          const exists = await tx.customer.findUnique({
            where: {
              companyId_accountCode: { companyId: ctx.companyId, accountCode: requestedCode },
            },
          });
          if (exists) continue;
        } else {
          customerCount += 1;
          accountCode = `CUST-${String(customerCount).padStart(4, '0')}`;
          while (
            await tx.customer.findUnique({
              where: {
                companyId_accountCode: { companyId: ctx.companyId, accountCode },
              },
            })
          ) {
            customerCount += 1;
            accountCode = `CUST-${String(customerCount).padStart(4, '0')}`;
          }
        }

        let contactId: string | null = null;
        if (emailNormalized || phoneNormalized) {
          const phoneVariants = getPhoneMatchVariants(phoneNormalized);
          const contact = await tx.contact.findFirst({
            where: {
              companyId: ctx.companyId,
              OR: [
                ...(emailNormalized ? [{ emailNormalized }] : []),
                ...(phoneVariants.length > 0
                  ? [{ phoneNormalized: { in: phoneVariants } }]
                  : []),
              ],
            },
          });
          if (contact) {
            contactId = contact.id;
          } else {
            const createdContact = await tx.contact.create({
              data: {
                companyId: ctx.companyId,
                fullName: name || companyName,
                companyName: companyName || null,
                email: email || null,
                emailNormalized,
                phone: phone || null,
                phoneNormalized,
                unsubscribeToken: randomBytes(24).toString('hex'),
                source: 'CRM_MIGRATION',
              },
            });
            contactId = createdContact.id;
          }
        }

        const rep = String(c.assignedRep ?? '');
        await tx.customer.create({
          data: {
            companyId: ctx.companyId,
            contactId,
            accountCode,
            type: c.type === 'individual' ? 'individual' : 'company',
            name: name || companyName,
            companyName,
            email,
            emailNormalized,
            phone,
            phoneNormalized,
            billingAddress: String(c.billingAddress ?? ''),
            shippingAddress: String(c.shippingAddress ?? ''),
            paymentTerms: String(c.paymentTerms ?? 'Net 30'),
            taxExempt: Boolean(c.taxExempt),
            assignedRep: isSeededRepName(rep) ? ctx.userName : rep || ctx.userName,
            status: c.status === 'Inactive' ? 'Inactive' : 'Active',
            notes: String(c.notes ?? ''),
          },
        });
        importedCustomers += 1;
      }

      for (const p of validProducts) {
        const sku = String(p.sku ?? '').trim().toUpperCase();
        const name = String(p.name ?? '').trim();
        if (!sku || !name) continue;
        const existing = await tx.product.findUnique({
          where: { companyId_sku: { companyId: ctx.companyId, sku } },
        });
        if (existing) continue;
        const safePrice = Number(p.unitPrice ?? 0);
        const safeCost = Number(p.cost ?? 0);
        const safeStock = Number(p.stockQuantity ?? 0);
        const safeReorder = Number(p.reorderLevel ?? 0);
        await tx.product.create({
          data: {
            companyId: ctx.companyId,
            sku,
            name,
            category: String(p.category ?? 'General'),
            unit: String(p.unit ?? 'Unit'),
            unitPrice: roundCurrency(
              Number.isFinite(safePrice) ? Math.max(0, safePrice) : 0,
              ctx.currency,
            ),
            cost: roundCurrency(
              Number.isFinite(safeCost) ? Math.max(0, safeCost) : 0,
              ctx.currency,
            ),
            stockQuantity: Number.isFinite(safeStock)
              ? Math.max(0, Math.floor(safeStock))
              : 0,
            reorderLevel: Number.isFinite(safeReorder)
              ? Math.max(0, Math.floor(safeReorder))
              : 0,
            active: p.active !== false,
          },
        });
        importedProducts += 1;
      }

      for (const l of validLeads) {
        const name = String(l.name ?? '').trim();
        const companyName = String(l.company ?? '').trim();
        if (!name && !companyName) continue;
        const rep = String(l.owner ?? '');
        const leadEmail = String(l.email ?? '').trim();
        const leadPhone = String(l.phone ?? '').trim();
        const leadEmailNorm = normalizeEmail(leadEmail);
        const leadPhoneNorm = normalizePhone(leadPhone);
        const safeEst = Number(l.estimatedValue ?? 0);

        let leadContactId: string | null = null;
        if (leadEmailNorm || leadPhoneNorm) {
          const phoneVariants = getPhoneMatchVariants(leadPhoneNorm);
          const existingContact = await tx.contact.findFirst({
            where: {
              companyId: ctx.companyId,
              OR: [
                ...(leadEmailNorm ? [{ emailNormalized: leadEmailNorm }] : []),
                ...(phoneVariants.length > 0
                  ? [{ phoneNormalized: { in: phoneVariants } }]
                  : []),
              ],
            },
          });
          if (existingContact) {
            leadContactId = existingContact.id;
          } else {
            const createdContact = await tx.contact.create({
              data: {
                companyId: ctx.companyId,
                fullName: name || companyName,
                companyName: companyName || null,
                email: leadEmail || null,
                emailNormalized: leadEmailNorm,
                phone: leadPhone || null,
                phoneNormalized: leadPhoneNorm,
                unsubscribeToken: randomBytes(24).toString('hex'),
                source: 'CRM_MIGRATION',
              },
            });
            leadContactId = createdContact.id;
          }
        }

        await tx.lead.create({
          data: {
            companyId: ctx.companyId,
            contactId: leadContactId,
            name: name || companyName,
            companyName: companyName || name,
            email: leadEmail,
            emailNormalized: leadEmailNorm,
            phone: leadPhone,
            phoneNormalized: leadPhoneNorm,
            source: String(l.source ?? 'Inbound Web'),
            owner: isSeededRepName(rep) ? ctx.userName : rep || ctx.userName,
            estimatedValue: roundCurrency(
              Number.isFinite(safeEst) ? Math.max(0, safeEst) : 0,
              ctx.currency,
            ),
            expectedCloseDate: String(l.expectedCloseDate ?? ''),
            status: String(l.status ?? 'New'),
            notes: String(l.notes ?? ''),
            nextFollowUp: String(l.nextFollowUp ?? ''),
            archived: Boolean(l.archived),
          },
        });
        importedLeads += 1;
      }

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'system',
          entityId: ctx.companyId,
          title: 'LocalStorage legacy data migrated',
          description: `Imported ${importedCustomers} customers, ${importedProducts} products, and ${importedLeads} leads (all seeded fixtures excluded).`,
          actor: ctx.userName,
        },
      });
    });

    return {
      importedCustomers,
      importedProducts,
      importedLeads,
      discardedSeedCount:
        rawCustomers.length -
        validCustomers.length +
        (rawProducts.length - validProducts.length) +
        (rawLeads.length - validLeads.length),
    };
  }
}
