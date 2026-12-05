'use client';

import { useCallback, useEffect, useState } from 'react';
import { BarChart3, BookOpen, Calculator, Landmark, Receipt, Sparkles } from 'lucide-react';
import { TenantRecord } from '@/lib/api-client';
import { apiRequest, BranchRecord, CompanyRecord } from '@/lib/crm-client';
import {
  AccountingWorkspaceSnapshot,
  fetchAccountingWorkspaceSnapshot,
} from '@/lib/accounting-client';
import {
  ModuleVerificationFailedCard,
  WorkspaceErrorBanner,
} from '@/components/workspace-error-banner';
import { classifyResourceError, type ResourceLoadFailure } from '@/lib/resource-loader';
import { AccountingReportsTab } from './accounting-reports-tab';
import { AccountingJournalsTab } from './accounting-journals-tab';
import { AccountingSubledgerTab } from './accounting-subledger-tab';

interface Props {
  accessToken: string;
  tenants: TenantRecord[];
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onTenantRefresh: () => Promise<void>;
}

type AccountingSubTab = 'reports' | 'journals' | 'subledger';

const EMPTY_SNAPSHOT: AccountingWorkspaceSnapshot = {
  companies: [],
  branches: [],
  members: [],
  parties: [],
  taxRates: [],
  tenantModules: [],
  accountingEnabled: false,
  moduleCheckKnown: false,
  moduleError: null,
  resourceErrors: [],
  accounts: [],
  exchangeRates: [],
  fiscalPeriods: [],
  postingRules: [],
  journals: [],
  arInvoices: [],
  apBills: [],
  bankAccounts: [],
  payments: [],
  expenses: [],
  commissions: [],
  bankStatements: [],
  trialBalance: null,
  profitAndLoss: null,
  balanceSheet: null,
  cashFlow: null,
  generalLedger: [],
  aging: null,
  auditLogs: [],
  domainEvents: [],
};

