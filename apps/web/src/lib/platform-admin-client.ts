import { type ApiEnvelope } from '@salesflow/shared';
import { getPublicApiRootUrl } from './api-client.ts';
import type { PaginationMeta } from './crm-client.ts';
import { getSessionBridge } from './web-session.ts';

export class PlatformAdminApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'PlatformAdminApiError';
    this.status = status;
    this.code = code;
  }
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: PaginationMeta;
}

export interface PlatformOperatorProfile {
  operator: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    displayName: string;
    avatarUrl: string | null;
    locale: string;
    timezone: string;
    status: string;
    isPlatformOperator: boolean;
    isDemo?: boolean;
    emailVerified: boolean;
    lastLoginAt: string | null;
    createdAt: string;
  };
  demoMode?: boolean;
  demoAuthAllowed?: boolean;
  sessionId: string;
  activeSessionsCount: number;
  verifiedAt: string;
}

export interface PlatformOverviewData {
  generatedAt: string;
  tenants: {
    total: number;
    active: number;
    trial: number;
    suspended: number;
    archived: number;
    byPlan: { STARTER: number; GROWTH: number; ENTERPRISE: number };
  };
  users: {
    total: number;
    active: number;
    pendingVerification: number;
    suspended: number;
    locked: number;
    platformOperators: number;
    activeSessions: number;
  };
  modules: {
    catalogTotal: number;
    activeCatalog: number;
    tenantInstallsTotal: number;
    enabledInstalls: number;
    trialInstalls: number;
  };
  commerce: {
    salesOrdersCount: number;
    salesOrdersTotal: number;
    salesInvoicesCount: number;
    salesInvoicesTotal: number;
    salesInvoicesPaid: number;
    salesInvoicesOutstanding: number;
    overdueInvoicesCount: number;
    overdueInvoicesBalance: number;
    salesPaymentsCount: number;
    salesPaymentsTotal: number;
    posSalesCount: number;
    posSalesTotal: number;
    travelBookingsCount: number;
    travelBookingsRevenue: number;
    travelBookingsMargin: number;
  };
  inventory: {
    productsCount: number;
    activeProductsCount: number;
    warehousesCount: number;
    stockBalanceLinesCount: number;
    totalUnitsOnHand: number;
    totalUnitsReserved: number;
    estimatedStockValuation: number;
    openLowStockAlerts: number;
  };
  accounting: {
    journalEntriesTotal: number;
    postedJournalsCount: number;
    draftJournalsCount: number;
    totalPostedDebit: number;
    totalPostedCredit: number;
    openArCount: number;
    arOpenBalance: number;
    openApCount: number;
    apOpenBalance: number;
  };
  security: {
    activeSessions: number;
    lockedOrFailedUsers: number;
    deniedAuditLast24h: number;
    totalAuditLogs: number;
  };
  monitoring: {
    uptimeSeconds: number;
    workerEnabled: boolean;
    totalRequests: number;
    status4xx: number;
    status5xx: number;
    avgLatencyMs: number;
    p95LatencyMs: number;
    dbHealthy: boolean;
    redisHealthy: boolean;
  };
  recentTenants: PlatformTenantRow[];
  recentAuditLogs: PlatformAuditLogRow[];
  revenueSeries: Array<{ date: string; invoiced: number; pos: number; travel: number }>;
}

export interface PlatformTenantRow {
  id: string;
  name: string;
  slug: string;
  plan: 'STARTER' | 'GROWTH' | 'ENTERPRISE';
  status: 'TRIAL' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
  defaultLocale: string;
  defaultTimezone: string;
  defaultCurrency: string;
  createdAt: string;
  membersCount?: number;
  _count?: {
    companies: number;
    branches: number;
    tenantModules: number;
  };
}

export interface PlatformTenantDetail extends PlatformTenantRow {
  companies: Array<{
    id: string;
    code: string;
    legalName: string;
    displayName: string;
    baseCurrency: string;
    status: string;
  }>;
  tenantModules: Array<{
    id: string;
    status: 'ENABLED' | 'DISABLED' | 'TRIAL' | 'SUSPENDED';
    enabledAt: string | null;
    module: {
      id: string;
      key: string;
      name: string;
      category: string;
      isCore: boolean;
    };
  }>;
  stats: {
    branchesCount: number;
    membershipsCount: number;
    auditCount: number;
  };
}

