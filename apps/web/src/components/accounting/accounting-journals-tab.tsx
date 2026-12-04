'use client';

import { FormEvent, useState } from 'react';
import {
  BookCheck,
  Calendar,
  Check,
  Coins,
  FilePlus2,
  GitBranch,
  Lock,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
} from 'lucide-react';
import {
  ExchangeRateRecord,
  FiscalPeriodRecord,
  formatMoney,
  GlAccountRecord,
  JournalEntryRecord,
  PostingRuleRecord,
  todayDateInput,
} from '@/lib/accounting-client';
import { apiRequest } from '@/lib/crm-client';
import { DomainEventRecord, TaxRateRecord } from '@/lib/operations-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  baseCurrency: string;
  accounts: GlAccountRecord[];
  taxRates: TaxRateRecord[];
  exchangeRates: ExchangeRateRecord[];
  fiscalPeriods: FiscalPeriodRecord[];
  postingRules: PostingRuleRecord[];
  journals: JournalEntryRecord[];
  domainEvents: DomainEventRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

interface DraftJournalLine {
  accountId: string;
  description: string;
  debitAmount: string;
  creditAmount: string;
}

const POSTING_EVENT_TYPES = [
  'SALE_INVOICE',
  'PURCHASE_BILL',
  'PAYMENT_RECEIPT',
  'PAYMENT_DISBURSEMENT',
  'EXPENSE_CLAIM',
  'INVENTORY_RECEIPT',
  'INVENTORY_ISSUE',
  'INVENTORY_ADJUSTMENT',
  'CUSTOMER_REFUND',
  'SUPPLIER_REFUND',
  'CUSTOMER_CREDIT_NOTE',
  'VENDOR_CREDIT_NOTE',
  'COMMISSION_ACCRUAL',
  'COMMISSION_PAYOUT',
] as const;

const JOURNAL_STATUS_BADGE: Record<string, string> = {
  DRAFT: 'bg-slate-100 text-slate-700',
  PENDING_APPROVAL: 'bg-amber-50 text-amber-700',
  APPROVED: 'bg-blue-50 text-blue-700',
  POSTED: 'bg-emerald-50 text-emerald-700',
  REVERSED: 'bg-rose-50 text-rose-700',
  VOIDED: 'bg-slate-200 text-slate-600',
};

