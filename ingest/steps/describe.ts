// ingest/steps/describe.ts
//
// The nightly job's DESCRIBE step (Rebuild Wave 1, T9): give tonight's kept
// candidates their words and pictures before they land, and keep the venue
// photos that describe already-landed things current.
//
//   describeCandidates  one batched Claude call for voice and tags (enrich.ts,
//                       never touches starts_at), then the image waterfall
//                       (free sources first, Google capped).
//   venue upkeep        the nightly place_id venue match, the Google photo URI
//                       refresh with its dead-photo fallback, and the free
//                       Wikimedia prefetch for the cockpit's Images tab.
//
// Moved here unchanged from ingest/run.ts. Each piece is isolated by its
// caller: a failure logs and never sinks the run.

import type { SupabaseClient } from '@supabase/supabase-js';
import { enrich } from '../enrich';
import {
  resolveImages, refreshGoogleMediaUri, wikimediaGeosearch, rankWikimediaCandidates,
  monthKey, loadSpend, saveSpend, CAP, findFreeCandidates,
  type ResolveStats, type ImageOption,
} from '../images';
import { matchMarqueeVenue } from '../marqueeVenues';
import { assignVisual } from '../../lib/visualAssignment';
import { autoAttachVenue, VENUE_AUTO_ATTACH_LINE, type MatchableVenue } from '../../lib/venuePool';
import type { VenueFallbackEvent } from '../digest';
import type { Candidate } from '../../packages/shared/types';

export interface DescribeResult {
  /** Enriched candidates (the same list, unenriched, on a dry run or when enrich fails). */
  keep: Candidate[];
  /** `keep` with images resolved: what lands. */
  toLand: Candidate[];
  imageStats: ResolveStats | null;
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

