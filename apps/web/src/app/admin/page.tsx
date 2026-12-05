import React, { Suspense } from 'react';
import { AdminSessionGuard } from '@/components/admin/admin-auth-context';
import { AdminOverviewWorkspace } from '@/components/admin/admin-overview-workspace';

export default function AdminHomePage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
          Loading Platform Admin console...
        </div>
      }
    >
      <AdminSessionGuard>
        <AdminOverviewWorkspace />
      </AdminSessionGuard>
    </Suspense>
  );
}
