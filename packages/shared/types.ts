// packages/shared/types.ts
//
// The contract that flows gate -> DB -> cockpit. Imported by the ingestion
// worker AND the Next.js app. This is why TypeScript is end-to-end: the gate's
// output is the cockpit's input, checked at compile time. (Doc 11 §3.)

import type { ActivityKey } from '../../lib/activities';

export type ThingType = 'place' | 'event' | 'firstlook' | 'happyhour';
export type Status = 'draft' | 'needs_review' | 'published' | 'archived';
export type Tier = 1 | 2 | 3;
export type PriceBand = 'free' | '$' | '$$' | '$$$';
export type Tod = 'morning' | 'afternoon' | 'evening' | 'late';

export type Neighborhood =
  | 'funk_zone' | 'downtown' | 'waterfront' | 'montecito' | 'mesa'
  | 'mission_canyon' | 'riviera' | 'upper_state' | 'goleta' | 'carpinteria' | 'other';

export type HappeningCategory =
  // Tier 1
  | 'live_music' | 'festival_fair' | 'arts_theater' | 'community_gathering'
  | 'food_drink_event' | 'sports_outdoors_event'
  // Tier 2
  | 'weekly_special' | 'recurring_nightlife' | 'recurring_market'
  | 'recurring_arts' | 'recurring_outdoors'
  // Tier 3
  | 'outdoor_activity' | 'food_drink_spot' | 'culture_spot'
  | 'shopping_browse' | 'scenic_chill';

export type OccasionTag =
  | 'date_night' | 'family_day' | 'nightlife' | 'catch_a_show' | 'arts_culture'
  | 'outdoors_active' | 'wine_food' | 'free_sb' | 'hosting_visitors' | 'solo';

// Home Rework spec §6.1, the Activity door's controlled vocabulary. Single
// source of truth is lib/activities.ts's ActivityKey; aliased here under the
// historical name so existing Candidate/enrich call sites don't change.
export type ActivityTag = ActivityKey;

// Rebuild Wave 4 (section 6.4): every row is 'motif' once the photo delete
// runs. The database enum keeps its retired values (additive only); the code
// no longer names them.
export type PhotoSource = 'google' | 'owned' | 'placeholder' | 'motif';

/** Card Imagery Build Spec Phase 3 §6.1, the motif tier. `visual_key` is only set
 *  for kind `'motif'`; a `'bigtype'` card computes its own text at render time from
 *  other structured fields, so it has no registry key. */
export type VisualKind = 'motif' | 'bigtype';

/**
 * How an adapter proves a start time. The gate consults this to decide whether a
 * start is "deterministic". 'structured' = a machine field (e.g. Ticketmaster
 * dateTime). 'server_detail' = an explicit clock time on a server-rendered detail
 * page (the SOhO pattern). 'none' = no start exists (evergreen Tier-3 / recurring
 * Tier-2 only). Prose-derived guesses are NEVER a valid strategy, there is no
 * enum value for them.
 */
// 'ai_extracted' (spec 25), a start read by the generic AI extraction lane
// from page prose rather than a structured field or an explicit server-
// rendered clock time. It still passes the gate's deterministic-start check
// (a real date+time was found, never guessed), but is never treated as
// trustworthy the way 'structured'/'server_detail' are: publishGate.ts's
// requireStructuredLane keys off the resolved SOURCE's lane (not this field)
// to keep every ai_extracted thing out of auto-publish, so this value is a
// human-facing label, not the enforcement mechanism.
export type StartStrategy = 'structured' | 'server_detail' | 'none' | 'ai_extracted';

export type RecurFrequency = 'weekly' | 'biweekly' | 'monthly';

/** A Tier-2 recurring rhythm occurrence. start_time is null when the day is known
 *  but the time isn't, we never guess a time (it lands blank + flagged). */
