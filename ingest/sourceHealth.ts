// ingest/sourceHealth.ts
//
// Rebuild Wave 1, task 4 (R03). The rule that replaced auto-pause.
//
// The old rule paused a source after five RUNS that landed nothing NEW, which
// switched off healthy sources whose listings simply had not changed (26 of
// them by December 2026). This one reacts only when a source returns nothing
// at all or errors, counts NIGHTS rather than runs, and never pauses anything:
// a silent source is listed in the nightly report, and the heartbeat alarm
// (app/api/cron/heartbeat) emails about it from the same database rows.
//
// A "night" is the America/Los_Angeles calendar date a run started on. Several
// runs in one night (a scheduled run plus a manual one) count once: the night
// is empty only when every run that night fetched nothing or errored. These
// are the same definitions lib/health.ts uses for the heartbeat, so the
// nightly report and the alarm agree.
//
// Pure. The caller (ingest/steps/report.ts) reads the history and writes the
// result to the sources row.

import { sbDateKey } from './tz';

/** Empty nights in a row before a source counts as silent. */
export const SILENT_NIGHTS = 3;
/** A silent source must normally yield: it fetched something on at least this
 *  many of the LOOKBACK_NIGHTS nights before the empty ones. */
export const NORMALLY_YIELDS_NIGHTS = 3;
export const LOOKBACK_NIGHTS = 14;
/** How far back the caller reads source_runs. Comfortably more than
 *  SILENT_NIGHTS + LOOKBACK_NIGHTS nights, so a weekly gap cannot starve it. */
export const HISTORY_DAYS = 40;

export interface RunHistoryRow {
  started_at: string;
  fetched: number | null;
  ok: boolean | null;
}

export interface NightSummary {
  /** YYYY-MM-DD in Santa Barbara time. */
  night: string;
  /** No run that night succeeded with at least one item. */
  empty: boolean;
}

/** One entry per night that had at least one run, newest first. A night with
 *  no run at all (a weekly source between visits) is absent: it neither breaks
 *  nor extends an empty streak. */
export function summarizeNights(rows: RunHistoryRow[]): NightSummary[] {
  const yielded = new Map<string, boolean>();
  for (const r of rows) {
    if (!r.started_at || Number.isNaN(Date.parse(r.started_at))) continue;
    const night = sbDateKey(r.started_at);
    const thisRunYielded = r.ok === true && (r.fetched ?? 0) > 0;
    yielded.set(night, (yielded.get(night) ?? false) || thisRunYielded);
  }
  return [...yielded.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : a[0] > b[0] ? -1 : 0))
    .map(([night, y]) => ({ night, empty: !y }));
}

/** Leading empty nights, newest first: the value stored in sources.consecutive_empty. */
export function consecutiveEmptyNights(nights: NightSummary[]): number {
  let n = 0;
  for (const x of nights) {
    if (!x.empty) break;
    n++;
  }
  return n;
}

/** Did it fetch something on at least NORMALLY_YIELDS_NIGHTS of the
 *  LOOKBACK_NIGHTS nights before the latest SILENT_NIGHTS? Mirrors
 *  lib/health.ts silentSources() exactly. */
export function normallyYields(nights: NightSummary[]): boolean {
  const before = nights.slice(SILENT_NIGHTS, SILENT_NIGHTS + LOOKBACK_NIGHTS);
  return before.filter((x) => !x.empty).length >= NORMALLY_YIELDS_NIGHTS;
}

export interface SourceNightHealth {
  consecutiveEmpty: number;
  normallyYields: boolean;
  /** Empty for SILENT_NIGHTS nights or more AND normally yields: alert, never pause. */
  silent: boolean;
}

export function assessSourceNights(rows: RunHistoryRow[]): SourceNightHealth {
  const nights = summarizeNights(rows);
  const consecutiveEmpty = consecutiveEmptyNights(nights);
  const yields = normallyYields(nights);
  return { consecutiveEmpty, normallyYields: yields, silent: consecutiveEmpty >= SILENT_NIGHTS && yields };
}

/** Median of a list of counts, rounded (the expected_yield baseline). */
export function medianCount(values: number[]): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}
