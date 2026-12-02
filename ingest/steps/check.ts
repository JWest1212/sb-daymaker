// ingest/steps/check.ts
//
// The nightly job's CHECK step (Rebuild Wave 1, T9): every fetched candidate
// goes through the strict gate (ingest/gate.ts: a real title, an address, a
// source, a deterministic start for a dated event) and the recurring-registry
// check. What fails is logged to ingest_drops under its own source's run; what
// passes moves on, tagged with the source it came from.
//
// The gate resolves a venue name to an address from the `venues` table
// (Rebuild Wave 1, R07), read once here per run and passed in, so gate()
// itself stays pure. If the table cannot be read (or on a dry run with no
// database) the gate falls back to its built-in list.

import type { SupabaseClient } from '@supabase/supabase-js';
import { gate, FALLBACK_VENUES, venuesFromTable, type VenueRecord, type VenueTableRow } from '../gate';
import { isAlreadyInRegistry } from '../adapters/recurringRegistry';
import { recordDrops } from '../land';
import type { DropRecord } from '../dedupe';
import type { Candidate, RawCandidate } from '../../packages/shared/types';
import type { FetchedSource } from './fetch';

/** A candidate that passed the gate, and the source (run key) it came from. */
export interface Gated {
  cand: Candidate;
  sourceKey: string;
}

export interface CheckResult {
  gated: Gated[];
  totalFetched: number;
  totalGateDropped: number;
}

export async function loadGateVenues(sb: SupabaseClient | null): Promise<VenueRecord[]> {
  if (!sb) return FALLBACK_VENUES;
  try {
    const { data, error } = await sb.from('venues').select('display_name, name_patterns, lat, lng, status');
    if (error) throw new Error(error.message);
    const venues = venuesFromTable((data ?? []) as VenueTableRow[]);
    console.log(`  venues               ${venues.length} known venue name(s) for the gate`);
    return venues;
  } catch (err) {
    console.log(`  venues               read failed, using the built-in list: ${err instanceof Error ? err.message : String(err)}`);
    return FALLBACK_VENUES;
  }
}

export function gateDrop(sourceKey: string, r: RawCandidate, reason: DropRecord['reason'], detail?: string): DropRecord {
  return {
    source: sourceKey,
    title: r.title,
    reason,
    detail,
    source_url: r.sourceUrl,
    raw: { ...r, raw: undefined }, // normalized candidate, minus the bulky original payload
  };
}

/** Gate one source's candidates. Pure: the caller records the drops. */
export function checkSource(
  sourceKey: string,
  raw: RawCandidate[],
  venues: VenueRecord[],
): { gated: Gated[]; drops: DropRecord[] } {
  const gated: Gated[] = [];
  const drops: DropRecord[] = [];
  for (const r of raw) {
    const g = gate(r, venues);
    if (!g.ok) {
      drops.push(gateDrop(sourceKey, r, g.reason!, g.detail));
      continue;
    }
    // §3.3, dedupe registry candidates against the live recurring registry.
    if (r.registryCandidate && isAlreadyInRegistry(r)) {
      drops.push(gateDrop(sourceKey, r, 'registry_exists', `rhythm already in recurringRegistry.ts: ${r.title}`));
      continue;
    }
    gated.push({ cand: g.candidate!, sourceKey });
  }
  return { gated, drops };
}

export async function checkCandidates(
  sb: SupabaseClient | null,
  fetched: FetchedSource[],
  venues: VenueRecord[],
): Promise<CheckResult> {
  const out: CheckResult = { gated: [], totalFetched: 0, totalGateDropped: 0 };
  for (const { run, label, raw } of fetched) {
    const { gated, drops } = checkSource(run.source, raw, venues);
    run.qualified = gated.length;
    run.dropped = drops.length;
    out.gated.push(...gated);
    out.totalFetched += run.fetched;
    out.totalGateDropped += drops.length;
    if (sb && drops.length) {
      try {
        await recordDrops(sb, run.id, drops);
      } catch (err) {
        console.log(`  ${label.padEnd(20)} drop log failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    console.log(`  ${label.padEnd(20)} fetched ${run.fetched}  qualified ${run.qualified}  dropped ${run.dropped}`);
  }
  return out;
}
