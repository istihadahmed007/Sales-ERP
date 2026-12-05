export type ResourceErrorKind = 'auth' | 'forbidden' | 'network' | 'server' | 'unknown';

export interface ResourceLoadFailure {
  resource: string;
  label: string;
  message: string;
  status?: number;
  kind: ResourceErrorKind;
}

export interface TenantModuleCheckRecord {
  status: 'ENABLED' | 'TRIAL' | 'DISABLED' | 'SUSPENDED';
  module: {
    key: string;
  };
}

export interface CompanyModuleCheckRecord {
  companyId: string;
  isEnabled: boolean;
  module: {
    key: string;
  };
}

export interface ModuleEntitlementState {
  known: boolean;
  enabled: boolean;
  error: ResourceLoadFailure | null;
}

export type ResourceSettledResult<T> =
  | { ok: true; data: T }
  | { ok: false; data: T; error: ResourceLoadFailure };

export function classifyResourceError(
  resource: string,
  label: string,
  err: unknown,
): ResourceLoadFailure {
  const errObj = err as { status?: unknown; message?: unknown } | null;
  const status = typeof errObj?.status === 'number' ? errObj.status : undefined;
  const rawMessage =
    err instanceof Error
      ? err.message
      : typeof errObj?.message === 'string' && errObj.message.trim()
        ? errObj.message
        : 'Request failed';

  let kind: ResourceErrorKind = 'unknown';
  if (status === 401) {
    kind = 'auth';
  } else if (status === 403) {
    kind = 'forbidden';
  } else if (typeof status === 'number' && status >= 500) {
    kind = 'server';
  } else if (
    status === undefined &&
    (err instanceof TypeError || /fetch|network|ECONNREFUSED|ENOTFOUND/i.test(rawMessage))
  ) {
    kind = 'network';
  } else if (typeof status === 'number' && status >= 400) {
    kind = 'unknown';
  }

  const normalizedMessage =
    status === 401
      ? `${rawMessage} (sign-in required)`
      : status === 403
        ? `${rawMessage} (insufficient permissions)`
        : rawMessage;

  return {
    resource,
    label,
    message: normalizedMessage,
    status,
    kind,
  };
}

export class ResourceCollector {
  private readonly errors: ResourceLoadFailure[] = [];

  async settle<T>(
    resource: string,
    label: string,
    promise: Promise<T>,
    fallback: T,
  ): Promise<ResourceSettledResult<T>> {
    try {
      const data = await promise;
      return { ok: true, data };
    } catch (err) {
      const error = classifyResourceError(resource, label, err);
      this.errors.push(error);
      return { ok: false, data: fallback, error };
    }
  }

  async load<T>(
    resource: string,
    label: string,
    promise: Promise<T>,
    fallback: T,
  ): Promise<T> {
    const settled = await this.settle(resource, label, promise, fallback);
    return settled.data;
  }

  record(error: ResourceLoadFailure | null | undefined): void {
    if (error) {
      this.errors.push(error);
    }
  }

  getErrors(): ResourceLoadFailure[] {
    return [...this.errors];
  }
}

export function evaluateTenantModuleEntitlement(
  moduleKey: string,
  tenantModulesOutcome:
    | { ok: true; data: TenantModuleCheckRecord[] }
    | { ok: false; error: ResourceLoadFailure },
  companyModulesOutcome?: {
    companyId: string;
    outcome:
      | { ok: true; data: CompanyModuleCheckRecord[] }
      | { ok: false; error: ResourceLoadFailure };
  },
): ModuleEntitlementState {
  if (!tenantModulesOutcome.ok) {
    return {
      known: false,
      enabled: false,
      error: tenantModulesOutcome.error,
    };
  }

  const tenantModule = tenantModulesOutcome.data.find((m) => m.module.key === moduleKey);
  if (
    !tenantModule ||
    (tenantModule.status !== 'ENABLED' && tenantModule.status !== 'TRIAL')
  ) {
    return {
      known: true,
      enabled: false,
      error: null,
    };
  }

  if (companyModulesOutcome && companyModulesOutcome.companyId) {
    if (!companyModulesOutcome.outcome.ok) {
      return {
        known: false,
        enabled: false,
        error: companyModulesOutcome.outcome.error,
      };
    }

    const overrides = companyModulesOutcome.outcome.data;
    const forCompany = overrides.find(
      (o) => o.companyId === companyModulesOutcome.companyId && o.module.key === moduleKey,
    );
    if (forCompany) {
      return {
        known: true,
        enabled: forCompany.isEnabled,
        error: null,
      };
    }

    const activatedInSiblingCompany = overrides.some(
      (o) => o.module.key === moduleKey && o.isEnabled,
    );
    return {
      known: true,
      enabled: !activatedInSiblingCompany,
      error: null,
    };
  }

  return {
    known: true,
    enabled: true,
    error: null,
  };
}

export function getCollectionDisplayState(
  itemCount: number,
  errors: ResourceLoadFailure[],
  resourceKey?: string,
): 'error' | 'empty' | 'ready' {
  const relevantError = resourceKey
    ? errors.find((e) => e.resource === resourceKey)
    : errors[0];
  if (relevantError && itemCount === 0) {
    return 'error';
  }
  return itemCount === 0 ? 'empty' : 'ready';
}
