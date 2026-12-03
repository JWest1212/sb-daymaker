// ingest/modes.ts
//
// The one-off modes of `npx tsx ingest/run.ts`, chosen by an environment flag
// instead of the nightly run. Rebuild Wave 1 (T9) kept only the ones still in
// use and deleted the rest, whose one-time job is done (the weight, voice,
// venue-seed, confidence preview and backfill, event-key, dedupe shadow,
// event-sources, civic, hero-eligible, meal and series passes).
//
//   ENRICH_BACKFILL=1            re-enrich rows missing a blurb, tags or activities
//   IMAGE_BACKFILL=1             images for needs_review rows (IMAGE_FORCE=1: all of them)
//   IMAGE_BACKFILL_PUBLISHED=1   re-resolve published rows' images
//   IMAGE_BACKFILL_FOOD=1        food and drink rows through direct Google
//   REPEAT_BACKFILL=1            spread over-repeated photos (REPEAT_THRESHOLD)
//   CONFIDENCE_GATE_APPLY=1      publish or hold every row left in needs_review now
//   RETIRE_DRYRUN=1 / RETIRE_APPLY=1     archive finished events
//   AREAS_DRYRUN=1 / AREAS_BACKFILL=1    give area-less rows an area
//   TITLES_DRYRUN=1 / TITLES_BACKFILL=1  clean titles of rows already landed
//
// The backfill bodies moved here unchanged from ingest/run.ts.

import type { SupabaseClient } from '@supabase/supabase-js';
import { getDb } from './db';
import { enrich } from './enrich';
import { landTags } from './land';
import {
  resolveImages, isDirectGoogleFoodCandidate, loadVenuePools, matchVenueForCandidate,
  type ResolveStats,
} from './images';
import { matchMarqueeVenue } from './marqueeVenues';
import { pickFromPool } from '../lib/venuePool';
import { assignVisual } from '../lib/visualAssignment';
import { sbDay } from '../lib/explore';
import { retirePastEvents, formatRetireReport } from './retire';
import { resolveLeftovers, revalidatePublicSurfaces } from './steps/publish';
import type { Candidate, Tod } from '../packages/shared/types';

type Mode = () => Promise<void>;

/** The one-off mode an environment asks for, or null for the nightly run.
 *  First match wins, in the order the flags were always checked. */
export function pickMode(env: Record<string, string | undefined>): Mode | null {
  const on = (k: string) => env[k] === '1';
  if (on('ENRICH_BACKFILL')) return backfillEnrich;
  if (on('IMAGE_BACKFILL')) return backfillImages;
  if (on('IMAGE_BACKFILL_PUBLISHED')) return backfillPublishedImages;
  if (on('IMAGE_BACKFILL_FOOD')) return backfillFoodImages;
  if (on('REPEAT_BACKFILL')) return backfillRepeatImages;
  if (on('CONFIDENCE_GATE_APPLY')) return runPublishGateOnce;
  if (on('RETIRE_DRYRUN')) return () => retireOnce(true);
  if (on('RETIRE_APPLY')) return () => retireOnce(false);
  if (on('AREAS_DRYRUN')) return () => areasOnce(true);
  if (on('AREAS_BACKFILL')) return () => areasOnce(false);
  if (on('TITLES_DRYRUN')) return () => titlesOnce(true);
  if (on('TITLES_BACKFILL')) return () => titlesOnce(false);
  return null;
}

/** One-time / on-demand: enrich existing published/needs_review rows that are MISSING
 *  something, no blurb, zero occasion tags (W2.2: backfill the untagged ~179), or zero
 *  Activity tags (Home Rework spec §6.2: pre-Activity-taxonomy rows).
 *  starts_at is never written; and a blurb is written ONLY when the row had none, so
 *  founder-edited blurbs are never overwritten (tags/activities-only enrich for
 *  already-blurbed rows). Idempotent: landTags ignores duplicates; the activities
 *  update only ever fires on a row whose activities was empty going in.
 *  REQUIRES supabase/migrations/20260711_activities.sql applied first, the select
 *  below will fail on a DB that doesn't have the `activities` column yet. */
