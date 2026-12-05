'use client';

import { useState } from 'react';
import {
  CreditCard,
  FileSpreadsheet,
  Printer,
  RotateCcw,
  Undo2,
  Wallet,
} from 'lucide-react';
import { apiRequest, CrmParty } from '@/lib/crm-client';
import { BankAccountRecord, formatMoney, todayDateInput } from '@/lib/accounting-client';
import { ProductRecord, WarehouseRecord } from '@/lib/operations-client';
import {
  SalesCreditNoteRecord,
  SalesInvoiceRecord,
  SalesOrderRecord,
  SalesPagedCollection,
  SalesPaginationMap,
  SalesPaymentRecord,
  SalesRefundRequestRecord,
  SalesReturnRecord,
} from '@/lib/sales-client';
import { PaginationControls } from './pagination-controls';

interface Props {
  accessToken: string;
  tenantId: string;
  companyId: string;
  currency: string;
  parties: CrmParty[];
  products: ProductRecord[];
  warehouses: WarehouseRecord[];
  bankAccounts: BankAccountRecord[];
  orders: SalesOrderRecord[];
  invoices: SalesInvoiceRecord[];
  payments: SalesPaymentRecord[];
  creditNotes: SalesCreditNoteRecord[];
  refunds: SalesRefundRequestRecord[];
  returns: SalesReturnRecord[];
  pagination?: Partial<SalesPaginationMap>;
  onPageChange?: (collection: SalesPagedCollection, page: number) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, kind?: 'ok' | 'err') => void;
  onPrintDocument: (kind: 'invoice' | 'receipt', id: string) => Promise<void>;
}

const INVOICE_BADGE: Record<SalesInvoiceRecord['status'], string> = {
  ISSUED: 'bg-indigo-100 text-indigo-800',
  PARTIALLY_PAID: 'bg-amber-100 text-amber-800',
  PAID: 'bg-emerald-100 text-emerald-800',
  OVERDUE: 'bg-rose-100 text-rose-800',
  VOIDED: 'bg-slate-200 text-slate-500',
};

