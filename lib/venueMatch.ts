// lib/venueMatch.ts
//
// Matching events to venues: the score that weighs a thing's name and location
// against each venue (Card Imagery Phase 2 section 5.2), the nightly auto-attach
// line (Rebuild Wave 2, C8), and the small name helpers the cockpit's Venues tab
// uses. Split out of lib/venuePool.ts in Rebuild Wave 4, when the venue photo
// pools it also held were removed (section 6.4): the matching stays.

import { haversineMeters } from './geo';

// ---- §5.2, fuzzy thing -> venue matcher scoring ---------------------------

export interface MatchableVenue {
  id: string;
  place_id: string | null;
  lat: number | null;
  lng: number | null;
  radius_m: number;
  name_patterns: string[]; // lowercase match tokens
}

export interface MatchableThing {
  title: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
  place_id: string | null;
}

function normalizeText(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Score a thing/venue pair for the cockpit's "matches to review" pane. Exact
 *  place_id match scores far above anything else (that case auto-attaches and
 *  shouldn't even reach this scorer in practice, see the nightly matcher, but the
 *  score still reflects it correctly if it's ever surfaced). Name-pattern substring
 *  hits (against the thing's title OR address, venue names are often embedded in
 *  the address string, e.g. "SOhO Restaurant & Music Club, 1221 State St...") add a
 *  flat bonus per matching pattern. Proximity within radius_m adds a distance-graded
 *  bonus (closer scores higher); outside radius_m contributes nothing. Zero means
 *  "no match at all", the caller should not surface a zero-score pair. */
export function scoreVenueMatch(thing: MatchableThing, venue: MatchableVenue): number {
  let score = 0;
  if (thing.place_id && venue.place_id && thing.place_id === venue.place_id) score += 100;

  const titleNorm = normalizeText(thing.title);
  const addrNorm = thing.address ? normalizeText(thing.address) : '';
  for (const pattern of venue.name_patterns) {
    const p = normalizeText(pattern);
    if (!p) continue;
    if (titleNorm.includes(p) || (addrNorm && addrNorm.includes(p))) score += 10;
  }

  if (thing.lat != null && thing.lng != null && venue.lat != null && venue.lng != null) {
    const d = haversineMeters(thing.lat, thing.lng, venue.lat, venue.lng);
    if (d <= venue.radius_m) score += Math.max(0, 5 - (d / venue.radius_m) * 5);
  }
  return score;
}

/** Rebuild Wave 2, task 9 (C8). The confidence line above which a fuzzy match
 *  attaches by itself every night, with no click in the cockpit.
 *
 *  On scoreVenueMatch's scale a name-pattern hit is worth 10 and being inside
 *  the venue's radius is worth 0 to 5 (5 at the venue's point, 0 at the edge).
 *  12 therefore means two independent pieces of evidence agree: the venue's
 *  name appears in the title or the address AND the event sits inside the
 *  closer 60 percent of the venue's radius (or two different name patterns
 *  hit). A name alone (10, say "Granada Theatre presents ... at the Lobero")
 *  or a location alone (5 at most, a neighbor across the street) never
 *  attaches. An exact place_id (100) already attached in matchVenuesByPlaceId. */
export const VENUE_AUTO_ATTACH_LINE = 12;

/** The venue a thing should attach to on its own, or null. Exactly one venue
 *  must clear the line: two clearing it (a shared building, overlapping
 *  names) is ambiguous, so the thing stays unmatched and waits in the
 *  cockpit's Venues tab, which only costs a missing venue link. */
export function autoAttachVenue(
  thing: MatchableThing,
  venues: MatchableVenue[],
  line: number = VENUE_AUTO_ATTACH_LINE,
): { venue: MatchableVenue; score: number } | null {
  let found: { venue: MatchableVenue; score: number } | null = null;
  for (const venue of venues) {
    const score = scoreVenueMatch(thing, venue);
    if (score < line) continue;
    if (found) return null; // a second venue clears the line too
    found = { venue, score };
  }
  return found;
}

/** Best-scoring venue for a thing, or null if nothing scores above 0. */
export function bestVenueMatch(
  thing: MatchableThing,
  venues: MatchableVenue[],
): { venue: MatchableVenue; score: number } | null {
  let best: { venue: MatchableVenue; score: number } | null = null;
  for (const venue of venues) {
    const score = scoreVenueMatch(thing, venue);
    if (score > 0 && (!best || score > best.score)) best = { venue, score };
  }
  return best;
}

// ---- §5.2, venue-name extraction for the seeding script -------------------

/** A normalized address commonly carries a venue name as a leading, comma-separated
 *  segment (adapter-dependent, e.g. "SOhO Restaurant & Music Club, 1221 State
 *  Street, Santa Barbara, CA" vs. plain "1221 State St, Santa Barbara, CA" for the
 *  same real place). Extracts that leading segment as a display-name candidate WHEN
 *  it doesn't itself look like a street address (doesn't start with a number), *  otherwise returns null so the caller falls back to the raw address (the venue
 *  editor, §5.3, exists precisely to let the founder rename a rough auto-seed). */
export function extractVenueNameFromAddress(address: string): string | null {
  const first = address.split(',')[0]?.trim();
  if (!first) return null;
  if (/^\d/.test(first)) return null; // starts with a house number -> not a venue name
  return titleCase(first);
}

function titleCase(s: string): string {
  return s.replace(/\w\S*/g, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
}

/** venues.key slug, shared by the ingest seeding script and the Live-catalog
 *  auto-create-a-venue follow-up (2026-07-10) so both produce the same shape. */
export function slugifyVenueKey(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'venue';
}

/** Card Imagery Build Spec Phase 2, place_id-lookup follow-up (2026-07-10), the
 *  SAME "starts with a digit -> not a venue name, it's an address" signal as
 *  `extractVenueNameFromAddress`, reused to detect a Google Text Search result
 *  that just geocoded a bare address back rather than finding a real named
 *  business/POI there (a technically-successful match with nothing useful behind
 *  it for photo-fetching, no business generally means no Google photos either). */
export function isWeakPlaceMatch(matchedName: string): boolean {
  return /^\d/.test(matchedName.trim());
}