async function backfillEnrich() {
  const sb = getDb();
  const { data, error } = await sb
    .from('things')
    .select('id, type, title, blurb, happening_tier, happening_category, neighborhood, address, price_band, time_of_day_fit, is_21_plus, source, reason_to_go, local_note, last_confirmed, status, activities, data_confidence, thing_tags ( tag )')
    .in('status', ['published', 'needs_review'])
    // Data Arch Redesign 24 Phase 5, "low-confidence and stale re-checked
    // first" (§5): worst rows attempted first, so a truncated batch (an AI
    // timeout, a future row cap) upgrades the neediest records, not whichever
    // happened to sort first in the DB.
    .order('data_confidence', { ascending: true, nullsFirst: true });
  if (error) throw new Error(`backfill select: ${error.message}`);
  const all = data ?? [];

  // A row needs enrichment if it has no blurb, no occasion tags, or no activities yet.
  const tagCount = (r: Record<string, unknown>) => ((r.thing_tags as unknown[]) ?? []).length;
  const activityCount = (r: Record<string, unknown>) => ((r.activities as unknown[]) ?? []).length;
  const rows = all.filter((r) => r.blurb == null || tagCount(r) === 0 || activityCount(r) === 0);
  // Rows that already have a blurb: enrich for TAGS/ACTIVITIES only, never overwrite their blurb.
  const hadBlurb = new Set(rows.filter((r) => r.blurb != null).map((r) => r.id as string));
  const hadActivities = new Set(rows.filter((r) => activityCount(r) > 0).map((r) => r.id as string));
  console.log(
    `\n[enrich-backfill] ${all.length} published/needs_review rows · ${rows.length} missing blurb/tags/activities ` +
      `(${rows.length - hadBlurb.size} need a blurb, ${rows.length - hadActivities.size} need activities)\n`,
  );
  if (!rows.length) return;

  const cands: Candidate[] = rows.map((r) => ({
    id: r.id as string,
    type: r.type,
    status: 'needs_review',
    title: r.title as string,
    tier: Number(r.happening_tier) as Candidate['tier'],
    happening_category: r.happening_category,
    neighborhood: r.neighborhood ?? undefined,
    address: (r.address as string) ?? '',
    price_band: r.price_band ?? null,
    time_of_day_fit: (r.time_of_day_fit as Tod[]) ?? [],
    starts_at: null, // deliberately not loaded, enrich must never see it
    ends_at: null,
    source_url: (r.source as string) ?? '',
    reason_to_go: r.reason_to_go ?? undefined,
    local_note: r.local_note ?? undefined,
    is_21_plus: (r.is_21_plus as boolean) ?? undefined,
    last_confirmed: (r.last_confirmed as string)?.slice(0, 10) ?? '',
    start_strategy: 'none',
  }));

  const enriched = await enrich(cands, { sb });
  let updated = 0;
  let activitiesWritten = 0;
  for (const c of enriched) {
    const fillBlurb = c.blurb && !hadBlurb.has(c.id);
    const fillActivities = !hadActivities.has(c.id) && (c.proposed_activities?.length ?? 0) > 0;
    if (!fillBlurb && !fillActivities) continue;
    const payload: Record<string, unknown> = {};
    if (fillBlurb) {
      payload.blurb = c.blurb;
      payload.blurb_long = c.blurb_long ?? null;
    }
    if (fillActivities) payload.activities = c.proposed_activities; // NOT starts_at, ever
    const { error: upErr } = await sb.from('things').update(payload).eq('id', c.id);
    if (upErr) throw new Error(`backfill update ${c.id}: ${upErr.message}`);
    if (fillBlurb) updated++;
    if (fillActivities) activitiesWritten++;
  }
  const tagged = await landTags(sb, enriched);
  console.log(`\n[enrich-backfill] wrote ${updated} missing blurbs · ${activitiesWritten} activities backfills · inserted ${tagged} tags`);
}

/** Card Imagery Build Spec Phase 0 §3.1.6, one-off, read-only coverage report from
 *  live data. No schema changes, no writes: things-per-category × photo_source, plus
 *  Tier-1 event address clusters (a simple normalized-address grouping, the real
 *  lat/lng-radius + fuzzy-name clustering is Phase 2 §5.2's dedicated seeding script;
 *  this just needs enough real concentration data for Jim to eyeball before then). */
