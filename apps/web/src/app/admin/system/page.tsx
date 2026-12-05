import React, { Suspense } from 'react';
import { AdminSessionGuard } from '@/components/admin/admin-auth-context';
import { AdminSystemWorkspace } from '@/components/admin/admin-system-workspace';

export default function AdminSystemPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
          Loading system monitoring & settings...
        </div>
      }
    >
      <AdminSessionGuard>
        <AdminSystemWorkspace />
      </AdminSessionGuard>
    </Suspense>
  );
}
