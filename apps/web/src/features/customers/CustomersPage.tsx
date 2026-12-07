'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Building2,
  Mail,
  Plus,
  RefreshCw,
  Search,
  User,
} from 'lucide-react';
import type { Customer } from '@salesflow/shared-types';
import { Badge } from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { formatDate, todayISO } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import {
  getCustomerDaysSinceLastOrder,
  isCustomerReorderDue,
} from '../automation/automationEngine';
import { useErp } from '../store/useErp';
import { CustomerFormModal } from './CustomerFormModal';

const PAGE_SIZE = 10;

export function CustomersPage() {
  const { db, currency, timezone, openEmailComposer } = useErp();

  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'company' | 'individual'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'Active' | 'Inactive'>('ALL');
  const [reorderOnly, setReorderOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'revenue' | 'balance' | 'name'>('revenue');
  const [page, setPage] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);

  const today = todayISO(new Date(), timezone);
  const reorderWindow = db.settings.automation.customerReorderReminderDays;

  const customerRows = useMemo(() => {
    return db.customers.map((customer) => {
      const custOrders = db.orders.filter(
        (o) => o.customerId === customer.id && o.status !== 'Cancelled',
      );
      const lifetimeRevenue = custOrders.reduce((s, o) => s + o.total, 0);
      const openBalance = db.invoices
        .filter((i) => i.customerId === customer.id && i.status !== 'Draft')
        .reduce((s, i) => s + i.balanceDue, 0);
      const { daysSinceLastOrder, lastOrderDate } = getCustomerDaysSinceLastOrder(
        customer,
        db.orders,
        today,
      );
      const reorderDue = isCustomerReorderDue(
        customer,
        db.orders,
        reorderWindow,
        today,
      );

      return {
        customer,
        displayName: customer.companyName || customer.name,
        ordersCount: custOrders.length,
        lifetimeRevenue,
        openBalance,
        lastOrderDate,
        daysSinceLastOrder,
        reorderDue,
      };
    });
  }, [db.customers, db.invoices, db.orders, reorderWindow, today]);

  const filteredAndSorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = customerRows.filter((row) => {
      if (typeFilter !== 'ALL' && row.customer.type !== typeFilter) return false;
      if (statusFilter !== 'ALL' && row.customer.status !== statusFilter)
        return false;
      if (reorderOnly && !row.reorderDue) return false;
      if (q) {
        return (
          row.displayName.toLowerCase().includes(q) ||
          row.customer.name.toLowerCase().includes(q) ||
          row.customer.accountCode.toLowerCase().includes(q) ||
          row.customer.email.toLowerCase().includes(q)
        );
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'balance') return b.openBalance - a.openBalance;
      if (sortBy === 'name') return a.displayName.localeCompare(b.displayName);
      return b.lifetimeRevenue - a.lifetimeRevenue;
    });
  }, [customerRows, query, reorderOnly, sortBy, statusFilter, typeFilter]);

  const safePage = Math.min(
    page,
    Math.max(1, Math.ceil(filteredAndSorted.length / PAGE_SIZE)),
  );
  const paginated = filteredAndSorted.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customers"
        description="Accounts with payment terms, order history, open balances, and direct communication."
        actions={
          <button
            type="button"
            onClick={() => {
              setEditingCustomer(null);
              setFormOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            Add Customer
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[#e8e7f5] bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
          <input
            type="search"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Search company, contact, account code..."
            className="w-full rounded-lg border border-[#deddf0] py-1.5 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
          />
        </div>

        <select
          aria-label="Filter by customer type"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value as 'ALL' | 'company' | 'individual');
            setPage(1);
          }}
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="ALL">All Types</option>
          <option value="company">Business Accounts</option>
          <option value="individual">Individual Buyers</option>
        </select>

        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value as 'ALL' | 'Active' | 'Inactive');
            setPage(1);
          }}
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="ALL">All Statuses</option>
          <option value="Active">Active</option>
          <option value="Inactive">Inactive</option>
        </select>

        <select
          aria-label="Sort customers"
          value={sortBy}
          onChange={(e) =>
            setSortBy(e.target.value as 'revenue' | 'balance' | 'name')
          }
          className="rounded-lg border border-[#deddf0] bg-white px-2.5 py-1.5 text-sm"
        >
          <option value="revenue">Sort: Lifetime Revenue</option>
          <option value="balance">Sort: Open Balance</option>
          <option value="name">Sort: Name (A–Z)</option>
        </select>

        <div className="flex items-center justify-between pt-1 text-xs sm:col-span-2 lg:col-span-5">
          <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-slate-700">
            <input
              type="checkbox"
              checked={reorderOnly}
              onChange={(e) => {
                setReorderOnly(e.target.checked);
                setPage(1);
              }}
              className="rounded border-[#deddf0] text-lavender-700"
            />
            Show only repeat accounts due for reorder ({reorderWindow}+ days)
          </label>
          <span className="text-slate-500 tabular-nums">
            {filteredAndSorted.length} account
            {filteredAndSorted.length === 1 ? '' : 's'}
          </span>
        </div>
      </div>

      {filteredAndSorted.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-5 w-5" />}
          title={
            db.customers.length === 0
              ? 'No customer accounts yet'
              : 'No customers match these filters'
          }
          description={
            db.customers.length === 0
              ? 'Create a customer account, convert a won lead, or promote a synced contact to begin issuing quotes and orders.'
              : 'Try adjusting your search or filter selections.'
          }
          action={
            <button
              type="button"
              onClick={() => {
                setEditingCustomer(null);
                setFormOpen(true);
              }}
              className="rounded-lg bg-lavender-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-lavender-700"
            >
              + Add Customer
            </button>
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold tracking-wider text-slate-500 uppercase">
                <tr>
                  <th className="px-4 py-3">Account</th>
                  <th className="px-4 py-3">Type &amp; Terms</th>
                  <th className="px-4 py-3">Rep</th>
                  <th className="px-4 py-3 text-right">Orders</th>
                  <th className="px-4 py-3 text-right">Lifetime Sales</th>
                  <th className="px-4 py-3 text-right">Open Balance</th>
                  <th className="px-4 py-3">Last Order</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {paginated.map(
                  ({
                    customer,
                    displayName,
                    ordersCount,
                    lifetimeRevenue,
                    openBalance,
                    lastOrderDate,
                    daysSinceLastOrder,
                    reorderDue,
                  }) => (
                    <tr key={customer.id} className="hover:bg-[#fafafe]">
                      <td className="px-4 py-3">
                        <Link
                          href={`/customers/${customer.id}`}
                          className="group block"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-semibold text-navy-900 group-hover:text-lavender-700">
                              {displayName}
                            </span>
                            {customer.status === 'Inactive' && (
                              <Badge tone="slate">Inactive</Badge>
                            )}
                            {reorderDue && (
                              <Badge tone="amber">
                                <RefreshCw className="h-3 w-3" /> Reorder due
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs text-slate-500">
                            <span className="font-mono">
                              {customer.accountCode}
                            </span>
                            {customer.companyName && ` • ${customer.name}`}
                            {customer.email && ` • ${customer.email}`}
                          </p>
                        </Link>
                      </td>

                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div className="flex items-center gap-1.5">
                          {customer.type === 'company' ? (
                            <Building2 className="h-3.5 w-3.5 text-slate-400" />
                          ) : (
                            <User className="h-3.5 w-3.5 text-slate-400" />
                          )}
                          <span className="capitalize">{customer.type}</span>
                        </div>
                        <p className="mt-0.5 text-slate-500">
                          {customer.paymentTerms}
                          {customer.taxExempt ? ' • Tax Exempt' : ''}
                        </p>
                      </td>

                      <td className="px-4 py-3 text-slate-700">
                        {customer.assignedRep}
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                        {ordersCount}
                      </td>

                      <td className="px-4 py-3 text-right font-medium text-navy-900 tabular-nums">
                        {formatCurrency(lifetimeRevenue, currency)}
                      </td>

                      <td
                        className={`px-4 py-3 text-right font-medium tabular-nums ${
                          openBalance > 0 ? 'text-amber-700' : 'text-slate-500'
                        }`}
                      >
                        {formatCurrency(openBalance, currency)}
                      </td>

                      <td className="px-4 py-3 text-xs tabular-nums">
                        {lastOrderDate ? (
                          <div>
                            <p className="font-medium text-slate-800">
                              {formatDate(lastOrderDate)}
                            </p>
                            <p className="text-slate-500">
                              {daysSinceLastOrder}d ago
                            </p>
                          </div>
                        ) : (
                          <span className="text-slate-400">No orders yet</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {customer.email && (
                            <button
                              type="button"
                              onClick={() =>
                                openEmailComposer({
                                  toEmail: customer.email,
                                  recipientLabel: displayName,
                                  customerId: customer.id,
                                  contactId: customer.contactId,
                                  templateKey: 'welcome',
                                })
                              }
                              title="Email customer"
                              className="rounded-lg border border-[#e8e7f5] bg-white p-1.5 text-lavender-700 hover:bg-lavender-50"
                            >
                              <Mail className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <Link
                            href={`/customers/${customer.id}`}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Profile
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCustomer(customer);
                              setFormOpen(true);
                            }}
                            className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                          >
                            Edit
                          </button>
                        </div>
                      </td>
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={filteredAndSorted.length}
            onPageChange={setPage}
          />
        </div>
      )}

      <CustomerFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingCustomer={editingCustomer}
      />
    </div>
  );
}
