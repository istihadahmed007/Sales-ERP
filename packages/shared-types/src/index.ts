export type DependencyState = 'up' | 'down' | 'unconfigured';

export interface DependencyHealth {
  status: DependencyState;
  latencyMs: number | null;
  detail: string;
}

export interface HealthStatusResponse {
  status: 'ok' | 'degraded';
  service: 'salesflow-api';
  version: string;
  environment: string;
  timestamp: string;
  dependencies: {
    postgres: DependencyHealth;
    redis: DependencyHealth;
  };
}

export interface WorkerPingResponse {
  queued: boolean;
  jobId: string;
  queue: 'system-health';
  requestedAt: string;
}

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail: string;
  instance: string;
  requestId?: string;
  fieldErrors?: Record<string, string[]>;
}

export interface PaginatedMeta {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: PaginatedMeta;
}

export type RoleScope = 'COMPANY' | 'BRANCH' | 'OWN';

export const ERP_MODULE_KEYS = [
  'companies',
  'auth-hr',
  'crm',
  'partners',
  'sales',
  'invoicing',
  'catalog',
  'inventory',
  'procurement',
  'accounting',
  'commissions',
  'retail-pos',
  'travel-visa',
  'automation',
  'ai-assistant',
  'reports',
  'integrations',
] as const;

export type ErpModuleKey = (typeof ERP_MODULE_KEYS)[number];
