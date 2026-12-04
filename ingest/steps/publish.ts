// ingest/steps/publish.ts
//
// The nightly job's PUBLISH step (Rebuild Wave 1, T9): land tonight's
// candidates, then run the catalog passes that decide what the public sees.
//
//   landNight           the drop log, published rows (Rebuild Wave 2: no
//                       review queue), tags, recurring schedules,
//                       corroboration and reversible merges, then each
//                       source's run row is closed with its funnel counts.
//   runNightlyUpkeep    restock and re-enrich directives, closures, the venue
//                       upkeep from describe.ts, confidence scoring, the
//                       auto-publish gate and the rescue pass, quality tiers,
//                       slugs, next occurrences, the leaked-note scan, venue
//                       hours, and archiving past events. In that order, each
//                       isolated: one failure logs a line and the rest still run.
//                       Rebuild Wave 2: the auto-publish gate became the
//                       leftover pass, so no row is left in needs_review.
//   revalidatePublicSurfaces  refresh the cached public pages.
//
// The confidence, gate and rescue code moved here unchanged from ingest/run.ts.

import type { SupabaseClient } from '@supabase/supabase-js';
import { landCandidates, landTags, landRecurring, recordDrops, finishRun, toThingRow, type RunRow } from '../land';
import { sourceKeyOf, type DropRecord } from '../dedupe';
import { detectClosures } from '../adapters/googlePlaces';
import { consumeDirectives } from '../restock';
import { consumeEnrichDirectives } from '../enrichDirectives';
import { retirePastEvents } from '../retire';
import { computeDataConfidence, type SourceMeta, type ThingForConfidence } from '../confidence';
import { decideLeftover, decideRescue, type LeftoverInput } from '../publishGate';
import { matchVenuesByPlaceId, matchVenuesByConfidence, refreshVenuePhotoServingUrls, prefetchDeskCandidates } from './describe';
import { recomputeQualityScores } from './quality';
import type { VenueFallbackEvent } from '../digest';
import type { Candidate } from '../../packages/shared/types';
import type { Gated } from './check';

/** Run one nightly pass; on failure log `<label> skipped: <why>` and return the fallback. */
export async function isolated<T>(label: string, fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    console.log(`  ${label.padEnd(20)} skipped: ${err instanceof Error ? err.message : String(err)}`);
    return fallback;
  }
}

export interface LandResult {
  landed: number;
  /** Set when landing itself failed: the run then reports failure (see run.ts). */
  error?: string;
}

/** ---- LAND ---- Every run row in `runs` that has not already errored is
 *  closed here, ok unless landing itself failed. */
export async function landNight(
  sb: SupabaseClient,
  toLand: Candidate[],
  gated: Gated[],
  dedupeDrops: DropRecord[],
  dropsBySource: Map<string, DropRecord[]>,
  runs: RunRow[],
): Promise<LandResult> {
  const runByKey = new Map(runs.map((r) => [r.source, r]));
  // Record each dedupe drop under its own source's run, and count it in that
  // source's funnel (task 12) as a duplicate.
  for (const [key, ds] of dropsBySource) {
    const run = runByKey.get(key);
    if (!run) continue;
    run.duplicate = (run.duplicate ?? 0) + ds.length;
    const reasons = (run.drop_reasons ??= {});
    for (const d of ds) reasons[d.reason] = (reasons[d.reason] ?? 0) + 1;
    if (!run.id) continue;
    await isolated('drop-log', () => recordDrops(sb, run.id, ds), undefined);
  }

  let landed = 0;
  let error: string | undefined;
  try {
    const newIds = await landCandidates(sb, toLand);
    landed = newIds.length;
    // Funnel: rows written tonight are new, and every one is published.
    const sourceById = new Map(gated.map((g) => [g.cand.id, g.sourceKey]));
    for (const id of newIds) {
      const run = runByKey.get(sourceById.get(id) ?? '');
      if (!run) continue;
      run.new_count = (run.new_count ?? 0) + 1;
      run.published = (run.published ?? 0) + 1;
    }
    await landTags(sb, toLand);
    await landRecurring(sb, toLand);
  } catch (err) {
    error = err instanceof Error ? err.message : String(err);
    console.log(`  land                 FAILED: ${error}`);
  }

  if (!error) {
    // Data Arch Redesign 26 Phase 4, corroboration bookkeeping. Isolated so a
    // failure here can't sink the run, this is provenance/audit data, not
    // something landing depends on.
    await isolated('[corroboration]', () => recordCorroboration(sb, toLand, dedupeDrops), undefined);
    // Data Arch Redesign 26 Phase 5, auditable, reversible merges. Isolated
    // for the same reason: a bookkeeping failure must never block landing.
    await isolated('[merge-log]', () => recordMerges(sb, gated, dedupeDrops), undefined);
  }

  for (const run of runs) {
    if (run.ok === false) continue; // already closed as errored in the fetch step
    run.ok = !error;
    if (error) run.error = `landing failed: ${error}`;
    await isolated('[runs]', () => finishRun(sb, run, !error, error ? run.error : undefined), undefined);
  }
  return { landed, error };
}

