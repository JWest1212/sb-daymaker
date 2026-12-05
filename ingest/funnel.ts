// ingest/funnel.ts
//
// Rebuild Wave 2, task 12 and D8. Two things the nightly email reports:
//
//   the funnel    per source and night: fetched, new, duplicate, verified,
//                 second check passed, dropped with reasons, published. The
//                 counts come from the run rows the check and publish steps
//                 fill in (ingest/land.ts RunRow).
//   the D8 week   what a visitor sees for the coming 7 days, against the D8
//                 targets: 150 to 250 distinct events, at least 30% outside
//                 Downtown, library plus city under 25%.
//
// Each night's D8 numbers are also kept in `nightly_metrics` (wave-2.sql) so
// the seven-night report can show the trend.
//
// TRUST RULE: nothing here reads sponsor_id / is_featured / hero_eligible.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { RunRow } from './land';
import { areaForThing } from '../lib/areas';
import { isProgramSource } from '../lib/programs';
import type { Zone } from '../lib/zones';

export const D8_TARGET = { weeklyMin: 150, weeklyMax: 250, outsideDowntownMin: 0.3, libraryCityMax: 0.25 } as const;

export interface WeekRow {
  id: string;
  starts_at: string | null;
  ends_at?: string | null;
  happening_tier: number;
  neighborhood: string | null;
  nearby_zone: string | null;
  source: string | null;
}

export interface D8Week {
  weekly: number;
  outsideDowntown: number;
  unknownArea: number;
  libraryCity: number;
  outsideShare: number;
  libraryCityShare: number;
  weeklyOk: boolean;
  outsideOk: boolean;
  libraryCityOk: boolean;
}

/** Is this row an event a visitor sees in [from, to)? A dated or recurring
 *  occurrence that starts in the window, or an all-day or multi-day event
 *  running during it. Evergreen places (tier 3) are not events. */
export function inWeek(r: WeekRow, from: Date, to: Date): boolean {
  if (r.happening_tier === 3 || !r.starts_at) return false;
  const start = Date.parse(r.starts_at);
  const end = r.ends_at ? Date.parse(r.ends_at) : start;
  return start < to.getTime() && Math.max(start, end) >= from.getTime();
}

/** The D8 numbers for the week from `now`. Pure. Distinct means one row per
 *  event: dedupe already merged copies, so a row is an event. Unknown area
 *  counts as not outside Downtown, so the share is never flattered. */
export function computeD8Week(rows: WeekRow[], now: Date): D8Week {
  const to = new Date(now.getTime() + 7 * 86_400_000);
  const week = rows.filter((r) => inWeek(r, now, to));
  const seen = new Set<string>();
  let outsideDowntown = 0, unknownArea = 0, libraryCity = 0;
  for (const r of week) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    const area = areaForThing({ neighborhood: r.neighborhood, nearby_zone: r.nearby_zone as Zone | null });
    if (!area) unknownArea++;
    else if (area !== 'downtown_state') outsideDowntown++;
    if (isProgramSource(r.source)) libraryCity++;
  }
  const weekly = seen.size;
  const share = (n: number) => (weekly ? n / weekly : 0);
  return {
    weekly, outsideDowntown, unknownArea, libraryCity,
    outsideShare: share(outsideDowntown),
    libraryCityShare: share(libraryCity),
    weeklyOk: weekly >= D8_TARGET.weeklyMin && weekly <= D8_TARGET.weeklyMax,
    outsideOk: share(outsideDowntown) >= D8_TARGET.outsideDowntownMin,
    libraryCityOk: weekly > 0 && share(libraryCity) < D8_TARGET.libraryCityMax,
  };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** Three plain lines, each with its target and whether it is met. */
export function d8Lines(d: D8Week): string[] {
  const mark = (ok: boolean) => (ok ? 'met' : 'missed');
  return [
    `Events in the next 7 days: ${d.weekly} (target 150 to 250, ${mark(d.weeklyOk)})`,
    `Outside Downtown: ${pct(d.outsideShare)}, ${d.outsideDowntown} of ${d.weekly}` +
      `${d.unknownArea ? `, ${d.unknownArea} with no area` : ''} (target at least 30%, ${mark(d.outsideOk)})`,
    `Library and city: ${pct(d.libraryCityShare)}, ${d.libraryCity} of ${d.weekly} (target under 25%, ${mark(d.libraryCityOk)})`,
  ];
}

