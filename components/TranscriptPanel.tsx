"use client";

import { useCallback, useEffect, useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Loader2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/db";
import { formatLocal } from "@/lib/dates";

interface ConversationRow {
  id: string;
  direction: "in" | "out";
  subject: string | null;
  body: string | null;
  message_id: string | null;
  sent_at: string | null;
  received_at: string | null;
  llm_analysis: {
    sentiment?: string;
    enthusiasm_score?: number;
    decision?: string;
    ambiguities?: string[];
    commitments?: {
      availability?: string | null;
      notice_period_weeks?: number | null;
      salary_expectation?: string | null;
      willing_to_interview?: string | null;
    };
  } | null;
}

const SENTIMENT_COLOR: Record<string, string> = {
  enthusiastic: "text-emerald-700",
  positive: "text-emerald-700",
  neutral: "text-slate-600",
  hesitant: "text-amber-700",
  declining: "text-red-700",
};

export function TranscriptPanel({ matchId }: { matchId: string }) {
  const [rows, setRows] = useState<ConversationRow[]>([]);
  const [loading, setLoading] = useState(true);

  const fetchRows = useCallback(async () => {
    const r = await fetch(`/api/matches/${matchId}/conversations`, { cache: "no-store" });
    const j = await r.json();
    setRows(j.conversations ?? []);
  }, [matchId]);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    fetchRows().finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [fetchRows]);

  useEffect(() => {
    const sb = supabaseBrowser();
    // Unique channel per mount — Supabase rejects .on() if a channel with the
    // same name is still in subscribed state, which can happen during dev
    // double-mount (StrictMode) before cleanup propagates.
    const channelName = `transcript-${matchId}-${Math.random().toString(36).slice(2, 10)}`;
    const channel = sb
      .channel(channelName)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversations",
          filter: `match_id=eq.${matchId}`,
        },
        () => void fetchRows(),
      )
      .subscribe();
    return () => {
      void sb.removeChannel(channel);
    };
  }, [matchId, fetchRows]);

  if (loading) {
    return (
      <div className="flex items-center gap-2 text-slate-500 text-xs">
        <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading transcript…
      </div>
    );
  }
  if (!rows.length) {
    return <div className="text-xs text-slate-400">No emails yet.</div>;
  }

  return (
    <div className="space-y-2.5">
      {rows.map((c) => (
        <div
          key={c.id}
          className={`rounded-lg border p-3 text-xs ${
            c.direction === "out"
              ? "bg-blue-50/50 border-blue-200"
              : "bg-emerald-50/50 border-emerald-200"
          }`}
        >
          <div className="flex items-center gap-2 mb-1.5 flex-wrap">
            {c.direction === "out" ? (
              <ArrowUpRight className="w-3.5 h-3.5 text-blue-700" />
            ) : (
              <ArrowDownLeft className="w-3.5 h-3.5 text-emerald-700" />
            )}
            <span className="font-medium text-slate-900 truncate">
              {c.subject ?? "(no subject)"}
            </span>
            <span className="ml-auto text-slate-500">
              {formatLocal(c.sent_at ?? c.received_at)}
            </span>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-slate-700 text-xs leading-relaxed">
            {c.body}
          </pre>
          {c.llm_analysis && (
            <div className="mt-2 pt-2 border-t border-slate-200/60 text-[11px]">
              <div className="flex flex-wrap gap-x-4 gap-y-1">
                {c.llm_analysis.sentiment && (
                  <span>
                    <span className="text-slate-500">sentiment:</span>{" "}
                    <span
                      className={
                        SENTIMENT_COLOR[c.llm_analysis.sentiment] ?? "text-slate-700"
                      }
                    >
                      {c.llm_analysis.sentiment}
                    </span>
                  </span>
                )}
                {c.llm_analysis.enthusiasm_score != null && (
                  <span>
                    <span className="text-slate-500">enthusiasm:</span>{" "}
                    <span className="text-slate-700 tabular-nums">
                      {c.llm_analysis.enthusiasm_score}
                    </span>
                  </span>
                )}
                {c.llm_analysis.decision && (
                  <span>
                    <span className="text-slate-500">decision:</span>{" "}
                    <span className="text-slate-900 font-medium">
                      {c.llm_analysis.decision}
                    </span>
                  </span>
                )}
              </div>
              {c.llm_analysis.commitments && (
                <div className="mt-1 flex flex-wrap gap-x-3 text-slate-600">
                  {c.llm_analysis.commitments.availability && (
                    <span>avail: {c.llm_analysis.commitments.availability}</span>
                  )}
                  {c.llm_analysis.commitments.notice_period_weeks != null && (
                    <span>notice: {c.llm_analysis.commitments.notice_period_weeks}w</span>
                  )}
                  {c.llm_analysis.commitments.salary_expectation && (
                    <span>salary: {c.llm_analysis.commitments.salary_expectation}</span>
                  )}
                  {c.llm_analysis.commitments.willing_to_interview && (
                    <span>interview: {c.llm_analysis.commitments.willing_to_interview}</span>
                  )}
                </div>
              )}
              {!!c.llm_analysis.ambiguities?.length && (
                <div className="mt-1 text-amber-700">
                  open: {c.llm_analysis.ambiguities.join(" • ")}
                </div>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
