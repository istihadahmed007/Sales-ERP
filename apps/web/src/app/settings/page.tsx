import { Suspense } from 'react';
import { SettingsPage } from '@/features/settings/SettingsPage';

export default function SettingsRoute() {
  return (
    <Suspense
      fallback={
        <div className="py-12 text-center text-sm text-[#64657e]">
          Loading settings…
        </div>
      }
    >
      <SettingsPage />
    </Suspense>
  );
}
