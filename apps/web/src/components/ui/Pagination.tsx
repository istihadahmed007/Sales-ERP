'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';

interface PaginationProps {
  page: number;
  pageSize: number;
  totalItems: number;
  onPageChange: (nextPage: number) => void;
}

export function Pagination({
  page,
  pageSize,
  totalItems,
  onPageChange,
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(totalItems, safePage * pageSize);

  return (
    <div className="flex flex-col items-center justify-between gap-3 border-t border-[#ececf7] bg-[#fafafe] px-4 py-3 text-sm text-[#64657e] sm:flex-row">
      <span className="tabular-nums">
        Showing <strong className="font-medium text-navy-900">{start}</strong>–
        <strong className="font-medium text-navy-900">{end}</strong> of{' '}
        <strong className="font-medium text-navy-900">{totalItems}</strong>
      </span>
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          aria-label="Previous page"
          className="inline-flex items-center gap-1 rounded-xl border border-[#dfdef0] bg-white px-2.5 py-1.5 text-xs font-medium text-navy-900 transition hover:bg-lavender-50 disabled:cursor-not-allowed disabled:opacity-45"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Prev
        </button>
        <span className="px-2 text-xs font-medium text-navy-900 tabular-nums">
          Page {safePage} of {totalPages}
        </span>
        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          aria-label="Next page"
          className="inline-flex items-center gap-1 rounded-xl border border-[#dfdef0] bg-white px-2.5 py-1.5 text-xs font-medium text-navy-900 transition hover:bg-lavender-50 disabled:cursor-not-allowed disabled:opacity-45"
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
