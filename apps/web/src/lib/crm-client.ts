import { type ApiEnvelope } from '@salesflow/shared';
import { getPublicApiRootUrl } from './api-client.ts';
import { getSessionBridge } from './web-session.ts';

export class ApiClientError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(
    message: string,
    status: number,
    code?: string,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
  }
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface CompanyRecord {
  id: string;
  tenantId: string;
  code: string;
  legalName: string;
  displayName: string;
  countryCode: string;
  baseCurrency: string;
  status: string;
}

export interface BranchRecord {
  id: string;
  companyId: string;
  code: string;
  name: string;
  type: string;
  status: string;
  isHeadquarters: boolean;
}

export interface TenantModuleInstallRecord {
  id: string;
  tenantId: string;
  moduleId: string;
  status: 'ENABLED' | 'TRIAL' | 'DISABLED' | 'SUSPENDED';
  module: {
    id: string;
    key: string;
    name: string;
    category: string;
  };
}

export interface TenantMemberRecord {
  id: string;
  userId: string;
  isOwner: boolean;
  status: string;
  user: {
    id: string;
    email: string;
    displayName: string;
  };
}

export interface CrmPipelineStage {
  id: string;
  key: string;
  name: string;
  stageType: 'OPEN' | 'QUALIFIED' | 'WON' | 'LOST';
  sortOrder: number;
  probability: number;
  color: string;
  wipLimit: number | null;
}

export interface CrmPipeline {
  id: string;
  tenantId: string;
  companyId: string | null;
  key: string;
  name: string;
  vertical: string;
  isDefault: boolean;
  isActive: boolean;
  stages: CrmPipelineStage[];
}

export interface CrmLeadSource {
  id: string;
  key: string;
  name: string;
  channel: string;
  isSystem: boolean;
}

export interface CrmLostReason {
  id: string;
  key: string;
  name: string;
  description: string | null;
  isSystem: boolean;
}

export interface CrmSegment {
  id: string;
  companyId: string;
  key: string;
  name: string;
  description: string | null;
  color: string;
  isDynamic: boolean;
  _count?: { parties: number };
}

export interface CrmParty {
  id: string;
  companyId: string;
  branchId: string | null;
  code: string;
  partyType: 'CUSTOMER' | 'SUPPLIER' | 'BOTH';
  kind: 'INDIVIDUAL' | 'ORGANIZATION';
  name: string;
  legalName: string | null;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  website: string | null;
  industry: string | null;
  currency: string;
  creditLimit: string | number;
  paymentTermsDays: number;
  status: 'ACTIVE' | 'INACTIVE' | 'BLOCKED';
  city: string | null;
  countryCode: string;
  tags: string[];
  ownerUserId: string | null;
  owner?: { id: string; displayName: string; email: string } | null;
  segments?: Array<{ segmentId: string; segment: CrmSegment }>;
  attachments?: CrmAttachmentMeta[];
  _count?: { notes: number; attachments: number; tasks: number };
  createdAt: string;
}

export interface CrmActivity {
  id: string;
  companyId: string;
  leadId: string | null;
  partyId: string | null;
  activityType: string;
  subject: string;
  body: string | null;
  direction: string | null;
  callOutcome: string | null;
  durationMinutes: number | null;
  meetingLocation: string | null;
  meetingLink: string | null;
  occurredAt: string;
  createdBy?: { id: string; displayName: string; email: string };
  lead?: { id: string; code: string; title: string; fullName: string } | null;
  party?: { id: string; code: string; name: string; partyType: string } | null;
}

export interface CrmTask {
  id: string;
  companyId: string;
  branchId: string | null;
  leadId: string | null;
  partyId: string | null;
  title: string;
  description: string | null;
  taskType: 'FOLLOW_UP' | 'CALL' | 'MEETING' | 'TODO';
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  dueAt: string;
  completedAt: string | null;
  assignedToUserId: string;
  assignedTo?: { id: string; displayName: string; email: string };
  lead?: { id: string; code: string; title: string; fullName: string } | null;
  party?: { id: string; code: string; name: string } | null;
}

export interface CrmNote {
  id: string;
  content: string;
  isPinned: boolean;
  createdAt: string;
  author?: { id: string; displayName: string; email: string };
}

export interface CrmAttachmentMeta {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  checksumSha256: string;
  createdAt: string;
  uploadedBy?: { id: string; displayName: string; email: string };
}

export interface CrmLead {
  id: string;
  companyId: string;
  branchId: string | null;
  code: string;
  title: string;
  fullName: string;
  companyName: string | null;
  email: string | null;
  phone: string | null;
  sourceId: string | null;
  pipelineId: string;
  stageId: string;
  ownerUserId: string | null;
  status: 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'CONVERTED' | 'LOST';
  qualificationScore: number;
  expectedValue: string | number;
  currency: string;
  expectedCloseDate: string | null;
  nextFollowUpAt: string | null;
  lastContactedAt: string | null;
  isDuplicateFlagged: boolean;
  convertedPartyId: string | null;
  tags: string[];
  createdAt: string;
  stage?: CrmPipelineStage;
  pipeline?: CrmPipeline;
  source?: CrmLeadSource | null;
  lostReason?: CrmLostReason | null;
  owner?: { id: string; displayName: string; email: string } | null;
  convertedParty?: { id: string; code: string; name: string; partyType: string } | null;
  _count?: { activities: number; tasks: number; notes: number; attachments: number };
  activities?: CrmActivity[];
  tasks?: CrmTask[];
  notes?: CrmNote[];
  attachments?: CrmAttachmentMeta[];
}

