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
    isPlatformOperator?: boolean;
    isDemo?: boolean;
  };
  sessionId: string;
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
  refreshExpiresAt: string;
  emergencyAccessUsed?: boolean;
  remediationRequired?: boolean;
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
  if (process.env.NEXT_PUBLIC_API_URL) {
    return process.env.NEXT_PUBLIC_API_URL.replace(/\/+$/, '');
  }

  if (process.env.NEXT_PUBLIC_API_SAME_ORIGIN === 'true' || process.env.VERCEL) {
    return `/${API_CONSTANTS.GLOBAL_PREFIX}/v1`;
  }

  return `http://localhost:4000/${API_CONSTANTS.GLOBAL_PREFIX}/v1`;
}

export function getPublicApiRootUrl(): string {
  const v1 = getPublicApiBaseUrl();
  return v1.replace(/\/api\/v\d+\/?$/, '');
}

function normalizeServerApiRoot(raw: string): string {
  return raw.trim().replace(/\/+$/, '').replace(/\/api\/v\d+$/, '');
}

export function getServerApiRootUrl(): string {
  const directCandidate =
    process.env.API_URL?.trim() || process.env.API_INTERNAL_URL?.trim() || '';
  if (directCandidate) {
    return normalizeServerApiRoot(directCandidate);
  }

  const publicRoot = getPublicApiRootUrl().trim();
  if (publicRoot) {
    return publicRoot.replace(/\/+$/, '');
  }

  if (process.env.VERCEL) {
    const vercelOrigin =
      process.env.VERCEL_URL?.trim() ||
      process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ||
      process.env.APP_WEB_URL?.trim() ||
      '';
    if (vercelOrigin) {
      const withProto = vercelOrigin.startsWith('http')
        ? vercelOrigin
        : `https://${vercelOrigin}`;
      return normalizeServerApiRoot(withProto);
    }
  }

  return 'http://localhost:4000';
}

export function buildServerApiUrl(path: string): string {
  const base = `${getServerApiRootUrl()}/`;
  const relativePath = path.replace(/^\/+/, '');
  return new URL(relativePath, base).toString();
}

export async function fetchPublicPlatformStatus(): Promise<{
  health: ApiHealthReport;
  systemInfo: SystemInfoPayload | null;
  apiReachable: boolean;
}> {
  const isServer = typeof window === 'undefined';
  const healthUrl = isServer
    ? buildServerApiUrl(`/${API_CONSTANTS.GLOBAL_PREFIX}/health`)
    : `${getPublicApiRootUrl()}/${API_CONSTANTS.GLOBAL_PREFIX}/health`;
  const systemInfoUrl = isServer
    ? buildServerApiUrl(`/${API_CONSTANTS.GLOBAL_PREFIX}/v1/system/info`)
    : `${getPublicApiRootUrl()}/${API_CONSTANTS.GLOBAL_PREFIX}/v1/system/info`;

  try {
    const [healthRes, infoRes] = await Promise.all([
      fetch(healthUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      }),
      fetch(systemInfoUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      }),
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
