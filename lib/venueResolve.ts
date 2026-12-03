// lib/venueResolve.ts
//
// Rebuild Wave 3, task 7 (X12). Which venue an event is at, worked out by rules.
//
// The nightly venue matcher attaches very few events (5 of 174 upcoming on
// December 3, 2026): most rows carry a street address and nothing else. A venue
// page needs more than that, so this module answers "where is it?" from what
// the row does carry, in a fixed order, first answer wins:
//
//   1. venue_id, when it points at a venue row that is a real venue (one with
//      name patterns, or one of the well-known venues below). The registry
//      also holds rows named after events ("Live Music at Lama Dog"); those
//      are skipped, not shown as a venue.
//   2. venue_name, lifted out of a "Title | Venue" title at landing.
//   3. A name at the front of the address ("Alice Keck Park Memorial Garden,
//      Santa Barbara, CA"), when that part is a name and not a street or town.
//   4. The street address, matched to a well-known venue (KNOWN_VENUES), then
//      to a real venue row's street (its pattern, or a listed place's address).
//   5. The source, when the row came from one venue's own calendar (a source
//      with a stated venue address, e.g. Island Brewing Company) and the row
//      is at that address or has none. A source's label is a calendar's
//      name, which is sometimes a production ("State Street Ballet, The
//      Nutcracker"), so it is never used for other events at that address.
//
// A name is matched to a `venues` row when the normalized names agree; then the
// venue page is that row's key. A name with no row still gets a page, keyed by
// the name's slug, so every named venue has one. Pure and deterministic: the
// same row always resolves the same way, on the server and in tests.

export interface VenueRow {
  id: string;
  key: string;
  display_name: string;
  name_patterns: string[] | null;
  lat: number | null;
  lng: number | null;
}

/** A listed place attached to a venue: lends the venue its street address. */
export interface VenuePlace {
  venue_id: string;
  address: string | null;
  buy_url: string | null;
}

/** A source that reads one venue's own calendar (it states the venue address). */
export interface VenueSource {
  host: string;
  name: string;
  address: string;
  url: string | null;
}

export interface ResolvedVenue {
  /** The page key: /venue/[key]. */
  key: string;
  /** What the card and the event page say. */
  name: string;
}

export interface VenueIndex {
  byId: Map<string, VenueRow>;
  byName: Map<string, VenueRow>;
  byStreet: Map<string, VenueRow>;
  /** Street to a display name, for a source venue with no row. */
  sourceByHost: Map<string, VenueSource>;
  sourceByStreet: Map<string, VenueSource>;
  /** Venue id to its address and website, from attached places. */
  placeByVenue: Map<string, VenuePlace>;
  /** KNOWN_VENUES by street and by normalized name. */
  knownByStreet: Map<string, ResolvedVenue>;
  knownByName: Map<string, ResolvedVenue>;
  /** Venue rows that are real venues (see resolveVenue, rule 1). */
  trusted: Set<string>;
}

const TOWNS = new Set([
  "santa barbara",
  "goleta",
  "isla vista",
  "carpinteria",
  "montecito",
  "summerland",
  "ventura",
  "ojai",
  "oxnard",
  "solvang",
  "buellton",
  "los olivos",
  "santa ynez",
  "los alamos",
  "lompoc",
  "santa maria",
  "ballard",
  "hope ranch",
  "ca",
  "california",
  "usa",
  "united states",
  "santa barbara county",
]);

/**
 * Santa Barbara's well-known venues, by street address. Most event rows carry
 * an address and nothing else, and these few addresses hold most of the
 * month's events. The key is the venue registry's key where it has one, so a
 * venue page is the same page whichever rule found it.
 */
/**
 * `at` is the venue's position: the registry's own where it has one, else a
 * street-level estimate, good to a block. My day turns the distance between two
 * stops into "about N min", so a block either way changes nothing.
 */
