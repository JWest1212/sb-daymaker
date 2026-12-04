// lib/lists/pages.ts
//
// Rebuild Wave 6 (T7, G7). The lasting list pages search engines can send
// people to: /tonight, /weekend, /live-music, /free, /family and one per area.
// Every one is built from the same feed as the home page (lib/home/feed.ts
// buildHorizon, the same order, one card per series, programs folded), cut to
// its own window and filter, so a page can never list something the home page
// would not, or leave out something it would.
//
//   /tonight      Today from 5 PM, plus anything still on after 5 PM.
//   /weekend      The email's weekend (lib/edition/weekend.ts), unchanged.
//   /live-music   The next 7 days. Today's section (anchor #today) is "Live
//                 music tonight" from 3 PM (the home page's X13 hour), "Live
//                 music today" before it.
//   /free         "Free this week": the next 7 days.
//   /family       "Family this weekend": the weekend rule, then what comes
//                 after it in the next 30 days.
//   /area/[slug]  The next 30 days in that area ("This month", V7), then the
//                 places there.
//
// Pure: no clock and no database. Callers pass the catalog, the venue index and
// the moment the page is built.

import type { Thing } from "@/lib/things";
import type { VenueIndex } from "@/lib/venueResolve";
import { AREAS, AREA_BY_KEY, areaForThing, type AreaKey } from "@/lib/areas";
import { sbDay, weekendKeys } from "@/lib/explore";
import { buildHorizon, type FeedItem } from "@/lib/home/feed";
import { countRows, dayHeading, isLive, isOverAt, sbHourOf, toRows, TONIGHT_FROM_HOUR, type Row } from "@/lib/home/view";
import { categoriesOf, type CategoryKey } from "@/lib/home/categories";
import { sbWallToMs } from "@/lib/home/regular";
import { buildWeekend } from "@/lib/edition/weekend";
import { cleanText } from "@/lib/text/stripEmDash";
import { thingPath } from "@/lib/seo/site";

const DAY = 86_400_000;
/** "Tonight" starts at 5 PM, Santa Barbara time. */
export const TONIGHT_FROM = "17:00";
/** "This week" is today and the next six days. */
export const WEEK_DAYS = 7;
/** "This month" is the next 30 days (V7), as on the home page. */
export const MONTH_DAYS = 30;

export interface ListSection {
  /** Also the section's anchor id. */
  key: string;
  heading: string;
  count: number;
  rows: Row[];
  /** False when the section is one day, so cards show the clock only. */
  showDay: boolean;
}

export interface PlaceLink {
  href: string;
  title: string;
}

export interface ListResult {
  /** "Thursday, Dec 3", "Dec 3 to 9", "Dec 3 to Jan 1". */
  range: string;
  /** Things happening in the page's own window (V9). A later section such as
   *  "After this weekend" carries its own count and is not in this one. */
  count: number;
  sections: ListSection[];
  /** Every card on the page, in order, programs unfolded (for ItemList). */
  items: FeedItem[];
  /** Area pages only: the places in that area. */
  places: PlaceLink[];
}

// ---- words ------------------------------------------------------------------

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function parts(key: string): { m: number; d: number } {
  const [, m, d] = key.split("-").map(Number);
  return { m, d };
}

/** "Dec 3 to 9", or "Dec 28 to Jan 3" across a month. */
export function spanLabel(from: string, to: string): string {
  const a = parts(from);
  const b = parts(to);
  if (from === to) return `${MONTH[a.m - 1]} ${a.d}`;
  return a.m === b.m ? `${MONTH[a.m - 1]} ${a.d} to ${b.d}` : `${MONTH[a.m - 1]} ${a.d} to ${MONTH[b.m - 1]} ${b.d}`;
}

/** "14 things happening" (V9). */
export function happeningLine(count: number): string {
  return `${count} ${count === 1 ? "thing" : "things"} happening`;
}

