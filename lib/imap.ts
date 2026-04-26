import { ImapFlow } from "imapflow";
import { simpleParser } from "mailparser";
import { env } from "./env";
import { log } from "./logger";

export interface InboundMessage {
  uid: number;
  from: string;
  subject: string;
  text: string;
  messageId: string;
  inReplyTo: string | null;
  references: string[];
  date: Date;
}

function angleWrap(s: string | null | undefined): string | null {
  if (!s) return null;
  const t = s.trim();
  if (!t) return null;
  return t.startsWith("<") ? t : `<${t}>`;
}

/**
 * Strip quoted reply blocks. Handles "On ... wrote:" headers and "> "-prefixed
 * lines (the two patterns Gmail and most clients produce).
 */
export function stripQuoted(text: string): string {
  const lines = text.split(/\r?\n/);
  const out: string[] = [];
  for (const l of lines) {
    const t = l.trim();
    if (/^On\b.+\bwrote:\s*$/i.test(t)) break;
    if (/^-{2,}\s*Original Message\s*-{2,}$/i.test(t)) break;
    if (t.startsWith(">")) continue;
    out.push(l);
  }
  return out.join("\n").trim();
}

const IMAP_BATCH_SIZE = 10;
const IMAP_OP_TIMEOUT_MS = 15_000;

function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T> {
  return Promise.race([
    p,
    new Promise<T>((_, rej) =>
      setTimeout(() => rej(new Error(`${label} timed out after ${ms}ms`)), ms),
    ),
  ]);
}

export async function fetchUnseenInbound(): Promise<InboundMessage[]> {
  const client = new ImapFlow({
    host: env.gmailImapHost(),
    port: 993,
    secure: true,
    auth: { user: env.gmailUser(), pass: env.gmailAppPassword() },
    logger: false,
  });

  const out: InboundMessage[] = [];
  try {
    await withTimeout(client.connect(), IMAP_OP_TIMEOUT_MS, "imap.connect");
    await withTimeout(client.mailboxOpen("INBOX"), IMAP_OP_TIMEOUT_MS, "imap.mailboxOpen");

    // Pull at most IMAP_BATCH_SIZE per poll. Future polls drain the rest.
    const uids = await withTimeout(
      client.search({ seen: false }, { uid: true }),
      IMAP_OP_TIMEOUT_MS,
      "imap.search",
    );
    if (!uids || uids.length === 0) {
      return [];
    }
    const slice = uids.slice(0, IMAP_BATCH_SIZE);
    log.info({ totalUnseen: uids.length, fetching: slice.length }, "imap: search done");

    for (const uid of slice) {
      try {
        const fetched = await withTimeout(
          client.fetchOne(String(uid), { source: true }, { uid: true }),
          IMAP_OP_TIMEOUT_MS,
          `imap.fetchOne(${uid})`,
        );
        if (!fetched || !fetched.source) {
          log.warn({ uid }, "imap: empty source");
          continue;
        }
        const parsed = await simpleParser(fetched.source as Buffer);
        const messageId = angleWrap(parsed.messageId ?? null) ?? `<synth-${uid}@local>`;
        const inReplyTo = angleWrap(parsed.inReplyTo ?? null);
        const refs = Array.isArray(parsed.references)
          ? parsed.references
          : parsed.references
            ? [parsed.references]
            : [];
        out.push({
          uid: Number(uid),
          from: parsed.from?.text ?? "",
          subject: parsed.subject ?? "",
          text: parsed.text ?? "",
          messageId,
          inReplyTo,
          references: refs.map((r) => angleWrap(r)).filter((r): r is string => !!r),
          date: parsed.date ?? new Date(),
        });
        await withTimeout(
          client.messageFlagsAdd(String(uid), ["\\Seen"], { uid: true }),
          IMAP_OP_TIMEOUT_MS,
          `imap.flagsAdd(${uid})`,
        );
      } catch (err) {
        log.warn(
          { uid, err: err instanceof Error ? err.message : String(err) },
          "imap: per-message error (continuing)",
        );
      }
    }
  } finally {
    try {
      await withTimeout(client.logout(), 5_000, "imap.logout");
    } catch {
      // ignore
    }
  }
  return out;
}