export interface RecurringSpec {
  day_of_week: number;          // 0 = Sunday
  start_time: string | null;    // 'HH:MM' or null (time unknown)
  end_time: string | null;
  frequency: RecurFrequency;
  label?: string;
  time_unknown?: boolean;
}

/** Raw, pre-gate item emitted by an adapter. Deliberately permissive. */
export interface RawCandidate {
  source: string;                 // adapter key (or, for seed fixtures, the source URL / sentinel)
  title?: string;
  venueName?: string;
  address?: string;
  lat?: number; lng?: number;
  tier: Tier;
  category: HappeningCategory;
  type: ThingType;
  startISO?: string;              // ISO 8601 with offset, IF the adapter has one
  endISO?: string;
  startStrategy: StartStrategy;   // how (and whether) the start was obtained
  priceLow?: number | null;       // lowest ticket price, if known
  explicitlyFree?: boolean;       // only true if the source literally says free
  sourceUrl?: string;
  buyUrl?: string;
  placeId?: string;
  neighborhood?: Neighborhood;
  reasonToGo?: string;            // required for Tier-3 at gate time
  localNote?: string;
  is21Plus?: boolean;             // feeds the family_day negative rule (unset unless a source knows)
  recurring?: RecurringSpec[];    // Tier-2 rhythms, written to recurring_schedules at land time
  /** When true: a rhythm proposal bound for recurringRegistry.ts (§3). The gate
   *  enforces recurring[0].start_time presence; dedupe checks against the live file;
   *  the cockpit emits a paste-ready snippet on approval (never auto-publishes). */
  registryCandidate?: true;
  /** Adapter-seeded occasion tags, carried through to proposed_tags at enrich time. */
  occasionTags?: OccasionTag[];
  /** Rebuild Wave 2 (D2): the source states a date and no clock time. The gate
   *  stores it as all-day (or a short range). startDate and endDate are SB
   *  local YYYY-MM-DD. A date-only startISO ("2026-12-12") means the same. */
  allDay?: boolean;
  startDate?: string;
  endDate?: string;
  /** Rebuild Wave 2 (C3, D3): how an AI-read (or submitted) date was checked
   *  before this candidate reached the gate. 'failed' never publishes: the
   *  check step drops it with the detail as the reason. */
  verification?: CandidateVerification;
  raw?: unknown;                  // original payload, for drop logging / rescue
}

export interface CandidateVerification {
  method: 'code' | 'second_check' | 'failed';
  /** True when the one second AI check looked at it (passed or not). */
  secondChecked?: boolean;
  detail?: string;
}