async function emitCoverageReport(sb: SupabaseClient) {
  const { data, error } = await sb
    .from('things')
    .select('happening_category, photo_source, happening_tier, address, lat, lng')
    .in('status', ['published', 'needs_review']);
  if (error) throw new Error(`coverage-report select: ${error.message}`);
  const rows = data ?? [];

  const bySource = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const cat = (r.happening_category as string) ?? '(none)';
    const src = (r.photo_source as string) ?? '(none)';
    if (!bySource.has(cat)) bySource.set(cat, new Map());
    const m = bySource.get(cat)!;
    m.set(src, (m.get(src) ?? 0) + 1);
  }
  // 'pexels'/'placeholder' stay in this list post-Phase-3 specifically so this
  // report can show they're at zero, not because either is still assignable.
  const sources = ['owned', 'wikimedia', 'google', 'motif', 'pexels', 'placeholder'];
  console.log(`\n[coverage-report] ${rows.length} things · category × photo_source:`);
  console.log(`  ${'category'.padEnd(24)}${sources.map((s) => s.padEnd(12)).join('')}total`);
  const catRows = [...bySource].sort((a, b) => {
    const totalA = [...a[1].values()].reduce((x, y) => x + y, 0);
    const totalB = [...b[1].values()].reduce((x, y) => x + y, 0);
    return totalB - totalA;
  });
  for (const [cat, m] of catRows) {
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    const cells = sources.map((s) => String(m.get(s) ?? 0).padEnd(12)).join('');
    console.log(`  ${cat.padEnd(24)}${cells}${total}`);
  }

  // Tier-1 event address clusters (normalized string grouping), sorted by event count.
  const t1 = rows.filter((r) => Number(r.happening_tier) === 1 && r.address);
  const clusters = new Map<string, { count: number; lat: unknown; lng: unknown }>();
  for (const r of t1) {
    const key = (r.address as string).trim().toLowerCase();
    const entry = clusters.get(key) ?? { count: 0, lat: r.lat, lng: r.lng };
    entry.count++;
    clusters.set(key, entry);
  }
  const sorted = [...clusters].filter(([, v]) => v.count >= 2).sort((a, b) => b[1].count - a[1].count);
  console.log(
    `\n[coverage-report] Tier-1 event address clusters (>=2 events): ${sorted.length} of ` +
      `${clusters.size} distinct addresses (seeds the Phase 2 venue registry)`,
  );
  for (const [addr, v] of sorted.slice(0, 60)) {
    const coords = v.lat != null && v.lng != null ? ` (${v.lat}, ${v.lng})` : '';
    console.log(`  ×${String(v.count).padStart(2)}  ${addr}${coords}`);
  }
  if (sorted.length > 60) console.log(`  … ${sorted.length - 60} more`);
}

/** One-time / on-demand: resolve images for existing needs_review rows still on the
 *  placeholder (rows landed before Phase 13). Updates photo_url/source/options. */
async function backfillImages() {
  const sb = getDb();
  const force = process.env.IMAGE_FORCE === '1'; // re-resolve every row (skip cache), refresh alternates
  let q = sb
    .from('things')
    .select('id, type, title, happening_tier, happening_category, neighborhood, address, price_band, place_id, photo_source, venue_id, data_confidence')
    .eq('status', 'needs_review')
    // Data Arch Redesign 24 Phase 5, low-confidence/stale rows first (§5), same
    // rationale as backfillEnrich's ordering above.
    .order('data_confidence', { ascending: true, nullsFirst: true });
  if (!force) q = q.or('photo_source.is.null,photo_source.eq.placeholder');
  const { data, error } = await q;
  if (error) throw new Error(`image-backfill select: ${error.message}`);
  const rows = data ?? [];
  console.log(`\n[image-backfill] ${rows.length} needs_review rows${force ? ' (force refresh)' : ' without a real image'}\n`);
  if (!rows.length) return;

  const cands: Candidate[] = rows.map((r) => ({
    id: r.id as string, type: r.type, status: 'needs_review', title: r.title as string,
    tier: Number(r.happening_tier) as Candidate['tier'], happening_category: r.happening_category,
    neighborhood: r.neighborhood ?? undefined, address: (r.address as string) ?? '',
    price_band: r.price_band ?? null, time_of_day_fit: [], starts_at: null, ends_at: null,
    source_url: '', place_id: (r.place_id as string) ?? undefined,
    venue_id: (r.venue_id as string) ?? undefined,
    last_confirmed: '', start_strategy: 'none',
  }));

  const { cands: resolved, stats } = await resolveImages(cands, sb, { force });
  let updated = 0;
  for (const c of resolved) {
    // Phase 3 §6.2: every candidate now resolves to EITHER a real photo OR a
    // motif/big-type assignment (`visual_kind`), `photo_source` is never the bare
    // 'placeholder' out of resolveImages() anymore. Only skip the write when
    // truly nothing was found/assigned at all AND no alternates exist either
    // (shouldn't happen post-Phase-3, kept as a defensive no-op guard).
    const hasAlternates = (c.photo_options ?? []).some((o) => o.url);
    if (!c.photo_url && !c.visual_kind && !hasAlternates) continue; // still nothing, leave it
    const { error: upErr } = await sb
      .from('things')
      .update({
        photo_url: c.photo_url ?? null, photo_source: c.photo_source,
        photo_options: c.photo_options ?? [], photo_attribution: c.photo_attribution ?? null,
        visual_kind: c.visual_kind ?? null, visual_key: c.visual_key ?? null, visual_seed: c.visual_seed ?? null,
        ...(c.venue_id ? { venue_id: c.venue_id } : {}),
      })
      .eq('id', c.id);
    if (upErr) throw new Error(`image-backfill update ${c.id}: ${upErr.message}`);
    updated++;
  }
  console.log(`\n[image-backfill] updated ${updated} images, free ${stats.free} · google ${stats.google} · motif ${stats.motif} · over-cap ${stats.overCap}`);

  // Card Imagery Build Spec Phase 0 §3.1.6, one-off, read-only coverage report from
  // live data: seeds the Phase 2 venue registry with real concentration data.
  await emitCoverageReport(sb);
}

