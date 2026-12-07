'use client';

import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useErp } from '@/features/store/useErp';

export function ToastContainer() {
  const { toasts, dismissToast } = useErp();

  if (toasts.length === 0) return null;

  return (
    <div
      className="pointer-events-none fixed right-5 bottom-5 z-[60] flex w-full max-w-sm flex-col gap-2"
      aria-live="polite"
      role="region"
      aria-label="Notifications"
    >
      {toasts.map((toast) => {
        const icon =
          toast.type === 'success' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
          ) : toast.type === 'error' ? (
            <AlertCircle className="h-4 w-4 text-rose-600" />
          ) : (
            <Info className="h-4 w-4 text-lavender-600" />
          );
        return (
          <div
            key={toast.id}
            className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-[#e6e5f5] bg-white p-3.5 shadow-xl"
          >
            <div className="mt-0.5 shrink-0">{icon}</div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-navy-900">{toast.title}</p>
              {toast.description && (
                <p className="mt-0.5 text-xs text-[#64657e]">
                  {toast.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-lg p-1 text-[#8a8ba6] hover:bg-lavender-50 hover:text-navy-900"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
