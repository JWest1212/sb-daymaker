// ingest/adapters/generic.ts
//
// Data Arch Redesign 25, the generic AI extraction lane's SourceAdapter.
// ONE code path serves every `sources` row with lane='generic': fetch its
// page, reduce to clean text, hand it to Haiku (ingest/extract.ts), and emit
// RawCandidates the same shape any hand-coded adapter emits. From here on,
// onboarding a new long-tail source is a `sources` row only (spec 25 §5), // this file does not change per source.
//
// TRUST FIREWALL (Doc 16 §2.3 / spec 25 §4): an event only gets a deterministic
// start (startStrategy 'ai_extracted') when Haiku returned BOTH a real date and
// a clock time, same "never guess" rule every adapter follows (adapters/types.ts).
// Anything else emits startStrategy:'none' and the shared gate (ingest/gate.ts)
// drops it, logged like any other adapter's drop. The actual auto-publish block
// is NOT this label, it's ingest/publishGate.ts's requireStructuredLane, which
// reads the resolved source's `lane` (set on its `sources` row, not on the
// candidate), so a generic-lane event can never skip review regardless of how
// confident the extraction looked.
//
// Phase 3, cost/runtime discipline (spec 25 §3):
//   • Change-detection: a page's reduced text is hashed; an unchanged hash
//     skips the Haiku call entirely (the AI call is the metered cost, the
//     self-hosted fetch itself is free, so there's no reason to skip that).
//   • Source-specific scheduling: 'nightly' sources run every night, 'weekly'
//     sources run once every 7 days (tracked via sources.last_ok_at), and
//     'reserve' sources never run automatically (a future manual trigger only).
//   • Per-run page cap protects the 20-minute nightly wall as more sources
//     are onboarded (Phase 4).
//   • AI spend (from real token usage) + runtime are logged per run via
//     getLastGenericRunStats().
//
// Rebuild Wave 1 (R10): every site this lane reads gets its OWN source_runs
// row under its own sources.key (fetched, qualified, dropped, landed and its
// own ai_cost_usd), instead of one 'generic' row lumping all of them together.
// The per-site results ride getLastGenericRunStats().sites, and
// ingest/steps/fetch.ts writes the rows. That is what lets the nightly report
// and the heartbeat alarm see one silent site among twenty working ones.
//
// Rebuild Wave 2:
//   • Side by side (task 7, D7): rows with status 'shadow' are read like
//     active ones, every night and even when the page is unchanged, so each
//     night can be compared with the hand-built reader they would replace.
//     ingest/steps/shadow.ts keeps their events from landing.
//   • Date pages (task 4): a row's url may carry {day+N} (N from 0 to 13),
//     filled in at read time with the Santa Barbara date N days from today
//     ("Friday Dec 11, 2026", URL-encoded), so one row reads one day's
//     listing on a calendar that takes a date in its address.

import { createHash } from 'crypto';
import type { DateWindow, SourceAdapter } from './types';
import type { HappeningCategory, RawCandidate } from '../../packages/shared/types';
import Anthropic from '@anthropic-ai/sdk';
import { getDb } from '../db';
import { fetchHtmlPolite } from './_shared/fetchHtml';
import { reduceToText, extractEvents, type ExtractedEvent, type MessagesClient } from '../extract';
import { sbISO, sbDateKey } from '../tz';
import { verifyOnPage } from '../verify';
import { secondCheck, passes, failureDetail } from '../secondCheck';

export interface GenericSourceRow {
  key: string;
  url: string | null;
  category_hints: string[] | null;
  /** Founder-confirmed street address for this source's OWN fixed venue, *  set only when the source has one physical home (a winery, a hall). Never
   *  set for a multi-location or touring source (e.g. a comedy club whose
   *  shows rotate rooms, a nonprofit with two campuses), because defaulting
   *  to one address would then be actively wrong on some nights, which is
   *  worse than the honest no_address drop it would otherwise get. Used only
   *  as the last resort in toRawCandidate, when the page named neither an
   *  address nor any venue at all. */
  venue_address?: string | null;
}

