// ingest/publishGate.ts
//
// Rebuild Wave 2, task 1 (C3): there is no review queue. Tonight's candidates
// are decided in the check step (ingest/steps/check.ts publishRule): verified
// or from a trusted source, they land published; anything else drops with a
// reason. This file decides the rows that did not come through that path:
//
//   leftovers  rows still in needs_review at the end of a night (written
//              before Wave 2, or put back by a cockpit undo such as un-merge
//              or restore). Each one publishes or is held. None stays.
//   rescue     held rows ('draft') whose rescored confidence has climbed back
//              above the hold floor publish again, under the same rule.
//
// The rule for a row with no page to re-check: a trusted structured source
// (a hand-built reader or a feed) publishes; a date read by AI or typed into
// the public form is held, because it can no longer be verified here. A later
// read of the same page publishes it through the normal verified path.
//
// The November green-chip rule (publish anything with a start time) and the
// confidence bands it sat beside are retired: they let an unverified AI-read
// time go live.
//
// TRUST RULE: nothing here reads sponsor_id / is_featured / hero_eligible.

/** Below this, a held row stays held (spec 24 §5). */
export const HOLD_FLOOR = 0.35;

/** The cockpit's green chip: not evergreen, and a start time is stored.
 *  Kept because lib/review.ts draws the same chip. */
export function isGreenChip(tier: number, startsAt: string | null | undefined): boolean {
  return tier !== 3 && !!startsAt;
}

export interface LeftoverInput {
  confidence: number;              // things.data_confidence
  lane: string | undefined;        // sources.lane for the row's source
  tier?: number;                   // things.happening_tier
  startsAt?: string | null;        // things.starts_at
  source?: string | null;          // the raw things.source
}

export type LeftoverDecision = 'publish' | 'hold';

/** A row with no page to re-check tonight: publish only from a trusted source. */
export function decideLeftover(i: LeftoverInput): LeftoverDecision {
  if ((i.source ?? '').startsWith('submission:')) return 'hold';
  if (i.lane !== 'structured') return 'hold';
  if (i.tier === 1 && !i.startsAt) return 'hold';
  return 'publish';
}

/** A held row publishes again when the leftover rule allows it and its
 *  rescored confidence is back at or above the hold floor. */
export function decideRescue(i: LeftoverInput): 'publish' | 'stay' {
  return decideLeftover(i) === 'publish' && i.confidence >= HOLD_FLOOR ? 'publish' : 'stay';
}
