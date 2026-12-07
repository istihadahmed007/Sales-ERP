import { Suspense } from 'react';
import { QuotesPage } from '@/features/quotes/QuotesPage';

export default function QuotesRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading quotes…
        </div>
      }
    >
      <QuotesPage />
    </Suspense>
  );
}
