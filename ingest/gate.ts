// ingest/gate.ts
//
// THE STRICT GATE, Doc 11 §4 / Doc 10 §7 as real code.
// Pure function, no I/O, no AI, so it is unit-testable against the 107 seed
// fixtures. Claude (enrich.ts) runs AFTER this, never before, so AI never gets
// the chance to "rescue" a row that failed the start-time test.
//
// Two reconciliations vs. the Doc 11 sample, forced by the seed (which Doc 11
// declares the oracle: "If a seed row fails the gate, the gate is wrong"):
//   1. requiresStart is TIER-1-ONLY. The seed has 6 Tier-2 rows with no start
//      (farmers' markets, Nite Moves, the two art walks) that carry a recurring
//      *schedule* instead of a clock time and must PASS. Doc 11's tier-1||tier-2
//      sample would wrongly drop them. (Matches Doc 10's category-aware intent:
//      only discrete dated T1 events require a deterministic start.)
//   2. idFor keys uniformly on `source|title`. The seed keys EVERY row that way
//      (events on their URL, Google places on the 'seed:google_places' sentinel,
//      URL-sourced places on their URL). Doc 11's type-branch would mis-ID the
//      URL-sourced places (e.g. SB Biergarten).

import { v5 as uuidv5 } from 'uuid';
import type { RawCandidate, Candidate, GateResult, Tod, PriceBand } from '../packages/shared/types';
import { classifyWeight } from './weight';
import { sbISO, sbDateKey } from './tz';

const NS = '6ba7b811-9dad-11d1-80b4-00c04fd430c8'; // same namespace as the seed

/** Only discrete, dated Tier-1 events require a deterministic start time.
 *  Tier-2 recurring rhythms carry a schedule (start may be null); Tier-3 is evergreen. */
function requiresStart(tier: number): boolean {
  return tier === 1;
}

/** The linchpin. A start is deterministic ONLY if it came from a structured field
 *  or an explicit server-rendered clock time, AND parses to a real instant. */
function hasDeterministicStart(c: RawCandidate): boolean {
  if (c.startStrategy === 'none') return false;
  if (!c.startISO) return false;
  const t = Date.parse(c.startISO);
  if (Number.isNaN(t)) return false;
  // Reject date-only values masquerading as datetimes (must carry a clock time).
  // ISO date-only is length 10 ('2026-07-04'); require a 'T' (or space) and a clock.
  if (!/\d[T ]\d{2}:\d{2}/.test(c.startISO)) return false;
  return true; // strategy is 'structured' | 'server_detail' AND value is a real instant
}

/** Rebuild Wave 2 (D2). A range longer than this is an exhibition or a
 *  season, not an event a visitor plans a day around; it drops as 'long_run'. */
export const MAX_ALL_DAY_SPAN_DAYS = 14;

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Rebuild Wave 2 (D2). The stated dates of a date-only event: the candidate
 *  says allDay with a startDate (and maybe an endDate), or carries a
 *  date-only startISO. Null when it is not a date-only event or the source
 *  never stated a date ('none'). Never invents a time. */
export function allDayDates(c: RawCandidate): { start: string; end: string } | null {
  if (c.startStrategy === 'none') return null;
  const start = c.allDay ? c.startDate : (c.startISO && DATE_ONLY.test(c.startISO) ? c.startISO : undefined);
  if (!start || !DATE_ONLY.test(start)) return null;
  const endRaw = c.endDate ?? (c.endISO && DATE_ONLY.test(c.endISO) ? c.endISO : undefined);
  const end = endRaw && DATE_ONLY.test(endRaw) && endRaw >= start ? endRaw : start;
  return { start, end };
}

function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

const LOCAL_CLOCK = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/;

/**
 * Rebuild Wave 6. The end a timed event lands with. The page reader gives an
 * end as the page states it, "2026-12-04T21:00" with no zone; stored as is,
 * the database read it as UTC and a 6 to 9 pm show "ended" at 1 PM. A clock
 * time with no zone is Santa Barbara time; a bare date is that day's 23:59;
 * an end that carries its own zone stays as given. An end that is unreadable
 * or before the start lands as no end at all: the event then runs its assumed
 * length, and nothing guesses a time.
 */