export interface UpkeepResult {
  closed: number;
  venueFallbacks: VenueFallbackEvent[];
}

/** The catalog passes of a live, scheduled run, in their fixed order. */
export async function runNightlyUpkeep(sb: SupabaseClient, toLand: Candidate[]): Promise<UpkeepResult> {
  // Consume any queued restock directives against tonight's pool (informational;
  // never touches source, lands nothing extra).
  const handled = await isolated('restock', () => consumeDirectives(sb, toLand), 0);
  if (handled) console.log(`  restock              consumed ${handled} queued directive(s)`);

  // Cockpit Enhancements Phase 4 (LC-10), queued re-enrich directives.
  const redrafted = await isolated('enrich-directives', () => consumeEnrichDirectives(sb), 0);
  if (redrafted) console.log(`  enrich-directives    landed ${redrafted} redraft(s) as pending edits`);

  const closed = await isolated('closures', () => detectClosures(sb), 0);
  if (closed) console.log(`  closures             archived ${closed} permanently-closed place(s)`);

  // Card Imagery Build Spec Phase 2 §5.2, nightly exact place_id auto-attach.
  const venueMatched = await isolated('venue-match', () => matchVenuesByPlaceId(sb), 0);
  if (venueMatched) console.log(`  venue-match          auto-attached ${venueMatched} thing(s) by exact place_id`);

  // Rebuild Wave 2 (C9 venue half): attach a venue when the name and the
  // location together clear the confidence line (lib/venuePool.ts). Each
  // attach writes an audit_log row.
  const venueConfident = await isolated('venue-confidence', () => matchVenuesByConfidence(sb), 0);
  if (venueConfident) console.log(`  venue-confidence     auto-attached ${venueConfident} thing(s) by name and location`);

  // Card Imagery Build Spec Phase 2 §5.5, nightly compliant Google URI refresh.
  const refresh = await isolated('venue-refresh', () => refreshVenuePhotoServingUrls(sb), null);
  const venueFallbacks = refresh?.fallbacks ?? [];
  if (refresh && (refresh.refreshed || refresh.overCap || refresh.failed || refresh.fallbacks.length)) {
    console.log(
      `  venue-refresh        refreshed ${refresh.refreshed} · skipped ${refresh.skipped} (fresh/unassigned) · ` +
        `over-cap ${refresh.overCap} · failed ${refresh.failed} · dead-photo fallbacks ${refresh.fallbacks.length}`,
    );
  }

  // Images desk Part C, nightly free Wikimedia candidate prefetch.
  const prefetch = await isolated('desk-prefetch', () => prefetchDeskCandidates(sb), null);
  if (prefetch?.searched) console.log(`  desk-prefetch        searched ${prefetch.searched} imageless thing(s) · widened ${prefetch.widened}`);

  // Data Arch Redesign 24 Phase 1, keep data_confidence current every night.
  const scored = await isolated('confidence', () => recomputeConfidenceScores(sb), null);
  if (scored != null) console.log(`  confidence           scored ${scored} thing(s)`);

  // Rebuild Wave 2 (C3): no review queue. Every row still in needs_review
  // (older rows, or one a cockpit undo put back) publishes or is held, under
  // ingest/publishGate.ts's rule. Runs after the confidence step so the
  // rescue below reads tonight's scores.
  const leftovers = await isolated('leftovers', () => resolveLeftovers(sb), null);
  if (leftovers) console.log(`  leftovers            published ${leftovers.published} · held ${leftovers.held} · still in review ${leftovers.remaining}`);

  // Data Arch Redesign 24 Phase 5, rescue: a held row whose rescored
  // confidence is back above the hold floor publishes again, when the same
  // rule allows it (Rebuild Wave 2: straight to published, no queue).
  const rescued = await isolated('rescue', () => rescueHeldThings(sb), null);
  if (rescued != null) console.log(`  rescue               ${rescued} held thing(s) published again`);

  // Elevation v1 · Gate 1 · G1.1, recompute quality_tier from tonight's data,
  // AFTER publish-gate + rescue so newly-published rows are scored tonight.
  await isolated('quality-tier', async () => {
    const { recomputeQualityTiers } = await import('../audits/tier_backfill');
    const t = await recomputeQualityTiers(sb);
    console.log(
      `  quality-tier         scored ${t.scored} · full ${t.counts[1]} · ` +
        `compact ${t.counts[2]} · hidden ${t.counts[3]} · changed ${t.changed}`,
    );
  }, undefined);

  // Rebuild Wave 2 (D8): place rows that have no area yet. Landing places new
  // rows; this catches rows written before that, or whose venue or source was
  // learned since. Deterministic rules only (ingest/areasBackfill.ts).
  const areas = await isolated('areas', async () => {
    const { backfillAreas } = await import('../areasBackfill');
    return backfillAreas(sb);
  }, null);
  if (areas?.written) console.log(`  areas                placed ${areas.written} row(s) · ${areas.remainingAfter} still without an area`);

  // Rebuild Wave 2 (C8): the quality score that orders events inside a day.
  // After leftovers and rescue so tonight's newly published rows are scored.
  const quality = await isolated('quality-score', () => recomputeQualityScores(sb), null);
  if (quality) console.log(`  quality-score        scored ${quality.scored} · changed ${quality.changed}`);

  // Elevation v1 · Gate 2 · G2.1, a slug and a UUID->slug redirect for every
  // newly-published thing and guide, so old links never break.
  await isolated('slugs', async () => {
    const { ensureSlugs } = await import('../slugs/backfill');
    const s = await ensureSlugs(sb);
    console.log(`  slugs                things +${s.things} · guides +${s.guides} · redirects ${s.redirects} · shortened ${s.shortened}`);
  }, undefined);

  // Elevation v1 · Gate 3 · G3.4, keep recurring_schedules.next_occurrence
  // current so recurring cards show a real next date.
  await isolated('recurring-next', async () => {
    const { recomputeNextOccurrences } = await import('../audits/recurring_next');
    const n = await recomputeNextOccurrences(sb);
    console.log(`  recurring-next       computed ${n.computed}/${n.scanned} · changed ${n.changed}`);
  }, undefined);

  // Gate 0 G0.1, non-blocking warning for an operator note leaked into
  // published copy.
  await isolated('qa-note-scan', async () => {
    const { runQaNoteScan } = await import('../audits/qa_note_scan');
    const qaFlags = await runQaNoteScan();
    if (qaFlags.length) {
      console.warn(`  qa-note-scan         WARNING: ${qaFlags.length} published row(s) look like leaked operator notes`);
      for (const f of qaFlags.slice(0, 10)) console.warn(`                         ${f.table}.${f.column} · ${f.title} · ${f.note ?? ''}`);
    } else {
      console.log('  qa-note-scan         clean (0 leaked notes)');
    }
  }, undefined);

  // Elevation v1 · Gate 4/5, venue open-hours + setting for the Concierge Day
  // planner (Google hours only for published places missing them).
  await isolated('venue-data', async () => {
    const { refreshVenueHoursAndSetting } = await import('../venueData');
    const v = await refreshVenueHoursAndSetting(sb);
    console.log(`  venue-data           hours +${v.hoursWritten} (calls ${v.calls}, none ${v.noHours}, fail ${v.failed}) · setting +${v.settingWritten}`);
  }, undefined);

  // R1 W2.1, archive events that finished more than a week ago.
  await isolated('archive-past', async () => {
    const retired = await retirePastEvents(sb);
    console.log(`  archive-past         archived ${retired.archived} of ${retired.matched} matched · skipped ${retired.skippedPendingEdit.length} with a pending edit`);
  }, undefined);

  return { closed, venueFallbacks };
}

