'use client';

import { FormEvent, useState } from 'react';
import {
  ArrowDownUp,
  BadgeDollarSign,
  CheckCircle2,
  Landmark,
  Receipt,
  Users,
} from 'lucide-react';
import {
  ApBillRecord,
  ArInvoiceRecord,
  BankAccountRecord,
  BankStatementRecord,
  CommissionRecordItem,
  ExpenseRecord,
  formatMoney,
  GlAccountRecord,
  PaymentRecord,
  todayDateInput,
} from '@/lib/accounting-client';
import { apiRequest, CrmParty, TenantMemberRecord } from '@/lib/crm-client';
import { TaxRateRecord } from '@/lib/operations-client';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  baseCurrency: string;
  accounts: GlAccountRecord[];
  parties: CrmParty[];
  members: TenantMemberRecord[];
  taxRates: TaxRateRecord[];
  arInvoices: ArInvoiceRecord[];
  apBills: ApBillRecord[];
  bankAccounts: BankAccountRecord[];
  payments: PaymentRecord[];
  expenses: ExpenseRecord[];
  commissions: CommissionRecordItem[];
  bankStatements: BankStatementRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
}

type SubledgerView = 'ar' | 'ap' | 'banking' | 'expenses' | 'reconciliation';

export function AccountingSubledgerTab({
  accessToken,
  tenantId,
  companyId,
  baseCurrency,
  accounts,
  parties,
  members,
  taxRates,
  arInvoices,
  apBills,
  bankAccounts,
  payments,
  expenses,
  commissions,
  bankStatements,
  onRefresh,
  onNotify,
}: Props) {
  const [view, setView] = useState<SubledgerView>('ar');
  const [busy, setBusy] = useState(false);

  const postableAccounts = accounts.filter((a) => a.allowPosting && a.isActive);
  const cashAccounts = postableAccounts.filter(
    (a) => a.accountSubType === 'BANK' || a.accountSubType === 'CASH',
  );
  const expenseAccounts = postableAccounts.filter((a) => a.accountType === 'EXPENSE');

  // AR Form
  const [arPartyId, setArPartyId] = useState('');
  const [arDocType, setArDocType] = useState<'INVOICE' | 'CREDIT_NOTE' | 'REFUND'>('INVOICE');
  const [arDate, setArDate] = useState(todayDateInput);
  const [arCurrency, setArCurrency] = useState(baseCurrency);
  const [arAmount, setArAmount] = useState('');
  const [arCogs, setArCogs] = useState('0');
  const [arTaxId, setArTaxId] = useState('');

  // AP Form
  const [apPartyId, setApPartyId] = useState('');
  const [apDocType, setApDocType] = useState<'INVOICE' | 'CREDIT_NOTE' | 'REFUND'>('INVOICE');
  const [apDate, setApDate] = useState(todayDateInput);
  const [apAmount, setApAmount] = useState('');
  const [apTaxId, setApTaxId] = useState('');
  const [apDebitAccId, setApDebitAccId] = useState('');

  // Bank Account Form
  const [bankGlId, setBankGlId] = useState('');
  const [bankCode, setBankCode] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankInstName, setBankInstName] = useState('');
  const [bankCurrency, setBankCurrency] = useState(baseCurrency);

  // Payment Form
  const [payType, setPayType] = useState<
    'CUSTOMER_RECEIPT' | 'SUPPLIER_PAYMENT' | 'CUSTOMER_REFUND' | 'SUPPLIER_REFUND'
  >('CUSTOMER_RECEIPT');
  const [payPartyId, setPayPartyId] = useState('');
  const [payBankId, setPayBankId] = useState('');
  const [payDate, setPayDate] = useState(todayDateInput);
  const [payCurrency, setPayCurrency] = useState(baseCurrency);
  const [payExRate, setPayExRate] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payTargetDocId, setPayTargetDocId] = useState('');

  // Expense Form
  const [expAccId, setExpAccId] = useState('');
  const [expBankId, setExpBankId] = useState('');
  const [expDate, setExpDate] = useState(todayDateInput);
  const [expAmount, setExpAmount] = useState('');
  const [expDesc, setExpDesc] = useState('');

  // Commission Form
  const [commUserId, setCommUserId] = useState('');
  const [commRef, setCommRef] = useState('');
  const [commSalesAmt, setCommSalesAmt] = useState('');
  const [commRate, setCommRate] = useState('5');
  const [commBankId, setCommBankId] = useState('');

  // Bank Reconciliation Import Form
  const [stmtBankId, setStmtBankId] = useState('');
  const [stmtDate, setStmtDate] = useState(todayDateInput);
  const [stmtOpenBal, setStmtOpenBal] = useState('0');
  const [stmtCloseBal, setStmtCloseBal] = useState('0');
  const [stmtLineDesc, setStmtLineDesc] = useState('');
  const [stmtLineAmt, setStmtLineAmt] = useState('');
  const [matchPaymentByLine, setMatchPaymentByLine] = useState<Record<string, string>>({});
  const [matchAdjAccByLine, setMatchAdjAccByLine] = useState<Record<string, string>>({});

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

  async function handleCreateAr(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/ar-invoices`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          partyId: arPartyId,
          documentType: arDocType,
          issueDate: new Date(arDate).toISOString(),
          currency: arCurrency,
          amount: Number(arAmount),
          cogsAmount: Number(arCogs) || 0,
          taxRateId: arTaxId || undefined,
        }),
      });
      setArAmount('');
      setArCogs('0');
    }, 'AR document created and posted to GL');
  }

  async function handleCreateAp(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/ap-bills`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          partyId: apPartyId,
          documentType: apDocType,
          issueDate: new Date(apDate).toISOString(),
          amount: Number(apAmount),
          taxRateId: apTaxId || undefined,
          debitAccountId: apDebitAccId || undefined,
        }),
      });
      setApAmount('');
    }, 'AP bill created and posted to GL');
  }

  async function handleCreateBank(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/bank-accounts`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          glAccountId: bankGlId,
          code: bankCode.trim(),
          name: bankName.trim(),
          bankName: bankInstName.trim(),
          currency: bankCurrency,
          isDefault: bankAccounts.length === 0,
        }),
      });
      setBankCode('');
      setBankName('');
      setBankInstName('');
    }, 'Bank account created');
  }

  async function handleCreatePayment(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    const amt = Number(payAmount);
    const isAr = payType === 'CUSTOMER_RECEIPT' || payType === 'CUSTOMER_REFUND';
    const allocations = payTargetDocId
      ? [
          isAr
            ? { arInvoiceId: payTargetDocId, allocatedAmount: amt }
            : { apBillId: payTargetDocId, allocatedAmount: amt },
        ]
      : undefined;

    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/payments`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          paymentType: payType,
          partyId: payPartyId || undefined,
          bankAccountId: payBankId,
          paymentDate: new Date(payDate).toISOString(),
          currency: payCurrency,
          exchangeRate: payExRate ? Number(payExRate) : undefined,
          amount: amt,
          allocations,
        }),
      });
      setPayAmount('');
      setPayTargetDocId('');
    }, 'Payment posted to GL');
  }

  async function handleCreateExpense(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/expenses`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          expenseAccountId: expAccId,
          paymentBankAccountId: expBankId || undefined,
          expenseDate: new Date(expDate).toISOString(),
          amount: Number(expAmount),
          description: expDesc.trim(),
        }),
      });
      setExpAmount('');
      setExpDesc('');
    }, 'Expense claim submitted');
  }

  async function handleCreateCommission(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/commissions`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          salespersonUserId: commUserId,
          sourceRef: commRef.trim(),
          baseSalesAmount: Number(commSalesAmt),
          commissionRatePercent: Number(commRate),
          bankAccountId: commBankId || undefined,
        }),
      });
      setCommRef('');
      setCommSalesAmt('');
    }, 'Commission accrued/paid in GL');
  }

  async function handleCreateStatement(e: FormEvent) {
    e.preventDefault();
    if (!companyId) return;
    await runAction(async () => {
      await apiRequest(accessToken, `/tenants/${tenantId}/accounting/bank-statements`, {
        method: 'POST',
        body: JSON.stringify({
          companyId,
          bankAccountId: stmtBankId,
          statementDate: new Date(stmtDate).toISOString(),
          openingBalance: Number(stmtOpenBal),
          closingBalance: Number(stmtCloseBal),
          lines: [
            {
              lineDate: new Date(stmtDate).toISOString(),
              description: stmtLineDesc.trim(),
              amount: Number(stmtLineAmt),
            },
          ],
        }),
      });
      setStmtLineDesc('');
      setStmtLineAmt('');
    }, 'Bank statement imported');
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-3">
        {(
          [
            ['ar', `Accounts Receivable (${arInvoices.length})`, Receipt],
            ['ap', `Accounts Payable (${apBills.length})`, BadgeDollarSign],
            ['banking', `Banks & Payments (${payments.length})`, Landmark],
            ['expenses', `Expenses & Commissions (${expenses.length + commissions.length})`, Users],
            ['reconciliation', `Bank Reconciliation (${bankStatements.length})`, ArrowDownUp],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setView(id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              view === id
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Icon className="h-3.5 w-3.5" />
            <span>{label}</span>
          </button>
        ))}
      </div>

      {/* AR */}
      {view === 'ar' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateAr}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Create AR Invoice / Credit Note / Refund
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-6">
              <select
                required
                value={arPartyId}
                onChange={(e) => setArPartyId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2"
              >
                <option value="">Customer Party...</option>
                {parties
                  .filter((p) => p.partyType !== 'SUPPLIER')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
              </select>
              <select
                value={arDocType}
                onChange={(e) => setArDocType(e.target.value as typeof arDocType)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="INVOICE">INVOICE</option>
                <option value="CREDIT_NOTE">CREDIT_NOTE</option>
                <option value="REFUND">REFUND</option>
              </select>
              <input
                type="date"
                value={arDate}
                onChange={(e) => setArDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="text"
                maxLength={3}
                value={arCurrency}
                onChange={(e) => setArCurrency(e.target.value.toUpperCase())}
                placeholder="USD"
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs uppercase"
              />
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="Net Amount"
                value={arAmount}
                onChange={(e) => setArAmount(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={arTaxId}
                onChange={(e) => setArTaxId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">No Tax</option>
                {taxRates.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} ({tr.ratePercent}%)
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                step="0.01"
                placeholder="COGS (optional)"
                value={arCogs}
                onChange={(e) => setArCogs(e.target.value)}
                className="w-36 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white"
              >
                Post AR Document
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2">Doc #</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2 text-right">Open Balance</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {arInvoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-3 py-2 font-mono font-medium">{inv.invoiceNumber}</td>
                    <td className="px-3 py-2 text-slate-500">{inv.documentType}</td>
                    <td className="px-3 py-2">{inv.party?.name ?? '-'}</td>
                    <td className="px-3 py-2 text-right">{formatMoney(inv.totalAmount, inv.currency)}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatMoney(inv.balanceAmount, inv.currency)}
                    </td>
                    <td className="px-3 py-2">{inv.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* AP */}
      {view === 'ap' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateAp}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">
              Create AP Bill / Vendor Credit Note
            </h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-6">
              <select
                required
                value={apPartyId}
                onChange={(e) => setApPartyId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs sm:col-span-2"
              >
                <option value="">Supplier Party...</option>
                {parties
                  .filter((p) => p.partyType !== 'CUSTOMER')
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
              </select>
              <select
                value={apDocType}
                onChange={(e) => setApDocType(e.target.value as typeof apDocType)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="INVOICE">BILL</option>
                <option value="CREDIT_NOTE">CREDIT_NOTE</option>
                <option value="REFUND">REFUND</option>
              </select>
              <input
                type="date"
                value={apDate}
                onChange={(e) => setApDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="Net Amount"
                value={apAmount}
                onChange={(e) => setApAmount(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={apDebitAccId}
                onChange={(e) => setApDebitAccId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Default Posting Rule</option>
                {postableAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={apTaxId}
                onChange={(e) => setApTaxId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">No Input Tax</option>
                {taxRates.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} ({tr.ratePercent}%)
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white"
              >
                Post AP Bill
              </button>
            </div>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-5 overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2">Bill #</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Supplier</th>
                  <th className="px-3 py-2 text-right">Total</th>
                  <th className="px-3 py-2 text-right">Open Balance</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {apBills.map((bill) => (
                  <tr key={bill.id}>
                    <td className="px-3 py-2 font-mono font-medium">{bill.billNumber}</td>
                    <td className="px-3 py-2 text-slate-500">{bill.documentType}</td>
                    <td className="px-3 py-2">{bill.party?.name ?? '-'}</td>
                    <td className="px-3 py-2 text-right">
                      {formatMoney(bill.totalAmount, bill.currency)}
                    </td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatMoney(bill.balanceAmount, bill.currency)}
                    </td>
                    <td className="px-3 py-2">{bill.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bank Accounts & Payments */}
      {view === 'banking' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <form
              onSubmit={handleCreateBank}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-2"
            >
              <h3 className="text-sm font-semibold text-slate-900">Register Bank Account</h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  required
                  value={bankGlId}
                  onChange={(e) => setBankGlId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs col-span-2"
                >
                  <option value="">Linked Cash/Bank GL Account...</option>
                  {cashAccounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.code} · {a.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Code (BANK-01)"
                  value={bankCode}
                  onChange={(e) => setBankCode(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="text"
                  maxLength={3}
                  value={bankCurrency}
                  onChange={(e) => setBankCurrency(e.target.value.toUpperCase())}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs uppercase"
                />
                <input
                  type="text"
                  required
                  placeholder="Account Name"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="text"
                  required
                  placeholder="Bank Institution"
                  value={bankInstName}
                  onChange={(e) => setBankInstName(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Create Bank Account
              </button>
              <div className="pt-2 divide-y divide-slate-100 text-xs">
                {bankAccounts.map((ba) => (
                  <div key={ba.id} className="flex justify-between py-1.5">
                    <span>
                      {ba.code} · {ba.name} ({ba.bankName})
                    </span>
                    <span className="font-semibold">
                      Book {formatMoney(ba.bookBalance, ba.currency)}
                    </span>
                  </div>
                ))}
              </div>
            </form>

            <form
              onSubmit={handleCreatePayment}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-2"
            >
              <h3 className="text-sm font-semibold text-slate-900">
                Record Payment &amp; Auto-Allocate
              </h3>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={payType}
                  onChange={(e) => {
                    setPayType(e.target.value as typeof payType);
                    setPayTargetDocId('');
                  }}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="CUSTOMER_RECEIPT">CUSTOMER_RECEIPT</option>
                  <option value="SUPPLIER_PAYMENT">SUPPLIER_PAYMENT</option>
                  <option value="CUSTOMER_REFUND">CUSTOMER_REFUND</option>
                  <option value="SUPPLIER_REFUND">SUPPLIER_REFUND</option>
                </select>
                <select
                  required
                  value={payBankId}
                  onChange={(e) => setPayBankId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="">Bank Account...</option>
                  {bankAccounts.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} · {b.name}
                    </option>
                  ))}
                </select>
                <select
                  value={payPartyId}
                  onChange={(e) => setPayPartyId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="">Party (optional)</option>
                  {parties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} · {p.name}
                    </option>
                  ))}
                </select>
                <input
                  type="date"
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="text"
                  maxLength={3}
                  value={payCurrency}
                  onChange={(e) => setPayCurrency(e.target.value.toUpperCase())}
                  placeholder="USD"
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs uppercase"
                />
                <input
                  type="number"
                  step="0.000001"
                  placeholder="FX Rate (opt)"
                  value={payExRate}
                  onChange={(e) => setPayExRate(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <input
                  type="number"
                  required
                  min="0.01"
                  step="0.01"
                  placeholder="Amount"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                />
                <select
                  value={payTargetDocId}
                  onChange={(e) => setPayTargetDocId(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
                >
                  <option value="">Allocate Invoice / Bill (opt)</option>
                  {(payType === 'CUSTOMER_RECEIPT' || payType === 'CUSTOMER_REFUND'
                    ? arInvoices.filter((i) => Number(i.balanceAmount) > 0)
                    : apBills.filter((b) => Number(b.balanceAmount) > 0)
                  ).map((doc) => (
                    <option key={doc.id} value={doc.id}>
                      {'invoiceNumber' in doc ? doc.invoiceNumber : doc.billNumber} (Bal{' '}
                      {doc.balanceAmount} {doc.currency})
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={busy}
                className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Post Payment
              </button>
            </form>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 overflow-x-auto">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">Posted Payments</h3>
            <table className="min-w-full divide-y divide-slate-200 text-xs">
              <thead className="bg-slate-50 text-left text-slate-500">
                <tr>
                  <th className="px-3 py-2">Payment #</th>
                  <th className="px-3 py-2">Type</th>
                  <th className="px-3 py-2">Party</th>
                  <th className="px-3 py-2">Bank</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2 text-right">Unallocated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {payments.map((pm) => (
                  <tr key={pm.id}>
                    <td className="px-3 py-2 font-mono">{pm.paymentNumber}</td>
                    <td className="px-3 py-2 text-slate-500">{pm.paymentType}</td>
                    <td className="px-3 py-2">{pm.party?.name ?? '-'}</td>
                    <td className="px-3 py-2">{pm.bankAccount?.name ?? '-'}</td>
                    <td className="px-3 py-2 text-right font-medium">
                      {formatMoney(pm.amount, pm.currency)}
                    </td>
                    <td className="px-3 py-2 text-right">
                      {formatMoney(pm.unallocatedAmount, pm.currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Expenses & Commissions */}
      {view === 'expenses' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">Expenses &amp; Approval Posting</h3>
            <form onSubmit={handleCreateExpense} className="grid grid-cols-2 gap-2">
              <select
                required
                value={expAccId}
                onChange={(e) => setExpAccId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs col-span-2"
              >
                <option value="">Expense GL Account...</option>
                {expenseAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.code} · {a.name}
                  </option>
                ))}
              </select>
              <select
                value={expBankId}
                onChange={(e) => setExpBankId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Credit Accrued AP (opt Bank)</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={expDate}
                onChange={(e) => setExpDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="Amount"
                value={expAmount}
                onChange={(e) => setExpAmount(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Description"
                value={expDesc}
                onChange={(e) => setExpDesc(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <button
                type="submit"
                disabled={busy}
                className="col-span-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Submit Expense Claim
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-xs">
              {expenses.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between py-2">
                  <div>
                    <span className="font-mono font-medium">{ex.expenseNumber}</span> ·{' '}
                    {ex.description}
                    <div className="text-[11px] text-slate-500">
                      {formatMoney(ex.totalAmount, ex.currency)} · {ex.status}
                    </div>
                  </div>
                  {ex.status !== 'POSTED' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            apiRequest(
                              accessToken,
                              `/tenants/${tenantId}/accounting/expenses/${ex.id}/approve-post`,
                              { method: 'POST', body: '{}' },
                            ),
                          `Expense ${ex.expenseNumber} approved and posted`,
                        )
                      }
                      className="rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                    >
                      Approve &amp; Post
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900">
              Salesperson Commissions (Accrual &amp; Payout)
            </h3>
            <form onSubmit={handleCreateCommission} className="grid grid-cols-2 gap-2">
              <select
                required
                value={commUserId}
                onChange={(e) => setCommUserId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs col-span-2"
              >
                <option value="">Salesperson Member...</option>
                {members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.user.displayName} ({m.user.email})
                  </option>
                ))}
              </select>
              <input
                type="text"
                required
                placeholder="Source Ref (e.g. INV-001)"
                value={commRef}
                onChange={(e) => setCommRef(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="Base Sales Amt"
                value={commSalesAmt}
                onChange={(e) => setCommSalesAmt(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                placeholder="Rate %"
                value={commRate}
                onChange={(e) => setCommRate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={commBankId}
                onChange={(e) => setCommBankId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Accrue Only (opt Payout Bank)</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    Pay via {b.code}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="col-span-2 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
              >
                Post Commission
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-xs">
              {commissions.map((cm) => (
                <div key={cm.id} className="flex justify-between py-2">
                  <div>
                    <span className="font-mono font-medium">{cm.commissionNumber}</span> ·{' '}
                    {cm.salesperson?.displayName ?? cm.sourceRef}
                    <div className="text-[11px] text-slate-500">
                      {cm.commissionRatePercent}% on {formatMoney(cm.baseSalesAmount, cm.currency)}
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="font-semibold">
                      {formatMoney(cm.commissionAmount, cm.currency)}
                    </span>
                    <div className="text-[11px] text-slate-500">{cm.status}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Bank Statement Import & Reconciliation */}
      {view === 'reconciliation' && (
        <div className="space-y-4">
          <form
            onSubmit={handleCreateStatement}
            className="rounded-xl border border-slate-200 bg-white p-5 space-y-3"
          >
            <h3 className="text-sm font-semibold text-slate-900">Import Bank Statement Line</h3>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-6">
              <select
                required
                value={stmtBankId}
                onChange={(e) => setStmtBankId(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                <option value="">Bank Account...</option>
                {bankAccounts.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} · {b.name}
                  </option>
                ))}
              </select>
              <input
                type="date"
                value={stmtDate}
                onChange={(e) => setStmtDate(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Opening Bal"
                value={stmtOpenBal}
                onChange={(e) => setStmtOpenBal(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                step="0.01"
                placeholder="Closing Bal"
                value={stmtCloseBal}
                onChange={(e) => setStmtCloseBal(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="text"
                required
                placeholder="Line Description"
                value={stmtLineDesc}
                onChange={(e) => setStmtLineDesc(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <input
                type="number"
                required
                step="0.01"
                placeholder="Line +/- Amt"
                value={stmtLineAmt}
                onChange={(e) => setStmtLineAmt(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-medium text-white"
            >
              Import Statement
            </button>
          </form>

          {bankStatements.map((stmt) => (
            <div key={stmt.id} className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs">
                  <span className="font-mono font-semibold text-slate-900">
                    {stmt.statementNumber}
                  </span>
                  <span className="ml-2 text-slate-600">{stmt.bankAccount?.name}</span>
                  <span className="ml-2 text-slate-400">
                    Open {stmt.openingBalance} -&gt; Close {stmt.closingBalance}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium">
                    {stmt.status}
                  </span>
                  {stmt.status === 'OPEN' && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        runAction(
                          () =>
                            apiRequest(
                              accessToken,
                              `/tenants/${tenantId}/accounting/bank-statements/${stmt.id}/complete`,
                              { method: 'POST', body: '{}' },
                            ),
                          `Reconciled ${stmt.statementNumber}`,
                        )
                      }
                      className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 text-[11px] font-medium text-white"
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      Finalize Reconciliation
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                {stmt.lines.map((line) => (
                  <div
                    key={line.id}
                    className="flex flex-wrap items-center justify-between gap-2 py-2"
                  >
                    <div>
                      <span className="font-medium text-slate-900">{line.description}</span>
                      <span className="ml-2 font-mono text-slate-700">{line.amount}</span>
                      <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px]">
                        {line.status}
                      </span>
                    </div>
                    {line.status === 'UNMATCHED' && stmt.status === 'OPEN' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <select
                          value={matchPaymentByLine[line.id] ?? ''}
                          onChange={(e) =>
                            setMatchPaymentByLine((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                        >
                          <option value="">Match Payment...</option>
                          {payments.map((pm) => (
                            <option key={pm.id} value={pm.id}>
                              {pm.paymentNumber} ({pm.baseAmount} {baseCurrency})
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !matchPaymentByLine[line.id]}
                          onClick={() =>
                            runAction(
                              () =>
                                apiRequest(
                                  accessToken,
                                  `/tenants/${tenantId}/accounting/bank-statements/${stmt.id}/match`,
                                  {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      statementLineId: line.id,
                                      paymentId: matchPaymentByLine[line.id],
                                    }),
                                  },
                                ),
                              'Statement line matched to payment',
                            )
                          }
                          className="rounded bg-slate-900 px-2 py-1 text-[11px] text-white disabled:opacity-50"
                        >
                          Match
                        </button>
                        <select
                          value={matchAdjAccByLine[line.id] ?? ''}
                          onChange={(e) =>
                            setMatchAdjAccByLine((prev) => ({
                              ...prev,
                              [line.id]: e.target.value,
                            }))
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-[11px]"
                        >
                          <option value="">Or Bank Fee / Interest Acc...</option>
                          {postableAccounts.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.code} · {a.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          disabled={busy || !matchAdjAccByLine[line.id]}
                          onClick={() =>
                            runAction(
                              () =>
                                apiRequest(
                                  accessToken,
                                  `/tenants/${tenantId}/accounting/bank-statements/${stmt.id}/match`,
                                  {
                                    method: 'POST',
                                    body: JSON.stringify({
                                      statementLineId: line.id,
                                      adjustmentAccountId: matchAdjAccByLine[line.id],
                                    }),
                                  },
                                ),
                              'Bank fee adjustment posted to GL',
                            )
                          }
                          className="rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50 disabled:opacity-50"
                        >
                          Post Adj
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
