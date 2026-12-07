import { Suspense } from 'react';
import { InventoryPage } from '@/features/inventory/InventoryPage';

export default function InventoryRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading inventory…
        </div>
      }
    >
      <InventoryPage />
    </Suspense>
  );
}