/** The SB day `n` days after `day`. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * DAY).toISOString().slice(0, 10);
}

/** Today's section is "Tonight" from 3 PM (X13), "Today" before. */
export function isTonightHour(nowMs: number): boolean {
  return sbHourOf(nowMs) >= TONIGHT_FROM_HOUR;
}

// ---- the pages ----------------------------------------------------------------

export type TopicKey = "tonight" | "live-music" | "free" | "family";

export interface TopicPage {
  key: TopicKey;
  path: string;
  /** The <title>, suffix included. Each page targets its own phrase. */
  title: string;
  description: string;
  h1: string;
  /** The link's words in the "More lists" row and the footer. */
  label: string;
  /** Preview card words. */
  og: { eyebrow: string; title: string; line: string };
}

export const TOPIC_PAGES: TopicPage[] = [
  {
    key: "tonight",
    path: "/tonight",
    title: "Things to Do in Santa Barbara Tonight · SB Daymaker",
    description:
      "What's happening in Santa Barbara tonight, from 5 PM: shows, live music and late openings, with the time and the place on every one.",
    h1: "Tonight in Santa Barbara",
    label: "Tonight",
    og: { eyebrow: "Tonight", title: "Santa Barbara tonight", line: "What starts from 5 PM, with the time and the place." },
  },
  {
    key: "live-music",
    path: "/live-music",
    title: "Live Music in Santa Barbara This Week · SB Daymaker",
    description:
      "Every band, DJ, open mic and concert in Santa Barbara in the next 7 days, tonight first, with the time, the venue and the price.",
    h1: "Live music in Santa Barbara",
    label: "Live music",
    og: { eyebrow: "Live music", title: "Live music this week", line: "Tonight first, then every show for the next 7 days." },
  },
  {
    key: "free",
    path: "/free",
    title: "Free Things to Do in Santa Barbara This Week · SB Daymaker",
    description:
      "Free events in Santa Barbara in the next 7 days, by day, plus the free weekly regulars, with the time and the place on every one.",
    h1: "Free this week",
    label: "Free",
    og: { eyebrow: "Free", title: "Free this week", line: "Free events in Santa Barbara for the next 7 days." },
  },
  {
    key: "family",
    path: "/family",
    title: "Family Things to Do in Santa Barbara This Weekend · SB Daymaker",
    description:
      "Family and kids events in Santa Barbara this weekend, Friday night to Sunday, then what is coming up after it.",
    h1: "Family this weekend",
    label: "Family",
    og: { eyebrow: "Family", title: "Family this weekend", line: "Kids and family events in Santa Barbara, by day." },
  },
];

export const TOPIC_BY_KEY: Record<TopicKey, TopicPage> = Object.fromEntries(
  TOPIC_PAGES.map((p) => [p.key, p]),
) as Record<TopicKey, TopicPage>;

/** Each area's page: its address and the phrase its title targets. The
 *  label shown on the page is the one from lib/areas.ts (D5). */
export interface AreaPage {
  key: AreaKey;
  slug: string;
  path: string;
  /** "the Funk Zone": how a sentence names it. */
  phrase: string;
  title: string;
}

const AREA_WORDS: Record<AreaKey, { slug: string; phrase: string; title: string }> = {
  downtown_state: { slug: "downtown", phrase: "Downtown and on State Street", title: "Things to Do in Downtown Santa Barbara" },
  funk_zone: { slug: "funk-zone", phrase: "in the Funk Zone", title: "Things to Do in the Funk Zone, Santa Barbara" },
  waterfront_harbor: { slug: "waterfront", phrase: "on the Waterfront and Harbor", title: "Things to Do on the Santa Barbara Waterfront" },
  mesa: { slug: "the-mesa", phrase: "on the Mesa", title: "Things to Do on the Mesa, Santa Barbara" },
  mission_riviera: { slug: "mission-riviera", phrase: "around the Mission and the Riviera", title: "Things to Do by the Mission and the Riviera, Santa Barbara" },
  upper_state: { slug: "upper-state", phrase: "on Upper State", title: "Things to Do on Upper State Street, Santa Barbara" },
  goleta_isla_vista: { slug: "goleta-isla-vista", phrase: "in Goleta and Isla Vista", title: "Things to Do in Goleta and Isla Vista" },
  montecito_carpinteria: { slug: "montecito-carpinteria", phrase: "in Montecito, Summerland, and Carpinteria", title: "Things to Do in Montecito, Summerland, and Carpinteria" },
};

