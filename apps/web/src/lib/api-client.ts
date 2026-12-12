import type {
  HealthStatusResponse,
  ProblemDetails,
  WorkerPingResponse,
} from '@salesflow/shared-types';
import {
  getBrowserPublicConfig,
  getServerPublicConfig,
} from './runtime-config';

export class ApiClientError extends Error {
  readonly status: number;
  readonly problem?: ProblemDetails & { conflicts?: unknown[] };

  constructor(
    message: string,
    status: number,
    problem?: ProblemDetails & { conflicts?: unknown[] },
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.problem = problem;
  }
}

export function getApiBaseUrl(): string {
  const runtimeCfg =
    typeof window !== 'undefined' ? window.__SALESFLOW_PUBLIC_CONFIG__ : undefined;
  const configured =
    typeof window !== 'undefined'
      ? getBrowserPublicConfig().apiUrl
      : getServerPublicConfig().apiUrl;
  if (configured) {
    return configured;
  }
  if (typeof window !== 'undefined') {
    // When unified server explicitly sends apiUrl: "" via SSR config, always use same origin
    if (runtimeCfg && runtimeCfg.apiUrl === '') {
      return window.location.origin;
    }
    const host = window.location.hostname;
    if (
      (host === 'localhost' || host === '127.0.0.1') &&
      window.location.port === '3000'
    ) {
      return `${window.location.protocol}//${host}:4000`;
    }
    return window.location.origin;
  }
  return 'http://localhost:4000';
}

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as Partial<
      ProblemDetails & { conflicts?: unknown[] }
    >;
    const detail =
      body.detail || body.title || `API request failed with HTTP ${res.status}.`;
    return new ApiClientError(detail, res.status, {
      type: body.type ?? 'about:blank',
      title: body.title ?? 'Request Failed',
      status: body.status ?? res.status,
      detail,
      instance: body.instance ?? '',
      requestId: body.requestId,
      fieldErrors: body.fieldErrors,
      conflicts: body.conflicts,
    });
  } catch {
    return new ApiClientError(
      `API request failed with HTTP ${res.status}.`,
      res.status,
    );
  }
}

export async function fetchPlatformHealth(
  fetchImpl: typeof fetch = fetch,
): Promise<HealthStatusResponse> {
  const res = await fetchImpl(`${getApiBaseUrl()}/api/v1/health`, {
    method: 'GET',
    cache: 'no-store',
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as HealthStatusResponse;
}

export async function triggerWorkerPing(
  options?: {
    accessToken?: string;
    companyId?: string | null;
    fetchImpl?: typeof fetch;
  },
): Promise<WorkerPingResponse> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options?.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  if (options?.companyId) {
    headers['X-Company-Id'] = options.companyId;
  }
  const res = await fetchImpl(`${getApiBaseUrl()}/api/v1/health/worker-ping`, {
    method: 'POST',
    headers,
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as WorkerPingResponse;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    accessToken?: string | null;
    companyId?: string | null;
    idempotencyKey?: string;
    fetchImpl?: typeof fetch;
  },
): Promise<T> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const headers: Record<string, string> = {};
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  if (options.companyId) {
    headers['X-Company-Id'] = options.companyId;
  }
  if (options.idempotencyKey) {
    headers['Idempotency-Key'] = options.idempotencyKey;
  }
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }

  const controller =
    typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId = controller
    ? setTimeout(() => controller.abort(), 25_000)
    : null;

  let res: Response;
  try {
    res = await fetchImpl(`${getApiBaseUrl()}/api/v1${path}`, {
      method: options.method ?? 'GET',
      headers,
      ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiClientError(
        `API request timed out after 25s (${options.method ?? 'GET'} /api/v1${path}). Verify backend and PostgreSQL connectivity.`,
        504,
      );
    }
    throw err;
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiDownloadBlob(
  path: string,
  options: {
    accessToken?: string | null;
    companyId: string;
    filename: string;
  },
): Promise<void> {
  const headers: Record<string, string> = {
    'X-Company-Id': options.companyId,
  };
  if (options.accessToken) {
    headers.Authorization = `Bearer ${options.accessToken}`;
  }
  const res = await fetch(`${getApiBaseUrl()}/api/v1${path}`, {
    method: 'GET',
    headers,
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = options.filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
