import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { alertRecipient, formatPacific, sendAlertOnce, type AlertOutcome } from "@/lib/alerts";
import { STALE_HOURS, SILENT_NIGHTS, hoursSince } from "@/lib/health";
import { loadIntakeHealth } from "@/lib/healthServer";

export const dynamic = "force-dynamic";

// Rebuild Wave 1 task 2 (R02, D6). The alarm that cannot be silent.
//
// A SEPARATE Vercel Cron job, not a check inside the nightly GitHub Action: if
// the nightly never starts, nothing inside it can report that. It runs daily at
// 20:00 UTC (noon Pacific standard time), which is 13 hours after the nightly's
// 07:00 UTC start, so one missed night already puts the last success past 36
// hours by the time it looks.
//
// Three conditions, each alerted at most once a day (alert_log):
//   1. no successful nightly run in 36 hours;
//   2. a source that normally yields returned nothing three nights running;
//   3. total new-plus-seen volume fell by more than half against its 14-night median.
//
// With ALERT_TO unset it answers 500, never ok: an alarm with nowhere to ring
// is a failure, not a quiet night.
// Vercel Cron sends `Authorization: Bearer ${CRON_SECRET}` automatically.

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  if (!alertRecipient()) {
    console.error("heartbeat: ALERT_TO is not set, alarms have nowhere to go");
    return NextResponse.json({ ok: false, error: "ALERT_TO is not set, alarms cannot be delivered" }, { status: 500 });
  }
  const sb = getAdminSupabase();
  if (!sb) return NextResponse.json({ ok: false, error: "database not configured" }, { status: 500 });

  let health;
  try {
    health = await loadIntakeHealth(sb);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error("heartbeat: health read failed", message);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }

  const outcomes: Record<string, AlertOutcome> = {};

  if (health.stale) {
    const h = hoursSince(health.lastRunAt);
    outcomes.nightly_missed = await sendAlertOnce(sb, {
      condition: "nightly_missed",
      subject: "the nightly intake has not run",
      lines: [
        `No successful nightly run in the last ${STALE_HOURS} hours.`,
        `Last success: ${formatPacific(health.lastRunAt)}${Number.isFinite(h) ? ` (${Math.round(h)} hours ago)` : ""}.`,
        "Open GitHub, Actions, nightly-ingest to see the last run, or press Run workflow.",
      ],
      detail: { lastRunAt: health.lastRunAt },
    });
  }

  if (health.silent.length) {
    outcomes.source_silent = await sendAlertOnce(sb, {
      condition: "source_silent",
      subject: `${health.silent.length} source${health.silent.length === 1 ? "" : "s"} went quiet`,
      lines: [
        `These sources normally return events but returned nothing (or failed) ${SILENT_NIGHTS} nights running:`,
        ...health.silent.map((s) => `· ${s.label}`),
        "They stay switched on; nothing was paused. The cockpit's Sources list shows each one's last result, with a Pause button.",
      ],
      detail: { sources: health.silent.map((s) => s.key) },
    });
  }

  if (health.volume.collapsed) {
    outcomes.volume_collapse = await sendAlertOnce(sb, {
      condition: "volume_collapse",
      subject: "the intake volume dropped by more than half",
      lines: [
        `The night of ${health.volume.night} brought in ${health.volume.latest} listings.`,
        `The usual night (the median of the 14 before it) brings in ${health.volume.median}.`,
        "One or more sources probably changed their pages. The nightly report email lists each source's count.",
      ],
      detail: { ...health.volume },
    });
  }

  const failed = Object.values(outcomes).some((o) => o === "send_failed" || o === "log_failed" || o === "no_recipient");
  return NextResponse.json(
    {
      ok: !failed,
      level: health.level,
      lastRunAt: health.lastRunAt,
      stale: health.stale,
      silent: health.silent.map((s) => s.key),
      volume: health.volume,
      alerts: outcomes,
    },
    { status: failed ? 502 : 200 },
  );
}
