import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import { env } from "./env";
import {
  ComposedEmailSchema,
  MatchExplanationSchema,
  ParsedJDSchema,
  ParsedProfileSchema,
  ReplyAnalysisSchema,
  type ComposedEmail,
  type MatchExplanation,
  type ParsedJD,
  type ParsedProfile,
  type ReplyAnalysis,
} from "./schemas";

let _client: OpenAI | null = null;
function client(): OpenAI {
  // maxRetries: SDK auto-retries 429/5xx/network errors with exponential backoff.
  // Default is 2; bumped to 5 since the worker can afford the wall-time and we
  // want resilience against transient OpenAI hiccups.
  if (!_client) _client = new OpenAI({ apiKey: env.openaiApiKey(), maxRetries: 5 });
  return _client;
}

const MODELS = {
  reasoning: "gpt-4o-2024-11-20",
  fast: "gpt-4o-mini",
  embedding: "text-embedding-3-small",
} as const;

export const EMBEDDING_DIMS = 1536;

export async function embed(text: string): Promise<number[]> {
  const trimmed = text.slice(0, 8000);
  const res = await client().embeddings.create({
    model: MODELS.embedding,
    input: trimmed.length > 0 ? trimmed : "(empty)",
  });
  return res.data[0]!.embedding;
}

export async function parseResume(rawText: string): Promise<ParsedProfile> {
  const r = await client().beta.chat.completions.parse({
    model: MODELS.fast,
    messages: [
      {
        role: "system",
        content:
          "You extract structured candidate information from a resume. " +
          "Extract the email address with extreme accuracy — it is critical for outreach. " +
          "Use null for any field you cannot confidently determine. " +
          "Skills should be a flat list of normalized skill names (e.g., 'TypeScript', 'AWS', 'PostgreSQL').",
      },
      { role: "user", content: rawText.slice(0, 14000) },
    ],
    response_format: zodResponseFormat(ParsedProfileSchema, "profile"),
  });
  const parsed = r.choices[0]?.message.parsed;
  if (!parsed) throw new Error("parseResume: no parsed output");
  return parsed;
}

export async function parseJobDescription(rawJD: string): Promise<ParsedJD> {
  const r = await client().beta.chat.completions.parse({
    model: MODELS.reasoning,
    messages: [
      {
        role: "system",
        content:
          "Extract structured fields from a job description. " +
          "Distinguish must-have vs nice-to-have skills based on language ('required' / 'must have' / 'minimum' vs 'plus' / 'bonus' / 'nice to have'). " +
          "If salary is not stated, return null fields. Years_min is the minimum years of relevant experience.",
      },
      { role: "user", content: rawJD.slice(0, 14000) },
    ],
    response_format: zodResponseFormat(ParsedJDSchema, "jd"),
  });
  const parsed = r.choices[0]?.message.parsed;
  if (!parsed) throw new Error("parseJobDescription: no parsed output");
  return parsed;
}

export async function rerankMatch(
  parsedJD: ParsedJD,
  parsedProfile: ParsedProfile,
): Promise<MatchExplanation> {
  const r = await client().beta.chat.completions.parse({
    model: MODELS.reasoning,
    temperature: 0,
    seed: 42,
    messages: [
      {
        role: "system",
        content:
          "You are a senior technical recruiter scoring a candidate against a job. " +
          "Be deterministic — the same input MUST produce the same output every time.\n\n" +
          "Apply this RUBRIC strictly to compute the score (0-100):\n" +
          "  - Start at 50.\n" +
          "  - For each must-have skill the candidate clearly has: +10 (cap +50 from must-haves).\n" +
          "  - For each must-have skill the candidate is missing: -15.\n" +
          "  - For each nice-to-have they have: +3 (cap +12).\n" +
          "  - Years vs years_min (if specified):\n" +
          "      * candidate years >= years_min + 2 → +10\n" +
          "      * years_min <= candidate years < years_min + 2 → +5\n" +
          "      * candidate years < years_min → -15\n" +
          "  - Clamp final score to [0, 100] and round to the nearest integer.\n\n" +
          "Field rules:\n" +
          "  - matched_skills MUST be drawn ONLY from jd.must_have_skills or jd.nice_to_have_skills " +
          "and only include items the candidate clearly possesses (case-insensitive). " +
          "Do NOT invent matched skills.\n" +
          "  - gaps lists ONLY must-have skills the candidate is missing.\n" +
          "  - experience_fit: 'strong' if candidate years >= years_min + 2; " +
          "'partial' if within years_min..years_min+1; 'weak' if below years_min or years_min unknown and skills weak.\n" +
          "  - summary is 1-2 sentences citing the matched skills count, gaps, and experience fit.",
      },
      {
        role: "user",
        content: JSON.stringify({ jd: parsedJD, profile: parsedProfile }),
      },
    ],
    response_format: zodResponseFormat(MatchExplanationSchema, "match"),
  });
  const parsed = r.choices[0]?.message.parsed;
  if (!parsed) throw new Error("rerankMatch: no parsed output");
  return parsed;
}

