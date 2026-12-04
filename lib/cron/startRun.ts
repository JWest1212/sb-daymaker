// Rebuild Wave 4, task R1 (spec section 3, item 17). Vercel cron starts the two
// GitHub jobs on time: the nightly intake at 07:17 UTC and the Wednesday
// edition draft at 19:43 UTC. GitHub's own schedule stays as the backup; the
// workflow's guard job skips whichever copy starts second. A dispatch GitHub
// refuses (a missing or expired token) alerts Jim at once, and the backup
// schedule still runs that night.

import { NextResponse, type NextRequest } from "next/server";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "@/lib/supabaseAdmin";
import { sendAlertOnce } from "@/lib/alerts";
import { dispatchWorkflow, workflowRunsUrl, type DispatchResult, type TimerKind } from "@/lib/githubActions";

export function cronAuthorized(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  return !!secret && req.headers.get("authorization") === `Bearer ${secret}`;
}

const LABEL: Record<TimerKind, string> = {
  nightly: "the nightly intake",
  edition: "the Wednesday edition draft",
};

/** Dispatch one timer run; on failure, alert once a day per kind. */
export async function startTimerRun(
  kind: TimerKind,
  deps: { dispatch?: (inputs: Record<string, string>) => Promise<DispatchResult>; sb?: SupabaseClient | null } = {},
): Promise<{ ok: boolean; kind: TimerKind; error?: string; alert?: string }> {
  const dispatch = deps.dispatch ?? dispatchWorkflow;
  const result = await dispatch({ timer: kind });
  if (result.ok) return { ok: true, kind };

  const sb = deps.sb === undefined ? getAdminSupabase() : deps.sb;
  let alert: string | undefined;
  if (sb) {
    alert = await sendAlertOnce(sb, {
      condition: `timer_dispatch_failed_${kind}`,
      subject: `Vercel could not start ${LABEL[kind]}`,
      lines: [
        `GitHub refused the request to start ${LABEL[kind]}: ${result.error}`,
        "GitHub's own schedule is the backup and should still start it, usually late.",
        "The usual cause is the GITHUB_DISPATCH_TOKEN in Vercel: expired, deleted on GitHub, or missing. Making a new token and pasting it into Vercel fixes it.",
        `Runs: ${workflowRunsUrl()}`,
      ],
      detail: { kind, error: result.error },
    });
  }
  return { ok: false, kind, error: result.error, alert };
}

export async function timerRoute(req: NextRequest, kind: TimerKind) {
  if (!cronAuthorized(req)) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const out = await startTimerRun(kind);
  return NextResponse.json(out, { status: out.ok ? 200 : 502 });
}
