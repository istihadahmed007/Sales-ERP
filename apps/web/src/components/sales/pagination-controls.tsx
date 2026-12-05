'use client';

import type { PaginationMeta } from '@/lib/crm-client';

interface PaginationControlsProps {
  label: string;
  pagination?: PaginationMeta | null;
  onPageChange?: (nextPage: number) => void;
  disabled?: boolean;
}

export function PaginationControls({
  label,
  pagination,
  onPageChange,
  disabled = false,
}: PaginationControlsProps) {
  if (!pagination || !onPageChange) {
    return null;
  }

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600">
      <span>
        {label}: page <strong>{pagination.page}</strong> of <strong>{pagination.totalPages}</strong> (
        {pagination.total} total)
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={disabled || pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
          className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Previous
        </button>
        <button
          type="button"
          disabled={disabled || pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
          className="rounded border border-slate-300 bg-white px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
        >
          Next
        </button>
      </div>
    </div>
  );
}
