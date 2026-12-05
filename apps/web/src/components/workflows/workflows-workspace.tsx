'use client';

import { useCallback, useEffect, useState } from 'react';
import { Activity, GitBranch, Mail, Sparkles, Zap } from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { apiRequest } from '@/lib/crm-client';
import {
  fetchWorkflowWorkspaceSnapshot,
  WorkflowWorkspaceSnapshot,
} from '@/lib/workflows-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import { classifyResourceError, type ResourceLoadFailure } from '@/lib/resource-loader';
import { WorkflowVisualBuilder } from './workflow-visual-builder';
import { WorkflowMonitorTab } from './workflow-monitor-tab';
import { WorkflowTemplatesTab } from './workflow-templates-tab';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type WorkflowSubTab = 'builder' | 'monitor' | 'templates';

const EMPTY_SNAPSHOT: WorkflowWorkspaceSnapshot = {
  companies: [],
  branches: [],
  members: [],
  tenantModules: [],
  workflowEnabled: false,
  moduleCheckKnown: false,
  moduleError: null,
  resourceErrors: [],
  workflows: [],
  templates: [],
  webhooks: [],
  executions: [],
  approvals: [],
  deliveries: [],
  stats: null,
};

export function WorkflowsWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [subTab, setSubTab] = useState<WorkflowSubTab>('builder');
  const [loading, setLoading] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [snapshot, setSnapshot] = useState<WorkflowWorkspaceSnapshot>(EMPTY_SNAPSHOT);

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchWorkflowWorkspaceSnapshot(
        accessToken,
        activeTenantId,
        selectedCompanyId,
      );
      setSnapshot(next);
      if (!selectedCompanyId && next.companies.length > 0) {
        setSelectedCompanyId(next.companies[0]!.id);
      }
    } catch (err) {
      const failure = classifyResourceError('workflowsWorkspace', 'Workflows Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    fetchWorkflowWorkspaceSnapshot(accessToken, activeTenantId, selectedCompanyId)
      .then((next) => {
        if (!active) return;
        setLoadError(null);
        setSnapshot(next);
        if (!selectedCompanyId && next.companies.length > 0) {
          setSelectedCompanyId(next.companies[0]!.id);
        }
      })
      .catch((err) => {
        if (active) {
          const failure = classifyResourceError('workflowsWorkspace', 'Workflows Workspace', err);
          setLoadError(failure);
          onNotify(failure.message, 'err');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  const effectiveCompanyId =
    snapshot.companies.find((c) => c.id === selectedCompanyId)?.id ??
    snapshot.companies[0]?.id ??
    '';

  async function enableWorkflowModule() {
    if (!activeTenantId) return;
    setEnabling(true);
    try {
      await apiRequest(accessToken, `/business-modules/tenants/${activeTenantId}`, {
        method: 'PUT',
        body: JSON.stringify({ moduleKey: 'WORKFLOW_AUTOMATION', status: 'ENABLED' }),
      });
      await onTenantRefresh();
      await refreshWorkspace();
      onNotify('Business Workflow Automation Engine enabled.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to enable module', 'err');
    } finally {
      setEnabling(false);
    }
  }

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Create or join a tenant first in Tenants &amp; Security to open Workflow Automation.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header & Tenant / Company Selector */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
            <Zap className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Business Workflow Automation &amp; Messaging Engine
            </h2>
            <p className="text-xs text-slate-500">
              Visual DAG Builder, Event &amp; Scheduled Triggers, Approvals, Email, Approved WhatsApp &amp; Signed Webhooks
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={activeTenantId}
            onChange={(e) => {
              setSelectedTenantId(e.target.value);
              setSelectedCompanyId('');
            }}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
          >
            {tenants.map((t) => (
              <option key={t.id} value={t.id}>
                Tenant: {t.name}
              </option>
            ))}
          </select>
          <select
            value={effectiveCompanyId}
            onChange={(e) => setSelectedCompanyId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5"
          >
            {snapshot.companies.map((c) => (
              <option key={c.id} value={c.id}>
                Company: {c.code} · {c.displayName}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load Workflow Automation workspace"
          errors={[loadError]}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {!loadError && snapshot.resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some Workflow Automation resources failed to load"
          errors={snapshot.resourceErrors}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {loadError ? null : !snapshot.moduleCheckKnown && snapshot.moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="Workflow Automation"
          error={snapshot.moduleError}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      ) : !snapshot.moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking Workflow Automation module status and loading flows...
        </div>
      ) : !snapshot.workflowEnabled ? (
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-6">
          <h3 className="text-sm font-semibold text-amber-900">
            Workflow Automation Module Is Not Enabled
          </h3>
          <p className="mt-1 text-xs text-amber-800">
            Activate WORKFLOW_AUTOMATION to design visual automation flows, approvals, Email/WhatsApp templates, and webhooks.
          </p>
          <button
            type="button"
            disabled={enabling}
            onClick={enableWorkflowModule}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-amber-700 px-4 py-2 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-50"
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>{enabling ? 'Enabling...' : 'Enable WORKFLOW_AUTOMATION Module'}</span>
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('builder')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'builder' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <GitBranch className="h-3.5 w-3.5" />
              <span>Visual Workflow Builder</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('monitor')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'monitor' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>
                Execution Monitor &amp; Approvals ({snapshot.stats?.pendingApprovals ?? 0})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('templates')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'templates'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Mail className="h-3.5 w-3.5" />
              <span>Templates, Approved WhatsApp &amp; Webhooks</span>
            </button>
          </div>

          {subTab === 'builder' ? (
            <WorkflowVisualBuilder
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              members={snapshot.members}
              workflows={snapshot.workflows}
              templates={snapshot.templates}
              webhooks={snapshot.webhooks}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          ) : subTab === 'monitor' ? (
            <WorkflowMonitorTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              executions={snapshot.executions}
              approvals={snapshot.approvals}
              deliveries={snapshot.deliveries}
              stats={snapshot.stats}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          ) : (
            <WorkflowTemplatesTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              templates={snapshot.templates}
              webhooks={snapshot.webhooks}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </div>
  );
}
