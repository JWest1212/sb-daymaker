// lib/format/eventTime.ts  (Gate 0 · G0.3)
//
// ONE source of truth for how an event's time renders, so the Explore card and
// the detail page can never disagree (the "card says 8 PM, detail says 8:30 PM"
// bug: the card formatter dropped minutes). Both surfaces build their time token
// from eventClock(), so the clock string is byte-identical everywhere. No
// rounding, ever.
//
// Assembled from Intl.formatToParts (not a formatted template) because Node's
// ICU and the browser's disagree on separators, which would cause a React
// hydration mismatch on the client-rendered feed cards. Manual assembly yields
// the same string on server and client.

const TZ = "America/Los_Angeles";

const CLOCK = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit", hour12: true });
const WEEKDAY_SHORT = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "short" });
const WEEKDAY_LONG = new Intl.DateTimeFormat("en-US", { timeZone: TZ, weekday: "long" });
const MONTH_DAY = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "short", day: "numeric" });
const MONTH_DAY_YEAR = new Intl.DateTimeFormat("en-US", { timeZone: TZ, month: "long", day: "numeric", year: "numeric" });

function only(fmt: Intl.DateTimeFormat, iso: string): string {
  // Single-field formatters render exactly one meaningful part; join non-literals.
  return fmt
    .formatToParts(new Date(iso))
    .filter((p) => p.type !== "literal")
    .map((p) => p.value)
    .join(" ");
}

/** The exact clock time, e.g. "8:30 PM" (or "8 PM" on the hour). No rounding. */
export function eventClock(iso: string): string {
  const parts = CLOCK.formatToParts(new Date(iso));
  const val = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  const hour = val("hour");
  const minute = val("minute");
  const period = val("dayPeriod");
  return minute === "00" ? `${hour} ${period}` : `${hour}:${minute} ${period}`;
}

/** Compact card token: weekday + exact clock, e.g. "Fri 8:30 PM". */
export function eventCardWhen(iso: string): string {
  return `${only(WEEKDAY_SHORT, iso)} ${eventClock(iso)}`;
}

/** R1 W6.6 (EXP-009). Date alone, e.g. "Sep 26". Search rows use it in place of
 *  the word "Event", because "All Day Happy Hour" appearing once as an event and
 *  once as a venue read to the auditor as the same row twice. Labeling the event
 *  row with its date says what the two rows actually differ by. */
export function eventShortDate(iso: string): string {
  return only(MONTH_DAY, iso);
}

/** Detail token: full weekday + date + exact clock, e.g. "Friday, Aug 1, 8:30 PM".
 *  Shares eventClock() with the card, so the time portion is byte-identical. */
export function eventDetailWhen(iso: string): string {
  return `${only(WEEKDAY_LONG, iso)}, ${only(MONTH_DAY, iso)}, ${eventClock(iso)}`;
}

/** R1 W1.1 / W2.2. Full date WITH the year, e.g. "Saturday, June 27, 2026".
 *  Used wherever a date is being called out as already past (the Saved list's
 *  "Already happened" line, the archived detail page's banner). A past date
 *  without a year is the ambiguity DET-001 is about, so this formatter always
 *  prints one. Assembled from parts for the same server/client stability reason
 *  as the formatters above. */
export function eventDateWithYear(iso: string): string {
  const d = new Date(iso);
  const md = MONTH_DAY_YEAR.formatToParts(d);
  const val = (type: Intl.DateTimeFormatPartTypes) => md.find((p) => p.type === type)?.value ?? "";
  return `${only(WEEKDAY_LONG, iso)}, ${val("month")} ${val("day")}, ${val("year")}`;
}

/** R1 W2.2 (DET-001). The detail page's "When" line, with the year added
 *  whenever the date is not in the current calendar month. A bare "Saturday,
 *  Jun 27" on a page for something that happened last year reads as upcoming;
 *  the year is what makes a past date unambiguous. Same string as
 *  eventDetailWhen() for anything in the current month, so the common case is
 *  unchanged. */
