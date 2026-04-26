import { z } from "zod";

export const SalaryRangeSchema = z.object({
  min: z.number().nullable(),
  max: z.number().nullable(),
  currency: z.string().nullable(),
  period: z.enum(["yearly", "monthly", "hourly"]).nullable(),
});
export type SalaryRange = z.infer<typeof SalaryRangeSchema>;

export const ParsedJDSchema = z.object({
  title: z.string(),
  level: z.enum(["intern", "junior", "mid", "senior", "lead", "principal", "unspecified"]),
  must_have_skills: z.array(z.string()),
  nice_to_have_skills: z.array(z.string()),
  years_min: z.number().nullable(),
  location: z.string().nullable(),
  remote: z.enum(["onsite", "hybrid", "remote", "unspecified"]),
  salary_range: SalaryRangeSchema,
  responsibilities: z.array(z.string()),
  summary: z.string(),
});
export type ParsedJD = z.infer<typeof ParsedJDSchema>;

export const ExperienceItemSchema = z.object({
  company: z.string(),
  title: z.string(),
  start: z.string().nullable(),
  end: z.string().nullable(),
  description: z.string().nullable(),
});

export const ParsedProfileSchema = z.object({
  name: z.string().nullable(),
  email: z.string().nullable(),
  phone: z.string().nullable(),
  location: z.string().nullable(),
  years: z.number().nullable(),
  skills: z.array(z.string()),
  experience: z.array(ExperienceItemSchema),
  education: z.array(z.string()),
  summary: z.string(),
});
export type ParsedProfile = z.infer<typeof ParsedProfileSchema>;

export const MatchExplanationSchema = z.object({
  score: z.number().min(0).max(100),
  matched_skills: z.array(z.string()),
  gaps: z.array(z.string()),
  experience_fit: z.enum(["strong", "partial", "weak"]),
  summary: z.string(),
});
export type MatchExplanation = z.infer<typeof MatchExplanationSchema>;

export const CommitmentsSchema = z.object({
  availability: z.string().nullable(),
  notice_period_weeks: z.number().nullable(),
  salary_expectation: z.string().nullable(),
  willing_to_interview: z.enum(["yes", "no", "maybe"]).nullable(),
});
export type Commitments = z.infer<typeof CommitmentsSchema>;

export const ReplyAnalysisSchema = z.object({
  sentiment: z.enum(["enthusiastic", "positive", "neutral", "hesitant", "declining"]),
  enthusiasm_score: z.number().min(0).max(100),
  commitments: CommitmentsSchema,
  ambiguities: z.array(z.string()),
  decision: z.enum(["score_now", "follow_up", "decline"]),
});
export type ReplyAnalysis = z.infer<typeof ReplyAnalysisSchema>;

export const ComposedEmailSchema = z.object({
  subject: z.string(),
  body: z.string(),
});
export type ComposedEmail = z.infer<typeof ComposedEmailSchema>;
