import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import type {
  AutomationAlert,
  AutomationConfig,
  AutomationExecutionLogSummary,
} from '@salesflow/shared-types';
import { Job, Queue, Worker } from 'bullmq';
import {
  diffDaysBetween,
  formatMoneyWithCurrency,
  normalizeEmail,
  todayISOInTimezone,
} from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { EmailService } from '../email/email.service';
import { deriveInvoiceStatus } from '../erp/erp-math';
import { buildRedisConnectionOptions } from '../health/health.service';
import { PrismaService } from '../prisma/prisma.service';

export const AUTOMATION_QUEUE = 'automation-engine';

export interface AutomationQueuePayload {
  companyId: string;
  jobId: string;
  ruleKey: string;
  entityType: string;
  entityId: string;
  title: string;
  description: string;
  customerId?: string | null;
  contactId?: string | null;
  leadId?: string | null;
  quoteId?: string | null;
  invoiceId?: string | null;
  recipientEmail?: string | null;
  marketingOptIn?: boolean;
  unsubscribedAt?: string | null;
  templateKey?: string;
  autoEmailEnabled?: boolean;
  attachmentType?: 'NONE' | 'QUOTE_PDF' | 'INVOICE_PDF';
}

@Injectable()
export class AutomationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AutomationService.name);
  private queue: Queue<AutomationQueuePayload> | null = null;
  private worker: Worker<AutomationQueuePayload> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly emailService: EmailService,
  ) {}

  onModuleInit(): void {
    const redisUrl = this.configService.get<string>('REDIS_URL');
    if (!redisUrl) return;
    const enableWorkers =
      this.configService.get<string>('ENABLE_WORKERS') !== 'false';
    try {
      const queueOpts = buildRedisConnectionOptions(redisUrl, {
        lazyConnect: false,
        enableOfflineQueue: false,
        maxRetriesPerRequest: 1,
        connectTimeout: 2000,
      });
      this.queue = new Queue<AutomationQueuePayload>(AUTOMATION_QUEUE, {
        connection: queueOpts,
        defaultJobOptions: {
          removeOnComplete: 200,
          removeOnFail: 200,
        },
      });
      this.queue.on('error', (err) => {
        this.logger.warn(`Automation BullMQ queue error: ${err.message}`);
      });

      if (enableWorkers) {
        const workerOpts = buildRedisConnectionOptions(redisUrl, {
          lazyConnect: false,
          enableOfflineQueue: true,
          maxRetriesPerRequest: null,
          connectTimeout: 5000,
        });
        this.worker = new Worker<AutomationQueuePayload>(
          AUTOMATION_QUEUE,
          async (job: Job<AutomationQueuePayload>) => {
            await this.executeAutomationJob(job.data);
          },
          {
            connection: workerOpts,
          },
        );
        this.worker.on('failed', (job, err) => {
          this.logger.warn(
            `Automation job ${job?.id ?? 'unknown'} failed: ${err.message}`,
          );
        });
        this.worker.on('error', (err) => {
          this.logger.warn(`Automation BullMQ worker error: ${err.message}`);
        });
      }
    } catch (err) {
      this.logger.warn(
        `Automation BullMQ setup skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close().catch(() => undefined);
    }
    if (this.queue) {
      await this.queue.close().catch(() => undefined);
    }
  }

  async getConfig(companyId: string): Promise<AutomationConfig> {
    const row = await this.prisma.automationConfig.upsert({
      where: { companyId },
      update: {},
      create: { companyId },
    });
    return this.mapConfig(row);
  }

  async updateConfig(
    ctx: CompanyContext,
    input: Partial<AutomationConfig> & { confirmAutoEmailConsent?: boolean },
  ): Promise<AutomationConfig> {
    const existing = await this.prisma.automationConfig.upsert({
      where: { companyId: ctx.companyId },
      update: {},
      create: { companyId: ctx.companyId },
    });

    const wantsAnyAutoEmail = Boolean(
      input.newLeadAutoEmail ||
        input.followUpAutoEmail ||
        input.quoteFollowUpAutoEmail ||
        input.reorderAutoEmail ||
        input.invoiceOverdueAutoEmail ||
        input.paymentConfirmationAutoEmail,
    );

    let autoSendApproved =
      input.autoSendCustomerEmailsApproved ??
      existing.autoSendCustomerEmailsApproved;

    if (input.autoSendCustomerEmailsApproved === true) {
      if (!input.confirmAutoEmailConsent && !existing.autoSendCustomerEmailsApproved) {
        throw new BadRequestException(
          'Explicit confirmation is required before enabling automatic customer emails.',
        );
      }
      autoSendApproved = true;
    } else if (input.autoSendCustomerEmailsApproved === false) {
      // Revoking consent automatically turns off all per-rule auto-emails
      autoSendApproved = false;
    } else if (wantsAnyAutoEmail && !autoSendApproved) {
      throw new BadRequestException(
        'Enable and confirm automatic customer email permission before activating per-rule auto-emails.',
      );
    }

    const updated = await this.prisma.automationConfig.update({
      where: { companyId: ctx.companyId },
      data: {
        autoSendCustomerEmailsApproved: autoSendApproved,
        ...(autoSendApproved && !existing.approvedAt
          ? { approvedByUserId: ctx.userId, approvedAt: new Date() }
          : {}),
        ...(input.autoSendCustomerEmailsApproved === false
          ? {
              approvedByUserId: null,
              approvedAt: null,
              newLeadAutoEmail: false,
              followUpAutoEmail: false,
              quoteFollowUpAutoEmail: false,
              reorderAutoEmail: false,
              invoiceOverdueAutoEmail: false,
              paymentConfirmationAutoEmail: false,
            }
          : {}),
        ...(input.enableNewLeadNotification !== undefined
          ? { enableNewLeadNotification: input.enableNewLeadNotification }
          : {}),
        ...(input.newLeadAutoEmail !== undefined
          ? { newLeadAutoEmail: autoSendApproved ? input.newLeadAutoEmail : false }
          : {}),
        ...(input.enableOverdueFollowUpAlert !== undefined
          ? { enableOverdueFollowUpAlert: input.enableOverdueFollowUpAlert }
          : {}),
        ...(input.enableStalledOpportunityAlert !== undefined
          ? { enableStalledOpportunityAlert: input.enableStalledOpportunityAlert }
          : {}),
        ...(input.stalledOpportunityDays !== undefined
          ? {
              stalledOpportunityDays: Math.max(
                1,
                Math.min(365, Math.floor(input.stalledOpportunityDays)),
              ),
            }
          : {}),
        ...(input.enableRepDueTodayNotify !== undefined
          ? { enableRepDueTodayNotify: input.enableRepDueTodayNotify }
          : {}),
        ...(input.followUpAutoEmail !== undefined
          ? { followUpAutoEmail: autoSendApproved ? input.followUpAutoEmail : false }
          : {}),
        ...(input.enableQuoteFollowUpAlert !== undefined
          ? { enableQuoteFollowUpAlert: input.enableQuoteFollowUpAlert }
          : {}),
        ...(input.quoteFollowUpDays !== undefined
          ? {
              quoteFollowUpDays: Math.max(
                1,
                Math.min(180, Math.floor(input.quoteFollowUpDays)),
              ),
            }
          : {}),
        ...(input.quoteFollowUpAutoEmail !== undefined
          ? {
              quoteFollowUpAutoEmail: autoSendApproved
                ? input.quoteFollowUpAutoEmail
                : false,
            }
          : {}),
        ...(input.enableHighDiscountManagerAlert !== undefined
          ? {
              enableHighDiscountManagerAlert:
                input.enableHighDiscountManagerAlert,
            }
          : {}),
        ...(input.quoteDiscountThresholdPercent !== undefined
          ? {
              quoteDiscountThresholdPercent: Math.max(
                0,
                Math.min(100, input.quoteDiscountThresholdPercent),
              ),
            }
          : {}),
        ...(input.enableLowStockAlert !== undefined
          ? { enableLowStockAlert: input.enableLowStockAlert }
          : {}),
        ...(input.enableCustomerReorderReminder !== undefined
          ? {
              enableCustomerReorderReminder:
                input.enableCustomerReorderReminder,
            }
          : {}),
        ...(input.customerReorderReminderDays !== undefined
          ? {
              customerReorderReminderDays: Math.max(
                1,
                Math.min(365, Math.floor(input.customerReorderReminderDays)),
              ),
            }
          : {}),
        ...(input.reorderAutoEmail !== undefined
          ? { reorderAutoEmail: autoSendApproved ? input.reorderAutoEmail : false }
          : {}),
        ...(input.enableInvoiceDueReminder !== undefined
          ? { enableInvoiceDueReminder: input.enableInvoiceDueReminder }
          : {}),
        ...(input.invoiceDueSoonDays !== undefined
          ? {
              invoiceDueSoonDays: Math.max(
                1,
                Math.min(60, Math.floor(input.invoiceDueSoonDays)),
              ),
            }
          : {}),
        ...(input.enableOverdueInvoiceNotification !== undefined
          ? {
              enableOverdueInvoiceNotification:
                input.enableOverdueInvoiceNotification,
            }
          : {}),
        ...(input.invoiceOverdueAutoEmail !== undefined
          ? {
              invoiceOverdueAutoEmail: autoSendApproved
                ? input.invoiceOverdueAutoEmail
                : false,
            }
          : {}),
        ...(input.enablePaymentConfirmation !== undefined
          ? { enablePaymentConfirmation: input.enablePaymentConfirmation }
          : {}),
        ...(input.paymentConfirmationAutoEmail !== undefined
          ? {
              paymentConfirmationAutoEmail: autoSendApproved
                ? input.paymentConfirmationAutoEmail
                : false,
            }
          : {}),
      },
    });

    return this.mapConfig(updated);
  }

  async listLogs(companyId: string): Promise<AutomationExecutionLogSummary[]> {
    const logs = await this.prisma.automationExecutionLog.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: 60,
    });
    return logs.map((l) => ({
      id: l.id,
      ruleKey: l.ruleKey,
      entityType: l.entityType,
      entityId: l.entityId,
      actionType: l.actionType,
      status: l.status as 'SUCCEEDED' | 'SKIPPED' | 'FAILED',
      message: l.message,
      createdAt: l.createdAt.toISOString(),
    }));
  }

  /**
   * Computes live rule alerts without side effects for the UI Notification Center.
   */
  async evaluateLiveAlerts(
    companyId: string,
    referenceDate: Date = new Date(),
  ): Promise<AutomationAlert[]> {
    const [company, cfgRow, leads, followUps, customers, products, quotes, orders, invoices] =
      await Promise.all([
        this.prisma.company.findUniqueOrThrow({ where: { id: companyId } }),
        this.getConfig(companyId),
        this.prisma.lead.findMany({ where: { companyId, archived: false } }),
        this.prisma.followUpTask.findMany({ where: { companyId, completed: false } }),
        this.prisma.customer.findMany({ where: { companyId } }),
        this.prisma.product.findMany({ where: { companyId, active: true } }),
        this.prisma.quote.findMany({ where: { companyId } }),
        this.prisma.salesOrder.findMany({ where: { companyId } }),
        this.prisma.invoice.findMany({ where: { companyId } }),
      ]);

    const today = todayISOInTimezone(company.timezone, referenceDate);
    const alerts: AutomationAlert[] = [];
    const customerMap = new Map(customers.map((c) => [c.id, c]));

    for (const lead of leads) {
      const isOpen = lead.status !== 'Won' && lead.status !== 'Lost';
      if (!isOpen) continue;

      if (cfgRow.enableNewLeadNotification && lead.status === 'New') {
        const ageDays = diffDaysBetween(
          todayISOInTimezone(company.timezone, lead.createdAt),
          today,
        );
        if (ageDays <= 1) {
          alerts.push({
            id: `auto-new-lead-${lead.id}`,
            ruleId: 'new_lead',
            severity: 'info',
            audience: 'rep',
            targetRep: lead.owner,
            title: `New lead: ${lead.companyName}`,
            description: `${lead.name} entered via ${lead.source}.`,
            entityType: 'lead',
            entityId: lead.id,
            route: `/leads?leadId=${lead.id}`,
            createdAt: lead.createdAt.toISOString(),
          });
        }
      }

      const leadTasks = followUps.filter((t) => t.leadId === lead.id);
      const overdueTasks = leadTasks.filter((t) => t.dueDate < today);
      const hasOverdueNext =
        Boolean(lead.nextFollowUp) && lead.nextFollowUp < today;

      if (cfgRow.enableOverdueFollowUpAlert && (overdueTasks.length > 0 || hasOverdueNext)) {
        const earliest =
          overdueTasks.length > 0
            ? overdueTasks.map((t) => t.dueDate).sort()[0]
            : lead.nextFollowUp;
        const daysOver = Math.max(1, diffDaysBetween(earliest, today));
        alerts.push({
          id: `auto-overdue-${lead.id}`,
          ruleId: 'overdue_followup',
          severity: 'critical',
          audience: 'rep',
          targetRep: lead.owner,
          title: `Overdue follow-up: ${lead.companyName}`,
          description: `${lead.name} (${lead.owner}) is ${daysOver}d overdue.`,
          entityType: 'lead',
          entityId: lead.id,
          route: `/leads?leadId=${lead.id}`,
          createdAt: earliest,
        });
      }

      if (cfgRow.enableRepDueTodayNotify) {
        const dueToday = leadTasks.filter((t) => t.dueDate === today);
        if (dueToday.length > 0 || lead.nextFollowUp === today) {
          alerts.push({
            id: `auto-due-today-${lead.id}`,
            ruleId: 'rep_due_today',
            severity: 'info',
            audience: 'rep',
            targetRep: lead.owner,
            title: `Follow-up due today: ${lead.companyName}`,
            description:
              dueToday[0]?.title ?? `Scheduled check-in with ${lead.name}.`,
            entityType: 'lead',
            entityId: lead.id,
            route: `/leads?leadId=${lead.id}`,
            createdAt: today,
          });
        }
      }

      if (cfgRow.enableStalledOpportunityAlert) {
        const stalledDays = Math.max(
          0,
          diffDaysBetween(
            todayISOInTimezone(company.timezone, lead.lastActivityAt),
            today,
          ),
        );
        if (stalledDays >= cfgRow.stalledOpportunityDays) {
          alerts.push({
            id: `auto-stalled-${lead.id}`,
            ruleId: 'stalled_opportunity',
            severity: 'warning',
            audience: 'manager',
            targetRep: lead.owner,
            title: `Inactive lead (${stalledDays}d): ${lead.companyName}`,
            description: `No activity for ${stalledDays} days in ${lead.status}.`,
            entityType: 'lead',
            entityId: lead.id,
            route: `/leads?leadId=${lead.id}`,
            createdAt: lead.lastActivityAt.toISOString(),
          });
        }
      }
    }

    // Quote follow-ups & high discount alerts
    for (const quote of quotes) {
      if (quote.status === 'Rejected' || quote.status === 'Expired') continue;
      const customer = customerMap.get(quote.customerId);
      const customerLabel =
        customer?.companyName || customer?.name || 'Customer';

      if (quote.status === 'Sent' && cfgRow.enableQuoteFollowUpAlert) {
        const daysSinceIssue = diffDaysBetween(quote.issueDate, today);
        if (daysSinceIssue >= cfgRow.quoteFollowUpDays) {
          alerts.push({
            id: `auto-quote-fu-${quote.id}`,
            ruleId: 'quote_followup',
            severity: 'warning',
            audience: 'rep',
            targetRep: quote.owner,
            title: `Quote follow-up: ${quote.quoteNumber}`,
            description: `Sent ${daysSinceIssue}d ago to ${customerLabel} (${formatMoneyWithCurrency(Number(quote.total), company.baseCurrency)}).`,
            entityType: 'quote',
            entityId: quote.id,
            route: `/quotes?quoteId=${quote.id}`,
            createdAt: quote.issueDate,
          });
        }
      }

      if (
        cfgRow.enableHighDiscountManagerAlert &&
        Number(quote.discountPercent) > cfgRow.quoteDiscountThresholdPercent
      ) {
        alerts.push({
          id: `auto-discount-${quote.id}`,
          ruleId: 'quote_discount_threshold',
          severity: 'warning',
          audience: 'manager',
          targetRep: quote.owner,
          title: `High quote discount: ${quote.quoteNumber}`,
          description: `${Number(quote.discountPercent)}% discount exceeds ${cfgRow.quoteDiscountThresholdPercent}% threshold.`,
          entityType: 'quote',
          entityId: quote.id,
          route: `/quotes?quoteId=${quote.id}`,
          createdAt: quote.createdAt.toISOString(),
        });
      }
    }

    // Low-stock alerts
    if (cfgRow.enableLowStockAlert) {
      for (const product of products) {
        if (product.stockQuantity <= product.reorderLevel) {
          alerts.push({
            id: `auto-lowstock-${product.id}`,
            ruleId: 'low_stock',
            severity: product.stockQuantity === 0 ? 'critical' : 'warning',
            audience: 'operations',
            title:
              product.stockQuantity === 0
                ? `Out of stock: ${product.sku}`
                : `Low stock: ${product.sku}`,
            description: `${product.name} has ${product.stockQuantity} ${product.unit} left (reorder <= ${product.reorderLevel}).`,
            entityType: 'inventory',
            entityId: product.id,
            route: `/inventory?productId=${product.id}`,
            createdAt: product.updatedAt.toISOString(),
          });
        }
      }
    }

    // Customer reorder reminders
    if (cfgRow.enableCustomerReorderReminder) {
      for (const customer of customers) {
        if (customer.status !== 'Active') continue;
        const validOrders = orders
          .filter(
            (o) => o.customerId === customer.id && o.status !== 'Cancelled',
          )
          .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
        if (validOrders.length < 2) continue;
        const daysSince = diffDaysBetween(validOrders[0].orderDate, today);
        if (daysSince >= cfgRow.customerReorderReminderDays) {
          alerts.push({
            id: `auto-reorder-${customer.id}`,
            ruleId: 'customer_reorder_reminder',
            severity: 'info',
            audience: 'rep',
            targetRep: customer.assignedRep,
            title: `Reorder due: ${customer.companyName || customer.name}`,
            description: `Repeat buyer has not ordered in ${daysSince} days.`,
            entityType: 'customer',
            entityId: customer.id,
            route: `/customers/${customer.id}`,
            createdAt: validOrders[0].orderDate,
          });
        }
      }
    }

    // Invoice due soon & overdue
    for (const inv of invoices) {
      const effectiveStatus = deriveInvoiceStatus(
        {
          status: inv.status,
          dueDate: inv.dueDate,
          total: Number(inv.total),
          amountPaid: Number(inv.amountPaid),
          balanceDue: Number(inv.balanceDue),
        },
        today,
      );
      if (effectiveStatus === 'Paid' || effectiveStatus === 'Draft') continue;

      const customer = customerMap.get(inv.customerId);
      const customerLabel =
        customer?.companyName || customer?.name || 'Customer';

      if (cfgRow.enableOverdueInvoiceNotification && effectiveStatus === 'Overdue') {
        const daysOver = Math.max(1, diffDaysBetween(inv.dueDate, today));
        alerts.push({
          id: `auto-inv-overdue-${inv.id}`,
          ruleId: 'invoice_overdue',
          severity: 'critical',
          audience: 'finance',
          title: `Overdue invoice: ${inv.invoiceNumber}`,
          description: `${customerLabel} owes ${formatMoneyWithCurrency(Number(inv.balanceDue), company.baseCurrency)} (${daysOver}d overdue).`,
          entityType: 'invoice',
          entityId: inv.id,
          route: `/invoices?invoiceId=${inv.id}`,
          createdAt: inv.dueDate,
        });
      } else if (cfgRow.enableInvoiceDueReminder) {
        const daysUntilDue = diffDaysBetween(today, inv.dueDate);
        if (daysUntilDue >= 0 && daysUntilDue <= cfgRow.invoiceDueSoonDays) {
          alerts.push({
            id: `auto-inv-due-${inv.id}`,
            ruleId: 'invoice_due_soon',
            severity: 'warning',
            audience: 'finance',
            title: `Invoice due soon: ${inv.invoiceNumber}`,
            description: `${customerLabel} invoice due in ${daysUntilDue}d (${formatMoneyWithCurrency(Number(inv.balanceDue), company.baseCurrency)}).`,
            entityType: 'invoice',
            entityId: inv.id,
            route: `/invoices?invoiceId=${inv.id}`,
            createdAt: inv.dueDate,
          });
        }
      }
    }

    const rank: Record<AutomationAlert['severity'], number> = {
      critical: 0,
      warning: 1,
      info: 2,
    };
    return alerts.sort((a, b) => rank[a.severity] - rank[b.severity]);
  }

  /**
   * Event-driven trigger for new lead or payment confirmation, or scheduled evaluation sweep.
   * Deduplicates using unique `(companyId, dedupeKey)` in PostgreSQL!
   */
  async enqueueRuleEvent(
    companyId: string,
    payload: Omit<AutomationQueuePayload, 'companyId' | 'jobId'> & {
      dedupeKey: string;
    },
  ): Promise<void> {
    let jobRecord;
    try {
      jobRecord = await this.prisma.automationJob.create({
        data: {
          companyId,
          ruleKey: payload.ruleKey,
          dedupeKey: payload.dedupeKey,
          entityType: payload.entityType,
          entityId: payload.entityId,
          status: 'PENDING',
          payloadJson: payload as never,
        },
      });
    } catch (err) {
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      ) {
        return; // Idempotent duplicate prevention on unique (companyId, dedupeKey)
      }
      throw err;
    }

    const fullPayload: AutomationQueuePayload = {
      ...payload,
      companyId,
      jobId: jobRecord.id,
    };

    if (this.queue) {
      try {
        const bullJob = await Promise.race([
          this.queue.add(payload.ruleKey, fullPayload, {
            jobId: `${companyId}_${payload.dedupeKey}`.replace(/[^a-zA-Z0-9_-]/g, '_'),
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
            removeOnComplete: 200,
            removeOnFail: 200,
          }),
          new Promise<never>((_resolve, reject) =>
            setTimeout(
              () => reject(new Error('BullMQ enqueue timed out while Redis is unavailable')),
              2500,
            ),
          ),
        ]);
        await this.prisma.automationJob.update({
          where: { id: jobRecord.id },
          data: { bullmqJobId: String(bullJob.id ?? '') },
        });
        return;
      } catch (err) {
        this.logger.warn(
          `BullMQ enqueue fallback for ${payload.dedupeKey}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }

    await this.executeAutomationJob(fullPayload);
  }

  private async checkLiveRecipientUnsubscribed(
    payload: AutomationQueuePayload,
  ): Promise<boolean> {
    if (payload.marketingOptIn === false || Boolean(payload.unsubscribedAt)) {
      return true;
    }
    const emailNorm = normalizeEmail(payload.recipientEmail);
    const [contact, customer, lead, byEmail] = await Promise.all([
      payload.contactId
        ? this.prisma.contact.findFirst({
            where: { id: payload.contactId, companyId: payload.companyId },
            select: { marketingOptIn: true, unsubscribedAt: true },
          })
        : Promise.resolve(null),
      payload.customerId
        ? this.prisma.customer.findFirst({
            where: { id: payload.customerId, companyId: payload.companyId },
            select: { marketingOptIn: true, unsubscribedAt: true },
          })
        : Promise.resolve(null),
      payload.leadId
        ? this.prisma.lead.findFirst({
            where: { id: payload.leadId, companyId: payload.companyId },
            select: { marketingOptIn: true, unsubscribedAt: true },
          })
        : Promise.resolve(null),
      emailNorm
        ? this.prisma.contact.findFirst({
            where: {
              companyId: payload.companyId,
              emailNormalized: emailNorm,
              OR: [{ marketingOptIn: false }, { unsubscribedAt: { not: null } }],
            },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    return Boolean(
      (contact && (!contact.marketingOptIn || contact.unsubscribedAt)) ||
        (customer && (!customer.marketingOptIn || customer.unsubscribedAt)) ||
        (lead && (!lead.marketingOptIn || lead.unsubscribedAt)) ||
        byEmail,
    );
  }

  async executeAutomationJob(payload: AutomationQueuePayload): Promise<void> {
    // Atomic claim: prevents concurrent execution & duplicate automated emails
    const claimed = await this.prisma.automationJob.updateMany({
      where: {
        id: payload.jobId,
        status: { in: ['PENDING', 'FAILED'] },
      },
      data: {
        status: 'RUNNING',
        attempts: { increment: 1 },
      },
    });
    if (claimed.count === 0) return;

    const jobRow = await this.prisma.automationJob.findUnique({
      where: { id: payload.jobId },
    });
    if (!jobRow) return;

    try {
      const cfg = await this.getConfig(payload.companyId);

      // Record in-app execution log once (avoid duplicate IN_APP_ALERT entries on retry)
      if (jobRow.attempts <= 1) {
        await this.prisma.automationExecutionLog.create({
          data: {
            companyId: payload.companyId,
            jobId: jobRow.id,
            ruleKey: payload.ruleKey,
            entityType: payload.entityType,
            entityId: payload.entityId,
            actionType: 'IN_APP_ALERT',
            status: 'SUCCEEDED',
            message: `${payload.title}: ${payload.description}`,
          },
        });
      }

      // Handle optional outbound customer email with explicit approval + live consent gates
      if (payload.autoEmailEnabled && payload.recipientEmail) {
        const isMarketingRule = payload.ruleKey !== 'payment_confirmation';
        const unsubscribed = isMarketingRule
          ? await this.checkLiveRecipientUnsubscribed(payload)
          : false;

        if (!cfg.autoSendCustomerEmailsApproved) {
          await this.prisma.automationExecutionLog.create({
            data: {
              companyId: payload.companyId,
              jobId: jobRow.id,
              ruleKey: payload.ruleKey,
              entityType: payload.entityType,
              entityId: payload.entityId,
              actionType: 'SKIPPED_APPROVAL_REQUIRED',
              status: 'SKIPPED',
              message: `Skipped auto-email to ${payload.recipientEmail}: explicit customer auto-email approval is not granted.`,
            },
          });
        } else if (unsubscribed) {
          await this.prisma.automationExecutionLog.create({
            data: {
              companyId: payload.companyId,
              jobId: jobRow.id,
              ruleKey: payload.ruleKey,
              entityType: payload.entityType,
              entityId: payload.entityId,
              actionType: 'SKIPPED_CONSENT',
              status: 'SKIPPED',
              message: `Skipped auto-email to ${payload.recipientEmail}: recipient unsubscribed or opted out.`,
            },
          });
        } else {
          // Ensure we never send a duplicate email for the same automationJobId
          const alreadySent = await this.prisma.emailMessage.findFirst({
            where: {
              companyId: payload.companyId,
              automationJobId: jobRow.id,
              status: 'SENT',
            },
          });
          if (!alreadySent) {
            const tpl = payload.templateKey
              ? await this.prisma.emailTemplate.findUnique({
                  where: {
                    companyId_key: {
                      companyId: payload.companyId,
                      key: payload.templateKey,
                    },
                  },
                })
              : null;

            const sent = await this.emailService.sendOrScheduleEmail(
              payload.companyId,
              {
                toEmail: payload.recipientEmail,
                subject: tpl?.subject ?? payload.title,
                bodyText: tpl?.bodyText ?? payload.description,
                bodyHtml: tpl?.bodyHtml,
                templateId: tpl?.id,
                contactId: payload.contactId ?? undefined,
                customerId: payload.customerId ?? undefined,
                leadId: payload.leadId ?? undefined,
                quoteId: payload.quoteId ?? undefined,
                invoiceId: payload.invoiceId ?? undefined,
                attachmentType: payload.attachmentType ?? 'NONE',
                automationJobId: jobRow.id,
                isMarketing: isMarketingRule,
              },
            );

            if (sent.status !== 'SENT') {
              throw new Error(
                `Automated email failed for ${payload.recipientEmail}: ${sent.lastError ?? 'Delivery failure'}`,
              );
            }

            await this.prisma.automationExecutionLog.create({
              data: {
                companyId: payload.companyId,
                jobId: jobRow.id,
                ruleKey: payload.ruleKey,
                entityType: payload.entityType,
                entityId: payload.entityId,
                actionType: 'EMAIL_SENT',
                status: 'SUCCEEDED',
                message: `Automated email sent to ${payload.recipientEmail} (${sent.providerMessageId}).`,
              },
            });
          }
        }
      }

      await this.prisma.automationJob.update({
        where: { id: jobRow.id },
        data: {
          status: 'COMPLETED',
          processedAt: new Date(),
          nextRetryAt: null,
          lastError: null,
        },
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Automation job failed';
      const attempts = jobRow.attempts;
      await this.prisma.automationJob.update({
        where: { id: jobRow.id },
        data: {
          status: 'FAILED',
          lastError: msg,
          nextRetryAt:
            !this.queue && attempts < jobRow.maxAttempts
              ? new Date(Date.now() + attempts * 60_000)
              : null,
        },
      });
      await this.prisma.automationExecutionLog.create({
        data: {
          companyId: payload.companyId,
          jobId: jobRow.id,
          ruleKey: payload.ruleKey,
          entityType: payload.entityType,
          entityId: payload.entityId,
          actionType: 'FAILED',
          status: 'FAILED',
          message: msg,
        },
      });
      throw err;
    }
  }

  async runCompanyAutomationCycle(companyId: string): Promise<{
    evaluatedAlerts: number;
    newlyQueuedJobs: number;
  }> {
    const [company, cfg, alerts, customers, leads] = await Promise.all([
      this.prisma.company.findUniqueOrThrow({ where: { id: companyId } }),
      this.getConfig(companyId),
      this.evaluateLiveAlerts(companyId),
      this.prisma.customer.findMany({ where: { companyId } }),
      this.prisma.lead.findMany({ where: { companyId } }),
    ]);

    const today = todayISOInTimezone(company.timezone);
    const customerMap = new Map(customers.map((c) => [c.id, c]));
    const leadMap = new Map(leads.map((l) => [l.id, l]));
    let newlyQueuedJobs = 0;

    for (const alert of alerts) {
      const dedupeKey =
        alert.ruleId === 'new_lead'
          ? `new_lead:${alert.entityId}`
          : `${alert.ruleId}:${alert.entityId}:${today}`;
      const existing = await this.prisma.automationJob.findUnique({
        where: { companyId_dedupeKey: { companyId, dedupeKey } },
      });
      if (existing) continue;

      let recipientEmail: string | null = null;
      let marketingOptIn = true;
      let unsubscribedAt: string | null = null;
      let customerId: string | null = null;
      let contactId: string | null = null;
      let leadId: string | null = null;
      let quoteId: string | null = null;
      let invoiceId: string | null = null;
      let templateKey: string | undefined;
      let autoEmailEnabled = false;
      let attachmentType: 'NONE' | 'QUOTE_PDF' | 'INVOICE_PDF' = 'NONE';

      if (alert.entityType === 'lead') {
        const lead = leadMap.get(alert.entityId);
        if (lead) {
          leadId = lead.id;
          contactId = lead.contactId;
          recipientEmail = lead.email || null;
          marketingOptIn = lead.marketingOptIn;
          unsubscribedAt = lead.unsubscribedAt?.toISOString() ?? null;
          if (alert.ruleId === 'new_lead') {
            templateKey = 'welcome';
            autoEmailEnabled = cfg.newLeadAutoEmail;
          } else if (alert.ruleId === 'rep_due_today' || alert.ruleId === 'overdue_followup') {
            templateKey = 'follow_up';
            autoEmailEnabled = cfg.followUpAutoEmail;
          }
        }
      } else if (alert.entityType === 'customer') {
        const cust = customerMap.get(alert.entityId);
        if (cust) {
          customerId = cust.id;
          contactId = cust.contactId;
          recipientEmail = cust.email || null;
          marketingOptIn = cust.marketingOptIn;
          unsubscribedAt = cust.unsubscribedAt?.toISOString() ?? null;
          if (alert.ruleId === 'customer_reorder_reminder') {
            templateKey = 'reorder_reminder';
            autoEmailEnabled = cfg.reorderAutoEmail;
          }
        }
      } else if (alert.entityType === 'quote') {
        quoteId = alert.entityId;
        const quote = await this.prisma.quote.findUnique({
          where: { id: alert.entityId },
          include: { customer: true },
        });
        if (quote) {
          customerId = quote.customerId;
          contactId = quote.contactId ?? quote.customer.contactId;
          recipientEmail = quote.customer.email || null;
          marketingOptIn = quote.customer.marketingOptIn;
          unsubscribedAt = quote.customer.unsubscribedAt?.toISOString() ?? null;
          if (alert.ruleId === 'quote_followup') {
            templateKey = 'quote_sent';
            autoEmailEnabled = cfg.quoteFollowUpAutoEmail;
            attachmentType = 'QUOTE_PDF';
          }
        }
      } else if (alert.entityType === 'invoice') {
        invoiceId = alert.entityId;
        const inv = await this.prisma.invoice.findUnique({
          where: { id: alert.entityId },
          include: { customer: true },
        });
        if (inv) {
          customerId = inv.customerId;
          contactId = inv.contactId ?? inv.customer.contactId;
          recipientEmail = inv.customer.email || null;
          marketingOptIn = inv.customer.marketingOptIn;
          unsubscribedAt = inv.customer.unsubscribedAt?.toISOString() ?? null;
          if (alert.ruleId === 'invoice_overdue') {
            templateKey = 'overdue_invoice';
            autoEmailEnabled = cfg.invoiceOverdueAutoEmail;
            attachmentType = 'INVOICE_PDF';
          }
        }
      }

      await this.enqueueRuleEvent(companyId, {
        ruleKey: alert.ruleId,
        dedupeKey,
        entityType: alert.entityType,
        entityId: alert.entityId,
        title: alert.title,
        description: alert.description,
        customerId,
        contactId,
        leadId,
        quoteId,
        invoiceId,
        recipientEmail,
        marketingOptIn,
        unsubscribedAt,
        templateKey,
        autoEmailEnabled,
        attachmentType,
      });
      newlyQueuedJobs += 1;
    }

    await this.prisma.automationConfig.update({
      where: { companyId },
      data: { lastEvaluatedAt: new Date() },
    });

    return {
      evaluatedAlerts: alerts.length,
      newlyQueuedJobs,
    };
  }

  @Cron(CronExpression.EVERY_5_MINUTES)
  async scheduledAutomationSweep(): Promise<void> {
    if (!this.prisma.isConfigured()) return;
    if (this.configService.get<string>('ENABLE_SCHEDULER') === 'false') return;
    try {
      const companies = await this.prisma.company.findMany({
        select: { id: true },
      });
      for (const company of companies) {
        try {
          await this.runCompanyAutomationCycle(company.id);
        } catch (companyErr) {
          this.logger.warn(
            `Automation cycle failed for company ${company.id}: ${companyErr instanceof Error ? companyErr.message : String(companyErr)}`,
          );
        }
      }

      // Only run DB fallback retry loop when BullMQ queue is not handling retries
      if (!this.queue) {
        const retryDue = await this.prisma.automationJob.findMany({
          where: {
            status: 'FAILED',
            nextRetryAt: { lte: new Date() },
          },
          take: 25,
        });
        for (const job of retryDue) {
          if (job.attempts >= job.maxAttempts) continue;
          const payload = job.payloadJson as unknown as AutomationQueuePayload;
          await this.executeAutomationJob({
            ...payload,
            companyId: job.companyId,
            jobId: job.id,
          }).catch((retryErr) => {
            this.logger.warn(
              `Automation retry failed for job ${job.id}: ${retryErr instanceof Error ? retryErr.message : String(retryErr)}`,
            );
          });
        }
      }
    } catch (err) {
      this.logger.warn(
        `Scheduled automation sweep error: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private mapConfig(row: {
    autoSendCustomerEmailsApproved: boolean;
    approvedAt: Date | null;
    enableNewLeadNotification: boolean;
    newLeadAutoEmail: boolean;
    enableOverdueFollowUpAlert: boolean;
    enableStalledOpportunityAlert: boolean;
    stalledOpportunityDays: number;
    enableRepDueTodayNotify: boolean;
    followUpAutoEmail: boolean;
    enableQuoteFollowUpAlert: boolean;
    quoteFollowUpDays: number;
    quoteFollowUpAutoEmail: boolean;
    enableHighDiscountManagerAlert: boolean;
    quoteDiscountThresholdPercent: unknown;
    enableLowStockAlert: boolean;
    enableCustomerReorderReminder: boolean;
    customerReorderReminderDays: number;
    reorderAutoEmail: boolean;
    enableInvoiceDueReminder: boolean;
    invoiceDueSoonDays: number;
    enableOverdueInvoiceNotification: boolean;
    invoiceOverdueAutoEmail: boolean;
    enablePaymentConfirmation: boolean;
    paymentConfirmationAutoEmail: boolean;
    lastEvaluatedAt: Date | null;
  }): AutomationConfig {
    return {
      autoSendCustomerEmailsApproved: row.autoSendCustomerEmailsApproved,
      approvedAt: row.approvedAt?.toISOString() ?? null,
      enableNewLeadNotification: row.enableNewLeadNotification,
      newLeadAutoEmail: row.newLeadAutoEmail,
      enableOverdueFollowUpAlert: row.enableOverdueFollowUpAlert,
      enableStalledOpportunityAlert: row.enableStalledOpportunityAlert,
      stalledOpportunityDays: row.stalledOpportunityDays,
      enableRepDueTodayNotify: row.enableRepDueTodayNotify,
      followUpAutoEmail: row.followUpAutoEmail,
      enableQuoteFollowUpAlert: row.enableQuoteFollowUpAlert,
      quoteFollowUpDays: row.quoteFollowUpDays,
      quoteFollowUpAutoEmail: row.quoteFollowUpAutoEmail,
      enableHighDiscountManagerAlert: row.enableHighDiscountManagerAlert,
      quoteDiscountThresholdPercent: Number(row.quoteDiscountThresholdPercent),
      enableLowStockAlert: row.enableLowStockAlert,
      enableCustomerReorderReminder: row.enableCustomerReorderReminder,
      customerReorderReminderDays: row.customerReorderReminderDays,
      reorderAutoEmail: row.reorderAutoEmail,
      enableInvoiceDueReminder: row.enableInvoiceDueReminder,
      invoiceDueSoonDays: row.invoiceDueSoonDays,
      enableOverdueInvoiceNotification: row.enableOverdueInvoiceNotification,
      invoiceOverdueAutoEmail: row.invoiceOverdueAutoEmail,
      enablePaymentConfirmation: row.enablePaymentConfirmation,
      paymentConfirmationAutoEmail: row.paymentConfirmationAutoEmail,
      lastEvaluatedAt: row.lastEvaluatedAt?.toISOString() ?? null,
    };
  }
}