/** Card Imagery Build Spec Phase 0, one-time / on-demand, explicitly authorized by
 *  Jim (2026-07-09): a broader pass over PUBLISHED rows. `IMAGE_BACKFILL` above never
 *  reaches these, Explore's RLS policy only ever serves `status='published'`, so
 *  without this the public feed doesn't visibly change (see the 2026-07-09 ledger
 *  entry, finding 8). No column or audit-log entry distinguishes a founder's manual
 *  cockpit pick from an auto-pick, so this CAN silently overwrite a hand-picked
 *  photo, a risk Jim accepted explicitly rather than have this function guess at a
 *  workaround.
 *
 *  v2 (2026-07-09, same day), reordered after the first run showed the bug this
 *  comment now documents: `cacheKey()` is TITLE-based, not address-based, so most of
 *  ~505 Tier-1 events (mostly unique titles even at a shared venue) turned out to be
 *  cache MISSES, not hits, the original "events are basically free" assumption was
 *  wrong. Gathering fresh Pexels/Wikimedia for all of them first exhausted Pexels'
 *  ~200/hr free-tier quota before the 54 Tier-2/3 places got a turn, and the
 *  resolver's own "don't spend Google while Pexels is rate-limited" guard then also
 *  blocked their Google fallback, 52/54 places landed on placeholder, a real
 *  regression for rows that likely had a decent (if generic) photo before this ran.
 *  Fixed by flipping the order and how Tier-1 is handled:
 *   - Tier-2/3 places run FIRST, forced, the only branch worth spending Pexels/
 *     Google budget on. Bounded (~80 rows), safe under both the rate limit and the
 *     Google monthly cap (only place_id food_drink_spot rows with no free hit can
 *     reach Google at all).
 *   - Tier-1 events are a direct, no-network UPDATE, not a resolveImages() call.
 *     `eventDefaultsToNoPhoto` forces their display to placeholder unconditionally
 *     regardless of what a search would find, so gathering anything for them first
 *     was always pure waste against the shared quota, this version spends nothing
 *     on them and only touches rows not already on placeholder (idempotent, safe to
 *     re-run any time). Their photo_options (cockpit alternates) aren't refreshed by
 *     this pass; use the picker's "find more options" on a given event if needed.
 *
 *  v3 (2026-07-09, same day), a v2 re-run still hit a fresh Pexels 429 on only 54
 *  candidates, leaving 22 places on placeholder (down from 52, but not zero), *  apparently the free-tier quota hadn't fully replenished within the assumed
 *  ~1hr window. Tier-2/3 now also skips any row already on 'wikimedia'/'google'/
 *  'owned', so a re-run only spends quota on rows still stuck at 'pexels' or
 *  'placeholder' instead of re-confirming ones already fixed, cheaper each time
 *  and naturally converges to zero-remaining over a few re-runs regardless of
 *  exactly how long Pexels' quota window turns out to be. */