export const KNOWN_VENUES: { key: string; name: string; street: string; address: string; site?: string; at: [number, number] }[] = [
  { key: "granada-theatre", name: "Granada Theatre", street: "1214 State St", address: "1214 State St, Santa Barbara, CA 93101", site: "https://www.granadasb.org", at: [34.4239219, -119.7046944] },
  { key: "arlington-theatre", name: "Arlington Theatre", street: "1317 State St", address: "1317 State St, Santa Barbara, CA 93101", site: "https://thearlingtontheatre.com", at: [34.4246069, -119.7064967] },
  { key: "lobero-theatre", name: "Lobero Theatre", street: "33 E Canon Perdido St", address: "33 E Canon Perdido St, Santa Barbara, CA 93101", site: "https://www.lobero.org", at: [34.421566, -119.6999893] },
  { key: "soho-restaurant-music-club", name: "SOhO Restaurant and Music Club", street: "1221 State St", address: "1221 State St #205, Santa Barbara, CA 93101", site: "https://sohosb.com", at: [34.423452, -119.7057019] },
  { key: "new-vic", name: "The New Vic", street: "33 W Victoria St", address: "33 W Victoria St, Santa Barbara, CA 93101", site: "https://etcsb.org", at: [34.4241, -119.7058] },
  { key: "center-stage-theater", name: "Center Stage Theater", street: "751 Paseo Nuevo", address: "751 Paseo Nuevo, Santa Barbara, CA 93101", site: "https://centerstagetheater.org", at: [34.419, -119.699] },
  { key: "marjorie-luke-theatre", name: "Marjorie Luke Theatre", street: "721 E Cota St", address: "721 E Cota St, Santa Barbara, CA 93103", site: "https://www.luketheatre.org", at: [34.4263257, -119.6889771] },
  { key: "music-academy", name: "Music Academy of the West", street: "1070 Fairway Rd", address: "1070 Fairway Rd, Santa Barbara, CA 93108", site: "https://musicacademy.org", at: [34.4183, -119.6441] },
  { key: "carpinteria-arts-center", name: "Carpinteria Arts Center", street: "855 Linden Ave", address: "855 Linden Ave, Carpinteria, CA 93013", site: "https://carpinteriaartscenter.org", at: [34.3978, -119.5181] },
  { key: "carrillo-recreation-center", name: "Carrillo Recreation Center", street: "100 E Carrillo St", address: "100 E Carrillo St, Santa Barbara, CA 93101", at: [34.4225315, -119.7003142] },
  { key: "unitarian-society", name: "Unitarian Society of Santa Barbara", street: "1535 Santa Barbara St", address: "1535 Santa Barbara St, Santa Barbara, CA 93101", site: "https://ussb.org", at: [34.4276, -119.7008] },
  { key: "the-alcazar-theatre", name: "The Alcazar Theatre", street: "4916 Carpinteria Ave", address: "4916 Carpinteria Ave, Carpinteria, CA 93013", site: "https://www.thealcazar.org", at: [34.3995949, -119.51896] },
  { key: "carr-winery", name: "Carr Winery", street: "414 N Salsipuedes St", address: "414 N Salsipuedes St, Santa Barbara, CA 93103", site: "https://carrwinery.com", at: [34.4218, -119.6913] },
  { key: "community-arts-workshop", name: "Community Arts Workshop", street: "631 Garden St", address: "631 Garden St, Santa Barbara, CA 93101", at: [34.419, -119.694] },
  { key: "sb-bowl", name: "Santa Barbara Bowl", street: "1122 N Milpas St", address: "1122 N Milpas St, Santa Barbara, CA 93103", site: "https://sbbowl.com", at: [34.4350471, -119.6935501] },
  { key: "sb-museum-of-art", name: "Santa Barbara Museum of Art", street: "1130 State St", address: "1130 State St, Santa Barbara, CA 93101", site: "https://www.sbma.net", at: [34.4232366, -119.7038966] },
  { key: "sb-public-library", name: "Santa Barbara Public Library", street: "40 E Anapamu St", address: "40 E Anapamu St, Santa Barbara, CA 93101", site: "https://library.santabarbaraca.gov", at: [34.42295, -119.70235] },
  { key: "island-brewing-company", name: "Island Brewing Company", street: "5049 6th St", address: "5049 6th St, Carpinteria, CA 93013", site: "https://www.islandbrewingcompany.com", at: [34.3953, -119.5216] },
  { key: "trinity-episcopal-church", name: "Trinity Episcopal Church", street: "1500 State St", address: "1500 State St, Santa Barbara, CA 93101", site: "https://www.trinitysb.org", at: [34.4268, -119.7095] },
  { key: "uc-santa-barbara", name: "UC Santa Barbara", street: "552 University Rd", address: "552 University Rd, Santa Barbara, CA 93106", site: "https://www.ucsb.edu", at: [34.414, -119.8489] },
];

