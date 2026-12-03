// ingest/verify.ts
//
// Rebuild Wave 2, task 1 (C3, D3): the code check on an AI-read date. Pure,
// no I/O, no AI.
//
// The AI reader (ingest/extract.ts) returns, beside its ISO date and 24h time,
// the exact words on the page that state them (date_text, time_text). This
// module checks two things in plain code:
//   1. each quoted string literally appears in the page text the AI was given
//      (case, spacing and dash style aside), and
//   2. the quote, parsed here, says the same date (and time) the AI returned.
// The second test matters: without it a model could quote a real date from
// somewhere else on the page and return a different one.
//
// A pass means the candidate is verified. A fail is not a drop by itself: the
// caller sends it to one second AI check (ingest/secondCheck.ts), and only a
// pass there publishes it. Nothing waits for a person.
//
// Submissions from the public form have no AI quote. For those the caller asks
// whether the submitted date (and time) appear on the linked page in any of
// the usual written forms (pageStatesDate / pageStatesTime).

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH_NAMES = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
];
const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** Lower case, one space between words, every dash and quote style made
 *  plain, so "Sat., Dec 12 (7 to 9 PM)" and "sat., dec 12 (7 to 9 pm)" match. */
export function normalizeForMatch(s: string): string {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‐-―−]/g, '-')
    .replace(/[‘’‛]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/ /g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** True when `needle` literally appears in `page` after normalizeForMatch. */
export function appearsOnPage(needle: string | undefined, page: string): boolean {
  const n = needle ? normalizeForMatch(needle) : '';
  if (n.length < 2) return false;
  return normalizeForMatch(page).includes(n);
}

export interface ParsedDate { y?: number; m: number; d: number }

const MON = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';

/** The first calendar date a piece of text states, or null. Reads "Dec 12",
 *  "December 12th, 2026", "Saturday, December 12", "12 December",
 *  "12/12", "12/12/2026" (US order) and "2026-12-12". Never fills in a
 *  missing month or day. The year is returned only when the text states it. */
export function parseDateText(text: string): ParsedDate | null {
  const t = normalizeForMatch(text);
  const found: { at: number; date: ParsedDate }[] = [];

  const iso = /\b(\d{4})-(\d{2})-(\d{2})\b/.exec(t);
  if (iso) found.push({ at: iso.index, date: { y: +iso[1], m: +iso[2], d: +iso[3] } });

  const md = new RegExp(`\\b${MON}\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s+(\\d{4})\\b)?`).exec(t);
  if (md) found.push({ at: md.index, date: { m: MONTHS[md[1].slice(0, 3)], d: +md[2], ...(md[3] ? { y: +md[3] } : {}) } });

  const dm = new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?${MON}\\b\\.?(?:,?\\s+(\\d{4})\\b)?`).exec(t);
  if (dm) found.push({ at: dm.index, date: { m: MONTHS[dm[2].slice(0, 3)], d: +dm[1], ...(dm[3] ? { y: +dm[3] } : {}) } });

  const us = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2}|\d{4}))?\b/.exec(t);
  if (us) {
    const y = us[3] ? (us[3].length === 2 ? 2000 + +us[3] : +us[3]) : undefined;
    found.push({ at: us.index, date: { m: +us[1], d: +us[2], ...(y ? { y } : {}) } });
  }

  const valid = found.filter(({ date }) => date.m >= 1 && date.m <= 12 && date.d >= 1 && date.d <= 31);
  if (!valid.length) return null;
  return valid.sort((a, b) => a.at - b.at)[0].date;
}

export interface ParsedTime {
  hh: number;
  mm: number;
  /** True when the text gave no am or pm and the hour could be either. */
  ambiguous: boolean;
}

/** The first clock time a piece of text states, or null. Reads "7pm",
 *  "7:30 p.m.", "19:30", "noon", "midnight", and ranges such as "7-10pm"
 *  (the start takes the end's am or pm). */
export function parseTimeText(text: string): ParsedTime | null {
  const t = normalizeForMatch(text);
  const found: { at: number; time: ParsedTime }[] = [];

  const word = /\b(noon|midnight)\b/.exec(t);
  if (word) found.push({ at: word.index, time: { hh: word[1] === 'noon' ? 12 : 0, mm: 0, ambiguous: false } });

  const to24 = (h: number, ap: string) => (h % 12) + (ap === 'p' ? 12 : 0);
  const range = /\b(\d{1,2})(?::(\d{2}))?\s*(?:-|to|until)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/.exec(t);
  if (range) {
    const h1 = +range[1];
    const h2 = +range[3];
    const endAp = range[5];
    // "11-2pm" runs from 11 am; "7-10pm" from 7 pm.
    const startAp = h1 % 12 > h2 % 12 ? (endAp === 'p' ? 'a' : 'p') : endAp;
    found.push({ at: range.index, time: { hh: to24(h1, startAp), mm: range[2] ? +range[2] : 0, ambiguous: false } });
  }

  const ampm = /\b(\d{1,2})(?::(\d{2}))?\s*([ap])\.?\s?m\b\.?/.exec(t);
  if (ampm) found.push({ at: ampm.index, time: { hh: to24(+ampm[1], ampm[3]), mm: ampm[2] ? +ampm[2] : 0, ambiguous: false } });

  const clock = /\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?\s?m)/.exec(t);
  if (clock) {
    const hh = +clock[1];
    found.push({ at: clock.index, time: { hh, mm: +clock[2], ambiguous: hh >= 1 && hh <= 12 } });
  }

  const valid = found.filter(({ time }) => time.hh >= 0 && time.hh <= 23 && time.mm >= 0 && time.mm <= 59);
  if (!valid.length) return null;
  return valid.sort((a, b) => a.at - b.at)[0].time;
}

/** "YYYY-MM-DD" -> parts, or null. */
export function isoDateParts(iso: string | undefined): { y: number; m: number; d: number } | null {
  const m = iso?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

/** "HH:MM" -> parts, or null. */
export function hhmmParts(hhmm: string | undefined): { hh: number; mm: number } | null {
  const m = hhmm?.match(/^(\d{2}):(\d{2})$/);
  return m ? { hh: +m[1], mm: +m[2] } : null;
}

/** The quoted date says the same day as the ISO date (the year too, when the
 *  quote states one). */
export function sameDate(quoted: ParsedDate, iso: { y: number; m: number; d: number }): boolean {
  return quoted.m === iso.m && quoted.d === iso.d && (quoted.y == null || quoted.y === iso.y);
}

/** The quoted time says the same clock time. A quote with no am or pm
 *  ("Show 7:30") matches 7:30 or 19:30, since the page does say 7:30. */
export function sameTime(quoted: ParsedTime, want: { hh: number; mm: number }): boolean {
  if (quoted.mm !== want.mm) return false;
  if (quoted.hh === want.hh) return true;
  return quoted.ambiguous && quoted.hh + 12 === want.hh;
}

export type VerifyFailure =
  | 'no_date_quote'
  | 'date_not_on_page'
  | 'date_quote_mismatch'
  | 'no_time_quote'
  | 'time_not_on_page'
  | 'time_quote_mismatch';

export interface VerifyResult {
  ok: boolean;
  failure?: VerifyFailure;
  detail?: string;
}

/** What verifyOnPage needs from an AI-read event. */
export interface QuotedEvent {
  start_date?: string;
  start_time?: string;
  date_text?: string;
  time_text?: string;
}

/** THE code check (D3). The AI's date, and its time when it gave one, must be
 *  quoted from the page, the quote must be on the page, and the quote must
 *  say the same date and time. A date-only event (no start_time) needs only
 *  the date. */
export function verifyOnPage(e: QuotedEvent, pageText: string): VerifyResult {
  const iso = isoDateParts(e.start_date);
  if (!iso) return { ok: false, failure: 'no_date_quote', detail: 'no ISO date to check' };
  if (!e.date_text?.trim()) return { ok: false, failure: 'no_date_quote', detail: 'the reader gave no date quote' };
  if (!appearsOnPage(e.date_text, pageText)) {
    return { ok: false, failure: 'date_not_on_page', detail: `"${e.date_text}" is not on the page` };
  }
  const qd = parseDateText(e.date_text);
  if (!qd || !sameDate(qd, iso)) {
    return { ok: false, failure: 'date_quote_mismatch', detail: `"${e.date_text}" does not say ${e.start_date}` };
  }

  const want = hhmmParts(e.start_time);
  if (!want) return { ok: true };
  if (!e.time_text?.trim()) return { ok: false, failure: 'no_time_quote', detail: 'the reader gave no time quote' };
  if (!appearsOnPage(e.time_text, pageText)) {
    return { ok: false, failure: 'time_not_on_page', detail: `"${e.time_text}" is not on the page` };
  }
  const qt = parseTimeText(e.time_text);
  if (!qt || !sameTime(qt, want)) {
    return { ok: false, failure: 'time_quote_mismatch', detail: `"${e.time_text}" does not say ${e.start_time}` };
  }
  return { ok: true };
}

// ---- Submissions: the submitted date and time, looked for on the linked page ----

const pad2 = (n: number) => String(n).padStart(2, '0');

/** The usual ways a page writes a calendar date, normalized. */
export function dateForms(iso: { y: number; m: number; d: number }): string[] {
  const full = MONTH_NAMES[iso.m - 1];
  const short = full.slice(0, 3);
  const day = String(iso.d);
  const dow = DAY_NAMES[new Date(Date.UTC(iso.y, iso.m - 1, iso.d)).getUTCDay()];
  const out = new Set<string>([
    `${full} ${day}`, `${short} ${day}`, `${short}. ${day}`, `${day} ${full}`, `${day} ${short}`,
    `${iso.m}/${iso.d}`, `${pad2(iso.m)}/${pad2(iso.d)}`, `${iso.y}-${pad2(iso.m)}-${pad2(iso.d)}`,
    `${dow.slice(0, 3)} ${iso.m}/${iso.d}`,
  ]);
  return [...out];
}

/** True when the page states this calendar date in a common written form.
 *  A month name must be followed by the day as a whole number ("Dec 12",
 *  not "Dec 120"), and a numeric date must stand on its own. */
export function pageStatesDate(pageText: string, iso: { y: number; m: number; d: number }): boolean {
  const page = normalizeForMatch(pageText);
  return dateForms(iso).some((f) => {
    const esc = f.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
    return new RegExp(`(^|[^0-9a-z])${esc}(?![0-9])`).test(page);
  });
}

/** True when the page states this clock time ("7pm", "7:00 PM", "19:00"). */
export function pageStatesTime(pageText: string, want: { hh: number; mm: number }): boolean {
  const page = normalizeForMatch(pageText);
  const h12 = want.hh % 12 === 0 ? 12 : want.hh % 12;
  const ap = want.hh < 12 ? 'a' : 'p';
  const mm = pad2(want.mm);
  const forms = [
    `${h12}:${mm}\\s*${ap}\\.?\\s?m`,
    ...(want.mm === 0 ? [`${h12}\\s*${ap}\\.?\\s?m`] : []),
    `${pad2(want.hh)}:${mm}`,
    ...(want.hh === 12 && want.mm === 0 ? ['noon'] : []),
  ];
  return forms.some((f) => new RegExp(`(^|[^0-9])${f}\\b`).test(page));
}
