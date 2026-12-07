import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly contactsService: ContactsService,
    private readonly automationService: AutomationService,
  ) {}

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
      const existing = await this.prisma.contact.findFirst({
        where: { id: payload.contactId, companyId },
      });
      if (existing) return existing.id;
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
    const contactId = await this.ensureLinkedContact(ctx.companyId, {
      contactId: input.contactId,
      fullName: input.name.trim(),
      companyName: input.company.trim(),
      email: input.email,
      phone: input.phone,
    });

    const lead = await this.prisma.lead.create({
      data: {
        companyId: ctx.companyId,
        contactId,
        customerId: input.customerId ?? null,
        name: input.name.trim(),
        companyName: input.company.trim(),
        email: input.email?.trim() ?? '',
        emailNormalized: normalizeEmail(input.email),
        phone: input.phone?.trim() ?? '',
        phoneNormalized: normalizePhone(input.phone),
        source: input.source,
        owner: input.owner?.trim() || ctx.userName,
        ownerUserId: ctx.userId,
        estimatedValue: roundCurrency(Number(input.estimatedValue) || 0),
        expectedCloseDate: input.expectedCloseDate ?? '',
        status: input.status,
        notes: input.notes?.trim() ?? '',
        nextFollowUp: input.nextFollowUp ?? '',
        marketingOptIn: input.marketingOptIn ?? true,
        manuallyEditedFields: ['name', 'company', 'email', 'phone'],
      },
    });

    await this.prisma.activityLog.create({
      data: {
        companyId: ctx.companyId,
        entityType: 'lead',
        entityId: lead.id,
        customerId: lead.customerId,
        contactId: lead.contactId,
        title: `Lead added: ${lead.companyName}`,
        description: `${lead.name} assigned to ${lead.owner} (${formatMoneyWithCurrency(Number(lead.estimatedValue), ctx.currency)}).`,
        actor: ctx.userName,
      },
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
          unsubscribedAt: null,
          templateKey: 'welcome',
          autoEmailEnabled: cfg.newLeadAutoEmail,
        })
        .catch(() => undefined);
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
      archived: boolean;
      marketingOptIn: boolean;
    }>,
  ) {
    const existing = await this.prisma.lead.findFirst({
      where: { id: leadId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Lead not found.');

    const updated = await this.prisma.lead.update({
      where: { id: existing.id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.company !== undefined
          ? { companyName: input.company.trim() }
          : {}),
        ...(input.email !== undefined
          ? {
              email: input.email.trim(),
              emailNormalized: normalizeEmail(input.email),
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
          ? { estimatedValue: roundCurrency(Number(input.estimatedValue) || 0) }
          : {}),
        ...(input.expectedCloseDate !== undefined
          ? { expectedCloseDate: input.expectedCloseDate }
          : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.notes !== undefined ? { notes: input.notes.trim() } : {}),
        ...(input.nextFollowUp !== undefined
          ? { nextFollowUp: input.nextFollowUp }
          : {}),
        ...(input.archived !== undefined ? { archived: input.archived } : {}),
        ...(input.marketingOptIn !== undefined
          ? { marketingOptIn: input.marketingOptIn }
          : {}),
        lastActivityAt: new Date(),
      },
    });

    await this.prisma.activityLog.create({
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
  }

  async deleteLead(ctx: CompanyContext, leadId: string) {
    const existing = await this.prisma.lead.findFirst({
      where: { id: leadId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Lead not found.');
    await this.prisma.lead.delete({ where: { id: existing.id } });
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
      await tx.lead.update({
        where: { id: lead.id },
        data: {
          nextFollowUp:
            !lead.nextFollowUp || input.dueDate < lead.nextFollowUp
              ? input.dueDate
              : lead.nextFollowUp,
          lastActivityAt: new Date(),
        },
      });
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
    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.followUpTask.update({
        where: { id: existing.id },
        data: {
          completed,
          completedAt: completed ? new Date() : null,
        },
      });
      await tx.lead.update({
        where: { id: existing.leadId },
        data: { lastActivityAt: new Date() },
      });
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

    return updated;
  }

  async deleteFollowUp(ctx: CompanyContext, taskId: string) {
    const existing = await this.prisma.followUpTask.findFirst({
      where: { id: taskId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Follow-up task not found.');
    await this.prisma.followUpTask.delete({ where: { id: existing.id } });
    return { deleted: true };
  }

  async convertLeadToCustomer(ctx: CompanyContext, leadId: string) {
    const lead = await this.prisma.lead.findFirst({
      where: { id: leadId, companyId: ctx.companyId },
    });
    if (!lead) throw new NotFoundException('Lead not found.');

    if (lead.customerId) {
      const existingCustomer = await this.prisma.customer.findFirst({
        where: { id: lead.customerId, companyId: ctx.companyId },
      });
      if (existingCustomer) {
        return { customerId: existingCustomer.id, alreadyConverted: true };
      }
    }

    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: ctx.companyId },
    });

    const result = await this.prisma.$transaction(async (tx) => {
      const count = await tx.customer.count({
        where: { companyId: ctx.companyId },
      });
      const accountCode = `CUST-${String(count + 1).padStart(4, '0')}`;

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

      return customer;
    });

    return { customerId: result.id, alreadyConverted: false };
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

    const customer = await this.prisma.$transaction(async (tx) => {
      const count = await tx.customer.count({
        where: { companyId: ctx.companyId },
      });
      let seq = count + 1;
      let accountCode = `CUST-${String(seq).padStart(4, '0')}`;
      while (
        await tx.customer.findUnique({
          where: {
            companyId_accountCode: { companyId: ctx.companyId, accountCode },
          },
        })
      ) {
        seq += 1;
        accountCode = `CUST-${String(seq).padStart(4, '0')}`;
      }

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
          marketingOptIn: input.marketingOptIn ?? true,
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

    return customer;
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
      marketingOptIn: boolean;
    }>,
  ) {
    const existing = await this.prisma.customer.findFirst({
      where: { id: customerId, companyId: ctx.companyId },
    });
    if (!existing) throw new NotFoundException('Customer not found.');

    const updated = await this.prisma.customer.update({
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
              emailNormalized: normalizeEmail(input.email),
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
        ...(input.marketingOptIn !== undefined
          ? { marketingOptIn: input.marketingOptIn }
          : {}),
      },
    });

    await this.prisma.activityLog.create({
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
  }
}