/** Lowercase, accents and punctuation gone, "&" read as "and", one space. */
export function normName(s: string | null | undefined): string {
  return (s ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/^the /, "")
    .trim();
}

const STREET_SUFFIX: Record<string, string> = {
  street: "st",
  st: "st",
  avenue: "ave",
  ave: "ave",
  boulevard: "blvd",
  blvd: "blvd",
  road: "rd",
  rd: "rd",
  drive: "dr",
  dr: "dr",
  lane: "ln",
  ln: "ln",
  way: "way",
  place: "pl",
  pl: "pl",
  court: "ct",
  ct: "ct",
  paseo: "paseo",
};

/** "1221 State St, Santa Barbara, CA 93101" becomes "1221 state st". Null when
 *  the address has no house number (a name, a town, or a placeholder). */
const DIRECTION: Record<string, string> = { east: "e", west: "w", north: "n", south: "s" };

export function normStreet(address: string | null | undefined): string | null {
  // A suite or unit ("#205", "Suite 190") is the same building.
  const first = ((address ?? "").split(",")[0] ?? "").replace(/\s+(#|suite\b|ste\b|unit\b|apt\b).*$/i, "").trim();
  const m = first.match(/^(\d{1,6})\s+(.+)$/);
  if (!m) return null;
  const words = normName(m[2])
    .split(" ")
    .filter(Boolean)
    .map((w) => DIRECTION[w] ?? w);
  if (words.length === 0) return null;
  const last = words[words.length - 1];
  if (STREET_SUFFIX[last]) words[words.length - 1] = STREET_SUFFIX[last];
  // A trailing unit letter ("131 Anacapa St c") is the same building.
  if (words.length > 1 && words[words.length - 1].length === 1) words.pop();
  return `${m[1]} ${words.join(" ")}`;
}

/** The name at the front of an address, when there is one: not a street (no
 *  house number), not a town, not "Santa Barbara, Santa Barbara, CA". */
export function addressName(address: string | null | undefined): string | null {
  const parts = (address ?? "").split(",").map((p) => p.trim()).filter(Boolean);
  const first = parts[0];
  if (!first) return null;
  if (/\d/.test(first)) return null;
  const n = normName(first);
  if (!n || TOWNS.has(n) || n.length < 3) return null;
  // "Downtown Santa Barbara", "Goleta Valley": a district is not a venue.
  if (/\b(downtown|various|tba|tbd|online|virtual|multiple)\b/.test(n)) return null;
  // "Cabrillo Boulevard": a street is not a venue.
  const words = n.split(" ");
  if (STREET_SUFFIX[words[words.length - 1]]) return null;
  return first;
}

/** URL slug for a venue name with no row. */
export function venueSlug(name: string): string {
  return normName(name).replace(/ /g, "-").slice(0, 80);
}

/** The host of a URL, without "www.", or "". */
export function hostOf(url: string | null | undefined): string {
  try {
    return new URL(url ?? "").host.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

/** "Island Brewing Company (generic AI extraction)" becomes "Island Brewing Company". */
export function sourceVenueName(label: string): string {
  return label.replace(/\s*\(.*$/, "").trim();
}

export function buildVenueIndex(
  venues: VenueRow[],
  places: VenuePlace[],
  sources: VenueSource[],
): VenueIndex {
  const knownByStreet = new Map<string, ResolvedVenue>();
  const knownByName = new Map<string, ResolvedVenue>();
  const knownKeys = new Set<string>();
  for (const k of KNOWN_VENUES) {
    const street = normStreet(k.street);
    if (street) knownByStreet.set(street, { key: k.key, name: k.name });
    knownByName.set(normName(k.name), { key: k.key, name: k.name });
    knownKeys.add(k.key);
  }
  const byId = new Map<string, VenueRow>();
  const byName = new Map<string, VenueRow>();
  const byStreet = new Map<string, VenueRow>();
  const placeByVenue = new Map<string, VenuePlace>();
  const trusted = new Set<string>();
  for (const v of venues) {
    byId.set(v.id, v);
    const real = (v.name_patterns ?? []).length > 0 || knownKeys.has(v.key);
    if (real) trusted.add(v.id);
    const names = [v.display_name, ...(v.name_patterns ?? [])];
    for (const n of names) {
      const street = normStreet(n);
      if (street) {
        // Only a real venue's own street pattern ("1221 State St" for SOhO).
        if (real && !byStreet.has(street)) byStreet.set(street, v);
        continue;
      }
      const key = normName(n);
      if (key && !byName.has(key)) byName.set(key, v);
    }
  }
  for (const p of places) {
    const v = byId.get(p.venue_id);
    if (!v) continue;
    if (!placeByVenue.has(v.id) && p.address) placeByVenue.set(v.id, p);
    if (!trusted.has(v.id)) continue;
    const street = normStreet(p.address);
    if (street && !byStreet.has(street)) byStreet.set(street, v);
  }
  const sourceByHost = new Map<string, VenueSource>();
  const sourceByStreet = new Map<string, VenueSource>();
  for (const s of sources) {
    if (s.host && !sourceByHost.has(s.host)) sourceByHost.set(s.host, s);
    const street = normStreet(s.address);
    if (street && !sourceByStreet.has(street)) sourceByStreet.set(street, s);
  }
  return { byId, byName, byStreet, sourceByHost, sourceByStreet, placeByVenue, knownByStreet, knownByName, trusted };
}

export interface VenueInput {
  venue_id: string | null;
  venue_name: string | null;
  address: string | null;
  source: string | null;
}

function fromRow(v: VenueRow): ResolvedVenue {
  return { key: v.key, name: v.display_name };
}

function fromName(name: string, index: VenueIndex): ResolvedVenue | null {
  const known = index.knownByName.get(normName(name));
  if (known) return known;
  const row = index.byName.get(normName(name));
  if (row) return fromRow(row);
  const slug = venueSlug(name);
  return slug ? { key: slug, name } : null;
}

/** A venue's position by page key: a well-known venue, else its registry row. */
export function venueCoords(key: string | null | undefined, index: VenueIndex): { lat: number; lng: number } | null {
  if (!key) return null;
  const known = KNOWN_VENUES.find((k) => k.key === key);
  if (known) return { lat: known.at[0], lng: known.at[1] };
  for (const v of index.byId.values()) if (v.key === key && v.lat != null && v.lng != null) return { lat: v.lat, lng: v.lng };
  return null;
}

/** Where this event is, or null when the row does not say. */
export function resolveVenue(t: VenueInput, index: VenueIndex): ResolvedVenue | null {
  if (t.venue_id && index.trusted.has(t.venue_id)) {
    const row = index.byId.get(t.venue_id);
    if (row) return index.knownByName.get(normName(row.display_name)) ?? fromRow(row);
  }
  if (t.venue_name?.trim()) {
    const hit = fromName(t.venue_name.trim(), index);
    if (hit) return hit;
  }
  const lead = addressName(t.address);
  if (lead) {
    const hit = fromName(lead, index);
    if (hit) return hit;
  }
  const street = normStreet(t.address);
  if (street) {
    const known = index.knownByStreet.get(street);
    if (known) return known;
    const row = index.byStreet.get(street);
    if (row) return fromRow(row);
  }
  // The row's own source reads one venue's calendar: that venue, when the row
  // is at the venue's address or states none of its own.
  const host = hostOf(t.source);
  const src = host ? index.sourceByHost.get(host) : undefined;
  if (src && (!street || street === normStreet(src.address))) return fromName(src.name, index);
  return null;
}
