// ingest/streetArea.ts
//
// Rebuild Wave 4, task R2 (D8). The area of a numbered street address in the
// city of Santa Barbara, from a hand-built table of streets and blocks. Patch,
// AllEvents and the small venue calendars give a real street address
// ("618 Anacapa Street", "1250 Coast Village Road") but no coordinates, and 85
// of the week's events had no area. Like ingest/data/venues.json this is local
// knowledge, not geocoder output: a street is listed only where its block
// numbers fall clearly in one area, and anything else stays unresolved.

import type { AreaKey } from '../lib/areas';

type Block = [from: number, to: number, area: AreaKey];

/** Street name (lowercase, no suffix or direction) to its blocks. */
const STREETS: Record<string, Block[]> = {
  // The north to south streets. Below about the 300 block, east of State is
  // the Funk Zone; from 300 up to about 1700 is Downtown.
  'state': [[1, 299, 'funk_zone'], [300, 1699, 'downtown_state'], [2800, 4599, 'upper_state']],
  'anacapa': [[1, 299, 'funk_zone'], [300, 1499, 'downtown_state']],
  'santa barbara': [[1, 299, 'funk_zone'], [300, 1699, 'downtown_state']],
  'garden': [[1, 299, 'funk_zone'], [300, 1699, 'downtown_state']],
  'chapala': [[300, 1699, 'downtown_state']],
  'de la vina': [[300, 1699, 'downtown_state']],
  'bath': [[300, 1699, 'downtown_state']],
  'castillo': [[300, 1699, 'downtown_state']],
  'laguna': [[300, 1699, 'downtown_state'], [1700, 2599, 'mission_riviera']],
  'milpas': [[1, 1299, 'downtown_state']],
  'salsipuedes': [[1, 1299, 'downtown_state']],
  // The cross streets of the downtown grid, east and west of State.
  'cota': [[1, 799, 'downtown_state']],
  'haley': [[1, 799, 'downtown_state']],
  'ortega': [[1, 799, 'downtown_state']],
  'de la guerra': [[1, 799, 'downtown_state']],
  'canon perdido': [[1, 799, 'downtown_state']],
  'carrillo': [[1, 799, 'downtown_state']],
  'figueroa': [[1, 799, 'downtown_state']],
  'anapamu': [[1, 799, 'downtown_state']],
  'victoria': [[1, 799, 'downtown_state']],
  'sola': [[1, 799, 'downtown_state']],
  'micheltorena': [[1, 799, 'downtown_state']],
  'gutierrez': [[1, 799, 'downtown_state']],
  // The Funk Zone's own streets.
  'yanonali': [[1, 299, 'funk_zone']],
  'gray': [[1, 299, 'funk_zone']],
  'helena': [[1, 299, 'funk_zone']],
  'montecito': [[1, 299, 'funk_zone']], // Montecito Street, in the city, not the town
  // The waterfront.
  'cabrillo': [[1, 1999, 'waterfront_harbor']],
  'harbor': [[1, 299, 'waterfront_harbor']],
  'stearns wharf': [[1, 299, 'waterfront_harbor']],
  // The Mesa.
  'cliff': [[1, 2999, 'mesa']],
  'meigs': [[1, 1999, 'mesa']],
  // Upper State, around La Cumbre Plaza.
  'hope': [[1, 299, 'upper_state']],
  'la cumbre': [[1, 999, 'upper_state']],
  // Mission and Riviera.
  'alameda padre serra': [[1, 2999, 'mission_riviera']],
  'mission canyon': [[1, 3999, 'mission_riviera']],
  // Montecito: Coast Village Road is in Montecito though the mail says Santa Barbara.
  'coast village': [[1, 1999, 'montecito_carpinteria']],
  // Goleta: Hollister west of Upper State, from the 4100 block. The stretch
  // up to Goleta's city line (Noleta) is mailed as Santa Barbara but is the
  // Goleta Valley, which is how locals and the area pages treat it.
  'hollister': [[4100, 7999, 'goleta_isla_vista']],
  'turnpike': [[1, 999, 'goleta_isla_vista']],
  'kellogg': [[1, 999, 'goleta_isla_vista']],
};

const SUFFIX = '(?:street|st|avenue|ave|boulevard|blvd|road|rd|way|drive|dr|lane|ln|place|pl)';
const ADDRESS = new RegExp(
  `^\\s*(\\d{1,5})[a-z]?\\s+(?:(?:n|s|e|w|north|south|east|west)\\.?\\s+)?([a-z][a-z .'ñ]*?)\\.?\\s+${SUFFIX}\\b\\.?`,
  'i',
);
// Mail for these towns is never "Santa Barbara", so a street name there means
// something else (Ventura and Ojai have a Main and a Santa Clara, and so on).
const OTHER_TOWN = /\b(?:goleta|isla vista|carpinteria|summerland|ventura|oxnard|ojai|solvang|buellton|lompoc|santa ynez|los olivos|santa maria|los angeles)\b/i;

/** The area for "618 Anacapa Street, Santa Barbara, CA", or null when the
 *  street or the block is not in the table, or the address is elsewhere. */
export function areaForStreetAddress(address: string | null | undefined): AreaKey | null {
  if (!address) return null;
  if (OTHER_TOWN.test(address)) return null;
  const m = address.replace(/ /g, ' ').match(ADDRESS);
  if (!m) return null;
  const num = Number(m[1]);
  const name = m[2].toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
  const blocks = STREETS[name];
  if (!blocks) return null;
  const hit = blocks.find(([from, to]) => num >= from && num <= to);
  return hit ? hit[2] : null;
}
