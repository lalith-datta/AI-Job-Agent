import nodemailer, { type Transporter } from "nodemailer";
import { env } from "./env";

let _transport: Transporter | null = null;

export function transport(): Transporter {
  if (!_transport) {
    _transport = nodemailer.createTransport({
      host: env.gmailSmtpHost(),
      port: 465,
      secure: true,
      auth: { user: env.gmailUser(), pass: env.gmailAppPassword() },
    });
  }
  return _transport;
}

export interface SendArgs {
  to: string;
  subject: string;
  body: string;
  inReplyTo?: string | null;
  references?: string[];
}

export interface SendResult {
  messageId: string;
  envelopeMessageId: string | null;
  acceptedAt: string;
}

export async function sendEmail(args: SendArgs): Promise<SendResult> {
  const headers: Record<string, string> = {};
  if (args.inReplyTo) headers["In-Reply-To"] = args.inReplyTo;
  if (args.references && args.references.length) {
    headers["References"] = args.references.join(" ");
  }
  const info = await transport().sendMail({
    from: env.gmailUser(),
    to: args.to,
    subject: args.subject,
    text: args.body,
    headers,
  });
  return {
    messageId: info.messageId ?? "",
    envelopeMessageId: info.envelope?.from ?? null,
    acceptedAt: new Date().toISOString(),
  };
}
