// ingest/steps/steps.test.ts
//
// Rebuild Wave 1 (T9): the pure pieces of the split nightly job.

import { describe, it, expect } from 'vitest';
import { skipReason } from './fetch';
import { checkSource, type Gated } from './check';
import { attributeDedupe } from './dedupe';
import { pickMode } from '../modes';
import { FALLBACK_VENUES } from '../gate';
import type { DropRecord } from '../dedupe';
import type { Candidate, RawCandidate } from '../../packages/shared/types';

describe('fetch: skipReason', () => {
  it('reads an active source, and one with no row in the table', () => {
    expect(skipReason('active')).toBeNull();
    expect(skipReason(undefined)).toBeNull();
  });

  it('skips retired and paused sources with a plain reason', () => {
    expect(skipReason('retired')).toBe('retired, no longer read');
    expect(skipReason('paused')).toBe('paused by hand in the cockpit');
    expect(skipReason('broken')).toContain("'broken'");
  });
});

const raw: RawCandidate = {
  source: 'https://example.com/x',
  sourceUrl: 'https://example.com/x',
  title: 'A Thing',
  address: '100 State St, Santa Barbara, CA',
  tier: 1,
  category: 'live_music',
  type: 'event',
  startISO: '2026-07-04T20:00:00-07:00',
  startStrategy: 'structured',
};

describe('check: checkSource', () => {
  it('passes a good candidate and charges a gate drop to its source', () => {
    const { gated, drops } = checkSource('soho', [
      raw,
      { ...raw, title: 'Open Mic Night', startISO: undefined, startStrategy: 'none' },
    ], FALLBACK_VENUES);
    expect(gated).toHaveLength(1);
    expect(gated[0].sourceKey).toBe('soho');
    expect(gated[0].cand.title).toBe('A Thing');
    expect(drops).toHaveLength(1);
    expect(drops[0]).toMatchObject({ source: 'soho', reason: 'no_start', title: 'Open Mic Night' });
  });

  it('fills an address from the venue list when the source named only the venue', () => {
    const { gated } = checkSource('x', [{ ...raw, address: undefined, venueName: 'Santa Barbara Bowl' }], FALLBACK_VENUES);
    expect(gated[0].cand.address).toContain('Milpas');
  });
});

describe('dedupe: attributeDedupe', () => {
  const cand = (id: string, title: string, source_url: string) => ({ id, title, source_url }) as Candidate;
  // Two sources on the SAME host: attribution goes by the exact page and
  // title, not the host, so neither is charged for the other's repeats.
  const gated: Gated[] = [
    { sourceKey: 'ucsb_arts', cand: cand('a', 'Concert', 'https://www.ucsb.edu/events/1') },
    { sourceKey: 'ucsb_news', cand: cand('b', 'Lecture', 'https://www.ucsb.edu/events/2') },
    { sourceKey: 'ucsb_news', cand: cand('c', 'Talk', 'https://www.ucsb.edu/events/3') },
  ];

  it('charges each dedupe drop to the source that fetched it', () => {
    const drops: DropRecord[] = [
      { source: 'ucsb.edu', title: 'Lecture', source_url: 'https://www.ucsb.edu/events/2', reason: 'duplicate' } as DropRecord,
      { source: 'other', title: 'Unknown', source_url: 'https://nowhere.test/1', reason: 'duplicate' } as DropRecord,
    ];
    const { dropsBySource, landedBySource } = attributeDedupe(gated, drops, [gated[0].cand, gated[2].cand]);
    expect(dropsBySource.get('ucsb_news')).toHaveLength(1);
    expect(dropsBySource.get('ucsb_arts')).toBeUndefined();
    // A drop it cannot place stays under the drop's own source.
    expect(dropsBySource.get('other')).toHaveLength(1);
    expect(landedBySource.get('ucsb_arts')).toBe(1);
    expect(landedBySource.get('ucsb_news')).toBe(1);
  });
});

describe('modes: pickMode', () => {
  it('runs the nightly job when no flag is set', () => {
    expect(pickMode({})).toBeNull();
    expect(pickMode({ ENRICH_BACKFILL: '0', DRY_RUN: '1', DIRECTIVE_ID: 'abc' })).toBeNull();
  });

  it('keeps the modes still in use', () => {
    for (const flag of [
      'ENRICH_BACKFILL', 'CONFIDENCE_GATE_APPLY', 'RETIRE_DRYRUN', 'RETIRE_APPLY', 'AREAS_DRYRUN', 'AREAS_BACKFILL',
      'TITLES_DRYRUN', 'TITLES_BACKFILL',
    ]) {
      expect(typeof pickMode({ [flag]: '1' }), flag).toBe('function');
    }
    expect(typeof pickMode({ STORED_PHOTOS: 'dry-run' })).toBe('function');
    expect(pickMode({ STORED_PHOTOS: '1' })).toBeNull();
  });

  it('ignores the deleted one-off modes, so the nightly job runs instead', () => {
    for (const flag of [
      'WEIGHT_BACKFILL', 'VOICE_BACKFILL', 'VENUE_SEED', 'CONFIDENCE_DRYRUN', 'CONFIDENCE_BACKFILL',
      'CONFIDENCE_GATE_SHADOW', 'CONFIDENCE_RESCUE', 'EVENT_KEY_DRYRUN', 'EVENT_KEY_BACKFILL',
      'DEDUPE_VENUE_SHADOW', 'DEDUPE_ADJUDICATE_SHADOW', 'EVENT_SOURCES_BACKFILL', 'CIVIC_DRYRUN',
      'CIVIC_BACKFILL', 'HERO_ELIGIBLE_DRYRUN', 'HERO_ELIGIBLE_APPLY', 'RECAT_MEALS_DRYRUN',
      'RECAT_MEALS_APPLY', 'SERIES_DRYRUN', 'SERIES_BACKFILL',
      // Rebuild Wave 4, section 6.4: the image backfills are gone.
      'IMAGE_BACKFILL', 'IMAGE_BACKFILL_PUBLISHED', 'IMAGE_BACKFILL_FOOD', 'REPEAT_BACKFILL',
    ]) {
      expect(pickMode({ [flag]: '1' }), flag).toBeNull();
    }
  });

  it('checks the flags in their old order', () => {
    const enrichOnly = pickMode({ ENRICH_BACKFILL: '1' });
    expect(pickMode({ ENRICH_BACKFILL: '1', RETIRE_APPLY: '1' })).toBe(enrichOnly);
  });
});

