// lib/quality/rank.ts
//
// Rebuild Wave 2, task 8 (D4). The one number every public list orders by.
//
// The stored part is things.quality_score, written every night by
// ingest/steps/quality.ts from facts about the event (venue, ticketed or not,
// rarity, how many sources list it, how much we trust them; see
// ingest/qualityScore.ts). The founder's editorial_weight is NOT baked into the
// stored score. It is added here, at read time, as a small nudge on top, so a
// cockpit up or down arrow takes effect on the next page load instead of the
// next night, and the column stays what the spec calls it: an optional
// override, not the main signal.
//
// TRUST RULE: this reads quality_score, editorial_weight and Jim's pin only. It never
// reads is_featured, sponsor_id or hero_eligible, so paid placement can never
// buy rank.

/** How far one point of editorial_weight (the cockpit's -5 to +5) moves an
 *  item: +5 is worth +0.20, enough to lift a solid event to the top of its
 *  day, not enough to bury a marquee show under a weekly class by itself. */
export const EDITORIAL_NUDGE_PER_POINT = 0.04;

/** Where a row with no stored score sits: the middle of the 0 to 1 scale, so a
 *  row published between nightly runs is neither promoted nor buried, and a
 *  pool with no scores at all orders exactly as it did before Wave 2. */
export const UNSCORED = 0.5;

/** Rebuild Wave 7 (C6). A pinned lead sits first in its day: far above any
 *  score, so no nudge or score can pass it. */
export const PIN_BOOST = 100;

export interface Rankable {
  quality_score?: number | null;
  editorial_weight?: number | null;
  /** Jim pinned it as the lead of its own day (lib/things.ts). */
  pinned_lead?: boolean;
}

/** The score a list sorts by, higher first. Not clamped: an override past the
 *  ends of the scale is still an override. */
export function rankScore(t: Rankable): number {
  const base = typeof t.quality_score === "number" && Number.isFinite(t.quality_score) ? t.quality_score : UNSCORED;
  return base + (t.editorial_weight ?? 0) * EDITORIAL_NUDGE_PER_POINT + (t.pinned_lead ? PIN_BOOST : 0);
}
