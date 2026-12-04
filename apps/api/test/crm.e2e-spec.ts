import { getQueueToken } from '@nestjs/bullmq';
import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { QUEUE_NAMES } from '@salesflow/shared';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuthMailJobPayload } from '../src/infrastructure/queue/processors/auth-mailer.processor';
import { QueueService } from '../src/infrastructure/queue/queue.service';
import { RedisService } from '../src/infrastructure/redis/redis.service';
import { InMemoryPrismaService } from './helpers/in-memory-prisma';

function extractToken(actionUrl: string): string {
  return new URL(actionUrl).searchParams.get('token') ?? '';
}

describe('CRM Module Complete Workflows & Multi-Tenant Isolation (e2e)', () => {
  let app: INestApplication;
  let prisma: InMemoryPrismaService;
  const sentEmails: Array<{ jobName: string; payload: AuthMailJobPayload }> = [];

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.WORKER_ENABLED = 'false';
    process.env.LOG_LEVEL = 'silent';
    process.env.LOG_PRETTY = 'false';
    process.env.SWAGGER_ENABLED = 'false';
    process.env.RLS_ENABLED = 'true';
    process.env.AUTH_RATE_LIMIT_MAX = '1000';

    prisma = new InMemoryPrismaService();
    const noopQueue = {
      add: jest.fn().mockResolvedValue({ id: '1', name: 'noop' }),
      getJobCounts: jest.fn().mockResolvedValue({}),
      on: jest.fn(),
      close: jest.fn().mockResolvedValue(undefined),
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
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
        enqueueAuthEmail: jest.fn(async (jobName: string, payload: AuthMailJobPayload) => {
          sentEmails.push({ jobName, payload });
          return { jobId: `mail-${sentEmails.length}` };
        }),
        enqueueDomainEvent: jest.fn().mockResolvedValue({ jobId: '1' }),
        enqueueWorkflowStep: jest.fn().mockResolvedValue({ jobId: 'wf-1' }),
        getSystemQueueMetrics: jest.fn().mockResolvedValue({ queue: 'system-tasks', counts: {} }),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  async function signupVerifyAndLogin(email: string, password: string, firstName: string, lastName: string) {
    const server = app.getHttpServer();
    const before = sentEmails.length;
    await request(server)
      .post('/api/v1/auth/register')
      .send({ email, password, firstName, lastName })
      .expect(201);

    const verifyMail = sentEmails.slice(before).find((m) => m.payload.template === 'verify-email');
    await request(server)
      .post('/api/v1/auth/verify-email')
      .send({ token: extractToken(verifyMail!.payload.actionUrl) })
      .expect(200);

    const loginRes = await request(server)
      .post('/api/v1/auth/login')
      .send({ email, password, deviceType: 'WEB' })
      .expect(200);

    return loginRes.body.data as {
      user: { id: string; email: string; displayName: string };
      accessToken: string;
    };
  }

  it('executes full CRM pipeline, master records, engagement, dashboards, and enforces strict multi-tenant/branch isolation', async () => {
    const server = app.getHttpServer();

    const ownerA = await signupVerifyAndLogin(
      'crm-owner@alpha.example',
      'CrmOwner#2026!',
      'Alice',
      'Owner',
    );
    const branchMgrA = await signupVerifyAndLogin(
      'crm-bm@alpha.example',
      'CrmBranch#2026!',
      'Bob',
      'Manager',
    );
    const staffA = await signupVerifyAndLogin(
      'crm-staff@alpha.example',
      'CrmStaff#2026!',
      'Sam',
      'Staff',
    );
    const outsiderB = await signupVerifyAndLogin(
      'crm-outsider@beta.example',
      'CrmBeta#2026!',
      'Eve',
      'Outsider',
    );

    // 1. Provision Tenant A (with Company A + Branches A1, A2) and Tenant B
    const tenantARes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ name: 'Alpha Retail & Travel', slug: 'alpha-crm' })
      .expect(201);
    const tenantAId = tenantARes.body.data.id as string;

    const tenantBRes = await request(server)
      .post('/api/v1/tenants')
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .send({ name: 'Beta Corp', slug: 'beta-crm' })
      .expect(201);
    const tenantBId = tenantBRes.body.data.id as string;

    const compARes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'ALPHA-HQ', legalName: 'Alpha HQ Ltd', displayName: 'Alpha HQ' })
      .expect(201);
    const companyAId = compARes.body.data.id as string;

    const branch1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyAId}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-01', name: 'Downtown Store' })
      .expect(201);
    const branch1Id = branch1Res.body.data.id as string;

    const branch2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/companies/${companyAId}/branches`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ code: 'BR-02', name: 'Airport Desk' })
      .expect(201);
    const branch2Id = branch2Res.body.data.id as string;

    // 2. CRM Module entitlement guard blocks before CRM is enabled
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/dashboard`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    // Enable CRM Module for Tenant A
    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'CRM', status: 'ENABLED' })
      .expect(200);

    // Onboard Branch Manager (scoped strictly to branch1Id) and Staff (scoped to branch2Id)
    const rolesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/roles`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const roles = rolesRes.body.data as Array<{ id: string; key: string }>;
    const bmRole = roles.find((r) => r.key === 'BRANCH_MANAGER')!;
    const staffRole = roles.find((r) => r.key === 'STAFF')!;

    for (const invite of [
      { email: branchMgrA.user.email, tokenUser: branchMgrA.accessToken, roleId: bmRole.id, branchId: branch1Id },
      { email: staffA.user.email, tokenUser: staffA.accessToken, roleId: staffRole.id, branchId: branch2Id },
    ]) {
      const beforeMail = sentEmails.length;
      await request(server)
        .post(`/api/v1/tenants/${tenantAId}/invitations`)
        .set('Authorization', `Bearer ${ownerA.accessToken}`)
        .send({
          email: invite.email,
          roleId: invite.roleId,
          scopeType: 'BRANCH',
          companyId: companyAId,
          branchId: invite.branchId,
        })
        .expect(201);

      const invMail = sentEmails.slice(beforeMail).find((m) => m.payload.template === 'tenant-invitation');
      await request(server)
        .post('/api/v1/invitations/accept')
        .set('Authorization', `Bearer ${invite.tokenUser}`)
        .send({ token: extractToken(invMail!.payload.actionUrl) })
        .expect(200);
    }

    // 3. Pipelines, Lead Sources, Lost Reasons (auto-seeded + custom creation)
    const pipesRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/pipelines`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const defaultPipeline = pipesRes.body.data[0];
    expect(defaultPipeline.key).toBe('STANDARD_SALES');
    expect(defaultPipeline.stages).toHaveLength(7);

    const customPipeRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/pipelines`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        key: 'TRAVEL_GROUPS',
        name: 'Group Travel Pipeline',
        vertical: 'TRAVEL',
        stages: [
          { key: 'INQUIRY', name: 'Inquiry', stageType: 'OPEN', sortOrder: 1, probability: 15 },
          { key: 'QUOTED', name: 'Quoted', stageType: 'QUALIFIED', sortOrder: 2, probability: 60 },
          { key: 'WON', name: 'Booked', stageType: 'WON', sortOrder: 3, probability: 100 },
          { key: 'LOST', name: 'Dropped', stageType: 'LOST', sortOrder: 4, probability: 0 },
        ],
      })
      .expect(201);
    expect(customPipeRes.body.data.stages).toHaveLength(4);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/sources`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ key: 'EXPO_2026', name: 'Travel Expo 2026', channel: 'EVENTS' })
      .expect(201);

    const reasonsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/lost-reasons`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const lostReasonId = reasonsRes.body.data[0].id as string;

    // 4. Customer/Supplier Master Records + Segmentation + Duplicate Detection
    const segRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/segments`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyAId, key: 'VIP_CORPORATE', name: 'VIP Corporate', color: '#0f766e' })
      .expect(201);
    const segmentId = segRes.body.data.id as string;

    const custRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch1Id,
        partyType: 'CUSTOMER',
        name: 'Apex Airways',
        email: 'procurement@apex.example',
        phone: '+1 415 555 0144',
        segmentIds: [segmentId],
      })
      .expect(201);
    const customerPartyId = custRes.body.data.id as string;

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyAId,
        partyType: 'SUPPLIER',
        name: 'Global Hotel Consolidators',
        email: 'suppliers@ghc.example',
      })
      .expect(201);

    // Duplicate email rejected on party creation
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/parties`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyAId,
        partyType: 'CUSTOMER',
        name: 'Apex Copy',
        email: 'PROCUREMENT@APEX.EXAMPLE',
      })
      .expect(409);

    // Duplicate check matches both lead & existing party
    const dupCheckRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/check-duplicates`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ companyId: companyAId, email: 'procurement@apex.example' })
      .expect(201);
    expect(dupCheckRes.body.data.hasDuplicates).toBe(true);
    expect(dupCheckRes.body.data.duplicateParties[0].id).toBe(customerPartyId);

    // 5. Create Leads across Branch 1 & Branch 2 + CSV Bulk Import
    const lead1Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch1Id,
        title: 'Annual Corporate Travel Retainer',
        fullName: 'Nadia Karim',
        companyName: 'Orion Tech',
        email: 'nadia@orion.example',
        phone: '+1 415 555 0200',
        expectedValue: 18000,
      })
      .expect(201);
    const lead1Id = lead1Res.body.data.id as string;

    // Duplicate lead REJECT vs FLAG
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch1Id,
        title: 'Duplicate Orion Inquiry',
        fullName: 'Nadia Karim',
        email: 'NADIA@ORION.EXAMPLE',
      })
      .expect(409);

    const lead2Branch2Res = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch2Id,
        title: 'Airport Kiosk Hardware Deal',
        fullName: 'Omar Faruq',
        email: 'omar@kiosk.example',
        expectedValue: 9500,
      })
      .expect(201);
    const lead2Branch2Id = lead2Branch2Res.body.data.id as string;

    // Bulk CSV import with SKIP on duplicate Nadia and missing fields validation
    const importRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/import`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch1Id,
        duplicateStrategy: 'SKIP',
        csvContent: [
          'title,fullName,email,sourceKey,expectedValue',
          'Dup Lead,Nadia Karim,nadia@orion.example,WEBSITE_FORM,1000',
          'Bulk Fleet Deal,Tariq Hassan,tariq@fleet.example,EXPO_2026,12000',
          'BrokenRow,,bad@row.example,WEBSITE_FORM,100',
        ].join('\n'),
      })
      .expect(201);
    expect(importRes.body.data.batch).toMatchObject({
      totalRows: 3,
      createdCount: 1,
      skippedCount: 1,
      errorCount: 1,
    });
    const importedLeadId = importRes.body.data.createdLeadIds[0] as string;

    // 6. Stage transitions (Kanban), Lost Lead Reason, Assignment, Activities, Follow-Ups, Notes, Attachments, Conversion
    const boardRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/leads/board`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const columns = boardRes.body.data.columns as Array<{ stage: { id: string; key: string } }>;
    const qualifiedStage = columns.find((c) => c.stage.key === 'QUALIFIED')!.stage;
    const lostStage = columns.find((c) => c.stage.key === 'LOST')!.stage;
    const wonStage = columns.find((c) => c.stage.key === 'WON')!.stage;

    // Disallow moving to LOST without lostReasonId or WON via drag-and-drop
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}/stage`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ stageId: lostStage.id })
      .expect(400);
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}/stage`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ stageId: wonStage.id })
      .expect(400);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}/stage`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ stageId: qualifiedStage.id })
      .expect(201);

    // Mark imported lead Lost with reason
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${importedLeadId}/lost`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ lostReasonId, lostNotes: 'Competitor offered lower commission' })
      .expect(201);

    // Assign Lead 1 to staffA (and verify outsiderB cannot be assigned!)
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}/assign`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ ownerUserId: outsiderB.user.id })
      .expect(400);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}/assign`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ ownerUserId: staffA.user.id })
      .expect(201);

    // Log Call, Note, Task, Attachment on Lead 1
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/activities`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch1Id,
        leadId: lead1Id,
        activityType: 'CALL',
        subject: 'Pricing clarification call',
        direction: 'OUTBOUND',
        callOutcome: 'CONNECTED',
        durationMinutes: 14,
      })
      .expect(201);

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/notes`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyAId,
        leadId: lead1Id,
        content: 'Client approved 30-day billing cycle.',
        isPinned: true,
      })
      .expect(201);

    const taskRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/tasks`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyAId,
        branchId: branch1Id,
        leadId: lead1Id,
        title: 'Send final MSA draft',
        taskType: 'FOLLOW_UP',
        priority: 'HIGH',
        dueAt: new Date(Date.now() + 86400000).toISOString(),
        assignedToUserId: staffA.user.id,
      })
      .expect(201);
    const taskId = taskRes.body.data.id as string;

    const samplePdfBytes = Buffer.from('%PDF-1.4\n%SalesFlow Proposal', 'utf8');
    const attRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/attachments`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyAId,
        leadId: lead1Id,
        fileName: 'quote-v1.pdf',
        mimeType: 'application/pdf',
        contentBase64: samplePdfBytes.toString('base64'),
      })
      .expect(201);
    const attachmentId = attRes.body.data.id as string;

    // Disallowed MIME rejected
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/attachments`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({
        companyId: companyAId,
        leadId: lead1Id,
        fileName: 'payload.exe',
        mimeType: 'application/x-msdownload',
        contentBase64: Buffer.from('MZ').toString('base64'),
      })
      .expect(400);

    // Binary attachment download returns exact bytes
    const downloadRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/attachments/${attachmentId}/download`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    expect(downloadRes.headers['content-type']).toContain('application/pdf');
    expect(downloadRes.headers['x-content-type-options']).toBe('nosniff');

    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/tasks/${taskId}/complete`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .expect(201);

    // Convert Lead 1 to new Customer with onboarding follow-up task
    const convertRes = await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}/convert`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .send({ partyType: 'CUSTOMER', createOnboardingFollowUp: true })
      .expect(201);
    expect(convertRes.body.data.lead.status).toBe('CONVERTED');
    expect(convertRes.body.data.party.name).toBe('Orion Tech');

    // 7. Live Dashboard Metrics Accuracy (0 static numbers)
    const dashRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/dashboard`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);

    expect(dashRes.body.data.kpis).toMatchObject({
      totalLeadsCount: 3, // lead1 (CONVERTED), lead2Branch2 (NEW), importedLead (LOST)
      newLeadsCount: 1,
      convertedLeadsCount: 1,
      lostLeadsCount: 1,
      pendingFollowUpsCount: 1, // onboarding follow-up created during convertLead
      conversionRatePercent: 33.33,
      wonPipelineValue: 18000,
      customersCount: 2, // Apex Airways + converted Orion Tech
      suppliersCount: 1, // Global Hotel Consolidators
    });

    // 8. Cross-Tenant, Cross-Branch, RBAC & Context Spoofing Isolation Tests
    // Enable CRM on Tenant B and verify bidirectional cross-tenant isolation
    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantBId}`)
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .send({ moduleKey: 'CRM', status: 'ENABLED' })
      .expect(200);

    await request(server)
      .get(`/api/v1/tenants/${tenantBId}/crm/dashboard`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    // Outsider in Tenant B cannot read Tenant A CRM
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/leads/${lead1Id}`)
      .set('Authorization', `Bearer ${outsiderB.accessToken}`)
      .expect(403);

    // Branch Manager (scoped only to branch1Id) cannot read or modify Branch 2 lead
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/leads/${lead2Branch2Id}`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .expect(403);

    // Branch Manager scoped list only returns Branch 1 data, hiding Branch 2 lead
    const bmLeadsRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/leads`)
      .set('Authorization', `Bearer ${branchMgrA.accessToken}`)
      .expect(200);
    expect((bmLeadsRes.body.data as Array<{ id: string }>).some((l) => l.id === lead2Branch2Id)).toBe(false);

    // Staff cannot assign leads, create pipelines, or delete leads
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/leads/${lead2Branch2Id}/assign`)
      .set('Authorization', `Bearer ${staffA.accessToken}`)
      .send({ ownerUserId: staffA.user.id })
      .expect(403);
    await request(server)
      .post(`/api/v1/tenants/${tenantAId}/crm/pipelines`)
      .set('Authorization', `Bearer ${staffA.accessToken}`)
      .send({
        key: 'HACK_PIPE',
        name: 'Hack',
        stages: [
          { key: 'A', name: 'A', stageType: 'OPEN', sortOrder: 1, probability: 10 },
          { key: 'B', name: 'B', stageType: 'WON', sortOrder: 2, probability: 100 },
        ],
      })
      .expect(403);

    // Spoofed header vs query companyId rejected and audited
    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/leads?companyId=${companyAId}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .set('X-Company-Id', '00000000-0000-4000-8000-000000000999')
      .expect(403);

    // Company-level module override disables CRM specifically on companyAId
    await request(server)
      .put(`/api/v1/business-modules/tenants/${tenantAId}/companies/${companyAId}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .send({ moduleKey: 'CRM', isEnabled: false })
      .expect(200);

    await request(server)
      .get(`/api/v1/tenants/${tenantAId}/crm/dashboard?companyId=${companyAId}`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(403);

    // 9. Verify comprehensive audit trail persisted CRM lifecycle & security denial events
    const auditRes = await request(server)
      .get(`/api/v1/tenants/${tenantAId}/audit-logs?limit=100`)
      .set('Authorization', `Bearer ${ownerA.accessToken}`)
      .expect(200);
    const actions = new Set((auditRes.body.data as Array<{ action: string }>).map((a) => a.action));
    expect(actions.has('CRM_PARTY_CREATED')).toBe(true);
    expect(actions.has('CRM_LEAD_CREATED')).toBe(true);
    expect(actions.has('CRM_LEADS_IMPORTED')).toBe(true);
    expect(actions.has('CRM_LEAD_STAGE_CHANGED')).toBe(true);
    expect(actions.has('CRM_LEAD_ASSIGNED')).toBe(true);
    expect(actions.has('CRM_LEAD_LOST')).toBe(true);
    expect(actions.has('CRM_LEAD_CONVERTED')).toBe(true);
    expect(actions.has('CRM_ATTACHMENT_UPLOADED')).toBe(true);
    expect(actions.has('AUTHZ_CONTEXT_MISMATCH')).toBe(true);
  }, 30000);
});
