import { NextRequest, NextResponse } from "next/server";
import { supabaseServer } from "@/lib/db";

export const runtime = "nodejs";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  const sb = supabaseServer();
  const { data, error } = await sb
    .from("conversations")
    .select(
      "id, direction, subject, body, message_id, sent_at, received_at, llm_analysis",
    )
    .eq("match_id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  // Outbound rows have sent_at; inbound rows have received_at. Sort by whichever
  // is set (chronological), oldest first. Postgres can't COALESCE in .order().
  const sorted = (data ?? []).slice().sort((a, b) => {
    const ta = new Date((a.sent_at ?? a.received_at) as string).getTime();
    const tb = new Date((b.sent_at ?? b.received_at) as string).getTime();
    return ta - tb;
  });
  return NextResponse.json({ conversations: sorted });
}
