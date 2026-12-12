import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import type {
  EmailAttachmentType,
  EmailMessageSummary,
  EmailTemplate,
} from '@salesflow/shared-types';
import { Job, Queue, Worker } from 'bullmq';
import nodemailer from 'nodemailer';
import {
  formatMoneyWithCurrency,
  normalizeEmail,
  sanitizeFilename,
} from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { buildRedisConnectionOptions } from '../health/health.service';
import {
  assertSafeSmtpHost,
  IntegrationsService,
} from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { PdfService } from './pdf.service';

export const EMAIL_DISPATCH_QUEUE = 'email-dispatch';

function stripHeaderControlChars(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapBase64(input: Buffer | string): string {
  const b64 = Buffer.isBuffer(input)
    ? input.toString('base64')
    : Buffer.from(input, 'utf8').toString('base64');
  return b64.match(/.{1,76}/g)?.join('\r\n') ?? '';
}

export function interpolateTemplate(
  template: string,
  variables: Record<string, string>,
): string {
  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, key: string) => {
    return variables[key] ?? '';
  });
}

export function buildRawMimeMessage(params: {
  from: string;
  to: string;
  cc?: string | null;
  subject: string;
  text: string;
  html: string;
  listUnsubscribeUrl?: string | null;
  attachment?: { filename: string; content: Buffer; contentType: string };
}): string {
  const boundaryMixed = `=_SalesFlowMixed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const boundaryAlt = `=_SalesFlowAlt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const safeFrom = stripHeaderControlChars(params.from);
  const safeTo = stripHeaderControlChars(params.to);
  const safeCc = params.cc ? stripHeaderControlChars(params.cc) : null;
  const safeSubject = stripHeaderControlChars(params.subject);
  const encodedSubject = `=?UTF-8?B?${Buffer.from(safeSubject, 'utf8').toString('base64')}?=`;

  const headers = [
    `From: ${safeFrom}`,
    `To: ${safeTo}`,
    ...(safeCc ? [`Cc: ${safeCc}`] : []),
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    ...(params.listUnsubscribeUrl
      ? [
          `List-Unsubscribe: <${stripHeaderControlChars(params.listUnsubscribeUrl)}>`,
          'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
        ]
      : []),
  ];

  const altPart = [
    `--${boundaryAlt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(params.text),
    `--${boundaryAlt}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(params.html),
    `--${boundaryAlt}--`,
  ].join('\r\n');

  if (!params.attachment) {
    return [
      ...headers,
      `Content-Type: multipart/alternative; boundary="${boundaryAlt}"`,
      '',
      altPart,
    ].join('\r\n');
  }

  const safeAttachName = sanitizeFilename(params.attachment.filename, 'attachment.pdf');
  const safeContentType = stripHeaderControlChars(params.attachment.contentType);
  const base64Attachment = wrapBase64(params.attachment.content);

  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundaryMixed}"`,
    '',
    `--${boundaryMixed}`,
    `Content-Type: multipart/alternative; boundary="${boundaryAlt}"`,
    '',
    altPart,
    `--${boundaryMixed}`,
    `Content-Type: ${safeContentType}; name="${safeAttachName}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${safeAttachName}"`,
    '',
    base64Attachment,
    `--${boundaryMixed}--`,
  ].join('\r\n');
}

export interface SendEmailInput {
  toEmail: string;
  ccEmail?: string;
  subject: string;
  bodyText: string;
  bodyHtml?: string;
  provider?: 'GMAIL' | 'SMTP';
  templateId?: string;
  contactId?: string;
  customerId?: string;
  leadId?: string;
  quoteId?: string;
  orderId?: string;
  invoiceId?: string;
  attachmentType?: EmailAttachmentType;
  attachmentId?: string;
  scheduledFor?: string;
  isMarketing?: boolean;
  automationJobId?: string;
  sentByUserId?: string;
}

