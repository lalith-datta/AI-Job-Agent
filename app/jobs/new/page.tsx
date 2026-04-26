"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Nav } from "@/components/Nav";

const SAMPLE_JD = `Senior Backend Engineer

We're looking for a Senior Backend Engineer (5+ years) to join our platform team and own services that power our multi-tenant SaaS product.

Required skills: TypeScript or Go, PostgreSQL, AWS, distributed systems experience.
Nice to have: GraphQL, Kafka or other event streaming, Terraform/IaC.

You will: design service APIs, mentor mid-level engineers, drive reliability/observability work, and partner with product on roadmap.

Compensation: $160k-$210k base + equity. Remote-first within US/EU time zones.`;

export default function NewJobPage() {
  const router = useRouter();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/jobs", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ raw_jd: text }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed");
      router.push(`/jobs/${json.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unknown error");
      setBusy(false);
    }
  }

  return (
    <div>
      <Nav />
      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-6 fade-in">
        <header>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            New job
          </h1>
          <p className="text-slate-500 text-sm mt-1">
            Paste a job description. We&apos;ll parse, embed, and match it against
            your candidate pool.
          </p>
        </header>

        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={18}
          placeholder="Paste your JD here…"
          aria-label="Job description"
          className="w-full rounded-lg bg-white border border-slate-200 p-4 text-sm font-mono focus:outline-none focus:border-slate-900 placeholder:text-slate-400"
        />

        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={submit}
            disabled={busy || text.trim().length < 50}
            className="inline-flex items-center gap-2 rounded-md bg-slate-900 hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed px-4 py-2 text-sm font-medium text-white cursor-pointer transition-colors"
          >
            {busy && <Loader2 className="w-4 h-4 animate-spin" />}
            {busy ? "Parsing & embedding…" : "Create job"}
          </button>
          <button
            onClick={() => setText(SAMPLE_JD)}
            className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            Use sample JD
          </button>
        </div>

        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </div>
        )}
      </main>
    </div>
  );
}
