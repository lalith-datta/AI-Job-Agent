"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search, Briefcase, User } from "lucide-react";
import { Avatar } from "./Avatar";

interface JobHit {
  id: string;
  title: string;
  status: string | null;
}
interface CandidateHit {
  id: string;
  name: string | null;
  email: string | null;
}

export function NavSearch() {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [jobs, setJobs] = useState<JobHit[]>([]);
  const [candidates, setCandidates] = useState<CandidateHit[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Debounced search.
  useEffect(() => {
    const trimmed = q.trim();
    if (trimmed.length < 2) {
      setJobs([]);
      setCandidates([]);
      return;
    }
    setLoading(true);
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`, {
          cache: "no-store",
        });
        const json = await res.json();
        setJobs(json.jobs ?? []);
        setCandidates(json.candidates ?? []);
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(t);
  }, [q]);

  // Click outside to close.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, []);

  // Cmd/Ctrl-K + "/" focus shortcuts.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const target = e.target as HTMLElement | null;
      const inField =
        target?.tagName === "INPUT" || target?.tagName === "TEXTAREA";
      if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !inField)) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  function go(href: string) {
    setOpen(false);
    setQ("");
    router.push(href);
  }

  const hasResults = jobs.length > 0 || candidates.length > 0;
  const showDropdown = open && q.trim().length >= 2;

  return (
    <div ref={wrapRef} className="relative w-full">
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
      <input
        ref={inputRef}
        type="search"
        value={q}
        onFocus={() => setOpen(true)}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
            (e.target as HTMLElement).blur();
          }
        }}
        placeholder="Search jobs, candidates…"
        aria-label="Search"
        className="w-full pl-9 pr-12 py-2 rounded-md border border-slate-200 bg-slate-50 text-sm focus:outline-none focus:bg-white focus:border-violet-400 placeholder:text-slate-400"
      />
      <kbd className="hidden md:inline-flex items-center gap-0.5 absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-slate-400 border border-slate-200 rounded px-1 py-0.5 pointer-events-none">
        /
      </kbd>

      {showDropdown && (
        <div className="absolute top-full left-0 right-0 mt-1.5 rounded-lg border border-slate-200 bg-white shadow-lg overflow-hidden z-50 fade-in">
          {loading && !hasResults && (
            <div className="px-4 py-3 text-xs text-slate-400">Searching…</div>
          )}
          {!loading && !hasResults && (
            <div className="px-4 py-3 text-xs text-slate-400">No results</div>
          )}
          {jobs.length > 0 && (
            <div className="py-1">
              <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-slate-400 font-medium">
                Jobs
              </div>
              {jobs.map((j) => (
                <button
                  key={j.id}
                  onClick={() => go(`/jobs/${j.id}`)}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 cursor-pointer flex items-center gap-2"
                >
                  <Briefcase className="w-3.5 h-3.5 text-slate-400" />
                  <span className="text-sm text-slate-900 truncate flex-1">
                    {j.title}
                  </span>
                  <span
                    className={`text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded ${
                      j.status === "closed"
                        ? "bg-slate-100 text-slate-500"
                        : j.status === "draft"
                          ? "bg-amber-50 text-amber-700"
                          : "bg-emerald-50 text-emerald-700"
                    }`}
                  >
                    {j.status ?? "open"}
                  </span>
                </button>
              ))}
            </div>
          )}
          {candidates.length > 0 && (
            <div className="py-1 border-t border-slate-100">
              <div className="px-3 py-1 text-[10px] uppercase tracking-wider text-slate-400 font-medium">
                Candidates
              </div>
              {candidates.map((c) => (
                <button
                  key={c.id}
                  onClick={() => go(`/candidates?focus=${c.id}`)}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 cursor-pointer flex items-center gap-2"
                >
                  <Avatar name={c.name} size="sm" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-slate-900 truncate">
                      {c.name ?? "—"}
                    </div>
                    {c.email && (
                      <div className="text-[11px] text-slate-500 truncate">
                        {c.email}
                      </div>
                    )}
                  </div>
                  <User className="w-3.5 h-3.5 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
