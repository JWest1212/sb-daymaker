// ingest/adapters/submissions.ts
//
// Public /submit entries as a first-class source, so they ride the SAME pipeline
// as every adapter: gate -> dedupe -> enrich -> images -> land. This replaces the
// old lib/pipeline.runNightly path. Submissions are reviewed like anything else;
// incomplete ones are dropped-with-reason into the cockpit's "Dropped tonight".
//
// Strict-gate honesty: an event's free-text `when` becomes a start ONLY if the
// submitter gave a real date (and, for a timed event, a clock time with am or
// pm). Vague prose ("Saturday 8-ish") is never guessed into a start, it emits
// startStrategy:'none' and the gate drops it.
//
// Rebuild Wave 2 (C9): a suggestion goes through the same path as any source
// and never publishes unverified. The form now asks for the event's page (or
// a link pasted in the notes is used). That page is fetched and the submitted
// date, and time when given, must appear on it (ingest/verify.ts). If not,
// the one second AI check reads the page. No page, or a fail: the check step
// drops it as 'unverifiable_submission', counted in the funnel.

import Anthropic from '@anthropic-ai/sdk';
import type { SourceAdapter } from './types';
import type { CandidateVerification, RawCandidate } from '../../packages/shared/types';
import { getDb } from '../db';
import { sbISO, sbDateKey } from '../tz';
import { fetchHtmlPolite } from './_shared/fetchHtml';
import { reduceToText } from '../extract';
import { parseDateText, parseTimeText, pageStatesDate, pageStatesTime } from '../verify';
import { secondCheck, passes, failureDetail } from '../secondCheck';

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** Parse a submitter's `when` into an ISO start, only when it carries an explicit
 *  month/day/year AND a clock time. Otherwise null (the gate then drops the event). */
export function parseSubmissionWhen(when: string | undefined): string | null {
  if (!when) return null;
  const m = when.match(/([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4}).{0,12}?(\d{1,2}):(\d{2})\s*([ap])\.?m/i);
  if (!m) return null;
  const month = MONTHS[m[1].slice(0, 3).toLowerCase()];
  if (!month) return null;
  let hour = Number(m[4]) % 12;
  if (m[6].toLowerCase() === 'p') hour += 12;
  return sbISO(Number(m[3]), month, Number(m[2]), hour, Number(m[5]));
}

export interface SubmittedWhen {
  date: { y: number; m: number; d: number };
  /** Absent for a date-only suggestion. `ambiguous` when no am or pm was given. */
  time?: { hh: number; mm: number; ambiguous: boolean };
}

/** Rebuild Wave 2. A submitter's `when` read more widely than
 *  parseSubmissionWhen: a stated month and day ("Dec 12", "12/12"), the year
 *  when stated or else the next such day from today, and a clock time when
 *  one is given. Null when no calendar date is stated. Never guesses a time. */
export function parseSubmittedWhen(when: string | undefined, now: Date = new Date()): SubmittedWhen | null {
  if (!when) return null;
  const d = parseDateText(when);
  if (!d) return null;
  const today = sbDateKey(now.toISOString());
  let y = d.y ?? Number(today.slice(0, 4));
  if (!d.y && `${y}-${String(d.m).padStart(2, '0')}-${String(d.d).padStart(2, '0')}` < today) y += 1;
  const t = parseTimeText(when);
  return { date: { y, m: d.m, d: d.d }, ...(t ? { time: t } : {}) };
}