export interface PlatformUserRow {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  displayName: string;
  phone: string | null;
  status: 'PENDING_VERIFICATION' | 'ACTIVE' | 'SUSPENDED' | 'LOCKED';
  isPlatformOperator: boolean;
  emailVerified: boolean;
  emailVerifiedAt: string | null;
  failedLoginCount: number;
  lockedUntil: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  membershipsCount: number;
  activeSessionsCount: number;
}

export interface PlatformAuditLogRow {
  id: string;
  tenantId: string | null;
  companyId: string | null;
  branchId: string | null;
  actorUserId: string | null;
  actorSessionId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  outcome: 'SUCCESS' | 'DENIED' | 'FAILURE';
  ipAddress: string | null;
  userAgent: string | null;
  requestId: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
  actor?: { id: string; email: string; displayName: string } | null;
  tenant?: { id: string; name: string; slug: string } | null;
}

export interface PlatformAdministratorsData {
  administrators: Array<{
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    displayName: string;
    status: string;
    isPlatformOperator: boolean;
    emailVerified: boolean;
    lastLoginAt: string | null;
    createdAt: string;
    activeSessionsCount: number;
  }>;
  recentAdminAudit: PlatformAuditLogRow[];
}

export interface PlatformSubscriptionsData {
  summary: Record<
    'STARTER' | 'GROWTH' | 'ENTERPRISE',
    { total: number; active: number; trial: number; suspended: number }
  >;
  tenants: PaginatedResponse<PlatformTenantRow>;
}

export interface PlatformSalesRevenueData {
  summary: {
    ordersCount: number;
    ordersTotal: number;
    invoicesCount: number;
    invoicesTotal: number;
    paidTotal: number;
    outstandingTotal: number;
    overdueCount: number;
    overdueBalance: number;
    paymentsCount: number;
    paymentsTotal: number;
    posSalesCount: number;
    posSalesTotal: number;
    travelBookingsCount: number;
    travelRevenue: number;
    travelMargin: number;
  };
  tenantBreakdown: Array<{
    tenantId: string;
    tenantName: string;
    tenantSlug: string;
    ordersCount: number;
    invoicedTotal: number;
    paidTotal: number;
    outstandingTotal: number;
    posTotal: number;
    travelRevenue: number;
  }>;
  recentInvoices: PaginatedResponse<{
    id: string;
    tenantId: string;
    tenantName: string;
    invoiceNumber: string;
    status: string;
    issueDate: string;
    dueDate: string;
    currency: string;
    totalAmount: number;
    paidAmount: number;
    balanceAmount: number;
  }>;
}

export interface PlatformInventoryData {
  summary: {
    productsCount: number;
    activeProductsCount: number;
    warehousesCount: number;
    stockLinesCount: number;
    totalOnHand: number;
    totalReserved: number;
    totalIncoming: number;
    estimatedValuation: number;
    openAlertsCount: number;
  };
  openAlerts: Array<{
    id: string;
    tenantId: string;
    tenantName: string;
    currentQuantity?: unknown;
    thresholdQuantity?: unknown;
    createdAt: string;
    product?: { id: string; sku: string; name: string } | null;
    warehouse?: { id: string; code: string; name: string } | null;
  }>;
  stockBalances: PaginatedResponse<{
    id: string;
    tenantId: string;
    tenantName: string;
    productSku: string;
    productName: string;
    reorderLevel: number;
    warehouseCode: string;
    warehouseName: string;
    quantityOnHand: number;
    quantityReserved: number;
    quantityIncoming: number;
    averageCost: number;
    valuation: number;
  }>;
}

export interface PlatformAccountingData {
  summary: {
    journalEntriesTotal: number;
    postedCount: number;
    draftCount: number;
    reversedCount: number;
    totalBaseDebit: number;
    totalBaseCredit: number;
    balanceDiscrepancy: number;
    arOpenCount: number;
    arOpenBalance: number;
    apOpenCount: number;
    apOpenBalance: number;
    paymentsCount: number;
    paymentsTotal: number;
  };
  journalEntries: PaginatedResponse<{
    id: string;
    tenantId: string;
    tenantName: string;
    entryNumber: string;
    entryDate: string;
    sourceType: string;
    description: string;
    currency: string;
    baseTotalDebit: number;
    baseTotalCredit: number;
    status: string;
  }>;
}