export async function composeInitialEmail(args: {
  jd: ParsedJD;
  profile: ParsedProfile;
  matchExplanation: MatchExplanation;
  recruiterName?: string;
}): Promise<ComposedEmail> {
  const recruiterName = args.recruiterName ?? "Talent Team";
  const r = await client().beta.chat.completions.parse({
    model: MODELS.reasoning,
    messages: [
      {
        role: "system",
        content:
          "Write a warm, concise outbound recruiting email (120-180 words). Plain text, no markdown. " +
          "Open with a personalized line referencing 1-2 of the candidate's matched skills or experience. " +
          "Briefly describe the role (1-2 sentences). Then ask these four questions clearly numbered:\n" +
          "1) Are you open to exploring a new opportunity right now?\n" +
          "2) What is your earliest start date / notice period?\n" +
          "3) What are your compensation expectations? (Mention the role's range if available.)\n" +
          "4) Would you be open to a 30-minute intro call this week or next?\n" +
          `Sign off as ${recruiterName}. Subject must be specific and < 70 chars.`,
      },
      {
        role: "user",
        content: JSON.stringify({
          jd: args.jd,
          candidate: {
            name: args.profile.name,
            skills: args.profile.skills,
            summary: args.profile.summary,
          },
          why_a_match: args.matchExplanation.summary,
        }),
      },
    ],
    response_format: zodResponseFormat(ComposedEmailSchema, "email"),
  });
  const parsed = r.choices[0]?.message.parsed;
  if (!parsed) throw new Error("composeInitialEmail: no parsed output");
  return parsed;
}

export async function composeFollowUp(args: {
  jd: ParsedJD;
  ambiguities: string[];
  priorTranscript: { direction: "out" | "in"; body: string }[];
  candidateName: string | null;
  recruiterName?: string;
}): Promise<ComposedEmail> {
  const recruiterName = args.recruiterName ?? "Talent Team";
  const r = await client().beta.chat.completions.parse({
    model: MODELS.fast,
    temperature: 0.2,
    messages: [
      {
        role: "system",
        content:
          "You write follow-up emails on behalf of a recruiting team. Your output will be sent verbatim — be careful and warm.\n\n" +
          "INPUTS:\n" +
          "  - jd: structured job description — the ONLY legitimate source of facts about this role.\n" +
          "  - transcript: chronological email thread (out = recruiter, in = candidate).\n" +
          "  - unanswered: items the recruiter previously asked that the candidate hasn't answered cumulatively.\n" +
          "  - candidate_name\n\n" +
          "OUTPUT (80-150 words, plain text, no markdown):\n" +
          "1. ONE warm opening line acknowledging the candidate's last reply (not generic).\n" +
          "2. If their last reply asked any questions, address each one IN ORDER:\n" +
          "     a. If the answer is in the JD (level, location/remote, salary_range, must_have_skills, " +
          "nice_to_have_skills, responsibilities, summary), answer briefly and accurately using ONLY those JD facts.\n" +
          "     b. If the question is NOT covered by the JD (team culture, manager style, day-to-day specifics, " +
          "benefits beyond stated comp, interview process details, growth path, perks, etc.), DO NOT invent anything. " +
          "Reply with a line like:\n" +
          "        \"That's a great question — those details are best covered live. " +
          "Happy to set up a quick 30-minute call with our hiring HR / hiring manager so you can get the full picture.\"\n" +
          "       (Vary the wording naturally; the point is to defer to a live conversation.)\n" +
          "3. If 'unanswered' is non-empty, ask only those items as a short numbered list. NEVER repeat items the " +
          "candidate already answered anywhere in the transcript.\n" +
          "4. One-line warm close.\n\n" +
          "HARD RULES:\n" +
          "  - NEVER fabricate facts not present in the JD. When in doubt, defer to a live call.\n" +
          "  - NEVER ask the candidate questions they already answered.\n" +
          "  - NEVER answer the candidate's questions BY asking them another question.\n" +
          "  - Subject: prefix with 'Re: '. Keep < 70 chars.\n" +
          `  - Sign off as ${recruiterName}.`,
      },
      {
        role: "user",
        content: JSON.stringify({
          jd: args.jd,
          unanswered: args.ambiguities,
          transcript: args.priorTranscript,
          candidate_name: args.candidateName,
        }),
      },
    ],
    response_format: zodResponseFormat(ComposedEmailSchema, "email"),
  });
  const parsed = r.choices[0]?.message.parsed;
  if (!parsed) throw new Error("composeFollowUp: no parsed output");
  return parsed;
}