/** Data Arch Redesign 26 Phase 4, corroboration bookkeeping (Doc 16 §2.4,
 *  §3.6). Writes one event_sources row per (event_key, source_key) confirmed
 *  this run, both from candidates that actually landed and from near-dupes
 *  that got dropped but still corroborate the surviving event (their
 *  event_key was carried on the DropRecord by dedupeVenueAware()), then
 *  recomputes things.source_count = count(distinct source_key) for every
 *  event_key touched. Idempotent (upsert, ignoreDuplicates on the composite
 *  key) so re-running a night is safe. */
export async function recordCorroboration(sb: SupabaseClient, landedCands: Candidate[], drops: DropRecord[]): Promise<void> {
  const bySources = new Map<string, Set<string>>(); // event_key -> distinct source_key(s)
  const add = (eventKey: string | null | undefined, sourceKey: string): void => {
    if (!eventKey) return;
    (bySources.get(eventKey) ?? bySources.set(eventKey, new Set()).get(eventKey)!).add(sourceKey);
  };
  for (const c of landedCands) add(c.event_key, sourceKeyOf(c.source_url));
  for (const d of drops) add(d.event_key, d.source);
  if (!bySources.size) return;

  const insertRows = [...bySources.entries()].flatMap(([event_key, sources]) =>
    [...sources].map((source_key) => ({ event_key, source_key })),
  );
  const { error: insErr } = await sb
    .from('event_sources')
    .upsert(insertRows, { onConflict: 'event_key,source_key', ignoreDuplicates: true });
  if (insErr) { console.log(`  [corroboration] event_sources write failed: ${insErr.message}`); return; }

  let updated = 0;
  for (const event_key of bySources.keys()) {
    const { count, error: cntErr } = await sb
      .from('event_sources').select('source_key', { count: 'exact', head: true }).eq('event_key', event_key);
    if (cntErr) { console.log(`  [corroboration] count failed for ${event_key}: ${cntErr.message}`); continue; }
    const { error: updErr } = await sb.from('things').update({ source_count: count ?? 1 }).eq('event_key', event_key);
    if (updErr) { console.log(`  [corroboration] source_count update failed for ${event_key}: ${updErr.message}`); continue; }
    updated++;
  }
  console.log(`  [corroboration] ${bySources.size} event_key(s) touched, ${insertRows.length} source-contribution row(s), ${updated} source_count update(s)`);
}

