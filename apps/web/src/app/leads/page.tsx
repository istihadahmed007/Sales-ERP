import { Suspense } from 'react';
import { LeadsPage } from '@/features/leads/LeadsPage';

export default function LeadsRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading leads…
        </div>
      }
    >
      <LeadsPage />
    </Suspense>
  );
}