export function AccountingJournalsTab({
  accessToken,
  tenantId,
  companyId,
  baseCurrency,
  accounts,
  taxRates,
  exchangeRates,
  fiscalPeriods,
  postingRules,
  journals,
  domainEvents,
  onRefresh,
  onNotify,
}: Props) {
  const postableAccounts = accounts.filter((a) => a.allowPosting && a.isActive);

  // Journal Entry Composer
  const [jeDate, setJeDate] = useState(todayDateInput);
  const [jeDesc, setJeDesc] = useState('');
  const [jeRef, setJeRef] = useState('');
  const [jeCurrency, setJeCurrency] = useState(baseCurrency);
  const [jeExRate, setJeExRate] = useState('1');
  const [jeRequiresApproval, setJeRequiresApproval] = useState(false);
  const [jePostImmediately, setJePostImmediately] = useState(true);
  const [jeLines, setJeLines] = useState<DraftJournalLine[]>([
    { accountId: '', description: '', debitAmount: '0', creditAmount: '0' },
    { accountId: '', description: '', debitAmount: '0', creditAmount: '0' },
  ]);

  // COA Form
  const [accCode, setAccCode] = useState('');
  const [accName, setAccName] = useState('');
  const [accType, setAccType] = useState<'ASSET' | 'LIABILITY' | 'EQUITY' | 'REVENUE' | 'EXPENSE'>(
    'EXPENSE',
  );
  const [accNormal, setAccNormal] = useState<'DEBIT' | 'CREDIT'>('DEBIT');
  const [accCfCat, setAccCfCat] = useState<'OPERATING' | 'INVESTING' | 'FINANCING' | 'NONE'>(
    'OPERATING',
  );

  // FX Form
  const [fxFrom, setFxFrom] = useState('EUR');
  const [fxTo, setFxTo] = useState(baseCurrency);
  const [fxRate, setFxRate] = useState('1.10');

  // Tax GL Mapping
  const [mapTaxId, setMapTaxId] = useState('');
  const [mapOutAccId, setMapOutAccId] = useState('');
  const [mapInAccId, setMapInAccId] = useState('');

  // Fiscal Year
  const [fiscalYearNum, setFiscalYearNum] = useState('2026');

  // Posting Rule Upsert
  const [ruleCode, setRuleCode] = useState('');
  const [ruleName, setRuleName] = useState('');
  const [ruleEvent, setRuleEvent] = useState<string>('SALE_INVOICE');
  const [ruleDebitAccId, setRuleDebitAccId] = useState('');
  const [ruleCreditAccId, setRuleCreditAccId] = useState('');
  const [ruleTaxAccId, setRuleTaxAccId] = useState('');

  const [busy, setBusy] = useState(false);

  const totalDebit = jeLines.reduce((sum, l) => sum + (Number(l.debitAmount) || 0), 0);
  const totalCredit = jeLines.reduce((sum, l) => sum + (Number(l.creditAmount) || 0), 0);
  const isBalanced = totalDebit > 0 && Math.abs(totalDebit - totalCredit) < 0.005;

  async function runAction(fn: () => Promise<void>, successMessage: string) {
    setBusy(true);
    try {
      await fn();
      onNotify(successMessage);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Accounting operation failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateJournal(e: FormEvent) {
    e.preventDefault();
    if (!companyId || !isBalanced) {
      onNotify('Journal debits must equal credits and be greater than zero', 'err');
      return;
    }
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/journals`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          entryDate: new Date(jeDate).toISOString(),
          sourceType: 'MANUAL',
          referenceNumber: jeRef || undefined,
          description: jeDesc,
          currency: jeCurrency,
          exchangeRate: Number(jeExRate) || 1,
          requiresApproval: jeRequiresApproval,
          postImmediately: !jeRequiresApproval && jePostImmediately,
          lines: jeLines.map((l) => ({
            accountId: l.accountId,
            description: l.description || undefined,
            debitAmount: Number(l.debitAmount) || 0,
            creditAmount: Number(l.creditAmount) || 0,
          })),
        }),
      });
      setJeDesc('');
      setJeRef('');
      setJeLines([
        { accountId: '', description: '', debitAmount: '0', creditAmount: '0' },
        { accountId: '', description: '', debitAmount: '0', creditAmount: '0' },
      ]);
    }, 'Journal entry created');
  }

  async function handleJournalAction(
    journalId: string,
    action: 'submit' | 'approve' | 'reject' | 'post' | 'reverse',
  ) {
    const body =
      action === 'reject'
        ? { reason: 'Rejected in Accounting workspace' }
        : action === 'reverse'
          ? { reason: 'Reversing posted transaction' }
          : {};
    await runAction(
      () =>
        apiRequest(accessToken, `/tenants/${tenantId}/accounting/journals/${journalId}/${action}`, {
          method: 'POST',
          body: JSON.stringify(body),
        }),
      `Journal ${action} succeeded`,
    );
  }

  async function handleCreateAccount(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/accounts`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          code: accCode.toUpperCase().trim(),
          name: accName.trim(),
          accountType: accType,
          normalBalance: accNormal,
          cashFlowCategory: accCfCat,
          allowPosting: true,
        }),
      });
      setAccCode('');
      setAccName('');
    }, 'GL Account created');
  }

  async function handleUpsertFx(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(
      () =>
        apiRequest(accessToken, `/tenants/${tenantId}/accounting/exchange-rates`, {
          method: 'PUT',
          body: JSON.stringify({
            companyId,
            fromCurrency: fxFrom.toUpperCase().trim(),
            toCurrency: fxTo.toUpperCase().trim(),
            rate: Number(fxRate),
          }),
        }),
      'Exchange rate saved',
    );
  }

  async function handleMapTaxAccounts(e: FormEvent) {
    e.preventDefault();
    if (!companyId || !mapTaxId) return;
    await runAction(
      () =>
        apiRequest(accessToken, `/tenants/${tenantId}/accounting/tax-rates/${mapTaxId}/accounts`, {
          method: 'PUT',
          body: JSON.stringify({
            companyId,
            outputAccountId: mapOutAccId || undefined,
            inputAccountId: mapInAccId || undefined,
          }),
        }),
      'Tax GL accounts updated',
    );
  }

  async function handleCreateFiscalYear(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(
      () =>
        apiRequest(accessToken, `/tenants/${tenantId}/accounting/fiscal-years`, {
          method: 'POST',
          body: JSON.stringify({ companyId, year: Number(fiscalYearNum) }),
        }),
      `Fiscal year ${fiscalYearNum} generated`,
    );
  }

  async function handleUpsertPostingRule(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/posting-rules`, {
        method: 'PUT',
        body: JSON.stringify({
          companyId,
          code: ruleCode.trim(),
          name: ruleName.trim(),
          eventType: ruleEvent,
          debitAccountId: ruleDebitAccId,
          creditAccountId: ruleCreditAccId,
          taxAccountId: ruleTaxAccId || undefined,
        }),
      });
      setRuleCode('');
      setRuleName('');
    }, 'Posting rule saved');
  }

  const unpostedDomainEvents = domainEvents.filter((ev) => ev.status !== 'PROCESSED');

  return (
    <div className="space-y-6">
      {/* Manual Journal Composer */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FilePlus2 className="h-4 w-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Double-Entry Journal Composer
            </h3>
          </div>
          <span
            className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
              isBalanced ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
            }`}
          >
            Debit {totalDebit.toFixed(2)} = Credit {totalCredit.toFixed(2)}{' '}
            {isBalanced ? '· Balanced' : '· Unbalanced'}
          </span>
        </div>

        <form onSubmit={handleCreateJournal} className="mt-4 space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-5">
            <input
              type="date"
              required
              value={jeDate}
              onChange={(e) => setJeDate(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Journal Description"
              value={jeDesc}
              onChange={(e) => setJeDesc(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs sm:col-span-2"
            />
            <input
              type="text"
              placeholder="Ref # (optional)"
              value={jeRef}
              onChange={(e) => setJeRef(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            />
            <div className="flex gap-2">
              <input
                type="text"
                maxLength={3}
                value={jeCurrency}
                onChange={(e) => setJeCurrency(e.target.value.toUpperCase())}
                className="w-20 rounded-lg border border-slate-300 px-2 py-1.5 text-xs uppercase"
              />
              <input
                type="number"
                step="0.0001"
                value={jeExRate}
                onChange={(e) => setJeExRate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
          </div>

          <div className="space-y-2">
            {jeLines.map((line, idx) => (
              <div key={idx} className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                <select
                  required
                  value={line.accountId}
                  onChange={(e) =>
                    setJeLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, accountId: e.target.value } : r)),
                    )
                  }
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:col-span-5"
                >
                  <option value="">Select Postable Account</option>
                  {postableAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  placeholder="Line memo"
                  value={line.description}
                  onChange={(e) =>
                    setJeLines((prev) =>
                      prev.map((r, i) => (i === idx ? { ...r, description: e.target.value } : r)),
                    )
                  }
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:col-span-3"
                />
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Debit"
                  value={line.debitAmount}
                  onChange={(e) =>
                    setJeLines((prev) =>
                      prev.map((r, i) =>
                        i === idx ? { ...r, debitAmount: e.target.value, creditAmount: '0' } : r,
                      ),
                    )
                  }
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2"
                />
                <div className="flex items-center gap-1 sm:col-span-2">
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="Credit"
                    value={line.creditAmount}
                    onChange={(e) =>
                      setJeLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, creditAmount: e.target.value, debitAmount: '0' } : r,
                        ),
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                  />
                  {jeLines.length > 2 && (
                    <button
                      type="button"
                      onClick={() => setJeLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-rose-600"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() =>
                  setJeLines((prev) => [
                    ...prev,
                    { accountId: '', description: '', debitAmount: '0', creditAmount: '0' },
                  ])
                }
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3.5 w-3.5" />
                Add Line
              </button>
              <label className="inline-flex items-center gap-1.5 text-slate-700">
                <input
                  type="checkbox"
                  checked={jeRequiresApproval}
                  onChange={(e) => setJeRequiresApproval(e.target.checked)}
                />
                Require Approval Workflow
              </label>
              {!jeRequiresApproval && (
                <label className="inline-flex items-center gap-1.5 text-slate-700">
                  <input
                    type="checkbox"
                    checked={jePostImmediately}
                    onChange={(e) => setJePostImmediately(e.target.checked)}
                  />
                  Post Immediately to GL
                </label>
              )}
            </div>
            <button
              type="submit"
              disabled={busy || !isBalanced}
              className="rounded-lg bg-slate-900 px-4 py-1.5 font-medium text-white hover:bg-slate-800 disabled:opacity-50"
            >
              Create Journal Entry
            </button>
          </div>
        </form>
      </div>

      {/* Journals Ledger History & Approval / Reversal Actions */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h3 className="text-sm font-semibold text-slate-900">
          Journal Entries ({journals.length})
        </h3>
        <div className="mt-3 overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200 text-xs">
            <thead className="bg-slate-50 text-left text-slate-500">
              <tr>
                <th className="px-3 py-2">Entry #</th>
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Source</th>
                <th className="px-3 py-2">Description</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Workflow Controls</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {journals.map((je) => (
                <tr key={je.id}>
                  <td className="px-3 py-2 font-mono font-medium text-slate-900">
                    {je.entryNumber}
                  </td>
                  <td className="px-3 py-2 text-slate-500">
                    {new Date(je.entryDate).toLocaleDateString()}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{je.sourceType}</td>
                  <td className="px-3 py-2 text-slate-700">{je.description}</td>
                  <td className="px-3 py-2 text-right font-medium text-slate-900">
                    {formatMoney(je.totalDebit, je.currency)}
                  </td>
                  <td className="px-3 py-2">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        JOURNAL_STATUS_BADGE[je.status] ?? 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {je.status}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex gap-1">
                      {je.status === 'DRAFT' && je.requiresApproval && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleJournalAction(je.id, 'submit')}
                          className="rounded border border-slate-300 px-2 py-0.5 text-[11px] hover:bg-slate-50"
                        >
                          Submit
                        </button>
                      )}
                      {je.status === 'PENDING_APPROVAL' && (
                        <>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleJournalAction(je.id, 'approve')}
                            className="inline-flex items-center gap-0.5 rounded bg-emerald-600 px-2 py-0.5 text-[11px] text-white"
                          >
                            <Check className="h-3 w-3" />
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => handleJournalAction(je.id, 'reject')}
                            className="inline-flex items-center gap-0.5 rounded bg-rose-600 px-2 py-0.5 text-[11px] text-white"
                          >
                            <XCircle className="h-3 w-3" />
                            Reject
                          </button>
                        </>
                      )}
                      {(je.status === 'APPROVED' || (je.status === 'DRAFT' && !je.requiresApproval)) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleJournalAction(je.id, 'post')}
                          className="inline-flex items-center gap-0.5 rounded bg-slate-900 px-2 py-0.5 text-[11px] text-white"
                        >
                          <BookCheck className="h-3 w-3" />
                          Post GL
                        </button>
                      )}
                      {je.status === 'POSTED' && !je.isReversal && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleJournalAction(je.id, 'reverse')}
                          className="inline-flex items-center gap-0.5 rounded border border-rose-300 px-2 py-0.5 text-[11px] text-rose-700 hover:bg-rose-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Reverse
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Fiscal Periods & Exchange Rates / Tax Account Mapping */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Calendar className="h-4 w-4 text-slate-700" />
              Fiscal Periods &amp; Closing
            </h3>
            <form onSubmit={handleCreateFiscalYear} className="flex items-center gap-1.5">
              <input
                type="number"
                value={fiscalYearNum}
                onChange={(e) => setFiscalYearNum(e.target.value)}
                className="w-20 rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
              >
                + Year
              </button>
            </form>
          </div>
          <div className="mt-3 max-h-64 overflow-y-auto divide-y divide-slate-100 text-xs">
            {fiscalPeriods.map((fp) => (
              <div key={fp.id} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-mono font-medium text-slate-900">{fp.code}</span>
                  <span className="ml-2 text-slate-600">{fp.name}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium">
                    {fp.status}
                  </span>
                  {fp.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            apiRequest(
                              accessToken,
                              `/tenants/${tenantId}/accounting/fiscal-periods/${fp.id}/close`,
                              { method: 'POST', body: '{}' },
                            ),
                          `Closed ${fp.code} & posted closing journal`,
                        )
                      }
                      className="rounded border border-slate-300 px-2 py-0.5 text-[11px] hover:bg-slate-50"
                    >
                      Close Period
                    </button>
                  )}
                  {fp.status === 'CLOSED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            apiRequest(
                              accessToken,
                              `/tenants/${tenantId}/accounting/fiscal-periods/${fp.id}/lock`,
                              { method: 'POST', body: '{}' },
                            ),
                          `Locked ${fp.code}`,
                        )
                      }
                      className="inline-flex items-center gap-0.5 rounded bg-slate-900 px-2 py-0.5 text-[11px] text-white"
                    >
                      <Lock className="h-3 w-3" />
                      Lock
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* FX Rates & Tax GL Mapping */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <Coins className="h-4 w-4 text-slate-700" />
              Currency Exchange Rates ({exchangeRates.length})
            </h3>
            <form onSubmit={handleUpsertFx} className="mt-2 grid grid-cols-4 gap-2">
              <input
                type="text"
                maxLength={3}
                value={fxFrom}
                onChange={(e) => setFxFrom(e.target.value.toUpperCase())}
                placeholder="EUR"
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs uppercase"
              />
              <input
                type="text"
                maxLength={3}
                value={fxTo}
                onChange={(e) => setFxTo(e.target.value.toUpperCase())}
                placeholder="USD"
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs uppercase"
              />
              <input
                type="number"
                step="0.000001"
                value={fxRate}
                onChange={(e) => setFxRate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-2 py-1 text-xs font-medium text-white"
              >
                Save Rate
              </button>
            </form>
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              {exchangeRates.map((er) => (
                <span key={er.id} className="rounded bg-slate-100 px-2 py-1 font-mono text-[11px]">
                  1 {er.fromCurrency} = {er.rate} {er.toCurrency}
                </span>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <h4 className="text-xs font-semibold text-slate-800">
              Tax Code GL Output / Input Account Mapping
            </h4>
            <form onSubmit={handleMapTaxAccounts} className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
              <select
                required
                value={mapTaxId}
                onChange={(e) => setMapTaxId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="">Tax Rate...</option>
                {taxRates.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} ({tr.ratePercent}%)
                  </option>
                ))}
              </select>
              <select
                value={mapOutAccId}
                onChange={(e) => setMapOutAccId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="">Output Tax (Liab)</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
              <select
                value={mapInAccId}
                onChange={(e) => setMapInAccId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="">Input Tax (Asset)</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs font-medium hover:bg-slate-50"
              >
                Bind Accounts
              </button>
            </form>
          </div>
        </div>
      </div>

      {/* Chart of Accounts & Posting Rules + Domain Events */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">
            Chart of Accounts ({accounts.length})
          </h3>
          <form onSubmit={handleCreateAccount} className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <input
              type="text"
              required
              placeholder="Code (e.g. 6450)"
              value={accCode}
              onChange={(e) => setAccCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
            />
            <input
              type="text"
              required
              placeholder="Account Name"
              value={accName}
              onChange={(e) => setAccName(e.target.value)}
              className="rounded-lg border border-slate-300 px-2 py-1 text-xs sm:col-span-2"
            />
            <select
              value={accType}
              onChange={(e) => {
                const nextType = e.target.value as typeof accType;
                setAccType(nextType);
                setAccNormal(
                  nextType === 'ASSET' || nextType === 'EXPENSE' ? 'DEBIT' : 'CREDIT',
                );
              }}
              className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
            >
              <option value="ASSET">ASSET</option>
              <option value="LIABILITY">LIABILITY</option>
              <option value="EQUITY">EQUITY</option>
              <option value="REVENUE">REVENUE</option>
              <option value="EXPENSE">EXPENSE</option>
            </select>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 px-2 py-1 text-xs font-medium text-white"
            >
              Add Account
            </button>
          </form>
          <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-500">
            <span>Normal Balance: {accNormal}</span>
            <span>·</span>
            <select
              value={accCfCat}
              onChange={(e) => setAccCfCat(e.target.value as typeof accCfCat)}
              className="rounded border border-slate-200 px-1.5 py-0.5 text-[11px]"
            >
              <option value="OPERATING">Cash Flow: OPERATING</option>
              <option value="INVESTING">Cash Flow: INVESTING</option>
              <option value="FINANCING">Cash Flow: FINANCING</option>
              <option value="NONE">Cash Flow: NONE</option>
            </select>
          </div>

          <div className="mt-3 max-h-72 overflow-y-auto">
            <table className="min-w-full divide-y divide-slate-100 text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-2 py-1.5">Code</th>
                  <th className="px-2 py-1.5">Name</th>
                  <th className="px-2 py-1.5">Type</th>
                  <th className="px-2 py-1.5">Normal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {accounts.map((a) => (
                  <tr key={a.id}>
                    <td className="px-2 py-1.5 font-mono text-slate-800">{a.code}</td>
                    <td className="px-2 py-1.5 text-slate-900">
                      {a.name}{' '}
                      {!a.allowPosting && (
                        <span className="ml-1 rounded bg-slate-100 px-1 text-[10px] text-slate-500">
                          Header
                        </span>
                      )}
                    </td>
                    <td className="px-2 py-1.5 text-slate-500">{a.accountType}</td>
                    <td className="px-2 py-1.5 text-slate-500">{a.normalBalance}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Automated Posting Rules & Inventory Event GL Bridge */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <div>
            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-slate-900">
              <GitBranch className="h-4 w-4 text-slate-700" />
              Automated Posting Rules ({postingRules.length})
            </h3>
            <form onSubmit={handleUpsertPostingRule} className="mt-2 grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                placeholder="Rule Code (e.g. RULE_SALE)"
                value={ruleCode}
                onChange={(e) => setRuleCode(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Rule Name"
                value={ruleName}
                onChange={(e) => setRuleName(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
              <select
                value={ruleEvent}
                onChange={(e) => setRuleEvent(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              >
                {POSTING_EVENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <select
                required
                value={ruleDebitAccId}
                onChange={(e) => setRuleDebitAccId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="">Debit Account...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Dr {a.code} · {a.name}
                  </option>
                ))}
              </select>
              <select
                required
                value={ruleCreditAccId}
                onChange={(e) => setRuleCreditAccId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1 text-xs"
              >
                <option value="">Credit Account...</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    Cr {a.code} · {a.name}
                  </option>
                ))}
              </select>
              <div className="flex gap-1">
                <select
                  value={ruleTaxAccId}
                  onChange={(e) => setRuleTaxAccId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs"
                >
                  <option value="">Tax Acc (opt)</option>
                  {postableAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={busy}
                  className="rounded-lg bg-slate-900 px-3 py-1 text-xs font-medium text-white whitespace-nowrap"
                >
                  Save Rule
                </button>
              </div>
            </form>
            <div className="mt-3 max-h-40 overflow-y-auto divide-y divide-slate-100 text-xs">
              {postingRules.map((pr) => (
                <div key={pr.id} className="flex items-center justify-between py-1.5">
                  <span className="font-medium text-slate-800">{pr.eventType}</span>
                  <span className="text-slate-500">
                    Dr {pr.debitAccount?.code} / Cr {pr.creditAccount?.code}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <h4 className="text-xs font-semibold text-slate-800">
              Pending Inventory &amp; Procurement Events ({unpostedDomainEvents.length})
            </h4>
            <div className="mt-2 max-h-36 overflow-y-auto divide-y divide-slate-100 text-xs">
              {unpostedDomainEvents.length === 0 ? (
                <p className="py-2 text-slate-400">No pending valuation domain events.</p>
              ) : (
                unpostedDomainEvents.map((ev) => (
                  <div key={ev.id} className="flex items-center justify-between py-1.5">
                    <div>
                      <span className="font-mono text-[11px] font-medium text-slate-800">
                        {ev.eventName}
                      </span>
                      <span className="ml-2 text-slate-400">
                        {ev.aggregateType} · {new Date(ev.occurredAt).toLocaleDateString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            apiRequest(
                              accessToken,
                              `/tenants/${tenantId}/accounting/events/${ev.id}/post`,
                              { method: 'POST', body: '{}' },
                            ),
                          `Posted ${ev.eventName} to General Ledger`,
                        )
                      }
                      className="rounded bg-teal-700 px-2 py-0.5 text-[11px] font-medium text-white"
                    >
                      Post Valuation
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