async function backfillPublishedImages() {
  const sb = getDb();
  const { data, error } = await sb
    .from('things')
    .select('id, type, title, happening_tier, happening_category, neighborhood, address, lat, lng, price_band, place_id, photo_source, visual_kind, venue_id')
    .eq('status', 'published');
  if (error) throw new Error(`published-image-backfill select: ${error.message}`);
  const rows = data ?? [];
  console.log(`\n[published-image-backfill] ${rows.length} published rows`);
  if (!rows.length) return;

  const toCand = (r: (typeof rows)[number]): Candidate => ({
    id: r.id as string, type: r.type, status: 'needs_review', title: r.title as string,
    tier: Number(r.happening_tier) as Candidate['tier'], happening_category: r.happening_category,
    neighborhood: r.neighborhood ?? undefined, address: (r.address as string) ?? '',
    price_band: r.price_band ?? null, time_of_day_fit: [], starts_at: null, ends_at: null,
    source_url: '', place_id: (r.place_id as string) ?? undefined,
    venue_id: (r.venue_id as string) ?? undefined,
    last_confirmed: '', start_strategy: 'none',
  });

  // 2026-07-10, loaded once so the Tier-1 fast path below can check for a
  // venue-pool match (Build Spec §2 priority table: pool beats the Tier-1
  // default) without a per-row network call, venue_photos is a local DB read.
  const { byId: venuesById, byPlaceId: venuesByPlaceId, poolsByVenueId } = await loadVenuePools(sb);
  const today = sbDay(Date.now());

  const tier1Rows = rows.filter((r) => Number(r.happening_tier) === 1);
  // Card Imagery Build Spec Phase 0, only re-force rows not already on a
  // relevance-first source: a re-run (e.g. after a Pexels 429) shouldn't re-spend
  // quota re-confirming the ones that already got wikimedia/google/owned. Makes
  // repeated runs cheaper and self-converging instead of re-attempting all ~80
  // Tier-2/3 rows every time, observed necessary 2026-07-09 when a second run
  // still hit a fresh 429 on only 54 candidates (Pexels' quota apparently hadn't
  // fully replenished from the first run within the assumed ~1hr window).
  // Phase 3 §6.2: 'motif' joins the good-sources set, a deterministic motif/
  // big-type assignment is as settled as a real photo pick; a founder who wants a
  // different pick overrides it via the cockpit's picker, not a blanket re-force.
  const GOOD_SOURCES = new Set(['wikimedia', 'google', 'owned', 'motif']);
  const otherRows = rows.filter(
    (r) => Number(r.happening_tier) !== 1 && !GOOD_SOURCES.has(r.photo_source as string),
  );
  console.log(
    `[published-image-backfill] ${otherRows.length} Tier-2/3 (forced refresh, runs first) · ` +
      `${tier1Rows.length} Tier-1 (direct update, no network)`,
  );

  // Tier-2/3 first, see the function comment for why order matters here.
  const others = otherRows.length
    ? await resolveImages(otherRows.map(toCand), sb, { force: true })
    : { cands: [] as Candidate[], stats: null as ResolveStats | null };

  let updated = 0;
  for (const c of others.cands) {
    // Same guard as image-backfill: don't drop real photo_options just because the
    // display auto-pick landed on a motif/big-type assignment instead of a photo.
    const hasAlternates = (c.photo_options ?? []).some((o) => o.url);
    if (!c.photo_url && !c.visual_kind && !hasAlternates) continue;
    const { error: upErr } = await sb
      .from('things')
      .update({
        photo_url: c.photo_url ?? null, photo_source: c.photo_source,
        photo_options: c.photo_options ?? [], photo_attribution: c.photo_attribution ?? null,
        visual_kind: c.visual_kind ?? null, visual_key: c.visual_key ?? null, visual_seed: c.visual_seed ?? null,
        ...(c.venue_id ? { venue_id: c.venue_id } : {}),
      })
      .eq('id', c.id);
    if (upErr) throw new Error(`published-image-backfill update ${c.id}: ${upErr.message}`);
    updated++;
  }

  // Tier-1: deterministic, no resolveImages() call, see the function comment.
  // `assignVisual` is pure (no network) so this stays the cheap, no-network
  // direct-update path the function comment promises; venue-pool/marquee lookups
  // are local map reads, not API calls.
  // 2026-07-10 exception (Jim's ask): a venue-POOL match wins over the Tier-1
  // default (Build Spec §2 priority table, "Venue pool... any card (place or
  // dated event)", ranked above "Motif... all remaining dated events"). Checked
  // BEFORE the "already assigned, skip" guard on every row (not just unresolved
  // ones), pools grow as Jim curates more venues, so a row already sitting on
  // 'motif' from a prior run still needs re-checking against the CURRENT pool
  // state, not skipped forever.
  let tier1Updated = 0;
  for (const r of tier1Rows) {
    const matchedVenue = matchVenueForCandidate(
      { venue_id: (r.venue_id as string) ?? undefined, place_id: (r.place_id as string) ?? undefined },
      venuesById, venuesByPlaceId,
    );
    const pool = matchedVenue ? poolsByVenueId.get(matchedVenue.id) : undefined;

    if (pool && pool.length) {
      const picked = pool[pickFromPool(r.id as string, today, pool.length)];
      if (r.photo_source === picked.source && r.venue_id === matchedVenue!.id) continue; // already correct
      const { error: upErr } = await sb
        .from('things')
        .update({
          photo_url: picked.url, photo_source: picked.source,
          photo_attribution: picked.attribution ?? null,
          visual_kind: null, visual_key: null, visual_seed: null,
          venue_id: matchedVenue!.id,
        })
        .eq('id', r.id);
      if (upErr) throw new Error(`published-image-backfill tier-1 pool update ${r.id}: ${upErr.message}`);
      tier1Updated++;
      continue;
    }

    if (r.photo_source === 'motif' && r.visual_kind) continue; // already correctly assigned, no pool match
    const marquee = matchMarqueeVenue({ title: r.title as string, lat: (r.lat as number) ?? undefined, lng: (r.lng as number) ?? undefined });
    const visual = assignVisual({ id: r.id as string, happening_category: r.happening_category }, marquee?.key);
    const { error: upErr } = await sb
      .from('things')
      .update({
        photo_url: null, photo_source: 'motif',
        visual_kind: visual.visual_kind, visual_key: visual.visual_key, visual_seed: visual.visual_seed,
      })
      .eq('id', r.id);
    if (upErr) throw new Error(`published-image-backfill tier-1 update ${r.id}: ${upErr.message}`);
    tier1Updated++;
  }
  updated += tier1Updated;

  console.log(
    `\n[published-image-backfill] updated ${updated}/${rows.length} things ` +
      `(${tier1Updated} Tier-1 direct, ${updated - tier1Updated} Tier-2/3 via resolver)`,
  );
  if (others.stats) {
    console.log(
      `  tier-2/3 (forced)     free ${others.stats.free} · google ${others.stats.google} · ` +
        `motif ${others.stats.motif} · over-cap ${others.stats.overCap}`,
    );
  }

  await emitCoverageReport(sb);
}

