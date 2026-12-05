import type { Thing } from "./things";
import { areaForThing, type AreaKey } from "./areas";
import type { OccasionKey } from "./occasions";
import type { Zone } from "./zones";
import type { ActivityKey } from "./activities";
import { sbHour } from "./format/daypart";
import { hasEnded } from "./poolFilter";
import { coversSbDay } from "./format/eventTime";
import { rankScore } from "./quality/rank";

// Elevation v1 · Gate 3 · G3.3, "This weekend" is a first-class horizon alongside
// Today / Week / Month. Fri 5pm to Sun 11:59pm SB (or from now, if it's already
// the weekend).
/** R1 W6.2 (D7). The locked six, in the order they are shown. "tomorrow" and
 *  "next_weekend" are new; the other four keep their existing keys so saved and
 *  shared URLs keep working. */
export type Horizon = "today" | "tomorrow" | "weekend" | "next_weekend" | "week" | "month";

/** The WHEN row's order, locked by D7. */
export const HORIZONS: Horizon[] = ["today", "tomorrow", "weekend", "next_weekend", "week", "month"];

// SB is always America/Los_Angeles; en-CA gives YYYY-MM-DD without extra config.
const SB_DATE_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** The SB (America/Los_Angeles) calendar day for an instant, as "YYYY-MM-DD".
 *  The single source of truth for day-keying, reused by the coverage math so
 *  cockpit occurrence counts and the public feed can never disagree. */
export function sbDay(ms: number): string {
  return SB_DATE_FMT.format(ms);
}

/** Today's SB-local weekday as 0=Sun … 6=Sat (schema convention). Derived from
 *  the SB calendar date, NOT the browser's local `getDay()`, so a late-night
 *  user in another timezone still sees SB's day. Reuses `sbDay` (single source
 *  of truth) and reads the weekday off a UTC-anchored date to dodge DST drift,
 *  mirroring lib/occurrences.ts. */
