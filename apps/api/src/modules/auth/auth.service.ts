import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  SYSTEM_ROLES,
  type AuthSessionBootstrap,
  type SystemRoleName,
} from '@salesflow/shared-types';
import { PrismaService } from '../prisma/prisma.service';
import type { AuthenticatedUser, CompanyContext } from './auth.types';

export interface OnboardingInput {
  companyName: string;
  legalName?: string;
  taxId?: string;
  address?: string;
  phone?: string;
  email?: string;
  currency: string;
  timezone: string;
  defaultTaxRate?: number;
  defaultPaymentTerms?: string;
  fullName?: string;
}

export const STARTER_EMAIL_TEMPLATES = [
  {
    key: 'welcome',
    name: 'Welcome New Customer / Contact',
    category: 'WELCOME',
    subject: 'Welcome to {{companyName}}, {{recipientName}}',
    bodyText:
      'Hello {{recipientName}},\n\nThank you for connecting with {{companyName}}. We look forward to working with you.\n\nBest regards,\n{{senderName}}\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>Thank you for connecting with <strong>{{companyName}}</strong>. We look forward to working with you.</p><p>Best regards,<br/>{{senderName}}<br/>{{companyName}}</p>',
  },
  {
    key: 'follow_up',
    name: 'Sales Follow-Up',
    category: 'FOLLOW_UP',
    subject: 'Following up from {{companyName}}',
    bodyText:
      'Hello {{recipientName}},\n\nI wanted to follow up regarding your inquiry with {{companyName}}. Please let us know if you have any questions or would like to review next steps.\n\nBest regards,\n{{senderName}}\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>I wanted to follow up regarding your inquiry with <strong>{{companyName}}</strong>. Please let us know if you have any questions or would like to review next steps.</p><p>Best regards,<br/>{{senderName}}<br/>{{companyName}}</p>',
  },
  {
    key: 'quote_sent',
    name: 'Quotation Delivery (with PDF)',
    category: 'QUOTE',
    subject: 'Quotation {{quoteNumber}} from {{companyName}}',
    bodyText:
      'Hello {{recipientName}},\n\nPlease find attached quotation {{quoteNumber}} for {{quoteTotal}}, valid until {{quoteExpiryDate}}.\n\nReply to this email if you would like to proceed or request any adjustments.\n\nBest regards,\n{{senderName}}\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>Please find attached quotation <strong>{{quoteNumber}}</strong> for <strong>{{quoteTotal}}</strong>, valid until {{quoteExpiryDate}}.</p><p>Reply to this email if you would like to proceed or request any adjustments.</p><p>Best regards,<br/>{{senderName}}<br/>{{companyName}}</p>',
  },
  {
    key: 'order_confirmation',
    name: 'Sales Order Confirmation',
    category: 'ORDER',
    subject: 'Order Confirmation {{orderNumber}} — {{companyName}}',
    bodyText:
      'Hello {{recipientName}},\n\nYour sales order {{orderNumber}} totaling {{orderTotal}} has been confirmed and scheduled for fulfillment.\n\nBest regards,\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>Your sales order <strong>{{orderNumber}}</strong> totaling <strong>{{orderTotal}}</strong> has been confirmed and scheduled for fulfillment.</p><p>Best regards,<br/>{{companyName}}</p>',
  },
  {
    key: 'payment_receipt',
    name: 'Payment Receipt (with Invoice PDF)',
    category: 'PAYMENT',
    subject: 'Payment Receipt for Invoice {{invoiceNumber}} — {{companyName}}',
    bodyText:
      'Hello {{recipientName}},\n\nWe have received your payment of {{paymentAmount}} towards invoice {{invoiceNumber}}. Remaining balance: {{balanceDue}}.\n\nThank you for your business.\n\nBest regards,\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>We have received your payment of <strong>{{paymentAmount}}</strong> towards invoice <strong>{{invoiceNumber}}</strong>. Remaining balance: <strong>{{balanceDue}}</strong>.</p><p>Thank you for your business.</p><p>Best regards,<br/>{{companyName}}</p>',
  },
  {
    key: 'overdue_invoice',
    name: 'Overdue Invoice Reminder (with PDF)',
    category: 'INVOICE_OVERDUE',
    subject: 'Payment Reminder: Invoice {{invoiceNumber}} is past due',
    bodyText:
      'Hello {{recipientName}},\n\nThis is a friendly reminder that invoice {{invoiceNumber}} (due {{invoiceDueDate}}) has an outstanding balance of {{balanceDue}}. A copy of the invoice is attached.\n\nPlease let us know once payment has been scheduled.\n\nBest regards,\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>This is a friendly reminder that invoice <strong>{{invoiceNumber}}</strong> (due {{invoiceDueDate}}) has an outstanding balance of <strong>{{balanceDue}}</strong>. A copy of the invoice is attached.</p><p>Please let us know once payment has been scheduled.</p><p>Best regards,<br/>{{companyName}}</p>',
  },
  {
    key: 'reorder_reminder',
    name: 'Customer Reorder Check-In',
    category: 'REORDER',
    subject: 'Ready to replenish your order with {{companyName}}?',
    bodyText:
      'Hello {{recipientName}},\n\nIt has been a while since your last order with {{companyName}}. Let us know if you would like us to prepare a fresh quote or reorder.\n\nBest regards,\n{{senderName}}\n{{companyName}}',
    bodyHtml:
      '<p>Hello {{recipientName}},</p><p>It has been a while since your last order with <strong>{{companyName}}</strong>. Let us know if you would like us to prepare a fresh quote or reorder.</p><p>Best regards,<br/>{{senderName}}<br/>{{companyName}}</p>',
  },
] as const;

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function assertValidCurrency(currency: string): string {
  const code = currency.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) {
    throw new BadRequestException(
      'Currency must be a valid 3-letter ISO 4217 code (e.g., USD, EUR, BDT).',
    );
  }
  try {
    new Intl.NumberFormat('en-US', { style: 'currency', currency: code });
  } catch {
    throw new BadRequestException(`Unsupported currency code "${code}".`);
  }
  return code;
}