/** Card Imagery Build Spec Phase 1 §4.5, scoped backfill for the new direct-Google
 *  food/drink routing: re-resolves ONLY published food_drink_spot / weekly_special /
 *  happyhour-type rows carrying a place_id, forced (so an already-cached Wikimedia/
 *  Pexels pick gets re-ranked through the food-first Google routing). Deliberately
 *  scoped instead of a blanket forced pass, the spec's own "run a scoped backfill for
 *  the food set only," and the same reasoning as the Phase 0 published-images split:
 *  small and bounded keeps it inside the free-tier rate limit and the Google cap. */
async function backfillFoodImages() {
  const sb = getDb();
  const { data, error } = await sb
    .from('things')
    .select('id, type, title, happening_tier, happening_category, neighborhood, address, price_band, place_id, photo_source, venue_id')
    .eq('status', 'published')
    .not('place_id', 'is', null);
  if (error) throw new Error(`food-image-backfill select: ${error.message}`);
  const rows = (data ?? []).filter((r) =>
    isDirectGoogleFoodCandidate({ happening_category: r.happening_category, type: r.type }));
  console.log(`\n[food-image-backfill] ${rows.length} published food/drink rows with a place_id (forced re-resolve)`);
  if (!rows.length) return;

  const cands: Candidate[] = rows.map((r) => ({
    id: r.id as string, type: r.type, status: 'needs_review', title: r.title as string,
    tier: Number(r.happening_tier) as Candidate['tier'], happening_category: r.happening_category,
    neighborhood: r.neighborhood ?? undefined, address: (r.address as string) ?? '',
    price_band: r.price_band ?? null, time_of_day_fit: [], starts_at: null, ends_at: null,
    source_url: '', place_id: (r.place_id as string) ?? undefined,
    venue_id: (r.venue_id as string) ?? undefined,
    last_confirmed: '', start_strategy: 'none',
  }));

  const { cands: resolved, stats } = await resolveImages(cands, sb, { force: true });
  let updated = 0;
  for (const c of resolved) {
    // Same guard as the other image backfills: don't drop real photo_options just
    // because the display auto-pick landed on a motif/big-type assignment.
    const hasAlternates = (c.photo_options ?? []).some((o) => o.url);
    if (!c.photo_url && !c.visual_kind && !hasAlternates) continue;
    const { error: upErr } = await sb
      .from('things')
      .update({
        photo_url: c.photo_url ?? null, photo_source: c.photo_source,
        photo_options: c.photo_options ?? [], photo_attribution: c.photo_attribution ?? null,
        visual_kind: c.visual_kind ?? null, visual_key: c.visual_key ?? null, visual_seed: c.visual_seed ?? null,
        ...(c.venue_id ? { venue_id: c.venue_id } : {}),
      })
      .eq('id', c.id);
    if (upErr) throw new Error(`food-image-backfill update ${c.id}: ${upErr.message}`);
    updated++;
  }
  console.log(
    `\n[food-image-backfill] updated ${updated}/${rows.length}, free ${stats.free} · google ${stats.google} · ` +
      `motif ${stats.motif} · over-cap ${stats.overCap}`,
  );
}

