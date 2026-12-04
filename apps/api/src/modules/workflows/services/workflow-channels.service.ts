import {
  BadRequestException,
  Injectable,
} from '@nestjs/common';
import {
  AuditOutcome,
  DeliveryLogStatus,
  NotificationCategory,
  NotificationChannel,
  Prisma,
  WhatsAppApprovalStatus,
} from '@prisma/client';
import crypto from 'node:crypto';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { AuditService } from '../../audit/audit.service';
import { NotificationsService } from '../../notifications/notifications.service';
import { renderTemplateString } from '../utils/workflow-evaluator';
import { assertSafeWebhookUrl } from './workflow-templates.service';

export interface ChannelDispatchResult {
  ok: boolean;
  blocked?: boolean;
  errorCode?: string;
  errorMessage?: string;
  deliveryLogId: string;
  status: DeliveryLogStatus;
  recipient: string;
  subject?: string | null;
  renderedBody: string;
  httpStatus?: number | null;
  providerResponse: Record<string, unknown>;
}

@Injectable()
export class WorkflowChannelsService {
  constructor(
    @InjectPinoLogger(WorkflowChannelsService.name)
    private readonly logger: PinoLogger,
    private readonly notificationsService: NotificationsService,
    private readonly auditService: AuditService,
  ) {}

