// lib/health.ts
//
// Rebuild Wave 1 (R02, D6, N01). The pure health rules, stated once and shared
// by the heartbeat alarm, the cockpit home and the Monday note, so the three
// can never disagree about whether the intake is healthy.
//
// A "night" is the America/Los_Angeles calendar date a run started on. Several
// runs in one night (a scheduled run plus a manual one) count as one night.

import { pacificDate } from "./alerts";

/** The intake is stale (red) once its last successful run is older than this. */
export const STALE_HOURS = 36;
/** A source is silent after this many empty nights in a row. */
export const SILENT_NIGHTS = 3;
/** ...but only if it normally yields: it fetched something on at least this
 *  many of the nights before the empty run. */
export const NORMALLY_YIELDS_NIGHTS = 3;
/** How many earlier nights the "normally yields" and volume medians look at. */
export const LOOKBACK_NIGHTS = 14;

export interface RunLite {
  source: string;
  started_at: string;
  finished_at: string | null;
  fetched: number | null;
  qualified: number | null;
  ok: boolean | null;
}

export interface NightCell {
  fetched: number;
  qualified: number;
  anyOk: boolean;
}

/** The most recent moment a run finished successfully, or null. */
export function lastSuccessfulRunAt(runs: RunLite[]): string | null {
  let best: number | null = null;
  for (const r of runs) {
    if (!r.ok) continue;
    const t = Date.parse(r.finished_at ?? r.started_at);
    if (Number.isNaN(t)) continue;
    if (best == null || t > best) best = t;
  }
  return best == null ? null : new Date(best).toISOString();
}

/** Hours since `iso`, or Infinity when there is no run at all. */
export function hoursSince(iso: string | null, now: Date = new Date()): number {
  if (!iso) return Infinity;
  const t = Date.parse(iso);
  return Number.isNaN(t) ? Infinity : (now.getTime() - t) / 3_600_000;
}

export function isStale(lastRunAt: string | null, now: Date = new Date()): boolean {
  return hoursSince(lastRunAt, now) > STALE_HOURS;
}

/** source -> night -> the best of that night's runs (max fetched and qualified). */
export function nightsBySource(runs: RunLite[]): Map<string, Map<string, NightCell>> {
  const out = new Map<string, Map<string, NightCell>>();
  for (const r of runs) {
    const night = pacificDate(new Date(r.started_at));
    const bySource = out.get(r.source) ?? out.set(r.source, new Map()).get(r.source)!;
    const cell = bySource.get(night) ?? { fetched: 0, qualified: 0, anyOk: false };
    if (r.ok) {
      cell.anyOk = true;
      cell.fetched = Math.max(cell.fetched, r.fetched ?? 0);
      cell.qualified = Math.max(cell.qualified, r.qualified ?? 0);
    }
    bySource.set(night, cell);
  }
  return out;
}

/** A night counts as empty when no run that night succeeded with a listing. */
function isEmptyNight(c: NightCell): boolean {
  return !c.anyOk || c.fetched === 0;
}

/**
 * Sources that normally yield and returned nothing (or errored) on each of
 * their last SILENT_NIGHTS nights. Only `activeKeys` are considered.
 */
export function silentSources(runs: RunLite[], activeKeys: Iterable<string>): string[] {
  const nights = nightsBySource(runs);
  const silent: string[] = [];
  for (const key of activeKeys) {
    const byNight = nights.get(key);
    if (!byNight) continue;
    const ordered = [...byNight.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1)); // newest first
    const recent = ordered.slice(0, SILENT_NIGHTS);
    if (recent.length < SILENT_NIGHTS || !recent.every(([, c]) => isEmptyNight(c))) continue;
    const before = ordered.slice(SILENT_NIGHTS, SILENT_NIGHTS + LOOKBACK_NIGHTS);
    const yielding = before.filter(([, c]) => !isEmptyNight(c)).length;
    if (yielding >= NORMALLY_YIELDS_NIGHTS) silent.push(key);
  }
  return silent.sort();
}

/** Total new-plus-seen volume (items that passed the gate) per night, oldest first. */
export function volumeByNight(runs: RunLite[]): { night: string; total: number }[] {
  const totals = new Map<string, number>();
  for (const byNight of nightsBySource(runs).values()) {
    for (const [night, c] of byNight) totals.set(night, (totals.get(night) ?? 0) + c.qualified);
  }
  return [...totals.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([night, total]) => ({ night, total }));
}

export function median(values: number[]): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

export interface VolumeCheck {
  night: string | null;
  latest: number;
  median: number;
  collapsed: boolean;
}

/** The latest night against the median of the LOOKBACK_NIGHTS nights before it.
 *  Collapsed when it fell by more than half. Needs at least 3 earlier nights. */
export function volumeCheck(runs: RunLite[]): VolumeCheck {
  const series = volumeByNight(runs);
  const last = series[series.length - 1];
  if (!last) return { night: null, latest: 0, median: 0, collapsed: false };
  const prior = series.slice(Math.max(0, series.length - 1 - LOOKBACK_NIGHTS), series.length - 1).map((n) => n.total);
  const m = median(prior);
  return { night: last.night, latest: last.total, median: m, collapsed: prior.length >= 3 && m > 0 && last.total < m / 2 };
}

export type HealthLevel = "green" | "amber" | "red";

export interface SourceCounts {
  active: number;
  paused: number;
  retired: number;
  silent: number;
}

/** One level for the whole intake: red when stale, amber when a source is
 *  silent or the volume collapsed, otherwise green. Never green when stale. */
export function intakeLevel(opts: { lastRunAt: string | null; silent: number; collapsed: boolean; now?: Date }): HealthLevel {
  if (isStale(opts.lastRunAt, opts.now)) return "red";
  if (opts.silent > 0 || opts.collapsed) return "amber";
  return "green";
}
