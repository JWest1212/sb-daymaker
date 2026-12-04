// lib/edition/content.ts
//
// Rebuild Wave 5, tasks 3 and 4 (E1, E5, E7). The edition as data: the words
// and the lists, built from the catalog and nothing else. The email, its plain
// text, the public edition page and /digest/sample all render this one object,
// and it is stored on the edition row (editions.content) so a page shows
// exactly what went out.
//
// Words are facts first (E5): the subject is the lead at its venue plus the
// count, the preheader is the three day counts, there is no greeting and no
// rotating phrase, and each pick says when, where and the price, with one
// sentence only when it passes the X8 check (lib/home/cardFacts.ts).

import type { Thing } from "@/lib/things";
import type { FeedItem } from "@/lib/home/feed";
import type { Row } from "@/lib/home/view";
import { cardPrice, descriptionAddsSomething, withoutTitleEcho } from "@/lib/home/cardFacts";
import { cleanText } from "@/lib/text/stripEmDash";
import { cardWhen } from "@/lib/format/eventTime";
import type { Weekend } from "./weekend";

/** Up to this many one-line rows under each day. */
export const DAY_ROWS_MAX = 6;
/** Fewer events than this in the window and it is a quiet weekend (E4). */
export const MIN_EVENTS = 15;
/** A pick's sentence is cut at this many characters, at a word. */
const SENTENCE_MAX = 180;

export interface EditionPick {
  id: string;
  title: string;
  /** Absolute link to the event page. */
  href: string;
  /** "Sat 8 PM" */
  when: string;
  /** The venue, else the area. */
  where: string | null;
  price: string | null;
  /** One sentence, only when it passes X8. */
  sentence: string | null;
  /** The picture key ("band-3-night") and the email-safe image URL. */
  pic: string;
  image: string;
  start: number | null;
}

export interface EditionRow {
  title: string;
  href: string;
  /** "8 PM", "All day", "Weekly" */
  clock: string;
  where: string | null;
  /** Start (ms), so a page can drop what is over; null for weekly and folded rows. */
  start: number | null;
}

export interface EditionDay {
  key: string;
  /** "Saturday" */
  name: string;
  /** "Saturday, Dec 12" */
  heading: string;
  count: number;
  rows: EditionRow[];
  /** Absolute link to that day on the weekend page. */
  seeAll: string;
}

export interface EditionContent {
  version: 1;
  editionDate: string;
  windowDays: string[];
  /** Events in the window, as the site counts them. */
  count: number;
  /** Fewer than MIN_EVENTS: the short edition. */
  quiet: boolean;
  subject: string;
  preheader: string;
  /** The first line: the count, or the quiet-weekend line. */
  countLine: string;
  lead: EditionPick;
  others: EditionPick[];
  days: EditionDay[];
  /** Absolute links the page and email use. */
  links: { weekend: string; edition: string; subscribe: string };
  /** How the four were chosen, for the cockpit and the check report. */
  chosenBy: "editor" | "score" | "pin";
  builtAt: string;
}

/** "this weekend" counts read as numbers with a noun. */
export function countLineFor(count: number, quiet: boolean): string {
  const noun = count === 1 ? "thing" : "things";
  if (quiet) return `A quiet weekend in Santa Barbara: ${count} ${noun} happening.`;
  return `${count} ${noun} happening this weekend`;
}

/** Subject (E5): "Lead at Venue, and N more this weekend". */
export function subjectFor(lead: Pick<EditionPick, "title" | "where">, count: number): string {
  const head = lead.where ? `${lead.title} at ${lead.where}` : lead.title;
  const more = Math.max(0, count - 1);
  return more > 0 ? `${head}, and ${more} more this weekend` : head;
}

/** Preheader (E5): the three day counts. "22 Friday, 38 Saturday, 26 Sunday". */
export function preheaderFor(days: Pick<EditionDay, "name" | "count">[]): string {
  return days.map((d) => `${d.count} ${d.name}`).join(", ");
}

/** The first sentence of a description, if it alone passes X8. */
export function oneSentence(t: Pick<Thing, "blurb" | "title">, venue: string | null): string | null {
  const raw = cleanText(t.blurb) ?? "";
  if (!raw.trim()) return null;
  const body = withoutTitleEcho(raw.trim(), t.title, venue);
  const m = body.match(/^(.+?[.!?])(?:\s|$)/);
  let s = (m ? m[1] : body).trim();
  if (s.length > SENTENCE_MAX) {
    const cut = s.slice(0, SENTENCE_MAX);
    s = `${cut.slice(0, cut.lastIndexOf(" ") > 80 ? cut.lastIndexOf(" ") : SENTENCE_MAX).replace(/[,;:]$/, "")}...`;
  }
  return descriptionAddsSomething(s, t.title, venue) ? s : null;
}

