// ingest/steps/fetch.ts
//
// The nightly job's FETCH step (Rebuild Wave 1, T9): read every active source
// and open one source_runs row per source.
//
// Per-source isolation, as always: an adapter that throws gets its run row
// closed as errored (ok=false, with the message) and the run moves on. That
// errored row matters: the nightly baselines (report.ts) and the heartbeat
// alarm count an errored night as an empty one.
//
// Sources the `sources` table marks anything but 'active' (paused or retired)
// are not read; the log says which and why.
//
// The AI reader (adapter key 'generic') reads many sites in one adapter call.
// Rebuild Wave 1 (R10): each site it read gets its own run row under its own
// sources.key, with its own counts and its own AI spend, instead of one
// 'generic' row lumping every site together.
//
// Rebuild Wave 2 (task 7): an AI-read row with status 'shadow' runs side by
// side with the hand-built reader named in its shadow_of. Its run row is
// opened here like any site's; ingest/steps/shadow.ts then takes its events
// out before the check step, so nothing it reads lands.

import type { SupabaseClient } from '@supabase/supabase-js';
import { registry } from '../adapters/registry';
import { getLastGenericRunStats } from '../adapters/generic';
import type { DateWindow, SourceAdapter } from '../adapters/types';
import { startRun, finishRun, isMissingColumn, type RunRow } from '../land';
import type { RawCandidate } from '../../packages/shared/types';

export const GENERIC_ADAPTER_KEY = 'generic';

export interface SourceConfig {
  /** sources.authority by key, for dedupe's canonical-source ordering. */
  authorityByKey: Map<string, number>;
  /** sources.status by key; a source missing from the table runs. */
  statusByKey: Map<string, string>;
  /** sources.label by key, for the nightly report. */
  labelByKey: Map<string, string>;
  /** sources.lane by key ('structured' | 'generic' | 'render'), for the
   *  check step's publish rule (Rebuild Wave 2, C3). */
  laneByKey: Map<string, string>;
  /** sources.shadow_of by key: the hand-built reader an AI-read row is being
   *  compared with (Rebuild Wave 2, task 7). Empty before that column exists. */
  shadowOfByKey: Map<string, string>;
}

/** Data Arch Redesign 23 Phase 2, sources-as-data: the `sources` table drives
 *  dedupe authority and which adapters run (status='active'; 'paused' or
 *  'retired' is skipped for the night, no code change needed). Falls back to
 *  an empty config (every adapter runs; all tie at authority 0) when the
 *  table cannot be read, which keeps DRY_RUN usable with no database. */
export async function loadSourceConfig(sb: SupabaseClient | null): Promise<SourceConfig> {
  const empty: SourceConfig = {
    authorityByKey: new Map(), statusByKey: new Map(), labelByKey: new Map(), laneByKey: new Map(), shadowOfByKey: new Map(),
  };
  if (!sb) return empty;
  const base = 'key, label, authority, status, lane';
  let { data, error } = await sb.from('sources').select(`${base}, shadow_of`);
  if (error && isMissingColumn(error)) {
    // The Wave 2 SQL has not run yet: read without it; nothing is side by side.
    ({ data, error } = await sb.from('sources').select(base));
  }
  if (error) {
    console.log(`  [sources] read failed, falling back to no per-source config: ${error.message}`);
    return empty;
  }
  const cfg = empty;
  for (const r of data ?? []) {
    const key = r.key as string;
    cfg.authorityByKey.set(key, Number(r.authority));
    cfg.statusByKey.set(key, String(r.status ?? 'active'));
    if (r.label) cfg.labelByKey.set(key, r.label as string);
    if (r.lane) cfg.laneByKey.set(key, r.lane as string);
    const shadowOf = (r as { shadow_of?: string | null }).shadow_of;
    if (shadowOf) cfg.shadowOfByKey.set(key, shadowOf);
  }
  return cfg;
}

/** Why a source is not read tonight, or null when it is. Pure. */
export function skipReason(status: string | undefined): string | null {
  if (!status || status === 'active') return null;
  if (status === 'retired') return 'retired, no longer read';
  if (status === 'paused') return 'paused by hand in the cockpit';
  return `status '${status}' in the sources table`;
}

export interface FetchedSource {
  run: RunRow;
  label: string;
  raw: RawCandidate[];
}

