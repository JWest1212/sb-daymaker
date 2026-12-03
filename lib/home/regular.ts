// lib/home/regular.ts
//
// Rebuild Wave 3 (V9, X13). The weekly regulars: recurring events and happy
// hours. Their card line in the plain voice ("Every Wednesday · 6:35 PM"), and
// on Today, tonight's own start and end, so a regular that is over drops off
// the list and one that is on can show as live, like any dated event.

import type { Thing } from "@/lib/things";
import { sbDay, sbDayOfWeek } from "@/lib/explore";

const DAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const NTH = ["", "First", "Second", "Third", "Fourth", "Last"];

interface Window {
  day: number;
  start: string | null;
  end: string | null;
  nth: number | null;
}

function windows(t: Pick<Thing, "type" | "recurring" | "happyHours">): Window[] {
  const hh = t.type === "happyhour" ? t.happyHours.map((w) => ({ day: w.day_of_week, start: w.starts_local, end: w.ends_local, nth: null })) : [];
  const rec = t.recurring.map((r) => ({
    day: r.day_of_week,
    start: r.start_time,
    end: r.end_time,
    nth: r.frequency === "monthly" && r.nth_dow ? r.nth_dow : null,
  }));
  return [...hh, ...rec].filter((w) => w.day >= 0 && w.day <= 6);
}

/** "18:35:00" to "6:35 PM"; "17:00" to "5 PM". */
export function clock12(hhmm: string | null): string | null {
  const m = (hhmm ?? "").match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = m[2];
  const period = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return min === "00" ? `${h12} ${period}` : `${h12}:${min} ${period}`;
}

/** The card's when line for a weekly regular, or "" when nothing is stated. */
export function regularWhen(t: Pick<Thing, "type" | "recurring" | "happyHours">): string {
  const ws = windows(t);
  if (ws.length === 0) return "";
  const days = [...new Set(ws.map((w) => w.day))].sort((a, b) => a - b);
  let dayText: string;
  const nth = ws.length === 1 ? ws[0].nth : null;
  if (days.length === 7) dayText = "Daily";
  else if (days.length === 5 && days.join() === "1,2,3,4,5") dayText = "Weekdays";
  else if (days.length === 1) dayText = nth && NTH[nth] ? `${NTH[nth]} ${DAY_LONG[days[0]]} of the month` : `Every ${DAY_LONG[days[0]]}`;
  else dayText = days.map((d) => DAY_SHORT[d]).join(", ");
  // One time when every window agrees; otherwise the day line alone.
  const starts = [...new Set(ws.map((w) => w.start).filter(Boolean))];
  const ends = [...new Set(ws.map((w) => w.end).filter(Boolean))];
  let time = "";
  if (starts.length === 1) {
    const s = clock12(starts[0]);
    const e = ends.length === 1 ? clock12(ends[0]) : null;
    time = s ? (e ? `${s} to ${e}` : s) : "";
  }
  return time ? `${dayText} · ${time}` : dayText;
}

const PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

/** A Santa Barbara wall-clock time on a given SB day, as an instant. */
export function sbWallToMs(dayKey: string, hhmm: string): number | null {
  const d = dayKey.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const t = hhmm.match(/^(\d{1,2}):(\d{2})/);
  if (!d || !t) return null;
  const guess = Date.UTC(Number(d[1]), Number(d[2]) - 1, Number(d[3]), Number(t[1]), Number(t[2]));
  // How far the zone's wall clock is from UTC at that moment, then correct.
  const p = Object.fromEntries(PARTS.formatToParts(guess).map((x) => [x.type, x.value]));
  const wall = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), Number(p.hour), Number(p.minute));
  return guess - (wall - guess);
}

/** Today's start and end for a regular that runs today at a stated time. */
export function regularToday(
  t: Pick<Thing, "type" | "recurring" | "happyHours">,
  nowMs: number,
): { start: number; end: number | null } | null {
  const dow = sbDayOfWeek(nowMs);
  const w = windows(t).find((x) => x.day === dow && x.start);
  if (!w?.start) return null;
  const day = sbDay(nowMs);
  const start = sbWallToMs(day, w.start);
  if (start == null) return null;
  let end = w.end ? sbWallToMs(day, w.end) : null;
  if (end != null && end <= start) end += 86_400_000; // runs past midnight
  return { start, end };
}
