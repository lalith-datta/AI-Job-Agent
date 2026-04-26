import { supabaseServer } from "@/lib/db";
import { fetchUnseenInbound, stripQuoted } from "@/lib/imap";
import { analyzeReply } from "@/lib/llm";
import { enqueue } from "@/lib/queue";
import { env } from "@/lib/env";
import { ParsedJDSchema } from "@/lib/schemas";
import { log } from "@/lib/logger";
import { isBounce, extractBouncedAddress } from "@/lib/bounce";

export async function inboundPoll(): Promise<void> {
  const messages = await fetchUnseenInbound();
  if (!messages.length) return;
  log.info({ count: messages.length }, "inbound: fetched unseen");

  const sb = supabaseServer();
  for (const m of messages) {
    // Bounce detection: postmaster / mailer-daemon notices, "Delivery Status
    // Notification (Failure)", etc. Mark the candidate's email as invalid so
    // we stop trying to reach them.
    if (isBounce(m.from, m.subject)) {
      const addr = extractBouncedAddress(m.text);
      if (addr) {
        const { data: marked } = await sb
          .from("candidates")
          .update({ email_invalid: true })
          .eq("email", addr)
          .select("id, name");
        log.warn(
          { addr, marked: marked?.length ?? 0, subject: m.subject },
          "inbound: bounce detected, marked email as invalid",
        );
      } else {
        log.warn(
          { subject: m.subject, from: m.from },
          "inbound: bounce detected but no recipient parsed",
        );
      }
      continue;
    }

    if (!m.inReplyTo) {
      log.debug({ from: m.from, subject: m.subject }, "inbound: no In-Reply-To, skipping");
      continue;
    }

    const { data: parentConv } = await sb
      .from("conversations")
      .select("match_id")
      .eq("message_id", m.inReplyTo)
      .maybeSingle();
    if (!parentConv) {
      log.debug({ inReplyTo: m.inReplyTo, from: m.from }, "inbound: no matching outbound");
      continue;
    }
    const matchId = parentConv.match_id as string;

    const { data: dup } = await sb
      .from("conversations")
      .select("id")
      .eq("message_id", m.messageId)
      .maybeSingle();
    if (dup) {
      log.debug({ messageId: m.messageId }, "inbound: already ingested, skipping");
      continue;
    }

    // Truncate huge replies so we don't push GPT past its context window.
    const cleanBody = stripQuoted(m.text).slice(0, 12000);
    const { data: inserted, error: insErr } = await sb
      .from("conversations")
      .insert({
        match_id: matchId,
        direction: "in",
        subject: m.subject,
        body: cleanBody,
        message_id: m.messageId,
        in_reply_to: m.inReplyTo,
        received_at: m.date.toISOString(),
      })
      .select("id")
      .single();
    if (insErr || !inserted) {
      log.error({ err: insErr?.message }, "inbound: insert conversation failed");
      continue;
    }

    const { data: matchRow } = await sb
      .from("matches")
      .select("rounds_sent, job:jobs ( parsed_jd )")
      .eq("id", matchId)
      .single();
    if (!matchRow) continue;
    const jobRow = Array.isArray(matchRow.job) ? matchRow.job[0] : matchRow.job;
    const jd = ParsedJDSchema.parse(jobRow!.parsed_jd);

    // Fetch full conversation history so the analyzer can detect cumulative
    // commitments. Without this the analyzer sees only the latest reply and
    // re-asks for items the candidate already answered in earlier rounds.
    const { data: convoRaw } = await sb
      .from("conversations")
      .select("direction, body, sent_at, received_at")
      .eq("match_id", matchId);
    const fullTranscript = (convoRaw ?? [])
      .slice()
      .sort((a, b) => {
        const ta = new Date((a.sent_at ?? a.received_at) as string).getTime();
        const tb = new Date((b.sent_at ?? b.received_at) as string).getTime();
        return ta - tb;
      })
      .map((c) => ({
        direction: c.direction as "out" | "in",
        body: (c.body as string) ?? "",
      }));

    let analysis;
    try {
      analysis = await analyzeReply({
        jd,
        transcript: fullTranscript,
        roundsSent: matchRow.rounds_sent ?? 0,
        maxRounds: env.maxOutreachRounds(),
      });
    } catch (err) {
      log.error(
        { matchId, err: err instanceof Error ? err.message : String(err) },
        "inbound: analyzeReply failed",
      );
      continue;
    }

    log.info(
      {
        matchId,
        sentiment: analysis.sentiment,
        enthusiasm: analysis.enthusiasm_score,
        decision: analysis.decision,
        ambiguities: analysis.ambiguities.length,
      },
      "inbound: analyzed",
    );

    await sb.from("conversations").update({ llm_analysis: analysis }).eq("id", inserted.id);

    await sb
      .from("matches")
      .update({ status: "replied", last_action_at: new Date().toISOString() })
      .eq("id", matchId);

    const rounds = matchRow.rounds_sent ?? 0;
    const max = env.maxOutreachRounds();
    if (analysis.decision === "follow_up" && rounds < max) {
      await enqueue(matchId, "send_followup", { ambiguities: analysis.ambiguities });
    } else {
      await enqueue(matchId, "finalize_score");
    }
  }
}