function assertValidTimezone(timezone: string): string {
  const tz = timezone.trim();
  if (!tz) {
    throw new BadRequestException('Timezone is required.');
  }
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
  } catch {
    throw new BadRequestException(`Invalid IANA timezone "${tz}".`);
  }
  return tz;
}

@Injectable()
export class AuthService {
  constructor(private readonly prisma: PrismaService) {}

  async bootstrapSession(
    authUser: AuthenticatedUser,
    requestedCompanyId?: string,
  ): Promise<AuthSessionBootstrap> {
    const normalizedEmail = authUser.email.trim().toLowerCase();
    const safeRequestedCompanyId =
      requestedCompanyId && UUID_RE.test(requestedCompanyId.trim())
        ? requestedCompanyId.trim()
        : undefined;

    await this.prisma.$transaction(async (tx) => {
      const existingById = await tx.user.findUnique({
        where: { id: authUser.id },
      });

      if (existingById) {
        if (!existingById.isActive) {
          throw new ForbiddenException(
            'Your user account is inactive. Contact an administrator.',
          );
        }
        await tx.user.update({
          where: { id: authUser.id },
          data: {
            email: normalizedEmail,
            fullName: existingById.fullName || authUser.fullName,
            ...(authUser.emailVerified && !existingById.emailVerifiedAt
              ? { emailVerifiedAt: new Date() }
              : {}),
          },
        });
      } else {
        const existingByEmail = await tx.user.findUnique({
          where: { email: normalizedEmail },
        });
        if (existingByEmail && existingByEmail.id !== authUser.id) {
          throw new ConflictException(
            'An account with this email already exists under a different authentication identity. Please sign in with your original method or contact support.',
          );
        }
        await tx.user.create({
          data: {
            id: authUser.id,
            email: normalizedEmail,
            fullName: authUser.fullName,
            emailVerifiedAt: authUser.emailVerified ? new Date() : null,
          },
        });
      }

      // Only accept pending company invites once the user's email is verified
      if (authUser.emailVerified) {
        const pendingInvites = await tx.companyInvite.findMany({
          where: {
            email: normalizedEmail,
            acceptedAt: null,
          },
        });

        for (const invite of pendingInvites) {
          const existingMembership = await tx.companyMembership.findUnique({
            where: {
              companyId_userId: {
                companyId: invite.companyId,
                userId: authUser.id,
              },
            },
          });
          if (!existingMembership) {
            await tx.companyMembership.create({
              data: {
                companyId: invite.companyId,
                userId: authUser.id,
                roleId: invite.roleId,
                status: 'ACTIVE',
              },
            });
          }
          await tx.companyInvite.update({
            where: { id: invite.id },
            data: { acceptedAt: new Date() },
          });
        }
      }
    });

    const memberships = await this.prisma.companyMembership.findMany({
      where: {
        userId: authUser.id,
        status: 'ACTIVE',
      },
      include: {
        company: true,
        role: true,
      },
      orderBy: { createdAt: 'asc' },
    });

    const userRow = await this.prisma.user.findUniqueOrThrow({
      where: { id: authUser.id },
    });

    const companies = memberships.map((m) => ({
      companyId: m.companyId,
      name: m.company.name,
      roleName: m.role.name as SystemRoleName,
      currency: m.company.baseCurrency,
      timezone: m.company.timezone,
    }));

    const active =
      companies.find((c) => c.companyId === safeRequestedCompanyId) ??
      companies[0] ??
      null;

    return {
      user: {
        id: userRow.id,
        email: userRow.email,
        fullName: userRow.fullName,
      },
      activeCompanyId: active?.companyId ?? null,
      companies,
      needsOnboarding: companies.length === 0,
    };
  }

