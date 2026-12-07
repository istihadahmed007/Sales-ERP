'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { ORDER_STATUSES, type OrderStatus } from '@salesflow/shared-types';
import { Plus, Search, ShoppingBag } from 'lucide-react';
import {
  DeliveryStatusBadge,
  OrderStatusBadge,
  PaymentStatusBadge,
} from '@/components/ui/Badge';
import { EmptyState } from '@/components/ui/EmptyState';
import { PageHeader } from '@/components/ui/PageHeader';
import { Pagination } from '@/components/ui/Pagination';
import { CreateInvoiceModal } from '@/features/invoices/CreateInvoiceModal';
import { useErp } from '@/features/store/useErp';
import { formatDate } from '@/utils/date';
import { formatCurrency } from '@/utils/format';
import { DirectOrderModal } from './DirectOrderModal';
import { OrderDetailDrawer } from './OrderDetailDrawer';
import type { StockConflict } from './orderService';
import { StockConflictModal } from './StockConflictModal';

const PAGE_SIZE = 10;

export function OrdersPage() {
  const { db, currency } = useErp();
  const router = useRouter();
  const searchParams = useSearchParams();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<OrderStatus | 'ALL'>('ALL');
  const [page, setPage] = useState(1);

  const [directModalOpen, setDirectModalOpen] = useState(false);
  const [prefillCustomerId, setPrefillCustomerId] = useState<
    string | undefined
  >(undefined);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [stockConflicts, setStockConflicts] = useState<StockConflict[] | null>(
    null,
  );
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);

  useEffect(() => {
    const oId = searchParams.get('orderId');
    const cId = searchParams.get('customerId');
    const newParam = searchParams.get('new');
    if (oId) setSelectedOrderId(oId);
    if (newParam === '1' || cId) {
      setPrefillCustomerId(cId || undefined);
      setDirectModalOpen(true);
    }
  }, [searchParams]);

  const customerMap = useMemo(
    () => new Map(db.customers.map((c) => [c.id, c])),
    [db.customers],
  );

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.orders]
      .filter((order) => {
        if (statusFilter !== 'ALL' && order.status !== statusFilter) {
          return false;
        }
        if (!q) return true;
        const cust = customerMap.get(order.customerId);
        return (
          order.orderNumber.toLowerCase().includes(q) ||
          (order.quoteNumber || '').toLowerCase().includes(q) ||
          order.owner.toLowerCase().includes(q) ||
          (cust?.companyName || cust?.name || '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.orderDate.localeCompare(a.orderDate));
  }, [db.orders, statusFilter, search, customerMap]);

  const totalPages = Math.max(1, Math.ceil(filteredOrders.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = filteredOrders.slice(
    (safePage - 1) * PAGE_SIZE,
    safePage * PAGE_SIZE,
  );

  const selectedOrder = useMemo(
    () => db.orders.find((o) => o.id === selectedOrderId) ?? null,
    [db.orders, selectedOrderId],
  );

  return (
    <div>
      <PageHeader
        title="Sales Orders"
        description="Manage confirmed orders, fulfillment status, atomic stock allocation, and invoicing."
        actions={
          <button
            type="button"
            onClick={() => {
              setPrefillCustomerId(undefined);
              setDirectModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
          >
            <Plus className="h-4 w-4" />
            New Direct Order
          </button>
        }
      />

      <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-[#e6e5f5] bg-white p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 max-w-sm">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8a8ba6]" />
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search order #, quote #, customer..."
            className="w-full rounded-xl border border-[#dfdef0] py-2 pr-3 pl-9 text-sm text-navy-900 focus:border-lavender-500 focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', ...ORDER_STATUSES] as const).map((status) => (
            <button
              key={status}
              type="button"
              onClick={() => {
                setStatusFilter(status);
                setPage(1);
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium transition ${
                statusFilter === status
                  ? 'bg-lavender-600 text-white'
                  : 'bg-[#f4f4fa] text-[#52536b] hover:bg-lavender-50 hover:text-navy-900'
              }`}
            >
              {status === 'ALL' ? 'All Orders' : status}
            </button>
          ))}
        </div>
      </div>

      {filteredOrders.length === 0 ? (
        <EmptyState
          icon={<ShoppingBag className="h-6 w-6" />}
          title={
            db.orders.length === 0 ? 'No sales orders yet' : 'No matching orders'
          }
          description={
            db.orders.length === 0
              ? 'Convert an accepted quote or place a direct sales order. Inventory stock is reserved automatically inside a database transaction.'
              : 'Try adjusting your search or order status filter.'
          }
          action={
            db.orders.length === 0 && (
              <button
                type="button"
                onClick={() => setDirectModalOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-lavender-600 px-3.5 py-2 text-sm font-semibold text-white hover:bg-lavender-700"
              >
                <Plus className="h-4 w-4" />
                Create First Order
              </button>
            )
          }
        />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#e6e5f5] bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[820px] text-left text-sm">
              <thead className="border-b border-[#ececf7] bg-[#f8f8fd] text-xs font-semibold uppercase tracking-wide text-[#64657e]">
                <tr>
                  <th className="px-4 py-3">Order #</th>
                  <th className="px-4 py-3">Customer</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Order Status</th>
                  <th className="px-4 py-3">Delivery</th>
                  <th className="px-4 py-3">Payment</th>
                  <th className="px-4 py-3 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#ececf7]">
                {pagedOrders.map((order) => {
                  const cust = customerMap.get(order.customerId);
                  return (
                    <tr
                      key={order.id}
                      onClick={() => setSelectedOrderId(order.id)}
                      className="cursor-pointer transition hover:bg-lavender-50/40"
                    >
                      <td className="px-4 py-3">
                        <p className="font-semibold text-navy-900">
                          {order.orderNumber}
                        </p>
                        {order.quoteNumber && (
                          <p className="text-xs text-[#8a8ba6]">
                            From {order.quoteNumber}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-navy-900">
                          {cust?.companyName || cust?.name || 'Customer'}
                        </p>
                        <p className="text-xs text-[#8a8ba6]">{order.owner}</p>
                      </td>
                      <td className="px-4 py-3 text-[#52536b]">
                        {formatDate(order.orderDate)}
                      </td>
                      <td className="px-4 py-3">
                        <OrderStatusBadge status={order.status} />
                      </td>
                      <td className="px-4 py-3">
                        <DeliveryStatusBadge status={order.deliveryStatus} />
                      </td>
                      <td className="px-4 py-3">
                        <PaymentStatusBadge status={order.paymentStatus} />
                      </td>
                      <td className="px-4 py-3 text-right font-semibold tabular-nums text-navy-900">
                        {formatCurrency(order.total, currency)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={safePage}
            pageSize={PAGE_SIZE}
            totalItems={filteredOrders.length}
            onPageChange={setPage}
          />
        </div>
      )}

      <DirectOrderModal
        open={directModalOpen}
        onClose={() => setDirectModalOpen(false)}
        prefillCustomerId={prefillCustomerId}
        onStockConflict={(conflicts) => setStockConflicts(conflicts)}
      />

      <OrderDetailDrawer
        order={selectedOrder}
        onClose={() => setSelectedOrderId(null)}
        onOpenCreateInvoice={(ordId) => setInvoiceOrderId(ordId)}
      />

      <CreateInvoiceModal
        open={Boolean(invoiceOrderId)}
        onClose={() => setInvoiceOrderId(null)}
        initialOrderId={invoiceOrderId}
        onCreated={(invId) => {
          setSelectedOrderId(null);
          router.push(`/invoices?invoiceId=${invId}`);
        }}
      />

      <StockConflictModal
        open={Boolean(stockConflicts)}
        onClose={() => setStockConflicts(null)}
        conflicts={stockConflicts ?? []}
      />
    </div>
  );
}
