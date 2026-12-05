import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { cronAuthorized } from "@/lib/cron/startRun";
import { checkNightlyStarted } from "@/lib/cron/nightlyStarted";

export const dynamic = "force-dynamic";

// Rebuild Wave 4, task R1. Part of the heartbeat: Vercel cron, daily 09:00 UTC.
// Alerts Jim when no nightly intake has started (lib/cron/nightlyStarted.ts).
export async function GET(req: NextRequest) {
  if (!cronAuthorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const sb = getAdminSupabase();
  if (!sb) return NextResponse.json({ ok: false, error: "database not configured" }, { status: 500 });
  try {
    const out = await checkNightlyStarted(sb);
    const failed = out.alert === "send_failed" || out.alert === "log_failed" || out.alert === "no_recipient";
    return NextResponse.json({ ok: !failed, ...out }, { status: failed ? 502 : 200 });
  } catch (err) {
    return NextResponse.json({ ok: false, error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
