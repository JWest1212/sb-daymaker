// ingest/steps/report.ts
//
// The nightly job's REPORT step (Rebuild Wave 1, T9): keep each source's health
// on its `sources` row, print the run's summary, and send the nightly email.
//
// Rebuild Wave 1, task 4 (R03): the nightly run never pauses a source any more.
// The old rule paused a source after five runs that landed nothing NEW, which
// switched off 26 healthy sources whose listings simply had not changed. Now
// `consecutive_empty` counts NIGHTS on which the source returned nothing at
// all or errored (ingest/sourceHealth.ts, the same rule the heartbeat alarm
// uses), and a source that normally yields but has been empty for 3 nights is
// listed as silent in the nightly email. It keeps running every night.

import type { SupabaseClient } from '@supabase/supabase-js';
import { assessSourceNights, medianCount, HISTORY_DAYS, type RunHistoryRow } from '../sourceHealth';
import { toThingRow, type RunRow } from '../land';
import { sendDigest, type VenueFallbackEvent } from '../digest';
import { loadD8Week, recordNightlyMetrics, d8Lines, type D8Week } from '../funnel';
import type { ResolveStats } from '../images';
import type { Candidate } from '../../packages/shared/types';

/** Successful runs with a non-zero landed count the expected_yield median looks at. */
const BASELINE_WINDOW = 14;

export interface SilentSource { key: string; label: string; consecutiveEmpty: number }

/** Data Arch Redesign 23 Phase 3 (baselines), with Rebuild Wave 1's rule.
 *  For every source that ran tonight, errored ones included:
 *   - consecutive_empty: empty NIGHTS in a row, from source_runs history.
 *   - expected_yield: median `landed` over the source's last BASELINE_WINDOW
 *     successful runs that landed something (an empty night is left out of
 *     the baseline it is later measured against).
 *   - last_yield / last_ok_at: moved only by a successful run.
 *   - status: never written here.
 *  Isolated per source; the caller isolates the whole step. Returns the
 *  sources that are silent tonight. */
export async function updateSourceBaselines(
  sb: SupabaseClient,
  runs: RunRow[],
  labelByKey: Map<string, string>,
  now: Date = new Date(),
): Promise<SilentSource[]> {
  const silent: SilentSource[] = [];
  const since = new Date(now.getTime() - HISTORY_DAYS * 86_400_000).toISOString();
  const seen = new Set<string>();

  for (const run of runs) {
    if (seen.has(run.source)) continue;
    seen.add(run.source);
    try {
      const [{ data: history, error: hErr }, { data: yields, error: yErr }] = await Promise.all([
        sb.from('source_runs')
          .select('started_at, fetched, ok')
          .eq('source', run.source)
          .gte('started_at', since)
          .order('started_at', { ascending: false })
          .limit(500),
        sb.from('source_runs')
          .select('landed')
          .eq('source', run.source)
          .eq('ok', true)
          .gt('landed', 0)
          .order('started_at', { ascending: false })
          .limit(BASELINE_WINDOW),
      ]);
      if (hErr || yErr) throw new Error((hErr ?? yErr)!.message);

      const health = assessSourceNights((history ?? []) as RunHistoryRow[]);
      const expectedYield = medianCount((yields ?? []).map((r) => Number(r.landed)));
      const okTonight = run.ok !== false;
      const at = now.toISOString();
      const { error: upErr } = await sb
        .from('sources')
        .update({
          ...(okTonight ? { last_yield: run.landed, last_ok_at: at } : {}),
          expected_yield: expectedYield,
          consecutive_empty: health.consecutiveEmpty,
          updated_at: at,
        })
        .eq('key', run.source);
      if (upErr) throw new Error(upErr.message);

      if (health.silent) {
        const label = labelByKey.get(run.source) ?? run.source;
        silent.push({ key: run.source, label, consecutiveEmpty: health.consecutiveEmpty });
        console.log(`  [sources] SILENT ${run.source}: nothing for ${health.consecutiveEmpty} nights in a row (alert only, still running)`);
      }
    } catch (err) {
      console.log(`  [sources] baseline update failed for ${run.source}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return silent;
}

export function printSummary(s: {
  totalFetched: number; kept: number; gateDropped: number; dedupeDropped: number; landed: number | null;
}): void {
  console.log(
    `\n[ingest] ${s.totalFetched} fetched · ${s.kept} kept · ` +
      `${s.gateDropped} gate-dropped · ${s.dedupeDropped} dedupe-dropped` +
      (s.landed != null ? ` · ${s.landed} newly published` : ''),
  );
}

export function printDryRunPreview(keep: Candidate[]): void {
  console.log('\n[dry-run] would land:');
  for (const c of keep.slice(0, 200)) {
    const row = toThingRow(c) as { title: string; starts_at: string | null; source: unknown };
    console.log(`  • ${String(row.title).slice(0, 60).padEnd(60)} ${row.starts_at}  ${row.source}`);
  }
}

export interface NightlyReport {
  landed: number;
  gateDropped: number;
  dedupeDropped: number;
  images: ResolveStats | null;
  runs: RunRow[];
  closed: number;
  venueFallbacks: VenueFallbackEvent[];
  silentSources: SilentSource[];
  backup?: string;
  /** Rebuild Wave 2 (D7): side-by-side reader lines. */
  shadowLines?: string[];
}

/** The nightly email. Never sinks the run. Rebuild Wave 2: first reads the
 *  coming week against the D8 targets and keeps tonight's numbers for the
 *  seven-night report. */
export async function sendNightlyReport(sb: SupabaseClient, r: NightlyReport): Promise<void> {
  let d8: D8Week | null = null;
  try {
    d8 = await loadD8Week(sb);
    for (const l of d8Lines(d8)) console.log(`  d8                   ${l}`);
    await recordNightlyMetrics(sb, d8, r.runs);
  } catch (err) {
    console.log(`  d8                   failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  try {
    await sendDigest(sb, { ...r, d8 });
  } catch (err) {
    console.log(`  digest               failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
