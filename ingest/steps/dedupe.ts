// ingest/steps/dedupe.ts
//
// The nightly job's DE-DUPLICATE step (Rebuild Wave 1, T9): drop tonight's
// candidates that repeat each other or a row already in the catalog, then give
// every survivor its canonical event identity.
//
//   1. Venue-aware matching (ingest/dedupe.ts dedupeVenueAware), against
//      tonight's batch and the existing rows in the window (Tier-1 by date,
//      Tier-2 recurring rows unbounded, there are dozens, not thousands).
//   2. event_key on every survivor (Data Arch Redesign 26 Phase 4).
//   3. The ambiguous pairs go to one batched AI adjudication (skipped on a dry
//      run). An AI merge is as reversible as a rule merge.
//
// attributeDedupe() then charges each drop, and each kept candidate, to the
// source it actually came from.

import type { SupabaseClient } from '@supabase/supabase-js';
import { dedupeVenueAware, type DropRecord, type ExistingRow } from '../dedupe';
import { computeEventKey, type VenueDictEntry as EventKeyVenueDictEntry } from '../eventKey';
import { applyAmbiguousAdjudication } from '../dedupeAdjudicate';
import type { Candidate } from '../../packages/shared/types';
import type { DateWindow } from '../adapters/types';
import type { Gated } from './check';

export interface DedupeResult {
  kept: Candidate[];
  /** Every dedupe drop, rule and AI alike. */
  drops: DropRecord[];
}

async function loadExisting(
  sb: SupabaseClient,
  win: DateWindow,
): Promise<{ existing: ExistingRow[]; venueDictionary: EventKeyVenueDictEntry[] }> {
  const [{ data: dated }, { data: recurring }, { data: dictRows }] = await Promise.all([
    sb.from('things')
      .select('id, title, starts_at, source, address, place_id, event_key')
      .not('starts_at', 'is', null)
      .gte('starts_at', win.fromISO)
      .lte('starts_at', win.toISO),
    sb.from('things')
      .select('id, title, starts_at, source, address, place_id, event_key, recurring_schedules ( day_of_week, frequency )')
      .eq('happening_tier', 2),
    sb.from('venue_neighborhoods').select('name_norm, place_id, aliases'),
  ]);
  const datedRows = (dated ?? []) as ExistingRow[];
  const recurringRows = ((recurring ?? []) as unknown as {
    id: string; title: string; starts_at: string | null; source: string | null; address: string | null; place_id: string | null; event_key: string | null;
    recurring_schedules: { day_of_week: number | null; frequency: string | null }[] | null;
  }[]).map((r): ExistingRow => ({
    id: r.id, title: r.title, starts_at: r.starts_at, source: r.source, address: r.address, place_id: r.place_id, event_key: r.event_key,
    recurring: (r.recurring_schedules ?? []).filter((s): s is { day_of_week: number; frequency: string } => s.day_of_week != null && !!s.frequency),
  }));
  return { existing: [...datedRows, ...recurringRows], venueDictionary: (dictRows ?? []) as unknown as EventKeyVenueDictEntry[] };
}

export async function dedupeCandidates(
  sb: SupabaseClient | null,
  gated: Gated[],
  win: DateWindow,
  authorityByKey: Map<string, number>,
  { dry }: { dry: boolean },
): Promise<DedupeResult> {
  const { existing, venueDictionary } = sb ? await loadExisting(sb, win) : { existing: [], venueDictionary: [] };
  const { keep: deduped, drops } = dedupeVenueAware(gated.map((g) => g.cand), existing, authorityByKey, venueDictionary);

  // Canonical event identity, computed once post-dedupe and carried on every
  // kept candidate through describe and land. Tier-3 evergreen places get none.
  const withKeys: Candidate[] = deduped.map((c) => ({
    ...c,
    event_key: computeEventKey(
      {
        title: c.title, address: c.address ?? null, place_id: c.place_id ?? null,
        happening_tier: c.tier, starts_at: c.starts_at,
        recurring: (c.recurring ?? [])
          .filter((r): r is typeof r & { day_of_week: number } => r.day_of_week != null)
          .map((r) => ({ day_of_week: r.day_of_week, frequency: r.frequency })),
      },
      venueDictionary,
    ) ?? undefined,
  }));

  if (dry) return { kept: withKeys, drops };
  try {
    const adjudication = await applyAmbiguousAdjudication(withKeys, existing, authorityByKey, venueDictionary);
    return { kept: adjudication.keep, drops: [...drops, ...adjudication.drops] };
  } catch (err) {
    // Without the AI pass the ambiguous pairs simply both land for review.
    console.log(`  dedupe-adjudicate    skipped: ${err instanceof Error ? err.message : String(err)}`);
    return { kept: withKeys, drops };
  }
}

/** Charge each dedupe drop and each kept candidate to the source it came from.
 *
 *  A drop's own `source` is derived from its URL's host (sourceKeyOf), which
 *  cannot tell apart two sources on one host and knows nothing of the AI-read
 *  sites. The gate already recorded each candidate's real source, so drops are
 *  matched back to it by source URL and title, the same pair the candidate's
 *  id is built from. A drop that matches nothing keeps its own `source`. */
export function attributeDedupe(
  gated: Gated[],
  drops: DropRecord[],
  keep: Candidate[],
): { dropsBySource: Map<string, DropRecord[]>; landedBySource: Map<string, number> } {
  const bySourceUrlTitle = new Map<string, string>();
  for (const g of gated) bySourceUrlTitle.set(`${g.cand.source_url}|${g.cand.title}`, g.sourceKey);

  const dropsBySource = new Map<string, DropRecord[]>();
  for (const d of drops) {
    const key = bySourceUrlTitle.get(`${d.source_url}|${d.title}`) ?? d.source;
    (dropsBySource.get(key) ?? dropsBySource.set(key, []).get(key)!).push(d);
  }

  const keptIds = new Set(keep.map((c) => c.id));
  const landedBySource = new Map<string, number>();
  for (const g of gated) {
    if (keptIds.has(g.cand.id)) landedBySource.set(g.sourceKey, (landedBySource.get(g.sourceKey) ?? 0) + 1);
  }
  return { dropsBySource, landedBySource };
}