/** The full sources-row shape fetch() reads, extends GenericSourceRow (the
 *  candidate-mapping shape toRawCandidate needs) with the scheduling/change-
 *  detection fields, kept separate so mapping tests don't need to fill them in. */
interface SourceScheduleRow extends GenericSourceRow {
  crawl_frequency: string;
  last_ok_at: string | null;
  content_hash: string | null;
  /** 'active' or 'shadow' (read side by side, never landed). */
  status?: string | null;
}

/** Statuses this lane reads. */
export const GENERIC_READ_STATUSES = ['active', 'shadow'] as const;

/** The furthest day a {day+N} placeholder may name. */
export const MAX_DAY_OFFSET = 13;

const DAY_PLACEHOLDER = /\{day\+(\d{1,2})\}/g;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** The Santa Barbara calendar date `offset` days from `now`, written the way
 *  the Independent's ?event_date= takes it: "Friday Dec 11, 2026". Pure. */
export function sbDayLabel(now: Date, offset: number): string {
  const [y, m, d] = sbDateKey(now.toISOString()).split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d + offset));
  return `${WEEKDAYS[day.getUTCDay()]} ${MONTHS_SHORT[day.getUTCMonth()]} ${day.getUTCDate()}, ${day.getUTCFullYear()}`;
}

/** True when a source url carries a {day+N} placeholder. */
export function hasDayPlaceholder(url: string): boolean {
  return /\{day\+\d{1,2}\}/.test(url);
}

/** Fill in every {day+N} in a source url with that day's label, URL-encoded.
 *  A url without one comes back unchanged. Throws on N above MAX_DAY_OFFSET,
 *  so a mistyped row shows as an errored site instead of reading a wrong day. */
export function expandSourceUrl(url: string, now: Date = new Date()): string {
  return url.replace(DAY_PLACEHOLDER, (_m, n: string) => {
    const offset = Number(n);
    if (offset > MAX_DAY_OFFSET) throw new Error(`{day+${n}} is past the ${MAX_DAY_OFFSET}-day limit`);
    return encodeURIComponent(sbDayLabel(now, offset));
  });
}

/** The change-detection hash. A dated url reads a different day each night,
 *  so its hash includes the filled-in url: it never matches the night
 *  before, and the page is always read. Plain urls keep the text-only hash
 *  (so hashes stored before this change still match). */
export function pageHash(text: string, expandedUrl: string, templated: boolean): string {
  return hashText(templated ? `${expandedUrl}\n${text}` : text);
}

/** Founder-curation fallback when a source's category_hints is empty, matches
 *  submissions.ts's use of the same catch-all for non-specific items. */
const DEFAULT_CATEGORY: HappeningCategory = 'community_gathering';

/** "$15" -> 15; "$20-$35" -> 20 (the lower end, same convention every adapter's
 *  priceLow uses); "Free"/unpriced -> null. Never invents a number that isn't
 *  in the text. */
export function parsePriceLow(price: string | undefined): number | null {
  if (!price) return null;
  const m = price.match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
}

export function isExplicitlyFree(price: string | undefined): boolean {
  return !!price && /free/i.test(price);
}

/** Combine extracted "YYYY-MM-DD" + "HH:MM" into an SB-local ISO instant.
 *  Returns undefined, never guesses, if either piece is missing or malformed,
 *  which is exactly what makes the gate drop the candidate as startStrategy:'none'. */
export function combineStartISO(startDate: string | undefined, startTime: string | undefined): string | undefined {
  const dm = startDate?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = startTime?.match(/^(\d{2}):(\d{2})$/);
  if (!dm || !tm) return undefined;
  const [, y, mo, d] = dm;
  const [, hh, mm] = tm;
  return sbISO(Number(y), Number(mo), Number(d), Number(hh), Number(mm));
}

