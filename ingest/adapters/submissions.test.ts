import { describe, it, expect } from 'vitest';
import { parseSubmissionWhen } from './submissions';

describe('parseSubmissionWhen, only accepts an explicit date + clock time', () => {
  it('parses a well-formed submitter time', () => {
    expect(parseSubmissionWhen('July 4, 2026 at 7:00 PM')).toBe('2026-07-04T19:00:00-07:00');
    expect(parseSubmissionWhen('Dec 9, 2026 8:30pm')).toBe('2026-12-09T20:30:00-08:00');
  });
  it('refuses vague prose (gate then drops the event)', () => {
    expect(parseSubmissionWhen('Saturday at 8-ish')).toBeNull();
    expect(parseSubmissionWhen('this weekend')).toBeNull();
    expect(parseSubmissionWhen('July 4th, 7pm')).toBeNull(); // no explicit year
    expect(parseSubmissionWhen('')).toBeNull();
    expect(parseSubmissionWhen(undefined)).toBeNull();
  });
});

import { parseSubmittedWhen, firstUrl, verifySubmissionOnPage } from './submissions';

const NOW = new Date('2026-12-03T18:00:00Z');

describe('parseSubmittedWhen (Rebuild Wave 2, C9)', () => {
  it('reads a stated month and day, using the next such day when no year is given', () => {
    expect(parseSubmittedWhen('Saturday, December 12', NOW)).toEqual({ date: { y: 2026, m: 12, d: 12 } });
    expect(parseSubmittedWhen('Jan 9', NOW)?.date).toEqual({ y: 2027, m: 1, d: 9 });
  });
  it('keeps a stated year and reads a clock time', () => {
    const w = parseSubmittedWhen('Dec 9, 2026 8:30pm', NOW);
    expect(w?.date).toEqual({ y: 2026, m: 12, d: 9 });
    expect(w?.time).toMatchObject({ hh: 20, mm: 30, ambiguous: false });
  });
  it('marks a time with no am or pm as ambiguous', () => {
    expect(parseSubmittedWhen('December 12 at 7:30', NOW)?.time).toMatchObject({ hh: 7, mm: 30, ambiguous: true });
  });
  it('returns null with no calendar date', () => {
    expect(parseSubmittedWhen('this weekend', NOW)).toBeNull();
    expect(parseSubmittedWhen('Saturday at 8-ish', NOW)).toBeNull();
    expect(parseSubmittedWhen(undefined, NOW)).toBeNull();
  });
});

describe('firstUrl', () => {
  it('finds a link pasted in the notes', () => {
    expect(firstUrl('Tickets at https://lobero.org/events/x, see you there')).toBe('https://lobero.org/events/x');
    expect(firstUrl('no link here')).toBeUndefined();
  });
});

describe('verifySubmissionOnPage', () => {
  const page = 'Holiday Concert. Saturday, December 12, 2026. Doors 6:30 pm, show 7:30 pm. Lobero Theatre.';
  it('passes when the date and time are on the page', () => {
    expect(verifySubmissionOnPage(page, { date: { y: 2026, m: 12, d: 12 }, time: { hh: 19, mm: 30, ambiguous: false } }))
      .toEqual({ ok: true, time: { hh: 19, mm: 30 } });
  });
  it('passes a date-only suggestion on the date alone', () => {
    expect(verifySubmissionOnPage(page, { date: { y: 2026, m: 12, d: 12 } }).ok).toBe(true);
  });
  it('settles a time with no am or pm from the page', () => {
    expect(verifySubmissionOnPage(page, { date: { y: 2026, m: 12, d: 12 }, time: { hh: 7, mm: 30, ambiguous: true } }))
      .toEqual({ ok: true, time: { hh: 19, mm: 30 } });
  });
  it('fails when the time is not on the page, so it never publishes on the code check', () => {
    const r = verifySubmissionOnPage(page, { date: { y: 2026, m: 12, d: 12 }, time: { hh: 21, mm: 0, ambiguous: false } });
    expect(r.ok).toBe(false);
    expect(r.detail).toMatch(/time is not on the linked page/);
  });
  it('fails when the date is not on the page', () => {
    expect(verifySubmissionOnPage(page, { date: { y: 2026, m: 12, d: 13 } }).ok).toBe(false);
  });
});