export interface PlatformModulesData {
  catalog: Array<{
    id: string;
    key: string;
    name: string;
    description: string | null;
    category: string;
    version: string;
    isCore: boolean;
    isActive: boolean;
    dependsOnKeys: string[];
    installStats: { enabled: number; trial: number; disabled: number };
  }>;
  tenantModules: PaginatedResponse<{
    id: string;
    tenantId: string;
    tenantName: string;
    tenantSlug: string;
    status: 'ENABLED' | 'DISABLED' | 'TRIAL' | 'SUSPENDED';
    enabledAt: string | null;
    updatedAt: string;
    module: { id: string; key: string; name: string; category: string; isCore: boolean };
  }>;
}

export interface PlatformSecuritySummaryData {
  metrics: {
    activeSessionsCount: number;
    lockedOrFailedCount: number;
    deniedAuditLast24h: number;
  };
  activeSessions: PaginatedResponse<{
    id: string;
    userId: string;
    deviceName: string | null;
    deviceType: string;
    ipAddress: string | null;
    userAgent: string | null;
    lastActivityAt: string;
    expiresAt: string;
    user: {
      id: string;
      email: string;
      displayName: string;
      isPlatformOperator: boolean;
      status: string;
    } | null;
  }>;
  lockedOrFailedUsers: Array<{
    id: string;
    email: string;
    displayName: string;
    status: string;
    isPlatformOperator: boolean;
    failedLoginCount: number;
    lockedUntil: string | null;
    lastLoginAt: string | null;
  }>;
  deniedRecentEvents: PlatformAuditLogRow[];
}

export interface PlatformSystemMonitoringData {
  dependencies: {
    database: { status: 'up' | 'down'; latencyMs: number };
    redis: { status: 'up' | 'down'; latencyMs: number };
  };
  queues: {
    queue?: string;
    counts?: Record<string, number>;
    error?: string;
  };
  monitoring: {
    service: string;
    environment: string;
    version: string;
    uptimeSeconds: number;
    webhookConfigured: boolean;
    slowRequestThresholdMs: number;
    requests: {
      total: number;
      status2xx: number;
      status4xx: number;
      status5xx: number;
      slowRequests: number;
      avgLatencyMs: number;
      p95LatencyMs: number;
      maxLatencyMs: number;
    };
    errors: {
      capturedCount: number;
      recentErrors: Array<{
        id: string;
        timestamp: string;
        source: string;
        severity: string;
        statusCode: number;
        code: string;
        message: string;
        path?: string;
      }>;
    };
    memory: {
      rssMb: number;
      heapUsedMb: number;
      heapTotalMb: number;
    };
    generatedAt: string;
  };
}

export interface PlatformGlobalSettingsData {
  application: {
    name: string;
    version: string;
    environment: string;
    apiPrefix: string;
    apiVersion: string;
    webUrl: string;
  };
  security: {
    rlsEnabled: boolean;
    cookieSecure: boolean;
    cookieDomainConfigured: boolean;
    swaggerEnabled: boolean;
    corsOrigins: string[];
    jwtAccessTtlSeconds: number;
    jwtRefreshTtlSeconds: number;
    maxFailedLogins: number;
    lockoutMinutes: number;
    emailVerificationTtlMinutes: number;
    passwordResetTtlMinutes: number;
    invitationTtlHours: number;
    googleOAuthConfigured: boolean;
  };
  runtime: {
    workerEnabled: boolean;
    queuePrefix: string;
    logLevel: string;
    otelEnabled: boolean;
    slowRequestThresholdMs: number;
    errorMonitoringWebhookConfigured: boolean;
  };
  aiGovernance: {
    defaultProvider: string;
    defaultModel: string;
    requestTimeoutMs: number;
    gatewayEndpointConfigured: boolean;
    gatewayApiKeyConfigured: boolean;
    configuredTenantPoliciesCount: number;
  };
}

export function normalizeAdminNextPath(raw: string | null | undefined): string {
  if (!raw || typeof raw !== 'string') {
    return '/admin';
  }
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/admin') || trimmed.startsWith('//') || trimmed.includes('\\')) {
    return '/admin';
  }
  return trimmed;
}

