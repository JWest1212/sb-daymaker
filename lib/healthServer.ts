// lib/healthServer.ts
//
// Rebuild Wave 1 (R02, N01, task 3). Reads the facts lib/health.ts judges:
// recent source runs, source states, the live-events count, errors and the
// latest backup. Server only (service-role client).

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { pacificDate } from "./alerts";
import {
  LOOKBACK_NIGHTS, SILENT_NIGHTS, intakeLevel, isStale, lastSuccessfulRunAt, silentSources, volumeCheck,
  type HealthLevel, type RunLite, type SourceCounts, type VolumeCheck,
} from "./health";

const PAGE = 1000;

/** Every source_runs row that started in the last `days` days, paged past
 *  PostgREST's 1,000-row ceiling. */
export async function loadRecentRuns(sb: SupabaseClient, days: number): Promise<RunLite[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const out: RunLite[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from("source_runs")
      .select("source, started_at, finished_at, fetched, qualified, ok")
      .gte("started_at", since)
      .order("started_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`source_runs read failed: ${error.message}`);
    out.push(...((data ?? []) as RunLite[]));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** The newest successful run ever, for when nothing ran inside the window. */
async function loadLastSuccessEver(sb: SupabaseClient): Promise<string | null> {
  const { data } = await sb
    .from("source_runs")
    .select("finished_at, started_at")
    .eq("ok", true)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  return (data?.finished_at as string) ?? (data?.started_at as string) ?? null;
}

export interface IntakeHealth {
  level: HealthLevel;
  lastRunAt: string | null;
  stale: boolean;
  counts: SourceCounts;
  silent: { key: string; label: string }[];
  volume: VolumeCheck;
  /** Active sources that returned at least one listing on the latest night. */
  workingLatestNight: number;
}

export async function loadIntakeHealth(sb: SupabaseClient, now: Date = new Date()): Promise<IntakeHealth> {
  const [runs, sourcesRes] = await Promise.all([
    loadRecentRuns(sb, SILENT_NIGHTS + LOOKBACK_NIGHTS + 3),
    sb.from("sources").select("key, label, status"),
  ]);
  if (sourcesRes.error) throw new Error(`sources read failed: ${sourcesRes.error.message}`);
  const sources = (sourcesRes.data ?? []) as { key: string; label: string; status: string }[];
  const active = sources.filter((s) => s.status === "active");

  const lastRunAt = lastSuccessfulRunAt(runs) ?? (await loadLastSuccessEver(sb));
  const silentKeys = silentSources(runs, active.map((s) => s.key));
  const labelOf = new Map(sources.map((s) => [s.key, s.label]));
  const volume = volumeCheck(runs);

  let workingLatestNight = 0;
  if (volume.night) {
    const activeKeys = new Set(active.map((s) => s.key));
    const working = new Set<string>();
    for (const r of runs) {
      if (r.ok && (r.fetched ?? 0) > 0 && activeKeys.has(r.source) && pacificDate(new Date(r.started_at)) === volume.night) {
        working.add(r.source);
      }
    }
    workingLatestNight = working.size;
  }

  const counts: SourceCounts = {
    active: active.length,
    paused: sources.filter((s) => s.status === "paused").length,
    retired: sources.filter((s) => s.status === "retired").length,
    silent: silentKeys.length,
  };
  return {
    level: intakeLevel({ lastRunAt, silent: silentKeys.length, collapsed: volume.collapsed, now }),
    lastRunAt,
    stale: isStale(lastRunAt, now),
    counts,
    silent: silentKeys.map((key) => ({ key, label: labelOf.get(key) ?? key })),
    volume,
    workingLatestNight,
  };
}

/** D8 target for distinct events a week. */
export const WEEKLY_TARGET = { min: 150, max: 250 } as const;

/** Published, public, dated events starting in the next 7 days (the same
 *  public rules as the feed: not civic, not hidden by quality tier 3). */
export async function countLiveNext7Days(sb: SupabaseClient, now: Date = new Date()): Promise<number> {
  const end = new Date(now.getTime() + 7 * 86_400_000).toISOString();
  const { count, error } = await sb
    .from("things")
    .select("id", { count: "exact", head: true })
    .eq("status", "published")
    .eq("happening_tier", 1)
    .not("is_civic", "is", true)
    .or("quality_tier.is.null,quality_tier.neq.3")
    .gte("starts_at", now.toISOString())
    .lt("starts_at", end);
  if (error) throw new Error(`live count failed: ${error.message}`);
  return count ?? 0;
}

/** Rows in error_log since `sinceIso`, or null when the table is not there yet. */
export async function countErrorsSince(sb: SupabaseClient, sinceIso: string): Promise<number | null> {
  const { count, error } = await sb.from("error_log").select("id", { count: "exact", head: true }).gte("created_at", sinceIso);
  if (error) return null;
  return count ?? 0;
}

/** Name and date of the newest weekly backup in the private bucket, or null. */
export async function latestBackup(sb: SupabaseClient): Promise<{ name: string; createdAt: string | null } | null> {
  const { data, error } = await sb.storage.from("backups").list("", { limit: 100, sortBy: { column: "name", order: "desc" } });
  if (error || !data) return null;
  const file = data.find((f) => /^sbd-backup-\d{4}-\d{2}-\d{2}\.json\.gz$/.test(f.name));
  return file ? { name: file.name, createdAt: (file.created_at as string | undefined) ?? null } : null;
}
