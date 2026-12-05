'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CheckCircle2,
  FileText,
  Lock,
  Play,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wrench,
  XCircle,
} from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { CompanyRecord } from '@/lib/crm-client';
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
import {
  activateAiPromptVersion,
  activateTenantAiModule,
  AiAskResponse,
  AiInteractionRecord,
  AiMonitoringSummary,
  AiPromptTemplateRecord,
  AiProposalRecord,
  AiProviderKind,
  AiUsagePolicyState,
  ApprovedToolItem,
  askAiCopilot,
  createAiPromptVersion,
  decideAiProposal,
  executeAiProposal,
  fetchCompaniesForAi,
  fetchTenantModulesForAi,
  getAiMonitoring,
  getAiUsagePolicy,
  listAiInteractions,
  listAiPrompts,
  listAiProposals,
  listApprovedAiTools,
  updateAiUsagePolicy,
} from '@/lib/ai-client';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type AiSubTab = 'copilot' | 'proposals' | 'governance' | 'monitoring';

const QUICK_QUESTIONS = [
  'How much did we sell this month?',
  'Which customers have overdue payments?',
  'Which salesperson has the highest conversion?',
  'Which products need replenishment?',
  'How much profit did our travel business generate?',
  'Forecast our sales and weighted pipeline',
  'Score open CRM leads',
  'Scan operational and financial anomalies',
  'Explain overall financial performance',
];