function buildQuery(params: Record<string, string | number | boolean | undefined | null>): string {
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && String(v).trim() !== '') {
      sp.set(k, String(v));
    }
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function requestApiEnvelope<T>(
  accessToken: string,
  fullApiPath: string,
  options: RequestInit = {},
): Promise<ApiEnvelope<T> & { pagination?: PaginationMeta }> {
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
    const res = await fetch(`${rootUrl}${fullApiPath}`, {
      ...options,
      headers,
      cache: 'no-store',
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
      bridge.onSessionInvalidated('Session expired or revoked. Please sign in again.');
    }
  }

  if (!res.ok || !payload?.success) {
    const errObj = payload && !payload.success ? payload.error : undefined;
    throw new PlatformAdminApiError(
      errObj?.message || `Platform admin request failed (${res.status})`,
      res.status,
      errObj?.code,
    );
  }

  return payload;
}

export async function adminFetch<T>(
  accessToken: string,
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const envelope = await requestApiEnvelope<T>(
    accessToken,
    `/api/v1/platform-admin${path}`,
    options,
  );
  if (!envelope.success) {
    throw new PlatformAdminApiError('Platform admin request failed', 500);
  }
  return envelope.data;
}

export async function adminFetchPaginated<T>(
  accessToken: string,
  path: string,
): Promise<PaginatedResponse<T>> {
  const envelope = await requestApiEnvelope<T[]>(accessToken, `/api/v1/platform-admin${path}`);
  const items = envelope.success && Array.isArray(envelope.data) ? envelope.data : [];
  const pagination = envelope.pagination ?? {
    page: 1,
    limit: Math.max(items.length, 20),
    total: items.length,
    totalPages: 1,
  };
  return { items, pagination };
}

export async function enqueueSystemDiagnosticPing(
  accessToken: string,
  message = 'super-admin-health-ping',
): Promise<{ jobId?: string }> {
  const envelope = await requestApiEnvelope<{ jobId?: string }>(
    accessToken,
    '/api/v1/system/jobs/ping',
    {
      method: 'POST',
      body: JSON.stringify({ message }),
    },
  );
  if (!envelope.success) {
    throw new PlatformAdminApiError('Diagnostic ping failed', 500);
  }
  return envelope.data;
}

export async function verifyPlatformAdminIdentity(
  accessToken: string,
): Promise<PlatformOperatorProfile> {
  return adminFetch<PlatformOperatorProfile>(accessToken, '/me');
}

export async function fetchPlatformOverview(accessToken: string): Promise<PlatformOverviewData> {
  return adminFetch<PlatformOverviewData>(accessToken, '/overview');
}

export async function fetchPlatformTenants(
  accessToken: string,
  params: { page?: number; limit?: number; search?: string; status?: string; plan?: string } = {},
): Promise<PaginatedResponse<PlatformTenantRow>> {
  return adminFetchPaginated<PlatformTenantRow>(
    accessToken,
    `/tenants${buildQuery(params)}`,
  );
}

export async function fetchPlatformTenantDetail(
  accessToken: string,
  tenantId: string,
): Promise<PlatformTenantDetail> {
  return adminFetch<PlatformTenantDetail>(accessToken, `/tenants/${tenantId}`);
}

