import { describe, it, expect } from 'vitest';
import { sbDayLabel, expandSourceUrl, hasDayPlaceholder, pageHash, hashText } from './generic';

// 2026-12-03 18:00 UTC is Thursday Dec 3 in Santa Barbara.
const NOW = new Date('2026-12-03T18:00:00Z');

describe('{day+N} source urls (Rebuild Wave 2)', () => {
  it('labels a Santa Barbara day the way the Independent takes it', () => {
    expect(sbDayLabel(NOW, 0)).toBe('Thursday Dec 3, 2026');
    expect(sbDayLabel(NOW, 8)).toBe('Friday Dec 11, 2026');
    expect(sbDayLabel(NOW, 13)).toBe('Wednesday Dec 16, 2026');
  });
  it('uses the SB date, not the UTC date, late in the evening', () => {
    // 07:30 UTC on Dec 4 is still Dec 3 in Santa Barbara.
    expect(sbDayLabel(new Date('2026-12-04T07:30:00Z'), 1)).toBe('Friday Dec 4, 2026');
  });
  it('crosses a month and a year', () => {
    expect(sbDayLabel(new Date('2026-12-30T18:00:00Z'), 3)).toBe('Saturday Jan 2, 2027');
  });
  it('fills in and URL-encodes the placeholder, leaving the rest of the url', () => {
    expect(expandSourceUrl('https://www.independent.com/events/?event_date={day+8}', NOW))
      .toBe('https://www.independent.com/events/?event_date=Friday%20Dec%2011%2C%202026');
    expect(expandSourceUrl('https://example.com/events/', NOW)).toBe('https://example.com/events/');
  });
  it('refuses a day past the limit', () => {
    expect(() => expandSourceUrl('https://x.test/?d={day+14}', NOW)).toThrow(/13-day limit/);
  });
  it('hashes a dated url with the filled-in address, a plain one by text alone', () => {
    expect(hasDayPlaceholder('https://x.test/?d={day+1}')).toBe(true);
    expect(hasDayPlaceholder('https://x.test/')).toBe(false);
    expect(pageHash('text', 'https://x.test/', false)).toBe(hashText('text'));
    expect(pageHash('text', 'https://x.test/?d=A', true)).not.toBe(pageHash('text', 'https://x.test/?d=B', true));
  });
});