export interface FetchResult {
  /** Sources that answered, with what they returned. */
  fetched: FetchedSource[];
  /** Every run row opened tonight, answered or errored. */
  runs: RunRow[];
}

function blankRun(source: string): RunRow {
  return { id: 0, source, fetched: 0, qualified: 0, dropped: 0, landed: 0 };
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

export async function fetchSources(
  sb: SupabaseClient | null,
  win: DateWindow,
  config: SourceConfig,
  adapters: SourceAdapter[] = registry,
): Promise<FetchResult> {
  const out: FetchResult = { fetched: [], runs: [] };

  /** Open a run row; null (logged) when even that fails, so one source's
   *  bookkeeping hiccup cannot sink the others. */
  const open = async (key: string, label: string, startedAt?: string): Promise<RunRow | null> => {
    try {
      const run = sb ? await startRun(sb, key, startedAt) : blankRun(key);
      out.runs.push(run);
      return run;
    } catch (err) {
      console.log(`  ${label.padEnd(20)} ERROR opening its run row: ${message(err)}`);
      return null;
    }
  };
  const fail = async (run: RunRow, label: string, error: string): Promise<void> => {
    run.ok = false;
    run.error = error;
    console.log(`  ${label.padEnd(20)} ERROR: ${error}`);
    if (sb) {
      try { await finishRun(sb, run, false, error); } catch (err) { console.log(`  ${label.padEnd(20)} could not close its run row: ${message(err)}`); }
    }
  };

  for (const adapter of adapters) {
    const skip = skipReason(config.statusByKey.get(adapter.key));
    if (skip) {
      console.log(`  ${adapter.label.padEnd(20)} SKIPPED (${skip})`);
      continue;
    }

    if (adapter.key === GENERIC_ADAPTER_KEY) {
      await fetchAiSites(adapter, win, open, fail, out);
      continue;
    }

    const run = await open(adapter.key, adapter.label);
    if (!run) continue;
    try {
      const raw = await adapter.fetch(win);
      run.fetched = raw.length;
      out.fetched.push({ run, label: adapter.label, raw });
    } catch (err) {
      await fail(run, adapter.label, message(err));
    }
  }
  return out;
}

/** The AI reader: one adapter call, then one run row per site it read. A site
 *  whose page was unchanged since its last read was not read and gets no row,
 *  the same as a night it was not due. */
async function fetchAiSites(
  adapter: SourceAdapter,
  win: DateWindow,
  open: (key: string, label: string, startedAt?: string) => Promise<RunRow | null>,
  fail: (run: RunRow, label: string, error: string) => Promise<void>,
  out: FetchResult,
): Promise<void> {
  let raw: RawCandidate[];
  try {
    raw = await adapter.fetch(win);
  } catch (err) {
    // The lane itself failed (its sources read, say): one errored row under
    // the lane's own key so the failure shows in the report.
    const run = await open(GENERIC_ADAPTER_KEY, adapter.label);
    if (run) await fail(run, adapter.label, message(err));
    return;
  }

  const stats = getLastGenericRunStats();
  const bySite = new Map<string, RawCandidate[]>();
  for (const r of raw) (bySite.get(r.source) ?? bySite.set(r.source, []).get(r.source)!).push(r);

  for (const site of stats.sites) {
    const label = `AI · ${site.key}`;
    const siteRaw = bySite.get(site.key) ?? [];
    bySite.delete(site.key);
    const run = await open(site.key, label, site.startedAt);
    if (!run) continue;
    run.fetched = siteRaw.length;
    run.ai_cost_usd = site.aiCostUsd;
    if (!site.ok) {
      await fail(run, label, site.error ?? 'failed');
      continue;
    }
    out.fetched.push({ run, label, raw: siteRaw });
  }

  // Candidates from a site with no recorded result should not exist; if any
  // do, they still flow on under the lane's own row rather than vanish.
  const leftover = [...bySite.values()].flat();
  if (leftover.length) {
    const run = await open(GENERIC_ADAPTER_KEY, adapter.label);
    if (run) {
      run.fetched = leftover.length;
      out.fetched.push({ run, label: adapter.label, raw: leftover });
    }
  }

  console.log(
    `  [generic] ${stats.sites.length} site(s) read · ${stats.sourcesSkippedUnchanged} unchanged · `
    + `${stats.sourcesDeferred} deferred (cap) · $${stats.aiCostUsd.toFixed(4)} AI spend`,
  );
}