export function landedEnd(endISO: string | undefined, startISO: string | null): string | null {
  if (!endISO) return null;
  const raw = endISO.trim();
  let end: string | null = null;
  const local = raw.match(LOCAL_CLOCK);
  const day = raw.match(DATE_ONLY);
  if (local) {
    const [, y, mo, d, hh, mm] = local.map(Number);
    end = sbISO(y, mo, d, hh, mm);
  } else if (day) {
    const [, y, mo, d] = day.map(Number);
    end = sbISO(y, mo, d, 23, 59);
  } else if (!Number.isNaN(Date.parse(raw))) {
    end = raw;
  }
  if (!end) return null;
  if (startISO && Date.parse(end) < Date.parse(startISO)) return null;
  return end;
}

/** SB-local midnight of the first day and 23:59 of the last. */
export function allDayInstants(d: { start: string; end: string }): { startsAt: string; endsAt: string } {
  const [sy, sm, sd] = d.start.split('-').map(Number);
  const [ey, em, ed] = d.end.split('-').map(Number);
  return { startsAt: sbISO(sy, sm, sd, 0, 0), endsAt: sbISO(ey, em, ed, 23, 59) };
}

function bucketTod(startISO: string): Tod[] {
  const h = new Date(startISO).getHours();
  if (h >= 5 && h < 11) return ['morning'];
  if (h >= 11 && h < 17) return ['afternoon'];
  if (h >= 17 && h < 22) return ['evening'];
  return ['late'];
}

const TOD_ORDER: Tod[] = ['morning', 'afternoon', 'evening', 'late'];

/** Bucket a HH:MM clock time (SB-local, from a recurring schedule) into tod(s),
 *  same thresholds as bucketTod. */
function bucketTodFromClock(hhmm: string): Tod[] {
  const h = parseInt(hhmm.slice(0, 2), 10);
  if (h >= 5 && h < 11) return ['morning'];
  if (h >= 11 && h < 17) return ['afternoon'];
  if (h >= 17 && h < 22) return ['evening'];
  return ['late'];
}

/** time_of_day_fit derived from a recurring rhythm's start time(s), or null when
 *  no schedule carries a clock time. A recurring 9pm karaoke night resolves to
 *  ['late'], never the generic tod3Default (which mislabeled it as afternoon). */
function recurringTod(c: RawCandidate): Tod[] | null {
  const times = (c.recurring ?? [])
    .map((r) => r.start_time)
    .filter((s): s is string => typeof s === 'string' && /^\d{2}:\d{2}$/.test(s));
  if (times.length === 0) return null;
  const set = new Set<Tod>();
  for (const t of times) for (const tod of bucketTodFromClock(t)) set.add(tod);
  return TOD_ORDER.filter((t) => set.has(t));
}

function mapPrice(c: RawCandidate): PriceBand | null {
  if (c.explicitlyFree) return 'free';
  if (c.priceLow == null) return null;          // never infer
  if (c.priceLow < 20) return '$';
  if (c.priceLow <= 50) return '$$';
  return '$$$';
}

function idFor(c: RawCandidate): string {
  // The seed's documented per-type key (proven against the 107 fixtures):
  //   • places  -> `seed:google_places|${title}`  (the source column is mere
  //     provenance; even URL-sourced places like SB Biergarten key this way)
  //   • everything else (events) -> `${source_url}|${title}`
  const title = c.title?.trim() ?? '';
  const key = c.type === 'place'
    ? `seed:google_places|${title}`
    : `${c.sourceUrl}|${title}`;
  return uuidv5(key, NS);
}

/** `venues` is the venue list the nightly run loads once from the `venues`
 *  table (loadGateVenues in ingest/steps/check.ts). It defaults to
 *  the fallback list so the gate stays callable, and pure, without a database. */