/** One source's funnel for the night, as a short line. */
export function funnelLine(r: RunRow): string {
  if (r.ok === false) return `down: ${r.error ?? 'error'}`;
  const dropped = Object.values(r.drop_reasons ?? {}).reduce((a, b) => a + b, 0) - (r.duplicate ?? 0);
  const reasons = Object.entries(r.drop_reasons ?? {})
    .filter(([k]) => k !== 'duplicate')
    .sort((a, b) => b[1] - a[1])
    .map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`)
    .join(', ');
  const parts = [
    `${r.fetched} fetched`,
    `${r.new_count ?? r.landed ?? 0} new`,
    `${r.duplicate ?? 0} duplicate`,
    `${r.verified ?? 0} verified`,
  ];
  if (r.second_checked) parts.push(`${r.second_passed ?? 0} of ${r.second_checked} passed second check`);
  parts.push(`${Math.max(0, dropped)} dropped${reasons ? ` (${reasons})` : ''}`);
  parts.push(`${r.published ?? 0} published`);
  return parts.join(' · ');
}

/** Totals across tonight's runs, for the email's top lines. */
export function funnelTotals(runs: RunRow[]): {
  fetched: number; newCount: number; duplicate: number; verified: number;
  secondChecked: number; secondPassed: number; published: number; dropReasons: Record<string, number>;
} {
  const t = { fetched: 0, newCount: 0, duplicate: 0, verified: 0, secondChecked: 0, secondPassed: 0, published: 0, dropReasons: {} as Record<string, number> };
  for (const r of runs) {
    t.fetched += r.fetched ?? 0;
    t.newCount += r.new_count ?? 0;
    t.duplicate += r.duplicate ?? 0;
    t.verified += r.verified ?? 0;
    t.secondChecked += r.second_checked ?? 0;
    t.secondPassed += r.second_passed ?? 0;
    t.published += r.published ?? 0;
    for (const [k, n] of Object.entries(r.drop_reasons ?? {})) t.dropReasons[k] = (t.dropReasons[k] ?? 0) + n;
  }
  return t;
}

/** Read the published rows that can fall in the coming week. */
export async function loadD8Week(sb: SupabaseClient, now: Date = new Date()): Promise<D8Week> {
  const to = new Date(now.getTime() + 7 * 86_400_000).toISOString();
  // Rows starting before the window can still run into it (multi-day), so
  // read from 31 days back; inWeek keeps only those that overlap.
  const from = new Date(now.getTime() - 31 * 86_400_000).toISOString();
  const { data, error } = await sb
    .from('things')
    .select('id, starts_at, ends_at, happening_tier, neighborhood, nearby_zone, source')
    .eq('status', 'published')
    // Rebuild Wave 4 (R2): civic meetings and notices never reach the public
    // pool (D3, D14), so they are not part of the week a visitor sees.
    .not('is_civic', 'is', true)
    .gte('starts_at', from)
    .lt('starts_at', to)
    .limit(5000);
  if (error) throw new Error(`d8 read: ${error.message}`);
  return computeD8Week((data ?? []) as WeekRow[], now);
}

/** Keep tonight's numbers for the seven-night report. A missing table (the
 *  SQL not yet run) logs one line and never breaks the night. */
export async function recordNightlyMetrics(
  sb: SupabaseClient,
  d: D8Week,
  runs: RunRow[],
  now: Date = new Date(),
): Promise<void> {
  const night = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(now);
  const totals = funnelTotals(runs);
  const { error } = await sb.from('nightly_metrics').upsert({
    night,
    weekly_events: d.weekly,
    outside_downtown_share: Number(d.outsideShare.toFixed(3)),
    library_city_share: Number(d.libraryCityShare.toFixed(3)),
    payload: { d8: d, funnel: totals },
  }, { onConflict: 'night' });
  if (error) console.log(`  nightly-metrics      not recorded: ${error.message}`);
}