/** Some sources hand over titles with HTML entities already in them
 *  ("Tina &amp; Friends"); the email escapes once, so they are decoded first. */
export function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;|&rsquo;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function abs(siteUrl: string, href: string): string {
  return href.startsWith("http") ? href : `${siteUrl}${href}`;
}

/** A pick's when line. The site labels a run of dates by its pattern
 *  ("Sundays and Saturdays, next Dec 12"); an email names the time this
 *  weekend and says there are more ("Sat 7 PM, and other dates"). */
export function pickWhen(t: Thing, item: FeedItem): string {
  if (!item.dates || item.dates < 2 || !t.starts_at || item.regular) return item.when;
  const one = cardWhen(t);
  return one ? `${one}, and other dates` : item.when;
}

export function pickFor(t: Thing, item: FeedItem, siteUrl: string, image: string): EditionPick {
  const where = item.venue ?? item.where ?? null;
  return {
    id: t.id,
    title: decodeEntities(item.title),
    href: abs(siteUrl, item.href),
    when: pickWhen(t, item),
    where,
    price: cardPrice(t),
    sentence: oneSentence(t, item.venue),
    pic: item.pic,
    image,
    start: item.start,
  };
}

function rowOf(r: Row, siteUrl: string, seeAll: string): EditionRow {
  if (r.kind === "programs") return { title: r.label, href: seeAll, clock: "All day", where: null, start: null };
  const it = r.item;
  return {
    title: decodeEntities(it.title),
    href: abs(siteUrl, it.href),
    clock: it.regular ? "Weekly" : it.clock,
    where: it.venue ?? it.where ?? null,
    start: it.regular ? null : it.start,
  };
}

/** Start time for ordering a day's lines; regulars and folded rows last. */
function rowStart(r: Row): number {
  if (r.kind === "programs") return Number.MAX_SAFE_INTEGER - 1;
  return r.item.start ?? Number.MAX_SAFE_INTEGER;
}

/** The three days: each with its count and up to six lines, best first by the
 *  site's order, shown by time. The best four are not repeated as lines. */
export function daysFor(weekend: Weekend, pickIds: Set<string>, siteUrl: string): EditionDay[] {
  return weekend.days.map((d) => {
    const seeAll = `${siteUrl}/weekend#${d.name.toLowerCase()}`;
    const rows = d.rows
      .filter((r) => r.kind !== "card" || !pickIds.has(r.item.id))
      .slice(0, DAY_ROWS_MAX)
      .sort((a, b) => rowStart(a) - rowStart(b))
      .map((r) => rowOf(r, siteUrl, seeAll));
    return { key: d.key, name: d.name, heading: d.heading, count: d.count, rows, seeAll };
  });
}

export interface ContentInput {
  editionDate: string;
  weekend: Weekend;
  lead: EditionPick;
  others: EditionPick[];
  siteUrl: string;
  chosenBy: EditionContent["chosenBy"];
  builtAt: number;
}

export function buildContent(input: ContentInput): EditionContent {
  const { weekend, lead, others, siteUrl } = input;
  const quiet = weekend.count < MIN_EVENTS;
  const ids = new Set([lead.id, ...others.map((p) => p.id)]);
  const days = daysFor(weekend, ids, siteUrl);
  return {
    version: 1,
    editionDate: input.editionDate,
    windowDays: weekend.windowDays,
    count: weekend.count,
    quiet,
    subject: subjectFor(lead, weekend.count),
    preheader: preheaderFor(days),
    countLine: countLineFor(weekend.count, quiet),
    lead,
    others,
    days,
    links: {
      weekend: `${siteUrl}/weekend`,
      edition: `${siteUrl}/edition/${input.editionDate}`,
      subscribe: `${siteUrl}/weekend#subscribe`,
    },
    chosenBy: input.chosenBy,
    builtAt: new Date(input.builtAt).toISOString(),
  };
}

/** The same edition with what has already started left out (the sample page).
 *  Null when the lead and every other pick are over. */
export function futureOnly(c: EditionContent, nowMs: number): EditionContent | null {
  const ahead = (start: number | null) => start == null || start > nowMs;
  const picks = [c.lead, ...c.others].filter((p) => ahead(p.start));
  if (!picks.length) return null;
  return {
    ...c,
    lead: picks[0],
    others: picks.slice(1),
    days: c.days.map((d) => ({ ...d, rows: d.rows.filter((r) => ahead(r.start)) })),
  };
}
