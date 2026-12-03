// lib/home/view.ts
//
// Rebuild Wave 3, task 4. How a tab's cards are grouped and counted. Pure, and
// shared by the server (first paint) and the browser (which redoes it with its
// own clock, filters and last-visit date after it loads), so the two never
// disagree about what a heading says.
//
//   Happening now (V8)  First, when anything is on: started, not over, with a
//                       stated end ("Live · until 9 PM"), or started in the last
//                       90 minutes with no end given ("Live · started 7 PM").
//   New since your last visit (X11)
//                       Next, when this device has a last visit and anything in
//                       the list was added after it. At most 8 cards; any more
//                       keep their place in the list and carry the "New" tag.
//   Tonight (X13)       From 3 PM the Today tab is titled "Tonight" and lists
//                       what has not begun; anything that already began (and is
//                       not live) folds into "Earlier today".
//   Days                This weekend and This month list one section per day.
//   Every week          Weekly regulars close the list.
//
// THE COUNT. A tab's count is the number of things in its list: each card is
// one, a folded "library and class programs" row is as many as it holds, and
// a series card ("Every Sunday, 4 dates") is one. "Earlier today" is not
// counted: it is what is over or under way, not what is ahead. countOf() is the
// one function both the tab and the heading read, so they cannot disagree.

import type { FeedItem } from "./feed";
import type { CategoryKey } from "./categories";
import type { AreaKey } from "@/lib/areas";
import { MIN_PROGRAMS_TO_COLLAPSE, programsLabel } from "@/lib/programs";

export type Row =
  | { kind: "card"; item: FeedItem }
  | { kind: "programs"; key: string; label: string; items: FeedItem[] };

export interface Section {
  key: string;
  /** The heading; null for the untitled main list. */
  heading: string | null;
  /** "live" draws the slow live dot. */
  tone?: "live" | "new";
  rows: Row[];
}

export interface TabView {
  /** "Today", "Tonight", "This weekend", "This month". */
  title: string;
  sections: Section[];
  /** Today after 3 PM only; not counted. */
  earlier: Row[];
  count: number;
  /** Ids added since the last visit (the "New" tag). */
  fresh: Set<string>;
}

export interface Filter {
  area: AreaKey | null;
  cat: CategoryKey | null;
}

const HOUR = 3_600_000;
/** An event with no stated end still reads as live this long after it starts. */
const LIVE_WITHOUT_END_MS = 1.5 * HOUR;
/** Assumed length, matching lib/poolFilter.ts, for "is it over yet". */
const ASSUMED_MS = 4 * HOUR;
/** From this SB hour the Today tab is "Tonight" (X13). */
export const TONIGHT_FROM_HOUR = 15;
/** The most cards the "New since your last visit" group holds. */
export const NEW_GROUP_MAX = 8;

const SB_HOUR = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  hour: "numeric",
  hourCycle: "h23",
});
const DAY_LONG = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
  month: "short",
  day: "numeric",
});

export function sbHourOf(nowMs: number): number {
  return Number(SB_HOUR.format(nowMs)) % 24;
}

export function matches(item: FeedItem, f: Filter): boolean {
  if (f.area && item.area !== f.area) return false;
  if (f.cat && !item.cats.includes(f.cat)) return false;
  return true;
}

export function isOverAt(item: FeedItem, nowMs: number): boolean {
  if (item.start == null || item.allDay) return false;
  return (item.end ?? item.start + ASSUMED_MS) < nowMs;
}

export function isLive(item: FeedItem, nowMs: number): boolean {
  if (item.start == null || item.allDay) return false;
  if (item.start > nowMs) return false;
  if (item.end != null) return item.end > nowMs;
  return nowMs - item.start < LIVE_WITHOUT_END_MS;
}

/** Fold each day's programs into one row (Rebuild Wave 2, D4), keeping order. */
export function toRows(items: FeedItem[]): Row[] {
  const byDay = new Map<string, FeedItem[]>();
  for (const it of items) {
    if (!it.program || !it.day) continue;
    (byDay.get(it.day) ?? byDay.set(it.day, []).get(it.day)!).push(it);
  }
  const rows: Row[] = [];
  const placed = new Set<string>();
  for (const it of items) {
    const group = it.program && it.day ? byDay.get(it.day) : undefined;
    if (group && group.length >= MIN_PROGRAMS_TO_COLLAPSE) {
      if (placed.has(it.day!)) continue;
      placed.add(it.day!);
      rows.push({ kind: "programs", key: `programs-${it.day}`, label: programsLabel(group.length), items: group });
    } else {
      rows.push({ kind: "card", item: it });
    }
  }
  return rows;
}

