'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Briefcase,
  Building2,
  CheckSquare,
  GitBranch,
  Layers,
  Plus,
  Users,
} from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import {
  ApiClientError,
  apiRequest,
  AuditLogRecord,
  CompanyRecord,
  CrmBoardResponse,
  CrmDashboardResponse,
  CrmLead,
  CrmLeadSource,
  CrmLostReason,
  CrmParty,
  CrmPipeline,
  CrmSegment,
  CrmTask,
  TenantMemberRecord,
  TenantModuleInstallRecord,
} from '@/lib/crm-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import {
  classifyResourceError,
  evaluateTenantModuleEntitlement,
  ResourceCollector,
  type ResourceLoadFailure,
} from '@/lib/resource-loader';
import { CrmConfigTab } from './crm-config-tab';
import { CrmDashboardTab } from './crm-dashboard-tab';
import { CrmLeadsTab } from './crm-leads-tab';
import { CrmPartiesTab } from './crm-parties-tab';
import { CrmTasksTab } from './crm-tasks-tab';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type CrmSubTab = 'dashboard' | 'leads' | 'parties' | 'tasks' | 'config';

interface WorkspaceSnapshot {
  companies: CompanyRecord[];
  tenantModules: TenantModuleInstallRecord[];
  members: TenantMemberRecord[];
  auditLogs: AuditLogRecord[];
  crmEnabled: boolean;
  moduleCheckKnown: boolean;
  moduleError: ResourceLoadFailure | null;
  resourceErrors: ResourceLoadFailure[];
  dashboard: CrmDashboardResponse | null;
  leads: CrmLead[];
  board: CrmBoardResponse | null;
  pipelines: CrmPipeline[];
  sources: CrmLeadSource[];
  lostReasons: CrmLostReason[];
  parties: CrmParty[];
  segments: CrmSegment[];
  tasks: CrmTask[];
  fetchedAtMs: number;
}

async function fetchCrmWorkspaceSnapshot(
  accessToken: string,
  tenantId: string,
  companyId: string,
  pipelineId: string,
): Promise<WorkspaceSnapshot> {
  const cq = companyId ? `companyId=${companyId}` : '';
  const appendCompany = (base: string) =>
    cq ? `${base}${base.includes('?') ? '&' : '?'}${cq}` : base;

  const collector = new ResourceCollector();
  const [companies, tenantModulesOutcome, members, auditLogs] = await Promise.all([
    apiRequest<CompanyRecord[]>(accessToken, `/tenants/${tenantId}/companies?limit=100`),
    collector.settle(
      'tenantModules',
      'Business Modules',
      apiRequest<TenantModuleInstallRecord[]>(accessToken, `/business-modules/tenants/${tenantId}`),
      [],
    ),
    collector.load(
      'members',
      'Tenant Members',
      apiRequest<TenantMemberRecord[]>(accessToken, `/tenants/${tenantId}/members`),
      [],
    ),
    collector.load(
      'auditLogs',
      'CRM Audit Logs',
      apiRequest<AuditLogRecord[]>(accessToken, appendCompany(`/tenants/${tenantId}/audit-logs?limit=30`)),
      [],
    ),
  ]);

  const tenantModules = tenantModulesOutcome.data;
  const entitlement = evaluateTenantModuleEntitlement('CRM', tenantModulesOutcome);

  if (!entitlement.enabled) {
    return {
      companies,
      tenantModules,
      members,
      auditLogs,
      crmEnabled: false,
      moduleCheckKnown: entitlement.known,
      moduleError: entitlement.error,
      resourceErrors: collector.getErrors(),
      dashboard: null,
      leads: [],
      board: null,
      pipelines: [],
      sources: [],
      lostReasons: [],
      parties: [],
      segments: [],
      tasks: [],
      fetchedAtMs: Date.now(),
    };
  }

  const [dashboard, leads, board, pipelines, sources, lostReasons, parties, segments, tasks] =
    await Promise.all([
      collector.load('dashboard', 'CRM Dashboard', apiRequest<CrmDashboardResponse>(accessToken, appendCompany(`/tenants/${tenantId}/crm/dashboard`)), null),
      collector.load('leads', 'CRM Leads', apiRequest<CrmLead[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/leads?limit=100`)), []),
      collector.load(
        'board',
        'Pipeline Board',
        apiRequest<CrmBoardResponse>(
          accessToken,
          appendCompany(
            `/tenants/${tenantId}/crm/leads/board${pipelineId ? `?pipelineId=${pipelineId}` : ''}`,
          ),
        ),
        null,
      ),
      collector.load('pipelines', 'Sales Pipelines', apiRequest<CrmPipeline[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/pipelines`)), []),
      collector.load('sources', 'Lead Sources', apiRequest<CrmLeadSource[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/sources`)), []),
      collector.load('lostReasons', 'Lost Reasons', apiRequest<CrmLostReason[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/lost-reasons`)), []),
      collector.load('parties', 'Customers & Parties', apiRequest<CrmParty[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/parties?limit=100`)), []),
      collector.load('segments', 'Customer Segments', apiRequest<CrmSegment[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/segments`)), []),
      collector.load('tasks', 'CRM Tasks', apiRequest<CrmTask[]>(accessToken, appendCompany(`/tenants/${tenantId}/crm/tasks?limit=100`)), []),
    ]);

  return {
    companies,
    tenantModules,
    members,
    auditLogs,
    crmEnabled: true,
    moduleCheckKnown: true,
    moduleError: null,
    resourceErrors: collector.getErrors(),
    dashboard,
    leads,
    board,
    pipelines,
    sources,
    lostReasons,
    parties,
    segments,
    tasks,
    fetchedAtMs: Date.now(),
  };
}

