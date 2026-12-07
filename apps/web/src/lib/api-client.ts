import type {
  HealthStatusResponse,
  ProblemDetails,
  WorkerPingResponse,
} from '@salesflow/shared-types';

export class ApiClientError extends Error {
  readonly status: number;
  readonly problem?: ProblemDetails;

  constructor(message: string, status: number, problem?: ProblemDetails) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.problem = problem;
  }
}

export function getApiBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_API_URL?.replace(/\/+$/, '') ||
    'http://localhost:4000'
  );
}

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  try {
    const body = (await res.json()) as Partial<ProblemDetails>;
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
  fetchImpl: typeof fetch = fetch,
): Promise<WorkerPingResponse> {
  const res = await fetchImpl(`${getApiBaseUrl()}/api/v1/health/worker-ping`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as WorkerPingResponse;
}
