// lib/desk/sources.ts
//
// Rebuild Wave 7 (C6, task 4). The cockpit's sources list: each source's name,
// its last result, and whether it runs (pause or resume). Working, paused and
// silent agree with the health line (lib/health.ts). Server only.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { SILENT_NIGHTS, LOOKBACK_NIGHTS, silentSources } from "../health";
import { loadRecentRuns } from "../healthServer";
import { cleanText } from "../text/stripEmDash";
import { whenLabel } from "./rules";

export type SourceGroup = "silent" | "working" | "paused" | "other";

export interface DeskSource {
  key: string;
  label: string;
  status: string;
  group: SourceGroup;
  /** One sentence: when it last ran and what it brought. */
  last: string;
  canToggle: boolean;
}

export interface LastRun {
  started_at: string;
  ok: boolean | null;
  fetched: number | null;
  published_count?: number | null;
  error?: string | null;
}

/** The last result in words. Pure. */
export function lastResultWords(run: LastRun | null): string {
  if (!run) return "No run in the last two weeks.";
  const when = whenLabel(run.started_at);
  if (!run.ok) return `${when}: failed${run.error ? ` (${cleanText(run.error.slice(0, 90))})` : ""}.`;
  const n = run.fetched ?? 0;
  if (n === 0) return `${when}: ran, found nothing.`;
  const pub = run.published_count ?? null;
  return `${when}: found ${n} listing${n === 1 ? "" : "s"}${pub != null && pub > 0 ? `, ${pub} published` : ""}.`;
}

const GROUP_ORDER: Record<SourceGroup, number> = { silent: 0, working: 1, paused: 2, other: 3 };

export async function loadDeskSources(sb: SupabaseClient, nowMs: number = Date.now()): Promise<DeskSource[]> {
  const [srcRes, runs, lastRes] = await Promise.all([
    sb.from("sources").select("key, label, status"),
    loadRecentRuns(sb, SILENT_NIGHTS + LOOKBACK_NIGHTS + 3),
    sb
      .from("source_runs")
      .select("source, started_at, ok, fetched, published_count, error")
      .gte("started_at", new Date(nowMs - 14 * 86_400_000).toISOString())
      .order("started_at", { ascending: false })
      .limit(1000),
  ]);
  if (srcRes.error) throw new Error(srcRes.error.message);
  const sources = (srcRes.data ?? []) as { key: string; label: string; status: string }[];
  const active = sources.filter((s) => s.status === "active").map((s) => s.key);
  const silent = new Set(silentSources(runs, active));
  const lastBy = new Map<string, LastRun>();
  for (const r of (lastRes.data ?? []) as (LastRun & { source: string })[]) {
    if (!lastBy.has(r.source)) lastBy.set(r.source, r);
  }

  return sources
    .map((s): DeskSource => {
      const group: SourceGroup =
        s.status === "active" ? (silent.has(s.key) ? "silent" : "working") : s.status === "paused" ? "paused" : "other";
      return {
        key: s.key,
        label: cleanText(s.label) ?? s.key,
        status: s.status,
        group,
        last: lastResultWords(lastBy.get(s.key) ?? null),
        canToggle: s.status === "active" || s.status === "paused",
      };
    })
    .sort((a, b) => GROUP_ORDER[a.group] - GROUP_ORDER[b.group] || a.label.localeCompare(b.label));
}