export function gate(c: RawCandidate, venues: VenueRecord[] = FALLBACK_VENUES, now: Date = new Date()): GateResult {
  // --- hard rejects ---
  if (!c.title?.trim()) return { ok: false, reason: 'no_title' };
  const venue = !c.address && c.venueName ? findVenue(c.venueName, venues) : undefined;
  const address = c.address ?? venue?.address;
  if (!address) return { ok: false, reason: 'no_address', detail: c.venueName ?? '' };
  if (!c.sourceUrl) return { ok: false, reason: 'no_source' };

  // --- THE START-TIME GATE (dated Tier-1 only) ---
  // Rebuild Wave 2 (D2): a stated date with no clock time passes as all-day.
  // The rule against guessing a time stays: no time is ever filled in.
  let allDay: { start: string; end: string } | null = null;
  if (requiresStart(c.tier)) {
    if (!hasDeterministicStart(c)) {
      allDay = allDayDates(c);
      if (!allDay) return { ok: false, reason: 'no_start', detail: describeStart(c) };
      if (daysBetween(allDay.start, allDay.end) > MAX_ALL_DAY_SPAN_DAYS) {
        return { ok: false, reason: 'long_run', detail: `${allDay.start} to ${allDay.end}` };
      }
      if (allDay.end < sbDateKey(now.toISOString())) {
        return { ok: false, reason: 'past_date', detail: `ended ${allDay.end}` };
      }
    }
  }

  // --- REGISTRY-CANDIDATE GATE (§3.2): rhythm must carry a valid schedule ---
  if (c.registryCandidate) {
    const spec = c.recurring?.[0];
    const hasFreq = !!spec?.frequency;
    const hasDay = spec?.day_of_week != null;
    const hasTime = typeof spec?.start_time === 'string' && /^\d{2}:\d{2}$/.test(spec.start_time);
    if (!hasFreq || !hasDay || !hasTime) {
      return {
        ok: false,
        reason: 'registry_incomplete_time',
        detail: !spec ? 'no recurring spec' :
          !hasFreq ? 'missing frequency' :
          !hasDay  ? 'missing day_of_week' :
                     `start_time "${spec?.start_time ?? ''}" is not HH:MM`,
      };
    }
  }

  // --- Tier-3 rule: never a bare place ---
  if (c.tier === 3 && !c.reasonToGo?.trim()) {
    // Reuse the no_address bucket (no 'no_reason' value in DropReason); the detail
    // string disambiguates it in the drop log.
    return { ok: false, reason: 'no_address', detail: 'tier-3 missing reason_to_go' };
  }

  const startISO = hasDeterministicStart(c) ? c.startISO! : null;
  const allDayAt = allDay ? allDayInstants(allDay) : null;

  const candidate: Candidate = {
    id: idFor(c),
    type: c.type,
    // Rebuild Wave 2 (C3): no review queue. The check step drops what no
    // publish rule covers; everything else lands live.
    status: 'published',
    title: c.title.trim(),
    tier: c.tier,
    happening_category: c.category,
    neighborhood: c.neighborhood,
    address,
    // A venue found by name also places the event on the map when the source
    // gave no coordinates of its own (Rebuild Wave 1, R07).
    lat: c.lat ?? venue?.lat ?? undefined, lng: c.lng ?? venue?.lng ?? undefined,
    price_band: mapPrice(c),
    time_of_day_fit: startISO ? bucketTod(startISO) : (recurringTod(c) ?? tod3Default(c)),
    starts_at: startISO ?? allDayAt?.startsAt ?? null,
    ends_at: allDayAt ? allDayAt.endsAt : landedEnd(c.endISO, startISO),
    all_day: !!allDayAt,
    verify_method: c.verification?.method === 'code' || c.verification?.method === 'second_check' ? c.verification.method : 'source',
    buy_url: c.buyUrl,
    source_url: c.sourceUrl,
    place_id: c.placeId,
    reason_to_go: c.reasonToGo,
    local_note: c.localNote,
    is_21_plus: c.is21Plus,
    recurring: c.recurring,
    last_confirmed: new Date().toISOString().slice(0, 10),
    start_strategy: c.startStrategy,
    // W2.1b: auto-downweight civic/admin filler by title before it lands (0 when
    // unmatched, exactly as today). A founder ▲ in the cockpit overrides it.
    editorial_weight: classifyWeight({ title: c.title.trim(), sourceKey: c.source }),
  };
  return { ok: true, candidate };
}

// --- helpers (Doc 11 §4 declares these; implemented here for Phase 9) ---------

/**
 * The ONE allowed "lookup": a sourced venue name -> its known street address
 * (deterministic, not invention); returns undefined on miss. A safety net for
 * adapters that emit a venue name but no address.
 *
 * Rebuild Wave 1 (R07): the venues come from the `venues` table (the registry
 * the cockpit's Venues tab maintains), read once per run and passed in. A
 * match is an exact name match, never a fuzzy one: the venue's display name or
 * any of its name patterns, compared case-, accent- and punctuation-blind with
 * a leading "The" ignored. The table has no street-address column, so a venue
 * the old hand list below knows keeps that list's street address, and any
 * other venue lands under its display name plus its coordinates.
 */
export interface VenueRecord {
  /** Every name this venue answers to. */
  names: string[];
  /** What the gate writes as the candidate's address. */
  address: string;
  lat?: number | null;
  lng?: number | null;
}

