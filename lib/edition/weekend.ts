// lib/edition/weekend.ts
//
// Rebuild Wave 5 (E1, E9 A). The weekend, as the Thursday email and the
// /weekend page both list it: Friday, Saturday and Sunday, each with its count
// and its rows. One function, so the page and the email can never disagree.
//
// It is the home page's "This weekend" list (lib/home/feed.ts buildHorizon,
// the same horizon rule: Friday from 5 PM, then Saturday and Sunday), split by
// day. A weekly regular sits under the first weekend day it runs; one with no
// weekend day stated is left out. Library and class programs fold into one row
// per day, as on the site. Pure apart from the inputs: the caller passes the
// moment the list is "as of" (the send time, or now if later).

import type { Thing } from "@/lib/things";
import type { VenueIndex } from "@/lib/venueResolve";
import { sbDay } from "@/lib/explore";
import { buildHorizon, type FeedItem } from "@/lib/home/feed";
import { countRows, isOverAt, toRows, type Row } from "@/lib/home/view";

const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export interface WeekendDay {
  /** YYYY-MM-DD */
  key: string;
  /** "Saturday" */
  name: string;
  /** "Saturday, Dec 12" */
  heading: string;
  count: number;
  rows: Row[];
}

export interface Weekend {
  windowDays: string[];
  days: WeekendDay[];
  count: number;
  /** Every card in the weekend, in list order (no program folding). */
  items: FeedItem[];
}

/** Weekday (0 Sunday) of a YYYY-MM-DD key. */
export function weekdayOfKey(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
}

/** "Saturday, Dec 12" */
export function dayHeadingOf(key: string): string {
  const [, m, d] = key.split("-").map(Number);
  return `${DAY_NAME[weekdayOfKey(key)]}, ${MONTH[m - 1]} ${d}`;
}

/** The three days a Thursday edition covers: the Friday, Saturday and Sunday
 *  after its date. */
export function windowDaysFor(editionDateKey: string): string[] {
  const [y, m, d] = editionDateKey.split("-").map(Number);
  const base = Date.UTC(y, m - 1, d, 12);
  return [1, 2, 3].map((i) => sbDay(base + i * 86_400_000));
}

/** Which weekdays a weekly regular runs on. */
function weekdaysOf(t: Thing | undefined): number[] {
  if (!t) return [];
  const hh = t.type === "happyhour" ? t.happyHours.map((w) => w.day_of_week) : [];
  return [...hh, ...t.recurring.map((r) => r.day_of_week)].filter((d) => d >= 0 && d <= 6);
}

export function buildWeekend(
  things: Thing[],
  venues: VenueIndex,
  windowDays: string[],
  asOfMs: number,
): Weekend {
  const byId = new Map(things.map((t) => [t.id, t]));
  const first = windowDays[0];
  const last = windowDays[windowDays.length - 1];
  const buckets = new Map<string, FeedItem[]>(windowDays.map((d) => [d, []]));
  const items: FeedItem[] = [];
  for (const it of buildHorizon(things, "weekend", asOfMs, venues)) {
    if (isOverAt(it, asOfMs)) continue;
    let day: string | null = null;
    if (it.regular) {
      const dows = weekdaysOf(byId.get(it.id));
      day = windowDays.find((d) => dows.includes(weekdayOfKey(d))) ?? null;
    } else if (it.day) {
      day = it.day < first ? first : it.day;
      if (day > last) day = null;
    }
    if (!day) continue;
    buckets.get(day)!.push(it);
    items.push(it);
  }
  const days: WeekendDay[] = windowDays.map((key) => {
    const rows = toRows(buckets.get(key)!);
    return { key, name: DAY_NAME[weekdayOfKey(key)], heading: dayHeadingOf(key), count: countRows(rows), rows };
  });
  return { windowDays, days, count: days.reduce((n, d) => n + d.count, 0), items };
}