export function SalesBillingTab({
  accessToken,
  tenantId,
  companyId,
  currency,
  parties,
  products,
  warehouses,
  bankAccounts,
  orders,
  invoices,
  payments,
  creditNotes,
  refunds,
  returns,
  pagination,
  onPageChange,
  onRefresh,
  onNotify,
  onPrintDocument,
}: Props) {
  const customers = parties.filter((p) => p.partyType === 'CUSTOMER' || p.partyType === 'BOTH');
  const [busy, setBusy] = useState(false);

  // Invoice Generator
  const [invOrderId, setInvOrderId] = useState('');
  const [invCustomerId, setInvCustomerId] = useState('');
  const [invProductId, setInvProductId] = useState('');
  const [invQty, setInvQty] = useState('1');
  const [invDueDate, setInvDueDate] = useState(todayDateInput);

  // Payment Collector
  const [payCustomerId, setPayCustomerId] = useState('');
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payBankAccountId, setPayBankAccountId] = useState('');
  const [payMethod, setPayMethod] = useState('BANK_TRANSFER');
  const [payAmount, setPayAmount] = useState('100');
  const [payRef, setPayRef] = useState('');

  // Credit Note Form
  const [cnCustomerId, setCnCustomerId] = useState('');
  const [cnInvoiceId, setCnInvoiceId] = useState('');
  const [cnProductId, setCnProductId] = useState('');
  const [cnQty, setCnQty] = useState('1');
  const [cnPrice, setCnPrice] = useState('50');
  const [cnReason, setCnReason] = useState('');

  // Refund Form
  const [refCustomerId, setRefCustomerId] = useState('');
  const [refInvoiceId, setRefInvoiceId] = useState('');
  const [refBankId, setRefBankId] = useState('');
  const [refAmount, setRefAmount] = useState('50');
  const [refReason, setRefReason] = useState('');

  // Return Form
  const [retOrderId, setRetOrderId] = useState('');
  const [retOrderItemId, setRetOrderItemId] = useState('');
  const [retInvoiceId, setRetInvoiceId] = useState('');
  const [retWarehouseId, setRetWarehouseId] = useState('');
  const [retQty, setRetQty] = useState('1');
  const [retReason, setRetReason] = useState('');
  const [retReceiveNow, setRetReceiveNow] = useState(true);
  const [retCreditNote, setRetCreditNote] = useState(true);

  const selectedReturnOrder = orders.find((o) => o.id === retOrderId);

  async function runAction(path: string, body: unknown, msg: string) {
    setBusy(true);
    try {
      await apiRequest(accessToken, path, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      onNotify(msg);
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Operation failed', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleGenerateInvoice(e: React.FormEvent) {
    e.preventDefault();
    if (invOrderId) {
      await runAction(
        `/tenants/${tenantId}/sales/invoices`,
        {
          salesOrderId: invOrderId,
          dueDate: invDueDate,
          autoCalculateCommission: true,
        },
        'Sales invoice generated from order & posted to GL.',
      );
      return;
    }

    const effectiveCust = invCustomerId || customers[0]?.id || '';
    const effectiveProd = invProductId || products[0]?.id || '';
    if (!companyId || !effectiveCust || !effectiveProd) {
      onNotify('Select an order, or select both Customer and Product for a standalone invoice.', 'err');
      return;
    }

    const prod = products.find((p) => p.id === effectiveProd);
    await runAction(
      `/tenants/${tenantId}/sales/invoices`,
      {
        companyId,
        customerId: effectiveCust,
        dueDate: invDueDate,
        currency,
        lines: [
          {
            productId: effectiveProd,
            taxRateId: prod?.taxRateId || undefined,
            quantity: Number(invQty),
          },
        ],
      },
      'Standalone sales invoice issued & posted to GL.',
    );
  }

  async function handleRecordPayment(e: React.FormEvent) {
    e.preventDefault();
    const selectedInv = invoices.find((inv) => inv.id === payInvoiceId);
    const effectiveCust = selectedInv?.customerId || payCustomerId || customers[0]?.id || '';
    if (!companyId || !effectiveCust) {
      onNotify('Select a customer or open invoice.', 'err');
      return;
    }
    const amt = Number(payAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onNotify('Enter a positive payment amount.', 'err');
      return;
    }

    await runAction(
      `/tenants/${tenantId}/sales/payments`,
      {
        companyId,
        customerId: effectiveCust,
        bankAccountId: payBankAccountId || bankAccounts[0]?.id || undefined,
        paymentMethod: payMethod,
        amount: amt,
        currency,
        referenceNumber: payRef || undefined,
        allocations: selectedInv
          ? [
              {
                salesInvoiceId: selectedInv.id,
                allocatedAmount: Math.min(amt, Number(selectedInv.balanceAmount)),
              },
            ]
          : undefined,
      },
      'Customer payment recorded, allocated & synced with Accounting.',
    );
    setPayRef('');
  }

  async function handleIssueCreditNote(e: React.FormEvent) {
    e.preventDefault();
    const targetInv = invoices.find((i) => i.id === cnInvoiceId);
    const effectiveCust = targetInv?.customerId || cnCustomerId || customers[0]?.id || '';
    const effectiveProd = cnProductId || targetInv?.items[0]?.productId || products[0]?.id || '';
    if (!companyId || !effectiveCust || !effectiveProd) {
      onNotify('Select customer & product.', 'err');
      return;
    }
    await runAction(
      `/tenants/${tenantId}/sales/credit-notes`,
      {
        companyId,
        customerId: effectiveCust,
        salesInvoiceId: targetInv?.id || undefined,
        reason: cnReason || 'Commercial adjustment / credit note',
        currency,
        lines: [
          {
            productId: effectiveProd,
            quantity: Number(cnQty),
            unitPrice: Number(cnPrice),
          },
        ],
      },
      'Credit note issued & AR/Revenue/Tax reversal posted to GL.',
    );
    setCnReason('');
  }

  async function handleCreateRefund(e: React.FormEvent) {
    e.preventDefault();
    const targetInv = invoices.find((i) => i.id === refInvoiceId);
    const effectiveCust = targetInv?.customerId || refCustomerId || customers[0]?.id || '';
    if (!companyId || !effectiveCust) {
      onNotify('Select a customer for refund request.', 'err');
      return;
    }
    await runAction(
      `/tenants/${tenantId}/sales/refund-requests`,
      {
        companyId,
        customerId: effectiveCust,
        salesInvoiceId: targetInv?.id || undefined,
        bankAccountId: refBankId || bankAccounts[0]?.id || undefined,
        amount: Number(refAmount),
        currency,
        reason: refReason || 'Customer refund request',
      },
      'Refund request submitted.',
    );
    setRefReason('');
  }

  async function handleCreateReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedReturnOrder) {
      onNotify('Select a sales order to return.', 'err');
      return;
    }
    const effectiveItemId = retOrderItemId || selectedReturnOrder.items[0]?.id || '';
    if (!effectiveItemId) {
      onNotify('Selected order has no line items.', 'err');
      return;
    }
    await runAction(
      `/tenants/${tenantId}/sales/returns`,
      {
        salesOrderId: selectedReturnOrder.id,
        salesInvoiceId: retInvoiceId || undefined,
        warehouseId:
          retWarehouseId ||
          selectedReturnOrder.warehouseId ||
          warehouses[0]?.id ||
          undefined,
        reason: retReason || 'Customer return',
        receiveImmediately: retReceiveNow,
        issueCreditNote: retReceiveNow && retCreditNote,
        items: [
          {
            salesOrderItemId: effectiveItemId,
            quantity: Number(retQty),
            restockable: true,
          },
        ],
      },
      retReceiveNow
        ? 'Sales return received, inventory restocked & GL reversed.'
        : 'Sales return request recorded.',
    );
    setRetReason('');
  }

  return (
    <div className="space-y-6">
      {/* Invoices & Payments Creation Grid */}
      <div className="grid gap-6 lg:grid-cols-2">
        {/* Generate Sales Invoice */}
        <form
          onSubmit={handleGenerateInvoice}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs"
        >
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <FileSpreadsheet className="h-4 w-4 text-teal-700" />
            <span>Generate Sales Invoice (Auto GL &amp; AR Posting)</span>
          </h4>
          <select
            value={invOrderId}
            onChange={(e) => setInvOrderId(e.target.value)}
            className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
          >
            <option value="">-- From Confirmed / Delivered Order (or fill standalone below) --</option>
            {orders
              .filter((o) => o.status !== 'DRAFT' && o.status !== 'CANCELLED')
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} · {o.customer?.name} ({formatMoney(o.totalAmount, o.currency)})
                </option>
              ))}
          </select>

          {!invOrderId && (
            <div className="grid gap-2 sm:grid-cols-3">
              <select
                value={invCustomerId || customers[0]?.id || ''}
                onChange={(e) => setInvCustomerId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={invProductId || products[0]?.id || ''}
                onChange={(e) => setInvProductId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku} · {p.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0.001"
                step="0.001"
                value={invQty}
                onChange={(e) => setInvQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
          )}

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-1.5 text-slate-600">
              <span>Due Date</span>
              <input
                type="date"
                value={invDueDate}
                onChange={(e) => setInvDueDate(e.target.value)}
                className="rounded border border-slate-300 px-2 py-1"
              />
            </label>
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-teal-700 px-3 py-1.5 font-medium text-white hover:bg-teal-800 disabled:opacity-50"
            >
              Issue &amp; Post Invoice
            </button>
          </div>
        </form>

        {/* Record Partial Payment & Allocation */}
        <form
          onSubmit={handleRecordPayment}
          className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-xs"
        >
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Wallet className="h-4 w-4 text-emerald-700" />
            <span>Record Partial Payment &amp; Invoice Allocation</span>
          </h4>
          <div className="grid gap-2 sm:grid-cols-2">
            <select
              value={payInvoiceId}
              onChange={(e) => {
                setPayInvoiceId(e.target.value);
                const match = invoices.find((i) => i.id === e.target.value);
                if (match) {
                  setPayCustomerId(match.customerId);
                  setPayAmount(String(match.balanceAmount));
                }
              }}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
            >
              <option value="">On-Account Payment (select open invoice to auto-allocate)...</option>
              {invoices
                .filter((i) => Number(i.balanceAmount) > 0 && i.status !== 'VOIDED')
                .map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNumber} · {i.customer?.name} · Due{' '}
                    {formatMoney(i.balanceAmount, i.currency)}
                  </option>
                ))}
            </select>
            <select
              value={payCustomerId || customers[0]?.id || ''}
              onChange={(e) => setPayCustomerId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={payBankAccountId || bankAccounts[0]?.id || ''}
              onChange={(e) => setPayBankAccountId(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="">Default Cash/Bank</option>
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
            <select
              value={payMethod}
              onChange={(e) => setPayMethod(e.target.value)}
              className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CASH">Cash</option>
              <option value="CARD">Card</option>
              <option value="CHEQUE">Cheque</option>
            </select>
            <input
              required
              type="number"
              min="0.01"
              step="0.01"
              placeholder="Amount"
              value={payAmount}
              onChange={(e) => setPayAmount(e.target.value)}
              className="rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
          </div>
          <div className="flex items-center justify-between gap-2">
            <input
              placeholder="Reference / cheque #"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 font-mono"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg bg-emerald-700 px-3 py-1.5 font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
            >
              Record Receipt &amp; Allocate
            </button>
          </div>
        </form>
      </div>

      {/* Invoices Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="text-sm font-semibold text-slate-900">
          Sales Invoices &amp; Accounting Journals ({invoices.length})
        </h4>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Invoice #</th>
                <th className="px-3 py-2">Customer &amp; SO</th>
                <th className="px-3 py-2">GL / AR Sync</th>
                <th className="px-3 py-2">Status</th>
                <th className="px-3 py-2 text-right">Total</th>
                <th className="px-3 py-2 text-right">Balance Due</th>
                <th className="px-3 py-2 text-right">Print</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {invoices.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-center text-slate-500">
                    No sales invoices generated yet.
                  </td>
                </tr>
              ) : (
                invoices.map((inv) => (
                  <tr key={inv.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">
                      {inv.invoiceNumber}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-medium text-slate-900">{inv.customer?.name}</div>
                      <div className="text-[11px] text-slate-500">
                        {inv.salesOrder?.orderNumber ?? 'Direct'} · Due {inv.dueDate.slice(0, 10)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                      {inv.journalEntry ? `${inv.journalEntry.entryNumber}` : 'Pending GL'}
                      {inv.arInvoice ? ` / ${inv.arInvoice.invoiceNumber}` : ''}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${INVOICE_BADGE[inv.status]}`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono">
                      {formatMoney(inv.totalAmount, inv.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono font-semibold text-rose-700">
                      {formatMoney(inv.balanceAmount, inv.currency)}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() => onPrintDocument('invoice', inv.id)}
                        className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50"
                      >
                        <Printer className="h-3 w-3" />
                        <span>Print Invoice</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          label="Invoices"
          pagination={pagination?.invoices}
          onPageChange={onPageChange ? (p) => onPageChange('invoices', p) : undefined}
        />
      </div>

      {/* Customer Receipts Table */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
          <CreditCard className="h-4 w-4 text-emerald-700" />
          <span>Customer Receipts &amp; Payment Allocations ({payments.length})</span>
        </h4>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-3 py-2">Receipt #</th>
                <th className="px-3 py-2">Customer &amp; Bank</th>
                <th className="px-3 py-2">Allocations</th>
                <th className="px-3 py-2 text-right">Amount</th>
                <th className="px-3 py-2 text-right">Unallocated</th>
                <th className="px-3 py-2 text-right">Receipt</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-3 py-4 text-center text-slate-500">
                    No customer receipts collected yet.
                  </td>
                </tr>
              ) : (
                payments.map((pay) => {
                  const firstOpenInv = invoices.find(
                    (i) => i.customerId === pay.customerId && Number(i.balanceAmount) > 0,
                  );
                  return (
                    <tr key={pay.id}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-slate-900">
                        {pay.receiptNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{pay.customer?.name}</div>
                        <div className="text-[11px] text-slate-500">
                          {pay.paymentMethod} · {pay.bankAccount?.name ?? 'Default Bank'}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-slate-600">
                        {pay.allocations.length === 0
                          ? 'On-account'
                          : pay.allocations
                              .map(
                                (a) =>
                                  `${a.salesInvoice?.invoiceNumber ?? 'INV'} (${Number(a.allocatedAmount).toFixed(2)})`,
                              )
                              .join(', ')}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-semibold">
                        {formatMoney(pay.amount, pay.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-amber-700">
                        {formatMoney(pay.unallocatedAmount, pay.currency)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex gap-1.5">
                          {Number(pay.unallocatedAmount) > 0 && firstOpenInv && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                runAction(
                                  `/tenants/${tenantId}/sales/payments/${pay.id}/allocate`,
                                  {
                                    allocations: [
                                      {
                                        salesInvoiceId: firstOpenInv.id,
                                        allocatedAmount: Math.min(
                                          Number(pay.unallocatedAmount),
                                          Number(firstOpenInv.balanceAmount),
                                        ),
                                      },
                                    ],
                                  },
                                  `Allocated receipt to ${firstOpenInv.invoiceNumber}.`,
                                )
                              }
                              className="rounded border border-emerald-300 bg-emerald-50 px-2 py-1 text-[11px] font-medium text-emerald-800"
                            >
                              Apply to {firstOpenInv.invoiceNumber}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onPrintDocument('receipt', pay.id)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2 py-1 text-[11px] hover:bg-slate-50"
                          >
                            <Printer className="h-3 w-3" />
                            <span>Receipt</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationControls
          label="Receipts"
          pagination={pagination?.payments}
          onPageChange={onPageChange ? (p) => onPageChange('payments', p) : undefined}
        />
      </div>

      {/* Credit Notes, Refund Requests & Sales Returns */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Credit Notes */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Undo2 className="h-4 w-4 text-amber-700" />
            <span>Credit Notes ({creditNotes.length})</span>
          </h4>
          <form onSubmit={handleIssueCreditNote} className="space-y-2">
            <select
              value={cnInvoiceId}
              onChange={(e) => setCnInvoiceId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="">Standalone or pick Invoice...</option>
              {invoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber} · {i.customer?.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={cnCustomerId || customers[0]?.id || ''}
                onChange={(e) => setCnCustomerId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={cnProductId || products[0]?.id || ''}
                onChange={(e) => setCnProductId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.sku}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                min="0.001"
                step="0.001"
                placeholder="Qty"
                value={cnQty}
                onChange={(e) => setCnQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
              />
              <input
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Credit price"
                value={cnPrice}
                onChange={(e) => setCnPrice(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <input
              required
              placeholder="Credit note reason"
              value={cnReason}
              onChange={(e) => setCnReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-amber-600 px-3 py-1.5 font-medium text-white hover:bg-amber-700"
            >
              Issue Credit Note &amp; Reverse GL
            </button>
          </form>

          <div className="max-h-40 space-y-1.5 overflow-y-auto pt-2 border-t border-slate-100">
            {creditNotes.map((c) => (
              <div key={c.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5">
                <div>
                  <span className="font-mono font-semibold">{c.creditNoteNumber}</span>
                  <span className="ml-1.5 text-slate-600">{c.customer?.name}</span>
                </div>
                <span className="font-mono font-semibold text-amber-800">
                  {formatMoney(c.totalAmount, c.currency)}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Refund Requests */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <Wallet className="h-4 w-4 text-rose-700" />
            <span>Refund Requests ({refunds.length})</span>
          </h4>
          <form onSubmit={handleCreateRefund} className="space-y-2">
            <select
              value={refInvoiceId}
              onChange={(e) => setRefInvoiceId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="">Link to Invoice (optional)...</option>
              {invoices.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.invoiceNumber} · {i.customer?.name}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={refCustomerId || customers[0]?.id || ''}
                onChange={(e) => setRefCustomerId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min="0.01"
                step="0.01"
                placeholder="Refund amount"
                value={refAmount}
                onChange={(e) => setRefAmount(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <select
              value={refBankId || bankAccounts[0]?.id || ''}
              onChange={(e) => setRefBankId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="">Disburse from Bank...</option>
              {bankAccounts.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} · {b.name}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Refund reason"
              value={refReason}
              onChange={(e) => setRefReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-rose-700 px-3 py-1.5 font-medium text-white hover:bg-rose-800"
            >
              Submit Refund Request
            </button>
          </form>

          <div className="max-h-40 space-y-1.5 overflow-y-auto pt-2 border-t border-slate-100">
            {refunds.map((rf) => (
              <div key={rf.id} className="rounded bg-slate-50 p-2 space-y-1">
                <div className="flex justify-between">
                  <span className="font-mono font-semibold">{rf.refundNumber}</span>
                  <span className="font-mono font-semibold">
                    {formatMoney(rf.amount, rf.currency)} · {rf.status}
                  </span>
                </div>
                <div className="flex justify-end gap-1">
                  {rf.status === 'PENDING' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            `/tenants/${tenantId}/sales/refund-requests/${rf.id}/approve`,
                            {},
                            'Refund approved.',
                          )
                        }
                        className="rounded bg-emerald-700 px-2 py-0.5 text-[11px] text-white"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            `/tenants/${tenantId}/sales/refund-requests/${rf.id}/reject`,
                            { reason: 'Rejected after review' },
                            'Refund rejected.',
                          )
                        }
                        className="rounded border border-rose-300 px-2 py-0.5 text-[11px] text-rose-700"
                      >
                        Reject
                      </button>
                    </>
                  )}
                  {rf.status === 'APPROVED' && (
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          `/tenants/${tenantId}/sales/refund-requests/${rf.id}/process`,
                          { bankAccountId: rf.bankAccountId || bankAccounts[0]?.id },
                          'Refund processed & outbound GL journal posted.',
                        )
                      }
                      className="rounded bg-slate-900 px-2 py-0.5 text-[11px] text-white"
                    >
                      Disburse &amp; Post GL
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Sales Returns */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3 text-xs">
          <h4 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <RotateCcw className="h-4 w-4 text-teal-700" />
            <span>Sales Returns &amp; Restock ({returns.length})</span>
          </h4>
          <form onSubmit={handleCreateReturn} className="space-y-2">
            <select
              value={retOrderId}
              onChange={(e) => {
                setRetOrderId(e.target.value);
                setRetOrderItemId('');
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5"
            >
              <option value="">Select Delivered / Confirmed Order...</option>
              {orders
                .filter((o) => o.status !== 'DRAFT' && o.status !== 'CANCELLED')
                .map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.orderNumber} · {o.customer?.name}
                  </option>
                ))}
            </select>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={retOrderItemId || selectedReturnOrder?.items[0]?.id || ''}
                onChange={(e) => setRetOrderItemId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Select Order Item...</option>
                {(selectedReturnOrder?.items ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.product?.sku ?? item.description} (Ord {Number(item.orderedQuantity)})
                  </option>
                ))}
              </select>
              <input
                required
                type="number"
                min="0.001"
                step="0.001"
                placeholder="Return qty"
                value={retQty}
                onChange={(e) => setRetQty(e.target.value)}
                className="rounded-lg border border-slate-300 px-2 py-1.5 font-mono"
              />
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <select
                value={retInvoiceId}
                onChange={(e) => setRetInvoiceId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Linked Invoice (opt)</option>
                {invoices.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.invoiceNumber}
                  </option>
                ))}
              </select>
              <select
                value={retWarehouseId}
                onChange={(e) => setRetWarehouseId(e.target.value)}
                className="rounded-lg border border-slate-300 bg-white px-2 py-1.5"
              >
                <option value="">Restock Warehouse</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code}
                  </option>
                ))}
              </select>
            </div>
            <input
              required
              placeholder="Return reason"
              value={retReason}
              onChange={(e) => setRetReason(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-700">
              <label className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={retReceiveNow}
                  onChange={(e) => setRetReceiveNow(e.target.checked)}
                />
                <span>Receive &amp; Restock</span>
              </label>
              <label className="inline-flex items-center gap-1">
                <input
                  type="checkbox"
                  checked={retCreditNote}
                  onChange={(e) => setRetCreditNote(e.target.checked)}
                />
                <span>Auto Credit Note</span>
              </label>
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full rounded-lg bg-slate-900 px-3 py-1.5 font-medium text-white hover:bg-slate-800"
            >
              Record Sales Return
            </button>
          </form>

          <div className="max-h-36 space-y-1.5 overflow-y-auto pt-2 border-t border-slate-100">
            {returns.map((sr) => (
              <div key={sr.id} className="flex items-center justify-between rounded bg-slate-50 p-2">
                <div>
                  <span className="font-mono font-semibold">{sr.returnNumber}</span>
                  <span className="ml-1.5 text-slate-600">{sr.status}</span>
                </div>
                {sr.status === 'REQUESTED' && (
                  <button
                    type="button"
                    onClick={() =>
                      runAction(
                        `/tenants/${tenantId}/sales/returns/${sr.id}/receive`,
                        { issueCreditNote: true },
                        'Return received & restocked.',
                      )
                    }
                    className="rounded bg-teal-700 px-2 py-0.5 text-[11px] text-white"
                  >
                    Receive &amp; Restock
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