/** The pre-table list, kept as the fallback when the venues table cannot be
 *  read (or in DRY_RUN with no database), and as the street addresses of these
 *  eleven venues. */
const VENUE_ADDRESSES: Record<string, string> = {
  'Santa Barbara Bowl': 'Santa Barbara Bowl, 1122 N. Milpas Street, Santa Barbara, CA 93103',
  'Lobero Theatre': 'Lobero Theatre, 33 E. Canon Perdido St, Santa Barbara, CA 93101',
  'SOhO Restaurant & Music Club': '1221 State St #205, Santa Barbara, CA 93101',
  'The Granada Theatre': '1214 State St, Santa Barbara, CA 93101',
  'Arlington Theatre': '1317 State St, Santa Barbara, CA 93101',
  // Wave 2 venues
  'MOXI, The Wolf Museum of Exploration + Innovation': '125 State St, Santa Barbara, CA 93101',
  'Santa Barbara Museum of Natural History': '2559 Puesta del Sol, Santa Barbara, CA 93105',
  'Santa Barbara Botanic Garden': '1212 Mission Canyon Rd, Santa Barbara, CA 93105',
  'Santa Barbara Museum of Art': '1130 State St, Santa Barbara, CA 93101',
  'Music Academy of the West': '1070 Fairway Rd, Santa Barbara, CA 93108',
  'The Alcazar Theater': '4916 Carpinteria Ave, Carpinteria, CA 93013',
};

export const FALLBACK_VENUES: VenueRecord[] = Object.entries(VENUE_ADDRESSES)
  .map(([name, address]) => ({ names: [name], address }));

/** Case-, accent- and punctuation-blind, "&" read as "and", a leading "the" dropped. */
export function normalizeVenueName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the\s+/, '');
}

export interface VenueTableRow {
  display_name: string;
  name_patterns?: string[] | null;
  lat?: number | null;
  lng?: number | null;
  status?: string | null;
}

/** Turn `venues` rows into the gate's list. Active rows only; an active row
 *  that one of the fallback venues also names takes that venue's street
 *  address. A fallback venue the table does not mention at all (active or
 *  archived) stays in the list, so moving to the table never loses a venue the
 *  old list resolved; one the founder archived in the cockpit stays out. */
export function venuesFromTable(rows: VenueTableRow[]): VenueRecord[] {
  const fallbackByName = new Map<string, VenueRecord>();
  for (const f of FALLBACK_VENUES) for (const n of f.names) fallbackByName.set(normalizeVenueName(n), f);

  const out: VenueRecord[] = [];
  const mentioned = new Set<VenueRecord>();
  for (const r of rows) {
    if (!r.display_name?.trim()) continue;
    const names = [r.display_name, ...(r.name_patterns ?? [])].filter((n) => n && n.trim());
    const known = names.map((n) => fallbackByName.get(normalizeVenueName(n))).find(Boolean);
    if (known) mentioned.add(known);
    if ((r.status ?? 'active') !== 'active') continue;
    out.push({ names, address: known?.address ?? r.display_name.trim(), lat: r.lat ?? null, lng: r.lng ?? null });
  }
  for (const f of FALLBACK_VENUES) if (!mentioned.has(f)) out.push(f);
  return out;
}

function findVenue(name: string, venues: VenueRecord[]): VenueRecord | undefined {
  const want = normalizeVenueName(name);
  if (!want) return undefined;
  return venues.find((v) => v.names.some((n) => normalizeVenueName(n) === want));
}

/** The street address for a venue name, or undefined. */
export function resolveVenue(name: string, venues: VenueRecord[] = FALLBACK_VENUES): string | undefined {
  return findVenue(name, venues)?.address;
}

/** Human string for the drop log, e.g. 'date-only, no clock time'. */
export function describeStart(c: RawCandidate): string {
  if (c.startStrategy === 'none') return 'no deterministic start (prose-only or none)';
  if (!c.startISO) return 'no start value provided';
  if (Number.isNaN(Date.parse(c.startISO))) return `unparseable start: ${c.startISO}`;
  if (!/\d[T ]\d{2}:\d{2}/.test(c.startISO)) return `date-only, no clock time: ${c.startISO}`;
  return `start present but rejected: ${c.startISO}`;
}

/** time_of_day_fit for evergreen places (no start to bucket from). */
export function tod3Default(_c: RawCandidate): Tod[] {
  return ['morning', 'afternoon', 'evening'];
}
