// lib/home/feed.ts
//
// Rebuild Wave 3, tasks 3 to 5. What the home page lists, as small plain rows.
//
// The server turns catalog rows into FeedItems: only what a card shows plus the
// few numbers the page needs to group and count (start, end, day, categories,
// area, when it was added). This is what crosses to the browser, so Today and
// This weekend fit in the first response with room to spare (T6: under 80 KB).
// This month is the same shape, fetched when the tab is opened.
//
// Pure, apart from reading the catalog row; no clock is read here (callers pass
// `nowMs`), so the server and the tests agree.

import type { Thing } from "@/lib/things";
import type { AreaKey } from "@/lib/areas";
import { areaForThing, AREA_BY_KEY } from "@/lib/areas";
import { cascade, collapseSeries, sbDay, withinHorizon } from "@/lib/explore";
import { cardWhen, clockOrAllDay, sbDayKey, eventClock } from "@/lib/format/eventTime";
import { thingPath } from "@/lib/seo/site";
import { cleanText } from "@/lib/text/stripEmDash";
import { categoriesOf, type CategoryKey } from "./categories";
import { cardFactsLine } from "./cardFacts";
import { pictureFor, pictureVariants } from "./picture";
import { regularToday, regularWhen } from "./regular";
import { resolveVenue, type VenueIndex } from "@/lib/venueResolve";

export type HomeHorizon = "today" | "weekend" | "month";

export interface FeedItem {
  id: string;
  href: string;
  title: string;
  /** Card when line: "Fri 8 PM", "All day Sat", "Every Sunday, next Dec 6". */
  when: string;
  /** The clock alone, for lists already grouped by day: "8 PM", "All day". */
  clock: string;
  /** Venue name, when known. */
  venue: string | null;
  venueHref: string | null;
  /** Area short label, or the town in the address when no area is known. */
  where: string | null;
  /** X8: the description when it adds something, else price and age. */
  line: string;
  /** Picture, as "band-3-night" (lib/art/pick.ts); the file is /art/256/<pic>.webp. */
  pic: string;
  start: number | null;
  /** The stated end, or null when the source gave none. */
  end: number | null;
  allDay: boolean;
  /** SB calendar day of the start, YYYY-MM-DD. */
  day: string | null;
  cats: CategoryKey[];
  area: AreaKey | null;
  /** When the row was added to the catalog (ms), for "New since your last visit". */
  added: number | null;
  /** How many dates this series has in the list's range (2 or more). */
  dates?: number;
  /** A library or class program: folds with the day's others. */
  program?: boolean;
  /** A weekly regular (recurring schedule, no single date). */
  regular?: boolean;
}

const TOWN_RE = /\b(Isla Vista|Goleta|Carpinteria|Montecito|Summerland|Santa Barbara)\b/i;

/** The town named in an address, when no area is known. */
export function townOf(address: string | null | undefined): string | null {
  const m = (address ?? "").match(TOWN_RE);
  if (!m) return null;
  return m[1]
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

/** The card's area word: the area's short label, except that the combined
 *  Montecito, Summerland and Carpinteria area names the town the address
 *  gives, and a row with no area names its town. */
export function whereWord(t: Pick<Thing, "neighborhood" | "nearby_zone" | "address">): string | null {
  const area = areaForThing(t);
  const town = townOf(t.address);
  if (area === "montecito_carpinteria" && town && town !== "Santa Barbara") return town;
  // Rebuild Wave 6. A Carpinteria row whose address names no town (a venue
  // name alone) still says Carpinteria, not the area's short "Montecito".
  if (area === "montecito_carpinteria" && t.neighborhood === "carpinteria") return "Carpinteria";
  return area ? AREA_BY_KEY[area].short : town;
}

const NEXT_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  month: "short",
  day: "numeric",
});

function ms(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const n = new Date(iso).getTime();
  return Number.isNaN(n) ? null : n;
}

