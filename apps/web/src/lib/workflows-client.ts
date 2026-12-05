import { WorkflowGraph } from '@salesflow/contracts';
import {
  apiRequest,
  BranchRecord,
  CompanyRecord,
  TenantMemberRecord,
  TenantModuleInstallRecord,
} from './crm-client';
import {
  evaluateTenantModuleEntitlement,
  ResourceCollector,
  type ResourceLoadFailure,
} from './resource-loader';

export interface NotificationTemplateRecord {
  id: string;
  companyId: string | null;
  key: string;
  name: string;
  description: string | null;
  channel: 'EMAIL' | 'WHATSAPP' | 'IN_APP' | 'WEBHOOK';
  subjectTemplate: string | null;
  bodyTemplate: string;
  htmlTemplate: string | null;
  whatsappApprovalStatus: 'NOT_APPLICABLE' | 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
  whatsappTemplateId: string | null;
  whatsappLanguage: string | null;
  whatsappCategory: string | null;
  approvedBy?: { id: string; displayName: string; email: string } | null;
  approvedAt: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface WebhookEndpointRecord {
  id: string;
  companyId: string | null;
  key: string;
  name: string;
  url: string;
  httpMethod: string;
  signingSecretMasked: string;
  timeoutMs: number;
  isActive: boolean;
  createdAt: string;
}

export interface WorkflowDefinitionRecord {
  id: string;
  tenantId: string;
  companyId: string | null;
  branchId: string | null;
  key: string;
  name: string;
  description: string | null;
  triggerType: 'EVENT' | 'SCHEDULED' | 'MANUAL';
  eventName: string | null;
  scheduleCron: string | null;
  scheduleIntervalMinutes: number | null;
  nextRunAt: string | null;
  lastScheduledRunAt: string | null;
  timezone: string;
  status: 'DRAFT' | 'ACTIVE' | 'DISABLED' | 'ARCHIVED';
  testModeEnabled: boolean;
  version: number;
  defaultMaxRetries: number;
  defaultBackoffSeconds: number;
  graphDefinition: WorkflowGraph;
  createdBy?: { id: string; displayName: string; email: string } | null;
  _count?: { executions: number; approvals: number };
  createdAt: string;
  updatedAt: string;
}

export interface WorkflowStepExecutionRecord {
  id: string;
  nodeId: string;
  nodeType: 'TRIGGER' | 'CONDITION' | 'DELAY' | 'APPROVAL' | 'ACTION';
  actionType: string | null;
  sequenceNumber: number;
  status:
    | 'PENDING'
    | 'SCHEDULED'
    | 'WAITING_APPROVAL'
    | 'RUNNING'
    | 'COMPLETED'
    | 'SKIPPED'
    | 'FAILED'
    | 'BLOCKED'
    | 'CANCELLED';
  attemptNumber: number;
  maxRetries: number;
  scheduledFor: string | null;
  nextRetryAt: string | null;
  isSensitive: boolean;
  requiredPermission: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  outputSnapshot: Record<string, unknown>;
}

export interface WorkflowApprovalRequestRecord {
  id: string;
  workflowId: string;
  executionId: string;
  stepExecutionId: string;
  nodeId: string;
  targetActionType: string;
  requiredPermission: string;
  title: string;
  summary: string;
  payloadPreview: Record<string, unknown>;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED';
  decidedBy?: { id: string; displayName: string; email: string } | null;
  decidedAt: string | null;
  decisionReason: string | null;
  workflow?: { id: string; key: string; name: string };
  createdAt: string;
}

export interface WorkflowExecutionRecord {
  id: string;
  workflowId: string;
  workflowVersion: number;
  executionNumber: string;
  triggerType: 'EVENT' | 'SCHEDULED' | 'MANUAL';
  eventName: string | null;
  idempotencyKey: string;
  status:
    | 'PENDING'
    | 'RUNNING'
    | 'WAITING_DELAY'
    | 'WAITING_APPROVAL'
    | 'COMPLETED'
    | 'PARTIALLY_FAILED'
    | 'FAILED'
    | 'CANCELLED';
  isTestRun: boolean;
  simulateOnly: boolean;
  triggerPayload: Record<string, unknown>;
  currentNodeId: string | null;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  errorMessage: string | null;
  retryCount: number;
  workflow?: { id: string; key: string; name: string; triggerType: string };
  steps: WorkflowStepExecutionRecord[];
  approvals: WorkflowApprovalRequestRecord[];
}

export interface CommunicationDeliveryLogRecord {
  id: string;
  channel: 'EMAIL' | 'WHATSAPP' | 'IN_APP' | 'WEBHOOK';
  recipient: string;
  subject: string | null;
  renderedBody: string;
  httpStatus: number | null;
  status: 'QUEUED' | 'SENT' | 'SIMULATED' | 'BLOCKED' | 'FAILED';
  errorMessage: string | null;
  isTest: boolean;
  sentAt: string | null;
  createdAt: string;
  template?: { id: string; key: string; name: string; whatsappApprovalStatus: string } | null;
}

export interface WorkflowMonitoringStats {
  totalWorkflows: number;
  activeWorkflows: number;
  totalExecutions: number;
  completedExecutions: number;
  failedExecutions: number;
  waitingApprovalExecutions: number;
  waitingDelayExecutions: number;
  testExecutions: number;
  pendingApprovals: number;
  deliveriesSent: number;
  deliveriesBlocked: number;
  deliveriesFailed: number;
  avgDurationMs: number;
}

export interface WorkflowWorkspaceSnapshot {
  companies: CompanyRecord[];
  branches: BranchRecord[];
  members: TenantMemberRecord[];
  tenantModules: TenantModuleInstallRecord[];
  workflowEnabled: boolean;
  moduleCheckKnown: boolean;
  moduleError: ResourceLoadFailure | null;
  resourceErrors: ResourceLoadFailure[];
  workflows: WorkflowDefinitionRecord[];
  templates: NotificationTemplateRecord[];
  webhooks: WebhookEndpointRecord[];
  executions: WorkflowExecutionRecord[];
  approvals: WorkflowApprovalRequestRecord[];
  deliveries: CommunicationDeliveryLogRecord[];
  stats: WorkflowMonitoringStats | null;
}

export async function fetchWorkflowWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  companyId?: string,
): Promise<WorkflowWorkspaceSnapshot> {
  const cq = companyId ? `companyId=${companyId}` : '';
  const appendCompany = (base: string) =>
    cq ? `${base}${base.includes('?') ? '&' : '?'}${cq}` : base;

  const collector = new ResourceCollector();
  const [companies, branches, members, tenantModulesOutcome] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies?limit=100`),
    collector.load(
      'branches',
      'Branches',
      apiRequest<BranchRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/branches?limit=100`)),
      [],
    ),
    collector.load(
      'members',
      'Tenant Members',
      apiRequest<TenantMemberRecord[]>(accessToken, `/tenants/${tenantId}/members`),
      [],
    ),
    collector.settle(
      'tenantModules',
      'Business Modules',
      apiRequest<TenantModuleInstallRecord[]>(accessToken, `/business-modules/tenants/${tenantId}`),
      [],
    ),
  ]);

  const tenantModules = tenantModulesOutcome.data;
  const effectiveCompanyId = companyId || companies[0]?.id || '';
  const entitlement = evaluateTenantModuleEntitlement('WORKFLOW_AUTOMATION', tenantModulesOutcome);

  if (!entitlement.enabled) {
    return {
      companies,
      branches,
      members,
      tenantModules,
      workflowEnabled: false,
      moduleCheckKnown: entitlement.known,
      moduleError: entitlement.error,
      resourceErrors: collector.getErrors(),
      workflows: [],
      templates: [],
      webhooks: [],
      executions: [],
      approvals: [],
      deliveries: [],
      stats: null,
    };
  }

  const appendEffectiveCompany = (base: string) =>
    effectiveCompanyId
      ? `${base}${base.includes('?') ? '&' : '?'}companyId=${effectiveCompanyId}`
      : base;

  const [workflows, templates, webhooks, executions, approvals, deliveries, stats] =
    await Promise.all([
      collector.load('workflows', 'Workflows', apiRequest<WorkflowDefinitionRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows`)), []),
      collector.load('templates', 'Notification Templates', apiRequest<NotificationTemplateRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows/templates`)), []),
      collector.load('webhooks', 'Webhooks', apiRequest<WebhookEndpointRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows/webhooks`)), []),
      collector.load('executions', 'Workflow Executions', apiRequest<WorkflowExecutionRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows/executions`)), []),
      collector.load('approvals', 'Workflow Approvals', apiRequest<WorkflowApprovalRequestRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows/approvals`)), []),
      collector.load('deliveries', 'Delivery Logs', apiRequest<CommunicationDeliveryLogRecord[]>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows/deliveries`)), []),
      collector.load('stats', 'Workflow Monitoring Stats', apiRequest<WorkflowMonitoringStats>(accessToken, appendEffectiveCompany(`/tenants/${tenantId}/workflows/monitoring/stats`)), null),
    ]);

  return {
    companies,
    branches,
    members,
    tenantModules,
    workflowEnabled: true,
    moduleCheckKnown: true,
    moduleError: null,
    resourceErrors: collector.getErrors(),
    workflows,
    templates,
    webhooks,
    executions,
    approvals,
    deliveries,
    stats,
  };
}
