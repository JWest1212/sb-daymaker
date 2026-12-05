import { describe, it, expect } from 'vitest';
import { parseIndependentDate, classifyIndependent, independentDetailLocation, hasStreetNumber } from './independent';

describe('parseIndependentDate', () => {
  it('combines a year-less date + time and stamps SB offset', () => {
    // The function infers the year (this year, or next if the date already passed
    // by > a week) relative to "now", mirror that same rule here instead of a
    // hardcoded year, so the test doesn't rot as the calendar rolls forward.
    const now = new Date();
    const year = now.getUTCFullYear();
    const guess = new Date(Date.UTC(year, 5, 27)); // June = month index 5
    const expectedYear = guess.getTime() < now.getTime() - 7 * 86_400_000 ? year + 1 : year;
    expect(parseIndependentDate('Sat, Jun 27', '2:00 PM')).toBe(`${expectedYear}-06-27T14:00:00-07:00`);
  });
  it('returns null when there is no clock time (gate will drop it)', () => {
    expect(parseIndependentDate('Sat, Jun 27', 'All Day')).toBeNull();
  });
});

describe('classifyIndependent', () => {
  it('maps event-category-* classes to a happening_category', () => {
    expect(classifyIndependent('events event-category-jazz')).toBe('live_music');
    expect(classifyIndependent('events event-category-arts-2')).toBe('arts_theater');
    expect(classifyIndependent('events event-category-wine')).toBe('food_drink_event');
    expect(classifyIndependent('events event-category-outdoors-recreation')).toBe('sports_outdoors_event');
    expect(classifyIndependent('events event-category-anniversary')).toBe('community_gathering');
  });
});

describe('independentDetailLocation (Wave 4, R2)', () => {
  it('reads the venue and street address from the page\'s Event data', () => {
    const html = `<html><head></head><body><script type="application/ld+json"> { "@context": "http://schema.org", "@type": "Event",
      "name": "Holiday Makers Market", "location": { "@type": "Place", "name": "Flow Yoga &amp; Wellness", "address": "4441 Hollister Ave" } }</script></body></html>`;
    expect(independentDetailLocation(html)).toEqual({ venue: 'Flow Yoga & Wellness', address: '4441 Hollister Ave' });
  });
  it('reads a structured address too', () => {
    const html = `<script type="application/ld+json">{"@type":"Event","location":{"name":"Lobero Theatre","address":{"streetAddress":"33 E Canon Perdido St"}}}</script>`;
    expect(independentDetailLocation(html)).toEqual({ venue: 'Lobero Theatre', address: '33 E Canon Perdido St' });
  });
  it('is null with no Event data, and ignores broken JSON', () => {
    expect(independentDetailLocation('<script type="application/ld+json">{oops</script>')).toBeNull();
    expect(independentDetailLocation('<p>nothing</p>')).toBeNull();
  });
  it('knows a street address from a bare town', () => {
    expect(hasStreetNumber('500 Anacapa Street, Santa Barbara')).toBe(true);
    expect(hasStreetNumber('Santa Barbara')).toBe(false);
    expect(hasStreetNumber('Lobero Theatre')).toBe(false);
  });
});
