"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";

interface Props {
  page: number; // 1-indexed
  perPage: number;
  total: number;
  onPageChange: (page: number) => void;
  onPerPageChange?: (perPage: number) => void;
  perPageOptions?: number[];
}

const PER_PAGE_DEFAULT = [10, 25, 50, 100];

export function Pagination({
  page,
  perPage,
  total,
  onPageChange,
  onPerPageChange,
  perPageOptions = PER_PAGE_DEFAULT,
}: Props) {
  if (total === 0) return null;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const start = (page - 1) * perPage + 1;
  const end = Math.min(page * perPage, total);
  const prevDisabled = page <= 1;
  const nextDisabled = page >= lastPage;

  // Render at most 5 page buttons centered around current.
  const pages: number[] = [];
  const window = 2;
  let lo = Math.max(1, page - window);
  let hi = Math.min(lastPage, page + window);
  while (hi - lo < 4 && (lo > 1 || hi < lastPage)) {
    if (lo > 1) lo--;
    else if (hi < lastPage) hi++;
  }
  for (let p = lo; p <= hi; p++) pages.push(p);

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-slate-600">
      <div>
        Showing <span className="text-slate-900 font-medium tabular-nums">{start}</span>–
        <span className="text-slate-900 font-medium tabular-nums">{end}</span>{" "}
        of <span className="text-slate-900 font-medium tabular-nums">{total}</span>
      </div>
      <div className="flex items-center gap-1">
        <button
          onClick={() => onPageChange(page - 1)}
          disabled={prevDisabled}
          aria-label="Previous page"
          className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        {pages.map((p) => (
          <button
            key={p}
            onClick={() => onPageChange(p)}
            aria-current={p === page ? "page" : undefined}
            className={`min-w-8 h-8 px-2 rounded-md text-xs font-medium tabular-nums cursor-pointer transition-colors ${
              p === page
                ? "bg-violet-600 text-white"
                : "border border-slate-200 hover:bg-slate-50 text-slate-700"
            }`}
          >
            {p}
          </button>
        ))}
        <button
          onClick={() => onPageChange(page + 1)}
          disabled={nextDisabled}
          aria-label="Next page"
          className="p-1.5 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
      </div>
      {onPerPageChange && (
        <div className="flex items-center gap-2 text-xs">
          <span>Rows per page</span>
          <select
            value={perPage}
            onChange={(e) => onPerPageChange(Number(e.target.value))}
            className="rounded-md border border-slate-200 px-2 py-1 cursor-pointer hover:border-slate-300"
          >
            {perPageOptions.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </div>
      )}
    </div>
  );
}