export async function updatePlatformTenant(
  accessToken: string,
  tenantId: string,
  body: { status?: string; plan?: string; reason?: string },
): Promise<PlatformTenantRow> {
  return adminFetch<PlatformTenantRow>(accessToken, `/tenants/${tenantId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function fetchPlatformSubscriptions(
  accessToken: string,
  params: { page?: number; limit?: number; search?: string; status?: string; plan?: string } = {},
): Promise<PlatformSubscriptionsData> {
  return adminFetch<PlatformSubscriptionsData>(accessToken, `/subscriptions${buildQuery(params)}`);
}

export async function updatePlatformSubscription(
  accessToken: string,
  tenantId: string,
  body: { plan?: string; status?: string; reason?: string },
): Promise<PlatformTenantRow> {
  return adminFetch<PlatformTenantRow>(accessToken, `/subscriptions/${tenantId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function fetchPlatformUsers(
  accessToken: string,
  params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    isPlatformOperator?: string;
  } = {},
): Promise<PaginatedResponse<PlatformUserRow>> {
  return adminFetchPaginated<PlatformUserRow>(accessToken, `/users${buildQuery(params)}`);
}

export async function fetchPlatformAdministrators(
  accessToken: string,
): Promise<PlatformAdministratorsData> {
  return adminFetch<PlatformAdministratorsData>(accessToken, '/administrators');
}

export async function updatePlatformUserStatus(
  accessToken: string,
  userId: string,
  body: { status: 'ACTIVE' | 'SUSPENDED'; reason?: string },
) {
  return adminFetch(accessToken, `/users/${userId}/status`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function updatePlatformOperatorFlag(
  accessToken: string,
  userId: string,
  body: { isPlatformOperator: boolean; reason?: string },
) {
  return adminFetch(accessToken, `/users/${userId}/platform-operator`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function revokePlatformUserSessions(accessToken: string, userId: string) {
  return adminFetch<{ userId: string; revokedCount: number }>(
    accessToken,
    `/users/${userId}/revoke-sessions`,
    { method: 'POST' },
  );
}

export async function fetchPlatformSalesRevenue(
  accessToken: string,
  params: { tenantId?: string; page?: number; limit?: number } = {},
): Promise<PlatformSalesRevenueData> {
  return adminFetch<PlatformSalesRevenueData>(accessToken, `/sales-revenue${buildQuery(params)}`);
}

export async function fetchPlatformInventory(
  accessToken: string,
  params: { tenantId?: string; search?: string; page?: number; limit?: number } = {},
): Promise<PlatformInventoryData> {
  return adminFetch<PlatformInventoryData>(accessToken, `/inventory${buildQuery(params)}`);
}

export async function fetchPlatformAccounting(
  accessToken: string,
  params: { tenantId?: string; page?: number; limit?: number } = {},
): Promise<PlatformAccountingData> {
  return adminFetch<PlatformAccountingData>(accessToken, `/accounting${buildQuery(params)}`);
}

export async function fetchPlatformModules(
  accessToken: string,
  params: { tenantId?: string; moduleKey?: string; status?: string; page?: number; limit?: number } = {},
): Promise<PlatformModulesData> {
  return adminFetch<PlatformModulesData>(accessToken, `/modules${buildQuery(params)}`);
}

export async function updateCatalogModule(
  accessToken: string,
  moduleKey: string,
  body: { isActive: boolean; reason?: string },
) {
  return adminFetch(accessToken, `/modules/${moduleKey}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });
}

export async function upsertTenantModuleAsOperator(
  accessToken: string,
  tenantId: string,
  body: { moduleKey: string; status: 'ENABLED' | 'DISABLED' | 'TRIAL' | 'SUSPENDED'; reason?: string },
) {
  return adminFetch(accessToken, `/tenants/${tenantId}/modules`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export async function fetchPlatformAuditLogs(
  accessToken: string,
  params: {
    tenantId?: string;
    actorUserId?: string;
    action?: string;
    outcome?: string;
    search?: string;
    page?: number;
    limit?: number;
  } = {},
): Promise<PaginatedResponse<PlatformAuditLogRow>> {
  return adminFetchPaginated<PlatformAuditLogRow>(
    accessToken,
    `/audit-logs${buildQuery(params)}`,
  );
}

export async function fetchPlatformSecuritySummary(
  accessToken: string,
  params: { page?: number; limit?: number } = {},
): Promise<PlatformSecuritySummaryData> {
  return adminFetch<PlatformSecuritySummaryData>(
    accessToken,
    `/security/summary${buildQuery(params)}`,
  );
}

export async function revokePlatformSession(accessToken: string, sessionId: string) {
  return adminFetch<{ sessionId: string; revoked: boolean }>(
    accessToken,
    `/security/sessions/${sessionId}`,
    { method: 'DELETE' },
  );
}

export async function fetchPlatformSystemMonitoring(
  accessToken: string,
): Promise<PlatformSystemMonitoringData> {
  return adminFetch<PlatformSystemMonitoringData>(accessToken, '/system/monitoring');
}

export async function fetchPlatformGlobalSettings(
  accessToken: string,
): Promise<PlatformGlobalSettingsData> {
  return adminFetch<PlatformGlobalSettingsData>(accessToken, '/settings');
}
