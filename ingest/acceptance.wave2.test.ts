// Rebuild Wave 2 acceptance checks, run end to end through the real code
// path: the AI reader's mapping, the code check, the publish rule and gate,
// the row written, and the words a card shows. The seven-night D8 check is
// read from the nightly report, not from here.

import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { toRawCandidate, verifyPageCandidates } from './adapters/generic';
import type { ExtractedEvent } from './extract';
import { checkSource } from './steps/check';
import { toThingRow } from './land';
import { resolveLeftovers } from './steps/publish';
import { cardWhen, detailWhen } from '../lib/format/eventTime';

const NOW = new Date('2026-12-03T18:00:00Z');
const row = { key: 'hall.example', url: 'https://hall.example/events', category_hints: ['community_gathering'] };

async function runPage(events: ExtractedEvent[], page: string) {
  const mapped = events.map((e) => toRawCandidate(e, row as never, row.url, NOW));
  await verifyPageCandidates(events, mapped, page, row.url, null);
  return checkSource(row.key, mapped, [], 'generic', NOW);
}

describe('Wave 2 acceptance', () => {
  it('1. a page saying "Saturday, December 12" with no time publishes as All day', async () => {
    const page = 'Holiday Craft Fair\nSaturday, December 12\nDe la Guerra Plaza, 15 E De la Guerra St, Santa Barbara\nFree';
    const { gated, drops } = await runPage([{
      title: 'Holiday Craft Fair', start_date: '2026-12-12', date_text: 'Saturday, December 12',
      venue: 'De la Guerra Plaza', address: '15 E De la Guerra St, Santa Barbara', price: 'Free', confidence: 'high',
    }], page);
    expect(drops).toEqual([]);
    expect(gated).toHaveLength(1);
    const thing = toThingRow(gated[0].cand) as { status: string; all_day: boolean; starts_at: string; ends_at: string | null; verify_method: string };
    expect(thing.status).toBe('published');
    expect(thing.all_day).toBe(true);
    expect(thing.verify_method).toBe('code');
    expect(cardWhen(thing)).toBe('All day Sat');
    expect(detailWhen(thing, NOW)).toBe('Saturday, Dec 12, All day');
  });

  it('2. an AI-read time that is not on the page is not published by the code check alone', async () => {
    const page = 'Late Show\nSaturday, December 12\nDoors 7 PM\nLobero Theatre';
    const { gated, drops } = await runPage([{
      title: 'Late Show', start_date: '2026-12-12', date_text: 'Saturday, December 12',
      start_time: '22:00', time_text: '10 PM', venue: 'Lobero Theatre', confidence: 'high',
    }], page);
    expect(gated).toHaveLength(0);
    expect(drops.map((d) => d.reason)).toEqual(['unverified']);
  });

  it('3. after the nightly pass no row is left in needs_review', async () => {
    // A stand-in database holding the kinds of row that can still be pending:
    // a trusted structured row, an AI-read row, a suggestion, a dated row with
    // no start. Every one must leave needs_review.
    const things = [
      { id: 'a', status: 'needs_review', data_confidence: 0.2, source: 'https://www.lobero.org/x', happening_tier: 1, starts_at: '2026-12-12T20:00:00-08:00' },
      { id: 'b', status: 'needs_review', data_confidence: 0.9, source: 'https://hall.example/e', happening_tier: 1, starts_at: '2026-12-12T20:00:00-08:00' },
      { id: 'c', status: 'needs_review', data_confidence: 0.9, source: 'submission:123', happening_tier: 1, starts_at: '2026-12-12T20:00:00-08:00' },
      { id: 'd', status: 'needs_review', data_confidence: 0.9, source: 'https://www.lobero.org/y', happening_tier: 1, starts_at: null },
    ];
    const sources = [
      { key: 'lobero', authority: 0.98, reliability: 1, lane: 'structured' },
      { key: 'hall.example', authority: 0.7, reliability: 1, lane: 'generic' },
    ];
    const sb = fakeDb(things, sources);
    const res = await resolveLeftovers(sb);
    expect(res.remaining).toBe(0);
    expect(things.filter((t) => t.status === 'needs_review')).toEqual([]);
    expect(things.find((t) => t.id === 'a')?.status).toBe('published');
    expect(things.filter((t) => t.status === 'draft').map((t) => t.id).sort()).toEqual(['b', 'c', 'd']);
  });
});

/** Just enough of the Supabase client for resolveLeftovers. */
function fakeDb(things: Array<Record<string, unknown>>, sources: Array<Record<string, unknown>>): SupabaseClient {
  const from = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    let patch: Record<string, unknown> | null = null;
    const api = {
      select: () => api,
      update: (p: Record<string, unknown>) => { patch = p; return api; },
      insert: async () => ({ error: null }),
      eq: (col: string, val: unknown) => { filters.push([col, val]); return api; },
      then: (resolve: (v: { data: unknown; error: null }) => void) => {
        const rows = (table === 'sources' ? sources : things).filter((r) => filters.every(([c, v]) => r[c] === v));
        if (patch) for (const r of rows) Object.assign(r, patch);
        resolve({ data: patch ? null : rows.map((r) => ({ ...r })), error: null });
      },
    };
    return api;
  };
  return { from } as unknown as SupabaseClient;
}
