// ingest/steps/shadow.ts
//
// Rebuild Wave 2, task 7 (D7, spec section 3 item 4). Every hand-built reader
// that scrapes a web page moves to the AI reader, safely: for each one, an
// AI-read `sources` row names it in `shadow_of` and runs side by side with it
// every night. This step, right after fetch:
//
//   1. takes every 'shadow' row's events out of tonight's list, so nothing a
//      side-by-side read finds lands (its run row still closes normally, so
//      its AI spend is recorded);
//   2. compares each AI-read row that names a reader in `shadow_of` with what
//      that reader found tonight: upcoming dated events in the run window,
//      matched one to one on the Santa Barbara calendar day and the title;
//   3. writes one reader_shadow row per pair per night;
//   4. switches a pair whose three most recent counted nights all found at
//      least 90% of the old reader's events: the old reader is retired, the
//      AI row becomes active, and an audit_log row records it.
//
// A night counts when the old reader found something, or when it found
// nothing and the AI reader found at least one event. A night where both
// found nothing does not count either way. A night where either side failed
// to read is not recorded.
//
// Missing reader_shadow table or shadow_of column (the Wave 2 SQL not run
// yet): one log line, and the night goes on as before.
//
// TRUST RULE: nothing here reads sponsor_id / is_featured / hero_eligible.

import type { SupabaseClient } from '@supabase/supabase-js';
import type { RawCandidate } from '../../packages/shared/types';
import type { DateWindow } from '../adapters/types';
import { titleSimilarity } from '../dedupe';
import { sbDateKey } from '../tz';
import type { FetchedSource, SourceConfig } from './fetch';

/** The share of the old reader's events the AI reader must find. */
export const SHADOW_MATCH_LINE = 0.9;
/** Counted nights in a row at or above the line before the switch. */
export const SHADOW_NIGHTS_NEEDED = 3;
/** Title likeness (trigram Dice) at which two same-day events match. */
export const SHADOW_TITLE_LINE = 0.5;

/** The Santa Barbara calendar day a candidate states, or null. */
export function candidateDay(c: RawCandidate): string | null {
  if (c.type && c.type !== 'event') return null;
  if (c.startISO) return sbDateKey(c.startISO);
  if (c.allDay && c.startDate) return c.startDate;
  return null;
}

/** Upcoming dated events inside the run window. For the AI side, only those
 *  that would publish: a failed date check never counts as found. */
export function comparable(cands: RawCandidate[], win: DateWindow, now: Date, aiSide: boolean): RawCandidate[] {
  const from = sbDateKey(now.toISOString());
  const to = sbDateKey(win.toISO);
  return cands.filter((c) => {
    if (aiSide && c.verification?.method === 'failed') return false;
    const day = candidateDay(c);
    return !!day && day >= from && day <= to;
  });
}