/** Data Arch Redesign 26 Phase 5, auditable, reversible merges (Doc 16 §4).
 *  A venue-aware near-dupe drop (DropRecord.merged_into set) doesn't just get
 *  discarded: its full candidate lands too, as status='archived' pointing at
 *  its survivor via merged_into, so a founder can undo a wrong merge in the
 *  cockpit (/admin/review's Merged panel -> /api/admin/dedupe/unmerge) and
 *  get the row back exactly as it would have landed. Every merge also gets an
 *  audit_log row with its evidence (which signal fired, title similarity,
 *  venue verdict), the durable record even if merged_into is later cleared.
 *  Idempotent (upsert ignoreDuplicates on id) and isolated: a failure here
 *  never blocks landing. */
export async function recordMerges(sb: SupabaseClient, gated: { cand: Candidate; sourceKey: string }[], drops: DropRecord[]): Promise<void> {
  const byId = new Map(gated.map((g) => [g.cand.id, g.cand]));
  const merges = drops.filter((d): d is DropRecord & { id: string; merged_into: string } => !!d.id && !!d.merged_into);
  if (!merges.length) return;

  const rows: Record<string, unknown>[] = [];
  const auditRows: Record<string, unknown>[] = [];
  for (const d of merges) {
    const cand = byId.get(d.id);
    if (!cand) continue; // shouldn't happen, every merge drop comes from `gated`
    // event_key set to the SURVIVOR's (not recomputed from this row's own
    // title) so it lines up with the event_sources row recordCorroboration()
    // writes for this same drop.
    rows.push({ ...toThingRow(cand), status: 'archived', merged_into: d.merged_into, event_key: d.event_key ?? null });
    // Data Arch Redesign 26 Phase 3, an AI-adjudicated merge (evidence.signal
    // === 'ai_adjudicated') is attributed to actor 'ai' with the model's own
    // confidence on the standard ai_confidence column, matching enrich.ts's
    // convention; a deterministic merge stays actor 'rule'. Either way the
    // full evidence (which signal fired, title similarity, venue verdict,
    // and the AI's reasoning if used) lands in the payload for the audit trail.
    auditRows.push({
      entity_type: 'thing',
      entity_id: cand.id,
      action: 'dedupe_merge',
      actor: d.aiVerdict ? 'ai' : 'rule',
      ai_confidence: d.aiVerdict?.confidence ?? null,
      payload: { merged_into: d.merged_into, event_key: d.event_key ?? null, detail: d.detail, evidence: d.evidence ?? null, ai_verdict: d.aiVerdict ?? null },
    });
  }
  if (!rows.length) return;

  const { error: landErr } = await sb.from('things').upsert(rows, { onConflict: 'id', ignoreDuplicates: true });
  if (landErr) { console.log(`  [merge-log] archived-row write failed: ${landErr.message}`); return; }
  const { error: auditErr } = await sb.from('audit_log').insert(auditRows);
  if (auditErr) console.log(`  [merge-log] audit_log write failed: ${auditErr.message}`);
  console.log(`  [merge-log] ${rows.length} merge(s) archived + logged (reversible via cockpit un-merge)`);
}

