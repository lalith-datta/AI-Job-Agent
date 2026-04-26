import { supabaseServer } from "@/lib/db";
import { composeFollowUp } from "@/lib/llm";
import { sendEmail } from "@/lib/email";
import { ParsedJDSchema } from "@/lib/schemas";
import { log } from "@/lib/logger";
import type { QueueJob } from "@/lib/queue";

export async function handleSendFollowup(job: QueueJob): Promise<void> {
  const sb = supabaseServer();
  const ambiguities = Array.isArray((job.payload as { ambiguities?: unknown }).ambiguities)
    ? ((job.payload as { ambiguities: string[] }).ambiguities)
    : [];

  const { data: m, error: mErr } = await sb
    .from("matches")
    .select(
      `
      id, status, rounds_sent, thread_id, job_id,
      candidate:candidates ( id, name, email ),
      job:jobs ( parsed_jd )
    `,
    )
    .eq("id", job.match_id)
    .single();
  if (mErr || !m) throw new Error(mErr?.message ?? "match not found");
  const jobRowForJD = Array.isArray(m.job) ? m.job[0] : m.job;
  const jd = ParsedJDSchema.parse(jobRowForJD?.parsed_jd);

  const candidate = Array.isArray(m.candidate) ? m.candidate[0] : m.candidate;
  if (!candidate?.email) throw new Error("candidate has no email");

  // Job-status guard: skip silently if recruiter closed the job after enqueue.
  const { data: jobStatus } = await sb
    .from("jobs")
    .select("status")
    .eq("id", m.job_id as string)
    .single();
  if (jobStatus?.status === "closed") {
    log.info({ matchId: m.id }, "send_followup: skipping (job closed)");
    return;
  }

  // Race guard: a newer reply may have arrived after this follow-up was
  // enqueued. If the latest analysis now says score_now or decline, drop it.
  const { data: latestIn } = await sb
    .from("conversations")
    .select("llm_analysis, received_at")
    .eq("match_id", m.id)
    .eq("direction", "in")
    .order("received_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const latestDecision = (latestIn?.llm_analysis as { decision?: string } | null)?.decision;
  if (latestDecision === "score_now" || latestDecision === "decline") {
    log.info(
      { matchId: m.id, latestDecision },
      "send_followup: skipping (latest reply decided otherwise)",
    );
    return;
  }

  const { data: convoRaw } = await sb
    .from("conversations")
    .select("direction, subject, body, message_id, in_reply_to, sent_at, received_at")
    .eq("match_id", m.id)
    .limit(20);
  // Sort chronologically by whichever timestamp is set on each row.
  const convo = (convoRaw ?? []).slice().sort((a, b) => {
    const ta = new Date((a.sent_at ?? a.received_at) as string).getTime();
    const tb = new Date((b.sent_at ?? b.received_at) as string).getTime();
    return ta - tb;
  });

  const transcript = convo.map((c) => ({
    direction: c.direction as "out" | "in",
    body: (c.body as string) ?? "",
  }));
  const lastInbound = [...convo].reverse().find((c) => c.direction === "in");
  const lastOutbound = [...convo].reverse().find((c) => c.direction === "out");

  const composed = await composeFollowUp({
    jd,
    ambiguities,
    priorTranscript: transcript,
    candidateName: candidate.name ?? null,
  });

  // Threading: reply to the most recent inbound message_id (or fall back to thread_id).
  const inReplyTo =
    (lastInbound?.message_id as string | null) ??
    (lastOutbound?.message_id as string | null) ??
    (m.thread_id as string | null) ??
    null;
  const refs = (convo ?? [])
    .map((c) => c.message_id as string | null)
    .filter((x): x is string => !!x);

  const subject = composed.subject.startsWith("Re:")
    ? composed.subject
    : `Re: ${composed.subject}`;

  const sent = await sendEmail({
    to: candidate.email,
    subject,
    body: composed.body,
    inReplyTo,
    references: refs,
  });

  log.info(
    { matchId: m.id, to: candidate.email, messageId: sent.messageId, inReplyTo },
    "send_followup: email sent",
  );

  await sb.from("conversations").insert({
    match_id: m.id,
    direction: "out",
    subject,
    body: composed.body,
    message_id: sent.messageId,
    in_reply_to: inReplyTo,
    sent_at: sent.acceptedAt,
  });

  await sb
    .from("matches")
    .update({
      status: "follow_up_sent",
      rounds_sent: (m.rounds_sent ?? 0) + 1,
      last_action_at: sent.acceptedAt,
    })
    .eq("id", m.id);
}
