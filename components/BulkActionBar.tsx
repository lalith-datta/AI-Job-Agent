"use client";

import { Trash2, X } from "lucide-react";

export function BulkActionBar({
  count,
  onClear,
  onBulkDelete,
  busy,
}: {
  count: number;
  onClear: () => void;
  onBulkDelete: () => void;
  busy?: boolean;
}) {
  if (count === 0) return null;
  return (
    <div className="sticky top-16 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-2 bg-violet-600 text-white shadow-sm fade-in">
      <div className="max-w-7xl mx-auto flex flex-wrap items-center gap-3 text-sm">
        <button
          onClick={onClear}
          aria-label="Clear selection"
          className="p-1 rounded hover:bg-white/15 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
        <span className="font-medium tabular-nums">{count} selected</span>
        <div className="ml-auto">
          <button
            onClick={onBulkDelete}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-md bg-white/15 hover:bg-white/25 disabled:opacity-50 px-3 py-1.5 text-xs font-medium cursor-pointer transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" /> Delete
          </button>
        </div>
      </div>
    </div>
  );
}
