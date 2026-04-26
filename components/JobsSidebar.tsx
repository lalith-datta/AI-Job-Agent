"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Search, Plus } from "lucide-react";
import { formatLocal } from "@/lib/dates";

import { JOB_STATUS_TAG, JOB_STATUS_DOT, JOB_STATUS_LABEL, type JobStatus } from "@/lib/ui-tokens";

interface JobRow {
  id: string;
  title: string;
  status: JobStatus | null;
  created_at: string;
  match_count?: number;
}

export function JobsSidebar({ activeJobId }: { activeJobId: string }) {
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");

  useEffect(() => {
    let alive = true;
    fetch("/api/jobs", { cache: "no-store" })
      .then((r) => r.json())
      .then((j) => {
        if (alive) setJobs(j.jobs ?? []);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  const filtered = jobs.filter((j) =>
    j.title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  return (
    <aside className="hidden lg:flex flex-col w-72 shrink-0 border-r border-slate-200 bg-white sticky top-16 h-[calc(100vh-4rem)]">
      <div className="p-4 border-b border-slate-200">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-semibold text-slate-900 text-sm">
            Jobs <span className="text-slate-400 font-normal">({jobs.length})</span>
          </h2>
          <Link
            href="/jobs/new"
            className="inline-flex items-center gap-1 rounded-md bg-violet-600 hover:bg-violet-700 px-2 py-1 text-xs font-medium text-white cursor-pointer transition-colors"
          >
            <Plus className="w-3 h-3" /> New
          </Link>
        </div>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
          <input
            type="search"
            placeholder="Search jobs…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search jobs"
            className="w-full pl-8 pr-3 py-1.5 rounded-md border border-slate-200 text-xs focus:outline-none focus:border-violet-400"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        {loading && (
          <ul className="divide-y divide-slate-100">
            {Array.from({ length: 5 }).map((_, i) => (
              <li key={i} className="px-4 py-3 space-y-2">
                <div className="flex items-center gap-2">
                  <div className="w-1.5 h-1.5 rounded-full bg-slate-200 animate-pulse" />
                  <div className="h-3 w-2/3 rounded bg-slate-200/70 animate-pulse" />
                </div>
                <div className="h-2 w-1/2 ml-3.5 rounded bg-slate-200/70 animate-pulse" />
              </li>
            ))}
          </ul>
        )}
        {!loading && filtered.length === 0 && (
          <div className="px-4 py-6 text-center text-xs text-slate-400">
            {jobs.length === 0 ? "No jobs yet" : "No matches"}
          </div>
        )}
        <ul className="divide-y divide-slate-100">
          {filtered.map((j, idx) => {
            const active = j.id === activeJobId;
            const status = j.status ?? "open";
            const muted = status !== "open";
            return (
              <li
                key={j.id}
                style={{ "--i": Math.min(idx, 8) } as React.CSSProperties}
                className="stagger"
              >
                <Link
                  href={`/jobs/${j.id}`}
                  className={`block px-4 py-3 cursor-pointer transition-colors relative ${
                    active ? "bg-violet-50/40" : "hover:bg-slate-50"
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-2 bottom-2 w-0.5 bg-violet-600 rounded-r" />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-start gap-2 min-w-0">
                      <span
                        aria-hidden
                        className={`mt-1.5 inline-block w-1.5 h-1.5 rounded-full shrink-0 ${JOB_STATUS_DOT[status]}`}
                      />
                      <span
                        className={`text-sm font-medium truncate ${
                          muted ? "text-slate-500" : "text-slate-900"
                        }`}
                      >
                        {j.title}
                      </span>
                    </div>
                    <span
                      className={`text-[10px] uppercase tracking-wider font-medium px-1.5 py-0.5 rounded shrink-0 ${JOB_STATUS_TAG[status]}`}
                    >
                      {JOB_STATUS_LABEL[status]}
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-400 mt-1.5 ml-3.5">
                    {formatLocal(j.created_at)}
                  </div>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </aside>
  );
}
