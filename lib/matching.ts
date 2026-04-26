import { supabaseServer } from "./db";
import { jdEmbeddingText, rerankMatch } from "./llm";
import { ParsedJDSchema, ParsedProfileSchema, type ParsedProfile } from "./schemas";
import { log } from "./logger";
import { enqueue } from "./queue";
import type { SupabaseClient } from "@supabase/supabase-js";

const SHORTLIST_SIZE = 30;
const RERANK_PARALLEL = 5;

/**
 * When auto-engage is OFF, we still auto-shortlist high-confidence matches —
 * recruiter sees them in the Shortlisted tab even before any outreach.
 */
const DEFAULT_SHORTLIST_THRESHOLD = 85;

/**
 * Promote `pipeline_stage` from 'new' → 'shortlisted' for matches whose
 * match_score crosses the effective threshold. Manual moves
 * (shortlisted/contacted/archived) are preserved because we filter on
 * `pipeline_stage = 'new'` only.
 *
 * Effective threshold:
 *   - autoEnabled === true  → engageThreshold (same value the recruiter set)
 *   - autoEnabled === false → DEFAULT_SHORTLIST_THRESHOLD (85)
 *
 * Returns the number of rows promoted.
 */
async function applyAutoShortlist(
  sb: SupabaseClient,
  jobId: string,
  autoEnabled: boolean,
  engageThreshold: number,
): Promise<number> {
  const cutoff = autoEnabled ? engageThreshold : DEFAULT_SHORTLIST_THRESHOLD;
  const { data, error } = await sb
    .from("matches")
    .update({ pipeline_stage: "shortlisted" })
    .eq("job_id", jobId)
    .eq("pipeline_stage", "new")
    .gte("match_score", cutoff)
    .select("id");
  if (error) {
    log.warn({ err: error.message, jobId }, "auto-shortlist: query failed");
    return 0;
  }
  const count = data?.length ?? 0;
  log.info({ jobId, autoEnabled, cutoff, autoShortlisted: count }, "auto-shortlist: complete");
  return count;
}

function parseEmbedding(e: unknown): number[] {
  if (Array.isArray(e)) return e as number[];
  if (typeof e === "string") return JSON.parse(e) as number[];
  throw new Error("invalid embedding type");
}

/** Cosine distance: 0 = identical, 1 = orthogonal, 2 = opposite. */
function cosineDistance(a: number[], b: number[]): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) {
    dot += a[i]! * b[i]!;
    na += a[i]! * a[i]!;
    nb += b[i]! * b[i]!;
  }
  const denom = Math.sqrt(na) * Math.sqrt(nb);
  if (denom === 0) return 1;
  return 1 - dot / denom;
}

async function parallelMap<T, R>(
  items: T[],
  limit: number,
  fn: (t: T, i: number) => Promise<R>,
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array(Math.min(limit, items.length))
    .fill(0)
    .map(async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i]!, i);
      }
    });
  await Promise.all(workers);
  return out;
}

interface ShortlistRow {
  id: string;
  name: string | null;
  email: string | null;
  parsed_profile: unknown;
  distance: number;
}

export interface MatchRunResult {
  shortlistSize: number;
  reranked: number;
  autoShortlisted: number;
  autoEnqueued: number;
  threshold: number;
  errors: { candidateId: string; error: string }[];
}

