import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/db";
import { createJobFromRawJD } from "@/lib/matching";
import { log } from "@/lib/logger";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function GET() {
  const sb = supabaseServer();
  const { data, error } = await sb
    .from("jobs")
    .select("id, title, parsed_jd, status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ jobs: data });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as { raw_jd?: string };
    const rawJD = (body.raw_jd ?? "").trim();
    if (rawJD.length < 50) {
      return NextResponse.json(
        { error: "JD too short — paste at least 50 chars" },
        { status: 400 },
      );
    }
    const id = await createJobFromRawJD(rawJD);
    return NextResponse.json({ id });
  } catch (err) {
    log.error({ err }, "create job failed");
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unknown error" },
      { status: 500 },
    );
  }
}