/** The first web address in a piece of text. */
export function firstUrl(text: string | undefined): string | undefined {
  return text?.match(/https?:\/\/[^\s<>"')]+/)?.[0].replace(/[.,;:!?]+$/, '');
}

/** The code check for a suggestion: its date, and time when given, appear on
 *  the linked page. A time with no am or pm is settled by the page when the
 *  page states exactly one of the two readings. Pure. */
export function verifySubmissionOnPage(
  pageText: string,
  w: SubmittedWhen,
): { ok: boolean; time?: { hh: number; mm: number }; detail?: string } {
  if (!pageStatesDate(pageText, w.date)) return { ok: false, detail: 'the date is not on the linked page' };
  if (!w.time) return { ok: true };
  const readings = w.time.ambiguous && w.time.hh < 12
    ? [{ hh: w.time.hh, mm: w.time.mm }, { hh: w.time.hh + 12, mm: w.time.mm }]
    : [{ hh: w.time.hh, mm: w.time.mm }];
  const found = readings.filter((t) => pageStatesTime(pageText, t));
  if (found.length === 1) return { ok: true, time: found[0] };
  return { ok: false, detail: found.length ? 'the time has no am or pm and the page shows both' : 'the time is not on the linked page' };
}

interface SubRow { id: string; kind: string; raw_payload: Record<string, string> | null }

/** Check one event suggestion against its page; returns the start it may use
 *  and how it was verified. */
async function verifySubmission(
  title: string,
  where: string | undefined,
  w: SubmittedWhen,
  link: string | undefined,
  client: Anthropic | null,
): Promise<{ verification: CandidateVerification; time?: { hh: number; mm: number } }> {
  if (!link) return { verification: { method: 'failed', detail: 'no link to check the date against' } };
  let text: string;
  try {
    text = reduceToText(await fetchHtmlPolite(link, 'submission'));
  } catch (err) {
    return { verification: { method: 'failed', detail: `the linked page could not be read: ${err instanceof Error ? err.message : String(err)}` } };
  }
  const code = verifySubmissionOnPage(text, w);
  if (code.ok) return { verification: { method: 'code' }, time: code.time };
  if (!client) return { verification: { method: 'failed', detail: `${code.detail}; no second check (no AI key)` } };
  const pad = (n: number) => String(n).padStart(2, '0');
  const time = w.time && !w.time.ambiguous ? { hh: w.time.hh, mm: w.time.mm } : undefined;
  try {
    const res = await secondCheck(link, text, [{
      title, venue: where,
      start_date: `${w.date.y}-${pad(w.date.m)}-${pad(w.date.d)}`,
      start_time: time ? `${pad(time.hh)}:${pad(time.mm)}` : undefined,
    }], client);
    const v = res.verdicts[0];
    if (passes(v) && (!w.time || time)) return { verification: { method: 'second_check', secondChecked: true }, time };
    return { verification: { method: 'failed', secondChecked: true, detail: `${code.detail}; second check: ${failureDetail(v)}` } };
  } catch (err) {
    return { verification: { method: 'failed', detail: `${code.detail}; second check failed to run: ${err instanceof Error ? err.message : String(err)}` } };
  }
}

export const submissions: SourceAdapter = {
  key: 'submission',
  label: 'Public submissions',
  async fetch(): Promise<RawCandidate[]> {
    const sb = getDb();
    const { data } = await sb
      .from('submissions')
      .select('id, kind, raw_payload')
      .eq('status', 'new');
    const rows = (data ?? []) as SubRow[];
    if (!rows.length) return [];

    const apiKey = process.env.ANTHROPIC_API_KEY;
    const client = apiKey ? new Anthropic({ apiKey, maxRetries: 1, timeout: 90_000 }) : null;
    const pad = (n: number) => String(n).padStart(2, '0');

    const out: RawCandidate[] = [];
    for (const r of rows) {
      const p = r.raw_payload ?? {};
      const isEvent = r.kind === 'event';
      const link = (p.link && /^https?:\/\//.test(p.link) ? p.link : undefined) ?? firstUrl(p.caption);
      const when = isEvent ? parseSubmittedWhen(p.when) : null;
      let startISO: string | undefined;
      let allDay: Pick<RawCandidate, 'allDay' | 'startDate'> = {};
      let verification: CandidateVerification | undefined;
      if (isEvent && when) {
        const v = await verifySubmission(p.name ?? '', p.where, when, link, client);
        verification = v.verification;
        if (v.time) startISO = sbISO(when.date.y, when.date.m, when.date.d, v.time.hh, v.time.mm);
        else if (!when.time) allDay = { allDay: true, startDate: `${when.date.y}-${pad(when.date.m)}-${pad(when.date.d)}` };
      }
      const free = /free/i.test(p.price ?? '');
      out.push({
        source: 'submission',
        title: p.name ?? '',
        address: p.where ?? undefined,
        tier: isEvent ? 1 : 3,
        category: isEvent ? 'community_gathering' : 'food_drink_spot',
        type: isEvent ? 'event' : 'place',
        startISO,
        ...allDay,
        startStrategy: startISO || allDay.allDay ? 'server_detail' : 'none',
        verification,
        priceLow: null,
        explicitlyFree: free,
        // Synthetic, stable source so the row is keyable + idempotent. The
        // checked page, when there is one, is the listing's link back
        // (Rebuild Wave 2: every listing links to its source).
        sourceUrl: `submission:${r.id}`,
        buyUrl: link,
        reasonToGo: isEvent ? undefined : (p.caption || undefined), // T3 needs a reason
        localNote: p.caption || undefined,
        raw: { submissionId: r.id },
      });
    }

    // Mark every submission we processed as parsed (dropped ones are visible in
    // ingest_drops; landed ones become needs_review things) so they don't re-run.
    // Never mutate during a dry run.
    if (process.env.DRY_RUN !== '1') {
      await sb.from('submissions').update({ status: 'parsed' }).in('id', rows.map((r) => r.id));
    }
    return out;
  },
};