export const AREA_PAGES: AreaPage[] = AREAS.map((a) => ({
  key: a.key,
  slug: AREA_WORDS[a.key].slug,
  path: `/area/${AREA_WORDS[a.key].slug}`,
  phrase: AREA_WORDS[a.key].phrase,
  title: `${AREA_WORDS[a.key].title} · SB Daymaker`,
}));

export function areaPageBySlug(slug: string): AreaPage | null {
  return AREA_PAGES.find((p) => p.slug === slug) ?? null;
}

export function areaPageFor(key: AreaKey): AreaPage {
  return AREA_PAGES.find((p) => p.key === key)!;
}

export function areaLabel(key: AreaKey): string {
  return AREA_BY_KEY[key].label;
}

// ---- builders -------------------------------------------------------------------

function unfold(rows: Row[]): FeedItem[] {
  return rows.flatMap((r) => (r.kind === "card" ? [r.item] : r.items));
}

function section(key: string, heading: string, items: FeedItem[], showDay: boolean): ListSection | null {
  if (!items.length) return null;
  const rows = toRows(items);
  return { key, heading, count: countRows(rows), rows, showDay };
}

function finish(range: string, sections: (ListSection | null)[], counted: Set<string>, places: PlaceLink[] = []): ListResult {
  const kept = sections.filter((s): s is ListSection => !!s);
  return {
    range,
    count: kept.filter((s) => counted.has(s.key)).reduce((n, s) => n + s.count, 0),
    sections: kept,
    items: kept.flatMap((s) => unfold(s.rows)),
    places,
  };
}

/**
 * Days from `first` to `last`, one section per day, then the weekly regulars
 * under "Every week". A run that began before `first` sits under `first`; an
 * item after `last` is left out. `todayHeading` names today's section.
 */
function byDay(items: FeedItem[], first: string, last: string, todayHeading: string | null): ListSection[] {
  const days = new Map<string, FeedItem[]>();
  const regulars: FeedItem[] = [];
  for (const it of items) {
    if (it.regular || !it.day) {
      regulars.push(it);
      continue;
    }
    const day = it.day < first ? first : it.day;
    if (day > last) continue;
    (days.get(day) ?? days.set(day, []).get(day)!).push(it);
  }
  const out: ListSection[] = [];
  for (const day of [...days.keys()].sort()) {
    const heading = day === first && todayHeading ? todayHeading : dayHeading(day);
    out.push(section(day === first && todayHeading ? "today" : day, heading, days.get(day)!, false)!);
  }
  const reg = section("every-week", "Every week", regulars, true);
  if (reg) out.push(reg);
  return out;
}

/** The next 30 days as the home page's This month builds it, minus what is over. */
function monthFeed(things: Thing[], venues: VenueIndex, nowMs: number): FeedItem[] {
  return buildHorizon(things, "month", nowMs, venues).filter((i) => !isOverAt(i, nowMs));
}

/** /tonight. Today's list (regulars carry tonight's own times), kept when it
 *  starts at 5 PM or later, or is on now after 5 PM. "Happening now" leads. */
export function buildTonight(things: Thing[], venues: VenueIndex, nowMs: number): ListResult {
  const today = sbDay(nowMs);
  const from = sbWallToMs(today, TONIGHT_FROM) ?? nowMs;
  const items = buildHorizon(things, "today", nowMs, venues).filter((i) => {
    if (i.start == null || i.allDay || isOverAt(i, nowMs)) return false;
    return i.start >= from || (nowMs >= from && isLive(i, nowMs));
  });
  const live = items.filter((i) => isLive(i, nowMs));
  const liveIds = new Set(live.map((i) => i.id));
  const rest = items.filter((i) => !liveIds.has(i.id));
  const sections = [
    section("now", "Happening now", live, false),
    section("tonight", "Tonight", rest.filter((i) => !i.regular), false),
    section("every-week", "Every week", rest.filter((i) => i.regular), false),
  ];
  return finish(dayHeading(today), sections, new Set(["now", "tonight", "every-week"]));
}

