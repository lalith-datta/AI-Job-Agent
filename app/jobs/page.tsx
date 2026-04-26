"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Nav } from "@/components/Nav";
import { Trash2, CircleDot, CircleSlash, FileEdit, Briefcase } from "lucide-react";
import { formatLocal } from "@/lib/dates";
import { EmptyState } from "@/components/EmptyState";
import { useToast } from "@/components/Toast";
import { JOB_STATUS_PILL, JOB_STATUS_LABEL, type JobStatus } from "@/lib/ui-tokens";

interface JobRow {
  id: string;
  title: string;
  status: JobStatus | null;
  created_at: string;
}

export default function JobsPage() {
  const toast = useToast();
  const [jobs, setJobs] = useState<JobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/jobs", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load jobs");
      setJobs(json.jobs ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unknown");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function handleDelete(j: JobRow) {
    if (
      !confirm(
        `Delete "${j.title}"? All matches and email transcripts for this job will be deleted.`,
      )
    )
      return;
    setJobs((prev) => prev.filter((x) => x.id !== j.id));
    const res = await fetch(`/api/jobs/${j.id}`, { method: "DELETE" });
    if (!res.ok) {
      toast("Failed to delete job", "error");
      void refresh();
    } else {
      toast(`Deleted "${j.title}"`, "success");
    }
  }

  return (
    <div>
      <Nav />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 fade-in">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Jobs
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Paste a JD, score candidates, run real outreach.
          </p>
        </header>

        {error && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
            <strong>Database not ready:</strong> {error}
          </div>
        )}

        {!error && !loading && jobs.length === 0 && (
          <EmptyState
            icon={Briefcase}
            title="No jobs yet"
            description="Create your first job by pasting a JD. We'll parse it, embed it, and auto-match it against your candidate pool."
            action={{ label: "+ New job", href: "/jobs/new" }}
          />
        )}

        {jobs.length > 0 && (
          <ul className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden fade-in">
            {jobs.map((j, idx) => {
              const status = j.status ?? "open";
              const muted = status !== "open";
              const Icon =
                status === "closed"
                  ? CircleSlash
                  : status === "draft"
                    ? FileEdit
                    : CircleDot;
              return (
                <li
                  key={j.id}
                  style={{ "--i": Math.min(idx, 8) } as React.CSSProperties}
                  className="stagger flex items-center justify-between gap-3 px-4 py-3 hover:bg-slate-50"
                >
                  <Link
                    href={`/jobs/${j.id}`}
                    className="flex-1 min-w-0 group cursor-pointer"
                  >
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className={`font-medium truncate ${
                          muted ? "text-slate-500" : "text-slate-900"
                        } group-hover:text-slate-900`}
                      >
                        {j.title}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] uppercase tracking-wider border font-medium ${JOB_STATUS_PILL[status]}`}
                      >
                        <Icon className="w-3 h-3" /> {JOB_STATUS_LABEL[status]}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {formatLocal(j.created_at)}
                    </div>
                  </Link>
                  <button
                    onClick={() => handleDelete(j)}
                    aria-label="Delete job"
                    title="Delete job (and all its matches/emails)"
                    className="p-1.5 rounded-md hover:bg-red-50 text-slate-400 hover:text-red-600 cursor-pointer transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </div>
  );
}