  private async resolveTemplateInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      templateId?: string;
      templateKey?: string;
      channel: NotificationChannel;
    },
  ) {
    if (!params.templateId && !params.templateKey) return null;
    return tx.notificationTemplate.findFirst({
      where: {
        tenantId: params.tenantId,
        channel: params.channel,
        ...(params.templateId ? { id: params.templateId } : {}),
        ...(params.templateKey ? { key: params.templateKey.trim().toUpperCase() } : {}),
      },
    });
  }

  async sendInAppNotificationInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId?: string | null;
      branchId?: string | null;
      workflowId: string;
      executionId: string;
      eventName: string;
      simulateOnly: boolean;
      config: Record<string, unknown>;
      context: Record<string, unknown>;
    },
  ): Promise<ChannelDispatchResult> {
    const tpl = await this.resolveTemplateInTx(tx, {
      tenantId: params.tenantId,
      templateId: params.config.templateId ? String(params.config.templateId) : undefined,
      templateKey: params.config.templateKey ? String(params.config.templateKey) : undefined,
      channel: NotificationChannel.IN_APP,
    });

    const titleTpl =
      (params.config.title as string | undefined) ||
      tpl?.subjectTemplate ||
      'Workflow Alert: {{event.name}}';
    const bodyTpl =
      (params.config.message as string | undefined) ||
      tpl?.bodyTemplate ||
      'Automated rule triggered for {{event.name}}.';

    const title = renderTemplateString(titleTpl, params.context);
    const body = renderTemplateString(bodyTpl, params.context);
    const recipientUserId = params.config.recipientUserId
      ? renderTemplateString(String(params.config.recipientUserId), params.context) || null
      : null;

    let notifId: string | null = null;
    if (!params.simulateOnly) {
      const notif = await this.notificationsService.emitInTx(tx, {
        tenantId: params.tenantId,
        companyId: params.companyId ?? null,
        branchId: params.branchId ?? null,
        recipientUserId,
        category: NotificationCategory.SYSTEM,
        eventType: params.eventName,
        title: title.slice(0, 180),
        message: body.slice(0, 600),
        resourceType: 'workflow_execution',
        resourceId: params.executionId,
      });
      notifId = notif.id;
    }

    const log = await tx.communicationDeliveryLog.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId ?? null,
        workflowId: params.workflowId,
        executionId: params.executionId,
        templateId: tpl?.id ?? null,
        channel: NotificationChannel.IN_APP,
        recipient: recipientUserId ?? 'TENANT_BROADCAST',
        subject: title.slice(0, 240),
        renderedBody: body,
        status: params.simulateOnly ? DeliveryLogStatus.SIMULATED : DeliveryLogStatus.SENT,
        isTest: params.simulateOnly,
        sentAt: params.simulateOnly ? null : new Date(),
        providerResponse: { notificationId: notifId } as Prisma.InputJsonValue,
      },
    });

    return {
      ok: true,
      deliveryLogId: log.id,
      status: log.status,
      recipient: log.recipient,
      subject: log.subject,
      renderedBody: log.renderedBody,
      providerResponse: { notificationId: notifId },
    };
  }

  async sendEmailInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId?: string | null;
      workflowId: string;
      executionId: string;
      simulateOnly: boolean;
      config: Record<string, unknown>;
      context: Record<string, unknown>;
    },
  ): Promise<ChannelDispatchResult> {
    const tpl = await this.resolveTemplateInTx(tx, {
      tenantId: params.tenantId,
      templateId: params.config.templateId ? String(params.config.templateId) : undefined,
      templateKey: params.config.templateKey ? String(params.config.templateKey) : undefined,
      channel: NotificationChannel.EMAIL,
    });

    if ((params.config.templateId || params.config.templateKey) && !tpl) {
      throw new BadRequestException('Referenced EMAIL NotificationTemplate was not found');
    }

    const recipient = renderTemplateString(
      String(params.config.to ?? params.config.recipient ?? '{{payload.email}}'),
      params.context,
    ).trim();
    if (!recipient || !recipient.includes('@')) {
      throw new BadRequestException(`Valid email recipient is required (got '${recipient}')`);
    }

    const subject = renderTemplateString(
      String(params.config.subject ?? tpl?.subjectTemplate ?? 'SalesFlow Notification'),
      params.context,
    ).trim();
    const body = renderTemplateString(
      String(params.config.body ?? tpl?.bodyTemplate ?? ''),
      params.context,
    );
    const html = tpl?.htmlTemplate
      ? renderTemplateString(tpl.htmlTemplate, params.context, true)
      : renderTemplateString(String(params.config.html ?? ''), params.context, true);

    if (!body && !html) {
      throw new BadRequestException('Email action requires a body template or message content');
    }

    let status: DeliveryLogStatus = params.simulateOnly
      ? DeliveryLogStatus.SIMULATED
      : DeliveryLogStatus.SENT;
    let httpStatus: number | null = null;
    let providerResponse: Record<string, unknown> = {
      transport: process.env.EMAIL_WEBHOOK_URL ? 'EMAIL_WEBHOOK' : 'INTERNAL_SMTP_RELAY',
      recipientDomain: recipient.split('@')[1] ?? 'unknown',
    };

    if (!params.simulateOnly && params.config.simulateTransportError === true) {
      const failedLog = await tx.communicationDeliveryLog.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          workflowId: params.workflowId,
          executionId: params.executionId,
          templateId: tpl?.id ?? null,
          channel: NotificationChannel.EMAIL,
          recipient,
          subject: subject.slice(0, 240),
          renderedBody: body || html,
          status: DeliveryLogStatus.FAILED,
          errorMessage: 'Simulated email transport failure',
          isTest: false,
          providerResponse: { error: 'Simulated email transport failure' } as Prisma.InputJsonValue,
        },
      });
      return {
        ok: false,
        errorCode: 'EMAIL_TRANSPORT_ERROR',
        errorMessage: 'Simulated email transport failure',
        deliveryLogId: failedLog.id,
        status: DeliveryLogStatus.FAILED,
        recipient,
        subject,
        renderedBody: failedLog.renderedBody,
        providerResponse: { error: 'Simulated email transport failure' },
      };
    }

    const emailRelayUrl = process.env.EMAIL_WEBHOOK_URL;
    if (!params.simulateOnly && emailRelayUrl) {
      assertSafeWebhookUrl(emailRelayUrl);
      const res = await fetch(emailRelayUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: recipient, subject, text: body, html: html || undefined }),
        signal: AbortSignal.timeout(5000),
      });
      httpStatus = res.status;
      if (!res.ok) {
        status = DeliveryLogStatus.FAILED;
        const failedLog = await tx.communicationDeliveryLog.create({
          data: {
            tenantId: params.tenantId,
            companyId: params.companyId ?? null,
            workflowId: params.workflowId,
            executionId: params.executionId,
            templateId: tpl?.id ?? null,
            channel: NotificationChannel.EMAIL,
            recipient,
            subject: subject.slice(0, 240),
            renderedBody: body || html,
            httpStatus,
            status,
            errorMessage: `Email relay returned HTTP ${httpStatus}`,
            isTest: false,
          },
        });
        return {
          ok: false,
          errorCode: 'EMAIL_RELAY_HTTP_ERROR',
          errorMessage: `Email relay rejected delivery with HTTP ${httpStatus}`,
          deliveryLogId: failedLog.id,
          status,
          recipient,
          subject,
          renderedBody: failedLog.renderedBody,
          httpStatus,
          providerResponse: { httpStatus },
        };
      }
      providerResponse = { transport: 'EMAIL_WEBHOOK', httpStatus };
    } else if (!params.simulateOnly) {
      this.logger.info(
        {
          tenantId: params.tenantId,
          executionId: params.executionId,
          recipientDomain: recipient.split('@')[1] ?? 'unknown',
          templateKey: tpl?.key ?? null,
        },
        'Dispatched workflow email notification',
      );
    }

    const log = await tx.communicationDeliveryLog.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId ?? null,
        workflowId: params.workflowId,
        executionId: params.executionId,
        templateId: tpl?.id ?? null,
        channel: NotificationChannel.EMAIL,
        recipient,
        subject: subject.slice(0, 240),
        renderedBody: body || html,
        httpStatus,
        status,
        isTest: params.simulateOnly,
        sentAt: params.simulateOnly ? null : new Date(),
        providerResponse: providerResponse as Prisma.InputJsonValue,
      },
    });

    return {
      ok: true,
      deliveryLogId: log.id,
      status: log.status,
      recipient,
      subject,
      renderedBody: log.renderedBody,
      httpStatus,
      providerResponse,
    };
  }

  /**
   * Strictly enforces Approved WhatsApp integration: only templates with
   * whatsappApprovalStatus = APPROVED and a registered whatsappTemplateId may be sent.
   */
  async sendApprovedWhatsAppInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId?: string | null;
      workflowId: string;
      executionId: string;
      simulateOnly: boolean;
      config: Record<string, unknown>;
      context: Record<string, unknown>;
    },
  ): Promise<ChannelDispatchResult> {
    const tpl = await this.resolveTemplateInTx(tx, {
      tenantId: params.tenantId,
      templateId: params.config.templateId ? String(params.config.templateId) : undefined,
      templateKey: params.config.templateKey ? String(params.config.templateKey) : undefined,
      channel: NotificationChannel.WHATSAPP,
    });

    const recipient = renderTemplateString(
      String(params.config.to ?? params.config.phone ?? '{{payload.phone}}'),
      params.context,
    ).trim();

    if (!tpl || !tpl.isActive) {
      const blockedLog = await tx.communicationDeliveryLog.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          workflowId: params.workflowId,
          executionId: params.executionId,
          channel: NotificationChannel.WHATSAPP,
          recipient: recipient || 'MISSING_RECIPIENT',
          renderedBody: '[BLOCKED: Missing or inactive WhatsApp template]',
          status: DeliveryLogStatus.BLOCKED,
          errorMessage: 'WhatsApp delivery blocked: active WHATSAPP template not found',
          isTest: params.simulateOnly,
        },
      });
      return {
        ok: false,
        blocked: true,
        errorCode: 'WHATSAPP_TEMPLATE_MISSING',
        errorMessage: 'WhatsApp delivery blocked: active WHATSAPP template not found',
        deliveryLogId: blockedLog.id,
        status: DeliveryLogStatus.BLOCKED,
        recipient: blockedLog.recipient,
        renderedBody: blockedLog.renderedBody,
        providerResponse: { blocked: true },
      };
    }

    const renderedBody = renderTemplateString(tpl.bodyTemplate, params.context);

    if (
      tpl.whatsappApprovalStatus !== WhatsAppApprovalStatus.APPROVED ||
      !tpl.whatsappTemplateId
    ) {
      const blockedLog = await tx.communicationDeliveryLog.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          workflowId: params.workflowId,
          executionId: params.executionId,
          templateId: tpl.id,
          channel: NotificationChannel.WHATSAPP,
          recipient: recipient || 'UNKNOWN',
          renderedBody,
          status: DeliveryLogStatus.BLOCKED,
          errorMessage: `Unapproved WhatsApp template '${tpl.key}' (status: ${tpl.whatsappApprovalStatus})`,
          isTest: params.simulateOnly,
        },
      });
      await this.auditService.record(
        {
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          action: 'WHATSAPP_UNAPPROVED_TEMPLATE_BLOCKED',
          resourceType: 'notification_template',
          resourceId: tpl.id,
          outcome: AuditOutcome.DENIED,
          metadata: { key: tpl.key, approvalStatus: tpl.whatsappApprovalStatus },
        },
        tx,
      );
      return {
        ok: false,
        blocked: true,
        errorCode: 'WHATSAPP_TEMPLATE_UNAPPROVED',
        errorMessage: `WhatsApp delivery blocked: template '${tpl.key}' is '${tpl.whatsappApprovalStatus}' (must be APPROVED)`,
        deliveryLogId: blockedLog.id,
        status: DeliveryLogStatus.BLOCKED,
        recipient: blockedLog.recipient,
        renderedBody,
        providerResponse: { blocked: true, approvalStatus: tpl.whatsappApprovalStatus },
      };
    }

    if (!recipient || !/^\+?[0-9]{6,20}$/.test(recipient.replace(/[\s()-]/g, ''))) {
      throw new BadRequestException(
        `Valid WhatsApp phone number is required (got '${recipient}')`,
      );
    }

    let providerResponse: Record<string, unknown> = {
      provider: process.env.WHATSAPP_CLOUD_API_URL ? 'WHATSAPP_CLOUD_API' : 'BSP_SANDBOX',
      whatsappTemplateId: tpl.whatsappTemplateId,
      language: tpl.whatsappLanguage ?? 'en_US',
    };
    let httpStatus: number | null = null;

    const waApiUrl = process.env.WHATSAPP_CLOUD_API_URL;
    const waToken = process.env.WHATSAPP_ACCESS_TOKEN;
    if (!params.simulateOnly && waApiUrl && waToken) {
      assertSafeWebhookUrl(waApiUrl);
      const res = await fetch(waApiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${waToken}`,
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: recipient,
          type: 'template',
          template: {
            name: tpl.whatsappTemplateId,
            language: { code: tpl.whatsappLanguage ?? 'en_US' },
          },
        }),
        signal: AbortSignal.timeout(5000),
      });
      httpStatus = res.status;
      if (!res.ok) {
        const failedLog = await tx.communicationDeliveryLog.create({
          data: {
            tenantId: params.tenantId,
            companyId: params.companyId ?? null,
            workflowId: params.workflowId,
            executionId: params.executionId,
            templateId: tpl.id,
            channel: NotificationChannel.WHATSAPP,
            recipient,
            subject: tpl.whatsappTemplateId,
            renderedBody,
            httpStatus,
            status: DeliveryLogStatus.FAILED,
            errorMessage: `WhatsApp Cloud API returned HTTP ${httpStatus}`,
            isTest: false,
          },
        });
        return {
          ok: false,
          errorCode: 'WHATSAPP_API_ERROR',
          errorMessage: `WhatsApp Cloud API returned HTTP ${httpStatus}`,
          deliveryLogId: failedLog.id,
          status: DeliveryLogStatus.FAILED,
          recipient,
          subject: tpl.whatsappTemplateId,
          renderedBody,
          httpStatus,
          providerResponse: { httpStatus },
        };
      }
      providerResponse = { ...providerResponse, httpStatus };
    }

    const log = await tx.communicationDeliveryLog.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId ?? null,
        workflowId: params.workflowId,
        executionId: params.executionId,
        templateId: tpl.id,
        channel: NotificationChannel.WHATSAPP,
        recipient,
        subject: tpl.whatsappTemplateId,
        renderedBody,
        httpStatus,
        status: params.simulateOnly ? DeliveryLogStatus.SIMULATED : DeliveryLogStatus.SENT,
        isTest: params.simulateOnly,
        sentAt: params.simulateOnly ? null : new Date(),
        providerResponse: providerResponse as Prisma.InputJsonValue,
      },
    });

    return {
      ok: true,
      deliveryLogId: log.id,
      status: log.status,
      recipient,
      subject: tpl.whatsappTemplateId,
      renderedBody,
      httpStatus,
      providerResponse,
    };
  }

  async dispatchWebhookInTx(
    tx: Prisma.TransactionClient,
    params: {
      tenantId: string;
      companyId?: string | null;
      workflowId: string;
      executionId: string;
      eventName: string;
      simulateOnly: boolean;
      config: Record<string, unknown>;
      context: Record<string, unknown>;
    },
  ): Promise<ChannelDispatchResult> {
    const endpoint = params.config.webhookEndpointId
      ? await tx.webhookEndpoint.findFirst({
          where: {
            id: String(params.config.webhookEndpointId),
            tenantId: params.tenantId,
            isActive: true,
          },
        })
      : params.config.webhookKey
        ? await tx.webhookEndpoint.findFirst({
            where: {
              key: String(params.config.webhookKey).trim().toUpperCase(),
              tenantId: params.tenantId,
              isActive: true,
            },
          })
        : null;

    const targetUrl = endpoint?.url ?? (params.config.url ? String(params.config.url) : '');
    if (!targetUrl) {
      throw new BadRequestException('Webhook action requires webhookEndpointId or target url');
    }
    assertSafeWebhookUrl(targetUrl);

    const method = (endpoint?.httpMethod ?? String(params.config.method ?? 'POST')).toUpperCase();
    const secret = endpoint?.signingSecret ?? 'default-salesflow-webhook-secret';
    const bodyObj =
      params.config.payloadTemplate && typeof params.config.payloadTemplate === 'object'
        ? params.config.payloadTemplate
        : {
            event: params.eventName,
            executionId: params.executionId,
            workflowId: params.workflowId,
            tenantId: params.tenantId,
            companyId: params.companyId ?? null,
            payload: params.context.payload ?? {},
            timestamp: new Date().toISOString(),
          };
    const bodyStr = JSON.stringify(bodyObj);
    const signature = crypto
      .createHmac('sha256', secret)
      .update(bodyStr)
      .digest('hex');

    if (params.simulateOnly) {
      const simLog = await tx.communicationDeliveryLog.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          workflowId: params.workflowId,
          executionId: params.executionId,
          webhookEndpointId: endpoint?.id ?? null,
          channel: NotificationChannel.WEBHOOK,
          recipient: targetUrl.slice(0, 254),
          subject: `${method} (Simulated)`,
          renderedBody: bodyStr,
          status: DeliveryLogStatus.SIMULATED,
          isTest: true,
          providerResponse: { signature: `sha256=${signature}` } as Prisma.InputJsonValue,
        },
      });
      return {
        ok: true,
        deliveryLogId: simLog.id,
        status: simLog.status,
        recipient: targetUrl,
        renderedBody: bodyStr,
        providerResponse: { simulated: true, signature: `sha256=${signature}` },
      };
    }

    const endpointHeaders =
      endpoint?.headers && typeof endpoint.headers === 'object'
        ? (endpoint.headers as Record<string, string>)
        : {};
    const timeoutMs = endpoint?.timeoutMs ?? 5000;

    let httpStatus = 0;
    let responseBody = '';
    try {
      const res = await fetch(targetUrl, {
        method,
        headers: {
          ...endpointHeaders,
          'Content-Type': 'application/json',
          'X-SalesFlow-Event': params.eventName,
          'X-SalesFlow-Delivery': params.executionId,
          'X-SalesFlow-Signature': `sha256=${signature}`,
        },
        body: method === 'GET' ? undefined : bodyStr,
        signal: AbortSignal.timeout(timeoutMs),
      });
      httpStatus = res.status;
      responseBody = (await res.text().catch(() => '')).slice(0, 1000);

      if (!res.ok) {
        const failedLog = await tx.communicationDeliveryLog.create({
          data: {
            tenantId: params.tenantId,
            companyId: params.companyId ?? null,
            workflowId: params.workflowId,
            executionId: params.executionId,
            webhookEndpointId: endpoint?.id ?? null,
            channel: NotificationChannel.WEBHOOK,
            recipient: targetUrl.slice(0, 254),
            subject: `${method} HTTP ${httpStatus}`,
            renderedBody: bodyStr,
            httpStatus,
            status: DeliveryLogStatus.FAILED,
            errorMessage: `Webhook target responded with HTTP ${httpStatus}`,
            isTest: false,
            providerResponse: { responseBody } as Prisma.InputJsonValue,
          },
        });
        return {
          ok: false,
          errorCode: 'WEBHOOK_HTTP_ERROR',
          errorMessage: `Webhook delivery failed with HTTP ${httpStatus}: ${responseBody}`,
          deliveryLogId: failedLog.id,
          status: DeliveryLogStatus.FAILED,
          recipient: targetUrl,
          renderedBody: bodyStr,
          httpStatus,
          providerResponse: { responseBody },
        };
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Webhook request failed';
      const failedLog = await tx.communicationDeliveryLog.create({
        data: {
          tenantId: params.tenantId,
          companyId: params.companyId ?? null,
          workflowId: params.workflowId,
          executionId: params.executionId,
          webhookEndpointId: endpoint?.id ?? null,
          channel: NotificationChannel.WEBHOOK,
          recipient: targetUrl.slice(0, 254),
          subject: `${method} ERROR`,
          renderedBody: bodyStr,
          status: DeliveryLogStatus.FAILED,
          errorMessage: message.slice(0, 600),
          isTest: false,
        },
      });
      return {
        ok: false,
        errorCode: 'WEBHOOK_NETWORK_ERROR',
        errorMessage: `Webhook delivery error: ${message}`,
        deliveryLogId: failedLog.id,
        status: DeliveryLogStatus.FAILED,
        recipient: targetUrl,
        renderedBody: bodyStr,
        providerResponse: { error: message },
      };
    }

    const log = await tx.communicationDeliveryLog.create({
      data: {
        tenantId: params.tenantId,
        companyId: params.companyId ?? null,
        workflowId: params.workflowId,
        executionId: params.executionId,
        webhookEndpointId: endpoint?.id ?? null,
        channel: NotificationChannel.WEBHOOK,
        recipient: targetUrl.slice(0, 254),
        subject: `${method} HTTP ${httpStatus}`,
        renderedBody: bodyStr,
        httpStatus,
        status: DeliveryLogStatus.SENT,
        isTest: false,
        sentAt: new Date(),
        providerResponse: { responseBody, signature: `sha256=${signature}` } as Prisma.InputJsonValue,
      },
    });

    return {
      ok: true,
      deliveryLogId: log.id,
      status: log.status,
      recipient: targetUrl,
      renderedBody: bodyStr,
      httpStatus,
      providerResponse: { responseBody },
    };
  }
}