export async function runMatching(jobId: string): Promise<MatchRunResult> {
  const sb = supabaseServer();

  const { data: job, error: jobErr } = await sb
    .from("jobs")
    .select("id, parsed_jd, embedding, auto_engage_threshold, auto_engage_enabled, status")
    .eq("id", jobId)
    .single();
  if (jobErr || !job) throw new Error(jobErr?.message ?? "Job not found");
  if (job.status === "closed") {
    throw new Error("Job is closed — re-open it before re-running match.");
  }
  const parsedJD = ParsedJDSchema.parse(job.parsed_jd);
  const threshold = Number(job.auto_engage_threshold ?? 55);
  const autoEnabled = Boolean(job.auto_engage_enabled);

  if (!job.embedding) throw new Error("Job has no embedding (parse JD first)");

  const queryEmbedding = parseEmbedding(job.embedding);

  // Pull all candidates with embeddings, score in JS.
  // At hackathon scale (≤ a few hundred) this is fast and avoids pgvector RPC quirks.
  const { data: candRows, error: candErr } = await sb
    .from("candidates")
    .select("id, name, email, parsed_profile, embedding")
    .not("embedding", "is", null);
  if (candErr) throw new Error(candErr.message);

  const scored = (candRows ?? []).map((c) => ({
    id: c.id as string,
    name: c.name as string | null,
    email: c.email as string | null,
    parsed_profile: c.parsed_profile,
    distance: cosineDistance(queryEmbedding, parseEmbedding(c.embedding)),
  }));
  scored.sort((a, b) => a.distance - b.distance);
  const rows: ShortlistRow[] = scored.slice(0, SHORTLIST_SIZE);

  log.info({ jobId, shortlistSize: rows.length }, "matching: shortlist obtained");

  const errors: { candidateId: string; error: string }[] = [];

  // Cache check: skip LLM call for any (job, candidate) pair that already
  // has a non-null match_score. This guarantees ±0 stability across re-runs.
  // To force re-scoring, nullify match_score (Edit JD or Force rescore).
  const { data: existingMatches } = await sb
    .from("matches")
    .select("candidate_id, match_score")
    .eq("job_id", jobId);
  const cachedScore = new Map<string, number | null>();
  for (const m of existingMatches ?? []) {
    cachedScore.set(m.candidate_id as string, m.match_score as number | null);
  }

  let scoredCount = 0;
  let cachedCount = 0;

  await parallelMap(rows, RERANK_PARALLEL, async (row) => {
    try {
      const cached = cachedScore.get(row.id);
      if (cached != null) {
        cachedCount++;
        return; // already scored — leave row untouched
      }
      const parseResult = ParsedProfileSchema.safeParse(row.parsed_profile);
      if (!parseResult.success) {
        errors.push({ candidateId: row.id, error: "candidate has no parsed_profile" });
        return;
      }
      const profile: ParsedProfile = parseResult.data;
      const explanation = await rerankMatch(parsedJD, profile);
      scoredCount++;

      // Don't include status: on insert, schema default is 'discovered';
      // on conflict, we MUST preserve existing status (engaged candidates
      // would otherwise reset to 'discovered' and be re-engaged below).
      const { error: upErr } = await sb
        .from("matches")
        .upsert(
          {
            job_id: jobId,
            candidate_id: row.id,
            match_score: explanation.score,
            match_explanation: explanation,
          },
          { onConflict: "job_id,candidate_id" },
        );
      if (upErr) {
        errors.push({ candidateId: row.id, error: upErr.message });
      }
    } catch (err) {
      errors.push({
        candidateId: row.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  });
  log.info({ jobId, scoredCount, cachedCount }, "matching: rerank complete");

  // Auto-shortlist runs BEFORE auto-engage. Anything that crosses the cutoff
  // and is still in stage 'new' is promoted to 'shortlisted'. Auto-engage will
  // then send emails for the same set (when enabled), and the worker will
  // progress 'shortlisted' → 'contacted' on send.
  const autoShortlisted = await applyAutoShortlist(sb, jobId, autoEnabled, threshold);

  // Auto-enqueue only when the recruiter has explicitly enabled auto-engage
  // AND the job is in 'open' status. Drafts never auto-engage even if the
  // toggle is on. status='discovered' ensures previously engaged candidates
  // aren't re-engaged. Skip candidates with invalid emails.
  let autoEnqueued = 0;
  if (autoEnabled && job.status === "open") {
    const { data: toEngage, error: engErr } = await sb
      .from("matches")
      .select("id, match_score, candidate:candidates ( email, email_invalid )")
      .eq("job_id", jobId)
      .eq("status", "discovered")
      .gte("match_score", threshold);
    if (engErr) {
      log.warn({ err: engErr.message, jobId }, "auto-engage: query failed");
    }
    for (const m of toEngage ?? []) {
      const cand = Array.isArray(m.candidate) ? m.candidate[0] : m.candidate;
      if (!cand?.email || cand?.email_invalid) continue;
      try {
        await enqueue(m.id as string, "send_initial");
        autoEnqueued++;
      } catch (err) {
        log.warn(
          { matchId: m.id, err: err instanceof Error ? err.message : String(err) },
          "auto-engage: enqueue failed",
        );
      }
    }
  }
  log.info({ jobId, threshold, autoEnabled, autoEnqueued }, "auto-engage: complete");

  return {
    shortlistSize: rows.length,
    reranked: rows.length - errors.length,
    autoShortlisted,
    autoEnqueued,
    threshold,
    errors,
  };
}

/**
 * Score a candidate against every open job and upsert the match row.
 * Auto-engages where match_score >= job's threshold and candidate has email.
 * Called from the ingest path so newly uploaded candidates are matched
 * against all open jobs without manual intervention.
 */
export async function scoreCandidateAgainstAllOpenJobs(
  candidateId: string,
): Promise<{ jobsScored: number; autoEnqueued: number }> {
  const sb = supabaseServer();

  const { data: candidate, error: cErr } = await sb
    .from("candidates")
    .select("id, email, email_invalid, parsed_profile")
    .eq("id", candidateId)
    .single();
  if (cErr || !candidate) {
    log.warn({ candidateId, err: cErr?.message }, "auto-match: candidate not found");
    return { jobsScored: 0, autoEnqueued: 0 };
  }
  const profileParse = ParsedProfileSchema.safeParse(candidate.parsed_profile);
  if (!profileParse.success) {
    log.warn({ candidateId }, "auto-match: candidate has no parsed_profile");
    return { jobsScored: 0, autoEnqueued: 0 };
  }
  const profile = profileParse.data;

  const { data: jobs, error: jErr } = await sb
    .from("jobs")
    .select("id, parsed_jd, auto_engage_threshold, auto_engage_enabled, status")
    .eq("status", "open");
  if (jErr) {
    log.warn({ err: jErr.message }, "auto-match: jobs query failed");
    return { jobsScored: 0, autoEnqueued: 0 };
  }
  if (!jobs || jobs.length === 0) return { jobsScored: 0, autoEnqueued: 0 };

  let autoEnqueued = 0;
  let autoShortlisted = 0;
  for (const j of jobs) {
    try {
      const jdParse = ParsedJDSchema.safeParse(j.parsed_jd);
      if (!jdParse.success) continue;
      const explanation = await rerankMatch(jdParse.data, profile);
      const { data: upserted, error: upErr } = await sb
        .from("matches")
        .upsert(
          {
            job_id: j.id as string,
            candidate_id: candidate.id as string,
            match_score: explanation.score,
            match_explanation: explanation,
          },
          { onConflict: "job_id,candidate_id" },
        )
        .select("id, status")
        .single();
      if (upErr || !upserted) continue;
      const threshold = Number(j.auto_engage_threshold ?? 55);
      const enabled = Boolean(j.auto_engage_enabled);
      // Auto-shortlist this fresh match if it crosses the cutoff.
      autoShortlisted += await applyAutoShortlist(sb, j.id as string, enabled, threshold);
      if (
        enabled &&
        upserted.status === "discovered" &&
        explanation.score >= threshold &&
        candidate.email &&
        !candidate.email_invalid
      ) {
        await enqueue(upserted.id as string, "send_initial");
        autoEnqueued++;
      }
    } catch (err) {
      log.warn(
        { jobId: j.id, candidateId, err: err instanceof Error ? err.message : String(err) },
        "auto-match: per-job error",
      );
    }
  }

  log.info(
    { candidateId, jobsScored: jobs.length, autoShortlisted, autoEnqueued },
    "auto-match: complete",
  );
  return { jobsScored: jobs.length, autoEnqueued };
}

/** Parse a raw JD, embed it, and persist. Returns the new job id. */
export async function createJobFromRawJD(rawJD: string): Promise<string> {
  const { parseJobDescription, embed } = await import("./llm");
  const parsed = await parseJobDescription(rawJD);
  const embedding = await embed(jdEmbeddingText(parsed));

  const sb = supabaseServer();
  const { data, error } = await sb
    .from("jobs")
    .insert({
      title: parsed.title,
      raw_jd: rawJD,
      parsed_jd: parsed,
      embedding: embedding as unknown as string,
    })
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  return data.id as string;
}

/**
 * Replace a job's raw JD text. Re-parses, re-embeds, invalidates cached
 * match scores for this job, and re-runs match. Engagement history is
 * preserved (matches.status / conversations untouched).
 */
export async function updateJobRawJD(
  jobId: string,
  rawJD: string,
): Promise<{ title: string }> {
  const { parseJobDescription, embed } = await import("./llm");
  const parsed = await parseJobDescription(rawJD);
  const embedding = await embed(jdEmbeddingText(parsed));

  const sb = supabaseServer();
  const { error } = await sb
    .from("jobs")
    .update({
      title: parsed.title,
      raw_jd: rawJD,
      parsed_jd: parsed,
      embedding: embedding as unknown as string,
    })
    .eq("id", jobId);
  if (error) throw new Error(error.message);

  // Invalidate cached scores so runMatching re-LLMs every candidate.
  await invalidateJobMatchScores(jobId);
  await runMatching(jobId);
  return { title: parsed.title };
}

/**
 * Nullify match_score / match_explanation for every match on this job so the
 * next runMatching call re-LLMs them. Status, rounds_sent, interest_score,
 * and conversations are preserved.
 */
export async function invalidateJobMatchScores(jobId: string): Promise<void> {
  const sb = supabaseServer();
  const { error } = await sb
    .from("matches")
    .update({ match_score: null, match_explanation: null })
    .eq("job_id", jobId);
  if (error) throw new Error(error.message);
}
