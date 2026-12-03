// ingest/extract.ts
//
// Data Arch Redesign 25, Phase 1, the generic AI extraction lane's core
// function: reduce a fetched page to clean text, then ask Haiku (batch,
// forced tool-call, strict schema) what events are literally stated on it.
//
// TRUST RULE (Doc 16 §2.3 / spec 25 §4): everything this returns is a
// CANDIDATE, never a fact. Nothing in this file writes to the database or
// decides publish status, ingest/publishGate.ts's requireStructuredLane
// already refuses to auto-publish anything from lane='generic', so the
// firewall is enforced by code that exists independent of this file. This
// module's only job is: page in, candidate events out.

import * as cheerio from 'cheerio';
import Anthropic from '@anthropic-ai/sdk';

const MODEL = 'claude-haiku-4-5';

// Keeps the AI payload bounded (spec 25 §2 step 3 / §3). Rebuild Wave 2 raised
// it from 6,000: listing pages were cut off after their first dozen events.
// About 5,000 input tokens at most, a fraction of a cent per page.
export const MAX_TEXT_CHARS = 20_000;

export interface ExtractedEvent {
  title: string;
  start_date?: string;
  start_time?: string;
  /** Rebuild Wave 2 (D3): the page's own words for the date and the time,
   *  copied exactly, so ingest/verify.ts can check them in code. */
  date_text?: string;
  time_text?: string;
  end?: string;
  venue?: string;
  address?: string;
  price?: string;
  url?: string;
  /** Model's own read on how plainly the date/time/venue were stated. */
  confidence: 'high' | 'low';
}

/**
 * Strip nav/boilerplate tags and collapse whitespace, so the page's visible
 * text goes to the model instead of the raw HTML. Deliberately simple (no
 * main-content heuristics beyond removing structural chrome), good enough
 * for a Phase 1 accuracy check; revisit if sample results show it's pulling
 * in menu/footer noise the model can't filter itself.
 */
export function reduceToText(html: string): string {
  const $ = cheerio.load(html);
  $('script, style, noscript, svg, iframe, form, nav, header, footer').remove();
  $('[aria-hidden="true"]').remove();
  const raw = $('body').text() || $.root().text();
  const collapsed = raw
    .replace(/[ \t]+/g, ' ')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
  return collapsed.slice(0, MAX_TEXT_CHARS);
}

export const EXTRACT_SYSTEM = `You extract events from the text of a Santa Barbara venue or organization's web page.

Return ONLY events that are literally stated on the page. Never invent, infer, or guess a
date, time, venue, address, or price that isn't written on the page. If a field isn't stated,
omit it rather than guessing at it. A page describing a single recurring or ongoing offering
with no specific date (e.g. "open mic every Thursday") may still be returned with start_date
omitted.

For every event with a start_date, set date_text to the exact words on the page that state
that date, copied character for character (for example "Saturday, December 12" or "12/12").
For every event with a start_time, set time_text the same way (for example "7:30 PM" or
"Doors 6:30 / Show 7:30"). Never reword, reformat or combine them; if you cannot point to
the exact words, omit start_date or start_time instead. If the page states a date but no
clock time, give start_date and date_text and omit start_time: never guess a time. For an
event that runs over several days, set end to its last day as YYYY-MM-DD.

Mark confidence "high" only when the date, time, and venue are stated plainly and
unambiguously. Mark confidence "low" whenever any of those was ambiguous, partial, relative
("next Friday" without a stated date), or you are not fully sure you read it correctly.

Return only events that take place on the Santa Barbara South Coast: Santa Barbara, Goleta,
Isla Vista, Hope Ranch, Montecito, Summerland and Carpinteria. Leave out events the page
places anywhere else (for example Ventura, Ojai, Oxnard, Camarillo, Solvang, Santa Ynez,
Lompoc, Santa Maria or Los Angeles) and events that are online only.

If the page has no events at all (e.g. it's a homepage, an about page, or a menu), call the
tool with an empty events array.

Respond by calling the extract_events tool. Nothing else.`;

export const extractTool: Anthropic.Tool = {
  name: 'extract_events',
  description: 'Return every distinct event literally stated on this page, or an empty array if none.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      events: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            title: { type: 'string' },
            start_date: { type: 'string', description: 'ISO 8601 date (YYYY-MM-DD) if a specific date is stated' },
            start_time: { type: 'string', description: '24h HH:MM local time if stated' },
            date_text: { type: 'string', description: 'the exact words on the page that state start_date, copied character for character' },
            time_text: { type: 'string', description: 'the exact words on the page that state start_time, copied character for character' },
            end: { type: 'string', description: 'ISO date or date+time if an explicit end is stated' },
            venue: { type: 'string' },
            address: { type: 'string' },
            price: { type: 'string', description: 'as stated on the page, e.g. "$15", "Free", "$20-$35"' },
            url: { type: 'string', description: 'event-specific URL if the page links to one' },
            confidence: { type: 'string', enum: ['high', 'low'] },
          },
          required: ['title', 'confidence'],
        },
      },
    },
    required: ['events'],
  },
};

export function buildExtractUserMessage(url: string, text: string): string {
  return `Source page: ${url}\n\nPage text:\n${text}`;
}

