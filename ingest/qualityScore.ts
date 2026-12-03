// ingest/qualityScore.ts
//
// Rebuild Wave 2, task 8 (D4). The quality score: one number from 0 to 1 that
// orders every public list and feeds the email shortlist (Wave 5). Pure, no
// I/O, no AI, no clock, so the nightly pass (ingest/steps/quality.ts) and the
// tests compute the same thing.
//
// Five facts, each read as 0 to 1, weighted, summed:
//
//   venue     0.25  a marquee venue (the Bowl, the Granada, the Lobero, ...) 1;
//                   attached to any known venue 0.5; neither 0
//   ticketed  0.15  a ticket link 1; a stated paid price 0.7; otherwise 0
//   rarity    0.25  a one-off beats a weekly. Dated events by how many times
//                   the same series appears among upcoming published rows
//                   (1 -> 1.0, 2 -> 0.75, 3 to 4 -> 0.5, 5 to 8 -> 0.3,
//                   9 or more -> 0.15); a recurring rhythm (tier 2) 0.2; an
//                   evergreen place (tier 3) a neutral 0.5
//   sources   0.15  how many sources list it: 1 -> 0, 2 -> 0.6, 3 or more -> 1
//   trust     0.20  sources.authority of the row's own source (0.6 if unknown)
//
// The result is rounded to two decimals. editorial_weight is deliberately NOT
// an input: the founder's override is added at read time by lib/quality/rank.ts,
// so it acts on the next page load and the stored score stays pure data.
//
// TRUST RULE: nothing here reads sponsor_id, is_featured or hero_eligible.
// Ranking is sponsor-blind by construction: those fields are not in the input.

import { matchMarqueeVenue } from './marqueeVenues';

export const QUALITY_WEIGHTS = {
  venue: 0.25,
  ticketed: 0.15,
  rarity: 0.25,
  sources: 0.15,
  trust: 0.2,
} as const;

/** sources.authority stand-in for a row whose source has no `sources` row. */
export const UNKNOWN_SOURCE_TRUST = 0.6;

export interface QualityInput {
  title: string;
  venue_name?: string | null;
  lat?: number | null;
  lng?: number | null;
  venue_id?: string | null;
  buy_url?: string | null;
  price_band?: string | null;
  free?: boolean | null;
  happening_tier: number;
  /** How many upcoming published rows share this row's series (1 for a one-off). */
  occurrences: number;
  source_count?: number | null;
  /** sources.authority for the row's source key, or null when unknown. */
  sourceAuthority?: number | null;
}

export interface QualityBreakdown {
  venue: number;
  ticketed: number;
  rarity: number;
  sources: number;
  trust: number;
}

const PAID_BANDS = new Set(['$', '$$', '$$$']);

function clamp01(n: number): number {
  return Math.min(1, Math.max(0, n));
}

export function venueSignal(t: Pick<QualityInput, 'title' | 'venue_name' | 'lat' | 'lng' | 'venue_id'>): number {
  const marquee = matchMarqueeVenue({
    title: [t.title, t.venue_name].filter(Boolean).join(' '),
    lat: t.lat ?? undefined,
    lng: t.lng ?? undefined,
  });
  if (marquee) return 1;
  return t.venue_id ? 0.5 : 0;
}

export function ticketedSignal(t: Pick<QualityInput, 'buy_url' | 'price_band' | 'free'>): number {
  if (t.buy_url && t.buy_url.trim()) return 1;
  if (t.free !== true && t.price_band && PAID_BANDS.has(t.price_band)) return 0.7;
  return 0;
}

export function raritySignal(t: Pick<QualityInput, 'happening_tier' | 'occurrences'>): number {
  if (t.happening_tier === 3) return 0.5;
  if (t.happening_tier === 2) return 0.2;
  const n = Math.max(1, Math.floor(t.occurrences || 1));
  if (n === 1) return 1;
  if (n === 2) return 0.75;
  if (n <= 4) return 0.5;
  if (n <= 8) return 0.3;
  return 0.15;
}

export function sourcesSignal(t: Pick<QualityInput, 'source_count'>): number {
  const n = t.source_count ?? 1;
  if (n >= 3) return 1;
  if (n === 2) return 0.6;
  return 0;
}

export function trustSignal(t: Pick<QualityInput, 'sourceAuthority'>): number {
  const a = t.sourceAuthority;
  return clamp01(typeof a === 'number' && Number.isFinite(a) ? a : UNKNOWN_SOURCE_TRUST);
}

export function qualityBreakdown(t: QualityInput): QualityBreakdown {
  return {
    venue: venueSignal(t),
    ticketed: ticketedSignal(t),
    rarity: raritySignal(t),
    sources: sourcesSignal(t),
    trust: trustSignal(t),
  };
}

/** The stored quality score, 0 to 1, two decimals. */
export function computeQualityScore(t: QualityInput): number {
  const b = qualityBreakdown(t);
  const raw =
    QUALITY_WEIGHTS.venue * b.venue +
    QUALITY_WEIGHTS.ticketed * b.ticketed +
    QUALITY_WEIGHTS.rarity * b.rarity +
    QUALITY_WEIGHTS.sources * b.sources +
    QUALITY_WEIGHTS.trust * b.trust;
  return Math.round(clamp01(raw) * 100) / 100;
}
