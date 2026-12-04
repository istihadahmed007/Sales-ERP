'use client';

import { Printer, X } from 'lucide-react';
import { formatMoney } from '@/lib/accounting-client';
import { PrintableSalesDocument } from '@/lib/sales-client';

interface Props {
  document: PrintableSalesDocument | null;
  onClose: () => void;
}

function formatDocDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return iso.slice(0, 10);
}

export function SalesPrintPreviewModal({ document: doc, onClose }: Props) {
  if (!doc) return null;

  const isQuotation = doc.documentType === 'QUOTATION';
  const isInvoice = doc.documentType === 'INVOICE';
  const isReceipt = doc.documentType === 'CUSTOMER_RECEIPT';

  const company = isQuotation
    ? doc.quotation.company
    : isInvoice
      ? doc.invoice.company
      : doc.receipt.company;
  const branch = isQuotation
    ? doc.quotation.branch
    : isInvoice
      ? doc.invoice.branch
      : doc.receipt.branch;
  const customer = isQuotation
    ? doc.quotation.customer
    : isInvoice
      ? doc.invoice.customer
      : doc.receipt.customer;

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/60 p-4 sm:p-8 print:static print:bg-white print:p-0">
      <div className="w-full max-w-4xl rounded-xl border border-slate-200 bg-white shadow-2xl print:max-w-none print:border-0 print:shadow-none">
        <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-5 py-3 print:hidden">
          <div className="text-sm font-semibold text-slate-800">
            Print Preview ·{' '}
            {isQuotation
              ? `Sales Quotation ${doc.quotation.quotationNumber}`
              : isInvoice
                ? `Tax Invoice ${doc.invoice.invoiceNumber}`
                : `Customer Receipt ${doc.receipt.receiptNumber}`}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print / Save PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <X className="h-3.5 w-3.5" />
              <span>Close</span>
            </button>
          </div>
        </div>

        <div id="sales-printable-sheet" className="p-8 text-slate-900 sm:p-10">
          {/* Header Banner */}
          <div className="flex flex-wrap items-start justify-between gap-6 border-b-2 border-slate-900 pb-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-teal-700">
                SalesFlow ERP · Official Commercial Document
              </p>
              <h1 className="mt-1 text-2xl font-bold text-slate-900">
                {company.legalName || company.displayName}
              </h1>
              <div className="mt-1 space-y-0.5 text-xs text-slate-600">
                <p>
                  Company Code: <span className="font-mono">{company.code}</span> · Country:{' '}
                  {company.countryCode} · Base Currency: {company.baseCurrency}
                </p>
                {branch && (
                  <p>
                    Branch: {branch.name} ({branch.code})
                  </p>
                )}
                {company.taxId && <p>Tax / VAT Registration: {company.taxId}</p>}
                {(company.email || company.phone) && (
                  <p>{[company.email, company.phone].filter(Boolean).join(' · ')}</p>
                )}
              </div>
            </div>

            <div className="text-right">
              <div className="inline-block rounded-md bg-slate-900 px-3 py-1 text-xs font-bold uppercase tracking-wider text-white">
                {isQuotation
                  ? 'SALES QUOTATION'
                  : isInvoice
                    ? 'TAX INVOICE'
                    : 'PAYMENT RECEIPT'}
              </div>
              <p className="mt-2 font-mono text-lg font-bold text-slate-900">
                {isQuotation
                  ? `${doc.quotation.quotationNumber} (Rev ${doc.quotation.revisionNumber})`
                  : isInvoice
                    ? doc.invoice.invoiceNumber
                    : doc.receipt.receiptNumber}
              </p>
              <p className="text-xs text-slate-600">
                Date:{' '}
                {isQuotation
                  ? formatDocDate(doc.quotation.issueDate)
                  : isInvoice
                    ? formatDocDate(doc.invoice.issueDate)
                    : formatDocDate(doc.receipt.paymentDate)}
              </p>
              {isQuotation && (
                <p className="text-xs text-slate-600">
                  Valid Until: {formatDocDate(doc.quotation.validUntil)} · Status:{' '}
                  <span className="font-semibold">{doc.quotation.status}</span>
                </p>
              )}
              {isInvoice && (
                <p className="text-xs text-slate-600">
                  Due Date: {formatDocDate(doc.invoice.dueDate)} · Status:{' '}
                  <span className="font-semibold">{doc.invoice.status}</span>
                </p>
              )}
              {isReceipt && (
                <p className="text-xs text-slate-600">
                  Method: <span className="font-semibold">{doc.receipt.paymentMethod}</span>
                </p>
              )}
            </div>
          </div>

          {/* Customer / Parties Grid */}
          <div className="mt-6 grid gap-6 rounded-lg border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-2">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                {isReceipt ? 'Received From' : isQuotation ? 'Prepared For' : 'Bill To'}
              </p>
              <p className="mt-1 text-sm font-bold text-slate-900">{customer.name}</p>
              {customer.legalName && customer.legalName !== customer.name && (
                <p className="text-xs text-slate-600">{customer.legalName}</p>
              )}
              <p className="text-xs text-slate-600">
                Customer Code: <span className="font-mono">{customer.code}</span>
              </p>
              {customer.taxId && <p className="text-xs text-slate-600">Tax ID: {customer.taxId}</p>}
              {(customer.email || customer.phone) && (
                <p className="text-xs text-slate-600">
                  {[customer.email, customer.phone].filter(Boolean).join(' · ')}
                </p>
              )}
              {(customer.city || customer.countryCode) && (
                <p className="text-xs text-slate-600">
                  {[customer.city, customer.countryCode].filter(Boolean).join(', ')}
                </p>
              )}
            </div>

            <div className="text-xs text-slate-700 sm:text-right">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Reference &amp; Settlement Metadata
              </p>
              {isQuotation && (
                <>
                  <p className="mt-1">
                    Salesperson: {doc.quotation.salesperson?.displayName ?? 'Unassigned'}
                  </p>
                  <p>
                    Currency: {doc.quotation.currency} (FX{' '}
                    {Number(doc.quotation.exchangeRate).toFixed(4)})
                  </p>
                </>
              )}
              {isInvoice && (
                <>
                  <p className="mt-1">
                    Sales Order: {doc.invoice.salesOrder?.orderNumber ?? 'Direct Invoice'}
                  </p>
                  {doc.invoice.journalEntry && (
                    <p>
                      GL Journal: <span className="font-mono">{doc.invoice.journalEntry.entryNumber}</span>{' '}
                      ({doc.invoice.journalEntry.status})
                    </p>
                  )}
                  {doc.invoice.arInvoice && (
                    <p>AR Subledger: {doc.invoice.arInvoice.invoiceNumber}</p>
                  )}
                  <p>
                    Currency: {doc.invoice.currency} (FX{' '}
                    {Number(doc.invoice.exchangeRate).toFixed(4)})
                  </p>
                </>
              )}
              {isReceipt && (
                <>
                  <p className="mt-1">
                    Bank / Cash Account:{' '}
                    {doc.receipt.bankAccount
                      ? `${doc.receipt.bankAccount.code} · ${doc.receipt.bankAccount.name}`
                      : 'Undeposited Funds'}
                  </p>
                  {doc.receipt.referenceNumber && (
                    <p>External Reference: {doc.receipt.referenceNumber}</p>
                  )}
                  {doc.receipt.accountingPayment && (
                    <p>Accounting Payment: {doc.receipt.accountingPayment.paymentNumber}</p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Line Items Table (Quotation or Invoice) */}
          {(isQuotation || isInvoice) && (
            <div className="mt-6 overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">#</th>
                    <th className="px-3 py-2.5 font-semibold">SKU &amp; Description</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Qty</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Unit Price</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Discount</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Tax</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Line Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {(isQuotation ? doc.quotation.items : doc.invoice.items).map((item) => {
                    const currency = isQuotation ? doc.quotation.currency : doc.invoice.currency;
                    return (
                      <tr key={item.id}>
                        <td className="px-3 py-2 font-mono text-slate-500">{item.lineNumber}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-900">{item.description}</div>
                          {item.product && (
                            <div className="font-mono text-[11px] text-slate-500">
                              SKU: {item.product.sku} ({item.product.unitOfMeasure})
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {Number(item.quantity).toFixed(2)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {formatMoney(item.unitPrice, currency)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">
                          {formatMoney(item.discountAmount, currency)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-600">
                          {formatMoney(item.taxAmount, currency)}
                          {item.taxRate ? ` (${Number(item.taxRate.ratePercent)}%)` : ''}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900">
                          {formatMoney(item.lineTotal, currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {/* Receipt Allocations Table */}
          {isReceipt && (
            <div className="mt-6 overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="bg-slate-900 text-white">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">Invoice Number</th>
                    <th className="px-3 py-2.5 font-semibold">Invoice Date</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Invoice Total</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Amount Applied</th>
                    <th className="px-3 py-2.5 text-right font-semibold">Remaining Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {doc.receipt.allocations.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                        On-account payment (no invoice allocations applied yet).
                      </td>
                    </tr>
                  ) : (
                    doc.receipt.allocations.map((alloc) => (
                      <tr key={alloc.id}>
                        <td className="px-3 py-2 font-mono font-medium">
                          {alloc.salesInvoice?.invoiceNumber ?? alloc.salesInvoiceId}
                        </td>
                        <td className="px-3 py-2 text-slate-600">
                          {formatDocDate(alloc.salesInvoice?.issueDate)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {alloc.salesInvoice
                            ? formatMoney(alloc.salesInvoice.totalAmount, doc.receipt.currency)
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-teal-800">
                          {formatMoney(alloc.allocatedAmount, doc.receipt.currency)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono">
                          {alloc.salesInvoice
                            ? formatMoney(alloc.salesInvoice.balanceAmount, doc.receipt.currency)
                            : '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* Totals Box */}
          <div className="mt-6 flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-md space-y-2 text-xs text-slate-600">
              {isQuotation && doc.quotation.termsAndConditions && (
                <div>
                  <p className="font-semibold text-slate-800">Terms &amp; Conditions</p>
                  <p className="whitespace-pre-line">{doc.quotation.termsAndConditions}</p>
                </div>
              )}
              {(() => {
                const notesText =
                  doc.documentType === 'QUOTATION'
                    ? doc.quotation.notes
                    : doc.documentType === 'CUSTOMER_RECEIPT'
                      ? doc.receipt.notes
                      : null;
                return notesText ? (
                  <div>
                    <p className="font-semibold text-slate-800">Notes</p>
                    <p>{notesText}</p>
                  </div>
                ) : null;
              })()}
              {isInvoice && doc.invoice.allocations && doc.invoice.allocations.length > 0 && (
                <div>
                  <p className="font-semibold text-slate-800">Applied Payments</p>
                  {doc.invoice.allocations.map((a) => (
                    <p key={a.id} className="font-mono">
                      {a.salesPayment?.receiptNumber ?? 'RCPT'}:{' '}
                      {formatMoney(a.allocatedAmount, doc.invoice.currency)} (
                      {formatDocDate(a.salesPayment?.paymentDate)})
                    </p>
                  ))}
                </div>
              )}
            </div>

            <div className="w-full max-w-xs rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs">
              {isQuotation && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal (Net)</span>
                    <span className="font-mono">
                      {formatMoney(doc.quotation.subtotal, doc.quotation.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Discount</span>
                    <span className="font-mono">
                      {formatMoney(doc.quotation.discountAmount, doc.quotation.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax</span>
                    <span className="font-mono">
                      {formatMoney(doc.quotation.taxAmount, doc.quotation.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
                    <span>Quoted Total</span>
                    <span className="font-mono">
                      {formatMoney(doc.quotation.totalAmount, doc.quotation.currency)}
                    </span>
                  </div>
                </div>
              )}

              {isInvoice && (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-slate-600">
                    <span>Subtotal (Net)</span>
                    <span className="font-mono">
                      {formatMoney(doc.invoice.subtotal, doc.invoice.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Tax</span>
                    <span className="font-mono">
                      {formatMoney(doc.invoice.taxAmount, doc.invoice.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>Invoice Total</span>
                    <span className="font-mono">
                      {formatMoney(doc.invoice.totalAmount, doc.invoice.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-emerald-700">
                    <span>Paid</span>
                    <span className="font-mono">
                      {formatMoney(doc.invoice.paidAmount, doc.invoice.currency)}
                    </span>
                  </div>
                  {Number(doc.invoice.creditedAmount) > 0 && (
                    <div className="flex justify-between text-amber-700">
                      <span>Credit Notes</span>
                      <span className="font-mono">
                        {formatMoney(doc.invoice.creditedAmount, doc.invoice.currency)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-300 pt-2 text-sm font-bold text-slate-900">
                    <span>Balance Due</span>
                    <span className="font-mono">
                      {formatMoney(doc.invoice.balanceAmount, doc.invoice.currency)}
                    </span>
                  </div>
                </div>
              )}

              {isReceipt && (
                <div className="space-y-1.5">
                  <div className="flex justify-between font-semibold text-slate-900">
                    <span>Total Received</span>
                    <span className="font-mono">
                      {formatMoney(doc.receipt.amount, doc.receipt.currency)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Allocated to Invoices</span>
                    <span className="font-mono">
                      {formatMoney(
                        Number(doc.receipt.amount) - Number(doc.receipt.unallocatedAmount),
                        doc.receipt.currency,
                      )}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-300 pt-2 font-bold text-slate-900">
                    <span>Unallocated Credit</span>
                    <span className="font-mono">
                      {formatMoney(doc.receipt.unallocatedAmount, doc.receipt.currency)}
                    </span>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="mt-10 flex items-end justify-between border-t border-slate-200 pt-4 text-[11px] text-slate-500">
            <div>Generated at {doc.generatedAt.slice(0, 19).replace('T', ' ')} UTC</div>
            <div className="text-right">
              <div className="mb-4 h-6 w-44 border-b border-slate-400" />
              <p>Authorized Signatory · {company.displayName}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
