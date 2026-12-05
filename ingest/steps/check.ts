// ingest/steps/check.ts
//
// The nightly job's CHECK step (Rebuild Wave 1, T9): every fetched candidate
// goes through the strict gate (ingest/gate.ts: a real title, an address, a
// source, a deterministic start for a dated event) and the recurring-registry
// check. What fails is logged to ingest_drops under its own source's run; what
// passes moves on, tagged with the source it came from.
//
// Rebuild Wave 2, task 1 (C3): there is no review queue. Every candidate
// leaves this step either cleared to publish or dropped with a reason:
//   - an AI-read or submitted date that failed verification drops 'unverified'
//     (the code check and the one second check ran in the reader, see
//     ingest/adapters/generic.ts and ingest/adapters/submissions.ts);
//   - the strict gate, as before;
//   - publishRule() below: recurring rhythms and places publish only from
//     trusted sources (C8), and a public suggestion only once verified (C9).
// The per-source funnel counts (task 12) are kept on each run row here.
//
// The gate resolves a venue name to an address from the `venues` table
// (Rebuild Wave 1, R07), read once here per run and passed in, so gate()
// itself stays pure. If the table cannot be read (or on a dry run with no
// database) the gate falls back to its built-in list.

import { isOutOfArea } from '../adapters/_shared/geoFilter';
import type { SupabaseClient } from '@supabase/supabase-js';
import { gate, FALLBACK_VENUES, venuesFromTable, type VenueRecord, type VenueTableRow } from '../gate';
import { isAlreadyInRegistry } from '../adapters/recurringRegistry';
import { recordDrops } from '../land';
import type { DropRecord } from '../dedupe';
import type { Candidate, DropReason, RawCandidate } from '../../packages/shared/types';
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

/** The source key public suggestions arrive under (ingest/adapters/submissions.ts). */
export const SUBMISSION_SOURCE = 'submission';

/** Rebuild Wave 2 (C3, C8, C9). Whether a candidate that passed the gate may
 *  publish, or the reason it drops. Pure.
 *   - A date read by AI, or typed into the public form, publishes only when
 *     verified (the code check or the second check passed).
 *   - Recurring rhythms (tier 2) and places (tier 3) publish straight from a
 *     trusted source: a hand-built reader or structured feed (lane
 *     'structured'), never the AI reader and never the public form.
 *   - Everything else that passed the gate publishes. */
export function publishRule(
  r: RawCandidate,
  c: Candidate,
  sourceKey: string,
  lane: string | undefined,
): { ok: true } | { ok: false; reason: DropReason; detail: string } {
  const isSubmission = sourceKey === SUBMISSION_SOURCE || r.source === SUBMISSION_SOURCE;
  const aiRead = r.startStrategy === 'ai_extracted' || lane === 'generic';
  const verified = r.verification?.method === 'code' || r.verification?.method === 'second_check';
  if (isSubmission && c.tier === 1 && !verified) {
    return { ok: false, reason: 'unverifiable_submission', detail: r.verification?.detail ?? 'no page to check the date against' };
  }
  if (aiRead && c.tier === 1 && c.starts_at && !verified) {
    return { ok: false, reason: 'unverified', detail: r.verification?.detail ?? 'date never checked' };
  }
  if (c.tier !== 1 && (isSubmission || lane === 'generic')) {
    return { ok: false, reason: 'not_trusted', detail: `${c.tier === 2 ? 'a recurring rhythm' : 'a place'} from ${isSubmission ? 'the public form' : 'the AI reader'}` };
  }
  return { ok: true };
}

/** Rebuild Wave 2 (task 12): one source's funnel tallies for the night. */
export interface CheckTally {
  verified: number;
  secondChecked: number;
  secondPassed: number;
  dropReasons: Record<string, number>;
}

/** Gate one source's candidates. Pure: the caller records the drops. */
export function checkSource(
  sourceKey: string,
  raw: RawCandidate[],
  venues: VenueRecord[],
  lane?: string,
  now: Date = new Date(),
): { gated: Gated[]; drops: DropRecord[]; tally: CheckTally } {
  const gated: Gated[] = [];
  const drops: DropRecord[] = [];
  const tally: CheckTally = { verified: 0, secondChecked: 0, secondPassed: 0, dropReasons: {} };
  const drop = (r: RawCandidate, reason: DropReason, detail?: string) => {
    drops.push(gateDrop(sourceKey, r, reason, detail));
    tally.dropReasons[reason] = (tally.dropReasons[reason] ?? 0) + 1;
  };
  for (const r of raw) {
    if (r.verification?.secondChecked) tally.secondChecked++;
    if (r.verification?.method === 'second_check') tally.secondPassed++;
    // Verification ran in the reader; a failure there never reaches the gate.
    if (r.verification?.method === 'failed') {
      drop(r, sourceKey === SUBMISSION_SOURCE ? 'unverifiable_submission' : 'unverified', r.verification.detail);
      continue;
    }
    // Rebuild Wave 4 (R2): a listing that says it is in another town.
    if (isOutOfArea(r)) {
      drop(r, 'out_of_area', `${r.venueName ?? ''} ${r.address ?? ''}`.trim());
      continue;
    }
    const g = gate(r, venues, now);
    if (!g.ok) {
      drop(r, g.reason!, g.detail);
      continue;
    }
    // §3.3, dedupe registry candidates against the live recurring registry.
    if (r.registryCandidate && isAlreadyInRegistry(r)) {
      drop(r, 'registry_exists', `rhythm already in recurringRegistry.ts: ${r.title}`);
      continue;
    }
    const rule = publishRule(r, g.candidate!, sourceKey, lane);
    if (!rule.ok) {
      drop(r, rule.reason, rule.detail);
      continue;
    }
    tally.verified++;
    gated.push({ cand: g.candidate!, sourceKey });
  }
  return { gated, drops, tally };
}

export async function checkCandidates(
  sb: SupabaseClient | null,
  fetched: FetchedSource[],
  venues: VenueRecord[],
  laneByKey: Map<string, string> = new Map(),
): Promise<CheckResult> {
  const out: CheckResult = { gated: [], totalFetched: 0, totalGateDropped: 0 };
  for (const { run, label, raw } of fetched) {
    const { gated, drops, tally } = checkSource(run.source, raw, venues, laneByKey.get(run.source));
    run.qualified = gated.length;
    run.dropped = drops.length;
    run.verified = tally.verified;
    run.second_checked = tally.secondChecked;
    run.second_passed = tally.secondPassed;
    run.drop_reasons = { ...tally.dropReasons };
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
    console.log(
      `  ${label.padEnd(20)} fetched ${run.fetched}  verified ${tally.verified}  dropped ${run.dropped}`
      + (tally.secondChecked ? `  second check ${tally.secondPassed}/${tally.secondChecked}` : ''),
    );
  }
  return out;
}
