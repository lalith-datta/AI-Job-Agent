"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { AnimatePresence, motion } from "motion/react";
import {
  Loader2,
  Sparkles,
  CheckCircle2,
  Pencil,
  RefreshCw,
  ChevronRight,
} from "lucide-react";
import { Nav } from "@/components/Nav";
import { JobsSidebar } from "@/components/JobsSidebar";
import { MatchTable, type MatchRow, type DrawerTab } from "@/components/MatchTable";
import { CandidateDrawer } from "@/components/CandidateDrawer";
import { EngageButton } from "@/components/EngageButton";
import { WeightSlider } from "@/components/WeightSlider";
import { ExportCsvButton } from "@/components/ExportCsvButton";
import { ThresholdSlider } from "@/components/ThresholdSlider";
import { JobStatusToggle } from "@/components/JobStatusToggle";
import { EditJDModal } from "@/components/EditJDModal";
import { useToast } from "@/components/Toast";
import { supabaseBrowser } from "@/lib/db";

interface JobDetails {
  id: string;
  title: string;
  raw_jd: string;
  weights: { match: number; interest: number } | null;
  auto_engage_threshold: number | null;
  auto_engage_enabled: boolean | null;
  status: "open" | "closed" | "draft" | null;
  parsed_jd: {
    title: string;
    level: string;
    must_have_skills: string[];
    nice_to_have_skills: string[];
    years_min: number | null;
    location: string | null;
    remote: string;
    salary_range: { min: number | null; max: number | null; currency: string | null };
    summary: string;
  };
}

