// ingest/modes.ts
//
// The one-off modes of `npx tsx ingest/run.ts`, chosen by an environment flag
// instead of the nightly run. Rebuild Wave 1 (T9) kept only the ones still in
// use and deleted the rest, whose one-time job is done (the weight, voice,
// venue-seed, confidence preview and backfill, event-key, dedupe shadow,
// event-sources, civic, hero-eligible, meal and series passes).
//
//   ENRICH_BACKFILL=1            re-enrich rows missing a blurb, tags or activities
//   CONFIDENCE_GATE_APPLY=1      publish or hold every row left in needs_review now
//   RETIRE_DRYRUN=1 / RETIRE_APPLY=1     archive finished events
//   AREAS_DRYRUN=1 / AREAS_BACKFILL=1    give area-less rows an area
//   TITLES_DRYRUN=1 / TITLES_BACKFILL=1  clean titles of rows already landed
//   STORED_PHOTOS=dry-run|delete       delete the stored photo files (Wave 4, 6.4)
//
// The backfill bodies moved here unchanged from ingest/run.ts. Rebuild Wave 4
// (section 6.4) removed the image backfills: every picture is S06 art now.

import { getDb } from './db';
import { enrich } from './enrich';
import { landTags } from './land';
import { retirePastEvents, formatRetireReport } from './retire';
import { resolveLeftovers, revalidatePublicSurfaces } from './steps/publish';
import { deleteStoredPhotos, storedPhotosMode } from './storedPhotos';
import type { Candidate, Tod } from '../packages/shared/types';

type Mode = () => Promise<void>;

/** The one-off mode an environment asks for, or null for the nightly run.
 *  First match wins, in the order the flags were always checked. */
export function pickMode(env: Record<string, string | undefined>): Mode | null {
  const on = (k: string) => env[k] === '1';
  if (on('ENRICH_BACKFILL')) return backfillEnrich;
  if (on('CONFIDENCE_GATE_APPLY')) return runPublishGateOnce;
  if (on('RETIRE_DRYRUN')) return () => retireOnce(true);
  if (on('RETIRE_APPLY')) return () => retireOnce(false);
  if (on('AREAS_DRYRUN')) return () => areasOnce(true);
  if (on('AREAS_BACKFILL')) return () => areasOnce(false);
  if (on('TITLES_DRYRUN')) return () => titlesOnce(true);
  if (on('TITLES_BACKFILL')) return () => titlesOnce(false);
  const photos = storedPhotosMode(env.STORED_PHOTOS);
  if (photos) return async () => { await deleteStoredPhotos(getDb(), photos); };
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
