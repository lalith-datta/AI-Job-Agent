"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnimatePresence } from "motion/react";
import { RefreshCw } from "lucide-react";
import { Nav } from "@/components/Nav";
import { UploadDropzone } from "@/components/UploadDropzone";
import { CandidateTable, type CandidateRow } from "@/components/CandidateTable";
import { DuplicatesModal, type DuplicatePair } from "@/components/DuplicatesModal";
import { Pagination } from "@/components/Pagination";
import { BulkActionBar } from "@/components/BulkActionBar";
import { useToast } from "@/components/Toast";
import { supabaseBrowser } from "@/lib/db";

export default function CandidatesPage() {
  const toast = useToast();
  const [rows, setRows] = useState<CandidateRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [duplicates, setDuplicates] = useState<DuplicatePair[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(10);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/candidates", { cache: "no-store" });
      const json = await res.json();
      if (res.ok) setRows(json.candidates ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Realtime bounce notifications.
  useEffect(() => {
    const sb = supabaseBrowser();
    const channelName = `cand-bounce-${Math.random().toString(36).slice(2, 10)}`;
    const channel = sb
      .channel(channelName)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "candidates" },
        (payload) => {
          const newRow = payload.new as {
            id?: string;
            name?: string | null;
            email?: string | null;
            email_invalid?: boolean | null;
          };
          const oldRow = payload.old as { email_invalid?: boolean | null };
          if (newRow?.email_invalid && !oldRow?.email_invalid) {
            const who = newRow.name ?? newRow.email ?? "A candidate";
            toast(`${who}'s email bounced — marked invalid.`, "error");
            void refresh();
          }
        },
      )
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [toast, refresh]);

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [perPage]);

  async function handleDelete(id: string, name: string | null) {
    setRows((rs) => rs.filter((r) => r.id !== id));
    setSelected((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    const res = await fetch(`/api/candidates/${id}`, { method: "DELETE" });
    if (!res.ok) {
      toast(`Failed to delete ${name ?? "candidate"}`, "error");
      void refresh();
    } else {
      toast(`Deleted ${name ?? "candidate"}`, "success");
    }
  }

  async function bulkDelete() {
    const ids = Array.from(selected);
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} candidate(s) permanently?`)) return;
    setBulkBusy(true);
    setRows((rs) => rs.filter((r) => !selected.has(r.id)));
    setSelected(new Set());
    const results = await Promise.allSettled(
      ids.map((id) => fetch(`/api/candidates/${id}`, { method: "DELETE" })),
    );
    setBulkBusy(false);
    const failed = results.filter(
      (r) => r.status === "rejected" || (r.status === "fulfilled" && !r.value.ok),
    ).length;
    if (failed === 0) toast(`Deleted ${ids.length} candidate(s)`, "success");
    else {
      toast(`Deleted ${ids.length - failed}, ${failed} failed`, "error");
      void refresh();
    }
  }

  // Newest first.
  const sorted = useMemo(
    () =>
      [...rows].sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      ),
    [rows],
  );

  const total = sorted.length;
  const lastPage = Math.max(1, Math.ceil(total / perPage));
  const safePage = Math.min(page, lastPage);
  const pageRows = useMemo(
    () => sorted.slice((safePage - 1) * perPage, safePage * perPage),
    [sorted, safePage, perPage],
  );

  function toggleSelected(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAll(visibleIds: string[], select: boolean) {
    setSelected((s) => {
      const next = new Set(s);
      if (select) visibleIds.forEach((id) => next.add(id));
      else visibleIds.forEach((id) => next.delete(id));
      return next;
    });
  }

  return (
    <div>
      <Nav />
      <BulkActionBar
        count={selected.size}
        onClear={() => setSelected(new Set())}
        onBulkDelete={bulkDelete}
        busy={bulkBusy}
      />
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-8 fade-in">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Candidates
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Upload resumes (PDF, CSV, JSON or ZIP). New candidates are
            auto-matched against all open jobs. Pipeline stages live on each
            job&apos;s match list.
          </p>
        </header>

        <UploadDropzone
          onComplete={(r) => {
            void refresh();
            const dups = (r as { duplicates?: DuplicatePair[] }).duplicates;
            if (dups && dups.length) setDuplicates(dups);
            else if (r.created > 0) {
              toast(`Added ${r.created} candidate(s)`, "success");
            }
          }}
        />

        <AnimatePresence>
          {duplicates.length > 0 && (
            <DuplicatesModal
              duplicates={duplicates}
              onClose={() => setDuplicates([])}
              onResolved={() => {
                void refresh();
                toast("Duplicates resolved", "success");
              }}
            />
          )}
        </AnimatePresence>

        <section className="space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-xs uppercase tracking-wider text-slate-500 font-medium">
              {loading ? "Loading…" : `${total} candidate${total === 1 ? "" : "s"} in pool`}
            </h2>
            <button
              onClick={() => void refresh()}
              title="Refresh"
              aria-label="Refresh"
              className="inline-flex items-center justify-center rounded-md border border-slate-200 hover:bg-slate-50 w-8 h-8 text-slate-600 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? "animate-spin" : ""}`} />
            </button>
          </div>

          <div className="fade-in">
            <CandidateTable
              rows={pageRows}
              loading={loading}
              onDelete={handleDelete}
              selected={selected}
              onToggleSelected={toggleSelected}
              onSelectAll={selectAll}
            />
          </div>

          {total > perPage && (
            <Pagination
              page={safePage}
              perPage={perPage}
              total={total}
              onPageChange={setPage}
              onPerPageChange={setPerPage}
            />
          )}
        </section>
      </main>
    </div>
  );
}