@Injectable()
export class EmailService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(EmailService.name);
  private dispatchQueue: Queue<{ emailMessageId: string }> | null = null;
  private dispatchWorker: Worker<{ emailMessageId: string }> | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly integrationsService: IntegrationsService,
    private readonly pdfService: PdfService,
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
      this.dispatchQueue = new Queue(EMAIL_DISPATCH_QUEUE, {
        connection: queueOpts,
        defaultJobOptions: {
          removeOnComplete: 200,
          removeOnFail: 200,
        },
      });
      this.dispatchQueue.on('error', (err) => {
        this.logger.warn(`Email BullMQ queue error: ${err.message}`);
      });

      if (enableWorkers) {
        const workerOpts = buildRedisConnectionOptions(redisUrl, {
          lazyConnect: false,
          enableOfflineQueue: true,
          maxRetriesPerRequest: null,
          connectTimeout: 5000,
        });
        this.dispatchWorker = new Worker<{ emailMessageId: string }>(
          EMAIL_DISPATCH_QUEUE,
          async (job: Job<{ emailMessageId: string }>) => {
            const res = await this.deliverMessageById(job.data.emailMessageId, {
              throwOnFailure: true,
            });
            if (res.status === 'FAILED') {
              throw new Error(res.lastError || 'Email delivery failed');
            }
          },
          {
            connection: workerOpts,
          },
        );
        this.dispatchWorker.on('failed', (job, err) => {
          this.logger.warn(
            `Email dispatch job ${job?.id ?? 'unknown'} failed: ${err.message}`,
          );
        });
        this.dispatchWorker.on('error', (err) => {
          this.logger.warn(`Email BullMQ worker error: ${err.message}`);
        });
      }
    } catch (err) {
      this.logger.warn(
        `Email BullMQ queue init skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.dispatchWorker) {
      await this.dispatchWorker.close().catch(() => undefined);
    }
    if (this.dispatchQueue) {
      await this.dispatchQueue.close().catch(() => undefined);
    }
  }

  async listTemplates(companyId: string): Promise<EmailTemplate[]> {
    const rows = await this.prisma.emailTemplate.findMany({
      where: { companyId },
      orderBy: [{ isSystem: 'desc' }, { name: 'asc' }],
    });
    return rows.map((r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      category: r.category as EmailTemplate['category'],
      subject: r.subject,
      bodyHtml: r.bodyHtml,
      bodyText: r.bodyText,
      isSystem: r.isSystem,
      active: r.active,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async upsertTemplate(
    ctx: CompanyContext,
    input: {
      id?: string;
      key?: string;
      name: string;
      category: EmailTemplate['category'];
      subject: string;
      bodyText: string;
      bodyHtml?: string;
      active?: boolean;
    },
  ): Promise<EmailTemplate> {
    const key =
      input.key?.trim() ||
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '') ||
      `custom_${Date.now()}`;

    const bodyHtml =
      input.bodyHtml?.trim() ||
      `<p>${escapeHtml(input.bodyText).replace(/\n/g, '<br/>')}</p>`;

    let saved;
    if (input.id) {
      // Strictly verify tenant ownership before updating (prevents cross-tenant IDOR!)
      const existing = await this.prisma.emailTemplate.findFirst({
        where: { id: input.id, companyId: ctx.companyId },
      });
      if (!existing) {
        throw new NotFoundException('Email template not found in this company.');
      }
      saved = await this.prisma.emailTemplate.update({
        where: { id: existing.id },
        data: {
          name: input.name.trim(),
          category: input.category,
          subject: input.subject,
          bodyText: input.bodyText,
          bodyHtml,
          active: input.active ?? true,
        },
      });
    } else {
      saved = await this.prisma.emailTemplate.upsert({
        where: { companyId_key: { companyId: ctx.companyId, key } },
        update: {
          name: input.name.trim(),
          category: input.category,
          subject: input.subject,
          bodyText: input.bodyText,
          bodyHtml,
          active: input.active ?? true,
        },
        create: {
          companyId: ctx.companyId,
          key,
          name: input.name.trim(),
          category: input.category,
          subject: input.subject,
          bodyText: input.bodyText,
          bodyHtml,
          isSystem: false,
          active: input.active ?? true,
        },
      });
    }

    return {
      id: saved.id,
      key: saved.key,
      name: saved.name,
      category: saved.category as EmailTemplate['category'],
      subject: saved.subject,
      bodyHtml: saved.bodyHtml,
      bodyText: saved.bodyText,
      isSystem: saved.isSystem,
      active: saved.active,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async listMessages(companyId: string): Promise<EmailMessageSummary[]> {
    const rows = await this.prisma.emailMessage.findMany({
      where: { companyId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((e) => this.mapMessage(e));
  }

  async resolveAvailableProvider(
    companyId: string,
    preferred?: 'GMAIL' | 'SMTP',
  ): Promise<{ provider: 'GMAIL' | 'SMTP'; fromEmail: string }> {
    const conns = await this.prisma.integrationConnection.findMany({
      where: {
        companyId,
        provider: { in: ['GMAIL', 'SMTP'] },
        status: 'CONNECTED',
      },
    });

    if (preferred) {
      const match = conns.find((c) => c.provider === preferred);
      if (match?.accountEmail) {
        return {
          provider: preferred,
          fromEmail: match.accountEmail,
        };
      }
      if (preferred === 'SMTP') {
        const envSmtp = await this.integrationsService
          .getSmtpCredentials(companyId)
          .catch(() => null);
        if (envSmtp?.fromEmail) {
          return { provider: 'SMTP', fromEmail: envSmtp.fromEmail };
        }
      }
      throw new ServiceUnavailableException(
        `${preferred} is not connected and verified with a valid sender email. Configure it in Settings -> Integrations.`,
      );
    }

    const gmail = conns.find((c) => c.provider === 'GMAIL' && c.accountEmail);
    if (gmail?.accountEmail) {
      return {
        provider: 'GMAIL',
        fromEmail: gmail.accountEmail,
      };
    }

    const smtp = conns.find((c) => c.provider === 'SMTP' && c.accountEmail);
    if (smtp?.accountEmail) {
      return {
        provider: 'SMTP',
        fromEmail: smtp.accountEmail,
      };
    }

    try {
      const envSmtp = await this.integrationsService.getSmtpCredentials(companyId);
      if (envSmtp.fromEmail) {
        return { provider: 'SMTP', fromEmail: envSmtp.fromEmail };
      }
    } catch {
      // Fall through to ServiceUnavailableException
    }

    throw new ServiceUnavailableException(
      'No active email provider (Gmail OAuth or SMTP) is connected. Connect Gmail or configure SMTP in Settings -> Integrations.',
    );
  }

  private async isRecipientUnsubscribed(
    companyId: string,
    opts: {
      toEmail: string;
      contactId?: string | null;
      customerId?: string | null;
      leadId?: string | null;
    },
  ): Promise<boolean> {
    const emailNorm = normalizeEmail(opts.toEmail);
    const [contact, customer, lead, byEmailContact] = await Promise.all([
      opts.contactId
        ? this.prisma.contact.findFirst({
            where: { id: opts.contactId, companyId },
            select: { marketingOptIn: true, unsubscribedAt: true },
          })
        : Promise.resolve(null),
      opts.customerId
        ? this.prisma.customer.findFirst({
            where: { id: opts.customerId, companyId },
            select: { marketingOptIn: true, unsubscribedAt: true },
          })
        : Promise.resolve(null),
      opts.leadId
        ? this.prisma.lead.findFirst({
            where: { id: opts.leadId, companyId },
            select: { marketingOptIn: true, unsubscribedAt: true },
          })
        : Promise.resolve(null),
      emailNorm
        ? this.prisma.contact.findFirst({
            where: {
              companyId,
              emailNormalized: emailNorm,
              OR: [{ marketingOptIn: false }, { unsubscribedAt: { not: null } }],
            },
            select: { id: true },
          })
        : Promise.resolve(null),
    ]);

    if (contact && (!contact.marketingOptIn || contact.unsubscribedAt)) {
      return true;
    }
    if (customer && (!customer.marketingOptIn || customer.unsubscribedAt)) {
      return true;
    }
    if (lead && (!lead.marketingOptIn || lead.unsubscribedAt)) {
      return true;
    }
    if (byEmailContact) {
      return true;
    }
    return false;
  }

  async sendOrScheduleEmail(
    companyId: string,
    input: SendEmailInput,
  ): Promise<EmailMessageSummary> {
    const toEmail = input.toEmail.trim();
    if (!toEmail || !toEmail.includes('@')) {
      throw new BadRequestException('A valid recipient email address is required.');
    }

    // Validate all tenant-scoped linked IDs so cross-tenant IDs can never be attached
    const [verifiedTemplate, verifiedContact, verifiedCustomer, verifiedLead, verifiedQuote, verifiedOrder, verifiedInvoice] =
      await Promise.all([
        input.templateId
          ? this.prisma.emailTemplate.findFirst({
              where: { id: input.templateId, companyId },
            })
          : Promise.resolve(null),
        input.contactId
          ? this.prisma.contact.findFirst({
              where: { id: input.contactId, companyId },
            })
          : Promise.resolve(null),
        input.customerId
          ? this.prisma.customer.findFirst({
              where: { id: input.customerId, companyId },
            })
          : Promise.resolve(null),
        input.leadId
          ? this.prisma.lead.findFirst({
              where: { id: input.leadId, companyId },
            })
          : Promise.resolve(null),
        input.quoteId
          ? this.prisma.quote.findFirst({
              where: { id: input.quoteId, companyId },
            })
          : Promise.resolve(null),
        input.orderId
          ? this.prisma.salesOrder.findFirst({
              where: { id: input.orderId, companyId },
            })
          : Promise.resolve(null),
        input.invoiceId
          ? this.prisma.invoice.findFirst({
              where: { id: input.invoiceId, companyId },
              include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } },
            })
          : Promise.resolve(null),
      ]);

    if (input.templateId && !verifiedTemplate) {
      throw new NotFoundException('Referenced email template not found in this company.');
    }
    if (input.contactId && !verifiedContact) {
      throw new NotFoundException('Referenced contact not found in this company.');
    }
    if (input.customerId && !verifiedCustomer) {
      throw new NotFoundException('Referenced customer not found in this company.');
    }
    if (input.leadId && !verifiedLead) {
      throw new NotFoundException('Referenced lead not found in this company.');
    }
    if (input.quoteId && !verifiedQuote) {
      throw new NotFoundException('Referenced quote not found in this company.');
    }
    if (input.orderId && !verifiedOrder) {
      throw new NotFoundException('Referenced sales order not found in this company.');
    }
    if (input.invoiceId && !verifiedInvoice) {
      throw new NotFoundException('Referenced invoice not found in this company.');
    }

    const resolvedContactId =
      verifiedContact?.id ??
      verifiedCustomer?.contactId ??
      verifiedLead?.contactId ??
      null;

    // Enforce unsubscribe / opt-out preferences on all marketing/automated promotional messages
    if (input.isMarketing) {
      const unsubscribed = await this.isRecipientUnsubscribed(companyId, {
        toEmail,
        contactId: resolvedContactId,
        customerId: verifiedCustomer?.id,
        leadId: verifiedLead?.id,
      });
      if (unsubscribed) {
        throw new BadRequestException(
          'Recipient has opted out or unsubscribed from automated/marketing emails.',
        );
      }
    }

    const resolvedProvider = await this.resolveAvailableProvider(
      companyId,
      input.provider,
    );

    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: companyId },
    });

    const vars: Record<string, string> = {
      companyName: company.name,
      senderName: company.name,
      recipientName: toEmail.split('@')[0],
    };

    if (verifiedCustomer) {
      vars.recipientName = verifiedCustomer.name || verifiedCustomer.companyName;
      vars.customerName = verifiedCustomer.companyName || verifiedCustomer.name;
    } else if (verifiedLead) {
      vars.recipientName = verifiedLead.name;
      vars.leadCompany = verifiedLead.companyName;
    } else if (verifiedContact) {
      vars.recipientName = verifiedContact.fullName;
    }

    if (verifiedQuote) {
      const formattedTotal = formatMoneyWithCurrency(
        Number(verifiedQuote.total),
        company.baseCurrency,
      );
      vars.quoteNumber = verifiedQuote.quoteNumber;
      vars.quoteTotal = formattedTotal;
      vars.quoteExpiryDate = verifiedQuote.expiryDate;
      vars.documentNumber = verifiedQuote.quoteNumber;
      vars.total = formattedTotal;
    }

    if (verifiedOrder) {
      const formattedTotal = formatMoneyWithCurrency(
        Number(verifiedOrder.total),
        company.baseCurrency,
      );
      vars.orderNumber = verifiedOrder.orderNumber;
      vars.orderTotal = formattedTotal;
      if (!vars.documentNumber) vars.documentNumber = verifiedOrder.orderNumber;
      if (!vars.total) vars.total = formattedTotal;
    }

    if (verifiedInvoice) {
      const formattedTotal = formatMoneyWithCurrency(
        Number(verifiedInvoice.total),
        company.baseCurrency,
      );
      vars.invoiceNumber = verifiedInvoice.invoiceNumber;
      vars.invoiceDueDate = verifiedInvoice.dueDate;
      vars.invoiceTotal = formattedTotal;
      vars.balanceDue = formatMoneyWithCurrency(
        Number(verifiedInvoice.balanceDue),
        company.baseCurrency,
      );
      vars.documentNumber = verifiedInvoice.invoiceNumber;
      vars.total = formattedTotal;
      if (verifiedInvoice.payments[0]) {
        vars.paymentAmount = formatMoneyWithCurrency(
          Number(verifiedInvoice.payments[0].amount),
          company.baseCurrency,
        );
      }
    }

    const htmlSafeVars: Record<string, string> = {};
    for (const [k, v] of Object.entries(vars)) {
      htmlSafeVars[k] = escapeHtml(v);
    }

    const subject = interpolateTemplate(input.subject, vars);
    let bodyText = interpolateTemplate(input.bodyText, vars);
    let bodyHtml = input.bodyHtml?.trim()
      ? interpolateTemplate(input.bodyHtml, htmlSafeVars)
      : `<p>${escapeHtml(bodyText).replace(/\n/g, '<br/>')}</p>`;

    // Attach human-friendly web unsubscribe link (/unsubscribe?token=...)
    const contactForUnsub = resolvedContactId
      ? await this.prisma.contact.findFirst({
          where: { id: resolvedContactId, companyId },
          select: { unsubscribeToken: true },
        })
      : null;
    if (contactForUnsub?.unsubscribeToken) {
      const appUrl = (
        this.configService.get<string>('APP_URL') ??
        this.configService.get<string>('WEB_ORIGIN')?.split(',')[0]?.trim() ??
        'http://localhost:3000'
      ).replace(/\/+$/, '');
      const unsubPageUrl = `${appUrl}/unsubscribe?token=${encodeURIComponent(contactForUnsub.unsubscribeToken)}`;
      bodyText += `\n\n---\nUnsubscribe from future messages: ${unsubPageUrl}`;
      bodyHtml += `<hr style="margin-top:24px;border:none;border-top:1px solid #e5e4f3;"/><p style="font-size:12px;color:#64657e;">Don't want these emails? <a href="${escapeHtml(unsubPageUrl)}">Unsubscribe</a></p>`;
    }

    let attachmentFilename: string | null = null;
    let verifiedAttachmentId: string | null = null;
    const attachmentType: EmailAttachmentType = input.attachmentType ?? 'NONE';
    if (attachmentType === 'QUOTE_PDF') {
      const qId = input.attachmentId || verifiedQuote?.id;
      if (!qId) {
        throw new BadRequestException('A quote ID is required for QUOTE_PDF attachments.');
      }
      const q = await this.prisma.quote.findFirst({
        where: { id: qId, companyId },
      });
      if (!q) {
        throw new NotFoundException('Referenced quote for PDF attachment not found.');
      }
      verifiedAttachmentId = q.id;
      attachmentFilename = `${sanitizeFilename(q.quoteNumber, 'quote')}.pdf`;
    } else if (attachmentType === 'INVOICE_PDF') {
      const iId = input.attachmentId || verifiedInvoice?.id;
      if (!iId) {
        throw new BadRequestException(
          'An invoice ID is required for INVOICE_PDF attachments.',
        );
      }
      const inv = await this.prisma.invoice.findFirst({
        where: { id: iId, companyId },
      });
      if (!inv) {
        throw new NotFoundException(
          'Referenced invoice for PDF attachment not found.',
        );
      }
      verifiedAttachmentId = inv.id;
      attachmentFilename = `${sanitizeFilename(inv.invoiceNumber, 'invoice')}.pdf`;
    }

    const scheduledDate = input.scheduledFor ? new Date(input.scheduledFor) : null;
    if (input.scheduledFor && (!scheduledDate || Number.isNaN(scheduledDate.getTime()))) {
      throw new BadRequestException('Invalid scheduledFor timestamp.');
    }
    const isFuture =
      scheduledDate !== null && scheduledDate.getTime() > Date.now() + 5_000;

    const created = await this.prisma.emailMessage.create({
      data: {
        companyId,
        provider: resolvedProvider.provider,
        status: isFuture ? 'SCHEDULED' : 'QUEUED',
        fromEmail: resolvedProvider.fromEmail,
        toEmail,
        ccEmail: input.ccEmail?.trim() || null,
        subject,
        bodyHtml,
        bodyText,
        templateId: verifiedTemplate?.id ?? null,
        contactId: resolvedContactId,
        customerId: verifiedCustomer?.id ?? null,
        leadId: verifiedLead?.id ?? null,
        quoteId: verifiedQuote?.id ?? null,
        orderId: verifiedOrder?.id ?? null,
        invoiceId: verifiedInvoice?.id ?? null,
        attachmentType,
        attachmentId: verifiedAttachmentId,
        attachmentFilename,
        scheduledFor: isFuture ? scheduledDate : null,
        sentByUserId: input.sentByUserId ?? null,
        automationJobId: input.automationJobId ?? null,
      },
    });

    if (isFuture && scheduledDate) {
      if (this.dispatchQueue) {
        const delayMs = Math.max(1000, scheduledDate.getTime() - Date.now());
        try {
          await Promise.race([
            this.dispatchQueue.add(
              'send-email',
              { emailMessageId: created.id },
              {
                jobId: `email_${created.id}`,
                delay: delayMs,
                attempts: created.maxRetries,
                backoff: { type: 'exponential', delay: 15_000 },
                removeOnComplete: 200,
                removeOnFail: 200,
              },
            ),
            new Promise<never>((_resolve, reject) =>
              setTimeout(
                () =>
                  reject(
                    new Error('Email BullMQ enqueue timed out while Redis is unavailable'),
                  ),
                2500,
              ),
            ),
          ]);
        } catch (err) {
          this.logger.warn(
            `Scheduled email ${created.id} saved to PostgreSQL; BullMQ enqueue skipped while Redis is unavailable: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
      return this.mapMessage(created);
    }

    // Immediate synchronous delivery so UI immediately gets genuine provider confirmation or real error!
    const delivered = await this.deliverMessageById(created.id);
    return this.mapMessage(delivered);
  }

  async deliverMessageById(
    emailMessageId: string,
    options?: { throwOnFailure?: boolean },
  ) {
    // Atomic claim: prevents duplicate delivery across BullMQ workers & cron sweeps
    const claimed = await this.prisma.emailMessage.updateMany({
      where: {
        id: emailMessageId,
        status: { in: ['QUEUED', 'SCHEDULED', 'FAILED'] },
      },
      data: { status: 'SENDING' },
    });

    const message = await this.prisma.emailMessage.findUnique({
      where: { id: emailMessageId },
    });
    if (!message) {
      throw new NotFoundException('Email message not found.');
    }
    if (claimed.count === 0) {
      return message;
    }

    try {
      // Re-verify consent at delivery time for automated / scheduled messages
      if (message.automationJobId) {
        const job = await this.prisma.automationJob.findUnique({
          where: { id: message.automationJobId },
          select: { ruleKey: true },
        });
        if (job && job.ruleKey !== 'payment_confirmation') {
          const unsub = await this.isRecipientUnsubscribed(message.companyId, {
            toEmail: message.toEmail,
            contactId: message.contactId,
            customerId: message.customerId,
            leadId: message.leadId,
          });
          if (unsub) {
            return await this.prisma.emailMessage.update({
              where: { id: message.id },
              data: {
                status: 'CANCELLED',
                lastError: 'Cancelled prior to delivery: recipient unsubscribed.',
              },
            });
          }
        }
      }

      let attachment:
        | { filename: string; content: Buffer; contentType: string }
        | undefined;

      if (message.attachmentType === 'QUOTE_PDF' && message.attachmentId) {
        const pdf = await this.pdfService.generateQuotePdf(
          message.companyId,
          message.attachmentId,
        );
        attachment = {
          filename: sanitizeFilename(pdf.filename, 'quote.pdf'),
          content: pdf.buffer,
          contentType: 'application/pdf',
        };
      } else if (
        message.attachmentType === 'INVOICE_PDF' &&
        message.attachmentId
      ) {
        const pdf = await this.pdfService.generateInvoicePdf(
          message.companyId,
          message.attachmentId,
        );
        attachment = {
          filename: sanitizeFilename(pdf.filename, 'invoice.pdf'),
          content: pdf.buffer,
          contentType: 'application/pdf',
        };
      }

      // Build RFC 8058 One-Click List-Unsubscribe header URL if contact has token
      let oneClickUnsubUrl: string | null = null;
      if (message.contactId) {
        const contact = await this.prisma.contact.findFirst({
          where: { id: message.contactId, companyId: message.companyId },
          select: { unsubscribeToken: true },
        });
        if (contact?.unsubscribeToken) {
          const apiUrl = (
            this.configService.get<string>('API_URL') ?? 'http://localhost:4000'
          ).replace(/\/+$/, '');
          oneClickUnsubUrl = `${apiUrl}/api/v1/public/unsubscribe?token=${encodeURIComponent(contact.unsubscribeToken)}`;
        }
      }

      let providerMessageId = '';
      if (message.provider === 'GMAIL') {
        const { accessToken, accountEmail } =
          await this.integrationsService.getValidGoogleAccessToken(
            message.companyId,
            'GMAIL',
          );
        const rawMime = buildRawMimeMessage({
          from: accountEmail || message.fromEmail,
          to: message.toEmail,
          cc: message.ccEmail,
          subject: message.subject,
          text: message.bodyText,
          html: message.bodyHtml,
          listUnsubscribeUrl: oneClickUnsubUrl,
          attachment,
        });
        const encoded = Buffer.from(rawMime, 'utf8').toString('base64url');
        const res = await fetch(
          'https://gmail.googleapis.com/gmail/v1/users/me/messages/send',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${accessToken}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({ raw: encoded }),
            signal: AbortSignal.timeout(15_000),
          },
        );
        const rawText = await res.text();
        let payload: { id?: string; error?: { message?: string } } = {};
        try {
          payload = rawText ? (JSON.parse(rawText) as typeof payload) : {};
        } catch {
          payload = { error: { message: rawText.slice(0, 200) } };
        }
        if (!res.ok || !payload.id) {
          throw new Error(
            payload.error?.message || `Gmail send failed (HTTP ${res.status}).`,
          );
        }
        providerMessageId = payload.id;
      } else {
        const smtp = await this.integrationsService.getSmtpCredentials(
          message.companyId,
        );
        const allowPrivate =
          this.configService.get<string>('ALLOW_PRIVATE_SMTP') === 'true';
        assertSafeSmtpHost(smtp.host, allowPrivate);
        const safeFromName =
          smtp.fromName.replace(/[\r\n"]/g, '').trim() || smtp.fromEmail;

        const transporter = nodemailer.createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
          connectionTimeout: 10_000,
          greetingTimeout: 10_000,
          socketTimeout: 15_000,
        });
        try {
          const info = await transporter.sendMail({
            from: `"${safeFromName}" <${smtp.fromEmail}>`,
            to: stripHeaderControlChars(message.toEmail),
            cc: message.ccEmail
              ? stripHeaderControlChars(message.ccEmail)
              : undefined,
            subject: stripHeaderControlChars(message.subject),
            text: message.bodyText,
            html: message.bodyHtml,
            headers: oneClickUnsubUrl
              ? {
                  'List-Unsubscribe': `<${oneClickUnsubUrl}>`,
                  'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
                }
              : undefined,
            attachments: attachment
              ? [
                  {
                    filename: attachment.filename,
                    content: attachment.content,
                    contentType: attachment.contentType,
                  },
                ]
              : undefined,
          });
          providerMessageId = info.messageId;
        } finally {
          transporter.close();
        }
      }

      const sentAt = new Date();
      const updated = await this.prisma.emailMessage.update({
        where: { id: message.id },
        data: {
          status: 'SENT',
          providerMessageId,
          sentAt,
          lastError: null,
        },
      });

      await this.prisma.activityLog.create({
        data: {
          companyId: message.companyId,
          entityType: 'email',
          entityId: message.id,
          customerId: message.customerId,
          contactId: message.contactId,
          title: `Email sent: ${message.subject}`,
          description: `Delivered to ${message.toEmail} via ${message.provider}.`,
          actor: message.fromEmail,
        },
      });

      return updated;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Email send failed';
      const nextRetry = message.retryCount + 1;
      const failed = await this.prisma.emailMessage.update({
        where: { id: message.id },
        data: {
          status: 'FAILED',
          retryCount: nextRetry,
          lastError: errorMsg,
        },
      });
      // Only enqueue a retry job if called synchronously (not already inside BullMQ retry)
      if (
        !options?.throwOnFailure &&
        this.dispatchQueue &&
        nextRetry < message.maxRetries
      ) {
        await this.dispatchQueue
          .add(
            'retry-email',
            { emailMessageId: message.id },
            {
              jobId: `email_retry_${message.id}_${nextRetry}`,
              delay: nextRetry * 15_000,
              attempts: 1,
              removeOnComplete: 200,
              removeOnFail: 200,
            },
          )
          .catch(() => undefined);
      }
      if (options?.throwOnFailure) {
        throw err;
      }
      return failed;
    }
  }

  async retryEmail(ctx: CompanyContext, emailId: string) {
    const existing = await this.prisma.emailMessage.findFirst({
      where: { id: emailId, companyId: ctx.companyId },
    });
    if (!existing) {
      throw new NotFoundException('Email message not found.');
    }
    const updated = await this.deliverMessageById(existing.id);
    return this.mapMessage(updated);
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async sweepScheduledEmails(): Promise<void> {
    if (!this.prisma.isConfigured()) return;
    if (this.configService.get<string>('ENABLE_SCHEDULER') === 'false') return;
    // When BullMQ is configured, scheduled jobs are delivered by BullMQ delayed jobs;
    // this sweep acts purely as a safety net for messages whose scheduledFor elapsed > 60s ago without a worker claim.
    const cutoff = this.dispatchQueue
      ? new Date(Date.now() - 60_000)
      : new Date();
    try {
      const due = await this.prisma.emailMessage.findMany({
        where: {
          status: 'SCHEDULED',
          scheduledFor: { lte: cutoff },
        },
        take: 25,
      });
      for (const msg of due) {
        await this.deliverMessageById(msg.id);
      }
    } catch (err) {
      this.logger.warn(
        `Scheduled email sweep skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  private mapMessage(e: {
    id: string;
    provider: 'GMAIL' | 'SMTP';
    status: EmailMessageSummary['status'];
    fromEmail: string;
    toEmail: string;
    ccEmail: string | null;
    subject: string;
    bodyText: string;
    attachmentType: EmailAttachmentType;
    attachmentFilename: string | null;
    contactId: string | null;
    customerId: string | null;
    leadId: string | null;
    quoteId: string | null;
    orderId: string | null;
    invoiceId: string | null;
    providerMessageId: string | null;
    retryCount: number;
    lastError: string | null;
    scheduledFor: Date | null;
    sentAt: Date | null;
    createdAt: Date;
  }): EmailMessageSummary {
    return {
      id: e.id,
      provider: e.provider,
      status: e.status,
      fromEmail: e.fromEmail,
      toEmail: e.toEmail,
      ccEmail: e.ccEmail,
      subject: e.subject,
      bodyText: e.bodyText,
      attachmentType: e.attachmentType,
      attachmentFilename: e.attachmentFilename,
      contactId: e.contactId,
      customerId: e.customerId,
      leadId: e.leadId,
      quoteId: e.quoteId,
      orderId: e.orderId,
      invoiceId: e.invoiceId,
      providerMessageId: e.providerMessageId,
      retryCount: e.retryCount,
      lastError: e.lastError,
      scheduledFor: e.scheduledFor?.toISOString() ?? null,
      sentAt: e.sentAt?.toISOString() ?? null,
      createdAt: e.createdAt.toISOString(),
    };
  }
}
