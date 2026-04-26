# AI Job Agent

An autonomous talent-scouting and engagement agent for recruiters. Paste a job description, upload a candidate pool, and the system parses, embeds, scores, ranks, **emails real candidates**, **reads their replies**, **decides whether to follow up**, and lands a recruiter-ready shortlist scored on **Match** and **Interest**.

> A live demo of the agent doing the full loop — parse JD → score 30 candidates → auto-shortlist top matches → send personalised emails → read & analyse replies via IMAP → progress the pipeline — without a human in the loop after the JD is pasted.

---

## Table of contents

1. [What it does](#what-it-does)
2. [Architecture at a glance](#architecture-at-a-glance)
3. [Tech stack](#tech-stack)
4. [Getting started locally](#getting-started-locally)
5. [Required external setup](#required-external-setup)
6. [Database migrations](#database-migrations)
7. [Project layout](#project-layout)
8. [Environment variables](#environment-variables)
9. [Deployment](#deployment)
10. [Full architecture & agent design](DOCUMENTATION.md) — separate doc for the deep dive

---

## What it does

| Capability | How it works |
|---|---|
| **JD parsing** | OpenAI structured outputs extract title, level, must-have / nice-to-have skills, years_min, location, salary range, summary, responsibilities |
| **Candidate ingestion** | Drop PDFs / CSV / JSON / ZIPs. PDFs go through `pdf-parse` then GPT-4o-mini for structuring. Each profile gets a 1536-dim embedding (`text-embedding-3-small`) for vector search |
| **Auto-match new candidates** | Every newly uploaded candidate is automatically scored against every open job |
| **Match scoring with explainability** | Vector shortlist (top 30 by cosine similarity) → GPT-4o rerank with a strict numeric rubric → per-match score 0-100 plus `matched_skills`, `gaps`, `experience_fit`, and a written summary. Score is **cached per (job, candidate)** so re-runs are exactly stable |
| **Auto-shortlist** | Matches crossing a threshold (recruiter-set when auto-engage is on, `≥ 85%` otherwise) are promoted from `new → shortlisted` automatically |
| **Auto-engage** | When the recruiter enables auto-engage, qualifying matches are queued for outreach. The agent composes a personalised email (referencing matched skills + 4 standard interest questions) and sends it via Gmail SMTP |
| **Adaptive follow-ups** | Replies are picked up over IMAP, parsed, and analysed cumulatively. The agent extracts commitments (availability, notice period, salary, willingness to interview), decides `score_now` / `follow_up` / `decline`, and either fires a tailored follow-up email or finalises the **Interest Score** |
| **Pipeline stages per job** | Each match has its own pipeline state: `new → shortlisted → contacted → archived`. Stages are per-(job, candidate) so the same person can be Shortlisted on Job A and Archived on Job B |
| **Real-time UI** | Browser subscribes to Supabase Realtime. Match scores, status flips, transcript updates, and bounce flags appear live without refresh |
| **Bounce detection** | The IMAP poller recognises postmaster bounces, parses the failed recipient, and marks the candidate's email as invalid; UI surfaces an `invalid` badge and skips them in future outreach |
| **Adhoc messaging** | Recruiter can send arbitrary emails from the candidate drawer — threaded onto the existing conversation |
| **Resume preview** | One-click PDF preview via signed Supabase Storage URL in a modal |

---

## Architecture at a glance

```
┌──────────────────────┐         ┌─────────────────────────────────┐
│  Recruiter (browser) │ ───────▶│  Next.js 15 (Vercel)            │
│                      │         │  ├─ App Router pages            │
│                      │         │  ├─ API routes                  │
│                      │         │  └─ Server actions              │
└──────────────────────┘         └────────────┬────────────────────┘
                                              │ Supabase JS client
                                              ▼
                            ┌─────────────────────────────────────┐
                            │  Supabase                           │
                            │  ├─ Postgres + pgvector             │
                            │  ├─ Realtime (WebSocket)            │
                            │  └─ Storage (resume PDFs)           │
                            └────────────┬────────────────────────┘
                                         ▲
                                         │  read queue / write results
                                         │
┌────────────────────────────────────────┴─────────────────────────┐
│  Long-running worker (Railway / local tsx)                       │
│  ├─ Postgres-backed queue runner (FOR UPDATE SKIP LOCKED-style) │
│  ├─ IMAP poller (every 15s, imapflow + mailparser)              │
│  ├─ Email composer + sender (Gmail SMTP via Nodemailer)         │
│  ├─ Reply analyser (GPT-4o-mini, full transcript context)       │
│  └─ Bounce detection + retry-with-backoff                       │
└────────────────────┬─────────────────────────┬───────────────────┘
                     ▼                         ▼
              ┌────────────┐            ┌────────────┐
              │  Gmail     │            │  OpenAI    │
              │  IMAP+SMTP │            │  API       │
              └────────────┘            └────────────┘
```

Two processes:
- **Web** (Next.js) — UI, JD ingestion, candidate upload, match runs, drawer, modals
- **Worker** (Node `tsx`) — long-running queue + IMAP poller, sends emails, analyses replies, finalises scores

A full deep-dive on each subsystem lives in [DOCUMENTATION.md](DOCUMENTATION.md).

---

## Tech stack

| Concern | Choice |
|---|---|
| Frontend | Next.js 15 (App Router) + React 19 + TypeScript |
| Styling / motion | Tailwind CSS 3, custom design tokens (`lib/ui-tokens.ts`), [`motion`](https://motion.dev) (Framer Motion successor) for elegant transitions |
| Icons / fonts | Lucide React, Inter via `next/font/google` |
| Database | Supabase Postgres (`timestamptz`, JSONB, generated columns) + pgvector for embeddings |
| File storage | Supabase Storage (private bucket `resumes` + signed URLs) |
| LLM | OpenAI — `gpt-4o-2024-11-20` (reasoning), `gpt-4o-mini` (parsing & analysis), `text-embedding-3-small` (1536-dim vectors) |
| Structured outputs | OpenAI `response_format: zodResponseFormat()` with [Zod](https://zod.dev) schemas |
| Email | [`nodemailer`](https://nodemailer.com) (SMTP outbound) + [`imapflow`](https://imapflow.com) + [`mailparser`](https://nodemailer.com/extras/mailparser/) (IMAP inbound) |
| Resume parsing | `pdf-parse` for text, `papaparse` for CSV, JSON validation via Zod |
| Realtime | Supabase Realtime (Postgres `LISTEN/NOTIFY` over WebSocket) |
| Worker | Plain Node 20+ via `tsx`, deployed as a long-running Railway service |

---

## Getting started locally

```bash
# 1. Install dependencies
npm install

# 2. Copy the env template and fill in real values
cp .env.example .env.local

# 3. Apply the schema (see "Database migrations" below) in your Supabase SQL editor

# 4. Start the web app
npm run dev               # http://localhost:3000

# 5. In a SECOND terminal, start the worker
npm run worker:dev        # polls Gmail every 15s, drains the queue
```

You need three external services:
1. A Supabase project (free tier is fine)
2. An OpenAI API key
3. A Gmail account with 2-Step Verification + an [App Password](https://myaccount.google.com/apppasswords) (free)

---

## Required external setup

### 1. Supabase
- Create a project at [supabase.com](https://supabase.com)
- Open the SQL editor and run **all 11 migration files in order** (see [Database migrations](#database-migrations))
- In **Storage**, create a private bucket named `resumes`
- Copy `Project URL`, `service_role` key, and `anon` key from **Project Settings → API**

### 2. OpenAI
- Get an API key from [platform.openai.com](https://platform.openai.com)
- The agent uses `gpt-4o`, `gpt-4o-mini`, and `text-embedding-3-small`. Roughly **$0.05–0.20** per 100 candidates × 1 job (depends on resume length and follow-up depth)

### 3. Gmail
- Use a **dedicated** Gmail account (don't use your personal one — outreach mistakes are loud)
- Settings → Security → enable 2-Step Verification
- Create an [App Password](https://myaccount.google.com/apppasswords) — 16-character code goes into `GMAIL_APP_PASSWORD`
- Make sure IMAP is enabled in Gmail Settings → Forwarding and POP/IMAP

---

## Database migrations

Run these **in order** in Supabase's SQL editor:

```
supabase/migrations/
├── 0001_init.sql                  # core schema (jobs, candidates, matches, conversations, queue) + pgvector
├── 0002_match_function.sql        # legacy pgvector RPC (now unused; safe to skip if starting fresh)
├── 0003_auto_engage.sql           # adds jobs.auto_engage_threshold (default 55)
├── 0004_enable_realtime.sql       # registers matches+conversations with Supabase Realtime
├── 0005_job_status.sql            # adds jobs.status with check (open/closed)
├── 0006_auto_engage_toggle.sql    # adds jobs.auto_engage_enabled boolean
├── 0007_email_invalid.sql         # adds candidates.email_invalid + lowercases existing emails
├── 0008_pipeline_stage.sql        # legacy candidate-level pipeline_stage (now unused; safe to keep)
├── 0009_draft_status.sql          # extends jobs.status to allow 'draft'
├── 0010_realtime_candidates.sql   # registers candidates with Supabase Realtime (for bounce toasts)
└── 0011_match_pipeline_stage.sql  # the canonical per-match pipeline_stage (current model)
```

Each is idempotent and safe to re-run.

---

## Project layout

```
ai-job-agent/
├── app/                            # Next.js App Router
│   ├── api/                        # API routes (REST endpoints)
│   │   ├── candidates/
│   │   │   ├── route.ts            # GET list candidates
│   │   │   ├── upload/route.ts     # POST upload PDFs/CSV/JSON/ZIP
│   │   │   └── [id]/
│   │   │       ├── route.ts        # DELETE candidate (cascades)
│   │   │       ├── resume/route.ts # GET signed URL for resume PDF
│   │   │       ├── stage/route.ts  # PATCH candidate stage (legacy)
│   │   │       ├── merge/route.ts  # POST merge duplicate
│   │   │       └── confirm-distinct/route.ts
│   │   ├── jobs/
│   │   │   ├── route.ts            # GET list / POST create
│   │   │   ├── [id]/route.ts       # GET, PUT (edit JD), DELETE
│   │   │   ├── [id]/match/route.ts        # POST trigger match (cached)
│   │   │   ├── [id]/rescore/route.ts      # POST force re-score (invalidate)
│   │   │   ├── [id]/matches/route.ts      # GET match list
│   │   │   ├── [id]/engage/route.ts       # POST manual engage
│   │   │   ├── [id]/threshold/route.ts    # PATCH auto-engage threshold + enabled
│   │   │   ├── [id]/weights/route.ts      # PATCH match/interest weights
│   │   │   └── [id]/status/route.ts       # PATCH status (open/closed/draft)
│   │   ├── matches/[id]/
│   │   │   ├── route.ts            # DELETE single match
│   │   │   ├── stage/route.ts      # PATCH per-match pipeline_stage
│   │   │   ├── conversations/route.ts     # GET email transcript
│   │   │   └── message/route.ts    # POST ad-hoc message
│   │   └── search/route.ts         # GET nav search (jobs + candidates)
│   ├── candidates/page.tsx         # Candidate pool UI
│   ├── jobs/page.tsx               # Jobs index
│   ├── jobs/new/page.tsx           # Create-job form
│   ├── jobs/[id]/page.tsx          # Job detail (sidebar + matches + drawer)
│   ├── globals.css
│   └── layout.tsx
├── components/                     # React components
│   ├── Avatar.tsx                  # deterministic colour avatar
│   ├── BulkActionBar.tsx           # bulk-delete bar
│   ├── CandidateDrawer.tsx         # right-side slide-in profile + actions
│   ├── CandidateTable.tsx          # /candidates table
│   ├── DuplicatesModal.tsx         # same-email merge resolver
│   ├── EditJDModal.tsx             # edit JD with re-match
│   ├── EmptyState.tsx
│   ├── EngageButton.tsx            # "engage anyway" sub-threshold
│   ├── ExportCsvButton.tsx         # CSV download
│   ├── JobsSidebar.tsx             # left sidebar on job page
│   ├── JobStatusToggle.tsx         # draft/open/closed dropdown
│   ├── MatchTable.tsx              # central matches table with score bars
│   ├── Nav.tsx                     # top nav with search
│   ├── NavSearch.tsx               # global search dropdown
│   ├── Pagination.tsx
│   ├── ResumeButton.tsx            # PDF preview modal (portal-rendered)
│   ├── SendMessageModal.tsx        # ad-hoc message composer
│   ├── Skeleton.tsx                # loading skeletons
│   ├── ThresholdSlider.tsx         # auto-engage threshold + on/off
│   ├── Toast.tsx                   # toast provider + useToast hook
│   ├── TranscriptPanel.tsx         # email transcript with realtime
│   ├── UploadDropzone.tsx          # drag-drop upload
│   └── WeightSlider.tsx            # match vs interest weights
├── lib/                            # shared between web + worker via @/lib/*
│   ├── avatars.ts                  # initial+colour generator
│   ├── bounce.ts                   # bounce detection + parsing
│   ├── dates.ts                    # formatLocal, formatLocalShort
│   ├── db.ts                       # Supabase clients (server + browser singleton)
│   ├── email.ts                    # SMTP send wrapper
│   ├── env.ts                      # typed env getters
│   ├── imap.ts                     # IMAP fetch + quote stripping
│   ├── ingest/
│   │   ├── index.ts                # orchestrator (auto-match + duplicate detection)
│   │   ├── pdf.ts                  # pdf-parse wrapper
│   │   ├── csv.ts                  # papaparse + alias mapping
│   │   ├── json.ts                 # LinkedIn-style normaliser
│   │   └── zip.ts                  # zip extractor
│   ├── llm.ts                      # all OpenAI calls (parse, embed, rerank, compose, analyse)
│   ├── logger.ts                   # tiny console logger
│   ├── matching.ts                 # core match + auto-shortlist + auto-engage
│   ├── queue.ts                    # outreach_queue claim/done/retry helpers
│   ├── schemas.ts                  # Zod schemas for all structured outputs
│   └── ui-tokens.ts                # shared design tokens (STAGES, JOB_STATUS_*, etc.)
├── worker/src/                     # the long-running process
│   ├── index.ts                    # main loop: tick + inbound poll + retries
│   └── handlers/
│       ├── sendInitial.ts          # send first outreach email
│       ├── sendFollowup.ts         # send adaptive follow-up (with deferral)
│       ├── finalizeScore.ts        # compute Interest Score from analysis
│       └── inboundPoll.ts          # IMAP fetch + bounce + analyse + decide
├── supabase/migrations/            # all 11 SQL migrations
├── scripts/                        # one-off dev scripts
│   ├── set-candidate-email.ts
│   ├── mark-all-seen.ts
│   └── test-imap.ts
├── samples/                        # tiny CSV for smoke testing
└── DOCUMENTATION.md                # the full deep dive
```

---

## Environment variables

See `.env.example` for the full list. Required:

| Variable | Where used | Notes |
|---|---|---|
| `OPENAI_API_KEY` | web + worker | Bumped to `maxRetries: 5` in the SDK |
| `SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` | server-only (web API routes + worker) | **Never** expose to the browser |
| `NEXT_PUBLIC_SUPABASE_URL` + `NEXT_PUBLIC_SUPABASE_ANON_KEY` | browser (Realtime subscriptions) | Inlined into the client bundle |
| `GMAIL_USER` + `GMAIL_APP_PASSWORD` | worker | App password, not your real Gmail password |
| `GMAIL_IMAP_HOST` (default `imap.gmail.com`) | worker | |
| `GMAIL_SMTP_HOST` (default `smtp.gmail.com`) | worker | |
| `WORKER_POLL_INTERVAL_MS` | worker | Default 15000 (15s) |
| `WORKER_SHARED_SECRET` | future web→worker triggers | Currently unused but reserved |
| `MAX_OUTREACH_ROUNDS` | worker analyser | Default 3 |

---

## Deployment

### Web → Vercel
```bash
vercel --prod
```
Set the same env vars in Vercel's dashboard. The web side is fully serverless — no long-running processes.

### Worker → Railway
The worker must run continuously. `railway.json` already sets the start command to `npm run worker`. Connect the same repo, set env vars, deploy. Cost: ~$5/mo on the Hobby plan; scales fine for hundreds of candidates per recruiter.

> Heads up: tables `matches`, `conversations`, and `candidates` must be in the `supabase_realtime` publication for the live UI updates to work. Migrations 0004 and 0010 add them — re-run if you skipped these on first setup.

---

## See also

For the full design rationale — agent flow diagrams, scoring rubric details, embedding choices, IMAP threading by `Message-ID`, retry semantics, race-condition handling, security notes — read [**DOCUMENTATION.md**](DOCUMENTATION.md).