export function sbDayOfWeek(now: number = Date.now()): number {
  const [y, m, d] = sbDay(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Does a Tier-2 (recurring / happy-hour) thing land on today's SB weekday?
 *  A thing with NO schedule rows passes (we can't prove it's off-day, don't
 *  invent one). biweekly/monthly frequency is a deliberate approximation: a
 *  "1st Thursday" item shows on every Thursday. We do NOT expand occurrences
 *  here (that math is approximate too, and the feed must stay cheap +
 *  deterministic), same feed-vs-coverage divergence lib/occurrences.ts notes. */
function tier2OccursToday(thing: Thing, now: number): boolean {
  const dow = sbDayOfWeek(now);
  const scheduleDows = [
    // Happy-hour windows only apply to happyhour things (empty otherwise).
    ...(thing.type === "happyhour" ? thing.happyHours.map((w) => w.day_of_week) : []),
    ...thing.recurring.map((s) => s.day_of_week),
  ];
  if (scheduleDows.length === 0) return true;
  return scheduleDows.includes(dow);
}

/** Happenings-first order: Tier 1 (dated) → 2 (recurring/HH) → 3 (evergreen).
 *
 *  Rebuild Wave 2, task 8 (D4): one quality score orders every list. The score is
 *  lib/quality/rank.ts rankScore(): the nightly things.quality_score plus the
 *  founder's editorial_weight as a small override on top (a row with no stored
 *  score sits at the middle, 0.5, so an unscored pool orders exactly as before).
 *
 *  TRUST RULE (schema §A7, wave §0.3): this reads tier, starts_at, quality_score
 *  and editorial_weight only. The sort key must NEVER read `is_featured` or
 *  `sponsor_id`, paid placement can never buy rank here. (A regression test in
 *  explore.test.ts sorts a fixture with those fields set adversarially and asserts
 *  the order is unchanged; keep it green.)
 *
 *  Per-tier deterministic key (no AI, no randomness):
 *   • Tier-1: the SB day of starts_at ascending (a list by time stays in day
 *     order), then inside a day: `editorial_weight < 0` sinks to the bottom of the
 *     day (downweighted, never hidden), score descending, starts_at ascending,
 *     stable input order.
 *   • Tier-2/3: `editorial_weight < 0` sinks to the bottom of the tier, then
 *     score descending, then stable input order. */
export function cascade(things: Thing[]): Thing[] {
  return things
    .map((t, i) => ({
      t,
      i,
      day: t.happening_tier === 1 && t.starts_at ? dayKeyOf(t.starts_at) : "",
      score: rankScore(t),
    }))
    .sort((a, b) => {
      if (a.t.happening_tier !== b.t.happening_tier) return a.t.happening_tier - b.t.happening_tier;
      if (a.t.happening_tier === 1 && a.day !== b.day) {
        // An undated Tier-1 row (no start) sorts after every dated one.
        if (!a.day) return 1;
        if (!b.day) return -1;
        return a.day.localeCompare(b.day);
      }

      // Rebuild Wave 7 (C6): Jim's pinned lead sits first in its day.
      if (!!a.t.pinned_lead !== !!b.t.pinned_lead) return a.t.pinned_lead ? -1 : 1;

      // Negatives sink within their day (Tier-1) or tier section (Tier-2/3).
      const aNeg = a.t.editorial_weight < 0;
      const bNeg = b.t.editorial_weight < 0;
      if (aNeg !== bNeg) return aNeg ? 1 : -1;

      if (a.score !== b.score) return b.score - a.score;

      if (a.t.happening_tier === 1 && a.t.starts_at && b.t.starts_at && a.t.starts_at !== b.t.starts_at)
        return a.t.starts_at.localeCompare(b.t.starts_at);

      return a.i - b.i; // stable input order
    })
    .map(({ t }) => t);
}

/** The SB calendar day of an ISO instant, "YYYY-MM-DD" ("" when unparseable). */
function dayKeyOf(iso: string): string {
  const ms = new Date(iso).getTime();
  return Number.isNaN(ms) ? "" : sbDay(ms);
}

/** Rebuild Wave 2, task 8. A dated list in time order across days and score
 *  order inside a day: what Month uses in place of plain soonest-first. Undated
 *  rows go last, in input order. */
export function byDayThenScore<T extends Thing>(items: T[]): T[] {
  return items
    .map((t, i) => ({ t, i, day: t.starts_at ? dayKeyOf(t.starts_at) : "", score: rankScore(t) }))
    .sort((a, b) => {
      if (a.day !== b.day) {
        if (!a.day) return 1;
        if (!b.day) return -1;
        return a.day.localeCompare(b.day);
      }
      if (!!a.t.pinned_lead !== !!b.t.pinned_lead) return a.t.pinned_lead ? -1 : 1;
      const aNeg = a.t.editorial_weight < 0;
      const bNeg = b.t.editorial_weight < 0;
      if (aNeg !== bNeg) return aNeg ? 1 : -1;
      if (a.score !== b.score) return b.score - a.score;
      if (a.t.starts_at && b.t.starts_at && a.t.starts_at !== b.t.starts_at) return a.t.starts_at.localeCompare(b.t.starts_at);
      return a.i - b.i;
    })
    .map(({ t }) => t);
}

/** The SB day a feed row belongs to, for folding a day's programs into one row
 *  (lib/programs.ts collapsePrograms). Undated rows never fold. */
export function feedDayOf(t: Pick<Thing, "starts_at">): string | null {
  return t.starts_at ? dayKeyOf(t.starts_at) || null : null;
}

/** W2.1a, the auto-hero pick, shared verbatim by BOTH the public ExploreClient hero
 *  memo and heroServer.ts's projected "Auto" rail so the two can never diverge. Pure,
 *  deterministic, sponsor-blind (reads only tier / starts_at / editorial_weight /
 *  quality_score).
 *
 *  Rule: among Tier-1 items occurring TODAY (their SB starts_at day === sbTodayKey)
 *  with `editorial_weight > 0`, pick the highest rank score (Wave 2: the quality
 *  score plus the weight); ties break to the soonest starts_at. The fallback chain
 *  below (R1 W2.4) uses the same rank score.
 *  `ordered` must already be cascade()-sorted. */
/** R1 W2.4. How far past its start a dated event can still be the day's pick.
 *  A show that began two hours ago is not a recommendation for tonight. */
export const PICK_GRACE_MINUTES = 30;

/** R1 W2.4. The placeholder the geocoder writes when it knows only the city. */
const PLACEHOLDER_ADDRESS = "Santa Barbara, Santa Barbara, CA";

/**
 * R1 W2.4. Is this row fit to be the day's pick right now?
 *
 * `hero_eligible` carries the slow-moving editorial judgement, stored on the
 * row. The rest is the time-sensitive
 * part, which only the request knows: has it already started, and can a visitor
 * find it. Civic rows never reach here because the pool excludes them, but the
 * check is repeated rather than assumed, because this is the front page.
 */
export function isPickable(t: Thing, nowMs: number): boolean {
  if (!t.hero_eligible) return false;
  if (t.is_civic) return false;
  const address = t.address?.trim() ?? "";
  if (!address || address === PLACEHOLDER_ADDRESS) return false;
  if (t.starts_at != null) {
    const startMs = new Date(t.starts_at).getTime();
    if (Number.isNaN(startMs)) return false;
    // Rebuild Wave 2 (D2). An all-day row's midnight start is not a real start,
    // so it stays pickable until its last day is over.
    if (t.all_day) return !hasEnded({ starts_at: t.starts_at, ends_at: t.ends_at ?? null }, nowMs);
    if (startMs < nowMs - PICK_GRACE_MINUTES * 60_000) return false;
  }
  return true;
}

/**
 * The day's pick, sponsor-blind.
 *
 * R1 W2.4. The old version ended `return ordered[0] ?? null`, a bare fallback
 * that checked no category, no eligibility, no address and no start time. That
 * one line is why a municipal design-review hearing was the site's editorial
 * recommendation for the day (TP-A8-06, TP-A8-07). The fallback chain is now
 * explicit, and every link in it is eligibility-checked:
 *
 *   1. an eligible, boosted, not-yet-started Tier 1 happening today
 *   2. any other eligible Tier 1 happening today
 *   3. an eligible Tier 2 (recurring) occurring today
 *   4. the caller's evergreen rotation, then the static card
 *
 * Returning null is a real answer, and the caller's parachute
 * (pickEvergreenFallback, then the static Courthouse card) handles it. That is
 * better than putting something unfit on the front page.
 */
export function pickAutoHero(ordered: Thing[], sbTodayKey: string, nowMs: number = Date.now()): Thing | null {
  const pickable = ordered.filter((t) => isPickable(t, nowMs));
  const today = (t: Thing) =>
    t.starts_at != null &&
    (t.all_day ? coversSbDay(t, sbTodayKey) : sbDay(new Date(t.starts_at).getTime()) === sbTodayKey);

  const tier1Today = pickable.filter((t) => t.happening_tier === 1 && today(t));

  // 1. Founder-boosted, soonest first on a tie. Editorial curation is allowed
  //    (editorial_weight); sponsor status is never read (schema §A7).
  const boosted = tier1Today.filter((t) => t.editorial_weight > 0);
  if (boosted.length > 0) return bestOf(boosted);

  // 2. Any eligible dated thing happening today.
  if (tier1Today.length > 0) return bestOf(tier1Today);

  // 3. An eligible recurring session occurring today.
  const tier2Today = pickable.filter((t) => t.happening_tier === 2 && today(t));
  if (tier2Today.length > 0) return bestOf(tier2Today);

  return null;
}

/** Highest rank score (the quality score plus the founder's editorial weight,
 *  lib/quality/rank.ts), then soonest start. Rebuild Wave 2, task 8. */
function bestOf(rows: Thing[]): Thing {
  return rows.reduce((best, t) => {
    const ts = rankScore(t);
    const bs = rankScore(best);
    if (ts !== bs) return ts > bs ? t : best;
    return (t.starts_at ?? "") < (best.starts_at ?? "") ? t : best;
  });
}

/** The Fri/Sat/Sun SB date keys of the current (or upcoming) weekend. If today is
 *  already Sat/Sun, the window still ends this Sunday; UTC-anchored math dodges DST. */
export function weekendKeys(now: number): { fri: string; sat: string; sun: string } {
  const dow = sbDayOfWeek(now); // 0 = Sun … 6 = Sat
  const [y, m, d] = sbDay(now).split("-").map(Number);
  const todayUTC = Date.UTC(y, m - 1, d);
  const sunUTC = todayUTC + ((7 - dow) % 7) * 86_400_000;
  const friUTC = sunUTC - 2 * 86_400_000;
  const key = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { fri: key(friUTC), sat: key(friUTC + 86_400_000), sun: key(sunUTC) };
}

/** Does a recurring/happy-hour Tier-2 thing fire on a weekend day (Fri/Sat/Sun)?
 *  Mirrors tier2OccursToday but against the weekend day-set. Schedule-less passes
 *  (we can't prove it's off this weekend). */
function tier2OccursThisWeekend(thing: Thing): boolean {
  const dows = [
    ...(thing.type === "happyhour" ? thing.happyHours.map((w) => w.day_of_week) : []),
    ...thing.recurring.map((s) => s.day_of_week),
  ];
  if (dows.length === 0) return true;
  return dows.some((d) => d === 5 || d === 6 || d === 0); // Fri, Sat, Sun
}

/** Dated (Tier-1) events are bound by the horizon; ongoing items always pass.
 *  Date comparison uses the SB (Pacific) calendar day so yesterday's events
 *  don't bleed into today just because < 24 h has elapsed. */
export function withinHorizon(
  thing: Thing,
  horizon: Horizon,
  now: number = Date.now(),
): boolean {
  // W1.3a: on Today only, a recurring Tier-2 thing must actually occur today
  // (by SB weekday). Week/Month keep pass-all; Tier-3 is untouched everywhere.
  if (horizon === "today" && thing.happening_tier === 2) {
    return tier2OccursToday(thing, now);
  }
  // G3.3: on Weekend, a recurring Tier-2 must fire on a weekend day.
  if (horizon === "weekend" && thing.happening_tier === 2) {
    return tier2OccursThisWeekend(thing);
  }
  // R1 W6.2: Tomorrow is a single SB calendar day, so a recurring thing has to
  // actually fall on it, exactly as Today does.
  if (horizon === "tomorrow" && thing.happening_tier === 2) {
    return tier2OccursOnDay(thing, tomorrowKey(now));
  }
  if (horizon === "next_weekend" && thing.happening_tier === 2) {
    return tier2OccursThisWeekend(thing);
  }
  if (thing.happening_tier !== 1 || !thing.starts_at) return true;
  // Rebuild Wave 1 task 10 (R14). An event that has already ended (its stated
  // end, or its start plus the assumed four hours) is never in any horizon, so
  // the morning's yoga class does not sit in tonight's Today list as if it were
  // still on. The pool's one-day grace (lib/poolFilter.ts) only keeps it
  // reachable by link, where the detail page says it already happened.
  if (hasEnded({ starts_at: thing.starts_at, ends_at: thing.ends_at ?? null }, now)) return false;
  // Rebuild Wave 2 (D2). An all-day row is on every day of its range, so a
  // weekend festival that began Saturday is still in Sunday's Today list, and
  // its midnight start never reads as "already started".
  if (thing.all_day) {
    if (horizon === "today") return coversSbDay(thing, sbDay(now));
    if (horizon === "tomorrow") return coversSbDay(thing, tomorrowKey(now));
    if (horizon === "weekend" || horizon === "next_weekend") {
      const { fri, sat, sun } = horizon === "weekend" ? weekendKeys(now) : nextWeekendKeys(now);
      return [fri, sat, sun].some((k) => coversSbDay(thing, k));
    }
    const ahead = (new Date(thing.starts_at).getTime() - now) / 86_400_000;
    return horizon === "week" ? ahead < 7 : ahead < 31;
  }
  const start = new Date(thing.starts_at).getTime();
  const todayKey = sbDay(now);
  const startKey = sbDay(start);
  if (startKey < todayKey) return false; // already passed in SB time
  if (horizon === "today") return startKey === todayKey;
  if (horizon === "tomorrow") return startKey === tomorrowKey(now);
  // G3.3: Fri 5pm to Sun 11:59pm. Friday counts only from 5pm; Sat/Sun any time.
  if (horizon === "weekend") {
    const { fri, sat, sun } = weekendKeys(now);
    if (startKey === fri) return sbHour(thing.starts_at) >= 17;
    return startKey === sat || startKey === sun;
  }
  // R1 W6.2 (D7). The weekend after the coming one.
  if (horizon === "next_weekend") {
    const { fri, sat, sun } = nextWeekendKeys(now);
    if (startKey === fri) return sbHour(thing.starts_at) >= 17;
    return startKey === sat || startKey === sun;
  }
  const days = (start - now) / 86_400_000;
  if (horizon === "week") return days < 7;
  return days < 31;
}

/** The SB calendar day after today, as a YYYY-MM-DD key. */
export function tomorrowKey(now: number): string {
  const [y, m, d] = sbDay(now).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + 86_400_000).toISOString().slice(0, 10);
}

/** R1 W6.2. The weekend AFTER the one weekendKeys() returns. */
export function nextWeekendKeys(now: number): { fri: string; sat: string; sun: string } {
  const this_ = weekendKeys(now);
  const shift = (k: string) => new Date(Date.parse(`${k}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
  return { fri: shift(this_.fri), sat: shift(this_.sat), sun: shift(this_.sun) };
}

/** Does a recurring Tier-2 thing fire on one specific SB day? */
function tier2OccursOnDay(thing: Thing, dayKey: string): boolean {
  const dows = [
    ...(thing.type === "happyhour" ? thing.happyHours.map((w) => w.day_of_week) : []),
    ...thing.recurring.map((s) => s.day_of_week),
  ];
  if (dows.length === 0) return true; // no schedule: cannot prove it is off
  const dow = new Date(`${dayKey}T12:00:00Z`).getUTCDay();
  return dows.includes(dow);
}

/** Days elapsed since Jan 1 of that year for an SB "YYYY-MM-DD" key (0-based). */
function dayOfYear(sbDateKey: string): number {
  const [y, m, d] = sbDateKey.split("-").map(Number);
  return Math.floor((Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 86_400_000);
}

/** W1.3b Layer-1, the hero's evergreen parachute (constraint C5). When the
 *  filtered view is empty, deterministically pick a Tier-3 thing from the full
 *  published pool, rotated by the SB calendar date: same day → same pick,
 *  tomorrow → the next one. No AI, no randomness. Returns null when the pool has
 *  no Tier-3 things, the caller then renders the hardcoded Layer-2 card. */
export function pickEvergreenFallback(things: Thing[], sbDateKey: string): Thing | null {
  const candidates = things
    .filter((t) => t.happening_tier === 3)
    .sort((a, b) => a.id.localeCompare(b.id));
  if (candidates.length === 0) return null;
  return candidates[dayOfYear(sbDateKey) % candidates.length];
}

export function filterByLens(things: Thing[], tag: OccasionKey | null): Thing[] {
  if (!tag) return things;
  return things.filter((t) => t.tags.includes(tag));
}

/** Home Rework spec §11.4, the Activity door's filter, stacked with filterByLens.
 *  A thing with no activities (not yet enriched, or genuinely none) simply never
 *  matches a specific activity, same "no tag = no match" behavior as filterByLens. */
export function filterByActivity(things: Thing[], activity: ActivityKey | null): Thing[] {
  if (!activity) return things;
  return things.filter((t) => t.activities.includes(activity));
}

/** Stable sort that bubbles items in the chosen zone to the top. */
export function nearMeSort(things: Thing[], area: AreaKey | null): Thing[] {
  if (!area) return things;
  // R1 W4.3: resolved through the one area module, so Saved and Explore agree
  // about which area a thing is in. Still a SORT, not a filter: on a saved list
  // the visitor wants their whole list, ordered by what is closest.
  return things
    .map((t, i) => [t, i] as const)
    .sort((a, b) => {
      const na = areaForThing(a[0]) === area ? 0 : 1;
      const nb = areaForThing(b[0]) === area ? 0 : 1;
      return na - nb || a[1] - b[1];
    })
    .map((x) => x[0]);
}

/** R1 W4.3. How many of `things` are in `area`, for the Near Me button's
 *  "Funk Zone, 3 of 7". Saying how many matched is the difference between a
 *  sort that looks broken on a short list and one that explains itself. */
export function areaMatchCount(things: Thing[], area: AreaKey | null): number {
  if (!area) return things.length;
  return things.filter((t) => areaForThing(t) === area).length;
}

export const TIER_META: Record<number, { key: string; title: string }> = {
  1: { key: "t1", title: "Happening soon" },
  2: { key: "t2", title: "On the regular" },
  3: { key: "t3", title: "Always worth it" },
};

// ---------------------------------------------------------------------------
// Lead-breakout helpers (Phase 16, Explore horizon lead breakout)
// These do NOT modify cascade / withinHorizon / filterByLens.
// ---------------------------------------------------------------------------

export const SB_TZ = "America/Los_Angeles";

const SB_SHORT_DATE = new Intl.DateTimeFormat("en-US", {
  timeZone: SB_TZ,
  month: "short",
  day: "numeric",
});

/** Sort Tier-1 dated items by starts_at ascending (soonest first).
 *  Items without starts_at are placed last. */
export function byDateAsc(items: Thing[]): Thing[] {
  return [...items].sort((a, b) => {
    if (!a.starts_at && !b.starts_at) return 0;
    if (!a.starts_at) return 1;
    if (!b.starts_at) return -1;
    return a.starts_at.localeCompare(b.starts_at);
  });
}

/** Format a date range for the rock tile "when" pill.
 *  Single-day or null ends_at → "Jul 4". Multi-day → "Jul 17-18". */
export function formatWhen(
  starts_at: string | null,
  ends_at: string | null
): string {
  if (!starts_at) return "";
  const start = new Date(starts_at);
  const startLabel = SB_SHORT_DATE.format(start);
  if (!ends_at) return startLabel;
  const end = new Date(ends_at);
  if (sbDay(start.getTime()) === sbDay(end.getTime())) return startLabel;
  return `${startLabel}-${SB_SHORT_DATE.format(end)}`;
}

/** Group items by SB-local calendar day, days ascending, items in incoming order within each day. */
export function groupByDay(
  items: Thing[]
): Array<{ dayLabel: string; dateNum: number; items: Thing[] }> {
  const map = new Map<string, { dayLabel: string; dateNum: number; items: Thing[] }>();
  for (const t of items) {
    if (!t.starts_at) continue;
    const ms = new Date(t.starts_at).getTime();
    const key = sbDay(ms);
    if (!map.has(key)) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone: SB_TZ,
        weekday: "short",
        day: "numeric",
      }).formatToParts(new Date(ms));
      const value = (type: Intl.DateTimeFormatPartTypes) =>
        parts.find((p) => p.type === type)?.value ?? "";
      map.set(key, {
        dayLabel: value("weekday").toUpperCase(),
        dateNum: parseInt(value("day"), 10),
        items: [],
      });
    }
    map.get(key)!.items.push(t);
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);
}

const UTC_LONG_MONTH = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "long",
});

/** "5th" / "11th" / "22nd", the standard English ordinal exceptions are the
 *  11th to 13th (never "1st"/"2nd"/"3rd"). */
export function ordinal(day: number): string {
  if (day % 10 === 1 && day % 100 !== 11) return `${day}st`;
  if (day % 10 === 2 && day % 100 !== 12) return `${day}nd`;
  if (day % 10 === 3 && day % 100 !== 13) return `${day}rd`;
  return `${day}th`;
}

/** "July 5th through 11th" / "June 28th through July 4th" from UTC-anchored
 *  week bounds (see groupByWeek, these are synthetic calendar-math
 *  timestamps, not real instants, so they're formatted in UTC rather than
 *  SB_TZ). The month name repeats only when the week crosses a month. */
function formatWeekLabel(startMs: number, endMs: number): string {
  const start = new Date(startMs);
  const end = new Date(endMs);
  const startLabel = `${UTC_LONG_MONTH.format(start)} ${ordinal(start.getUTCDate())}`;
  const endLabel =
    start.getUTCMonth() === end.getUTCMonth()
      ? ordinal(end.getUTCDate())
      : `${UTC_LONG_MONTH.format(end)} ${ordinal(end.getUTCDate())}`;
  return `${startLabel} through ${endLabel}`;
}

/** Group items by SB-local calendar week (Sun to Sat), weeks ascending. Week bounds
 *  are computed via UTC-anchored date math off the SB day key (same DST-safe
 *  technique as dayOfYear above) so a late-night browser timezone can't shift
 *  the boundary. Items without starts_at can't be dated to a week, they're
 *  collected into a trailing, header-less group instead of being dropped. */
export function groupByWeek(
  items: Thing[]
): Array<{ weekKey: string; weekLabel: string | null; items: Thing[] }> {
  const map = new Map<string, { start: number; end: number; items: Thing[] }>();
  const undated: Thing[] = [];
  for (const t of items) {
    if (!t.starts_at) {
      undated.push(t);
      continue;
    }
    const [y, m, d] = sbDay(new Date(t.starts_at).getTime()).split("-").map(Number);
    const anchor = Date.UTC(y, m - 1, d);
    const start = anchor - new Date(anchor).getUTCDay() * 86_400_000;
    const end = start + 6 * 86_400_000;
    const weekKey = new Date(start).toISOString().slice(0, 10);
    if (!map.has(weekKey)) map.set(weekKey, { start, end, items: [] });
    map.get(weekKey)!.items.push(t);
  }
  const weeks: Array<{ weekKey: string; weekLabel: string | null; items: Thing[] }> = [
    ...map.entries(),
  ]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekKey, { start, end, items }]) => ({
      weekKey,
      weekLabel: formatWeekLabel(start, end),
      items,
    }));
  if (undated.length > 0) weeks.push({ weekKey: "undated", weekLabel: null, items: undated });
  return weeks;
}

/** A hand-spread "perfect day": one dated event + a few distinct evergreen places. */
export function pickPerfectDay(things: Thing[]): string[] {
  const ids: string[] = [];
  const event = things.find((t) => t.happening_tier === 1);
  if (event) ids.push(event.id);

  const seenCat = new Set<string>();
  for (const p of things) {
    if (ids.length >= 5) break;
    if (p.type !== "place") continue;
    const cat = p.happening_category ?? "";
    if (seenCat.has(cat)) continue;
    seenCat.add(cat);
    ids.push(p.id);
  }
  return ids.slice(0, 5);
}

/**
 * R1 Wave 4 (W4.2). Filter the feed to one area.
 *
 * This replaces `sortByDoorZone`, which only BUBBLED matches to the top and kept
 * everything else. The control was labelled "Filter by place" and produced a
 * removable chip in the same row as Vibe and Activity, both of which really do
 * filter, so choosing "Funk Zone" and then scrolling past Goleta made the site
 * look broken or dishonest (TP-A2-03, TP-A2-04).
 *
 * A row whose area is unknown is EXCLUDED, not passed through. The visitor asked
 * for one area; a row nobody can place is not an answer to that question. The
 * W4.4 backfill is what makes this affordable, by resolving most of the unknowns.
 */
export function filterByArea(things: Thing[], area: AreaKey | null): Thing[] {
  if (!area) return things;
  return things.filter((t) => areaForThing(t) === area);
}

/** The short label on the pill itself. "Next weekend" is spelled out now that
 *  the WHEN row scrolls in one line and no longer has to squeeze six into two
 *  rows (it was "Next Wknd"). */
export const HORIZON_PILL: Record<Horizon, string> = {
  today: "Today",
  tomorrow: "Tomorrow",
  weekend: "Weekend",
  next_weekend: "Next weekend",
  week: "Week",
  month: "Month",
};

const SB_WEEKDAY_SHORT = new Intl.DateTimeFormat("en-US", { timeZone: SB_TZ, weekday: "short" });
const SB_DAY_NUM = new Intl.DateTimeFormat("en-US", { timeZone: SB_TZ, day: "numeric" });
const SB_MONTH_SHORT = new Intl.DateTimeFormat("en-US", { timeZone: SB_TZ, month: "short" });

/**
 * The small date line under each WHEN tab: "Tue 22", "Sep 25-27", "Next 7 days".
 * It shows on screen what the accessible name already said, so "Weekend" and
 * "Week" stop being a guess. A range that crosses a month names both months
 * ("Sep 30-Oct 2"). Numeric ranges use a hyphen (D9).
 */
export function horizonDateLine(horizon: Horizon, now: number = Date.now()): string {
  const at = (key: string) => new Date(`${key}T12:00:00Z`);
  const oneDay = (key: string) => `${SB_WEEKDAY_SHORT.format(at(key))} ${SB_DAY_NUM.format(at(key))}`;
  const range = (a: string, b: string) => {
    const ma = SB_MONTH_SHORT.format(at(a));
    const mb = SB_MONTH_SHORT.format(at(b));
    const da = SB_DAY_NUM.format(at(a));
    const db = SB_DAY_NUM.format(at(b));
    return ma === mb ? `${ma} ${da}-${db}` : `${ma} ${da}-${mb} ${db}`;
  };
  switch (horizon) {
    case "today":
      return oneDay(sbDay(now));
    case "tomorrow":
      return oneDay(tomorrowKey(now));
    case "weekend": {
      const { fri, sun } = weekendKeys(now);
      return range(fri, sun);
    }
    case "next_weekend": {
      const { fri, sun } = nextWeekendKeys(now);
      return range(fri, sun);
    }
    case "week":
      return "Next 7 days";
    case "month":
      return "Next 30 days";
  }
}

export interface SeriesGroup {
  /** The occurrence to render: the soonest one still ahead. */
  lead: Thing;
  /** Every occurrence in this series inside the current horizon. */
  occurrences: Thing[];
  /** "Every Sunday", "Tuesdays and Thursdays", or null for a one-off. */
  cadence: string | null;
}

const DAY_NAME = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The cadence a set of occurrence dates describes. Mirrors ingest/series.ts's
 *  seriesCadence, kept here so the client can derive it without importing the
 *  pipeline. */
export function cadenceOf(startsAt: string[]): string | null {
  const days = [...new Set(startsAt.map(sbWeekdayIndex).filter((d) => d >= 0))].sort();
  if (startsAt.length < 2 || days.length === 0) return null;
  if (days.length === 1) return `Every ${DAY_NAME[days[0]]}`;
  if (days.length >= 6) return "Most days";
  if (days.length >= 4) return "Several days a week";
  const names = days.map((d) => `${DAY_NAME[d]}s`);
  return names.length === 2
    ? `${names[0]} and ${names[1]}`
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function sbWeekdayIndex(iso: string): number {
  const s = new Intl.DateTimeFormat("en-US", { timeZone: SB_TZ, weekday: "short" }).format(new Date(iso));
  return ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(s);
}

/**
 * R1 W6.4 (D6). Collapse a feed to one entry per series per horizon.
 *
 * The audit found 619 extra rows that were occurrences of 154 series: the Arts
 * and Crafts Show once per Sunday for 17 weeks, Recreation Swim 38 times. A feed
 * that lists the same thing seventeen times is not a feed, it is a calendar
 * export. One card says "Every Sunday, next Sep 27" and links to the detail page
 * for the rest.
 *
 * Rows with no `series_key` (evergreen places, one-off events) pass through
 * untouched and keep their position, so the cascade order is preserved.
 */
export function collapseSeries(things: Thing[]): SeriesGroup[] {
  const out: SeriesGroup[] = [];
  const indexByKey = new Map<string, number>();
  for (const t of things) {
    if (!t.series_key) {
      out.push({ lead: t, occurrences: [t], cadence: null });
      continue;
    }
    const at = indexByKey.get(t.series_key);
    if (at === undefined) {
      indexByKey.set(t.series_key, out.length);
      out.push({ lead: t, occurrences: [t], cadence: null });
    } else {
      out[at].occurrences.push(t);
    }
  }
  for (const g of out) {
    if (g.occurrences.length < 2) continue;
    // The lead is the soonest occurrence; the feed is already sorted, but a
    // series can arrive out of order across tiers.
    g.occurrences.sort((a, b) => (a.starts_at ?? "").localeCompare(b.starts_at ?? ""));
    g.lead = g.occurrences[0];
    g.cadence = cadenceOf(g.occurrences.map((o) => o.starts_at).filter((s): s is string => !!s));
  }
  return out;
}
