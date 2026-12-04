// Rebuild Wave 4, task R1. The early alarm: at 09:00 UTC, if no nightly intake
// has started since 19:00 UTC the evening before, tell Jim the same morning
// rather than waiting for the 36-hour heartbeat. The nightly writes a
// source_runs row as it reads each source, so its first row is the start.
// The 14-hour window matches the workflow guard: a run the guard skipped
// because one already ran that evening is not a missed night.

import type { SupabaseClient } from "@supabase/supabase-js";
import { formatPacific, sendAlertOnce, type AlertOutcome } from "@/lib/alerts";
import { workflowRunsUrl } from "@/lib/githubActions";

export const START_WINDOW_HOURS = 14;

export async function latestRunStart(sb: SupabaseClient): Promise<string | null> {
  const { data, error } = await sb
    .from("source_runs")
    .select("started_at")
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`source_runs read failed: ${error.message}`);
  return (data?.started_at as string | undefined) ?? null;
}

export function startedInWindow(lastStart: string | null, now: Date = new Date()): boolean {
  if (!lastStart) return false;
  const t = Date.parse(lastStart);
  return Number.isFinite(t) && now.getTime() - t <= START_WINDOW_HOURS * 3_600_000;
}

export async function checkNightlyStarted(
  sb: SupabaseClient,
  now: Date = new Date(),
): Promise<{ started: boolean; lastStart: string | null; alert?: AlertOutcome }> {
  const lastStart = await latestRunStart(sb);
  if (startedInWindow(lastStart, now)) return { started: true, lastStart };
  const alert = await sendAlertOnce(sb, {
    condition: "nightly_not_started",
    subject: "the nightly intake has not started",
    lines: [
      "No nightly intake has started since last evening. Vercel starts it at 07:17 UTC and GitHub's schedule is the backup.",
      `Last start: ${formatPacific(lastStart)}.`,
      `Open the runs page to see what happened, or press Run workflow there: ${workflowRunsUrl()}`,
    ],
    detail: { lastStart },
  });
  return { started: false, lastStart, alert };
}