export async function analyzeReply(args: {
  jd: ParsedJD;
  /** Full chronological conversation: out = recruiter, in = candidate. Last entry should be the candidate's most recent reply. */
  transcript: { direction: "out" | "in"; body: string }[];
  roundsSent: number;
  maxRounds: number;
}): Promise<ReplyAnalysis> {
  // Truncate each body so we don't blow the context window on a long thread.
  const trimmed = args.transcript.slice(-12).map((t) => ({
    direction: t.direction,
    body: (t.body ?? "").slice(0, 4000),
  }));
  const r = await client().beta.chat.completions.parse({
    model: MODELS.fast,
    temperature: 0,
    messages: [
      {
        role: "system",
        content:
          "You are analyzing a recruiter ↔ candidate email thread. 'out' = recruiter; 'in' = candidate.\n\n" +
          "Extract CUMULATIVELY across the FULL transcript:\n" +
          "  - commitments.availability — earliest start date / availability info\n" +
          "  - commitments.notice_period_weeks — notice period in integer weeks (null if not stated)\n" +
          "  - commitments.salary_expectation — stated compensation expectation as a string\n" +
          "  - commitments.willing_to_interview — yes / no / maybe\n" +
          "Once the candidate has answered an item in ANY inbound message, treat it as answered for the rest of the analysis. " +
          "If the candidate updates an answer in a later message (e.g., revises salary), use the latest value.\n\n" +
          "ambiguities: list ONLY items the recruiter has asked about (in any outbound) that remain unanswered after the entire transcript. " +
          "Do NOT list items that have a cumulative answer above.\n\n" +
          "sentiment + enthusiasm_score (0-100): reflect the candidate's MOST RECENT inbound message only.\n\n" +
          "decision:\n" +
          "  - 'decline' if the candidate has clearly said no anywhere in the thread.\n" +
          "  - 'score_now' if all four key items (open to role, availability/notice, salary, interview) have a cumulative answer OR rounds_sent has reached max_rounds.\n" +
          "  - 'follow_up' otherwise (some items still unclear AND rounds remain).",
      },
      {
        role: "user",
        content: JSON.stringify({
          jd_summary: args.jd.summary,
          jd_salary: args.jd.salary_range,
          transcript: trimmed,
          rounds_sent: args.roundsSent,
          max_rounds: args.maxRounds,
        }),
      },
    ],
    response_format: zodResponseFormat(ReplyAnalysisSchema, "analysis"),
  });
  const parsed = r.choices[0]?.message.parsed;
  if (!parsed) throw new Error("analyzeReply: no parsed output");
  return parsed;
}

/** Build the text used for embedding a candidate. */
export function profileEmbeddingText(p: ParsedProfile): string {
  const exp = p.experience
    .map((e) => `${e.title ?? ""} at ${e.company ?? ""}`.trim())
    .filter(Boolean)
    .join("; ");
  const parts = [
    p.summary,
    p.skills.length ? `Skills: ${p.skills.join(", ")}` : "",
    exp ? `Experience: ${exp}` : "",
    p.education.length ? `Education: ${p.education.join("; ")}` : "",
    p.years != null ? `Total years: ${p.years}` : "",
  ].filter(Boolean);
  return parts.join("\n");
}

/** Build the text used for embedding a job description. */
export function jdEmbeddingText(jd: ParsedJD): string {
  return [
    `Title: ${jd.title}`,
    `Level: ${jd.level}`,
    `Must-haves: ${jd.must_have_skills.join(", ")}`,
    jd.nice_to_have_skills.length ? `Nice-to-haves: ${jd.nice_to_have_skills.join(", ")}` : "",
    jd.years_min != null ? `Min years: ${jd.years_min}` : "",
    `Summary: ${jd.summary}`,
    `Responsibilities: ${jd.responsibilities.join("; ")}`,
  ]
    .filter(Boolean)
    .join("\n");
}
