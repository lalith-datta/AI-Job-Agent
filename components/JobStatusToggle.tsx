"use client";

import { useEffect, useRef, useState } from "react";
import { CircleDot, CircleSlash, FileEdit, ChevronDown, Loader2 } from "lucide-react";

type Status = "open" | "closed" | "draft";

const OPTIONS: { id: Status; label: string; pillClass: string; iconClass: string; Icon: React.ComponentType<{ className?: string }> }[] = [
  {
    id: "draft",
    label: "Draft",
    pillClass: "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100",
    iconClass: "text-amber-600",
    Icon: FileEdit,
  },
  {
    id: "open",
    label: "Open",
    pillClass:
      "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
    iconClass: "text-emerald-600",
    Icon: CircleDot,
  },
  {
    id: "closed",
    label: "Closed",
    pillClass: "border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100",
    iconClass: "text-slate-500",
    Icon: CircleSlash,
  },
];

export function JobStatusToggle({
  jobId,
  status,
  onChange,
}: {
  jobId: string;
  status: Status;
  onChange: (s: Status) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, []);

  async function setStatus(next: Status) {
    setOpen(false);
    if (next === status) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/jobs/${jobId}/status`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ status: next }),
      });
      if (res.ok) onChange(next);
    } finally {
      setBusy(false);
    }
  }

  const current = OPTIONS.find((o) => o.id === status) ?? OPTIONS[1]!;
  const Icon = busy ? Loader2 : current.Icon;

  return (
    <div ref={wrapRef} className="relative">
      <button
        onClick={() => setOpen((s) => !s)}
        disabled={busy}
        className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium border transition-colors cursor-pointer ${current.pillClass}`}
      >
        <Icon className={`w-3 h-3 ${busy ? "animate-spin" : current.iconClass}`} />
        {current.label}
        <ChevronDown className="w-3 h-3 opacity-60" />
      </button>
      {open && (
        <div className="absolute top-full left-0 mt-1 w-32 rounded-md border border-slate-200 bg-white shadow-lg z-30 fade-in py-1">
          {OPTIONS.map((o) => {
            const isCurrent = o.id === status;
            return (
              <button
                key={o.id}
                onClick={() => void setStatus(o.id)}
                className={`w-full text-left px-3 py-1.5 text-xs flex items-center gap-2 cursor-pointer hover:bg-slate-50 ${
                  isCurrent ? "font-semibold text-slate-900" : "text-slate-700"
                }`}
              >
                <o.Icon className={`w-3 h-3 ${o.iconClass}`} />
                {o.label}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