/** Live testing (Phase 4) surfaced a real failure mode: a stale cached page
 *  can echo a date years in the past (seen live, a 2024 date on a 2026 page,
 *  a 2021 date on another) and the model reports it "high" confidence because
 *  the text itself IS unambiguous, it's just old. A wrong-year date is exactly
 *  the silent error the trust firewall exists to catch, so a start whose SB
 *  calendar day is before today is treated the same as no start at all, *  never landed, never guessed forward to "fix" it. */
export function isPastDate(startISO: string, now: Date): boolean {
  return sbDateKey(startISO) < sbDateKey(now.toISOString());
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Rebuild Wave 2 (D2). A stated date with no clock time: the reader gave a
 *  start_date and no start_time. The gate stores it as all-day; an end date
 *  (when the page states a last day) makes it a short range. */
export function allDayFields(e: ExtractedEvent): Pick<RawCandidate, 'allDay' | 'startDate' | 'endDate'> | null {
  if (!e.start_date || !DATE_ONLY.test(e.start_date) || e.start_time) return null;
  const end = e.end?.slice(0, 10);
  return {
    allDay: true,
    startDate: e.start_date,
    ...(end && DATE_ONLY.test(end) && end > e.start_date ? { endDate: end } : {}),
  };
}

export function toRawCandidate(
  e: ExtractedEvent,
  sourceRow: GenericSourceRow,
  pageUrl: string,
  now: Date = new Date(),
): RawCandidate {
  let startISO = combineStartISO(e.start_date, e.start_time);
  if (startISO && isPastDate(startISO, now)) startISO = undefined;
  const allDay = startISO || e.start_time ? null : allDayFields(e);
  return {
    source: sourceRow.key,
    title: e.title,
    // Preference order: the page's own stated address, then its stated venue
    // name (existing behavior), then, only when the page named NEITHER, // this source's own known home address. That last fallback never fires
    // when a (possibly different) venue was named, so it can't paper over an
    // event that's actually happening somewhere else.
    address: e.address || e.venue || sourceRow.venue_address || undefined,
    venueName: e.venue,
    tier: 1,
    category: (sourceRow.category_hints?.[0] as HappeningCategory | undefined) ?? DEFAULT_CATEGORY,
    type: 'event',
    startISO,
    endISO: allDay ? undefined : e.end,
    ...(allDay ?? {}),
    startStrategy: startISO || allDay ? 'ai_extracted' : 'none',
    priceLow: parsePriceLow(e.price),
    explicitlyFree: isExplicitlyFree(e.price),
    sourceUrl: e.url || pageUrl,
    raw: { extraction: e },
  };
}

/** True when the candidate carries a date the reader stated (timed or all-day),
 *  so it is one the code check must look at. */
function hasStatedDate(c: RawCandidate): boolean {
  return c.startStrategy === 'ai_extracted';
}

export interface PageVerifyStats {
  verified: number;
  secondChecked: number;
  secondPassed: number;
  inputTokens: number;
  outputTokens: number;
}

/** Rebuild Wave 2, task 1 (C3, D3). Every AI-read event with a date gets the
 *  code check (ingest/verify.ts) against the page text the reader saw. The
 *  failures from one page go together to the one second AI check
 *  (ingest/secondCheck.ts). Each candidate leaves with a `verification`:
 *  'code', 'second_check', or 'failed' (the check step drops those, with the
 *  detail as the reason). With no AI client, a code-check failure is 'failed':
 *  nothing unverified ever passes. Mutates `mapped` in place. */
export async function verifyPageCandidates(
  events: ExtractedEvent[],
  mapped: RawCandidate[],
  pageText: string,
  pageUrl: string,
  client: MessagesClient | null,
): Promise<PageVerifyStats> {
  const stats: PageVerifyStats = { verified: 0, secondChecked: 0, secondPassed: 0, inputTokens: 0, outputTokens: 0 };
  const failed: { i: number; detail: string }[] = [];
  mapped.forEach((c, i) => {
    if (!hasStatedDate(c)) return;
    const r = verifyOnPage(events[i], pageText);
    if (r.ok) {
      c.verification = { method: 'code' };
      stats.verified++;
    } else {
      failed.push({ i, detail: `${r.failure}: ${r.detail ?? ''}` });
    }
  });
  if (!failed.length) return stats;

  if (!client) {
    for (const f of failed) mapped[f.i].verification = { method: 'failed', detail: `code check ${f.detail}; no second check (no AI key)` };
    return stats;
  }
  const items = failed.map(({ i }) => ({
    title: events[i].title, start_date: events[i].start_date, start_time: events[i].start_time,
    venue: events[i].venue, address: events[i].address,
  }));
  try {
    const res = await secondCheck(pageUrl, pageText, items, client);
    stats.inputTokens += res.inputTokens;
    stats.outputTokens += res.outputTokens;
    stats.secondChecked += failed.length;
    failed.forEach((f, k) => {
      const v = res.verdicts[k];
      if (passes(v)) {
        mapped[f.i].verification = { method: 'second_check', secondChecked: true };
        stats.secondPassed++;
        stats.verified++;
      } else {
        mapped[f.i].verification = { method: 'failed', secondChecked: true, detail: `code check ${f.detail}; second check: ${failureDetail(v)}` };
      }
    });
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    for (const f of failed) mapped[f.i].verification = { method: 'failed', detail: `code check ${f.detail}; second check failed to run: ${why}` };
  }
  return stats;
}

/** sha256 of the page's reduced text, cheap, deterministic change signal.
 *  A boilerplate-only change (nav/footer) never reaches here since reduceToText
 *  already strips that chrome before this is computed. */
export function hashText(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

const WEEKLY_INTERVAL_MS = 7 * 24 * 60 * 60 * 1_000;

/** Spec 25 §3, source-specific scheduling from sources.crawl_frequency.
 *  'nightly' is always due. 'weekly' is due when never checked or ≥7 days
 *  since its last successful check (sources.last_ok_at). 'reserve' is never
 *  auto-scheduled, mirrors Lane C's "reserve" naming (held back by default;
 *  a future manual/on-demand trigger is the only way it runs). */
export function isSourceDue(row: Pick<SourceScheduleRow, 'crawl_frequency' | 'last_ok_at'>, now: Date): boolean {
  if (row.crawl_frequency === 'reserve') return false;
  if (row.crawl_frequency !== 'weekly') return true; // 'nightly' (and any unrecognized value) defaults to due
  if (!row.last_ok_at) return true;
  return now.getTime() - new Date(row.last_ok_at).getTime() >= WEEKLY_INTERVAL_MS;
}

/** Spec 25 §3, per-run page cap, protecting the nightly job's time limit as
 *  more generic-lane sources are onboarded (Rebuild Wave 2 grows the lane to
 *  60 to 80 sites, read GENERIC_LANE_CONCURRENCY at a time). Sources
 *  due longest ago (or never checked) go first, so nothing due starves behind
 *  sources that merely sort earlier. */
export const GENERIC_LANE_PAGE_CAP = 120;

/** Rebuild Wave 2: sites read at once. Each read is mostly waiting on the
 *  site and the model, so a few in parallel keep 80 or more sites inside the
 *  nightly job's time limit. Polite fetching still spaces calls per host. */
export const GENERIC_LANE_CONCURRENCY = 5;

export function selectSourcesForRun<T extends Pick<SourceScheduleRow, 'last_ok_at'>>(
  dueSources: T[],
  cap: number = GENERIC_LANE_PAGE_CAP,
): T[] {
  return [...dueSources]
    .sort((a, b) => (a.last_ok_at ?? '').localeCompare(b.last_ok_at ?? ''))
    .slice(0, cap);
}

// Haiku 4.5 published rate (spec 25 §3, "log AI spend ... per run").
const HAIKU_INPUT_PER_M_USD = 1.0;
const HAIKU_OUTPUT_PER_M_USD = 5.0;

/** One AI-read site's outcome this run: becomes that site's source_runs row.
 *  A site whose page was unchanged (no AI read) has no entry, the same as a
 *  night the site was not due. */
export interface GenericSiteResult {
  /** sources.key, the same value its candidates carry as `source`. */
  key: string;
  startedAt: string;
  finishedAt: string;
  ok: boolean;
  error?: string;
  /** Events the AI reader returned for the page, before the gate. */
  extracted: number;
  aiCostUsd: number;
  /** Model calls the page took (more than 1 when a long answer was split). */
  calls: number;
  /** Even the smallest part of the page hit the output cap. */
  truncated: boolean;
  /** Rebuild Wave 2 (task 12): the funnel's verification counts. */
  verified: number;
  secondChecked: number;
  secondPassed: number;
}

export interface GenericLaneRunStats {
  sourcesDue: number;
  sourcesExtracted: number;
  sourcesSkippedUnchanged: number;
  sourcesDeferred: number; // due this run but cut by the page cap
  aiCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  sites: GenericSiteResult[];
}

function emptyStats(): GenericLaneRunStats {
  return {
    sourcesDue: 0, sourcesExtracted: 0, sourcesSkippedUnchanged: 0, sourcesDeferred: 0,
    aiCostUsd: 0, inputTokens: 0, outputTokens: 0, sites: [],
  };
}

/** Haiku spend for a token count, at the published rate. */
export function aiCostUsd(usage: { inputTokens: number; outputTokens: number }): number {
  return (usage.inputTokens / 1_000_000) * HAIKU_INPUT_PER_M_USD
    + (usage.outputTokens / 1_000_000) * HAIKU_OUTPUT_PER_M_USD;
}

let lastRunStats: GenericLaneRunStats = emptyStats();

/** ingest/steps/fetch.ts reads this right after adapter.fetch() to write one
 *  source_runs row per AI-read site. The SourceAdapter interface returns only
 *  RawCandidate[], so per-site bookkeeping rides this side-channel instead of
 *  widening that shared interface for one adapter. */
export function getLastGenericRunStats(): GenericLaneRunStats {
  return lastRunStats;
}

export const generic: SourceAdapter = {
  key: 'generic',
  label: 'Generic AI extraction lane',
  async fetch(_window: DateWindow): Promise<RawCandidate[]> {
    const stats = emptyStats();
    const sb = getDb();
    const { data, error } = await sb
      .from('sources')
      .select('key, url, category_hints, venue_address, crawl_frequency, last_ok_at, content_hash, status')
      .eq('lane', 'generic')
      .in('status', [...GENERIC_READ_STATUSES]);
    if (error) throw new Error(`generic lane sources read: ${error.message}`);
    const rows = (data ?? []) as SourceScheduleRow[];

    const now = new Date();
    const due = rows.filter((r) => isSourceDue(r, now));
    stats.sourcesDue = due.length;
    const selected = selectSourcesForRun(due);
    stats.sourcesDeferred = due.length - selected.length;
    if (stats.sourcesDeferred > 0) {
      console.log(`[generic] page cap (${GENERIC_LANE_PAGE_CAP}) reached, ${stats.sourcesDeferred} due source(s) deferred to a later run`);
    }
    if (!selected.length) {
      lastRunStats = stats;
      return [];
    }

    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) {
      console.log('[generic] ANTHROPIC_API_KEY not set, skipping generic-lane extraction this run');
      // Recorded as errored runs, not as nothing, so a missing key shows up as
      // silent sites in the report and the alarm instead of passing unseen.
      const at = new Date().toISOString();
      for (const row of selected) {
        if (!row.url) continue;
        stats.sites.push({
          key: row.key, startedAt: at, finishedAt: at, ok: false, error: 'ANTHROPIC_API_KEY not set',
          extracted: 0, aiCostUsd: 0, calls: 0, truncated: false, verified: 0, secondChecked: 0, secondPassed: 0,
        });
      }
      lastRunStats = stats;
      return [];
    }
    const client = new Anthropic({ apiKey, maxRetries: 1, timeout: 90_000 });

    const out: RawCandidate[] = [];
    const readSite = async (row: SourceScheduleRow): Promise<void> => {
      if (!row.url) return;
      const nowIso = new Date().toISOString();
      const site: GenericSiteResult = {
        key: row.key, startedAt: nowIso, finishedAt: nowIso, ok: false,
        extracted: 0, aiCostUsd: 0, calls: 0, truncated: false, verified: 0, secondChecked: 0, secondPassed: 0,
      };
      try {
        // The address read tonight: any {day+N} filled in. The stored url and
        // the key stay as they are; the read, the link back and the checks
        // all use this one.
        const pageUrl = expandSourceUrl(row.url, now);
        const html = await fetchHtmlPolite(pageUrl, row.key);
        const text = reduceToText(html);
        const hash = pageHash(text, pageUrl, hasDayPlaceholder(row.url));

        // A side-by-side row is read every night so every night compares.
        if (row.status !== 'shadow' && row.content_hash && row.content_hash === hash) {
          stats.sourcesSkippedUnchanged++;
          console.log(`[generic] ${row.key}: unchanged since last check, skipping extraction`);
          await sb.from('sources').update({ last_ok_at: nowIso }).eq('key', row.key);
          return;
        }

        const { events, usage, calls, truncated } = await extractEvents(pageUrl, text, client);
        const mapped = events.map((e) => toRawCandidate(e, row, pageUrl, now));
        // Rebuild Wave 2, task 1: the code check, then the one second check.
        const v = await verifyPageCandidates(events, mapped, text, pageUrl, client);
        const inputTokens = usage.inputTokens + v.inputTokens;
        const outputTokens = usage.outputTokens + v.outputTokens;
        stats.sourcesExtracted++;
        stats.inputTokens += inputTokens;
        stats.outputTokens += outputTokens;
        const cost = aiCostUsd({ inputTokens, outputTokens });
        stats.aiCostUsd += cost;
        Object.assign(site, {
          ok: true, extracted: events.length, aiCostUsd: cost, calls, truncated,
          verified: v.verified, secondChecked: v.secondChecked, secondPassed: v.secondPassed,
        });

        const withDate = mapped.filter((c) => c.startStrategy === 'ai_extracted').length;
        console.log(
          `[generic] ${row.key}: ${events.length} extracted, ${withDate} with a stated date, ${v.verified} verified`
          + ` (${v.secondPassed} of ${v.secondChecked} by the second check) ($${cost.toFixed(4)})`
          + (calls > 1 ? `, read in ${calls} calls` : '')
          + (truncated ? ', STILL CUT OFF at the output cap (some events may be missing)' : ''),
        );
        out.push(...mapped);

        await sb.from('sources').update({ content_hash: hash, last_ok_at: nowIso }).eq('key', row.key);
      } catch (err) {
        site.error = err instanceof Error ? err.message : String(err);
        console.log(`[generic] ${row.key} failed: ${site.error}`);
      }
      site.finishedAt = new Date().toISOString();
      stats.sites.push(site);
    };

    let next = 0;
    const worker = async () => {
      while (next < selected.length) await readSite(selected[next++]);
    };
    await Promise.all(Array.from({ length: Math.min(GENERIC_LANE_CONCURRENCY, selected.length) }, worker));

    lastRunStats = stats;
    console.log(
      `[generic] run summary: ${stats.sourcesExtracted} extracted, ${stats.sourcesSkippedUnchanged} unchanged-skipped, `
      + `${stats.sourcesDeferred} deferred (cap), $${stats.aiCostUsd.toFixed(4)} AI spend, `
      + `${stats.inputTokens}+${stats.outputTokens} tokens`,
    );
    return out;
  },
};
