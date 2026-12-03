// ingest/steps/quality.ts
//
// Rebuild Wave 2, task 8 (D4). The nightly quality-score pass: score every
// published, still-upcoming thing with ingest/qualityScore.ts and write
// things.quality_score. Run from runNightlyUpkeep after tonight's rows are
// published, isolated like every other pass: if it fails (or the column is not
// there yet), lists fall back to their old order through lib/quality/rank.ts.
//
// Writes are grouped by score value: the score has two decimals, so there are
// at most 101 distinct values, and each value is one UPDATE ... WHERE id IN
// (...) per 200 ids. Only rows whose score changed are written.
//
// TRUST RULE: the select below names its columns and none of them is
// sponsor_id, is_featured or hero_eligible.

import type { SupabaseClient } from '@supabase/supabase-js';
import { freshnessOrFilter } from '../../lib/poolFilter';
import { sourceKeyOf } from '../dedupe';
import { computeQualityScore } from '../qualityScore';

const PAGE = 1000;
const MAX_PAGES = 20;
const WRITE_CHUNK = 200;

interface ScoreRow {
  id: string;
  title: string;
  venue_name: string | null;
  lat: number | null;
  lng: number | null;
  venue_id: string | null;
  buy_url: string | null;
  price_band: string | null;
  free: boolean | null;
  happening_tier: number;
  series_key: string | null;
  source: string | null;
  source_count: number | null;
  quality_score: number | string | null;
}

const SELECT =
  'id, title, venue_name, lat, lng, venue_id, buy_url, price_band, free, happening_tier, series_key, source, source_count, quality_score';

export interface QualityPassResult {
  scored: number;
  changed: number;
}

async function loadRows(sb: SupabaseClient, now: Date): Promise<ScoreRow[]> {
  const rows: ScoreRow[] = [];
  for (let p = 0; p < MAX_PAGES; p++) {
    const { data, error } = await sb
      .from('things')
      .select(SELECT)
      .eq('status', 'published')
      .or(freshnessOrFilter(now))
      .order('id', { ascending: true })
      .range(p * PAGE, p * PAGE + PAGE - 1);
    if (error) throw new Error(`quality read: ${error.message}`);
    const page = (data ?? []) as unknown as ScoreRow[];
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

async function loadAuthority(sb: SupabaseClient): Promise<Map<string, number>> {
  const { data, error } = await sb.from('sources').select('key, authority');
  if (error) throw new Error(`quality sources read: ${error.message}`);
  const byKey = new Map<string, number>();
  for (const r of data ?? []) byKey.set(r.key as string, Number(r.authority));
  return byKey;
}

/** Score every published upcoming thing and write the ones that changed. */
export async function recomputeQualityScores(sb: SupabaseClient, now: Date = new Date()): Promise<QualityPassResult> {
  const [rows, authority] = await Promise.all([loadRows(sb, now), loadAuthority(sb)]);

  // Rarity: how many upcoming published rows share each dated series.
  const seriesCount = new Map<string, number>();
  for (const r of rows) {
    if (Number(r.happening_tier) !== 1 || !r.series_key) continue;
    seriesCount.set(r.series_key, (seriesCount.get(r.series_key) ?? 0) + 1);
  }

  const idsByScore = new Map<number, string[]>();
  for (const r of rows) {
    const score = computeQualityScore({
      title: r.title,
      venue_name: r.venue_name,
      lat: r.lat,
      lng: r.lng,
      venue_id: r.venue_id,
      buy_url: r.buy_url,
      price_band: r.price_band,
      free: r.free,
      happening_tier: Number(r.happening_tier),
      occurrences: r.series_key ? seriesCount.get(r.series_key) ?? 1 : 1,
      source_count: r.source_count,
      sourceAuthority: authority.get(sourceKeyOf(r.source ?? undefined)) ?? null,
    });
    const old = r.quality_score == null ? null : Number(r.quality_score);
    if (old != null && Math.abs(old - score) < 0.005) continue;
    (idsByScore.get(score) ?? idsByScore.set(score, []).get(score)!).push(r.id);
  }

  let changed = 0;
  for (const [score, ids] of idsByScore) {
    for (let i = 0; i < ids.length; i += WRITE_CHUNK) {
      const chunk = ids.slice(i, i + WRITE_CHUNK);
      const { error } = await sb.from('things').update({ quality_score: score }).in('id', chunk);
      if (error) {
        console.log(`  [quality] write failed for ${chunk.length} row(s) at ${score}: ${error.message}`);
        continue;
      }
      changed += chunk.length;
    }
  }
  return { scored: rows.length, changed };
}
