import React, { Suspense } from 'react';
import { AdminSessionGuard } from '@/components/admin/admin-auth-context';
import { AdminSecurityWorkspace } from '@/components/admin/admin-security-workspace';

export default function AdminSecurityPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
          Loading security and audit console...
        </div>
      }
    >
      <AdminSessionGuard>
        <AdminSecurityWorkspace />
      </AdminSessionGuard>
    </Suspense>
  );
}