/** Data Arch Redesign 24, sources.authority/reliability/lane keyed by
 *  sources.key, for the confidence scorer. Kept separate from
 *  loadSourceConfig() (dedupe's authority-only map) so a read failure here
 *  can't affect dedupe's canonical-source ordering. */
async function loadSourceMetaByKey(sb: SupabaseClient): Promise<Map<string, SourceMeta>> {
  const { data, error } = await sb.from('sources').select('key, authority, reliability, lane');
  if (error) throw new Error(`confidence sources read: ${error.message}`);
  const byKey = new Map<string, SourceMeta>();
  for (const r of data ?? []) {
    byKey.set(r.key as string, {
      authority: Number(r.authority), reliability: Number(r.reliability), lane: r.lane as string,
    });
  }
  return byKey;
}

interface ScoredThing {
  id: string; title: string; status: string; sourceKey: string;
  score: number; breakdown: import('../confidence').ConfidenceBreakdown;
}

/** Scores every published/needs_review thing against the current catalog data.
 *  Pure computation, the caller decides whether to print it (dry run) or
 *  write it (recomputeConfidenceScores). */
async function scoreCatalog(sb: SupabaseClient): Promise<ScoredThing[]> {
  const sourceByKey = await loadSourceMetaByKey(sb);
  const { data: rows, error } = await sb
    .from('things')
    .select(`id, title, status, happening_tier, starts_at, address, blurb, photo_url, photo_source,
      nearby_zone, activities, last_confirmed, source, source_count,
      recurring_schedules ( day_of_week, start_time )`)
    // Data Arch Redesign 24 Phase 5, 'draft' here means a held row (since
    // Rebuild Wave 2 written by resolveLeftovers; lib/pipeline.ts's legacy
    // path also writes it). Held things must keep scoring
    // every night, not freeze at their hold-time score, or a later run filling in
    // a missing field/fresher confirmation could never rescue them (spec 24 §5).
    .in('status', ['published', 'needs_review', 'draft']);
  if (error) throw new Error(`confidence things read: ${error.message}`);

  return (rows ?? []).map((r) => {
    const scheds = (r.recurring_schedules as { day_of_week: number | null; start_time: string | null }[]) ?? [];
    const scheduleConfirmed = scheds.some((s) => s.day_of_week != null && !!s.start_time);
    const sourceKey = sourceKeyOf((r.source as string) ?? undefined);
    const t: ThingForConfidence = {
      happening_tier: Number(r.happening_tier),
      starts_at: (r.starts_at as string) ?? null,
      address: (r.address as string) ?? null,
      blurb: (r.blurb as string) ?? null,
      photo_url: (r.photo_url as string) ?? null,
      photo_source: (r.photo_source as string) ?? null,
      nearby_zone: (r.nearby_zone as string) ?? null,
      activities: (r.activities as string[]) ?? null,
      last_confirmed: (r.last_confirmed as string) ?? null,
      source_count: (r.source_count as number) ?? 1,
      scheduleConfirmed,
    };
    const { score, breakdown } = computeDataConfidence(t, sourceByKey.get(sourceKey));
    return { id: r.id as string, title: r.title as string, status: r.status as string, sourceKey, score, breakdown };
  });
}

