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
import { formatMoneyWithCurrency } from '../../common/utils/normalization.util';
import type { CompanyContext } from '../auth/auth.types';
import { buildRedisConnectionOptions } from '../health/health.service';
import { IntegrationsService } from '../integrations/integrations.service';
import { PrismaService } from '../prisma/prisma.service';
import { PdfService } from './pdf.service';

export const EMAIL_DISPATCH_QUEUE = 'email-dispatch';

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
  attachment?: { filename: string; content: Buffer; contentType: string };
}): string {
  const boundaryMixed = `=_SalesFlowMixed_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const boundaryAlt = `=_SalesFlowAlt_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const encodedSubject = `=?UTF-8?B?${Buffer.from(params.subject, 'utf8').toString('base64')}?=`;

  const headers = [
    `From: ${params.from}`,
    `To: ${params.to}`,
    ...(params.cc ? [`Cc: ${params.cc}`] : []),
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
  ];

  const altPart = [
    `--${boundaryAlt}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.text, 'utf8').toString('base64'),
    `--${boundaryAlt}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(params.html, 'utf8').toString('base64'),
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

  const base64Attachment =
    params.attachment.content
      .toString('base64')
      .match(/.{1,76}/g)
      ?.join('\r\n') ?? '';

  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${boundaryMixed}"`,
    '',
    `--${boundaryMixed}`,
    `Content-Type: multipart/alternative; boundary="${boundaryAlt}"`,
    '',
    altPart,
    `--${boundaryMixed}`,
    `Content-Type: ${params.attachment.contentType}; name="${params.attachment.filename}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${params.attachment.filename}"`,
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
    try {
      const opts = buildRedisConnectionOptions(redisUrl);
      this.dispatchQueue = new Queue(EMAIL_DISPATCH_QUEUE, {
        connection: opts,
      });
      this.dispatchWorker = new Worker<{ emailMessageId: string }>(
        EMAIL_DISPATCH_QUEUE,
        async (job: Job<{ emailMessageId: string }>) => {
          await this.deliverMessageById(job.data.emailMessageId);
        },
        {
          connection: {
            ...opts,
            lazyConnect: false,
            enableOfflineQueue: true,
          },
        },
      );
      this.dispatchWorker.on('failed', (job, err) => {
        this.logger.warn(
          `Email dispatch job ${job?.id ?? 'unknown'} failed: ${err.message}`,
        );
      });
    } catch (err) {
      this.logger.warn(
        `Email BullMQ queue init skipped: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.dispatchWorker) await this.dispatchWorker.close();
    if (this.dispatchQueue) await this.dispatchQueue.close();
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
      `<p>${input.bodyText.replace(/\n/g, '<br/>')}</p>`;

    const saved = input.id
      ? await this.prisma.emailTemplate.update({
          where: { id: input.id },
          data: {
            name: input.name.trim(),
            category: input.category,
            subject: input.subject,
            bodyText: input.bodyText,
            bodyHtml,
            active: input.active ?? true,
          },
        })
      : await this.prisma.emailTemplate.upsert({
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
    return rows.map((e) => ({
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
    }));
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
      if (!match) {
        throw new ServiceUnavailableException(
          `${preferred} is not connected and verified. Configure it in Settings -> Integrations.`,
        );
      }
      return {
        provider: preferred,
        fromEmail: match.accountEmail ?? 'no-reply@configured-provider',
      };
    }

    const gmail = conns.find((c) => c.provider === 'GMAIL');
    if (gmail) {
      return {
        provider: 'GMAIL',
        fromEmail: gmail.accountEmail ?? 'gmail-user',
      };
    }

    const smtp = conns.find((c) => c.provider === 'SMTP');
    if (smtp) {
      return {
        provider: 'SMTP',
        fromEmail: smtp.accountEmail ?? 'smtp-sender',
      };
    }

    // Check env SMTP fallback
    try {
      const envSmtp = await this.integrationsService.getSmtpCredentials(companyId);
      return { provider: 'SMTP', fromEmail: envSmtp.fromEmail };
    } catch {
      throw new ServiceUnavailableException(
        'No active email provider (Gmail OAuth or SMTP) is connected. Connect Gmail or configure SMTP in Settings -> Integrations.',
      );
    }
  }

  async sendOrScheduleEmail(
    companyId: string,
    input: SendEmailInput,
  ): Promise<EmailMessageSummary> {
    const toEmail = input.toEmail.trim();
    if (!toEmail || !toEmail.includes('@')) {
      throw new BadRequestException('A valid recipient email address is required.');
    }

    // Check consent & unsubscribe preferences if linked to a contact/customer/lead
    let resolvedContactId = input.contactId ?? null;
    if (!resolvedContactId && input.customerId) {
      const cust = await this.prisma.customer.findFirst({
        where: { id: input.customerId, companyId },
      });
      resolvedContactId = cust?.contactId ?? null;
      if (input.isMarketing && cust && (!cust.marketingOptIn || cust.unsubscribedAt)) {
        throw new BadRequestException(
          'Recipient has opted out or unsubscribed from marketing emails.',
        );
      }
    }
    if (resolvedContactId) {
      const contact = await this.prisma.contact.findFirst({
        where: { id: resolvedContactId, companyId },
      });
      if (
        input.isMarketing &&
        contact &&
        (!contact.marketingOptIn || contact.unsubscribedAt)
      ) {
        throw new BadRequestException(
          'Contact has unsubscribed from automated or marketing emails.',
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

    // Build template variables from linked Quote / Invoice / Order / Customer / Lead
    const vars: Record<string, string> = {
      companyName: company.name,
      senderName: company.name,
      recipientName: toEmail.split('@')[0],
    };

    if (input.customerId) {
      const cust = await this.prisma.customer.findFirst({
        where: { id: input.customerId, companyId },
      });
      if (cust) {
        vars.recipientName = cust.name || cust.companyName;
        vars.customerName = cust.companyName || cust.name;
      }
    } else if (input.leadId) {
      const lead = await this.prisma.lead.findFirst({
        where: { id: input.leadId, companyId },
      });
      if (lead) {
        vars.recipientName = lead.name;
        vars.leadCompany = lead.companyName;
      }
    }

    if (input.quoteId) {
      const quote = await this.prisma.quote.findFirst({
        where: { id: input.quoteId, companyId },
      });
      if (quote) {
        vars.quoteNumber = quote.quoteNumber;
        vars.quoteTotal = formatMoneyWithCurrency(
          Number(quote.total),
          company.baseCurrency,
        );
        vars.quoteExpiryDate = quote.expiryDate;
      }
    }

    if (input.orderId) {
      const order = await this.prisma.salesOrder.findFirst({
        where: { id: input.orderId, companyId },
      });
      if (order) {
        vars.orderNumber = order.orderNumber;
        vars.orderTotal = formatMoneyWithCurrency(
          Number(order.total),
          company.baseCurrency,
        );
      }
    }

    if (input.invoiceId) {
      const inv = await this.prisma.invoice.findFirst({
        where: { id: input.invoiceId, companyId },
        include: { payments: { orderBy: { createdAt: 'desc' }, take: 1 } },
      });
      if (inv) {
        vars.invoiceNumber = inv.invoiceNumber;
        vars.invoiceDueDate = inv.dueDate;
        vars.invoiceTotal = formatMoneyWithCurrency(
          Number(inv.total),
          company.baseCurrency,
        );
        vars.balanceDue = formatMoneyWithCurrency(
          Number(inv.balanceDue),
          company.baseCurrency,
        );
        if (inv.payments[0]) {
          vars.paymentAmount = formatMoneyWithCurrency(
            Number(inv.payments[0].amount),
            company.baseCurrency,
          );
        }
      }
    }

    let subject = interpolateTemplate(input.subject, vars);
    let bodyText = interpolateTemplate(input.bodyText, vars);
    let bodyHtml = interpolateTemplate(
      input.bodyHtml?.trim() ||
        `<p>${bodyText.replace(/\n/g, '<br/>')}</p>`,
      vars,
    );

    if (resolvedContactId) {
      const contact = await this.prisma.contact.findFirst({
        where: { id: resolvedContactId, companyId },
      });
      if (contact?.unsubscribeToken) {
        const apiUrl = (
          this.configService.get<string>('API_URL') ?? 'http://localhost:4000'
        ).replace(/\/+$/, '');
        const unsubUrl = `${apiUrl}/api/v1/public/unsubscribe?token=${encodeURIComponent(contact.unsubscribeToken)}`;
        bodyText += `\n\n---\nUnsubscribe from future messages: ${unsubUrl}`;
        bodyHtml += `<hr style="margin-top:24px;border:none;border-top:1px solid #e5e4f3;"/><p style="font-size:12px;color:#64657e;">Don't want these emails? <a href="${unsubUrl}">Unsubscribe</a></p>`;
      }
    }

    let attachmentFilename: string | null = null;
    const attachmentType: EmailAttachmentType = input.attachmentType ?? 'NONE';
    if (attachmentType === 'QUOTE_PDF' && (input.attachmentId || input.quoteId)) {
      const qId = input.attachmentId || input.quoteId!;
      const q = await this.prisma.quote.findFirst({
        where: { id: qId, companyId },
      });
      if (q) attachmentFilename = `${q.quoteNumber}.pdf`;
    } else if (
      attachmentType === 'INVOICE_PDF' &&
      (input.attachmentId || input.invoiceId)
    ) {
      const iId = input.attachmentId || input.invoiceId!;
      const inv = await this.prisma.invoice.findFirst({
        where: { id: iId, companyId },
      });
      if (inv) attachmentFilename = `${inv.invoiceNumber}.pdf`;
    }

    const scheduledDate = input.scheduledFor ? new Date(input.scheduledFor) : null;
    const isFuture =
      scheduledDate !== null &&
      !Number.isNaN(scheduledDate.getTime()) &&
      scheduledDate.getTime() > Date.now() + 5_000;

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
        templateId: input.templateId ?? null,
        contactId: resolvedContactId,
        customerId: input.customerId ?? null,
        leadId: input.leadId ?? null,
        quoteId: input.quoteId ?? null,
        orderId: input.orderId ?? null,
        invoiceId: input.invoiceId ?? null,
        attachmentType,
        attachmentId: input.attachmentId ?? input.quoteId ?? input.invoiceId ?? null,
        attachmentFilename,
        scheduledFor: isFuture ? scheduledDate : null,
        sentByUserId: input.sentByUserId ?? null,
        automationJobId: input.automationJobId ?? null,
      },
    });

    if (isFuture && scheduledDate) {
      if (this.dispatchQueue) {
        const delayMs = Math.max(1000, scheduledDate.getTime() - Date.now());
        await this.dispatchQueue.add(
          'send-email',
          { emailMessageId: created.id },
          {
            delay: delayMs,
            attempts: 3,
            backoff: { type: 'exponential', delay: 5000 },
          },
        );
      }
      return this.mapMessage(created);
    }

    // Immediate synchronous delivery so UI immediately gets genuine provider confirmation or real error!
    const delivered = await this.deliverMessageById(created.id);
    return this.mapMessage(delivered);
  }

  async deliverMessageById(emailMessageId: string) {
    const message = await this.prisma.emailMessage.findUnique({
      where: { id: emailMessageId },
    });
    if (!message) {
      throw new NotFoundException('Email message not found.');
    }
    if (message.status === 'SENT' || message.status === 'CANCELLED') {
      return message;
    }

    await this.prisma.emailMessage.update({
      where: { id: message.id },
      data: { status: 'SENDING' },
    });

    let attachment:
      | { filename: string; content: Buffer; contentType: string }
      | undefined;

    if (message.attachmentType === 'QUOTE_PDF' && message.attachmentId) {
      const pdf = await this.pdfService.generateQuotePdf(
        message.companyId,
        message.attachmentId,
      );
      attachment = {
        filename: pdf.filename,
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
        filename: pdf.filename,
        content: pdf.buffer,
        contentType: 'application/pdf',
      };
    }

    try {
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
          },
        );
        const payload = (await res.json()) as {
          id?: string;
          error?: { message?: string };
        };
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
        const transporter = nodemailer.createTransport({
          host: smtp.host,
          port: smtp.port,
          secure: smtp.secure,
          auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
        });
        const info = await transporter.sendMail({
          from: `"${smtp.fromName}" <${smtp.fromEmail}>`,
          to: message.toEmail,
          cc: message.ccEmail ?? undefined,
          subject: message.subject,
          text: message.bodyText,
          html: message.bodyHtml,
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
      if (this.dispatchQueue && nextRetry < message.maxRetries) {
        await this.dispatchQueue.add(
          'retry-email',
          { emailMessageId: message.id },
          { delay: nextRetry * 15_000 },
        );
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
    try {
      const due = await this.prisma.emailMessage.findMany({
        where: {
          status: 'SCHEDULED',
          scheduledFor: { lte: new Date() },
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