export interface ExtractUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ExtractResult {
  events: ExtractedEvent[];
  usage: ExtractUsage;
  /** How many model calls the page took (1 unless an answer was cut off). */
  calls: number;
  /** True when even the smallest part still hit the output cap, so some
   *  events on the page may be missing. Logged by the caller. */
  truncated: boolean;
}

/** Output cap per call. Haiku 4.5 allows far more; 8,192 leaves room for a
 *  long listings page while keeping a runaway answer cheap (Rebuild Wave 1, R08). */
export const MAX_OUTPUT_TOKENS = 8_192;
/** How many times a cut-off page may be halved: at most 2^3 = 8 parts. */
export const MAX_SPLIT_DEPTH = 3;

/** Split page text roughly in half at a line break (or a space), never inside
 *  a word, so an event listing is not cut through its middle when avoidable. */
export function splitText(text: string): [string, string] {
  const mid = Math.floor(text.length / 2);
  const window = Math.floor(text.length / 4);
  const nearest = (ch: string): number => {
    const after = text.indexOf(ch, mid);
    const before = text.lastIndexOf(ch, mid);
    const candidates = [after, before].filter((i) => i > 0 && i < text.length - 1 && Math.abs(i - mid) <= window);
    if (!candidates.length) return -1;
    return candidates.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  };
  let cut = nearest('\n');
  if (cut < 0) cut = nearest(' ');
  if (cut < 0) cut = mid;
  return [text.slice(0, cut).trim(), text.slice(cut).trim()];
}

function dedupeKeyPart(s: string | undefined): string {
  return (s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Merge events read from several parts of one page, keeping the first of any
 *  that share a title and a start (date and time). */
export function mergeExtractedEvents(lists: ExtractedEvent[][]): ExtractedEvent[] {
  const seen = new Set<string>();
  const out: ExtractedEvent[] = [];
  for (const list of lists) {
    for (const e of list) {
      const key = `${dedupeKeyPart(e.title)}|${dedupeKeyPart(e.start_date)}|${dedupeKeyPart(e.start_time)}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(e);
    }
  }
  return out;
}

/** The one piece of the SDK this module touches, so tests can pass a fake. */
export interface MessagesClient {
  messages: { create: (body: Anthropic.MessageCreateParamsNonStreaming) => Promise<Anthropic.Message> };
}

interface OneCall {
  events: ExtractedEvent[];
  usage: ExtractUsage;
  truncated: boolean;
}

async function extractOnce(url: string, text: string, client: MessagesClient): Promise<OneCall> {
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: EXTRACT_SYSTEM,
    tools: [extractTool],
    tool_choice: { type: 'tool', name: 'extract_events' },
    messages: [{ role: 'user', content: buildExtractUserMessage(url, text) }],
  });
  const usage: ExtractUsage = { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
  const truncated = res.stop_reason === 'max_tokens';
  const block = res.content.find((b) => b.type === 'tool_use');
  const raw = block && block.type === 'tool_use' ? (block.input as { events?: unknown }).events : undefined;
  const events = Array.isArray(raw) ? (raw as ExtractedEvent[]).filter((e) => e && typeof e.title === 'string') : [];
  return { events, usage, truncated };
}

/** One page's reduced text in, its events out. Pure I/O wrapper: the caller
 *  owns the client. Returns token usage summed over every call so callers can
 *  track AI spend (spec 25 §3).
 *
 *  Rebuild Wave 1 (R08): a long page used to hit the old 2,048-token cap and
 *  silently lose its later events. Now an answer cut off by the cap
 *  (stop_reason 'max_tokens') is thrown away and the page text is halved and
 *  read in parts, recursively up to MAX_SPLIT_DEPTH, and the parts' events
 *  merged by title and start. If the smallest part is still cut off, its
 *  events are kept except the last (likely half-written) one, and the result
 *  says truncated so the run log shows it. */
export async function extractEvents(
  url: string,
  text: string,
  client: MessagesClient,
  depth = 0,
): Promise<ExtractResult> {
  const once = await extractOnce(url, text, client);
  if (!once.truncated) {
    return { events: once.events.map((e) => ({ ...e, url: e.url || url })), usage: once.usage, calls: 1, truncated: false };
  }

  const [a, b] = splitText(text);
  if (depth >= MAX_SPLIT_DEPTH || !a || !b) {
    const kept = once.events.slice(0, -1);
    return { events: kept.map((e) => ({ ...e, url: e.url || url })), usage: once.usage, calls: 1, truncated: true };
  }

  const parts = [
    await extractEvents(url, a, client, depth + 1),
    await extractEvents(url, b, client, depth + 1),
  ];
  return {
    events: mergeExtractedEvents(parts.map((p) => p.events)),
    usage: {
      inputTokens: once.usage.inputTokens + parts[0].usage.inputTokens + parts[1].usage.inputTokens,
      outputTokens: once.usage.outputTokens + parts[0].usage.outputTokens + parts[1].usage.outputTokens,
    },
    calls: 1 + parts[0].calls + parts[1].calls,
    truncated: parts[0].truncated || parts[1].truncated,
  };
}