function norm(t: string): string {
  return t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Title likeness: trigram Dice, or 1 when one cleaned title contains the
 *  other (a reader often adds "Goldenvoice presents" or a tour name). */
export function titleMatchScore(a: string, b: string): number {
  const na = norm(a), nb = norm(b);
  if (na.length >= 4 && nb.length >= 4 && (na.includes(nb) || nb.includes(na))) return 1;
  return titleSimilarity(a, b);
}

export interface MatchResult {
  matched: number;
  /** Old-reader titles the AI reader did not find (for the report). */
  missed: string[];
}

/** One-to-one matching: same calendar day, title likeness at or above the
 *  line, best pairs first. Each event on either side is used at most once. */
export function matchCandidates(oldC: RawCandidate[], aiC: RawCandidate[]): MatchResult {
  const pairs: { i: number; j: number; score: number }[] = [];
  oldC.forEach((o, i) => {
    const day = candidateDay(o);
    aiC.forEach((a, j) => {
      if (candidateDay(a) !== day) return;
      const score = titleMatchScore(o.title ?? '', a.title ?? '');
      if (score >= SHADOW_TITLE_LINE) pairs.push({ i, j, score });
    });
  });
  pairs.sort((x, y) => y.score - x.score);
  const usedOld = new Set<number>(), usedAi = new Set<number>();
  for (const p of pairs) {
    if (usedOld.has(p.i) || usedAi.has(p.j)) continue;
    usedOld.add(p.i);
    usedAi.add(p.j);
  }
  return { matched: usedOld.size, missed: oldC.filter((_, i) => !usedOld.has(i)).map((o) => o.title ?? '') };
}

/** Whether a night counts, and its match rate. Pure. */
export function scoreNight(oldCount: number, aiCount: number, matched: number): { counted: boolean; matchRate: number | null } {
  if (oldCount === 0) return aiCount > 0 ? { counted: true, matchRate: 1 } : { counted: false, matchRate: null };
  return { counted: true, matchRate: Math.round((matched / oldCount) * 1000) / 1000 };
}

export interface NightRow { night: string; match_rate: number | null; counted: boolean }

/** The switch rule over a pair's nights (any order). `streak` is how many of
 *  the most recent counted nights in a row are at or above the line (up to
 *  SHADOW_NIGHTS_NEEDED). Pure. */
export function switchDecision(nights: NightRow[]): { switchNow: boolean; streak: number; rates: number[] } {
  const counted = nights
    .filter((n) => n.counted && n.match_rate != null)
    .sort((a, b) => b.night.localeCompare(a.night))
    .slice(0, SHADOW_NIGHTS_NEEDED);
  let streak = 0;
  for (const n of counted) {
    if (Number(n.match_rate) >= SHADOW_MATCH_LINE) streak++;
    else break;
  }
  return { switchNow: streak >= SHADOW_NIGHTS_NEEDED, streak, rates: counted.map((n) => Number(n.match_rate)) };
}

export interface ShadowPairResult {
  shadowKey: string;
  oldKey: string;
  /** The old reader's label, for the report. */
  label: string;
  /** 'compared' when both sides read tonight; otherwise which side did not. */
  outcome: 'compared' | 'old_not_read' | 'ai_not_read';
  oldCount: number;
  aiCount: number;
  matched: number;
  matchRate: number | null;
  counted: boolean;
  /** Counted nights in a row at or above the line, tonight included. */
  streak: number;
  switched: boolean;
  missed: string[];
}

export interface ShadowSummary {
  pairs: ShadowPairResult[];
  /** Side-by-side rows read tonight whose events were held back. */
  heldBack: number;
  /** Set when the reader_shadow table is missing (the SQL has not run). */
  note?: string;
}

function isMissingTable(err: { message?: string; code?: string } | null | undefined): boolean {
  if (!err) return false;
  return err.code === '42P01' || err.code === 'PGRST205' || /relation .* does not exist|Could not find the table/i.test(err.message ?? '');
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Hold back side-by-side reads, compare each pair, record the night and
 *  switch any pair that has earned it. Returns the sources that go on to the
 *  check step. With no database (DRY_RUN) it compares and holds back only. */
export async function compareShadows(
  sb: SupabaseClient | null,
  fetched: FetchedSource[],
  config: SourceConfig,
  win: DateWindow,
  now: Date = new Date(),
): Promise<{ kept: FetchedSource[]; summary: ShadowSummary }> {
  const summary: ShadowSummary = { pairs: [], heldBack: 0 };
  const isShadow = (key: string) => config.statusByKey.get(key) === 'shadow';
  const bySource = new Map(fetched.map((f) => [f.run.source, f]));
  const kept = fetched.filter((f) => !isShadow(f.run.source));
  summary.heldBack = fetched.length - kept.length;
  if (!config.shadowOfByKey.size) return { kept, summary };

  const night = sbDateKey(now.toISOString());
  let tableOk = !!sb;
  for (const [shadowKey, oldKey] of config.shadowOfByKey) {
    const status = config.statusByKey.get(shadowKey);
    // Only a row still being compared: 'shadow', or an active AI row whose
    // old reader is still active. A paused or retired row is left alone.
    if (status !== 'shadow' && status !== 'active') continue;
    if (config.statusByKey.get(oldKey) !== 'active') continue;
    const ai = bySource.get(shadowKey);
    const old = bySource.get(oldKey);
    const label = config.labelByKey.get(oldKey) ?? oldKey;
    const base = { shadowKey, oldKey, label, oldCount: 0, aiCount: 0, matched: 0, matchRate: null, counted: false, streak: 0, switched: false, missed: [] };
    if (!old) { summary.pairs.push({ ...base, outcome: 'old_not_read' }); continue; }
    if (!ai) { summary.pairs.push({ ...base, outcome: 'ai_not_read' }); continue; }

    const oldC = comparable(old.raw, win, now, false);
    const aiC = comparable(ai.raw, win, now, true);
    const m = matchCandidates(oldC, aiC);
    const { counted, matchRate } = scoreNight(oldC.length, aiC.length, m.matched);
    const pair: ShadowPairResult = {
      ...base, outcome: 'compared', oldCount: oldC.length, aiCount: aiC.length, matched: m.matched,
      matchRate, counted, missed: m.missed.slice(0, 5),
    };
    summary.pairs.push(pair);
    if (!sb || !tableOk) continue;

    try {
      const { error: upErr } = await sb.from('reader_shadow').upsert({
        night, shadow_key: shadowKey, old_key: oldKey, old_count: pair.oldCount, ai_count: pair.aiCount,
        matched: pair.matched, match_rate: matchRate, counted,
      }, { onConflict: 'night,shadow_key' });
      if (upErr) {
        if (isMissingTable(upErr)) {
          tableOk = false;
          summary.note = 'reader_shadow table not found (Wave 2 SQL not run yet): side-by-side nights not recorded';
          console.log(`  shadow               ${summary.note}`);
          continue;
        }
        throw new Error(`reader_shadow write: ${upErr.message}`);
      }
      const { data: nights, error: readErr } = await sb
        .from('reader_shadow')
        .select('night, match_rate, counted')
        .eq('shadow_key', shadowKey)
        .eq('counted', true)
        .order('night', { ascending: false })
        .limit(SHADOW_NIGHTS_NEEDED);
      if (readErr) throw new Error(`reader_shadow read: ${readErr.message}`);
      const decision = switchDecision((nights ?? []) as NightRow[]);
      pair.streak = decision.streak;
      if (decision.switchNow) pair.switched = await switchReader(sb, shadowKey, oldKey, status, label, decision.rates);
    } catch (err) {
      console.log(`  shadow               ${shadowKey} vs ${oldKey}: ${message(err)}`);
    }
  }
  for (const line of shadowReportLines(summary)) console.log(`  shadow               ${line}`);
  return { kept, summary };
}

/** Retire the old reader and make the AI row the live one. Each update is
 *  guarded on the status it expects, so a hand change in the cockpit wins. */
async function switchReader(
  sb: SupabaseClient,
  shadowKey: string,
  oldKey: string,
  shadowStatus: string,
  label: string,
  rates: number[],
): Promise<boolean> {
  const at = new Date().toISOString();
  const { data: retired, error: oErr } = await sb
    .from('sources').update({ status: 'retired', updated_at: at })
    .eq('key', oldKey).eq('status', 'active').select('id');
  if (oErr) throw new Error(`retire ${oldKey}: ${oErr.message}`);
  if (!retired?.length) return false;
  if (shadowStatus === 'shadow') {
    const { error: sErr } = await sb
      .from('sources').update({ status: 'active', label: `${label} (AI reader)`, updated_at: at })
      .eq('key', shadowKey).eq('status', 'shadow');
    if (sErr) throw new Error(`activate ${shadowKey}: ${sErr.message}`);
  }
  await sb.from('audit_log').insert({
    entity_type: 'source', entity_id: retired[0].id, action: 'reader_switch', actor: 'rule',
    payload: { rule: 'wave2_side_by_side', old_key: oldKey, new_key: shadowKey, match_rates: rates, line: SHADOW_MATCH_LINE },
  });
  return true;
}

const pct = (r: number) => `${Math.round(r * 100)}%`;

/** Short plain lines for the nightly report, one per pair. Pure. */
export function shadowReportLines(summary: ShadowSummary): string[] {
  const lines: string[] = [];
  for (const p of summary.pairs) {
    const name = p.label;
    if (p.outcome === 'old_not_read') { lines.push(`${name}: old reader did not read tonight, no comparison`); continue; }
    if (p.outcome === 'ai_not_read') { lines.push(`${name}: AI reader did not read tonight, no comparison`); continue; }
    if (!p.counted) { lines.push(`${name}: neither reader found an upcoming event, night not counted`); continue; }
    const found = p.oldCount === 0
      ? `AI reader found ${p.aiCount}, old reader found none`
      : `AI reader found ${p.matched} of ${p.oldCount} (${pct(p.matchRate ?? 0)})`;
    const progress = p.switched
      ? 'switched to the AI reader, old reader retired'
      : `night ${p.streak} of ${SHADOW_NIGHTS_NEEDED}`;
    lines.push(`${name}: ${found}, ${progress}`);
  }
  if (summary.note) lines.push(summary.note);
  return lines;
}
