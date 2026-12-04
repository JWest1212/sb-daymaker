import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { sendEdition } from "@/lib/edition/send";
import { sbDay } from "@/lib/explore";
import { isThursday } from "@/lib/edition/window";

export const dynamic = "force-dynamic";
// The send renders once and checks each pick's link by request: give it room.
export const maxDuration = 120;

// Rebuild Wave 5, task 1 (E2). Vercel Cron, Thursday 15:00 UTC (vercel.json):
// 07:00 Pacific standard time, 08:00 in daylight time (Vercel Cron is UTC
// only, the same tradeoff every cron here accepts). The edition is dated the
// Thursday it goes out, so today's row is the one to send. Sending to the list
// stays switched off until Jim approves Gate D (lib/edition/send.ts).
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const sb = getAdminSupabase();
  if (!sb) return NextResponse.json({ ok: false, error: "not configured" }, { status: 500 });

  const today = sbDay(Date.now());
  if (!isThursday(today)) return NextResponse.json({ ok: true, sent: 0, skipReason: "not Thursday" });
  const result = await sendEdition(sb, today);
  return NextResponse.json(result);
}