/** Post-gate row, ready to land. Note start_at is required for T1 by construction. */
export interface Candidate {
  id: string;                     // uuid5, deterministic
  type: ThingType;
  /** Rebuild Wave 2 (C3): no review queue. The check step sets 'published'
   *  for everything that passes; 'needs_review' remains only as the type of
   *  rows written by older paths (edition drafts, backfill modes). */
  status: 'needs_review' | 'published';
  title: string;
  tier: Tier;
  happening_category: HappeningCategory;
  neighborhood?: Neighborhood;
  address: string;                // navigable (or resolved-from-venue), required
  lat?: number; lng?: number;
  price_band: PriceBand | null;
  time_of_day_fit: Tod[];
  starts_at: string | null;       // non-null for dated T1; null for recurring T2 / evergreen T3
  ends_at: string | null;
  /** Rebuild Wave 2 (D2): starts_at is SB-local midnight of the first day and
   *  ends_at SB-local 23:59 of the last; the page says "All day" or "Sat to Sun". */
  all_day?: boolean;
  /** Rebuild Wave 2: 'code', 'second_check' or 'source' (a structured feed or
   *  a hand-built reader, which needs no date check). Written to things.verify_method. */
  verify_method?: 'code' | 'second_check' | 'source';
  buy_url?: string;
  source_url: string;             // required
  place_id?: string;
  /** Card Imagery Build Spec Phase 2 §5.2, set ONLY on an exact place_id match
   *  against an active `venues` row (the "auto-attaches" case). A fuzzy/proximity
   *  match is never written here directly, it queues for founder review in the
   *  cockpit's Venues tab instead, which writes things.venue_id on approval. */
  venue_id?: string;
  reason_to_go?: string;          // required for T3
  local_note?: string;
  is_21_plus?: boolean;           // carried for the family_day negative rule (enrich.ts)
  recurring?: RecurringSpec[];    // Tier-2 schedule rows to write at land time
  last_confirmed: string;         // run date
  start_strategy: StartStrategy;  // carried through for the cockpit trust chip
  /** Data Arch Redesign 26 Phase 4, canonical event identity, computed post-dedupe
   *  (venue+title+date/cadence hash; see ingest/eventKey.ts). Undefined only for
   *  Tier-3 evergreen places, which have no event identity to key on. */
  event_key?: string;
  /** W2.1b founder-curation nudge (−5..+5). Set by classifyWeight() at gate time
   *  (−3 for civic filler, else 0); a founder ▲/▼ overrides it later. Never a
   *  sponsor/placement field, the ranker stays sponsor-blind. */
  editorial_weight?: number;
  // image fields (set by resolveImages, pre-landing, see Doc 11 §7b):
  photo_url?: string;             // current pick = photo_options[0] at land time
  photo_source?: PhotoSource;     // provenance shown as the card's source-pill
  photo_options?: { url: string; source: PhotoSource; width?: number; height?: number; attribution?: string }[];
  /** Credit line for the current pick (Card Imagery Build Spec Phase 1 §4.3), *  the chosen photo_options[] entry's own `attribution`, carried up so land.ts/the
   *  backfills can persist it to things.photo_attribution. Never set for 'owned'. */
  photo_attribution?: string;
  /** Card Imagery Build Spec Phase 3 §6.2, set alongside `photo_source: 'motif'`
   *  by `resolveImages()`/the backfills' Tier-1 fast path, never elsewhere. */
  visual_kind?: VisualKind;
  visual_key?: string;
  visual_seed?: number;
  // AI-written fields, filled later by enrich.ts (never here):
  blurb?: string;
  blurb_long?: string;
  proposed_tags?: { tag: OccasionTag; confidence: number }[];
  /** Home Rework spec §6.2, zero or more Activity keys, AI-proposed alongside
   *  proposed_tags. Written verbatim to things.activities (a plain array column,
   *  unlike proposed_tags which lands in the thing_tags join table). */
  proposed_activities?: ActivityTag[];
}

export type DropReason =
  | 'no_title' | 'no_address' | 'no_source' | 'no_start' | 'duplicate'
  /** Registry candidate missing a deterministic day+time (§3.2). */
  | 'registry_incomplete_time'
  /** Registry candidate whose rhythm already lives in recurringRegistry.ts (§3.3). */
  | 'registry_exists'
  /** Rebuild Wave 2 (C3, D3): failed the code check and the second AI check. */
  | 'unverified'
  /** Rebuild Wave 2 (D2): the date (or the last day of a range) has passed. */
  | 'past_date'
  /** Rebuild Wave 2 (D2): a date range longer than MAX_ALL_DAY_SPAN_DAYS, an
   *  exhibition or a season rather than an event. */
  | 'long_run'
  /** Rebuild Wave 2 (C3): no publish rule covers it (a recurring rhythm or a
   *  place from a source that is not trusted for those). */
  | 'not_trusted'
  /** Rebuild Wave 2 (C9): a public suggestion with no page to check it against. */
  | 'unverifiable_submission'
  /** Rebuild Wave 4 (R2): its own venue or address names a town outside the
   *  area (Ojai, Solvang, Los Angeles...). */
  | 'out_of_area';
export interface GateResult {
  ok: boolean;
  candidate?: Candidate;
  reason?: DropReason;
  detail?: string;                // e.g. 'start said "8-ish"'
}
