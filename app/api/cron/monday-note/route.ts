import { NextResponse, type NextRequest } from "next/server";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import {
  alertRecipient, claimAlertSlot, formatPacific, pacificDate, releaseAlertSlot, renderAlertEmail,
} from "@/lib/alerts";
import { sendEmail } from "@/lib/email";
import {
  WEEKLY_TARGET, countErrorsSince, countLiveNext7Days, latestBackup, loadIntakeHealth,
} from "@/lib/healthServer";
import { loadEditionStats, statsLine } from "@/lib/edition/stats";

export const dynamic = "force-dynamic";

// Rebuild Wave 1 task 3 (section 3 item 2 of the spec). One short note every
// Monday morning so silence is trustworthy: if the alarms said nothing all
// week and this arrives, all is well. Scheduled for 15:00 UTC Monday, which is
// 07:00 Pacific standard time (08:00 in daylight time; Vercel Cron is UTC).
// Wave 5 adds the four email numbers (readers, opened, clicked, top event).
// At most one note per Monday (alert_log condition "monday_note").

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization");
  if (!secret || auth !== `Bearer ${secret}`) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }
  const to = alertRecipient();
  if (!to) return NextResponse.json({ ok: false, error: "ALERT_TO is not set" }, { status: 500 });
  const sb = getAdminSupabase();
  if (!sb) return NextResponse.json({ ok: false, error: "database not configured" }, { status: 500 });

  const now = new Date();
  let lines: string[];
  let allClear: boolean;
  try {
    const weekAgo = new Date(now.getTime() - 7 * 86_400_000).toISOString();
    const [health, live, errors, backup, email] = await Promise.all([
      loadIntakeHealth(sb, now),
      countLiveNext7Days(sb, now),
      countErrorsSince(sb, weekAgo),
      latestBackup(sb),
      loadEditionStats(sb, now).catch(() => null),
    ]);
    const liveOk = live >= WEEKLY_TARGET.min;
    allClear = health.level === "green" && liveOk && (errors ?? 0) === 0;
    const totalSources = health.counts.active + health.counts.paused;
    lines = [
      `Last nightly run: ${formatPacific(health.lastRunAt)}${health.stale ? " (more than 36 hours ago)" : ""}.`,
      `Events live in the next 7 days: ${live} (target ${WEEKLY_TARGET.min} to ${WEEKLY_TARGET.max}).`,
      `Sources working: ${health.workingLatestNight} of ${totalSources}` +
        (health.counts.silent ? `, ${health.counts.silent} gone quiet` : "") +
        (health.counts.paused ? `, ${health.counts.paused} paused` : "") + ".",
      errors == null ? "Site errors this week: not counted yet (the error table is not set up)." : `Site errors this week: ${errors}.`,
      backup ? `Latest backup: ${backup.name.replace(/^sbd-backup-|\.json\.gz$/g, "")}.` : "Latest backup: none yet.",
      // Rebuild Wave 5 (E11): readers, opened, clicked, most-clicked event.
      statsLine(email),
    ];
  } catch (err) {
    allClear = false;
    lines = [`The health check itself failed: ${err instanceof Error ? err.message : String(err)}.`];
  }

  const day = pacificDate(now);
  const claim = await claimAlertSlot(sb, "monday_note", day);
  if (claim === "taken") return NextResponse.json({ ok: true, sent: false, reason: "already sent today" });
  if (claim === "failed") return NextResponse.json({ ok: false, error: "alert_log not writable" }, { status: 500 });

  const subject = allClear ? "Monday note: all clear" : "Monday note: needs a look";
  const { html, text } = renderAlertEmail(subject, lines, "SB Daymaker Monday note. One a week, every Monday morning.");
  const sent = await sendEmail({ to, subject: `SB Daymaker ${subject}`, html, text });
  if (!sent) {
    await releaseAlertSlot(sb, "monday_note", day);
    return NextResponse.json({ ok: false, error: "note failed to send" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, sent: true, allClear, lines });
}