  async onboardCompany(
    authUser: AuthenticatedUser,
    input: OnboardingInput,
  ): Promise<AuthSessionBootstrap> {
    const companyName = input.companyName.trim();
    if (!companyName) {
      throw new BadRequestException('Company name is required.');
    }

    const currency = assertValidCurrency(input.currency || 'USD');
    const timezone = assertValidTimezone(input.timezone || 'UTC');
    const defaultTaxRate = Number(input.defaultTaxRate ?? 0);
    if (!Number.isFinite(defaultTaxRate) || defaultTaxRate < 0 || defaultTaxRate > 100) {
      throw new BadRequestException('Default tax rate must be between 0 and 100.');
    }

    const createdCompanyId = await this.prisma.$transaction(async (tx) => {
      const normalizedEmail = authUser.email.trim().toLowerCase();
      const userFullName =
        input.fullName?.trim() || authUser.fullName || normalizedEmail.split('@')[0];

      const existingUser = await tx.user.findUnique({
        where: { id: authUser.id },
      });
      if (existingUser && !existingUser.isActive) {
        throw new ForbiddenException(
          'Your user account is inactive. Contact an administrator.',
        );
      }

      await tx.user.upsert({
        where: { id: authUser.id },
        update: {
          email: normalizedEmail,
          fullName: userFullName,
          ...(authUser.emailVerified && !existingUser?.emailVerifiedAt
            ? { emailVerifiedAt: new Date() }
            : {}),
        },
        create: {
          id: authUser.id,
          email: normalizedEmail,
          fullName: userFullName,
          emailVerifiedAt: authUser.emailVerified ? new Date() : null,
        },
      });

      const account = await tx.account.create({
        data: {
          name: companyName,
          ownerUserId: authUser.id,
        },
      });

      const company = await tx.company.create({
        data: {
          accountId: account.id,
          name: companyName,
          legalName: input.legalName?.trim() || companyName,
          taxId: input.taxId?.trim() || null,
          address: input.address?.trim() || null,
          phone: input.phone?.trim() || null,
          email: input.email?.trim() || normalizedEmail,
          baseCurrency: currency,
          timezone,
          defaultTaxRate,
          defaultPaymentTerms: input.defaultPaymentTerms?.trim() || 'Net 30',
        },
      });

      const hqBranch = await tx.branch.create({
        data: {
          companyId: company.id,
          code: 'HQ',
          name: 'Headquarters',
          address: input.address?.trim() || null,
          timezone,
          isHeadquarters: true,
        },
      });

      let ownerRoleId = '';
      for (const roleName of SYSTEM_ROLES) {
        const role = await tx.role.create({
          data: {
            companyId: company.id,
            name: roleName,
            scope: roleName === 'Owner' || roleName === 'Admin' ? 'COMPANY' : 'BRANCH',
            isSystem: true,
          },
        });
        if (roleName === 'Owner') {
          ownerRoleId = role.id;
        }
      }

      await tx.companyMembership.create({
        data: {
          companyId: company.id,
          userId: authUser.id,
          roleId: ownerRoleId,
          defaultBranchId: hqBranch.id,
          jobTitle: 'Owner',
          status: 'ACTIVE',
        },
      });

      await tx.automationConfig.create({
        data: {
          companyId: company.id,
          autoSendCustomerEmailsApproved: false,
        },
      });

      for (const tpl of STARTER_EMAIL_TEMPLATES) {
        await tx.emailTemplate.create({
          data: {
            companyId: company.id,
            key: tpl.key,
            name: tpl.name,
            category: tpl.category,
            subject: tpl.subject,
            bodyText: tpl.bodyText,
            bodyHtml: tpl.bodyHtml,
            isSystem: true,
          },
        });
      }

      await tx.activityLog.create({
        data: {
          companyId: company.id,
          entityType: 'system',
          entityId: company.id,
          title: 'Workspace initialized',
          description: `Company "${company.name}" created with ${currency} currency and ${timezone} timezone.`,
          actor: userFullName,
        },
      });

      await tx.auditLog.create({
        data: {
          companyId: company.id,
          actorUserId: authUser.id,
          action: 'company.onboarded',
          entityType: 'company',
          entityId: company.id,
          afterJson: {
            name: company.name,
            currency,
            timezone,
            defaultTaxRate,
          },
        },
      });

      return company.id;
    });

    return this.bootstrapSession(authUser, createdCompanyId);
  }