export interface CrmBoardResponse {
  pipeline: CrmPipeline;
  totalLeads: number;
  columns: Array<{
    stage: CrmPipelineStage;
    count: number;
    totalExpectedValue: number;
    leads: CrmLead[];
  }>;
}

export interface CrmDashboardResponse {
  kpis: {
    totalLeadsCount: number;
    newLeadsCount: number;
    contactedLeadsCount: number;
    qualifiedLeadsCount: number;
    convertedLeadsCount: number;
    lostLeadsCount: number;
    pendingFollowUpsCount: number;
    overdueFollowUpsCount: number;
    conversionRatePercent: number;
    winRateOnDecidedPercent: number;
    lossRatePercent: number;
    totalPipelineValue: number;
    wonPipelineValue: number;
    totalPartiesCount: number;
    customersCount: number;
    suppliersCount: number;
  };
  stageBreakdown: Array<{
    stageId: string;
    stageKey: string;
    stageName: string;
    stageType: string;
    color: string;
    count: number;
    expectedValue: number;
  }>;
  sourceBreakdown: Array<{
    sourceId: string;
    sourceName: string;
    channel: string;
    totalLeads: number;
    convertedLeads: number;
    conversionRatePercent: number;
    expectedValue: number;
  }>;
  lostReasonBreakdown: Array<{
    lostReasonId: string;
    reasonName: string;
    count: number;
  }>;
  salespersonPerformance: Array<{
    userId: string;
    displayName: string;
    email: string;
    totalLeads: number;
    newLeads: number;
    qualifiedLeads: number;
    convertedLeads: number;
    lostLeads: number;
    conversionRatePercent: number;
    pipelineValue: number;
    wonValue: number;
    pendingTasks: number;
    completedTasks: number;
    activitiesLogged: number;
  }>;
  upcomingFollowUps: CrmTask[];
}

export interface AuditLogRecord {
  id: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'ERROR';
  companyId: string | null;
  branchId: string | null;
  createdAt: string;
  actor?: { id: string; email: string; displayName: string } | null;
  metadata?: Record<string, unknown>;
}

interface ApiSuccessWithPagination<T> {
  success: true;
  data: T;
  pagination?: PaginationMeta;
}

async function fetchApiEnvelope<T>(
  accessToken: string,
  path: string,
  options: RequestInit = {},
): Promise<ApiSuccessWithPagination<T>> {
  const rootUrl = getPublicApiRootUrl();
  const bridge = getSessionBridge();
  const initialToken = bridge?.getAccessToken() || accessToken;

  const sendWithToken = async (
    token: string,
  ): Promise<{ res: Response; payload: (ApiEnvelope<T> & { pagination?: PaginationMeta }) | null }> => {
    const headers = new Headers(options.headers);
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (options.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${rootUrl}/api/v1${path}`, {
      ...options,
      headers,
    });

    const payload = (await res.json().catch(() => null)) as
      | (ApiEnvelope<T> & { pagination?: PaginationMeta })
      | null;
    return { res, payload };
  };

  let { res, payload } = await sendWithToken(initialToken);

  if (res.status === 401 && bridge) {
    const refreshedToken = await bridge.refreshAccessToken();
    if (refreshedToken) {
      ({ res, payload } = await sendWithToken(refreshedToken));
    } else {
      bridge.onSessionInvalidated('Session expired or unauthorized. Please sign in again.');
    }
  }

  if (!res.ok || !payload?.success) {
    const errObj = payload && !payload.success ? payload.error : undefined;
    throw new ApiClientError(
      errObj?.message || `Request failed with status ${res.status}`,
      res.status,
      errObj?.code,
    );
  }

  return payload as ApiSuccessWithPagination<T>;
}

export async function apiRequest<T>(
  accessToken: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const envelope = await fetchApiEnvelope<T>(accessToken, path, options);
  return envelope.data;
}

export async function apiRequestPaginated<T>(
  accessToken: string,
  path: string,
  options: RequestInit = {},
): Promise<{ items: T[]; pagination: PaginationMeta }> {
  const envelope = await fetchApiEnvelope<T[]>(accessToken, path, options);
  const items = Array.isArray(envelope.data) ? envelope.data : [];
  const pagination = envelope.pagination ?? {
    page: 1,
    limit: Math.max(items.length, 20),
    total: items.length,
    totalPages: 1,
  };
  return { items, pagination };
}

export async function downloadAttachmentBlob(
  accessToken: string,
  tenantId: string,
  attachmentId: string,
  fileName: string,
) {
  const rootUrl = getPublicApiRootUrl();
  const res = await fetch(
    `${rootUrl}/api/v1/tenants/${tenantId}/crm/attachments/${attachmentId}/download`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    },
  );
  if (!res.ok) {
    throw new ApiClientError('Failed to download attachment', res.status);
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(objectUrl);
}
