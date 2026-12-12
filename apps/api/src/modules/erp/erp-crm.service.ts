import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import type {
  LeadStage,
  PaymentTerms,
  TaskPriority,
} from '@salesflow/shared-types';
import {
  formatMoneyWithCurrency,
  normalizeEmail,
  normalizePhone,
  roundCurrency,
} from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { AutomationService } from '../automation/automation.service';
import { ContactsService } from '../contacts/contacts.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ErpCrmService {
  private readonly logger = new Logger(ErpCrmService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly contactsService: ContactsService,
    private readonly automationService: AutomationService,
  ) {}

  private async verifyTenantContact(
    companyId: string,
    contactId: string | null | undefined,
  ): Promise<string | null> {
    if (!contactId) return null;
    const existing = await this.prisma.contact.findFirst({
      where: { id: contactId, companyId },
    });
    if (!existing) {
      throw new NotFoundException('Referenced contact not found in this company.');
    }
    return existing.id;
  }

  private async verifyTenantCustomer(
    companyId: string,
    customerId: string | null | undefined,
  ): Promise<string | null> {
    if (!customerId) return null;
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, companyId },
    });
    if (!existing) {
      throw new NotFoundException('Referenced customer not found in this company.');
    }
    return existing.id;
  }

  private async ensureLinkedContact(
    companyId: string,
    payload: {
      contactId?: string | null;
      fullName: string;
      companyName?: string;
      email?: string;
      phone?: string;
      address?: string;
    },
  ): Promise<string | null> {
    if (payload.contactId) {
      return this.verifyTenantContact(companyId, payload.contactId);
    }
    const emailNorm = normalizeEmail(payload.email);
    const phoneNorm = normalizePhone(payload.phone);
    if (!emailNorm && !phoneNorm) return null;

    const upserted = await this.contactsService.upsertWithDedupe(
      companyId,
      {
        fullName: payload.fullName,
        companyName: payload.companyName || null,
        email: payload.email || null,
        phone: payload.phone || null,
        address: payload.address || null,
      },
      { source: 'MANUAL', overwriteManual: false },
    );
    return upserted.contact.id;
  }

  private async recalculateLeadNextFollowUp(
    tx: Prisma.TransactionClient,
    leadId: string,
  ): Promise<string> {
    const earliestOpen = await tx.followUpTask.findFirst({
      where: { leadId, completed: false },
      orderBy: { dueDate: 'asc' },
      select: { dueDate: true },
    });
    const nextDate = earliestOpen?.dueDate ?? '';
    await tx.lead.update({
      where: { id: leadId },
      data: {
        nextFollowUp: nextDate,
        lastActivityAt: new Date(),
      },
    });
    return nextDate;
  }

  private async syncMarketingConsentAcrossEntities(
    tx: Prisma.TransactionClient,
    companyId: string,
    marketingOptIn: boolean,
    opts: { contactId?: string | null; emailNormalized?: string | null },
  ): Promise<void> {
    const unsubscribedAt = marketingOptIn ? null : new Date();
    if (opts.contactId) {
      await tx.contact.updateMany({
        where: { id: opts.contactId, companyId },
        data: { marketingOptIn, unsubscribedAt },
      });
    }
    if (opts.emailNormalized) {
      await tx.contact.updateMany({
        where: { companyId, emailNormalized: opts.emailNormalized },
        data: { marketingOptIn, unsubscribedAt },
      });
      await tx.customer.updateMany({
        where: { companyId, emailNormalized: opts.emailNormalized },
        data: { marketingOptIn, unsubscribedAt },
      });
      await tx.lead.updateMany({
        where: { companyId, emailNormalized: opts.emailNormalized },
        data: { marketingOptIn, unsubscribedAt },
      });
    }
  }

  private async allocateCustomerAccountCode(
    tx: Prisma.TransactionClient,
    companyId: string,
  ): Promise<string> {
    const count = await tx.customer.count({ where: { companyId } });
    let seq = count + 1;
    let accountCode = `CUST-${String(seq).padStart(4, '0')}`;
    while (
      await tx.customer.findUnique({
        where: { companyId_accountCode: { companyId, accountCode } },
      })
    ) {
      seq += 1;
      accountCode = `CUST-${String(seq).padStart(4, '0')}`;
    }
    return accountCode;
  }

  async createLead(
    ctx: CompanyContext,
    input: {
      name: string;
      company: string;
      email?: string;
      phone?: string;
      source: string;
      owner?: string;
      estimatedValue: number;
      expectedCloseDate: string;
      status: LeadStage;
      notes?: string;
      nextFollowUp?: string;
      customerId?: string | null;
      contactId?: string | null;
      marketingOptIn?: boolean;
    },
  ) {
    if (!input.name?.trim() && !input.company?.trim()) {
      throw new BadRequestException('Lead name or company name is required.');
    }

    const verifiedCustomerId = await this.verifyTenantCustomer(
      ctx.companyId,
      input.customerId,
    );
    const contactId = await this.ensureLinkedContact(ctx.companyId, {
      contactId: input.contactId,
      fullName: input.name.trim(),
      companyName: input.company.trim(),
      email: input.email,
      phone: input.phone,
    });

    const lead = await this.prisma.$transaction(async (tx) => {
      const emailNormalized = normalizeEmail(input.email);
      const marketingOptIn = input.marketingOptIn ?? true;
      const created = await tx.lead.create({
        data: {
          companyId: ctx.companyId,
          contactId,
          customerId: verifiedCustomerId,
          name: input.name.trim(),
          companyName: input.company.trim(),
          email: input.email?.trim() ?? '',
          emailNormalized,
          phone: input.phone?.trim() ?? '',
          phoneNormalized: normalizePhone(input.phone),
          source: input.source,
          owner: input.owner?.trim() || ctx.userName,
          ownerUserId: ctx.userId,
          estimatedValue: roundCurrency(
            Number(input.estimatedValue) || 0,
            ctx.currency,
          ),
          expectedCloseDate: input.expectedCloseDate ?? '',
          status: input.status,
          notes: input.notes?.trim() ?? '',
          nextFollowUp: input.nextFollowUp ?? '',
          marketingOptIn,
          unsubscribedAt: marketingOptIn ? null : new Date(),
          manuallyEditedFields: ['name', 'company', 'email', 'phone'],
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'lead',
          entityId: created.id,
          customerId: created.customerId,
          contactId: created.contactId,
          title: `Lead added: ${created.companyName}`,
          description: `${created.name} assigned to ${created.owner} (${formatMoneyWithCurrency(Number(created.estimatedValue), ctx.currency)}).`,
          actor: ctx.userName,
        },
      });

      return created;
    });

    const cfg = await this.automationService.getConfig(ctx.companyId);
    if (cfg.enableNewLeadNotification) {
      await this.automationService
        .enqueueRuleEvent(ctx.companyId, {
          ruleKey: 'new_lead',
          dedupeKey: `new_lead:${lead.id}`,
          entityType: 'lead',
          entityId: lead.id,
          title: `New lead created: ${lead.companyName}`,
          description: `${lead.name} entered via ${lead.source}.`,
          leadId: lead.id,
          contactId: lead.contactId,
          recipientEmail: lead.email || null,
          marketingOptIn: lead.marketingOptIn,
          unsubscribedAt: lead.unsubscribedAt?.toISOString() ?? null,
          templateKey: 'welcome',
          autoEmailEnabled: cfg.newLeadAutoEmail,
        })
        .catch((err) => {
          this.logger.warn(
            `Failed to enqueue new_lead automation for lead ${lead.id}: ${err instanceof Error ? err.message : String(err)}`,
          );
        });
    }

    return lead;
  }

  async updateLead(
    ctx: CompanyContext,
    leadId: string,
    input: Partial<{
      name: string;
      company: string;
      email: string;
      phone: string;
      source: string;
      owner: string;
      estimatedValue: number;
      expectedCloseDate: string;
      status: LeadStage;
      notes: string;
      nextFollowUp: string;
      customerId: string | null;
      contactId: string | null;
      archived: boolean;
      marketingOptIn: boolean;
    }>,
  ) {
    const existing = await this.prisma.lead.findFirst({
      where: { id: leadId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Lead not found.');

    const verifiedCustomerId =
      input.customerId !== undefined
        ? await this.verifyTenantCustomer(ctx.companyId, input.customerId)
        : undefined;
    const verifiedContactId =
      input.contactId !== undefined
        ? await this.verifyTenantContact(ctx.companyId, input.contactId)
        : undefined;

    return this.prisma.$transaction(async (tx) => {
      const nextEmailNormalized =
        input.email !== undefined
          ? normalizeEmail(input.email)
          : existing.emailNormalized;

      const updated = await tx.lead.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.company !== undefined
            ? { companyName: input.company.trim() }
            : {}),
          ...(input.email !== undefined
            ? {
                email: input.email.trim(),
                emailNormalized: nextEmailNormalized,
              }
            : {}),
          ...(input.phone !== undefined
            ? {
                phone: input.phone.trim(),
                phoneNormalized: normalizePhone(input.phone),
              }
            : {}),
          ...(input.source !== undefined ? { source: input.source } : {}),
          ...(input.owner !== undefined ? { owner: input.owner.trim() } : {}),
          ...(input.estimatedValue !== undefined
            ? {
                estimatedValue: roundCurrency(
                  Number(input.estimatedValue) || 0,
                  ctx.currency,
                ),
              }
            : {}),
          ...(input.expectedCloseDate !== undefined
            ? { expectedCloseDate: input.expectedCloseDate }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
          ...(input.nextFollowUp !== undefined
            ? { nextFollowUp: input.nextFollowUp }
            : {}),
          ...(verifiedCustomerId !== undefined
            ? { customerId: verifiedCustomerId }
            : {}),
          ...(verifiedContactId !== undefined
            ? { contactId: verifiedContactId }
            : {}),
          ...(input.archived !== undefined ? { archived: input.archived } : {}),
          ...(input.marketingOptIn !== undefined
            ? {
                marketingOptIn: input.marketingOptIn,
                unsubscribedAt: input.marketingOptIn ? null : new Date(),
              }
            : {}),
          lastActivityAt: new Date(),
        },
      });

      if (input.marketingOptIn !== undefined) {
        await this.syncMarketingConsentAcrossEntities(
          tx,
          ctx.companyId,
          input.marketingOptIn,
          {
            contactId: updated.contactId,
            emailNormalized: updated.emailNormalized,
          },
        );
      }

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'lead',
          entityId: updated.id,
          customerId: updated.customerId,
          contactId: updated.contactId,
          title: `Lead updated: ${updated.companyName}`,
          description: `Status: ${updated.status} (${formatMoneyWithCurrency(Number(updated.estimatedValue), ctx.currency)}).`,
          actor: ctx.userName,
        },
      });

      return updated;
    });
  }

  async deleteLead(ctx: CompanyContext, leadId: string) {
    const existing = await this.prisma.lead.findFirst({
      where: { id: leadId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Lead not found.');
    await this.prisma.$transaction(async (tx) => {
      await tx.lead.delete({ where: { id: existing.id } });
      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'lead',
          entityId: existing.id,
          customerId: existing.customerId,
          contactId: existing.contactId,
          title: `Lead deleted: ${existing.companyName}`,
          description: `Removed lead ${existing.name}.`,
          actor: ctx.userName,
        },
      });
    });
    return { deleted: true };
  }

  async addFollowUp(
    ctx: CompanyContext,
    leadId: string,
    input: { title: string; dueDate: string; priority: TaskPriority; owner?: string },
  ) {
    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, companyId: ctx.companyId },
    });
    if (!lead) throw new NotFoundException('Lead not found.');

    const task = await this.prisma.$transaction(async (tx) => {
      const created = await tx.followUpTask.create({
        data: {
          companyId: ctx.companyId,
          leadId: lead.id,
          title: input.title.trim(),
          dueDate: input.dueDate,
          priority: input.priority,
          owner: input.owner?.trim() || lead.owner || ctx.userName,
        },
      });
      await this.recalculateLeadNextFollowUp(tx, lead.id);
      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'lead',
          entityId: lead.id,
          customerId: lead.customerId,
          contactId: lead.contactId,
          title: `Follow-up scheduled for ${lead.companyName}`,
          description: `${created.title} (due ${created.dueDate}).`,
          actor: ctx.userName,
        },
      });
      return created;
    });
    return task;
  }

  async toggleFollowUp(ctx: CompanyContext, taskId: string) {
    const existing = await this.prisma.followUpTask.findFirst({
      where: { id: taskId, companyId: ctx.companyId },
      include: { lead: true },
    });
    if (!existing) throw new NotFoundException('Follow-up task not found.');

    const completed = !existing.completed;
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.followUpTask.update({
        where: { id: existing.id },
        data: {
          completed,
          completedAt: completed ? new Date() : null,
        },
      });
      await this.recalculateLeadNextFollowUp(tx, existing.leadId);
      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'lead',
          entityId: existing.leadId,
          contactId: existing.lead.contactId,
          title: completed
            ? `Completed follow-up: ${existing.title}`
            : `Reopened follow-up: ${existing.title}`,
          description: `Lead: ${existing.lead.companyName}`,
          actor: ctx.userName,
        },
      });
      return row;
    });
  }

  async deleteFollowUp(ctx: CompanyContext, taskId: string) {
    const existing = await this.prisma.followUpTask.findFirst({
      where: { id: taskId, companyId: ctx.companyId },
      include: { lead: true },
    });
    if (!existing) throw new NotFoundException('Follow-up task not found.');
    await this.prisma.$transaction(async (tx) => {
      await tx.followUpTask.delete({ where: { id: existing.id } });
      await this.recalculateLeadNextFollowUp(tx, existing.leadId);
      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'lead',
          entityId: existing.leadId,
          contactId: existing.lead.contactId,
          title: `Deleted follow-up: ${existing.title}`,
          description: `Lead: ${existing.lead.companyName}`,
          actor: ctx.userName,
        },
      });
    });
    return { deleted: true };
  }

  async convertLeadToCustomer(ctx: CompanyContext, leadId: string) {
    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: ctx.companyId },
    });

    return this.prisma.$transaction(async (tx) => {
      // Lock lead row so concurrent conversion requests cannot create duplicate customers
      const lockedLeads = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id FROM "public"."leads"
        WHERE id = ${leadId}::uuid AND company_id = ${ctx.companyId}::uuid
        FOR UPDATE
      `;
      if (!lockedLeads[0]) {
        throw new NotFoundException('Lead not found.');
      }

      const lead = await tx.lead.findFirstOrThrow({
        where: { id: leadId, companyId: ctx.companyId },
      });

      if (lead.customerId) {
        const existingCustomer = await tx.customer.findFirst({
          where: { id: lead.customerId, companyId: ctx.companyId },
        });
        if (existingCustomer) {
          return { customerId: existingCustomer.id, alreadyConverted: true };
        }
      }

      const accountCode = await this.allocateCustomerAccountCode(
        tx,
        ctx.companyId,
      );

      const customer = await tx.customer.create({
        data: {
          companyId: ctx.companyId,
          contactId: lead.contactId,
          accountCode,
          type: lead.companyName ? 'company' : 'individual',
          name: lead.name,
          companyName: lead.companyName,
          email: lead.email,
          emailNormalized: lead.emailNormalized,
          phone: lead.phone,
          phoneNormalized: lead.phoneNormalized,
          paymentTerms: company.defaultPaymentTerms,
          assignedRep: lead.owner || ctx.userName,
          assignedUserId: lead.ownerUserId ?? ctx.userId,
          marketingOptIn: lead.marketingOptIn,
          unsubscribedAt: lead.unsubscribedAt,
          notes: lead.notes,
        },
      });

      await tx.lead.update({
        where: { id: lead.id },
        data: {
          customerId: customer.id,
          status: 'Won',
          lastActivityAt: new Date(),
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'customer',
          entityId: customer.id,
          customerId: customer.id,
          contactId: customer.contactId,
          title: `Lead converted to customer: ${customer.companyName || customer.name}`,
          description: `Account ${customer.accountCode} created from lead ${lead.companyName}.`,
          actor: ctx.userName,
        },
      });

      return { customerId: customer.id, alreadyConverted: false };
    });
  }

  async createCustomer(
    ctx: CompanyContext,
    input: {
      type: 'company' | 'individual';
      name: string;
      companyName?: string;
      email?: string;
      phone?: string;
      billingAddress?: string;
      shippingAddress?: string;
      paymentTerms: PaymentTerms;
      taxExempt?: boolean;
      assignedRep?: string;
      status?: 'Active' | 'Inactive';
      notes?: string;
      contactId?: string | null;
      marketingOptIn?: boolean;
    },
  ) {
    if (!input.name?.trim()) {
      throw new BadRequestException('Primary contact / customer name is required.');
    }

    const contactId = await this.ensureLinkedContact(ctx.companyId, {
      contactId: input.contactId,
      fullName: input.name.trim(),
      companyName: input.companyName?.trim(),
      email: input.email,
      phone: input.phone,
      address: input.billingAddress,
    });

    return this.prisma.$transaction(async (tx) => {
      const accountCode = await this.allocateCustomerAccountCode(
        tx,
        ctx.companyId,
      );
      const marketingOptIn = input.marketingOptIn ?? true;

      const created = await tx.customer.create({
        data: {
          companyId: ctx.companyId,
          contactId,
          accountCode,
          type: input.type,
          name: input.name.trim(),
          companyName: input.companyName?.trim() ?? '',
          email: input.email?.trim() ?? '',
          emailNormalized: normalizeEmail(input.email),
          phone: input.phone?.trim() ?? '',
          phoneNormalized: normalizePhone(input.phone),
          billingAddress: input.billingAddress?.trim() ?? '',
          shippingAddress: input.shippingAddress?.trim() ?? '',
          paymentTerms: input.paymentTerms,
          taxExempt: Boolean(input.taxExempt),
          assignedRep: input.assignedRep?.trim() || ctx.userName,
          assignedUserId: ctx.userId,
          status: input.status ?? 'Active',
          marketingOptIn,
          unsubscribedAt: marketingOptIn ? null : new Date(),
          manuallyEditedFields: ['name', 'companyName', 'email', 'phone'],
          notes: input.notes?.trim() ?? '',
        },
      });

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'customer',
          entityId: created.id,
          customerId: created.id,
          contactId: created.contactId,
          title: `Customer created: ${created.companyName || created.name}`,
          description: `Account ${created.accountCode} assigned to ${created.assignedRep}.`,
          actor: ctx.userName,
        },
      });

      return created;
    });
  }

  async updateCustomer(
    ctx: CompanyContext,
    customerId: string,
    input: Partial<{
      type: 'company' | 'individual';
      name: string;
      companyName: string;
      email: string;
      phone: string;
      billingAddress: string;
      shippingAddress: string;
      paymentTerms: PaymentTerms;
      taxExempt: boolean;
      assignedRep: string;
      status: 'Active' | 'Inactive';
      notes: string;
      contactId: string | null;
      marketingOptIn: boolean;
    }>,
  ) {
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Customer not found.');

    const verifiedContactId =
      input.contactId !== undefined
        ? await this.verifyTenantContact(ctx.companyId, input.contactId)
        : undefined;

    return this.prisma.$transaction(async (tx) => {
      const nextEmailNormalized =
        input.email !== undefined
          ? normalizeEmail(input.email)
          : existing.emailNormalized;

      const updated = await tx.customer.update({
        where: { id: existing.id },
        data: {
          ...(input.type !== undefined ? { type: input.type } : {}),
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.companyName !== undefined
            ? { companyName: input.companyName.trim() }
            : {}),
          ...(input.email !== undefined
            ? {
                email: input.email.trim(),
                emailNormalized: nextEmailNormalized,
              }
            : {}),
          ...(input.phone !== undefined
            ? {
                phone: input.phone.trim(),
                phoneNormalized: normalizePhone(input.phone),
              }
            : {}),
          ...(input.billingAddress !== undefined
            ? { billingAddress: input.billingAddress.trim() }
            : {}),
          ...(input.shippingAddress !== undefined
            ? { shippingAddress: input.shippingAddress.trim() }
            : {}),
          ...(input.paymentTerms !== undefined
            ? { paymentTerms: input.paymentTerms }
            : {}),
          ...(input.taxExempt !== undefined ? { taxExempt: input.taxExempt } : {}),
          ...(input.assignedRep !== undefined
            ? { assignedRep: input.assignedRep.trim() }
            : {}),
          ...(input.status !== undefined ? { status: input.status } : {}),
          ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
          ...(verifiedContactId !== undefined
            ? { contactId: verifiedContactId }
            : {}),
          ...(input.marketingOptIn !== undefined
            ? {
                marketingOptIn: input.marketingOptIn,
                unsubscribedAt: input.marketingOptIn ? null : new Date(),
              }
            : {}),
        },
      });

      if (input.marketingOptIn !== undefined) {
        await this.syncMarketingConsentAcrossEntities(
          tx,
          ctx.companyId,
          input.marketingOptIn,
          {
            contactId: updated.contactId,
            emailNormalized: updated.emailNormalized,
          },
        );
      }

      await tx.activityLog.create({
        data: {
          companyId: ctx.companyId,
          entityType: 'customer',
          entityId: updated.id,
          customerId: updated.id,
          contactId: updated.contactId,
          title: `Customer updated: ${updated.companyName || updated.name}`,
          description: `Profile updated by ${ctx.userName}.`,
          actor: ctx.userName,
        },
      });

      return updated;
    });
  }
}