export function CrmWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [subTab, setSubTab] = useState<CrmSubTab>('dashboard');

  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [members, setMembers] = useState<TenantMemberRecord[]>([]);
  const [tenantModules, setTenantModules] = useState<TenantModuleInstallRecord[]>([]);
  const [crmEnabled, setCrmEnabled] = useState<boolean>(false);
  const [moduleCheckKnown, setModuleCheckKnown] = useState<boolean>(false);
  const [moduleError, setModuleError] = useState<ResourceLoadFailure | null>(null);
  const [resourceErrors, setResourceErrors] = useState<ResourceLoadFailure[]>([]);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [loading, setLoading] = useState<boolean>(false);

  // Quick company creation when tenant has 0 companies
  const [showCompanyForm, setShowCompanyForm] = useState(false);
  const [compCode, setCompCode] = useState('HQ-01');
  const [compName, setCompName] = useState('');

  // Live CRM Datasets
  const [dashboard, setDashboard] = useState<CrmDashboardResponse | null>(null);
  const [leads, setLeads] = useState<CrmLead[]>([]);
  const [board, setBoard] = useState<CrmBoardResponse | null>(null);
  const [pipelines, setPipelines] = useState<CrmPipeline[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState('');
  const [sources, setSources] = useState<CrmLeadSource[]>([]);
  const [lostReasons, setLostReasons] = useState<CrmLostReason[]>([]);
  const [parties, setParties] = useState<CrmParty[]>([]);
  const [segments, setSegments] = useState<CrmSegment[]>([]);
  const [tasks, setTasks] = useState<CrmTask[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [referenceTimeMs, setReferenceTimeMs] = useState<number>(0);

  const effectiveTenantId =
    selectedTenantId && tenants.some((t) => t.id === selectedTenantId)
      ? selectedTenantId
      : (tenants[0]?.id ?? '');

  const applySnapshot = useCallback(
    (snap: WorkspaceSnapshot, pipelineId: string) => {
      setCompanies(snap.companies);
      setTenantModules(snap.tenantModules);
      setMembers(snap.members);
      setAuditLogs(snap.auditLogs);
      setCrmEnabled(snap.crmEnabled);
      setModuleCheckKnown(snap.moduleCheckKnown);
      setModuleError(snap.moduleError);
      setResourceErrors(snap.resourceErrors);
      setDashboard(snap.dashboard);
      setLeads(snap.leads);
      setBoard(snap.board);
      setPipelines(snap.pipelines);
      if (!pipelineId && snap.board?.pipeline?.id) {
        setSelectedPipelineId(snap.board.pipeline.id);
      }
      setSources(snap.sources);
      setLostReasons(snap.lostReasons);
      setParties(snap.parties);
      setSegments(snap.segments);
      setTasks(snap.tasks);
      setReferenceTimeMs(snap.fetchedAtMs);
      setLoading(false);
    },
    [],
  );

  const loadWorkspaceData = useCallback(async () => {
    if (!effectiveTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const snap = await fetchCrmWorkspaceSnapshot(
        accessToken,
        effectiveTenantId,
        selectedCompanyId,
        selectedPipelineId,
      );
      applySnapshot(snap, selectedPipelineId);
    } catch (err) {
      setLoading(false);
      if (err instanceof ApiClientError && err.status === 403 && err.message.includes('CRM')) {
        setModuleCheckKnown(true);
        setModuleError(null);
        setCrmEnabled(false);
      } else {
        const failure = classifyResourceError('crmWorkspace', 'CRM Workspace', err);
        setLoadError(failure);
        onNotify(failure.message, 'err');
      }
    }
  }, [
    accessToken,
    effectiveTenantId,
    selectedCompanyId,
    selectedPipelineId,
    applySnapshot,
    onNotify,
  ]);

  useEffect(() => {
    if (!effectiveTenantId) return;
    let cancelled = false;
    fetchCrmWorkspaceSnapshot(
      accessToken,
      effectiveTenantId,
      selectedCompanyId,
      selectedPipelineId,
    )
      .then((snap) => {
        if (!cancelled) {
          setLoadError(null);
          applySnapshot(snap, selectedPipelineId);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setLoading(false);
        if (err instanceof ApiClientError && err.status === 403 && err.message.includes('CRM')) {
          setModuleCheckKnown(true);
          setModuleError(null);
          setCrmEnabled(false);
        } else {
          const failure = classifyResourceError('crmWorkspace', 'CRM Workspace', err);
          setLoadError(failure);
          onNotify(failure.message, 'err');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [
    accessToken,
    effectiveTenantId,
    selectedCompanyId,
    selectedPipelineId,
    applySnapshot,
    onNotify,
  ]);

  async function handleEnableCrmModule() {
    if (!effectiveTenantId) return;
    try {
      await apiRequest(accessToken, `/business-modules/tenants/${effectiveTenantId}`, {
        method: 'PUT',
        body: JSON.stringify({ moduleKey: 'CRM', status: 'ENABLED' }),
      });
      onNotify('CRM module enabled for tenant');
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Could not enable CRM module', 'err');
    }
  }

  async function handleCreateQuickCompany(e: React.FormEvent) {
    e.preventDefault();
    if (!effectiveTenantId) return;
    try {
      const created = await apiRequest<CompanyRecord>(
        accessToken,
        `/tenants/${effectiveTenantId}/companies`,
        {
          method: 'POST',
          body: JSON.stringify({
            code: compCode.trim().toUpperCase(),
            legalName: compName.trim(),
            displayName: compName.trim(),
          }),
        },
      );
      setShowCompanyForm(false);
      setCompName('');
      setSelectedCompanyId(created.id);
      onNotify(`Created company ${created.displayName}`);
      await onTenantRefresh();
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create company', 'err');
    }
  }

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
        Create a tenant in the Organization &amp; Security section first to launch CRM.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <Building2 className="h-4 w-4 text-teal-700" />
            <span>Tenant:</span>
            <select
              value={effectiveTenantId}
              onChange={(e) => {
                setSelectedTenantId(e.target.value);
                setSelectedCompanyId('');
                setSelectedPipelineId('');
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-900"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.slug})
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
            <span>Company Scope:</span>
            <select
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs text-slate-900"
            >
              <option value="">All Authorized Companies ({companies.length})</option>
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName} ({c.code})
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            onClick={() => setShowCompanyForm((v) => !v)}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3 w-3" /> Add Company
          </button>
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs">
          {(
            [
              { id: 'dashboard', label: 'Dashboard', Icon: BarChart3 },
              { id: 'leads', label: `Leads (${leads.length})`, Icon: Briefcase },
              { id: 'parties', label: `Customers & Suppliers (${parties.length})`, Icon: Users },
              { id: 'tasks', label: `Tasks (${tasks.length})`, Icon: CheckSquare },
              { id: 'config', label: 'Pipelines & Audit', Icon: GitBranch },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === id
                  ? 'bg-teal-700 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {showCompanyForm && (
        <form
          onSubmit={handleCreateQuickCompany}
          className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs"
        >
          <input
            type="text"
            placeholder="Code (e.g. ACME-US)"
            value={compCode}
            onChange={(e) => setCompCode(e.target.value.toUpperCase())}
            className="rounded-lg border border-slate-300 px-3 py-1.5 font-mono"
            required
          />
          <input
            type="text"
            placeholder="Company Display Name"
            value={compName}
            onChange={(e) => setCompName(e.target.value)}
            className="flex-1 min-w-48 rounded-lg border border-slate-300 px-3 py-1.5"
            required
          />
          <button
            type="submit"
            className="rounded-lg bg-teal-700 px-4 py-1.5 font-medium text-white"
          >
            Create Company
          </button>
          <button
            type="button"
            onClick={() => setShowCompanyForm(false)}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-slate-600"
          >
            Cancel
          </button>
        </form>
      )}

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load CRM workspace"
          errors={[loadError]}
          onRetry={loadWorkspaceData}
          retrying={loading}
        />
      )}

      {!loadError && resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some CRM datasets failed to load"
          errors={resourceErrors}
          onRetry={loadWorkspaceData}
          retrying={loading}
        />
      )}

      {loadError ? null : !moduleCheckKnown && moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="CRM"
          error={moduleError}
          onRetry={loadWorkspaceData}
          retrying={loading}
        />
      ) : !moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking CRM module entitlement and loading workspace...
        </div>
      ) : !crmEnabled ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center space-y-3">
          <Layers className="mx-auto h-7 w-7 text-amber-700" />
          <h3 className="text-base font-semibold text-slate-900">
            CRM Module is not enabled for this tenant
          </h3>
          <p className="text-xs text-slate-600">
            Enable the CRM business module (requires CORE platform module, enabled automatically on
            tenant provisioning) to manage leads, pipelines, customers, suppliers, and follow-ups.
          </p>
          <button
            type="button"
            onClick={() => void handleEnableCrmModule()}
            className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800"
          >
            Enable CRM Module ({tenantModules.find((m) => m.module.key === 'CRM')?.status ?? 'DISABLED'})
          </button>
        </div>
      ) : (
        <>
          {subTab === 'dashboard' && (
            <CrmDashboardTab
              dashboard={dashboard}
              loading={loading}
              referenceTimeMs={referenceTimeMs}
              onRefresh={() => void loadWorkspaceData()}
              onCompleteTask={async (taskId) => {
                await apiRequest(
                  accessToken,
                  `/tenants/${effectiveTenantId}/crm/tasks/${taskId}/complete`,
                  { method: 'POST' },
                );
                onNotify('Follow-up marked complete');
                await loadWorkspaceData();
              }}
            />
          )}

          {subTab === 'leads' && (
            <CrmLeadsTab
              accessToken={accessToken}
              tenantId={effectiveTenantId}
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              leads={leads}
              board={board}
              pipelines={pipelines}
              selectedPipelineId={selectedPipelineId}
              onSelectPipeline={(id) => setSelectedPipelineId(id)}
              sources={sources}
              lostReasons={lostReasons}
              parties={parties}
              members={members}
              onRefresh={loadWorkspaceData}
              onNotify={onNotify}
            />
          )}

          {subTab === 'parties' && (
            <CrmPartiesTab
              accessToken={accessToken}
              tenantId={effectiveTenantId}
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              parties={parties}
              segments={segments}
              onRefresh={loadWorkspaceData}
              onNotify={onNotify}
            />
          )}

          {subTab === 'tasks' && (
            <CrmTasksTab
              accessToken={accessToken}
              tenantId={effectiveTenantId}
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              tasks={tasks}
              leads={leads}
              parties={parties}
              members={members}
              referenceTimeMs={referenceTimeMs}
              onRefresh={loadWorkspaceData}
              onNotify={onNotify}
            />
          )}

          {subTab === 'config' && (
            <CrmConfigTab
              accessToken={accessToken}
              tenantId={effectiveTenantId}
              companies={companies}
              selectedCompanyId={selectedCompanyId}
              pipelines={pipelines}
              sources={sources}
              lostReasons={lostReasons}
              segments={segments}
              auditLogs={auditLogs}
              onRefresh={loadWorkspaceData}
              onNotify={onNotify}
            />
          )}
        </>
      )}
    </div>
  );
}