export function AiWorkspace({
  accessToken,
  tenants,
  onNotify,
  onTenantRefresh,
}: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [companies, setCompanies] = useState<CompanyRecord[]>([]);
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [aiModuleEnabled, setAiModuleEnabled] = useState(false);
  const [moduleCheckKnown, setModuleCheckKnown] = useState(false);
  const [moduleError, setModuleError] = useState<ResourceLoadFailure | null>(null);
  const [resourceErrors, setResourceErrors] = useState<ResourceLoadFailure[]>([]);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [subTab, setSubTab] = useState<AiSubTab>('copilot');
  const [busy, setBusy] = useState(false);

  // Q&A state
  const [question, setQuestion] = useState('How much did we sell this month?');
  const [provider, setProvider] = useState<AiProviderKind>('LOCAL_DETERMINISTIC');
  const [autoProposeActions, setAutoProposeActions] = useState(true);
  const [latestAnswer, setLatestAnswer] = useState<AiAskResponse | null>(null);
  const [interactions, setInteractions] = useState<AiInteractionRecord[]>([]);

  // Governance & Monitoring state
  const [tools, setTools] = useState<ApprovedToolItem[]>([]);
  const [proposals, setProposals] = useState<AiProposalRecord[]>([]);
  const [prompts, setPrompts] = useState<AiPromptTemplateRecord[]>([]);
  const [policyState, setPolicyState] = useState<AiUsagePolicyState | null>(null);
  const [monitoring, setMonitoring] = useState<AiMonitoringSummary | null>(null);

  // New prompt form
  const [promptKey, setPromptKey] = useState('copilot.general');
  const [promptName, setPromptName] = useState('Executive CFO Briefing');
  const [systemPrompt, setSystemPrompt] = useState(
    'You are SalesFlow ERP Copilot. Report verified ERP numbers concisely with zero fabrication.',
  );
  const [userPromptTemplate, setUserPromptTemplate] = useState(
    'Question: {{question}}\nVerified Data: {{metrics}}',
  );

  // Policy editable fields
  const [policyEnabled, setPolicyEnabled] = useState(true);
  const [policyProvider, setPolicyProvider] =
    useState<AiProviderKind>('LOCAL_DETERMINISTIC');
  const [allowExternal, setAllowExternal] = useState(false);
  const [redactPii, setRedactPii] = useState(true);
  const [dailyRequestLimit, setDailyRequestLimit] = useState(200);
  const [dailyTokenLimit, setDailyTokenLimit] = useState(250000);
  const [monthlyCostCap, setMonthlyCostCap] = useState(50);

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const loadWorkspaceData = useCallback(async () => {
    if (!activeTenantId) return;
    setLoadError(null);
    const collector = new ResourceCollector();
    try {
      const [compList, modOutcome] = await Promise.all([
        fetchCompaniesForAi(accessToken, activeTenantId),
        collector.settle(
          'tenantModules',
          'Business Modules',
          fetchTenantModulesForAi(accessToken, activeTenantId),
          [],
        ),
      ]);
      setCompanies(compList);

      const effectiveCompanyId =
        compList.find((c) => c.id === selectedCompanyId)?.id ?? compList[0]?.id ?? '';
      if (effectiveCompanyId && effectiveCompanyId !== selectedCompanyId) {
        setSelectedCompanyId(effectiveCompanyId);
      }

      const entitlement = evaluateTenantModuleEntitlement('AI_COPILOT', modOutcome);
      setModuleCheckKnown(entitlement.known);
      setModuleError(entitlement.error);
      setAiModuleEnabled(entitlement.enabled);

      if (!entitlement.enabled) {
        setTools([]);
        setProposals([]);
        setPrompts([]);
        setInteractions([]);
        setPolicyState(null);
        setMonitoring(null);
        setResourceErrors(collector.getErrors());
        return;
      }

      const [toolList, propList, promptList, interList] = await Promise.all([
        collector.load('tools', 'Approved AI Tools', listApprovedAiTools(accessToken, activeTenantId), []),
        collector.load(
          'proposals',
          'AI Action Proposals',
          listAiProposals(accessToken, activeTenantId, effectiveCompanyId || undefined),
          [],
        ),
        collector.load(
          'prompts',
          'Prompt Versions',
          listAiPrompts(accessToken, activeTenantId, effectiveCompanyId || undefined),
          [],
        ),
        collector.load(
          'interactions',
          'AI Interaction History',
          listAiInteractions(accessToken, activeTenantId, effectiveCompanyId || undefined),
          [],
        ),
      ]);

      setTools(toolList);
      setProposals(propList);
      setPrompts(promptList);
      setInteractions(interList);

      if (effectiveCompanyId) {
        const [pol, mon] = await Promise.all([
          collector.load(
            'usagePolicy',
            'AI Usage Policy',
            getAiUsagePolicy(accessToken, activeTenantId, effectiveCompanyId),
            null,
          ),
          collector.load(
            'monitoring',
            'AI Monitoring Summary',
            getAiMonitoring(accessToken, activeTenantId, effectiveCompanyId),
            null,
          ),
        ]);
        if (pol) {
          setPolicyState(pol);
          setPolicyEnabled(pol.policy.isEnabled);
          setPolicyProvider(pol.policy.preferredProvider);
          setAllowExternal(pol.policy.allowExternalProvider);
          setRedactPii(pol.policy.redactSensitiveFields);
          setDailyRequestLimit(pol.policy.dailyRequestLimit);
          setDailyTokenLimit(pol.policy.dailyTokenLimit);
          setMonthlyCostCap(Number(pol.policy.monthlyCostLimitUsd));
        }
        setMonitoring(mon);
      }
      setResourceErrors(collector.getErrors());
    } catch (err) {
      const failure = classifyResourceError('aiWorkspace', 'AI Copilot Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    }
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    const run = async () => {
      if (!active) return;
      await loadWorkspaceData();
    };
    void run();
    return () => {
      active = false;
    };
  }, [activeTenantId, loadWorkspaceData]);

  const handleEnableAiModule = async () => {
    if (!activeTenantId) return;
    setBusy(true);
    try {
      await activateTenantAiModule(accessToken, activeTenantId);
      onNotify('AI Copilot & Business Intelligence module activated.');
      await onTenantRefresh();
      await loadWorkspaceData();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Could not enable AI module',
        'err',
      );
    } finally {
      setBusy(false);
    }
  };

  const handleAsk = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !question.trim()) return;
    setBusy(true);
    try {
      const res = await askAiCopilot(accessToken, activeTenantId, {
        companyId: selectedCompanyId || undefined,
        question: question.trim(),
        provider,
        autoProposeActions,
      });
      setLatestAnswer(res);
      onNotify('Grounded AI answer generated from authorized ERP data.');
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'AI query blocked or failed', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleDecideProposal = async (
    proposalId: string,
    decision: 'APPROVE' | 'REJECT',
    executeImmediately = false,
  ) => {
    if (!activeTenantId) return;
    setBusy(true);
    try {
      await decideAiProposal(accessToken, activeTenantId, proposalId, {
        decision,
        executeImmediately,
      });
      onNotify(
        decision === 'APPROVE'
          ? executeImmediately
            ? 'Proposal approved and executed in ERP.'
            : 'Proposal approved.'
          : 'Proposal rejected.',
      );
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Proposal decision failed', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleExecuteProposal = async (proposalId: string) => {
    if (!activeTenantId) return;
    setBusy(true);
    try {
      await executeAiProposal(accessToken, activeTenantId, proposalId);
      onNotify('Approved AI proposal executed safely.');
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Proposal execution failed', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeTenantId || !selectedCompanyId) return;
    setBusy(true);
    try {
      await updateAiUsagePolicy(accessToken, activeTenantId, {
        companyId: selectedCompanyId,
        isEnabled: policyEnabled,
        preferredProvider: policyProvider,
        allowExternalProvider: allowExternal,
        redactSensitiveFields: redactPii,
        dailyRequestLimit: Number(dailyRequestLimit),
        dailyTokenLimit: Number(dailyTokenLimit),
        monthlyCostLimitUsd: Number(monthlyCostCap),
      });
      onNotify('Company AI usage policy & quotas saved.');
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update usage policy', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleCreatePrompt = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeTenantId) return;
    setBusy(true);
    try {
      await createAiPromptVersion(accessToken, activeTenantId, {
        companyId: selectedCompanyId || undefined,
        key: promptKey,
        name: promptName,
        systemPrompt,
        userPromptTemplate,
        activateNow: false,
      });
      onNotify('New prompt version saved as DRAFT.');
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create prompt version', 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleActivatePrompt = async (promptId: string) => {
    if (!activeTenantId) return;
    setBusy(true);
    try {
      await activateAiPromptVersion(accessToken, activeTenantId, promptId);
      onNotify('Prompt template version activated.');
      await loadWorkspaceData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to activate prompt', 'err');
    } finally {
      setBusy(false);
    }
  };

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600">
        Create or join a tenant first to access the AI Business Intelligence Copilot.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-semibold text-slate-900">
              <Bot className="h-5 w-5 text-teal-700" />
              <span>AI Business Intelligence &amp; Automation Assistant</span>
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              Provider-independent AI gateway grounded in authorized ERP records with RBAC checks, PII redaction, and mandatory human approval.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <select
              value={activeTenantId}
              onChange={(e) => {
                setSelectedTenantId(e.target.value);
                setSelectedCompanyId('');
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>

            <select
              value={selectedCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              {companies.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.displayName} ({c.code})
                </option>
              ))}
            </select>
          </div>
        </div>

        {loadError && (
          <div className="mt-4">
            <WorkspaceErrorBanner
              title="Unable to load AI Copilot workspace"
              errors={[loadError]}
              onRetry={loadWorkspaceData}
              retrying={busy}
            />
          </div>
        )}

        {!loadError && resourceErrors.length > 0 && (
          <div className="mt-4">
            <WorkspaceErrorBanner
              title="Some AI governance or telemetry datasets failed to load"
              errors={resourceErrors}
              onRetry={loadWorkspaceData}
              retrying={busy}
            />
          </div>
        )}

        {loadError ? null : !moduleCheckKnown && moduleError ? (
          <div className="mt-4">
            <ModuleVerificationFailedCard
              moduleName="AI Copilot & Business Intelligence"
              error={moduleError}
              onRetry={loadWorkspaceData}
              retrying={busy}
            />
          </div>
        ) : !moduleCheckKnown ? (
          <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-600">
            Checking AI Copilot module entitlement...
          </div>
        ) : !aiModuleEnabled ? (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
            <p className="text-sm text-amber-900">
              The <strong>AI_COPILOT</strong> module is not yet active for this tenant.
            </p>
            <button
              type="button"
              disabled={busy}
              onClick={handleEnableAiModule}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              Enable AI Copilot Module
            </button>
          </div>
        ) : (
          <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 text-xs">
            <button
              type="button"
              onClick={() => setSubTab('copilot')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'copilot'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Copilot Q&amp;A</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('proposals')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'proposals'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>
                Action Proposals ({proposals.filter((p) => p.status === 'PENDING').length} Pending)
              </span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('governance')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'governance'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Sliders className="h-3.5 w-3.5" />
              <span>Usage Controls &amp; Prompts</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('monitoring')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-medium ${
                subTab === 'monitoring'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Tool Registry &amp; Monitoring</span>
            </button>
          </div>
        )}
      </div>

      {/* Sub-Tab 1: Copilot Q&A */}
      {aiModuleEnabled && subTab === 'copilot' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <form
              onSubmit={handleAsk}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  Ask SalesFlow Business Intelligence
                </span>
                <div className="flex items-center gap-3 text-xs">
                  <select
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as AiProviderKind)}
                    className="rounded-lg border border-slate-300 px-2.5 py-1"
                  >
                    <option value="LOCAL_DETERMINISTIC">Local Grounded (No External Key)</option>
                    <option value="OPENAI_COMPATIBLE">OpenAI-Compatible Gateway</option>
                    <option value="GEMINI_REST">Gemini REST Gateway</option>
                    <option value="ANTHROPIC_COMPATIBLE">Anthropic-Compatible Gateway</option>
                  </select>
                  <label className="inline-flex items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={autoProposeActions}
                      onChange={(e) => setAutoProposeActions(e.target.checked)}
                    />
                    <span>Stage action proposals</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_QUESTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => setQuestion(q)}
                    className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-700 hover:bg-teal-50 hover:text-teal-800"
                  >
                    {q}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="Ask about sales, overdue AR, conversions, replenishment, travel profit, forecasts, or anomalies..."
                  className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  required
                />
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 px-4 py-2 text-sm font-medium text-white hover:bg-teal-800 disabled:opacity-60"
                >
                  <Sparkles className="h-4 w-4" />
                  <span>{busy ? 'Running...' : 'Ask Copilot'}</span>
                </button>
              </div>
            </form>

            {latestAnswer && (
              <div className="rounded-xl border border-teal-200 bg-white p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="rounded-full bg-teal-50 px-2.5 py-0.5 font-medium text-teal-800">
                      {latestAnswer.provider} ({latestAnswer.modelName})
                    </span>
                    {latestAnswer.promptVersion && (
                      <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-slate-700">
                        Prompt v{latestAnswer.promptVersion}
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-0.5 text-emerald-800">
                      <Lock className="h-3 w-3" />
                      PII Redactions: {latestAnswer.redactionSummary.count}
                    </span>
                  </div>
                  <span className="text-xs text-slate-500">
                    {latestAnswer.tokenUsage.totalTokens} tokens · {latestAnswer.latencyMs ?? 0}ms
                  </span>
                </div>

                <p className="text-sm leading-relaxed text-slate-900">{latestAnswer.answerText}</p>

                {latestAnswer.permissionNotices && latestAnswer.permissionNotices.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                    {latestAnswer.permissionNotices.join(' ')}
                  </div>
                )}

                <div className="space-y-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Executed Approved ERP Tools
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {latestAnswer.toolExecutions.map((t) => (
                      <span
                        key={t.toolKey}
                        className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 font-mono text-xs text-slate-700"
                      >
                        <Wrench className="h-3 w-3 text-teal-700" />
                        {t.toolKey} ({t.recordCount} recs · {t.durationMs}ms)
                      </span>
                    ))}
                  </div>
                </div>

                <details className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <summary className="cursor-pointer text-xs font-medium text-slate-700">
                    Inspect Grounded ERP Metrics JSON
                  </summary>
                  <pre className="mt-2 max-h-72 overflow-auto text-xs text-slate-800">
                    {JSON.stringify(latestAnswer.verifiedMetrics, null, 2)}
                  </pre>
                </details>
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <FileText className="h-4 w-4 text-teal-700" />
              <span>Recent Audited Queries ({interactions.length})</span>
            </h3>
            <div className="max-h-[460px] space-y-2.5 overflow-auto pr-1">
              {interactions.map((item) => (
                <div
                  key={item.id}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between gap-2 font-medium text-slate-800">
                    <span className="truncate">{item.questionRedacted}</span>
                    {item.blockedReason ? (
                      <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-800">
                        BLOCKED
                      </span>
                    ) : (
                      <span className="rounded bg-teal-100 px-1.5 py-0.5 text-[10px] font-semibold text-teal-800">
                        {item.totalTokens} tok
                      </span>
                    )}
                  </div>
                  <p className="mt-1 line-clamp-2 text-slate-600">{item.answerText}</p>
                </div>
              ))}
              {interactions.length === 0 && (
                <p className="text-xs text-slate-500">No AI queries recorded yet for this scope.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 2: Proposals & Human Approval */}
      {aiModuleEnabled && subTab === 'proposals' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              AI Action Proposals (Human Approval Gate)
            </h3>
            <p className="text-xs text-slate-600">
              AI can stage recommended actions, but execution is strictly blocked until an authorized reviewer approves and executes under domain RBAC.
            </p>
          </div>

          <div className="space-y-3">
            {proposals.map((prop) => (
              <div
                key={prop.id}
                className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-500">
                        {prop.proposalNumber}
                      </span>
                      <span className="text-sm font-semibold text-slate-900">{prop.title}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">{prop.rationale}</p>
                  </div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono">
                      {prop.actionType}
                    </span>
                    <span className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono">
                      Perm: {prop.requiredPermission}
                    </span>
                    <span
                      className={`rounded-full px-2.5 py-0.5 font-semibold ${
                        prop.status === 'EXECUTED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : prop.status === 'APPROVED'
                            ? 'bg-sky-100 text-sky-800'
                            : prop.status === 'REJECTED'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {prop.status}
                    </span>
                  </div>
                </div>

                {prop.status === 'PENDING' && (
                  <div className="flex flex-wrap gap-2 pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecideProposal(prop.id, 'APPROVE', false)}
                      className="inline-flex items-center gap-1 rounded-md bg-sky-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-800"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve Only
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecideProposal(prop.id, 'APPROVE', true)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Approve &amp; Execute
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleDecideProposal(prop.id, 'REJECT', false)}
                      className="inline-flex items-center gap-1 rounded-md bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}

                {prop.status === 'APPROVED' && (
                  <div className="pt-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => handleExecuteProposal(prop.id)}
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-emerald-800"
                    >
                      <Play className="h-3.5 w-3.5" />
                      Execute Approved Action
                    </button>
                  </div>
                )}

                {prop.executionResultJson && (
                  <pre className="rounded border border-emerald-200 bg-emerald-50 p-2 text-[11px] text-emerald-950">
                    {JSON.stringify(prop.executionResultJson, null, 2)}
                  </pre>
                )}
              </div>
            ))}
            {proposals.length === 0 && (
              <p className="text-sm text-slate-500">
                No AI action proposals staged yet. Ask &ldquo;Which products need replenishment?&rdquo; or &ldquo;Which customers have overdue payments?&rdquo; with action staging enabled.
              </p>
            )}
          </div>
        </div>
      )}

      {/* Sub-Tab 3: Usage Controls & Prompt Versioning */}
      {aiModuleEnabled && subTab === 'governance' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <form
            onSubmit={handleSavePolicy}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
          >
            <h3 className="text-base font-semibold text-slate-900">
              Company Usage Controls &amp; Safety Policy
            </h3>

            {policyState && (
              <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 p-3 text-xs">
                <div>
                  <div className="text-slate-500">Requests Today</div>
                  <div className="font-semibold text-slate-900">
                    {policyState.usage.requestsToday} / {policyState.policy.dailyRequestLimit}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Tokens Today</div>
                  <div className="font-semibold text-slate-900">
                    {policyState.usage.tokensToday} / {policyState.policy.dailyTokenLimit}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500">Monthly Spend</div>
                  <div className="font-semibold text-slate-900">
                    ${policyState.usage.estimatedCostUsdThisMonth.toFixed(2)} / $
                    {Number(policyState.policy.monthlyCostLimitUsd).toFixed(2)}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-3 text-xs">
              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={policyEnabled}
                  onChange={(e) => setPolicyEnabled(e.target.checked)}
                />
                Enable AI Copilot for this company
              </label>

              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={allowExternal}
                  onChange={(e) => setAllowExternal(e.target.checked)}
                />
                Allow external AI providers (OpenAI / Gemini / Anthropic)
              </label>

              <label className="flex items-center gap-2 font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={redactPii}
                  onChange={(e) => setRedactPii(e.target.checked)}
                />
                Enforce PII &amp; credential redaction
              </label>

              <div className="grid grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-slate-600">Preferred Provider</label>
                  <select
                    value={policyProvider}
                    onChange={(e) => setPolicyProvider(e.target.value as AiProviderKind)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  >
                    <option value="LOCAL_DETERMINISTIC">LOCAL_DETERMINISTIC</option>
                    <option value="OPENAI_COMPATIBLE">OPENAI_COMPATIBLE</option>
                    <option value="GEMINI_REST">GEMINI_REST</option>
                    <option value="ANTHROPIC_COMPATIBLE">ANTHROPIC_COMPATIBLE</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-600">Daily Request Limit</label>
                  <input
                    type="number"
                    min={1}
                    value={dailyRequestLimit}
                    onChange={(e) => setDailyRequestLimit(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-slate-600">Daily Token Limit</label>
                  <input
                    type="number"
                    min={100}
                    value={dailyTokenLimit}
                    onChange={(e) => setDailyTokenLimit(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
                <div>
                  <label className="block text-slate-600">Monthly Cost Cap (USD)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={monthlyCostCap}
                    onChange={(e) => setMonthlyCostCap(Number(e.target.value))}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-4 py-2 text-xs font-medium text-white hover:bg-teal-800 disabled:opacity-60"
            >
              Save AI Policy
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">
              Prompt Version Management
            </h3>

            <form onSubmit={handleCreatePrompt} className="space-y-2.5 text-xs">
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  value={promptKey}
                  onChange={(e) => setPromptKey(e.target.value)}
                  placeholder="Prompt key"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                  required
                />
                <input
                  type="text"
                  value={promptName}
                  onChange={(e) => setPromptName(e.target.value)}
                  placeholder="Display name"
                  className="rounded-lg border border-slate-300 px-2.5 py-1.5"
                  required
                />
              </div>
              <textarea
                rows={2}
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
                required
              />
              <textarea
                rows={2}
                value={userPromptTemplate}
                onChange={(e) => setUserPromptTemplate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
                required
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
              >
                Create Draft Version
              </button>
            </form>

            <div className="max-h-60 space-y-2 overflow-auto">
              {prompts.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                >
                  <div>
                    <div className="font-semibold text-slate-900">
                      {p.name} <span className="font-mono text-slate-500">({p.key} v{p.version})</span>
                    </div>
                    <div className="text-[11px] text-slate-600 line-clamp-1">{p.systemPrompt}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                        p.status === 'ACTIVE'
                          ? 'bg-emerald-100 text-emerald-800'
                          : p.status === 'ARCHIVED'
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {p.status}
                    </span>
                    {p.status !== 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => handleActivatePrompt(p.id)}
                        className="rounded bg-teal-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-teal-800"
                      >
                        Activate
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Sub-Tab 4: Tool Registry & Monitoring */}
      {aiModuleEnabled && subTab === 'monitoring' && (
        <div className="space-y-6">
          {monitoring && (
            <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
              {[
                ['Approved Tools', monitoring.overview.approvedToolsCount],
                ['Total Queries', monitoring.overview.totalInteractions],
                ['Blocked Guardrail', monitoring.overview.blockedInteractions],
                ['Denied Tool Calls', monitoring.overview.deniedToolCalls],
                ['PII Redactions', monitoring.overview.totalPiiRedactions],
                ['Executed Proposals', monitoring.overview.proposalsByStatus.executed],
              ].map(([label, val]) => (
                <div
                  key={String(label)}
                  className="rounded-xl border border-slate-200 bg-white p-4"
                >
                  <div className="text-xs text-slate-500">{label}</div>
                  <div className="mt-1 text-xl font-bold text-slate-900">{val}</div>
                </div>
              ))}
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <h3 className="text-base font-semibold text-slate-900">
              Approved Business Tool Registry ({tools.length} Read-Only Tools)
            </h3>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Tool Key</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Permission Required</th>
                    <th className="py-2 pr-3">Module Gate</th>
                    <th className="py-2">Your Access</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tools.map((t) => (
                    <tr key={t.toolKey}>
                      <td className="py-2 pr-3 font-mono font-medium text-slate-900">
                        {t.toolKey}
                      </td>
                      <td className="py-2 pr-3">{t.category}</td>
                      <td className="py-2 pr-3 font-mono text-slate-700">{t.permissionKey}</td>
                      <td className="py-2 pr-3 font-mono text-slate-500">
                        {t.requiredModuleKey ?? 'CORE'}
                      </td>
                      <td className="py-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            t.authorizedForCurrentUser
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-rose-100 text-rose-800'
                          }`}
                        >
                          {t.authorizedForCurrentUser ? 'AUTHORIZED' : 'RESTRICTED'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