/** Data Arch Redesign 24 Phase 1, persist data_confidence for every
 *  published/needs_review/held thing, every night (the "confidence" pass in
 *  runNightlyUpkeep above), so scores stay current as fields change.
 *  source_count is read but never written here, spec 26's dedupe owns it. */
export async function recomputeConfidenceScores(sb: SupabaseClient): Promise<number> {
  const scored = await scoreCatalog(sb);
  let updated = 0;
  for (const s of scored) {
    const { error } = await sb.from('things').update({ data_confidence: s.score }).eq('id', s.id);
    if (error) { console.log(`  [confidence] update failed for ${s.id}: ${error.message}`); continue; }
    updated++;
  }
  return updated;
}

export interface LeftoverResult { published: number; held: number; remaining: number }

/** The leftover rule's input for one things row. */
function leftoverInputFor(
  r: { source?: unknown; happening_tier?: unknown; starts_at?: unknown; data_confidence?: unknown },
  meta: SourceMeta | undefined,
): LeftoverInput {
  return {
    confidence: r.data_confidence == null ? 0 : Number(r.data_confidence),
    lane: meta?.lane,
    tier: r.happening_tier == null ? undefined : Number(r.happening_tier),
    startsAt: (r.starts_at as string | null) ?? null,
    source: (r.source as string | null) ?? null,
  };
}

/** Rebuild Wave 2 (C3). Every row in needs_review publishes or is held
 *  ('draft': not shown, not deleted). Each automatic change writes an
 *  audit_log row naming the rule. The `.eq('status', 'needs_review')` guard
 *  means it only ever moves a row that is still pending. `remaining` counts
 *  rows a failed write left behind; the acceptance check wants it at 0. */
