// ingest/steps/describe.ts
//
// The nightly job's DESCRIBE step (Rebuild Wave 1, T9): give tonight's kept
// candidates their words before they land, and attach venues to landed things.
//
//   describeCandidates  one batched Claude call for voice and tags (enrich.ts,
//                       never touches starts_at).
//   venue upkeep        the nightly place_id venue match and the name and
//                       location match.
//
// Rebuild Wave 4, section 6.4: the image waterfall, the Google photo refresh
// and the outside photo prefetch are gone. Every picture is S06 art, picked from
// the thing's kind and area (lib/art/pick.ts), so nothing is fetched here.
//
// Each piece is isolated by its caller: a failure logs and never sinks the run.

import type { SupabaseClient } from '@supabase/supabase-js';
import { enrich } from '../enrich';
import { autoAttachVenue, VENUE_AUTO_ATTACH_LINE, type MatchableVenue } from '../../lib/venueMatch';
import type { Candidate } from '../../packages/shared/types';

export interface DescribeResult {
  /** Enriched candidates (the same list, unenriched, on a dry run or when enrich fails). */
  keep: Candidate[];
  /** What lands: the same list as `keep`. */
  toLand: Candidate[];
}

export async function describeCandidates(
  sb: SupabaseClient | null,
  kept: Candidate[],
  { dry }: { dry: boolean },
): Promise<DescribeResult> {
  // ---- ENRICH (one batched Claude call: voice + tags; never touches starts_at) ----
  let keep = kept;
  if (dry || !sb) {
    console.log('  enrich skipped, dry run (no Claude call)');
  } else {
    try {
      keep = await enrich(kept, { sb });
    } catch (err) {
      // The rows still land, with plain titles and no blurb, for the review queue.
      console.log(`  enrich               skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  return { keep, toLand: keep };
}

/** Card Imagery Build Spec Phase 2 §5.2, "The matcher runs nightly for new things:
 *  exact place_id match auto-attaches; fuzzy matches queue for review." Runs every
 *  regular ingest (isolated, never sinks the run); fuzzy candidates are computed
 *  live by the cockpit's Venues tab query instead of a separate persisted queue. */
export async function matchVenuesByPlaceId(sb: SupabaseClient): Promise<number> {
  const { data: venues, error: vErr } = await sb
    .from('venues').select('id, place_id').eq('status', 'active').not('place_id', 'is', null);
  if (vErr || !venues?.length) return 0;
  const byPlaceId = new Map(venues.map((v) => [v.place_id as string, v.id as string]));

  const { data: things, error: tErr } = await sb
    .from('things').select('id, place_id')
    .is('venue_id', null).not('place_id', 'is', null)
    .in('status', ['published', 'needs_review']);
  if (tErr || !things?.length) return 0;

  let attached = 0;
  for (const t of things) {
    const venueId = byPlaceId.get(t.place_id as string);
    if (!venueId) continue;
    const { error } = await sb.from('things').update({ venue_id: venueId }).eq('id', t.id as string);
    if (!error) attached++;
  }
  return attached;
}

/** Rebuild Wave 2, task 9 (C8). The fuzzy half of the nightly venue match: a
 *  thing whose best venue clears VENUE_AUTO_ATTACH_LINE (name and location
 *  agree, and no second venue clears it too; see lib/venueMatch.ts) attaches by
 *  itself, with an audit_log row (actor 'rule') naming the venue and the score.
 *  Below the line the thing stays unmatched, which only costs a missing venue
 *  link; it still shows in the cockpit's Venues tab. Things the founder marked
 *  "no venue" (no_venue_ack) are never touched. Run after matchVenuesByPlaceId
 *  so an exact place_id always wins first. */
export async function matchVenuesByConfidence(sb: SupabaseClient): Promise<number> {
  const { data: venues, error: vErr } = await sb
    .from('venues').select('id, place_id, lat, lng, radius_m, name_patterns').eq('status', 'active');
  if (vErr) throw new Error(`venue-confidence venues read: ${vErr.message}`);
  if (!venues?.length) return 0;
  const matchable: MatchableVenue[] = venues.map((v) => ({
    id: v.id as string,
    place_id: (v.place_id as string) ?? null,
    lat: (v.lat as number) ?? null,
    lng: (v.lng as number) ?? null,
    radius_m: (v.radius_m as number) ?? 150,
    name_patterns: (v.name_patterns as string[]) ?? [],
  }));

  const { data: things, error: tErr } = await sb
    .from('things').select('id, title, address, lat, lng, place_id')
    .is('venue_id', null)
    .eq('no_venue_ack', false)
    .in('status', ['published', 'needs_review'])
    .limit(2000);
  if (tErr) throw new Error(`venue-confidence things read: ${tErr.message}`);

  let attached = 0;
  for (const t of things ?? []) {
    const hit = autoAttachVenue(
      {
        title: t.title as string,
        address: (t.address as string) ?? null,
        lat: (t.lat as number) ?? null,
        lng: (t.lng as number) ?? null,
        place_id: (t.place_id as string) ?? null,
      },
      matchable,
    );
    if (!hit) continue;
    // The is(venue_id, null) guard means a founder's attach made since the read
    // above is never overwritten.
    const { error } = await sb.from('things').update({ venue_id: hit.venue.id }).eq('id', t.id as string).is('venue_id', null);
    if (error) { console.log(`  [venue-confidence] attach failed for ${t.id}: ${error.message}`); continue; }
    attached++;
    const { error: aErr } = await sb.from('audit_log').insert({
      entity_type: 'thing', entity_id: t.id, action: 'venue_auto_attach', actor: 'rule',
      payload: { venue_id: hit.venue.id, score: Math.round(hit.score * 100) / 100, line: VENUE_AUTO_ATTACH_LINE },
    });
    if (aErr) console.log(`  [venue-confidence] audit_log write failed for ${t.id}: ${aErr.message}`);
  }
  return attached;
}