/** One catalog row as a card. `dates` and `cadence` come from series collapse. */
export function toFeedItem(
  t: Thing,
  venues: VenueIndex,
  series?: { dates: number; cadence: string | null },
): FeedItem {
  const venue = t.type === "event" || t.type === "happyhour" ? resolveVenue(t, venues) : null;
  const area = areaForThing(t);
  const where = whereWord(t);
  const regular = t.happening_tier === 2;
  let when = "";
  if (regular) {
    when = regularWhen(t);
  } else if (t.starts_at) {
    when =
      series && series.dates > 1 && series.cadence
        ? `${series.cadence}, next ${NEXT_FMT.format(new Date(t.starts_at))}`
        : cardWhen(t);
  }
  const title = cleanText(t.title) ?? t.title;
  return {
    id: t.id,
    href: thingPath(t),
    title,
    when,
    clock: t.starts_at && !regular ? clockOrAllDay(t) : when,
    venue: venue?.name ?? null,
    venueHref: venue ? `/venue/${venue.key}` : null,
    where: where && where !== venue?.name ? where : null,
    line: cardFactsLine(t, venue?.name ?? null),
    pic: pictureFor(t),
    start: regular ? null : ms(t.starts_at),
    end: regular ? null : ms(t.ends_at),
    allDay: !!t.all_day,
    day: !regular && t.starts_at ? sbDayKey(t.starts_at) : null,
    cats: categoriesOf(t),
    area,
    added: ms(t.created_at),
    ...(series && series.dates > 1 ? { dates: series.dates } : {}),
    ...(t.is_program ? { program: true } : {}),
    ...(regular ? { regular: true } : {}),
  };
}

/** "This month" is the next 30 days (V7). */
const MONTH_DAYS = 30;

function inHorizon(t: Thing, horizon: HomeHorizon, nowMs: number): boolean {
  if (t.happening_tier === 3) return false; // places are not happenings
  if (horizon === "month") {
    if (!withinHorizon(t, "month", nowMs)) return false;
    if (t.happening_tier !== 1 || !t.starts_at) return true;
    return new Date(t.starts_at).getTime() - nowMs < MONTH_DAYS * 86_400_000;
  }
  return withinHorizon(t, horizon, nowMs);
}

/**
 * The cards for one tab, in list order: dated events by day, the quality score
 * inside a day (Rebuild Wave 2, D4), one card per series (D6), then the weekly
 * regulars. Grouping into sections and counting happen in lib/home/view.ts,
 * where the browser can redo them with its own clock and filters.
 */
export function buildHorizon(
  things: Thing[],
  horizon: HomeHorizon,
  nowMs: number,
  venues: VenueIndex,
): FeedItem[] {
  const ordered = cascade(things.filter((t) => inHorizon(t, horizon, nowMs)));
  const dated = ordered.filter((t) => t.happening_tier === 1);
  // A regular with nothing that says when it runs is not listed: the card
  // could show neither a day nor a time.
  const regulars = ordered.filter((t) => t.happening_tier === 2 && regularWhen(t));
  const groups = collapseSeries(dated);
  const pairs: [Thing, FeedItem][] = [
    ...groups.map((g) => [g.lead, toFeedItem(g.lead, venues, { dates: g.occurrences.length, cadence: g.cadence })] as [Thing, FeedItem]),
    ...regulars.map((t) => {
      const item = toFeedItem(t, venues);
      // On Today, a regular carries tonight's own times, so it can be live,
      // and drops off once it is over.
      const today = horizon === "today" ? regularToday(t, nowMs) : null;
      if (today) {
        item.start = today.start;
        item.end = today.end;
      }
      return [t, item] as [Thing, FeedItem];
    }),
  ];
  // Wave 4's check, kept from now: two neighbouring cards never show the same
  // picture when the subject has another variant to offer.
  for (let i = 1; i < pairs.length; i++) {
    const [t, item] = pairs[i];
    const prev = pairs[i - 1][1].pic;
    const n = pictureVariants(t);
    for (let bump = 1; item.pic === prev && bump < n; bump++) item.pic = pictureFor(t, bump);
  }
  return pairs.map(([, item]) => item);
}

/** The SB calendar day for a time, "YYYY-MM-DD". */
export function dayOf(nowMs: number): string {
  return sbDay(nowMs);
}

/** "8 PM" for a time in ms. */
export function clockOf(msTime: number): string {
  return eventClock(new Date(msTime).toISOString());
}
