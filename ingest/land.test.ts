import { describe, it, expect } from 'vitest';
import type { Candidate } from '../packages/shared/types';
import type { VenueDictEntry } from './adapters/_shared/resolveNeighborhood';
import { toThingRow } from './land';

function candidate(over: Partial<Candidate> = {}): Candidate {
  return {
    id: 'x',
    type: 'event',
    status: 'needs_review',
    title: 'Test Thing',
    tier: 1,
    happening_category: 'live_music',
    address: '123 State St',
    price_band: '$',
    time_of_day_fit: ['evening'],
    starts_at: '2026-07-20T19:00:00-07:00',
    ends_at: null,
    source_url: 'https://example.com/x',
    last_confirmed: '2026-07-13',
    start_strategy: 'exact',
    ...over,
  } as Candidate;
}

describe('toThingRow, Doc 21 Phase 4 activities self-heal', () => {
  it('fills activities[] from happening_category when the AI proposed none', () => {
    const row = toThingRow(candidate({ happening_category: 'festival_fair' }));
    expect(row.activities).toEqual(['community-festivals']);
  });

  it('unions the deterministic map with AI-proposed activities, deduped', () => {
    const row = toThingRow(
      candidate({ happening_category: 'recurring_nightlife', proposed_activities: ['live-music', 'family-kids'] }),
    );
    expect(row.activities).toEqual(expect.arrayContaining(['live-music', 'nightlife', 'family-kids']));
    expect((row.activities as string[]).length).toBe(3); // 'live-music' not duplicated
  });

  it('falls back to the deterministic map alone when proposed_activities is an empty array', () => {
    const row = toThingRow(candidate({ happening_category: 'live_music', proposed_activities: [] }));
    expect(row.activities).toEqual(['live-music']);
  });
});

const DICTIONARY: VenueDictEntry[] = [
  { name: 'SOhO Restaurant & Music Club', name_norm: 'soho restaurant music club', neighborhood: 'downtown', place_id: 'place-soho', aliases: ['SOhO'] },
];

describe('toThingRow, Doc 19 §6 Phase 5 neighborhood self-heal', () => {
  it('fills neighborhood from a confident dictionary match when the candidate has none', () => {
    const row = toThingRow(candidate({ place_id: 'place-soho', address: undefined }), DICTIONARY);
    expect(row.neighborhood).toBe('downtown');
    expect(row.nearby_zone).toBeTruthy();
  });

  it('a stronger signal overrides a weaker/wrong neighborhood the gate already set', () => {
    const row = toThingRow(candidate({ place_id: 'place-soho', address: undefined, neighborhood: 'goleta' }), DICTIONARY);
    expect(row.neighborhood).toBe('downtown');
  });

  it('does not auto-write on a street-tier (0.6) suggestion, leaves the candidate value as-is', () => {
    // The dictionary's street tier (0.6) is below the 0.75 floor. A street with
    // no block number is not in the Wave 4 street table either.
    const row = toThingRow(candidate({ address: 'State St' }), []);
    expect(row.neighborhood).toBeNull();
  });

  it('places a numbered address by the street table (Rebuild Wave 4, R2)', () => {
    const row = toThingRow(candidate({ address: '123 State St' }), []);
    expect(row.neighborhood).toBe('funk_zone');
  });

  it('defaults to an empty dictionary when none is passed (run.ts DRY_RUN preview call site)', () => {
    const row = toThingRow(candidate({ place_id: 'place-soho', address: undefined }));
    expect(row.neighborhood).toBeNull(); // no dictionary available to match place_id against
  });
});

describe('toThingRow, Rebuild Wave 1 task 10: title cleaning at landing', () => {
  it('cleans the title and lifts the venue out of "Title | Venue", keeping the id', () => {
    const row = toThingRow(candidate({ id: 'stable-id', title: 'LOTG | Goleta Valley Library' }));
    expect(row.id).toBe('stable-id');
    expect(row.title).toBe('Library on the Go');
    expect(row.venue_name).toBe('Goleta Valley Library');
  });

  it('calms a shouting title and leaves venue_name empty when there is no pipe', () => {
    const row = toThingRow(candidate({ title: 'JAZZ NIGHT AT THE PIER' }));
    expect(row.title).toBe('Jazz Night at the Pier');
    expect(row.venue_name).toBeNull();
  });

  it('keys the series on the cleaned title and venue, and only for a dated row', () => {
    const dated = toThingRow(candidate({ title: 'Recreation Swim | Los Banos del Mar' }));
    expect(dated.series_key).toBe('recreation swim :: los banos del mar');
    const undated = toThingRow(candidate({ title: 'Recreation Swim', starts_at: null }));
    expect(undated.series_key).toBeNull();
  });
});

describe('toThingRow, Rebuild Wave 1 task 10: address but no area', () => {
  it('places a row by the W4.4 area rule (here an unambiguous postcode) when nothing else could', () => {
    const row = toThingRow(candidate({ address: '1136 E Montecito St, Santa Barbara, CA 93103' }), []);
    expect(row.neighborhood).toBe('downtown');
    expect(row.nearby_zone).toBeTruthy();
  });

  it('uses a hand-seeded venue from the raw title before the postcode', () => {
    const row = toThingRow(candidate({ title: 'Lap Swim | Los Banos del Mar', address: '401 Shoreline Dr, 93103' }), []);
    expect(row.neighborhood).toBe('waterfront');
  });

  it('leaves a row it cannot place unresolved rather than guessing', () => {
    const row = toThingRow(candidate({ address: '123 Unknown Rd, Santa Barbara, CA 93101' }), []);
    expect(row.neighborhood).toBeNull();
    expect(row.nearby_zone).toBeNull();
  });

  it('never overrides an area the row already has', () => {
    const row = toThingRow(candidate({ neighborhood: 'mesa', address: '1136 E Montecito St, 93103' }), []);
    expect(row.neighborhood).toBe('mesa');
  });
});