  async inviteMember(
    ctx: CompanyContext,
    input: { email: string; fullName?: string; roleName: SystemRoleName },
  ) {
    const email = input.email.trim().toLowerCase();
    if (!email || !email.includes('@')) {
      throw new BadRequestException('A valid email address is required.');
    }
    if (input.roleName === 'Owner' && ctx.roleName !== 'Owner') {
      throw new ForbiddenException('Only a company Owner can assign the Owner role.');
    }

    const role = await this.prisma.role.findUnique({
      where: {
        companyId_name: {
          companyId: ctx.companyId,
          name: input.roleName,
        },
      },
    });
    if (!role) {
      throw new BadRequestException(`Unknown role "${input.roleName}".`);
    }

    // Check if user already exists in `users` table
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      const existingMembership = await this.prisma.companyMembership.findUnique({
        where: {
          companyId_userId: {
            companyId: ctx.companyId,
            userId: existingUser.id,
          },
        },
      });
      if (existingMembership) {
        throw new ConflictException(
          `${email} is already a member of this workspace.`,
        );
      }

      const membership = await this.prisma.companyMembership.create({
        data: {
          companyId: ctx.companyId,
          userId: existingUser.id,
          roleId: role.id,
          jobTitle: input.roleName,
          status: 'ACTIVE',
        },
        include: { user: true, role: true },
      });

      await this.prisma.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: 'team.member_added',
          entityType: 'company_membership',
          entityId: membership.id,
          afterJson: {
            email: membership.user.email,
            roleName: membership.role.name,
          },
        },
      });

      return {
        status: 'ADDED_IMMEDIATELY' as const,
        member: {
          membershipId: membership.id,
          userId: membership.userId,
          email: membership.user.email,
          fullName: membership.user.fullName,
          roleName: membership.role.name as SystemRoleName,
          status: membership.status,
          jobTitle: membership.jobTitle,
        },
      };
    }

    const invite = await this.prisma.companyInvite.upsert({
      where: {
        companyId_email: {
          companyId: ctx.companyId,
          email,
        },
      },
      update: {
        roleId: role.id,
        fullName: input.fullName?.trim() || null,
        invitedById: ctx.userId,
        acceptedAt: null,
      },
      create: {
        companyId: ctx.companyId,
        email,
        fullName: input.fullName?.trim() || null,
        roleId: role.id,
        invitedById: ctx.userId,
      },
    });

    return {
      status: 'INVITED' as const,
      invite: {
        id: invite.id,
        email: invite.email,
        roleName: input.roleName,
      },
    };
  }

  async updateMemberRole(
    ctx: CompanyContext,
    membershipId: string,
    roleName: SystemRoleName,
  ) {
    if (roleName === 'Owner' && ctx.roleName !== 'Owner') {
      throw new ForbiddenException('Only an Owner can assign the Owner role.');
    }

    const target = await this.prisma.companyMembership.findFirst({
      where: { id: membershipId, companyId: ctx.companyId },
      include: { role: true },
    });
    if (!target) {
      throw new NotFoundException('Team membership not found.');
    }

    if (target.role.name === 'Owner' && roleName !== 'Owner') {
      if (ctx.roleName !== 'Owner') {
        throw new ForbiddenException('Only an Owner can modify another Owner.');
      }
      const ownerCount = await this.prisma.companyMembership.count({
        where: {
          companyId: ctx.companyId,
          status: 'ACTIVE',
          role: { name: 'Owner' },
        },
      });
      if (ownerCount <= 1) {
        throw new BadRequestException(
          'Cannot demote the last active Owner of the company.',
        );
      }
    }

    const nextRole = await this.prisma.role.findUnique({
      where: {
        companyId_name: {
          companyId: ctx.companyId,
          name: roleName,
        },
      },
    });
    if (!nextRole) {
      throw new BadRequestException(`Unknown role "${roleName}".`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const row = await tx.companyMembership.update({
        where: { id: target.id },
        data: { roleId: nextRole.id, jobTitle: roleName },
        include: { user: true, role: true },
      });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: 'team.role_updated',
          entityType: 'company_membership',
          entityId: target.id,
          beforeJson: { roleName: target.role.name },
          afterJson: { roleName: row.role.name },
        },
      });
      return row;
    });

    return {
      membershipId: updated.id,
      userId: updated.userId,
      email: updated.user.email,
      fullName: updated.user.fullName,
      roleName: updated.role.name as SystemRoleName,
      status: updated.status,
      jobTitle: updated.jobTitle,
    };
  }

  async removeMember(ctx: CompanyContext, membershipId: string) {
    const target = await this.prisma.companyMembership.findFirst({
      where: { id: membershipId, companyId: ctx.companyId },
      include: { role: true, user: true },
    });
    if (!target) {
      throw new NotFoundException('Team membership not found.');
    }
    if (target.userId === ctx.userId) {
      throw new BadRequestException('You cannot remove your own active access.');
    }
    if (target.role.name === 'Owner' && ctx.roleName !== 'Owner') {
      throw new ForbiddenException('Only an Owner can remove another Owner.');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.companyMembership.delete({ where: { id: target.id } });
      await tx.auditLog.create({
        data: {
          companyId: ctx.companyId,
          actorUserId: ctx.userId,
          action: 'team.member_removed',
          entityType: 'company_membership',
          entityId: target.id,
          beforeJson: {
            email: target.user.email,
            roleName: target.role.name,
          },
        },
      });
    });
    return { removed: true };
  }
}
