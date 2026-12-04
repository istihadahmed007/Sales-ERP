import {
  apiRequest,
  CompanyRecord,
  TenantModuleInstallRecord,
} from './crm-client';

export type AiProviderKind =
  | 'LOCAL_DETERMINISTIC'
  | 'OPENAI_COMPATIBLE'
  | 'GEMINI_REST'
  | 'ANTHROPIC_COMPATIBLE';

export type AiProposalStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXECUTED'
  | 'FAILED'
  | 'CANCELLED';

export type AiPromptStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

export interface ApprovedToolItem {
  toolKey: string;
  name: string;
  description: string;
  category: string;
  permissionKey: string;
  requiredModuleKey: string | null;
  readOnly: boolean;
  authorizedForCurrentUser: boolean;
}

export interface AiProposalRecord {
  id: string;
  tenantId: string;
  companyId: string;
  branchId?: string | null;
  interactionId?: string | null;
  proposalNumber: string;
  actionType: string;
  sourceToolKey?: string | null;
  title: string;
  rationale: string;
  payloadJson: Record<string, unknown>;
  requiredPermission: string;
  status: AiProposalStatus;
  executionResultJson?: Record<string, unknown> | null;
  errorMessage?: string | null;
  reviewedAt?: string | null;
  executedAt?: string | null;
  createdAt: string;
  requestedBy?: { id: string; displayName: string; email?: string };
  reviewedBy?: { id: string; displayName: string } | null;
  executedBy?: { id: string; displayName: string } | null;
}

export interface AiAskResponse {
  interactionId: string;
  companyId?: string;
  idempotentReplay?: boolean;
  provider: AiProviderKind;
  modelName: string;
  promptKey?: string;
  promptVersion?: number;
  questionRedacted: string;
  answerText: string;
  verifiedMetrics: Record<string, unknown>;
  permissionNotices?: string[];
  redactionSummary: {
    count: number;
    fields: unknown;
  };
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
    estimatedCostUsd: number;
  };
  latencyMs?: number;
  toolExecutions: Array<{
    toolKey: string;
    recordCount: number;
    durationMs: number;
    suggestedProposal?: {
      actionType: string;
      title: string;
      rationale: string;
      payload: Record<string, unknown>;
    } | null;
  }>;
  proposalsCreated: AiProposalRecord[];
}

export interface AiPromptTemplateRecord {
  id: string;
  tenantId: string;
  companyId?: string | null;
  key: string;
  name: string;
  version: number;
  status: AiPromptStatus;
  systemPrompt: string;
  userPromptTemplate: string;
  modelName?: string | null;
  temperature: string | number;
  isDefault: boolean;
  createdAt: string;
  activatedAt?: string | null;
}

export interface AiUsagePolicyState {
  policy: {
    id: string | null;
    tenantId: string;
    companyId: string;
    isEnabled: boolean;
    preferredProvider: AiProviderKind;
    allowExternalProvider: boolean;
    redactSensitiveFields: boolean;
    dailyRequestLimit: number;
    dailyTokenLimit: number;
    monthlyCostLimitUsd: string | number;
  };
  usage: {
    requestsToday: number;
    tokensToday: number;
    requestsThisMonth: number;
    tokensThisMonth: number;
    estimatedCostUsdThisMonth: number;
  };
}

export interface AiInteractionRecord {
  id: string;
  companyId?: string | null;
  provider: AiProviderKind;
  modelName: string;
  promptVersion?: number | null;
  questionRedacted: string;
  answerText: string;
  redactionCount: number;
  totalTokens: number;
  estimatedCostUsd: string | number;
  latencyMs: number;
  blockedReason?: string | null;
  createdAt: string;
  user?: { id: string; displayName: string };
}

export interface AiMonitoringSummary {
  overview: {
    approvedToolsCount: number;
    totalInteractions: number;
    blockedInteractions: number;
    totalTokens: number;
    estimatedCostUsd: number;
    avgLatencyMs: number;
    totalPiiRedactions: number;
    totalToolCalls: number;
    deniedToolCalls: number;
    proposalsByStatus: {
      pending: number;
      approved: number;
      executed: number;
      rejected: number;
    };
  };
  toolBreakdown: Array<{
    toolKey: string;
    total: number;
    success: number;
    denied: number;
    error: number;
    avgDurationMs: number;
  }>;
  recentToolLogs: Array<{
    id: string;
    toolKey: string;
    permissionChecked: string;
    moduleChecked?: string | null;
    status: string;
    recordCount: number;
    durationMs: number;
    errorMessage?: string | null;
    executedAt: string;
  }>;
}

