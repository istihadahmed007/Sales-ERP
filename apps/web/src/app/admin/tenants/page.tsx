import React, { Suspense } from 'react';
import { AdminSessionGuard } from '@/components/admin/admin-auth-context';
import { AdminTenantsWorkspace } from '@/components/admin/admin-tenants-workspace';

export default function AdminTenantsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
          Loading tenants governance...
        </div>
      }
    >
      <AdminSessionGuard>
        <AdminTenantsWorkspace />
      </AdminSessionGuard>
    </Suspense>
  );
}
