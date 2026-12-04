import { API_CONSTANTS, type ApiEnvelope } from '@salesflow/shared';

export interface HealthDependencyDetail {
  status: string;
  message?: string;
}

export interface ApiHealthReport {
  status: 'ok' | 'error' | 'shutting_down' | 'unreachable';
  info?: Record<string, HealthDependencyDetail>;
  error?: Record<string, HealthDependencyDetail>;
  details?: Record<string, HealthDependencyDetail>;
}

export interface SystemInfoPayload {
  name: string;
  version: string;
  environment: string;
  apiVersion: string;
  workerEnabled: boolean;
  swaggerEnabled: boolean;
  timestamp: string;
  uptimeSeconds: number;
}

export interface AuthSessionResponse {
  user: {
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    displayName: string;
    avatarUrl: string | null;
    emailVerified: boolean;
  };
  sessionId: string;
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
  refreshExpiresAt: string;
}

export interface BusinessModuleRecord {
  id: string;
  key: string;
  name: string;
  description: string | null;
  category: string;
  version: string;
  isCore: boolean;
  isActive: boolean;
  dependsOnKeys: string[];
}

export interface TenantRecord {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  defaultCurrency: string;
  defaultTimezone: string;
  _count?: {
    companies: number;
    branches: number;
    tenantModules: number;
  };
}

export interface DeviceSessionRecord {
  id: string;
  deviceName: string | null;
  deviceType: string;
  ipAddress: string | null;
  lastActivityAt: string;
  expiresAt: string;
  revokedAt: string | null;
  isCurrent: boolean;
}

export function getPublicApiBaseUrl(): string {
  return process.env.NEXT_PUBLIC_API_URL || 'http://localhost:4000/api/v1';
}

export function getPublicApiRootUrl(): string {
  const v1 = getPublicApiBaseUrl();
  return v1.replace(/\/api\/v\d+\/?$/, '');
}

export function getServerApiRootUrl(): string {
  return process.env.API_INTERNAL_URL || getPublicApiRootUrl();
}

export async function fetchPublicPlatformStatus(): Promise<{
  health: ApiHealthReport;
  systemInfo: SystemInfoPayload | null;
  apiReachable: boolean;
}> {
  const rootUrl = typeof window === 'undefined' ? getServerApiRootUrl() : getPublicApiRootUrl();

  try {
    const [healthRes, infoRes] = await Promise.all([
      fetch(`${rootUrl}/${API_CONSTANTS.GLOBAL_PREFIX}/health`, { cache: 'no-store' }),
      fetch(`${rootUrl}/${API_CONSTANTS.GLOBAL_PREFIX}/v1/system/info`, { cache: 'no-store' }),
    ]);

    const health = (await healthRes.json()) as ApiHealthReport;
    const infoEnvelope = infoRes.ok
      ? ((await infoRes.json()) as ApiEnvelope<SystemInfoPayload>)
      : null;

    return {
      health,
      systemInfo: infoEnvelope && infoEnvelope.success ? infoEnvelope.data : null,
      apiReachable: true,
    };
  } catch {
    return {
      health: { status: 'unreachable' },
      systemInfo: null,
      apiReachable: false,
    };
  }
}