export const fetchCompaniesForAi = (accessToken: string, tenantId: string) =>
  apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies`);

export const fetchTenantModulesForAi = (accessToken: string, tenantId: string) =>
  apiRequest<TenantModuleInstallRecord[]>(
    accessToken,
    `/business-modules/tenants/${tenantId}`,
  );

export const activateTenantAiModule = (accessToken: string, tenantId: string) =>
  apiRequest(accessToken, `/business-modules/tenants/${tenantId}`, {
    method: 'PUT',
    body: JSON.stringify({ moduleKey: 'AI_COPILOT', status: 'ENABLED' }),
  });

export const askAiCopilot = (
  accessToken: string,
  tenantId: string,
  body: {
    companyId?: string;
    branchId?: string;
    question: string;
    provider?: AiProviderKind;
    promptKey?: string;
    promptVersion?: number;
    autoProposeActions?: boolean;
  },
) =>
  apiRequest<AiAskResponse>(accessToken, `/tenants/${tenantId}/ai/ask`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const listApprovedAiTools = (accessToken: string, tenantId: string) =>
  apiRequest<ApprovedToolItem[]>(accessToken, `/tenants/${tenantId}/ai/tools`);

export const listAiInteractions = (
  accessToken: string,
  tenantId: string,
  companyId?: string,
) =>
  apiRequest<AiInteractionRecord[]>(
    accessToken,
    `/tenants/${tenantId}/ai/interactions${companyId ? `?companyId=${companyId}` : ''}`,
  );

export const listAiPrompts = (
  accessToken: string,
  tenantId: string,
  companyId?: string,
) =>
  apiRequest<AiPromptTemplateRecord[]>(
    accessToken,
    `/tenants/${tenantId}/ai/prompts${companyId ? `?companyId=${companyId}` : ''}`,
  );

export const createAiPromptVersion = (
  accessToken: string,
  tenantId: string,
  body: {
    companyId?: string;
    key: string;
    name: string;
    systemPrompt: string;
    userPromptTemplate: string;
    activateNow?: boolean;
  },
) =>
  apiRequest<AiPromptTemplateRecord>(accessToken, `/tenants/${tenantId}/ai/prompts`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const activateAiPromptVersion = (
  accessToken: string,
  tenantId: string,
  promptId: string,
) =>
  apiRequest<AiPromptTemplateRecord>(
    accessToken,
    `/tenants/${tenantId}/ai/prompts/${promptId}/activate`,
    { method: 'POST', body: JSON.stringify({}) },
  );

export const getAiUsagePolicy = (
  accessToken: string,
  tenantId: string,
  companyId: string,
) =>
  apiRequest<AiUsagePolicyState>(
    accessToken,
    `/tenants/${tenantId}/ai/usage-policy/${companyId}`,
  );

export const updateAiUsagePolicy = (
  accessToken: string,
  tenantId: string,
  body: {
    companyId: string;
    isEnabled?: boolean;
    preferredProvider?: AiProviderKind;
    allowExternalProvider?: boolean;
    redactSensitiveFields?: boolean;
    dailyRequestLimit?: number;
    dailyTokenLimit?: number;
    monthlyCostLimitUsd?: number;
  },
) =>
  apiRequest<AiUsagePolicyState>(accessToken, `/tenants/${tenantId}/ai/usage-policy`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });

export const listAiProposals = (
  accessToken: string,
  tenantId: string,
  companyId?: string,
) =>
  apiRequest<AiProposalRecord[]>(
    accessToken,
    `/tenants/${tenantId}/ai/proposals${companyId ? `?companyId=${companyId}` : ''}`,
  );

export const createAiProposal = (
  accessToken: string,
  tenantId: string,
  body: {
    companyId: string;
    actionType: string;
    title: string;
    rationale: string;
    payload: Record<string, unknown>;
    sourceToolKey?: string;
  },
) =>
  apiRequest<AiProposalRecord>(accessToken, `/tenants/${tenantId}/ai/proposals`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

export const decideAiProposal = (
  accessToken: string,
  tenantId: string,
  proposalId: string,
  body: { decision: 'APPROVE' | 'REJECT'; comment?: string; executeImmediately?: boolean },
) =>
  apiRequest<AiProposalRecord>(
    accessToken,
    `/tenants/${tenantId}/ai/proposals/${proposalId}/decide`,
    { method: 'POST', body: JSON.stringify(body) },
  );

export const executeAiProposal = (
  accessToken: string,
  tenantId: string,
  proposalId: string,
) =>
  apiRequest<AiProposalRecord>(
    accessToken,
    `/tenants/${tenantId}/ai/proposals/${proposalId}/execute`,
    { method: 'POST', body: JSON.stringify({}) },
  );

export const getAiMonitoring = (
  accessToken: string,
  tenantId: string,
  companyId?: string,
) =>
  apiRequest<AiMonitoringSummary>(
    accessToken,
    `/tenants/${tenantId}/ai/monitoring${companyId ? `?companyId=${companyId}` : ''}`,
  );