export function AccountingWorkspace({ accessToken, tenants, onNotify, onTenantRefresh }: Props) {
  const [selectedTenantId, setSelectedTenantId] = useState(tenants[0]?.id ?? '');
  const [selectedCompanyId, setSelectedCompanyId] = useState('');
  const [subTab, setSubTab] = useState<AccountingSubTab>('reports');
  const [loading, setLoading] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [loadError, setLoadError] = useState<ResourceLoadFailure | null>(null);
  const [snapshot, setSnapshot] = useState<AccountingWorkspaceSnapshot>(EMPTY_SNAPSHOT);

  const activeTenantId =
    tenants.find((t) => t.id === selectedTenantId)?.id ?? tenants[0]?.id ?? '';

  const refreshWorkspace = useCallback(async () => {
    if (!activeTenantId) return;
    setLoading(true);
    setLoadError(null);
    try {
      const next = await fetchAccountingWorkspaceSnapshot(
        accessToken,
        activeTenantId,
        selectedCompanyId,
      );
      setSnapshot(next);
      if (!selectedCompanyId && next.companies.length > 0) {
        setSelectedCompanyId(next.companies[0]!.id);
      }
    } catch (err) {
      const failure = classifyResourceError('accountingWorkspace', 'Accounting Workspace', err);
      setLoadError(failure);
      onNotify(failure.message, 'err');
    } finally {
      setLoading(false);
    }
  }, [accessToken, activeTenantId, onNotify, selectedCompanyId]);

  useEffect(() => {
    if (!activeTenantId) return;
    let active = true;
    fetchAccountingWorkspaceSnapshot(accessToken, activeTenantId, selectedCompanyId)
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
          const failure = classifyResourceError('accountingWorkspace', 'Accounting Workspace', err);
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

  const effectiveCompany =
    snapshot.companies.find((c) => c.id === selectedCompanyId) ?? snapshot.companies[0];
  const effectiveCompanyId = effectiveCompany?.id ?? '';
  const baseCurrency = effectiveCompany?.baseCurrency ?? 'USD';

  async function handleEnableAccountingModule() {
    if (!activeTenantId) return;
    setEnabling(true);
    try {
      await apiRequest(accessToken, `/business-modules/tenants/${activeTenantId}`, {
        method: 'PUT',
        body: JSON.stringify({ moduleKey: 'ACCOUNTING', status: 'ENABLED' }),
      });
      onNotify('Double-Entry Accounting module enabled');
      await onTenantRefresh();
      await refreshWorkspace();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to enable ACCOUNTING module', 'err');
    } finally {
      setEnabling(false);
    }
  }

  async function handleBootstrapCoa() {
    if (!activeTenantId || !effectiveCompanyId) return;
    setBootstrapping(true);
    try {
      await apiRequest(accessToken, `/tenants/${activeTenantId}/accounting/bootstrap`, {
        method: 'POST',
        body: JSON.stringify({ companyId: effectiveCompanyId }),
      });
      onNotify('Default Chart of Accounts, Fiscal Year & Posting Rules initialized');
      await refreshWorkspace();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to initialize accounting setup', 'err');
    } finally {
      setBootstrapping(false);
    }
  }

  if (tenants.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
        Create a tenant in &ldquo;Tenants &amp; Security&rdquo; first to configure the General
        Ledger and accounting engine.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Context Switcher Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Tenant Scope
            </label>
            <select
              value={activeTenantId}
              onChange={(e) => {
                setSelectedTenantId(e.target.value);
                setSelectedCompanyId('');
              }}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-900"
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.slug})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-medium uppercase tracking-wide text-slate-500">
              Company Ledger ({baseCurrency})
            </label>
            <select
              value={effectiveCompanyId}
              onChange={(e) => setSelectedCompanyId(e.target.value)}
              className="mt-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900"
            >
              {snapshot.companies.map((c: CompanyRecord) => (
                <option key={c.id} value={c.id}>
                  {c.code} · {c.displayName} ({c.baseCurrency})
                </option>
              ))}
            </select>
          </div>
          {snapshot.branches.length > 0 && (
            <div className="hidden text-xs text-slate-500 sm:block">
              {snapshot.branches.length} branch(es) ·{' '}
              {(snapshot.branches as BranchRecord[]).map((b) => b.code).join(', ')}
            </div>
          )}
        </div>

        <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-slate-50 p-1 text-xs">
          {(
            [
              ['reports', 'Reports & GL', BarChart3],
              ['journals', 'COA, Periods & Journals', BookOpen],
              ['subledger', 'AR/AP, Bank & Expenses', Receipt],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 font-medium transition ${
                subTab === id
                  ? 'bg-slate-900 text-white shadow-sm'
                  : 'text-slate-700 hover:bg-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
            </button>
          ))}
        </div>
      </div>

      {loadError && (
        <WorkspaceErrorBanner
          title="Unable to load Accounting workspace"
          errors={[loadError]}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {!loadError && snapshot.resourceErrors.length > 0 && (
        <WorkspaceErrorBanner
          title="Some Accounting or Ledger resources failed to load"
          errors={snapshot.resourceErrors}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      )}

      {loadError ? null : !snapshot.moduleCheckKnown && snapshot.moduleError ? (
        <ModuleVerificationFailedCard
          moduleName="Double-Entry Accounting"
          error={snapshot.moduleError}
          onRetry={refreshWorkspace}
          retrying={loading}
        />
      ) : !snapshot.moduleCheckKnown ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-xs text-slate-600">
          Checking Accounting module status and loading ledger...
        </div>
      ) : !snapshot.accountingEnabled ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center">
          <Landmark className="mx-auto h-10 w-10 text-amber-600" />
          <h3 className="mt-3 text-base font-semibold text-slate-900">
            Double-Entry Accounting Module Is Disabled
          </h3>
          <p className="mx-auto mt-1 max-w-lg text-xs text-slate-600">
            Activate the ACCOUNTING business extension for this tenant to enable Chart of Accounts,
            immutable General Ledger journals, AR/AP, banking, expenses, and live P&amp;L / Balance
            Sheet / Cash Flow reporting.
          </p>
          <button
            type="button"
            disabled={enabling}
            onClick={handleEnableAccountingModule}
            className="mt-4 inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            <Calculator className="h-4 w-4" />
            <span>{enabling ? 'Enabling...' : 'Enable Accounting Engine'}</span>
          </button>
        </div>
      ) : (
        <div className={`space-y-6 ${loading ? 'opacity-80 transition-opacity' : ''}`}>
          {effectiveCompanyId && snapshot.accounts.length === 0 && (
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-blue-200 bg-blue-50 px-5 py-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900">
                  Initialize Standard Chart of Accounts &amp; Fiscal Year
                </h4>
                <p className="mt-0.5 text-xs text-slate-600">
                  Seed Assets, Liabilities, Equity, Revenue, COGS, Operating Expenses, FX Gain/Loss,
                  12 monthly fiscal periods, and all automated posting rules in one transaction.
                </p>
              </div>
              <button
                type="button"
                disabled={bootstrapping}
                onClick={handleBootstrapCoa}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span>{bootstrapping ? 'Initializing...' : 'Initialize COA & Rules'}</span>
              </button>
            </div>
          )}

          {subTab === 'reports' && (
            <AccountingReportsTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              baseCurrency={baseCurrency}
              accounts={snapshot.accounts}
              trialBalance={snapshot.trialBalance}
              profitAndLoss={snapshot.profitAndLoss}
              balanceSheet={snapshot.balanceSheet}
              cashFlow={snapshot.cashFlow}
              generalLedger={snapshot.generalLedger}
              aging={snapshot.aging}
              auditLogs={snapshot.auditLogs}
              onNotify={onNotify}
            />
          )}

          {subTab === 'journals' && (
            <AccountingJournalsTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              baseCurrency={baseCurrency}
              accounts={snapshot.accounts}
              taxRates={snapshot.taxRates}
              exchangeRates={snapshot.exchangeRates}
              fiscalPeriods={snapshot.fiscalPeriods}
              postingRules={snapshot.postingRules}
              journals={snapshot.journals}
              domainEvents={snapshot.domainEvents}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}

          {subTab === 'subledger' && (
            <AccountingSubledgerTab
              accessToken={accessToken}
              tenantId={activeTenantId}
              companyId={effectiveCompanyId}
              baseCurrency={baseCurrency}
              accounts={snapshot.accounts}
              parties={snapshot.parties}
              members={snapshot.members}
              taxRates={snapshot.taxRates}
              arInvoices={snapshot.arInvoices}
              apBills={snapshot.apBills}
              bankAccounts={snapshot.bankAccounts}
              payments={snapshot.payments}
              expenses={snapshot.expenses}
              commissions={snapshot.commissions}
              bankStatements={snapshot.bankStatements}
              onRefresh={refreshWorkspace}
              onNotify={onNotify}
            />
          )}
        </div>
      )}
    </div>
  );
}