/** A category over the next 7 days, by day, then the weekly regulars. */
function buildWeekOf(
  things: Thing[],
  venues: VenueIndex,
  nowMs: number,
  cat: CategoryKey,
  todayWord: ((tonight: boolean) => string) | null,
): ListResult {
  const first = sbDay(nowMs);
  const last = addDays(first, WEEK_DAYS - 1);
  const items = monthFeed(things, venues, nowMs).filter((i) => i.cats.includes(cat));
  const sections = byDay(items, first, last, todayWord ? todayWord(isTonightHour(nowMs)) : null);
  return finish(spanLabel(first, last), sections, new Set(sections.map((s) => s.key)));
}

export function buildLiveMusic(things: Thing[], venues: VenueIndex, nowMs: number): ListResult {
  return buildWeekOf(things, venues, nowMs, "live-music", (t) => (t ? "Live music tonight" : "Live music today"));
}

export function buildFree(things: Thing[], venues: VenueIndex, nowMs: number): ListResult {
  return buildWeekOf(things, venues, nowMs, "free", null);
}

/** /family. The weekend exactly as /weekend and the email cut it, filtered to
 *  Family & Kids, then the family events after the weekend, to 30 days. */
export function buildFamily(things: Thing[], venues: VenueIndex, nowMs: number): ListResult {
  const isFamily = (t: Thing) => categoriesOf(t).includes("family-kids");
  const { fri, sat, sun } = weekendKeys(nowMs);
  const weekend = buildWeekend(things.filter(isFamily), venues, [fri, sat, sun], nowMs);
  const days: ListSection[] = weekend.days
    .filter((d) => d.count > 0)
    .map((d) => ({ key: d.name.toLowerCase(), heading: d.heading, count: d.count, rows: d.rows, showDay: false }));
  const shown = new Set(weekend.items.map((i) => i.id));
  const after = monthFeed(things, venues, nowMs).filter(
    (i) => i.cats.includes("family-kids") && !i.regular && i.day && i.day > sun && !shown.has(i.id),
  );
  const later = section("after-the-weekend", "After this weekend", after, true);
  const first = fri < sbDay(nowMs) ? sbDay(nowMs) : fri;
  return finish(spanLabel(first, sun), [...days, later], new Set(days.map((d) => d.key)));
}

/** An area's page: its next 30 days by day, the weekly regulars, then the
 *  places there (they are not happenings, so they are not counted). */
export function buildArea(things: Thing[], venues: VenueIndex, nowMs: number, area: AreaKey): ListResult {
  const first = sbDay(nowMs);
  const last = sbDay(nowMs + MONTH_DAYS * DAY - 1);
  const items = monthFeed(things, venues, nowMs).filter((i) => i.area === area);
  const sections = byDay(items, first, last, null);
  const places = things
    .filter((t) => t.happening_tier === 3 && areaForThing(t) === area)
    .map((t) => ({ href: thingPath(t), title: cleanText(t.title) ?? t.title }))
    .sort((a, b) => a.title.localeCompare(b.title));
  return finish(spanLabel(first, last), sections, new Set(sections.map((s) => s.key)), places);
}

export function buildTopic(key: TopicKey, things: Thing[], venues: VenueIndex, nowMs: number): ListResult {
  switch (key) {
    case "tonight":
      return buildTonight(things, venues, nowMs);
    case "live-music":
      return buildLiveMusic(things, venues, nowMs);
    case "free":
      return buildFree(things, venues, nowMs);
    case "family":
      return buildFamily(things, venues, nowMs);
  }
}