export async function resolveLeftovers(sb: SupabaseClient): Promise<LeftoverResult> {
  const sourceByKey = await loadSourceMetaByKey(sb);
  const { data: rows, error } = await sb
    .from('things')
    .select('id, data_confidence, source, happening_tier, starts_at')
    .eq('status', 'needs_review');
  if (error) throw new Error(`leftovers read: ${error.message}`);

  const today = new Date().toISOString().slice(0, 10);
  let published = 0, held = 0, remaining = 0;
  for (const r of rows ?? []) {
    const sourceKey = sourceKeyOf((r.source as string) ?? undefined);
    const input = leftoverInputFor(r, sourceByKey.get(sourceKey));
    const decision = decideLeftover(input);
    const patch = decision === 'publish' ? { status: 'published', last_confirmed: today } : { status: 'draft' };
    const { error: upErr } = await sb.from('things').update(patch).eq('id', r.id).eq('status', 'needs_review');
    if (upErr) { console.log(`  [leftovers] ${decision} failed for ${r.id}: ${upErr.message}`); remaining++; continue; }
    await sb.from('audit_log').insert({
      entity_type: 'thing', entity_id: r.id,
      action: decision === 'publish' ? 'auto_publish' : 'auto_hold',
      actor: 'rule',
      payload: { rule: 'wave2_leftover', data_confidence: input.confidence, source: sourceKey, lane: input.lane ?? null },
    });
    if (decision === 'publish') published++; else held++;
  }
  return { published, held, remaining };
}

/** Data Arch Redesign 24 Phase 5, rescue, under the Wave 2 rule: a held row
 *  whose rescored confidence is back at or above the hold floor, from a
 *  trusted source, publishes. Anything else stays held. */
export async function rescueHeldThings(sb: SupabaseClient): Promise<number> {
  const sourceByKey = await loadSourceMetaByKey(sb);
  const { data: rows, error } = await sb
    .from('things')
    .select('id, data_confidence, source, happening_tier, starts_at')
    .eq('status', 'draft')
    // Rebuild Wave 7 (C6): an event Jim hid in the cockpit stays hidden until
    // he shows it again. Only rows the nightly path held are rescued.
    .is('hidden_at', null);
  if (error) throw new Error(`rescue read: ${error.message}`);

  const today = new Date().toISOString().slice(0, 10);
  let rescued = 0;
  for (const r of rows ?? []) {
    const sourceKey = sourceKeyOf((r.source as string) ?? undefined);
    const input = leftoverInputFor(r, sourceByKey.get(sourceKey));
    if (decideRescue(input) !== 'publish') continue;
    const { error: upErr } = await sb.from('things').update({ status: 'published', last_confirmed: today }).eq('id', r.id).eq('status', 'draft').is('hidden_at', null);
    if (upErr) { console.log(`  [rescue] failed for ${r.id}: ${upErr.message}`); continue; }
    await sb.from('audit_log').insert({
      entity_type: 'thing', entity_id: r.id, action: 'auto_rescue', actor: 'rule',
      payload: { rule: 'wave2_rescue', data_confidence: input.confidence, source: sourceKey },
    });
    rescued++;
  }
  return rescued;
}

// R1 W1.6. Purge the ISR-cached public surfaces now that this run has
// written. Without this, /saved, /plan and /discover keep serving the
// pre-update pool until their own window lapses (TP-A3-04, TP-A3-05). Never
// fatal: a failed purge costs freshness, and the lowered revalidate windows
// are the safety net underneath it.
/** POST /api/revalidate with the shared cron secret. Logs, never throws. */
export async function revalidatePublicSurfaces(): Promise<void> {
  const site = process.env.NEXT_PUBLIC_SITE_URL;
  const secret = process.env.CRON_SECRET;
  if (!site || !secret) {
    console.log('  revalidate           skipped: NEXT_PUBLIC_SITE_URL or CRON_SECRET not set');
    return;
  }
  try {
    const res = await fetch(`${site.replace(/\/$/, '')}/api/revalidate`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${secret}` },
    });
    const body = await res.text();
    console.log(`  revalidate           HTTP ${res.status} ${body.slice(0, 120)}`);
  } catch (err) {
    console.log(`  revalidate           failed: ${err instanceof Error ? err.message : String(err)}`);
  }
}