export function countRows(rows: Row[]): number {
  return rows.reduce((n, r) => n + (r.kind === "card" ? 1 : r.items.length), 0);
}

export function countOf(view: Pick<TabView, "sections">): number {
  return view.sections.reduce((n, s) => n + countRows(s.rows), 0);
}

/** "Friday, Dec 4" for a YYYY-MM-DD key. */
export function dayHeading(dayKey: string): string {
  const [y, m, d] = dayKey.split("-").map(Number);
  return DAY_LONG.format(Date.UTC(y, m - 1, d)).replace(/^(\w+) /, "$1, ");
}

/** "Tonight · 14 things happening" (V9). */
export function headline(title: string, count: number): string {
  return `${title} · ${count} ${count === 1 ? "thing" : "things"} happening`;
}

interface BuildOpts {
  nowMs: number;
  filter: Filter;
  /** This device's previous visit (ms), or null on a first visit or the server. */
  lastVisit: number | null;
}

/** Split off the live group and the "new" group; the rest stays in order. */
function leadGroups(items: FeedItem[], opts: BuildOpts, withLive: boolean) {
  const live = withLive ? items.filter((i) => isLive(i, opts.nowMs)) : [];
  const liveIds = new Set(live.map((i) => i.id));
  const newOnes =
    opts.lastVisit == null
      ? []
      : items.filter((i) => !liveIds.has(i.id) && i.added != null && i.added > opts.lastVisit!);
  const fresh = new Set(newOnes.map((i) => i.id));
  const grouped = new Set(newOnes.slice(0, NEW_GROUP_MAX).map((i) => i.id));
  const sections: Section[] = [];
  if (live.length) sections.push({ key: "live", heading: "Happening now", tone: "live", rows: live.map((item) => ({ kind: "card", item })) });
  if (grouped.size) {
    sections.push({
      key: "new",
      heading: "New since your last visit",
      tone: "new",
      rows: newOnes.filter((i) => grouped.has(i.id)).map((item) => ({ kind: "card", item })),
    });
  }
  const rest = items.filter((i) => !liveIds.has(i.id) && !grouped.has(i.id));
  return { sections, rest, fresh };
}

export function todayView(all: FeedItem[], opts: BuildOpts): TabView {
  const items = all.filter((i) => matches(i, opts.filter) && !isOverAt(i, opts.nowMs));
  const tonight = sbHourOf(opts.nowMs) >= TONIGHT_FROM_HOUR;
  const { sections, rest, fresh } = leadGroups(items, opts, true);
  const dated = rest.filter((i) => !i.regular);
  const regulars = rest.filter((i) => i.regular);
  const begun = (i: FeedItem) => i.start != null && !i.allDay && i.start <= opts.nowMs;
  const ahead = tonight ? dated.filter((i) => !begun(i)) : dated;
  const earlierItems = tonight ? dated.filter(begun) : [];
  if (ahead.length) sections.push({ key: "main", heading: null, rows: toRows(ahead) });
  if (regulars.length) sections.push({ key: "regulars", heading: "Every week", rows: toRows(regulars) });
  const view = { title: tonight ? "Tonight" : "Today", sections, earlier: toRows(earlierItems), fresh };
  return { ...view, count: countOf(view) };
}

/** This weekend and This month: one section per day, then the regulars. */
export function daysView(all: FeedItem[], title: string, firstDay: string, opts: BuildOpts): TabView {
  const items = all.filter((i) => matches(i, opts.filter) && !isOverAt(i, opts.nowMs));
  const { sections, rest, fresh } = leadGroups(items, opts, false);
  const byDay = new Map<string, FeedItem[]>();
  const regulars: FeedItem[] = [];
  for (const it of rest) {
    if (it.regular || !it.day) {
      regulars.push(it);
      continue;
    }
    // A multi-day run that began earlier sits under the first day shown.
    const day = it.day < firstDay ? firstDay : it.day;
    (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(it);
  }
  for (const day of [...byDay.keys()].sort()) {
    sections.push({ key: day, heading: dayHeading(day), rows: toRows(byDay.get(day)!) });
  }
  if (regulars.length) sections.push({ key: "regulars", heading: "Every week", rows: toRows(regulars) });
  const view = { title, sections, earlier: [] as Row[], fresh };
  return { ...view, count: countOf(view) };
}

/** Which chips have anything in this list (a chip with nothing is hidden). */
export function catsPresent(items: FeedItem[], area: AreaKey | null): Set<CategoryKey> {
  const out = new Set<CategoryKey>();
  for (const i of items) if (!area || i.area === area) for (const c of i.cats) out.add(c);
  return out;
}

export { programsLabel };
