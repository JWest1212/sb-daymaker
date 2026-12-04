// lib/edition/window.ts
//
// Rebuild Wave 5, task 1 (E2). When the one edition happens.
//
// One edition a week, dated the Thursday it is sent, covering the Friday,
// Saturday and Sunday after it (lib/edition/weekend.ts windowDaysFor). It is
// drafted on Wednesday (the GitHub schedule, finishing by 17:00 Pacific) and
// sent Thursday at 07:00 Pacific (Vercel Cron). The Sunday edition is retired.
//
// Pure: callers pass the clock, so the tests and both runtimes agree. No
// `@/` alias imports, so the nightly worker loads it the same way.

import { sbDay, sbDayOfWeek } from "../explore";

/** The send hour, Pacific time. */
export const SEND_HOUR_PACIFIC = 7;

const PACIFIC = "America/Los_Angeles";
const OFFSET_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: PACIFIC,
  timeZoneName: "shortOffset",
});

/** Minutes Pacific time is behind UTC at a moment (480 in winter, 420 in summer). */
function pacificOffsetMinutes(ms: number): number {
  const part = OFFSET_FMT.formatToParts(ms).find((p) => p.type === "timeZoneName")?.value ?? "GMT-8";
  const m = part.match(/GMT([+-])(\d{1,2})(?::(\d{2}))?/);
  if (!m) return 480;
  const mins = Number(m[2]) * 60 + Number(m[3] ?? 0);
  return m[1] === "-" ? mins : -mins;
}

/** The moment an edition dated `editionDateKey` is due: 07:00 Pacific that day. */
export function sendAtFor(editionDateKey: string): number {
  const [y, m, d] = editionDateKey.split("-").map(Number);
  const naive = Date.UTC(y, m - 1, d, SEND_HOUR_PACIFIC);
  return naive + pacificOffsetMinutes(naive + 8 * 3_600_000) * 60_000;
}

/** Has an edition's send time passed? Approving a held edition after its time
 *  sends it at once (the cockpit), since the cron only sends today's. */
export function scheduledSendPassed(editionDateKey: string, now: number = Date.now()): boolean {
  return now >= sendAtFor(editionDateKey);
}

/** The Thursday edition a Wednesday draft is for: tomorrow, when today is
 *  Wednesday in Santa Barbara; otherwise null (the drafter does nothing). */
export function draftTargetFor(nowMs: number): string | null {
  if (sbDayOfWeek(nowMs) !== 3) return null;
  const [y, m, d] = sbDay(nowMs).split("-").map(Number);
  return sbDay(Date.UTC(y, m - 1, d + 1, 12));
}

/** The next Thursday on or after the day of `nowMs` whose send time has not
 *  passed, as YYYY-MM-DD: when the next edition arrives. */
export function nextEditionDate(nowMs: number): string {
  const [y, m, d] = sbDay(nowMs).split("-").map(Number);
  for (let i = 0; i < 8; i++) {
    const key = sbDay(Date.UTC(y, m - 1, d + i, 12));
    if (sbDayOfWeek(Date.UTC(y, m - 1, d + i, 20)) === 4 && sendAtFor(key) > nowMs) return key;
  }
  return sbDay(Date.UTC(y, m - 1, d + 7, 12));
}

/** True when a YYYY-MM-DD key is a Thursday. */
export function isThursday(key: string): boolean {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay() === 4;
}