/** W2.3 one-time / on-demand: re-resolve the "repeat offenders", a photo_url shared by
 *  MORE than 3 published things, through the resolver with force + the new variety logic
 *  (category-aware queries + per-batch dedupe), so an over-repeated stock photo gets spread
 *  across distinct images. Free-tier only in practice: the resolver's Google gate/cap code
 *  is untouched, and we print image_spend before/after so any (capped) Google use is visible. */
async function backfillRepeatImages() {
  const sb = getDb();
  // Share-count above which a photo is an "offender" (spec default 3 = shared by 4+).
  // REPEAT_THRESHOLD=1 spreads even pairs, used after the first run left adjacent
  // duplicates (two library events on one State St photo) on the Month view.
  const threshold = Math.max(1, Number(process.env.REPEAT_THRESHOLD ?? 3));
  const month = new Date().toISOString().slice(0, 7);
  const spendBefore = (await sb.from('image_spend').select('google_calls').eq('month', month).maybeSingle()).data?.google_calls ?? 0;

  const { data, error } = await sb
    .from('things')
    .select('id, type, title, happening_tier, happening_category, neighborhood, address, price_band, place_id, photo_url, photo_source, venue_id')
    .eq('status', 'published')
    .not('photo_url', 'is', null);
  if (error) throw new Error(`repeat-backfill select: ${error.message}`);
  const rows = data ?? [];

  // Count photo_urls across published things; an "offender" is shared by > threshold.
  const counts = new Map<string, number>();
  for (const r of rows) counts.set(r.photo_url as string, (counts.get(r.photo_url as string) ?? 0) + 1);
  const offenders = new Set([...counts].filter(([, n]) => n > threshold).map(([u]) => u));
  const victims = rows.filter((r) => offenders.has(r.photo_url as string));

  console.log(`\n[repeat-backfill] ${offenders.size} photo_url(s) shared by >${threshold} published things · ${victims.length} rows to re-resolve`);
  for (const [u, n] of [...counts].filter(([, n]) => n > threshold).sort((a, b) => b[1] - a[1])) {
    console.log(`  ×${n}  ${String(u).slice(0, 90)}`);
  }
  const distinctBefore = new Set(victims.map((r) => r.photo_url as string)).size;
  if (!victims.length) { console.log('[repeat-backfill] nothing to do'); return; }

  const cands: Candidate[] = victims.map((r) => ({
    id: r.id as string, type: r.type, status: 'needs_review', title: r.title as string,
    tier: Number(r.happening_tier) as Candidate['tier'], happening_category: r.happening_category,
    neighborhood: r.neighborhood ?? undefined, address: (r.address as string) ?? '',
    price_band: r.price_band ?? null, time_of_day_fit: [], starts_at: null, ends_at: null,
    source_url: '', place_id: (r.place_id as string) ?? undefined,
    venue_id: (r.venue_id as string) ?? undefined,
    last_confirmed: '', start_strategy: 'none',
  }));

  const { cands: resolved, stats } = await resolveImages(cands, sb, { force: true });
  let updated = 0;
  for (const c of resolved) {
    // Phase 3 §6.2: same as image-backfill, a re-resolved victim can legitimately
    // lose its real photo (e.g. the shared one no longer scores) and fall to a
    // motif/big-type assignment instead of a bare placeholder.
    const hasAlternates = (c.photo_options ?? []).some((o) => o.url);
    if (!c.photo_url && !c.visual_kind && !hasAlternates) continue; // still nothing, leave it
    const { error: upErr } = await sb
      .from('things')
      .update({
        photo_url: c.photo_url ?? null, photo_source: c.photo_source,
        photo_options: c.photo_options ?? [], photo_attribution: c.photo_attribution ?? null,
        visual_kind: c.visual_kind ?? null, visual_key: c.visual_key ?? null, visual_seed: c.visual_seed ?? null,
        ...(c.venue_id ? { venue_id: c.venue_id } : {}),
      })
      .eq('id', c.id);
    if (upErr) throw new Error(`repeat-backfill update ${c.id}: ${upErr.message}`);
    updated++;
  }
  const distinctAfter = new Set(resolved.map((c) => c.photo_url ?? '(placeholder)')).size;
  const spendAfter = (await sb.from('image_spend').select('google_calls').eq('month', month).maybeSingle()).data?.google_calls ?? 0;
  console.log(
    `\n[repeat-backfill] re-resolved ${updated} rows · distinct photos ${distinctBefore} → ${distinctAfter} ` +
      `· free ${stats.free} · google ${stats.google} · motif ${stats.motif} · over-cap ${stats.overCap}`,
  );
  console.log(`[repeat-backfill] image_spend google_calls: ${spendBefore} → ${spendAfter} (${spendAfter === spendBefore ? 'unchanged, free tier only' : 'within-cap Google use'})`);
}

