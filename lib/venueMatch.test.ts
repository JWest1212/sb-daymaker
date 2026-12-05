import { describe, it, expect } from 'vitest';
import {
  scoreVenueMatch, bestVenueMatch, autoAttachVenue, VENUE_AUTO_ATTACH_LINE, extractVenueNameFromAddress,
  type MatchableVenue,
} from './venueMatch';

describe('scoreVenueMatch / bestVenueMatch', () => {
  const soho: MatchableVenue = {
    id: 'v1', place_id: 'ChIJ_soho_real', lat: 34.4208, lng: -119.6982, radius_m: 100,
    name_patterns: ['soho', 'soho restaurant'],
  };
  const bowl: MatchableVenue = {
    id: 'v2', place_id: null, lat: 34.435115, lng: -119.693409, radius_m: 200,
    name_patterns: ['santa barbara bowl', 'sb bowl'],
  };

  it('an exact place_id match scores far above a name/proximity-only match', () => {
    const exact = scoreVenueMatch(
      { title: 'Molly Miller Trio', address: '1221 State St', lat: null, lng: null, place_id: 'ChIJ_soho_real' },
      soho,
    );
    const nameOnly = scoreVenueMatch(
      { title: 'Salsa Night', address: 'SOhO Restaurant & Music Club, 1221 State St', lat: null, lng: null, place_id: null },
      soho,
    );
    expect(exact).toBeGreaterThan(nameOnly);
    expect(nameOnly).toBeGreaterThan(0);
  });

  it('matches a venue name embedded in the address, not just the title', () => {
    const score = scoreVenueMatch(
      { title: 'Jazz du Jour', address: 'soho restaurant & music club, 1221 state street', lat: null, lng: null, place_id: null },
      soho,
    );
    expect(score).toBeGreaterThan(0);
  });

  it('a proximity-only match (no name overlap) still scores within radius', () => {
    const score = scoreVenueMatch(
      { title: 'Rainbow Kitten Surprise', address: '1122 N Milpas St', lat: 34.435115, lng: -119.693409, place_id: null },
      bowl,
    );
    expect(score).toBeGreaterThan(0);
  });

  it('scores zero (no match) outside the radius with no name overlap', () => {
    const score = scoreVenueMatch(
      { title: 'Trivia Night', address: 'Lama Dog, 15 W Gutierrez St', lat: 34.30, lng: -119.85, place_id: null },
      bowl,
    );
    expect(score).toBe(0);
  });

  it('bestVenueMatch picks the higher-scoring venue and returns null on zero score', () => {
    const match = bestVenueMatch(
      { title: 'Molly Miller Trio', address: '1221 State St', lat: null, lng: null, place_id: 'ChIJ_soho_real' },
      [soho, bowl],
    );
    expect(match?.venue.id).toBe('v1');

    const noMatch = bestVenueMatch(
      { title: 'Trivia Night', address: 'Nowhere', lat: null, lng: null, place_id: null },
      [soho, bowl],
    );
    expect(noMatch).toBeNull();
  });
});

describe('autoAttachVenue (Wave 2, task 9)', () => {
  const lobero: MatchableVenue = {
    id: 'lobero', place_id: null, lat: 34.4216681, lng: -119.7000209, radius_m: 100,
    name_patterns: ['lobero'],
  };
  const granada: MatchableVenue = {
    id: 'granada', place_id: null, lat: 34.4240477, lng: -119.7045845, radius_m: 100,
    name_patterns: ['granada'],
  };
  const atLobero = { lat: 34.42167, lng: -119.70002 };

  it('attaches when the name and the location agree', () => {
    const hit = autoAttachVenue({ title: 'Jazz at the Lobero', address: null, place_id: null, ...atLobero }, [lobero, granada]);
    expect(hit?.venue.id).toBe('lobero');
    expect(hit!.score).toBeGreaterThanOrEqual(VENUE_AUTO_ATTACH_LINE);
  });

  it('never attaches on a name alone', () => {
    expect(autoAttachVenue({ title: 'Jazz at the Lobero', address: null, lat: null, lng: null, place_id: null }, [lobero])).toBeNull();
  });

  it('never attaches on a location alone', () => {
    expect(autoAttachVenue({ title: 'A Quiet Evening', address: null, place_id: null, ...atLobero }, [lobero])).toBeNull();
  });

  it('attaches to the venue where the event is, not one it names', () => {
    const hit = autoAttachVenue(
      { title: 'Granada Theatre presents a recital at the Lobero', address: null, place_id: null, ...atLobero },
      [lobero, granada],
    );
    expect(hit?.venue.id).toBe('lobero');
  });

  it('stays unmatched when two venues clear the line', () => {
    const twin: MatchableVenue = { ...lobero, id: 'lobero-annex' };
    expect(autoAttachVenue({ title: 'Jazz at the Lobero', address: null, place_id: null, ...atLobero }, [lobero, twin])).toBeNull();
  });
});

describe('extractVenueNameFromAddress', () => {
  it('extracts a leading venue-name segment, title-cased', () => {
    expect(extractVenueNameFromAddress('soho restaurant & music club, 1221 state street, santa barbara, ca'))
      .toBe('Soho Restaurant & Music Club');
    expect(extractVenueNameFromAddress('lobero theatre, 33 e. canon perdido st, santa barbara, ca 93101'))
      .toBe('Lobero Theatre');
  });
  it('returns null when the leading segment is itself a street address (starts with a number)', () => {
    expect(extractVenueNameFromAddress('40 e anapamu st, santa barbara, ca 93101')).toBeNull();
    expect(extractVenueNameFromAddress('1221 state st, santa barbara, ca 93101')).toBeNull();
  });
});
