import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ClipboardList, Plus, Search } from 'lucide-react';
import {
  DeliveryStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '../../components/ui/Badge';
import { EmptyState } from '../../components/ui/EmptyState';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  DELIVERY_STATUSES,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from '../../types/erp';
import { formatDate } from '../../utils/date';
import { formatCurrency } from '../../utils/format';
import { DirectOrderModal } from './DirectOrderModal';
import { OrderDetailDrawer } from './OrderDetailDrawer';
import { useErp } from '../store/useErp';

export function OrdersPage() {
  const { db } = useErp();
  const [searchParams, setSearchParams] = useSearchParams();

  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [deliveryFilter, setDeliveryFilter] = useState('ALL');

  const [directOrderOpen, setDirectOrderOpen] = useState(false);
  const selectedOrderId = searchParams.get('orderId');

  const filteredOrders = useMemo(() => {
    const q = query.trim().toLowerCase();
    return db.orders
      .filter((ord) => {
        if (statusFilter !== 'ALL' && ord.status !== statusFilter) return false;
        if (paymentFilter !== 'ALL' && ord.paymentStatus !== paymentFilter) {
          return false;
        }
        if (deliveryFilter !== 'ALL' && ord.deliveryStatus !== deliveryFilter) {
          return false;
        }
        if (q) {
          const cust = db.customers.find((c) => c.id === ord.customerId);
          const custName = (
            cust?.companyName ||
            cust?.name ||
            ''
          ).toLowerCase();
          return (
            ord.orderNumber.toLowerCase().includes(q) ||
            (ord.quoteNumber ?? '').toLowerCase().includes(q) ||
            custName.includes(q) ||
            ord.owner.toLowerCase().includes(q)
          );
        }
        return true;
      })
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  }, [
    db.customers,
    db.orders,
    deliveryFilter,
    paymentFilter,
    query,
    statusFilter,
  ]);

  const selectedOrder = useMemo(
    () => db.orders.find((o) => o.id === selectedOrderId) ?? null,
    [db.orders, selectedOrderId],
  );

  const openDrawer = (id: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('orderId', id);
    setSearchParams(next, { replace: true });
  };

  const closeDrawer = () => {
    if (searchParams.has('orderId')) {
      const next = new URLSearchParams(searchParams);
      next.delete('orderId');
      setSearchParams(next, { replace: true });
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Orders"
        description="Track order fulfillment, delivery progress, stock allocation, and invoicing status."
        actions={
          <button
            type="button"
            onClick={() => setDirectOrderOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-lavender-600 px-3.5 py-2 text-sm font-medium text-white shadow-2xs hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            New Direct Order
          </button>
        }
      />

      {/* Search & Filters */}
      <div className="rounded-2xl border border-[#e8e7f5] bg-white p-4 shadow-2xs">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search order #, quote #, customer..."
              aria-label="Search sales orders"
              className="w-full rounded-lg border border-[#deddf0] py-2 pr-3 pl-9 text-sm focus:border-lavender-500 focus:outline-hidden"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by order status"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Order Statuses</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={paymentFilter}
            onChange={(e) => setPaymentFilter(e.target.value)}
            aria-label="Filter by payment status"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Payment States</option>
            {PAYMENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <select
            value={deliveryFilter}
            onChange={(e) => setDeliveryFilter(e.target.value)}
            aria-label="Filter by delivery status"
            className="rounded-lg border border-[#deddf0] bg-white px-3 py-2 text-sm text-slate-700 focus:border-lavender-500 focus:outline-hidden"
          >
            <option value="ALL">All Delivery States</option>
            {DELIVERY_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Orders Table */}
      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5 w-5" />}
          title="No orders match your filters"
          description="Convert an accepted quote or create a direct sales order."
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e8e7f5] bg-white shadow-2xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-[#fafafe] text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Order Date</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Delivery</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Total</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredOrders.map((ord) => {
                  const cust = db.customers.find(
                    (c) => c.id === ord.customerId,
                  );
                  const custName = cust
                    ? cust.companyName || cust.name
                    : 'Unknown Customer';
                  const inv = db.invoices.find((i) => i.orderId === ord.id);
                  return (
                    <tr key={ord.id} className="hover:bg-lavender-50/40">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => openDrawer(ord.id)}
                          className="font-mono text-xs font-semibold text-lavender-700 hover:underline"
                        >
                          {ord.orderNumber}
                        </button>
                        <p className="text-xs text-slate-500">
                          {ord.lineItems.length} line item
                          {ord.lineItems.length === 1 ? '' : 's'}
                          {ord.quoteNumber ? ` • ${ord.quoteNumber}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          to={`/customers/${ord.customerId}`}
                          className="font-medium text-navy-900 hover:text-lavender-700"
                        >
                          {custName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">
                        {formatDate(ord.orderDate)}
                      </td>
                      <td className="px-4 py-3">
                        <OrderStatusBadge status={ord.status} />
                      </td>
                      <td className="px-4 py-3">
                        <DeliveryStatusBadge status={ord.deliveryStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <PaymentStatusBadge status={ord.paymentStatus} />
                          {inv && (
                            <Link
                              to={`/invoices?invoiceId=${inv.id}`}
                              className="font-mono text-[11px] text-lavender-700 hover:underline"
                            >
                              {inv.invoiceNumber}
                            </Link>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-navy-900 tabular-nums">
                        {formatCurrency(ord.total)}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => openDrawer(ord.id)}
                          className="rounded-lg border border-[#e8e7f5] bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-[#fafafe]"
                        >
                          Manage
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <DirectOrderModal
        open={directOrderOpen}
        onClose={() => setDirectOrderOpen(false)}
        onOrderCreated={(id) => openDrawer(id)}
      />

      <OrderDetailDrawer order={selectedOrder} onClose={closeDrawer} />
    </div>
  );
}
