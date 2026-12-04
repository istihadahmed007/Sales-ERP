import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PERMISSION_KEYS, QUEUE_NAMES, WORKFLOW_EVENT_KEYS } from '@salesflow/shared';
import crypto from 'node:crypto';
import http from 'node:http';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

interface CapturedWebhookCall {
  headers: http.IncomingHttpHeaders;
  body: string;
}

describe('Workflow Automation Engine E2E (Triggers, Rules, Delays, Approvals, WhatsApp, Webhooks, Retries & Governance)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;
  let httpServer: http.Server;
  let webhookBaseUrl = '';
  let failWebhookNextAttempts = 0;
  const capturedWebhooks: CapturedWebhookCall[] = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.WORKER_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    process.env.LOG_PRETTY = 'false';
    process.env.SWAGGER_ENABLED = 'false';
    process.env.ALLOW_PRIVATE_WEBHOOKS = 'true';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    httpServer = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (chunk) => chunks.push(chunk as Buffer));
      req.on('end', () => {
        capturedWebhooks.push({
          headers: req.headers,
          body: Buffer.concat(chunks).toString('utf8'),
        });
        if (failWebhookNextAttempts > 0) {
          failWebhookNextAttempts -= 1;
          res.writeHead(503, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, retryable: true }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise<void>((resolve) => {
      httpServer.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = httpServer.address();
    if (addr && typeof addr === 'object') {
      webhookBaseUrl = `http://127.0.0.1:${addr.port}/hook`;
    }

    prisma = new InMemoryPrismaService();
    const noopQueue = {
      add: jest.fn().mockResolvedValue({ id: '1', name: 'noop' }),
      getJobCounts: jest.fn().mockResolvedValue({}),
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    };

    const modRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prisma)
      .overrideProvider(RedisService)
      .useValue({
        ping: jest.fn().mockResolvedValue('PONG'),
        getClient: jest.fn().mockReturnValue({ status: 'end' }),
        onModuleInit: jest.fn().mockResolvedValue(undefined),
        onModuleDestroy: jest.fn().mockResolvedValue(undefined),
      })
      .overrideProvider(getQueueToken(QUEUE_NAMES.SYSTEM_TASKS))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.AUTH_MAILER))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.DOMAIN_EVENTS))
      .useValue(noopQueue)
      .overrideProvider(getQueueToken(QUEUE_NAMES.WORKFLOW_AUTOMATION))
      .useValue(noopQueue)
      .overrideProvider(QueueService)
      .useValue({
        enqueuePing: jest.fn().mockResolvedValue({ jobId: '1' }),
        enqueueTenantProvisioned: jest.fn().mockResolvedValue({ jobId: '1' }),
        enqueueAuthEmail: jest.fn().mockResolvedValue({ jobId: 'mail-1' }),
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: 'evt-1' }),
        enqueueWorkflowStep: jest.fn().mockResolvedValue({ jobId: 'wf-1' }),
        getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: {} }),
      })
      .compile();

    app = modRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  });

  async function registerAndLogin(email: string, displayName: string) {
    await request(app.getHttpServer())
      .post('/api/v1/auth/register')
      .send({
        email,
        password: 'StrongPassword#2026',
        firstName: displayName,
        lastName: 'Tester',
      })
      .expect(201);

    const tokenRow = prisma.state.authTokens.at(-1)!;
    const rawUser = prisma.state.users.find((u) => u.email === email)!;
    rawUser.emailVerifiedAt = new Date();
    rawUser.status = 'ACTIVE';
    void tokenRow;

    const loginRes = await request(app.getHttpServer())
      .post('/api/v1/auth/login')
      .send({ email, password: 'StrongPassword#2026', deviceName: 'Jest', deviceType: 'API' })
      .expect(200);

    return {
      userId: rawUser.id as string,
      accessToken: loginRes.body.data.accessToken as string,
    };
  }

  it('executes complete automation suite with security governance, approvals, WhatsApp enforcement, signed webhooks, retries, delays, test mode, and SLA sweeps', async () => {
    const owner = await registerAndLogin('wf-owner@salesflow.test', 'Owner');
    const limitedApprover = await registerAndLogin('wf-branch-mgr@salesflow.test', 'Approver');
    const otherTenantOwner = await registerAndLogin('wf-other@salesflow.test', 'Other');

    // Provision Tenant A & Company A + Tenant B
    const tenantRes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        name: 'Workflow Enterprise',
        slug: 'wf-ent',
        defaultCurrency: 'USD',
      })
      .expect(201);
    const tenantId = tenantRes.body.data.id as string;

    const compRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/companies`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ code: 'WFCO', legalName: 'WF Co Ltd', displayName: 'WF Co', baseCurrency: 'USD' })
      .expect(201);
    const companyId = compRes.body.data.id as string;

    const otherTenantRes = await request(app.getHttpServer())
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${otherTenantOwner.accessToken}`)
      .send({ name: 'Tenant Other', slug: 'wf-other' })
      .expect(201);
    const otherTenantId = otherTenantRes.body.data.id as string;

    // Enable CRM & WORKFLOW_AUTOMATION modules cleanly
    for (const moduleKey of ['CRM', 'INVENTORY', 'ACCOUNTING', 'SALES', 'WORKFLOW_AUTOMATION']) {
      await request(app.getHttpServer())
        .put(`/api/v1/business-modules/tenants/${tenantId}`)
        .set('Authorization', `Bearer ${owner.accessToken}`)
        .send({ moduleKey, status: 'ENABLED' })
        .expect(200);
    }

    // Create a restricted role holding WORKFLOW_APPROVE ONLY (lacking crm:lead:assign & webhook:manage)
    const permApproveRow = prisma.state.permissions.find(
      (p) => p.key === PERMISSION_KEYS.WORKFLOW_APPROVE,
    )!;
    const permReadRow = prisma.state.permissions.find(
      (p) => p.key === PERMISSION_KEYS.WORKFLOW_READ,
    )!;
    const restrictedRoleId = crypto.randomUUID();
    prisma.state.roles.push({
      id: restrictedRoleId,
      tenantId,
      key: 'WORKFLOW_ONLY_APPROVER',
      name: 'Workflow Only Approver',
      rank: 25,
      isSystem: false,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prisma.state.rolePermissions.push(
      { id: crypto.randomUUID(), tenantId, roleId: restrictedRoleId, permissionId: permApproveRow.id },
      { id: crypto.randomUUID(), tenantId, roleId: restrictedRoleId, permissionId: permReadRow.id },
    );
    const limitedMembershipId = crypto.randomUUID();
    prisma.state.tenantMemberships.push({
      id: limitedMembershipId,
      tenantId,
      userId: limitedApprover.userId,
      status: 'ACTIVE',
      isOwner: false,
      joinedAt: new Date(),
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    prisma.state.membershipRoleAssignments.push({
      id: crypto.randomUUID(),
      tenantId,
      membershipId: limitedMembershipId,
      roleId: restrictedRoleId,
      scopeType: 'TENANT',
      companyId: null,
      branchId: null,
      expiresAt: null,
    });

    // Cross-tenant isolation check
    await request(app.getHttpServer())
      .get(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${otherTenantOwner.accessToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .get(`/api/v1/tenants/${otherTenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(403);

    // 1. Notification Templates & Approved WhatsApp Governance
    const emailTplRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/templates`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'LEAD_WELCOME_EMAIL',
        name: 'Welcome Email',
        channel: 'EMAIL',
        subjectTemplate: 'Welcome {{payload.fullName}} ({{event.name}})',
        bodyTemplate: 'Lead {{payload.code}} expected {{payload.expectedValue}} USD',
      })
      .expect(201);
    expect(emailTplRes.body.data.whatsappApprovalStatus).toBe('NOT_APPLICABLE');

    const waDraftRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/templates`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'BOOKING_WA_TPL',
        name: 'Booking Confirmed WhatsApp',
        channel: 'WHATSAPP',
        bodyTemplate: 'Hi {{payload.guestName}}, booking {{payload.bookingNumber}} confirmed.',
        submitForWhatsAppApproval: true,
      })
      .expect(201);
    const waTemplateId = waDraftRes.body.data.id as string;
    expect(waDraftRes.body.data.whatsappApprovalStatus).toBe('PENDING_APPROVAL');

    // Limited approver without WHATSAPP_TEMPLATE_APPROVE cannot approve WhatsApp template
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/templates/${waTemplateId}/whatsapp/approve`)
      .set('Authorization', `Bearer ${limitedApprover.accessToken}`)
      .send({ whatsappTemplateId: 'meta_bkg_conf_v1' })
      .expect(403);

    // Build workflow using the UNAPPROVED WhatsApp template first & verify it BLOCKS delivery
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'WF_BOOKING_WHATSAPP',
        name: 'Travel Booking WhatsApp Notify',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED,
        activateNow: true,
        defaultMaxRetries: 0,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Booking Confirmed', position: { x: 40, y: 100 }, config: {} },
            {
              id: 'wa1',
              type: 'ACTION',
              label: 'Send WhatsApp',
              position: { x: 300, y: 100 },
              actionType: 'SEND_WHATSAPP_TEMPLATE',
              config: { templateId: waTemplateId, to: '{{payload.phone}}' },
            },
          ],
          edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 'wa1', branch: 'NEXT' }],
        },
      })
      .expect(201);

    const blockedDispatch = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/events/dispatch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        eventName: WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED,
        idempotencyKey: 'BKG-BLOCKED-1',
        payload: { bookingNumber: 'BKG-101', guestName: 'Alice', phone: '+15551234567' },
      })
      .expect(201);
    expect(blockedDispatch.body.data.executions[0].status).toBe('FAILED');
    expect(blockedDispatch.body.data.executions[0].steps[1].status).toBe('BLOCKED');

    // Approve WhatsApp template as owner -> re-dispatch sends successfully!
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/templates/${waTemplateId}/whatsapp/approve`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ whatsappTemplateId: 'meta_bkg_conf_v1', whatsappLanguage: 'en_US' })
      .expect(201);

    const sentWaDispatch = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/events/dispatch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        eventName: WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED,
        idempotencyKey: 'BKG-SENT-1',
        payload: { bookingNumber: 'BKG-102', guestName: 'Alice', phone: '+15551234567' },
      })
      .expect(201);
    expect(sentWaDispatch.body.data.executions[0].status).toBe('COMPLETED');

    // Idempotency check: replaying exact same idempotencyKey returns deduplicated without re-running
    const dedupDispatch = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/events/dispatch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        eventName: WORKFLOW_EVENT_KEYS.BOOKING_CONFIRMED,
        idempotencyKey: 'BKG-SENT-1',
        payload: { bookingNumber: 'BKG-102', guestName: 'Alice', phone: '+15551234567' },
      })
      .expect(201);
    expect(dedupDispatch.body.data.executions[0].deduplicated).toBe(true);

    // 2. Test Mode & Enable / Disable Controls + Condition Branching + Email + Delayed Action
    const testWfRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'WF_VISA_DELAY_EMAIL',
        name: 'Visa Status Follow-up & Delay',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.VISA_STATUS_CHANGED,
        activateNow: false,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Visa Changed', position: { x: 40, y: 120 }, config: {} },
            {
              id: 'c1',
              type: 'CONDITION',
              label: 'Approved Visa?',
              position: { x: 240, y: 120 },
              config: { field: 'payload.visaStatus', operator: 'eq', value: 'APPROVED' },
            },
            {
              id: 'd1',
              type: 'DELAY',
              label: 'Wait Before Email',
              position: { x: 480, y: 40 },
              config: { delaySeconds: 0 },
            },
            {
              id: 'a_email',
              type: 'ACTION',
              label: 'Send Approval Email',
              position: { x: 720, y: 40 },
              actionType: 'SEND_EMAIL',
              config: { templateKey: 'LEAD_WELCOME_EMAIL', to: '{{payload.email}}' },
            },
            {
              id: 'a_notif',
              type: 'ACTION',
              label: 'Alert On Pending/Rejected',
              position: { x: 480, y: 200 },
              actionType: 'SEND_NOTIFICATION',
              config: { title: 'Visa Not Approved: {{payload.visaStatus}}', message: 'Check application' },
            },
          ],
          edges: [
            { id: 'e1', sourceNodeId: 't1', targetNodeId: 'c1', branch: 'NEXT' },
            { id: 'e2', sourceNodeId: 'c1', targetNodeId: 'd1', branch: 'TRUE' },
            { id: 'e3', sourceNodeId: 'd1', targetNodeId: 'a_email', branch: 'NEXT' },
            { id: 'e4', sourceNodeId: 'c1', targetNodeId: 'a_notif', branch: 'FALSE' },
          ],
        },
      })
      .expect(201);
    const visaWfId = testWfRes.body.data.id as string;

    // Test Mode Run (Dry Run while DRAFT)
    const dryRunRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/${visaWfId}/test`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        simulateOnly: true,
        payload: {
          visaStatus: 'REJECTED',
          email: 'applicant@salesflow.test',
        },
      })
      .expect(201);
    expect(dryRunRes.body.data.isTestRun).toBe(true);
    expect(dryRunRes.body.data.status).toBe('COMPLETED');
    expect(dryRunRes.body.data.steps.some((s: { nodeId: string }) => s.nodeId === 'a_notif')).toBe(true);

    // Enable workflow -> dispatch visa.status_changed (TRUE branch enters DELAY -> WAITING_DELAY)
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/${visaWfId}/enable`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);

    const visaDelayed = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/events/dispatch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        eventName: WORKFLOW_EVENT_KEYS.VISA_STATUS_CHANGED,
        payload: { visaStatus: 'APPROVED', email: 'traveler@example.com', fullName: 'Bob', code: 'V-1', expectedValue: 500 },
      })
      .expect(201);
    expect(visaDelayed.body.data.executions[0].status).toBe('WAITING_DELAY');

    // Process due delayed steps -> resumes DELAY and sends EMAIL cleanly
    const processedDelays = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/process-due`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({})
      .expect(201);
    expect(processedDelays.body.data.processedCount).toBeGreaterThanOrEqual(1);

    // Disable workflow -> verify events no longer match it
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/${visaWfId}/disable`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    const disabledDispatch = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/events/dispatch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        eventName: WORKFLOW_EVENT_KEYS.VISA_STATUS_CHANGED,
        payload: { visaStatus: 'APPROVED', email: 'ignored@example.com' },
      })
      .expect(201);
    expect(disabledDispatch.body.data.matchedWorkflows).toBe(0);

    // 3. Outgoing Webhook HMAC + Failure Retries + Backoff + Recovery Branch
    const signingSecret = 'super_secret_hmac_key_2026';
    const webhookRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/webhooks`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'PARTNER_OMS',
        name: 'Partner OMS Hook',
        url: webhookBaseUrl,
        signingSecret,
      })
      .expect(201);
    expect(webhookRes.body.data.signingSecret).toBeUndefined();

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'WF_ORDER_CONFIRMED_WEBHOOK',
        name: 'Order Confirmed Webhook with Retry',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.ORDER_CONFIRMED,
        activateNow: true,
        defaultMaxRetries: 2,
        defaultBackoffSeconds: 1,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Order Confirmed', position: { x: 40, y: 100 }, config: {} },
            { id: 'app1', type: 'APPROVAL', label: 'Finance Release', position: { x: 220, y: 100 }, config: {} },
            {
              id: 'wh1',
              type: 'ACTION',
              label: 'Push Order Webhook',
              position: { x: 440, y: 100 },
              actionType: 'CALL_WEBHOOK',
              requiredPermission: PERMISSION_KEYS.WEBHOOK_MANAGE,
              maxRetries: 2,
              backoffSeconds: 1,
              config: { webhookEndpointId: webhookRes.body.data.id },
            },
          ],
          edges: [
            { id: 'e1', sourceNodeId: 't1', targetNodeId: 'app1', branch: 'NEXT' },
            { id: 'e2', sourceNodeId: 'app1', targetNodeId: 'wh1', branch: 'APPROVED' },
          ],
        },
      })
      .expect(201);

    // Trigger order.confirmed -> pauses at Finance Release approval!
    failWebhookNextAttempts = 1; // First HTTP delivery will return 503 -> triggers automatic retry!
    const orderEvt = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/events/dispatch`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        eventName: 'sales.order.confirmed', // alias bridges cleanly to order.confirmed!
        payload: { orderNumber: 'SO-2026-88', total: 4200 },
      })
      .expect(201);
    const whExecId = orderEvt.body.data.executions[0].id as string;
    const whApprovalId = orderEvt.body.data.executions[0].approvals[0].id as string;
    expect(orderEvt.body.data.executions[0].status).toBe('WAITING_APPROVAL');

    // Governance check: limitedApprover lacks webhook:manage -> 403! Webhook NOT called yet!
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/approvals/${whApprovalId}/approve`)
      .set('Authorization', `Bearer ${limitedApprover.accessToken}`)
      .send({ reason: 'Unauthorized attempt' })
      .expect(403);
    expect(capturedWebhooks).toHaveLength(0);

    // Owner holds WORKFLOW_APPROVE & WEBHOOK_MANAGE -> approves -> Webhook attempt 1 hits 503 -> schedules Retry Attempt 2!
    const afterApprove = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/approvals/${whApprovalId}/approve`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'Verified order webhook release' })
      .expect(201);
    expect(capturedWebhooks).toHaveLength(1);
    expect(afterApprove.body.data.status).toBe('WAITING_DELAY');

    // Verify HMAC signature on received request
    const expectedSig =
      'sha256=' +
      crypto.createHmac('sha256', signingSecret).update(capturedWebhooks[0]!.body).digest('hex');
    expect(capturedWebhooks[0]!.headers['x-salesflow-signature']).toBe(expectedSig);

    // Retry execution manually (simulating worker backoff wake-up) -> attempt 2 hits 200 OK!
    const retryOk = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/executions/${whExecId}/retry`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    expect(capturedWebhooks).toHaveLength(2);
    expect(retryOk.body.data.status).toBe('COMPLETED');

    // 4. CRM lead.created real integration + Sensitive ASSIGN_LEAD_OWNER Governance Gate
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'WF_HIGH_VALUE_LEAD_ROUTE',
        name: 'Route High-Value Leads With Approval',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.LEAD_CREATED,
        activateNow: true,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Lead Created', position: { x: 40, y: 100 }, config: {} },
            {
              id: 'c1',
              type: 'CONDITION',
              label: 'High Value (>= 10000)?',
              position: { x: 240, y: 100 },
              config: { field: 'payload.expectedValue', operator: 'gte', value: 10000 },
            },
            {
              id: 'assign1',
              type: 'ACTION',
              label: 'Reassign VIP Owner',
              position: { x: 500, y: 100 },
              actionType: 'ASSIGN_LEAD_OWNER',
              requireApproval: true,
              requiredPermission: PERMISSION_KEYS.CRM_LEAD_ASSIGN,
              config: { leadId: '{{payload.leadId}}', ownerUserId: limitedApprover.userId },
            },
          ],
          edges: [
            { id: 'e1', sourceNodeId: 't1', targetNodeId: 'c1', branch: 'NEXT' },
            { id: 'e2', sourceNodeId: 'c1', targetNodeId: 'assign1', branch: 'TRUE' },
          ],
        },
      })
      .expect(201);

    // Creating a real CRM lead triggers WF_HIGH_VALUE_LEAD_ROUTE automatically via DomainEventsService!
    const leadRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/crm/leads`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        title: 'Enterprise Fleet Deal',
        fullName: 'VIP Buyer',
        email: 'vip@buyer.test',
        expectedValue: 25000,
      })
      .expect(201);
    const createdLeadId = leadRes.body.data.id as string;
    expect(leadRes.body.data.ownerUserId).toBe(owner.userId);

    // Lead reassignment must be paused WAITING_APPROVAL and lead still owned by owner
    const execsAfterLead = await request(app.getHttpServer())
      .get(`/api/v1/tenants/${tenantId}/workflows/executions`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    const leadExec = execsAfterLead.body.data.find(
      (e: { eventName: string; triggerPayload: { leadId?: string } }) =>
        e.eventName === 'lead.created' && e.triggerPayload?.leadId === createdLeadId,
    );
    expect(leadExec.status).toBe('WAITING_APPROVAL');
    const leadRowBefore = prisma.state.crmLeads.find((l) => l.id === createdLeadId)!;
    expect(leadRowBefore.ownerUserId).toBe(owner.userId);

    // Owner approves sensitive ASSIGN_LEAD_OWNER -> lead owner updates cleanly!
    const leadApprovalId = leadExec.approvals[0].id as string;
    const approvedLeadExec = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/approvals/${leadApprovalId}/approve`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({ reason: 'VIP territory routing approved' })
      .expect(201);
    expect(approvedLeadExec.body.data.status).toBe('COMPLETED');
    const leadRowAfter = prisma.state.crmLeads.find((l) => l.id === createdLeadId)!;
    expect(leadRowAfter.ownerUserId).toBe(limitedApprover.userId);

    // 5. Scheduled Workflows & Remaining Events (quotation.approved, invoice.created, stock.low, payment.received, task.overdue, payment.overdue)
    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'WF_SCHEDULED_AUDIT_DIGEST',
        name: 'Hourly Scheduled Task Alert',
        triggerType: 'SCHEDULED',
        scheduleIntervalMinutes: 15,
        activateNow: true,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Cron Tick', position: { x: 40, y: 100 }, config: {} },
            {
              id: 'n1',
              type: 'ACTION',
              label: 'Digest Alert',
              position: { x: 300, y: 100 },
              actionType: 'SEND_NOTIFICATION',
              config: { title: 'Scheduled Audit Sweep', message: 'Checked {{payload.workflowKey}}' },
            },
          ],
          edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 'n1', branch: 'NEXT' }],
        },
      })
      .expect(201);

    // Seed an overdue CRM task to verify task.overdue SLA sweep + make scheduled workflow due
    prisma.state.crmTasks.push({
      id: crypto.randomUUID(),
      tenantId,
      companyId,
      branchId: null,
      title: 'Overdue VIP Call',
      taskType: 'CALL',
      priority: 'URGENT',
      status: 'PENDING',
      dueAt: new Date(Date.now() - 3600_000),
      assignedToUserId: owner.userId,
      createdByUserId: owner.userId,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const schedWf = prisma.state.workflowDefinitions.find(
      (w) => w.key === 'WF_SCHEDULED_AUDIT_DIGEST',
    )!;
    schedWf.nextRunAt = new Date(Date.now() - 1000);

    await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .send({
        companyId,
        key: 'WF_TASK_OVERDUE_ALERT',
        name: 'Task Overdue Escalation',
        triggerType: 'EVENT',
        eventName: WORKFLOW_EVENT_KEYS.TASK_OVERDUE,
        activateNow: true,
        graphDefinition: {
          nodes: [
            { id: 't1', type: 'TRIGGER', label: 'Task Overdue', position: { x: 40, y: 100 }, config: {} },
            {
              id: 'n1',
              type: 'ACTION',
              label: 'Notify Manager',
              position: { x: 260, y: 100 },
              actionType: 'SEND_NOTIFICATION',
              config: { title: 'Overdue Task: {{payload.title}}', message: 'Follow up immediately' },
            },
          ],
          edges: [{ id: 'e1', sourceNodeId: 't1', targetNodeId: 'n1', branch: 'NEXT' }],
        },
      })
      .expect(201);

    const sweepRes = await request(app.getHttpServer())
      .post(`/api/v1/tenants/${tenantId}/workflows/schedules/run-due`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(201);
    expect(sweepRes.body.data.scheduledWorkflowsTriggered).toBeGreaterThanOrEqual(1);
    expect(sweepRes.body.data.slaEventsDispatched).toBeGreaterThanOrEqual(1);

    // Monitoring Stats & Delivery Logs verification
    const statsRes = await request(app.getHttpServer())
      .get(`/api/v1/tenants/${tenantId}/workflows/monitoring/stats`)
      .set('Authorization', `Bearer ${owner.accessToken}`)
      .expect(200);
    expect(statsRes.body.data.completedExecutions).toBeGreaterThanOrEqual(4);
    expect(statsRes.body.data.deliveriesBlocked).toBeGreaterThanOrEqual(1);
    expect(statsRes.body.data.deliveriesSent).toBeGreaterThanOrEqual(4);
    expect(statsRes.body.data.testExecutions).toBeGreaterThanOrEqual(1);
  });
});