  // ---- IMAGES (free -> paid waterfall; every card lands with a real image, capped) ----
  let toLand = keep;
  let imageStats: ResolveStats | null = null;
  if (sb) {
    try {
      const r = await resolveImages(keep, sb);
      toLand = r.cands;
      imageStats = r.stats;
      console.log(
        `  images               free ${r.stats.free}  google ${r.stats.google}  motif ${r.stats.motif}` +
          `  over-cap ${r.stats.overCap}  rejected-quality ${r.stats.rejectedQuality}  rejected-relevance ${r.stats.rejectedRelevance}`,
      );
    } catch (err) {
      console.log(`  images               skipped: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { keep, toLand, imageStats };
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
 *  agree, and no second venue clears it too; see lib/venuePool.ts) attaches by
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

// Card Imagery Build Spec Phase 2 §5.5, cadence follow-up (Jim's call, 2026-07-10,
// recorded in the ledger): stretched from the spec's original 20h to 7 days, the
// existing client-side onError->gradient fallback already covers the interim, so a
// longer window trades a bounded, low-stakes staleness risk for a large volume cut
// (worst case ~2,700/mo at 20h -> ~386/mo at 7 days, comfortably under the 500/mo
// cap even if every venue went all-Google at max pool size).
const REFRESH_STALE_HOURS = 24 * 7;
// Same-day follow-up #2 (Jim asked "why wait at all, can't we tell a dead photo
// apart from a blip?"): yes, for the common case. Google's media endpoint returns
// a real HTTP 404 when a photo resource is genuinely gone (business removed it,
// Google's moderation pulled it, the place closed), refreshGoogleMediaUri()
// surfaces that distinctly now, and the loop below reacts to a 404 IMMEDIATELY,
// no waiting. This backstop constant only covers the AMBIGUOUS failure modes
// (rate limits, 5xx, network errors, or a 403 that could just as easily mean an
// API-key/billing problem as a dead photo), reacting to those instantly risks a
// false-positive mass-reassignment (a billing hiccup would make many unrelated
// photos fail at once; that's a config problem to go fix, not a sign hundreds of
// venues suddenly need new photos). A row stuck on ambiguous failures for TWICE
// the normal refresh interval with no successful refresh finally falls back too,
// so nothing stays stuck forever even in the unclear case.
const CONFIRMED_DEAD_HOURS = REFRESH_STALE_HOURS * 2;

/** Card Imagery Build Spec Phase 2 §5.5, nightly compliant Google URI refresh.
 *  Spec's own sizing note ruled out refreshing whole pools (~200-350 calls/night,
 *  "TOO MANY") and mandated this narrower scope instead: only `venue_photos` rows
 *  (source='google', approved) that are the CURRENT pick for at least one visible
 *  (published/needs_review) thing right now, "assigned serving photos, not whole
 *  pools." Every refresh ALSO propagates the new URL to every `things.photo_url`
 *  currently pointing at the old one, updating venue_photos alone would leave
 *  already-landed things silently serving the stale, soon-to-expire URI (they
 *  don't live-join the pool table; photo_url is a snapshot written at resolve
 *  time). Shares the exact image_spend cap counter the resolver uses
 *  (loadSpend/saveSpend/CAP), on cap-exceeded, keeps yesterday's URI and logs
 *  `over_cap`, per spec's own words, rather than either silently overspending or
 *  silently dropping the row.
 *
 *  2026-07-10 addendum (Jim's ask), automated dead-photo fallback + notification:
 *  a row confirmed gone (a real 404 from Google, checked on EVERY attempt, no
 *  waiting) OR stuck on ambiguous failures for CONFIRMED_DEAD_HOURS is handled by
 *  `handleDeadVenuePhoto`: the dead row is deleted, a fresh Wikimedia candidate is
 *  searched for and auto-approved into the freed pool slot if one clears the same
 *  quality/relevance gate the resolver itself uses, and every thing currently
 *  showing the dead photo is updated to the replacement (or reset to the gradient
 *  placeholder if no replacement was found, "motif" isn't buildable yet, Phase 3
 *  hasn't started). Every fallback is collected and surfaced in the nightly digest
 *  email (`sendDigest`'s new `venueFallbacks` field) so Jim can go re-review the
 *  auto-assigned stand-in and hunt for a better photo himself if he wants one, *  this NEVER happens silently.
 *
 *  Explicitly OUT OF SCOPE: the ~14 legacy direct-Google food/drink `things` rows
 *  from Phase 1 §4.5, those store only a raw photoUri, no stable photo-resource-
 *  name column (the Phase 2 §5.1 DDL Jim ran doesn't add one to `things`, only to
 *  `venue_photos`), so there's nothing to refresh OR fall back on for them without
 *  a fresh Place Details call each time, flagged in the ledger as a known,
 *  already-accepted gap, not silently patched by inventing a new column outside
 *  the founder-approved DDL. */
export async function refreshVenuePhotoServingUrls(sb: SupabaseClient): Promise<{
  refreshed: number; skipped: number; overCap: number; failed: number; fallbacks: VenueFallbackEvent[];
}> {
  const stats = { refreshed: 0, skipped: 0, overCap: 0, failed: 0, fallbacks: [] as VenueFallbackEvent[] };

  const { data: googlePool, error: gpErr } = await sb
    .from('venue_photos')
    .select('id, venue_id, stable_ref, serving_url, refreshed_at, created_at')
    .eq('approved', true)
    .eq('source', 'google');
  if (gpErr || !googlePool?.length) return stats;

  const { data: assignedThings, error: atErr } = await sb
    .from('things').select('photo_url')
    .eq('photo_source', 'google').not('venue_id', 'is', null)
    .in('status', ['published', 'needs_review']);
  if (atErr) return stats;
  const assignedUrls = new Set((assignedThings ?? []).map((t) => t.photo_url as string).filter(Boolean));

  const now = Date.now();
  const ageHours = (p: { refreshed_at: unknown; created_at: unknown }) => {
    const since = (p.refreshed_at as string) ?? (p.created_at as string);
    return (now - new Date(since).getTime()) / 3_600_000;
  };
  const due = googlePool.filter((p) => {
    if (!p.serving_url || !assignedUrls.has(p.serving_url as string)) return false; // not rendering anywhere right now
    return ageHours(p) >= REFRESH_STALE_HOURS;
  });
  stats.skipped = googlePool.length - due.length;
  if (!due.length) return stats;

  const month = monthKey();
  const spend = await loadSpend(sb, month);
  let calls = spend.google_calls;
  let overCap = spend.over_cap;

  for (const row of due) {
    if (calls >= CAP) { overCap++; stats.overCap++; continue; }
    calls++;
    const result = await refreshGoogleMediaUri(row.stable_ref as string);

    if (result.status === 'not_found') {
      // Google itself confirms this exact photo is gone, react immediately, no
      // waiting period. This is the common real-death case (removed/moderated
      // photo, closed business).
      const event = await handleDeadVenuePhoto(sb, row as { id: string; venue_id: string; stable_ref: string; serving_url: string });
      if (event) stats.fallbacks.push(event);
      continue;
    }

    if (result.status === 'error') {
      stats.failed++;
      // Ambiguous failure (not a confirmed 404), only escalate to the fallback
      // once it's been stuck this way for a full CONFIRMED_DEAD_HOURS backstop
      // (see the constant's comment for why this case specifically still waits).
      if (ageHours(row) >= CONFIRMED_DEAD_HOURS) {
        const event = await handleDeadVenuePhoto(sb, row as { id: string; venue_id: string; stable_ref: string; serving_url: string });
        if (event) stats.fallbacks.push(event);
      }
      continue;
    }

    // result.status === 'ok'
    const oldUrl = row.serving_url as string;
    const { error: vpErr } = await sb
      .from('venue_photos')
      .update({ serving_url: result.url, refreshed_at: new Date().toISOString() })
      .eq('id', row.id as string);
    if (vpErr) { stats.failed++; continue; }
    // Propagate to every thing currently displaying the old URL (see function comment).
    await sb.from('things').update({ photo_url: result.url }).eq('photo_url', oldUrl).eq('photo_source', 'google');
    stats.refreshed++;
  }

  await saveSpend(sb, month, calls, overCap);

  const failureRate = due.length ? stats.failed / due.length : 0;
  if (failureRate > 0.2) {
    console.log(
      `  [venue-refresh] ALERT: ${(failureRate * 100).toFixed(0)}% failure rate ` +
        `(${stats.failed}/${due.length}), check GOOGLE_PLACES_KEY / Places API status`,
    );
  }
  return stats;
}

/** 2026-07-10 addendum, a Google venue photo confirmed dead (see
 *  CONFIRMED_DEAD_HOURS above): delete the dead pool row, search Wikimedia for a
 *  replacement using the SAME gate/scorer the resolver and cockpit fetch already
 *  share (never a separate, weaker check), and auto-approve the best survivor into
 *  the freed pool slot if one exists. Every thing currently displaying the dead
 *  photo is updated to the replacement, or, Card Imagery Build Spec Phase 3 §6.2, *  its own deterministic motif/big-type assignment if no replacement was found
 *  (the same `assignVisual()` every other no-photo path uses, not a special case).
 *  Free (Wikimedia costs no cap budget) and always reported back to the caller for
 *  the nightly digest, never applied silently. */
async function handleDeadVenuePhoto(
  sb: SupabaseClient,
  row: { id: string; venue_id: string; stable_ref: string; serving_url: string },
): Promise<VenueFallbackEvent | null> {
  const { data: venue } = await sb.from('venues').select('id, display_name, lat, lng').eq('id', row.venue_id).maybeSingle();
  if (!venue) return null;
  const venueName = venue.display_name as string;

  await sb.from('venue_photos').delete().eq('id', row.id);

  let replacementUrl: string | null = null;
  let replacementAttribution: string | null = null;

  if (venue.lat != null && venue.lng != null) {
    const { data: existingRefs } = await sb.from('venue_photos').select('stable_ref').eq('venue_id', row.venue_id);
    const seen = new Set((existingRefs ?? []).map((r) => r.stable_ref as string));
    const wm = await wikimediaGeosearch(venue.lat as number, venue.lng as number);
    const best = rankWikimediaCandidates(wm, { title: venueName }).find((c) => !seen.has(c.title));
    if (best) {
      const attribution = `${best.artist} · ${best.license} · Wikimedia Commons`;
      const { data: maxSort } = await sb
        .from('venue_photos').select('sort_order').eq('venue_id', row.venue_id).eq('approved', true)
        .order('sort_order', { ascending: false }).limit(1);
      const nextSort = ((maxSort?.[0]?.sort_order as number) ?? -1) + 1;
      const { error: insErr } = await sb.from('venue_photos').insert({
        venue_id: row.venue_id, source: 'wikimedia', stable_ref: best.title, serving_url: best.url,
        attribution, approved: true, sort_order: nextSort, refreshed_at: new Date().toISOString(),
      });
      if (!insErr) { replacementUrl = best.url; replacementAttribution = attribution; }
    }
  }

  if (replacementUrl) {
    await sb.from('things')
      .update({ photo_url: replacementUrl, photo_source: 'wikimedia', photo_attribution: replacementAttribution })
      .eq('photo_url', row.serving_url).eq('photo_source', 'google');
  } else {
    // Phase 3 §6.2: each affected thing gets its own deterministic motif/big-type
    // assignment (category + marquee-venue match), not a blanket bare placeholder.
    const { data: affected } = await sb
      .from('things')
      .select('id, title, happening_category, lat, lng')
      .eq('photo_url', row.serving_url).eq('photo_source', 'google');
    for (const t of affected ?? []) {
      const marquee = matchMarqueeVenue({ title: t.title as string, lat: (t.lat as number) ?? undefined, lng: (t.lng as number) ?? undefined });
      const visual = assignVisual({ id: t.id as string, happening_category: t.happening_category }, marquee?.key);
      await sb.from('things')
        .update({
          photo_url: null, photo_source: 'motif', photo_attribution: null,
          visual_kind: visual.visual_kind, visual_key: visual.visual_key, visual_seed: visual.visual_seed,
        })
        .eq('id', t.id);
    }
  }

  return { venueName, replacement: replacementUrl ? 'wikimedia' : 'none' };
}

// Images desk (cockpit Images tab, 2026-07-11), Part C, nightly free candidate
// prefetch. Runs the Wikimedia title-search (findMoreOptions, never Google,
// never the paid cap) for published things still sitting on a motif/placeholder
// with no real photo_options yet, persisting whatever it finds, so the desk
// opens with its candidate strips pre-loaded instead of fetching while Jim
// pages. Bounded per night so the run stays inside its window; re-searching
// last night's empties is deliberate (new Commons uploads land constantly) and
// the cap keeps that cheap.
const DESK_PREFETCH_CAP = 150;

export async function prefetchDeskCandidates(sb: SupabaseClient): Promise<{ searched: number; widened: number }> {
  const base = () =>
    sb.from('things')
      .select('id, title, neighborhood, happening_category, lat, lng, photo_options')
      .eq('status', 'published')
      .or('photo_url.is.null,photo_source.in.(placeholder,motif)')
      .limit(1000);
  // photo_ack is the desk's "looks right as-is" dismissal, excluded when the
  // column exists; before that migration lands, fall back to the plain scan
  // (prefetching for a dismissed item is wasted-but-harmless, not wrong).
  let res = await base().eq('photo_ack', false);
  if (res.error) res = await base();
  if (res.error) throw new Error(res.error.message);

  const pending = (res.data ?? [])
    .filter((t) => !(((t.photo_options as ImageOption[] | null) ?? []).some((o) => o.url)))
    .slice(0, DESK_PREFETCH_CAP);

  let widened = 0;
  for (const t of pending) {
    const existing = ((t.photo_options as ImageOption[] | null) ?? []);
    const merged = await findFreeCandidates({
      title: t.title as string,
      neighborhood: (t.neighborhood as string) ?? null,
      happening_category: (t.happening_category as string) ?? null,
      lat: (t.lat as number) ?? null,
      lng: (t.lng as number) ?? null,
    }, existing);
    // Persist only when the search actually widened the set, a no-hit search
    // shouldn't churn the row at all (same rule as the desk's on-demand route).
    const before = new Set(existing.filter((o) => o.url).map((o) => o.url));
    if (merged.some((o) => o.url && !before.has(o.url))) {
      await sb.from('things').update({ photo_options: merged }).eq('id', t.id as string);
      widened++;
    }
  }
  return { searched: pending.length, widened };
}