// Rebuild Wave 2, task 1 (C3, C8, C9): no review queue, publish or drop.
describe('check: the Wave 2 publish rule', () => {
  const base: RawCandidate = {
    source: 'site.example', sourceUrl: 'https://site.example/events', title: 'Brass Night',
    address: '100 State St, Santa Barbara, CA', tier: 1, category: 'live_music', type: 'event',
    startISO: '2099-12-12T19:30:00-08:00', startStrategy: 'ai_extracted',
  };

  it('drops a listing whose venue or address is in another town (Wave 4, R2)', () => {
    const items: RawCandidate[] = [
      { ...base, venueName: 'Ojai Art Center Theater', address: '113 S. Montgomery st., Ojai, CA', verification: { method: 'code' } },
      { ...base, venueName: 'The Getty Center', address: 'The Getty Center', verification: { method: 'code' } },
      { ...base, title: 'Ojai Valley Songs', verification: { method: 'code' } },
      { ...base, title: 'Mission Hike', address: 'SB Mission, Laguna & Los Olivos St, Santa Barbara, CA', verification: { method: 'code' } },
    ];
    const { gated, drops, tally } = checkSource('site.example', items, FALLBACK_VENUES, 'generic');
    expect(drops.map((d) => d.reason)).toEqual(['out_of_area', 'out_of_area']);
    expect(tally.dropReasons.out_of_area).toBe(2);
    expect(gated.map((g) => g.cand.title)).toEqual(['Ojai Valley Songs', 'Mission Hike']);
  });

  it('publishes an AI-read event the code check verified', () => {
    const { gated, tally } = checkSource('site.example', [{ ...base, verification: { method: 'code' } }], FALLBACK_VENUES, 'generic');
    expect(gated).toHaveLength(1);
    expect(gated[0].cand).toMatchObject({ status: 'published', verify_method: 'code' });
    expect(tally.verified).toBe(1);
  });

  it('never publishes an AI-read time that is not on the page on the code check alone', () => {
    const { gated, drops, tally } = checkSource('site.example', [{ ...base }], FALLBACK_VENUES, 'generic');
    expect(gated).toHaveLength(0);
    expect(drops[0].reason).toBe('unverified');
    expect(tally.dropReasons).toEqual({ unverified: 1 });
  });

  it('drops a failed second check with its reason and counts the second check', () => {
    const r = { ...base, verification: { method: 'failed' as const, secondChecked: true, detail: 'time_not_on_page; second check: date not confirmed' } };
    const { drops, tally } = checkSource('site.example', [r], FALLBACK_VENUES, 'generic');
    expect(drops[0]).toMatchObject({ reason: 'unverified', detail: r.verification.detail });
    expect(tally).toMatchObject({ secondChecked: 1, secondPassed: 0 });
  });

  it('publishes a second-check pass and counts it', () => {
    const r = { ...base, verification: { method: 'second_check' as const, secondChecked: true } };
    const { gated, tally } = checkSource('site.example', [r], FALLBACK_VENUES, 'generic');
    expect(gated[0].cand.verify_method).toBe('second_check');
    expect(tally).toMatchObject({ verified: 1, secondChecked: 1, secondPassed: 1 });
  });

  it('publishes a recurring rhythm from a trusted structured source straight away (C8)', () => {
    const rhythm: RawCandidate = {
      ...base, source: 'nightlifeRhythms', tier: 2, startISO: undefined, startStrategy: 'none',
      recurring: [{ day_of_week: 4, start_time: '21:00', frequency: 'weekly' }],
    } as RawCandidate;
    const { gated } = checkSource('nightlifeRhythms', [rhythm], FALLBACK_VENUES, 'structured');
    expect(gated[0].cand).toMatchObject({ status: 'published', tier: 2, verify_method: 'source' });
  });

  it('a public suggestion never publishes without verification (C9)', () => {
    const sub: RawCandidate = { ...base, source: 'submission', sourceUrl: 'submission:1', startStrategy: 'server_detail' };
    expect(checkSource('submission', [sub], FALLBACK_VENUES, 'structured').drops[0].reason).toBe('unverifiable_submission');
    const verified = { ...sub, verification: { method: 'code' as const } };
    expect(checkSource('submission', [verified], FALLBACK_VENUES, 'structured').gated).toHaveLength(1);
    const place: RawCandidate = { ...sub, tier: 3, type: 'place', startISO: undefined, startStrategy: 'none', reasonToGo: 'Good tacos', verification: { method: 'code' } };
    expect(checkSource('submission', [place], FALLBACK_VENUES, 'structured').drops[0].reason).toBe('not_trusted');
  });
});
