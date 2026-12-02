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
      'ENRICH_BACKFILL', 'IMAGE_BACKFILL', 'IMAGE_BACKFILL_PUBLISHED', 'IMAGE_BACKFILL_FOOD', 'REPEAT_BACKFILL',
      'CONFIDENCE_GATE_APPLY', 'RETIRE_DRYRUN', 'RETIRE_APPLY', 'AREAS_DRYRUN', 'AREAS_BACKFILL',
      'TITLES_DRYRUN', 'TITLES_BACKFILL',
    ]) {
      expect(typeof pickMode({ [flag]: '1' }), flag).toBe('function');
    }
  });

  it('ignores the deleted one-off modes, so the nightly job runs instead', () => {
    for (const flag of [
      'WEIGHT_BACKFILL', 'VOICE_BACKFILL', 'VENUE_SEED', 'CONFIDENCE_DRYRUN', 'CONFIDENCE_BACKFILL',
      'CONFIDENCE_GATE_SHADOW', 'CONFIDENCE_RESCUE', 'EVENT_KEY_DRYRUN', 'EVENT_KEY_BACKFILL',
      'DEDUPE_VENUE_SHADOW', 'DEDUPE_ADJUDICATE_SHADOW', 'EVENT_SOURCES_BACKFILL', 'CIVIC_DRYRUN',
      'CIVIC_BACKFILL', 'HERO_ELIGIBLE_DRYRUN', 'HERO_ELIGIBLE_APPLY', 'RECAT_MEALS_DRYRUN',
      'RECAT_MEALS_APPLY', 'SERIES_DRYRUN', 'SERIES_BACKFILL',
    ]) {
      expect(pickMode({ [flag]: '1' }), flag).toBeNull();
    }
  });

  it('checks the flags in their old order', () => {
    const enrichOnly = pickMode({ ENRICH_BACKFILL: '1' });
    expect(pickMode({ ENRICH_BACKFILL: '1', IMAGE_BACKFILL: '1' })).toBe(enrichOnly);
  });
});
