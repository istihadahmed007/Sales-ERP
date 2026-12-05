import React, { Suspense } from 'react';
import { AdminSessionGuard } from '@/components/admin/admin-auth-context';
import { AdminUsersWorkspace } from '@/components/admin/admin-users-workspace';

export default function AdminUsersPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
          Loading platform user directory...
        </div>
      }
    >
      <AdminSessionGuard>
        <AdminUsersWorkspace />
      </AdminSessionGuard>
    </Suspense>
  );
}