/** One-off CLI entry point (CONFIDENCE_GATE_APPLY=1): run the leftover pass
 *  once, on demand, outside the nightly schedule, the same function the
 *  nightly run calls (runNightlyUpkeep in ingest/steps/publish.ts). */
async function runPublishGateOnce() {
  const sb = getDb();
  const result = await resolveLeftovers(sb);
  console.log(`\n[leftovers] published ${result.published} · held ${result.held} · still in review ${result.remaining}\n`);
  // Run on demand outside the nightly, so finish the publish the way the
  // cockpit's approve route does: slugs + redirects, then refresh the site.
  if (result.published) {
    const { ensureSlugs } = await import('./slugs/backfill');
    const s = await ensureSlugs(sb);
    console.log(`[publish-gate] slugs things +${s.things} · redirects ${s.redirects}`);
    await revalidatePublicSurfaces();
  }
}

/** R1 W2.1. One-off CLI entry point (RETIRE_DRYRUN=1 / RETIRE_APPLY=1) for the
 *  archive-past step, the same function the nightly run calls. */
async function retireOnce(dryRun: boolean) {
  const sb = getDb();
  const report = await retirePastEvents(sb, { dryRun });
  console.log(formatRetireReport(report));
}

/** R1 W4.4. One-off CLI entry point (AREAS_DRYRUN=1 / AREAS_BACKFILL=1). */
async function areasOnce(dryRun: boolean) {
  const { backfillAreas, formatBackfillReport } = await import('./areasBackfill');
  const sb = getDb();
  console.log(formatBackfillReport(await backfillAreas(sb, { dryRun })));
}

/** R1 W5.1. One-off CLI entry point (TITLES_DRYRUN=1 / TITLES_BACKFILL=1). */
async function titlesOnce(dryRun: boolean) {
  const { backfillTitles, formatTitleReport } = await import('./audits/title_clean_backfill');
  const sb = getDb();
  console.log(formatTitleReport(await backfillTitles(sb, { dryRun })));
}
