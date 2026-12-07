import { Suspense } from 'react';
import { InvoicesPage } from '@/features/invoices/InvoicesPage';

export default function InvoicesRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading invoices…
        </div>
      }
    >
      <InvoicesPage />
    </Suspense>
  );
}