export function eventDetailWhenWithYear(iso: string, now: Date = new Date()): string {
  const ym = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(d);
  const when = new Date(iso);
  if (ym(when) === ym(now)) return eventDetailWhen(iso);
  const parts = MONTH_DAY_YEAR.formatToParts(when);
  const val = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "";
  return `${only(WEEKDAY_LONG, iso)}, ${only(MONTH_DAY, iso)}, ${val("year")}, ${eventClock(iso)}`;
}

// ---------------------------------------------------------------------------
// Rebuild Wave 2, task 2 (D2). Date-only events.
//
// A source that states a date and no clock time is stored as all-day
// (`things.all_day`): `starts_at` is Santa Barbara midnight of the first day
// and `ends_at` is 23:59:59 of the last day. Such a row has no real clock
// time, so it must never render as "12 AM". Every "when" token for a thing
// goes through the helpers below, which say "All day", "Sat to Sun" or
// "Dec 12 to Jan 4" for an all-day row and fall back to the clock formatters
// above for everything else. A time is never guessed.
// ---------------------------------------------------------------------------

/** The time fields a "when" label reads. `all_day` is optional so callers
 *  holding an older shape (no column yet) still type-check and render as timed. */
export interface EventTimeFields {
  starts_at: string | null;
  ends_at: string | null;
  all_day?: boolean | null;
}

const SB_DAY_KEY = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });

/** The Santa Barbara calendar day of an instant, as YYYY-MM-DD. */
export function sbDayKey(iso: string): string {
  return SB_DAY_KEY.format(new Date(iso));
}