export default function JobDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const toast = useToast();
  const [job, setJob] = useState<JobDetails | null>(null);
  const [matches, setMatches] = useState<MatchRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [matching, setMatching] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [weights, setWeights] = useState<{ match: number; interest: number }>({
    match: 0.5,
    interest: 0.5,
  });
  const [threshold, setThreshold] = useState<number>(55);
  const [autoEnabled, setAutoEnabled] = useState<boolean>(false);
  const [jobStatus, setJobStatus] = useState<"open" | "closed" | "draft">("open");
  const [editing, setEditing] = useState(false);
  const [drawerMatchId, setDrawerMatchId] = useState<string | null>(null);
  const [drawerInitialTab, setDrawerInitialTab] = useState<DrawerTab>("overview");

  function closeDrawer() {
    setDrawerMatchId(null);
  }
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jres, mres] = await Promise.all([
        fetch(`/api/jobs/${id}`, { cache: "no-store" }),
        fetch(`/api/jobs/${id}/matches`, { cache: "no-store" }),
      ]);
      const jjson = await jres.json();
      const mjson = await mres.json();
      if (!jres.ok) throw new Error(jjson.error ?? "Failed to load job");
      setJob(jjson.job);
      if (jjson.job?.weights) {
        const w = jjson.job.weights as { match?: number; interest?: number };
        setWeights({
          match: typeof w.match === "number" ? w.match : 0.5,
          interest: typeof w.interest === "number" ? w.interest : 0.5,
        });
      }
      if (typeof jjson.job?.auto_engage_threshold === "number") {
        setThreshold(jjson.job.auto_engage_threshold);
      }
      setAutoEnabled(Boolean(jjson.job?.auto_engage_enabled));
      if (
        jjson.job?.status === "closed" ||
        jjson.job?.status === "open" ||
        jjson.job?.status === "draft"
      ) {
        setJobStatus(jjson.job.status);
      }
      setMatches(mjson.matches ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown");
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) void refresh();
  }, [id, refresh]);

  // Live updates via Supabase Realtime.
  useEffect(() => {
    if (!id) return;
    const sb = supabaseBrowser();
    const channelName = `job-${id}-${Math.random().toString(36).slice(2, 10)}`;
    const channel = sb
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "matches", filter: `job_id=eq.${id}` },
        () => void refresh(),
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversations" },
        () => void refresh(),
      )
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [id, refresh]);

  // Polling fallback while there are matches in motion.
  useEffect(() => {
    const inMotion = matches.some((m) =>
      ["outreach_sent", "replied", "follow_up_sent"].includes(m.status),
    );
    if (!inMotion) return;
    const t = setInterval(() => void refresh(), 8000);
    return () => clearInterval(t);
  }, [matches, refresh]);

  async function runMatch(force: boolean) {
    setMatching(true);
    setError(null);
    setStatus(null);
    try {
      const url = force ? `/api/jobs/${id}/rescore` : `/api/jobs/${id}/match`;
      const res = await fetch(url, { method: "POST" });
      const json = (await res.json()) as {
        shortlistSize?: number;
        autoShortlisted?: number;
        autoEnqueued?: number;
        threshold?: number;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? "Match run failed");
      const t = Math.round(json.threshold ?? threshold);
      const eng = json.autoEnqueued ?? 0;
      const sl = json.autoShortlisted ?? 0;
      const message =
        `${force ? "Rescored" : "Matched"} ${json.shortlistSize ?? 0}. ` +
        `Auto-shortlisted ${sl}. ` +
        `Auto-engaging ${eng} candidate${eng === 1 ? "" : "s"} ≥ ${t}%.`;
      setStatus(message);
      toast(message, "success");
      await refresh();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Unknown";
      setError(msg);
      toast(msg, "error");
    } finally {
      setMatching(false);
    }
  }
  const findMatches = () => runMatch(false);
  const forceRescore = () => runMatch(true);

  const toggleSelected = useCallback((mid: string) => {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(mid)) next.delete(mid);
      else next.add(mid);
      return next;
    });
  }, []);

  const selectableTopN = useCallback(
    (n: number) => {
      const ids = matches
        .filter((m) => !!m.candidate?.email)
        .slice(0, n)
        .map((m) => m.id);
      setSelected(new Set(ids));
    },
    [matches],
  );

  const subThresholdSelectedIds = useMemo(
    () =>
      matches
        .filter(
          (m) =>
            selected.has(m.id) &&
            !!m.candidate?.email &&
            (m.match_score ?? 0) < threshold &&
            m.status === "discovered",
        )
        .map((m) => m.id),
    [matches, selected, threshold],
  );

  const drawerMatch = useMemo(
    () => matches.find((m) => m.id === drawerMatchId) ?? null,
    [matches, drawerMatchId],
  );

  // Per-job pipeline stage tabs.
  const [stageTab, setStageTab] = useState<string>("all");
  const stageCounts = useMemo(() => {
    const c: Record<string, number> = {
      all: matches.length,
      new: 0,
      shortlisted: 0,
      contacted: 0,
      archived: 0,
    };
    for (const m of matches) {
      const s = m.pipeline_stage ?? "new";
      if (c[s] != null) c[s]++;
    }
    return c;
  }, [matches]);
  const visibleMatches = useMemo(() => {
    if (stageTab === "all") return matches;
    return matches.filter((m) => (m.pipeline_stage ?? "new") === stageTab);
  }, [matches, stageTab]);

  const STAGE_TABS = [
    { id: "all", label: "All" },
    { id: "new", label: "New" },
    { id: "shortlisted", label: "Shortlisted" },
    { id: "contacted", label: "Contacted" },
    { id: "archived", label: "Archived" },
  ] as const;

  return (
    <div>
      <Nav />
      <div className="flex min-h-[calc(100vh-4rem)]">
        <JobsSidebar activeJobId={id} />

        <main
          className="flex-1 min-w-0 px-4 sm:px-6 py-6 sm:py-8 space-y-5 fade-in"
        >
          {/* Breadcrumb */}
          <div className="flex items-center gap-1.5 text-sm text-slate-500">
            <Link href="/jobs" className="hover:text-slate-900 cursor-pointer">
              Jobs
            </Link>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-900 font-medium truncate">
              {job?.title ?? "…"}
            </span>
          </div>

          {error && (
            <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
              {error}
            </div>
          )}
          {status && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800 inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> {status}
            </div>
          )}

          {loading && !job ? (
            <div className="flex items-center gap-2 text-slate-500 text-sm">
              <Loader2 className="w-4 h-4 animate-spin" /> Loading…
            </div>
          ) : job ? (
            <>
              <header className="space-y-3">
                <div className="flex items-center gap-3 flex-wrap">
                  <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
                    {job.title}
                  </h1>
                  <JobStatusToggle
                    jobId={id}
                    status={jobStatus}
                    onChange={setJobStatus}
                  />
                  <button
                    onClick={() => setEditing(true)}
                    disabled={jobStatus === "closed"}
                    title={
                      jobStatus === "closed"
                        ? "Job is closed — re-open to edit"
                        : "Edit JD"
                    }
                    className="inline-flex items-center gap-1 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed px-2 py-1 text-xs text-slate-700 cursor-pointer transition-colors"
                  >
                    <Pencil className="w-3 h-3" /> Edit JD
                  </button>
                </div>
                <p className="text-slate-600 text-sm">{job.parsed_jd.summary}</p>
                <div className="flex flex-wrap gap-2 text-xs">
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize">
                    {job.parsed_jd.level}
                  </span>
                  {job.parsed_jd.location && (
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 max-w-[280px] truncate">
                      {job.parsed_jd.location}
                    </span>
                  )}
                  <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 capitalize">
                    {job.parsed_jd.remote}
                  </span>
                  {job.parsed_jd.years_min != null && (
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {job.parsed_jd.years_min}+ yrs
                    </span>
                  )}
                  {job.parsed_jd.salary_range.min != null && (
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                      {job.parsed_jd.salary_range.currency ?? "$"}{" "}
                      {job.parsed_jd.salary_range.min.toLocaleString()}–
                      {(job.parsed_jd.salary_range.max ?? job.parsed_jd.salary_range.min).toLocaleString()}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {job.parsed_jd.must_have_skills.map((s, i) => (
                    <span
                      key={i}
                      className="px-2 py-0.5 rounded-full bg-violet-50 text-violet-700 border border-violet-200 text-xs"
                    >
                      {s}
                    </span>
                  ))}
                  {job.parsed_jd.nice_to_have_skills.map((s, i) => (
                    <span
                      key={`n-${i}`}
                      className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 text-xs"
                    >
                      {s} <span className="opacity-60">(nice)</span>
                    </span>
                  ))}
                </div>
              </header>

              <section className="flex flex-wrap items-center gap-3 border-y border-slate-200 py-4">
                <button
                  onClick={findMatches}
                  disabled={matching || jobStatus === "closed"}
                  title={
                    jobStatus === "closed"
                      ? "Job is closed — re-open to run match"
                      : "Score new candidates only — cached scores are reused (±0 stable)"
                  }
                  className="inline-flex items-center gap-1.5 rounded-md bg-violet-600 hover:bg-violet-700 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 text-sm font-medium text-white cursor-pointer transition-colors shadow-sm"
                >
                  {matching ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  {matching ? "Matching…" : matches.length ? "Re-run match" : "Find matches"}
                </button>
                {matches.length > 0 && (
                  <button
                    onClick={forceRescore}
                    disabled={matching || jobStatus === "closed"}
                    title="Invalidate cached scores and re-LLM every candidate"
                    className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 hover:bg-slate-50 disabled:opacity-40 disabled:cursor-not-allowed px-3 py-1.5 text-sm text-slate-700 cursor-pointer transition-colors"
                  >
                    <RefreshCw className={`w-4 h-4 ${matching ? "animate-spin" : ""}`} />
                    Force rescore
                  </button>
                )}
                <WeightSlider jobId={id} initial={weights} onChange={setWeights} />
                <ThresholdSlider
                  jobId={id}
                  initial={threshold}
                  initialEnabled={autoEnabled}
                  onChange={setThreshold}
                  onEnabledChange={setAutoEnabled}
                />
                <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
                  <button
                    onClick={() => selectableTopN(10)}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Top 10
                  </button>
                  <button
                    onClick={() => setSelected(new Set())}
                    className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Clear
                  </button>
                  {subThresholdSelectedIds.length > 0 && jobStatus === "open" && (
                    <EngageButton
                      jobId={id}
                      matchIds={subThresholdSelectedIds}
                      onSent={() => void refresh()}
                    />
                  )}
                  <ExportCsvButton rows={matches} jobTitle={job.title} weights={weights} />
                  <button
                    onClick={() => void refresh()}
                    title="Refresh"
                    aria-label="Refresh"
                    className="inline-flex items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50 w-9 h-9 text-slate-600 cursor-pointer"
                  >
                    <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
                  </button>
                </div>
              </section>

              <section className="space-y-4">
                {/* Pipeline stage tabs (per job, per match) */}
                <div className="border-b border-slate-200 flex items-center">
                  <div className="flex items-center gap-6 overflow-x-auto no-scrollbar flex-1">
                    {STAGE_TABS.map((t) => {
                      const active = stageTab === t.id;
                      return (
                        <button
                          key={t.id}
                          onClick={() => setStageTab(t.id)}
                          className={`relative pb-3 -mb-px text-sm whitespace-nowrap cursor-pointer ${
                            active
                              ? "text-slate-900 font-medium"
                              : "text-slate-500 hover:text-slate-900"
                          }`}
                        >
                          <span className="inline-flex items-center gap-1.5">
                            {t.label}
                            <span
                              className={`text-[11px] px-1.5 rounded-full ${
                                active
                                  ? "bg-violet-100 text-violet-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {stageCounts[t.id] ?? 0}
                            </span>
                          </span>
                          {active && (
                            <motion.span
                              layoutId="job-stage-underline"
                              className="absolute left-0 right-0 -bottom-px h-0.5 bg-violet-600 rounded"
                              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                            />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <MatchTable
                  rows={visibleMatches}
                  loading={loading && matches.length === 0}
                  selected={selected}
                  onToggleSelected={toggleSelected}
                  weights={weights}
                  threshold={threshold}
                  compact={!!drawerMatchId}
                  onOpenCandidate={(mid, tab) => {
                    setDrawerInitialTab(tab ?? "overview");
                    setDrawerMatchId(mid);
                  }}
                  onDelete={async (mid, name) => {
                    setMatches((rs) => rs.filter((r) => r.id !== mid));
                    const res = await fetch(`/api/matches/${mid}`, { method: "DELETE" });
                    if (!res.ok) {
                      toast("Failed to remove match", "error");
                      void refresh();
                    } else {
                      toast(`Removed ${name ?? "candidate"} from this job`, "success");
                    }
                  }}
                />
              </section>
            </>
          ) : null}

          <AnimatePresence>
            {editing && job && (
              <EditJDModal
                jobId={id}
                initialJD={job.raw_jd}
                onClose={() => setEditing(false)}
                onSaved={() => {
                  setStatus("JD updated — match re-run.");
                  toast("JD updated — match re-run.", "success");
                  void refresh();
                }}
              />
            )}
          </AnimatePresence>
        </main>

        <AnimatePresence>
          {drawerMatch && (
            <CandidateDrawer
              key={drawerMatch.id}
              match={drawerMatch}
              weights={weights}
              initialTab={drawerInitialTab}
              onClose={closeDrawer}
              onChanged={() => void refresh()}
            />
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
