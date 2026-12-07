import { Suspense } from 'react';
import { OrdersPage } from '@/features/orders/OrdersPage';

export default function OrdersRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading sales orders…
        </div>
      }
    >
      <OrdersPage />
    </Suspense>
  );
}