function dayKeyDiff(fromKey: string, toKey: string): number {
  const ms = (k: string) => {
    const [y, m, d] = k.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((ms(toKey) - ms(fromKey)) / 86_400_000);
}

/** The last SB calendar day an all-day row covers: its end's day, or its start's
 *  day when no end is stored (or the end is before the start). */
export function allDayLastKey(startsIso: string, endsIso: string | null): string {
  const first = sbDayKey(startsIso);
  if (!endsIso) return first;
  const last = sbDayKey(endsIso);
  return last < first ? first : last;
}

/** How many SB calendar days an all-day row spans beyond its first (0 = one day). */
export function allDaySpanDays(startsIso: string, endsIso: string | null): number {
  return dayKeyDiff(sbDayKey(startsIso), allDayLastKey(startsIso, endsIso));
}

/** Longest span (in extra days) still written as weekdays, "Sat to Sun". Past a
 *  week a weekday range is ambiguous, so it switches to dates. */
const WEEKDAY_RANGE_MAX = 6;

/** The range of a multi-day all-day row: "Sat to Sun" up to a week, otherwise
 *  "Dec 12 to Jan 4". Empty for a single day (the caller says "All day"). */
function allDayRange(startsIso: string, endsIso: string | null): string {
  const span = allDaySpanDays(startsIso, endsIso);
  if (span <= 0 || !endsIso) return "";
  if (span <= WEEKDAY_RANGE_MAX) return `${only(WEEKDAY_SHORT, startsIso)} to ${only(WEEKDAY_SHORT, endsIso)}`;
  return `${only(MONTH_DAY, startsIso)} to ${only(MONTH_DAY, endsIso)}`;
}

/** Short label for an all-day row with no weekday context: "All day",
 *  "Sat to Sun", or "Dec 12 to Jan 4". Used where the day is already shown
 *  (a hero meta line, a day-grouped list). */
export function allDayLabel(startsIso: string, endsIso: string | null): string {
  return allDayRange(startsIso, endsIso) || "All day";
}

/** Card token for an all-day row: "All day Sat", "Sat to Sun", "Dec 12 to Jan 4". */
export function allDayCardWhen(startsIso: string, endsIso: string | null): string {
  return allDayRange(startsIso, endsIso) || `All day ${only(WEEKDAY_SHORT, startsIso)}`;
}

/** The card's "when" token for any dated thing: the all-day wording for an
 *  all-day row, else eventCardWhen ("Fri 8:30 PM"). Empty with no start. */
export function cardWhen(t: EventTimeFields): string {
  if (!t.starts_at) return "";
  return t.all_day ? allDayCardWhen(t.starts_at, t.ends_at) : eventCardWhen(t.starts_at);
}

/** A short "when" with no weekday for an all-day row and the clock for a timed
 *  one, e.g. "All day", "Sat to Sun", "8:30 PM". For lists already grouped by day. */
export function clockOrAllDay(t: EventTimeFields): string {
  if (!t.starts_at) return "";
  return t.all_day ? allDayLabel(t.starts_at, t.ends_at) : eventClock(t.starts_at);
}

/** The detail page's "When" line for any dated thing. Timed rows are exactly
 *  eventDetailWhenWithYear. All-day rows read "Saturday, Dec 12, All day" or
 *  "Saturday, Dec 12 to Sunday, Dec 13", with the year added (once, at the end)
 *  whenever the first day is not in the current month, as for timed rows. */
export function detailWhen(t: EventTimeFields, now: Date = new Date()): string {
  if (!t.starts_at) return "";
  if (!t.all_day) return eventDetailWhenWithYear(t.starts_at, now);
  const ym = (d: Date) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit" }).format(d);
  const yearOf = (iso: string) =>
    MONTH_DAY_YEAR.formatToParts(new Date(iso)).find((p) => p.type === "year")?.value ?? "";
  const start = t.starts_at;
  const last = t.ends_at && allDaySpanDays(start, t.ends_at) > 0 ? t.ends_at : null;
  const year = ym(new Date(start)) === ym(now) ? "" : `, ${yearOf(last ?? start)}`;
  const first = `${only(WEEKDAY_LONG, start)}, ${only(MONTH_DAY, start)}`;
  if (last) return `${first} to ${only(WEEKDAY_LONG, last)}, ${only(MONTH_DAY, last)}${year}`;
  return `${first}${year}, All day`;
}

/** Whether a dated row is on (covers) the SB calendar day `dayKey`. A timed row
 *  is on its start's day; an all-day row is on every day of its range. */
export function coversSbDay(t: EventTimeFields, dayKey: string): boolean {
  if (!t.starts_at) return false;
  const first = sbDayKey(t.starts_at);
  if (!t.all_day) return first === dayKey;
  return first <= dayKey && dayKey <= allDayLastKey(t.starts_at, t.ends_at);
}

/** Date-only YYYY-MM-DD bounds of an all-day row, for structured data and
 *  calendar exports, which must not carry a midnight clock time. */
export function allDayDateBounds(t: EventTimeFields): { start: string; end: string } | null {
  if (!t.all_day || !t.starts_at) return null;
  return { start: sbDayKey(t.starts_at), end: allDayLastKey(t.starts_at, t.ends_at) };
}

/** Rebuild Wave 2 (R06). The date part of an event page's <title>: "Sat, Dec 12"
 *  for a timed or one-day row, "Dec 12 to 13" or "Dec 31 to Jan 2" for an
 *  all-day range. Empty with no start. */
export function titleDate(t: EventTimeFields): string {
  if (!t.starts_at) return "";
  const start = t.starts_at;
  if (t.all_day && t.ends_at && allDaySpanDays(start, t.ends_at) > 0) {
    const sameMonth = sbDayKey(start).slice(0, 7) === sbDayKey(t.ends_at).slice(0, 7);
    const endDay = Number(sbDayKey(t.ends_at).slice(8, 10));
    return `${only(MONTH_DAY, start)} to ${sameMonth ? endDay : only(MONTH_DAY, t.ends_at)}`;
  }
  return `${only(WEEKDAY_SHORT, start)}, ${only(MONTH_DAY, start)}`;
}
