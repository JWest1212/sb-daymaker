// ingest/secondCheck.ts
//
// Rebuild Wave 2, task 1 (C3): the one second AI check. An AI-read event that
// fails the code check (ingest/verify.ts) gets exactly one more look: Haiku
// reads the same page text and answers three questions per event.
//
//   date_real   the page states this date (and this time, when one was given)
//               for this event
//   venue_real  the page states where it happens (or it is the page's own venue)
//   duplicate   it repeats another event in the list
//
// Pass (date_real, venue_real, not duplicate) publishes. Anything else drops
// with a reason and is counted. Nothing waits for a person.
//
// One call per page, for all of that page's failures together, so the page
// text is paid for once. Runs only in the nightly batch, never per visitor.

import type Anthropic from '@anthropic-ai/sdk';
import type { MessagesClient } from './extract';

const MODEL = 'claude-haiku-4-5';
const MAX_OUTPUT_TOKENS = 2_048;

export interface SecondCheckItem {
  title: string;
  start_date?: string;
  start_time?: string;
  venue?: string;
  address?: string;
}

export interface SecondCheckVerdict {
  date_real: boolean;
  venue_real: boolean;
  duplicate: boolean;
  note?: string;
}

export interface SecondCheckResult {
  /** Same order and length as the items asked about. A missing answer reads
   *  as a fail (all three false), never as a pass. */
  verdicts: SecondCheckVerdict[];
  inputTokens: number;
  outputTokens: number;
}

export const SECOND_CHECK_SYSTEM = `You double-check events another reader pulled from a Santa Barbara web page.

For each numbered event, answer from the page text only:
- date_real: true only if the page states this exact date for this event, and, when a time is
  listed for the event below, also this exact time. A weekday alone, a relative phrase, or a
  date that belongs to a different event is false.
- venue_real: true only if the page states where this event happens, or the page is clearly
  the event's own venue's page.
- duplicate: true if this event is the same happening as an earlier event in the list (same
  thing, same date), even under a slightly different title.

Never guess. When unsure, answer false for date_real or venue_real. Respond by calling the
second_check tool with one answer per event, in order.`;

export const secondCheckTool: Anthropic.Tool = {
  name: 'second_check',
  description: 'One verdict per numbered event, in order.',
  strict: true,
  input_schema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      verdicts: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          properties: {
            n: { type: 'integer', description: 'the event number' },
            date_real: { type: 'boolean' },
            venue_real: { type: 'boolean' },
            duplicate: { type: 'boolean' },
            note: { type: 'string', description: 'a few words on any false answer' },
          },
          required: ['n', 'date_real', 'venue_real', 'duplicate'],
        },
      },
    },
    required: ['verdicts'],
  },
};

export function buildSecondCheckMessage(url: string, pageText: string, items: SecondCheckItem[]): string {
  const list = items
    .map((it, i) => {
      const when = [it.start_date, it.start_time].filter(Boolean).join(' at ') || 'no date';
      const where = it.venue || it.address || 'no venue given';
      return `${i + 1}. ${it.title} | ${when} | ${where}`;
    })
    .join('\n');
  return `Source page: ${url}\n\nEvents to check:\n${list}\n\nPage text:\n${pageText}`;
}

const FAIL: SecondCheckVerdict = { date_real: false, venue_real: false, duplicate: false, note: 'no answer' };

/** True when a verdict publishes. */
export function passes(v: SecondCheckVerdict): boolean {
  return v.date_real && v.venue_real && !v.duplicate;
}

/** The drop reason detail for a failed verdict, in plain words. */
export function failureDetail(v: SecondCheckVerdict): string {
  const parts: string[] = [];
  if (!v.date_real) parts.push('date not confirmed');
  if (!v.venue_real) parts.push('venue not confirmed');
  if (v.duplicate) parts.push('duplicate');
  return parts.join(', ') + (v.note ? ` (${v.note})` : '');
}

export async function secondCheck(
  url: string,
  pageText: string,
  items: SecondCheckItem[],
  client: MessagesClient,
): Promise<SecondCheckResult> {
  if (!items.length) return { verdicts: [], inputTokens: 0, outputTokens: 0 };
  const res = await client.messages.create({
    model: MODEL,
    max_tokens: MAX_OUTPUT_TOKENS,
    system: SECOND_CHECK_SYSTEM,
    tools: [secondCheckTool],
    tool_choice: { type: 'tool', name: 'second_check' },
    messages: [{ role: 'user', content: buildSecondCheckMessage(url, pageText, items) }],
  });
  const block = res.content.find((b) => b.type === 'tool_use');
  const raw = block && block.type === 'tool_use' ? (block.input as { verdicts?: unknown }).verdicts : undefined;
  const byN = new Map<number, SecondCheckVerdict>();
  if (Array.isArray(raw)) {
    for (const v of raw as (SecondCheckVerdict & { n?: number })[]) {
      if (typeof v?.n !== 'number') continue;
      byN.set(v.n, {
        date_real: v.date_real === true,
        venue_real: v.venue_real === true,
        duplicate: v.duplicate === true,
        ...(v.note ? { note: String(v.note).slice(0, 200) } : {}),
      });
    }
  }
  return {
    verdicts: items.map((_, i) => byN.get(i + 1) ?? FAIL),
    inputTokens: res.usage.input_tokens,
    outputTokens: res.usage.output_tokens,
  };
}
