import { describe, expect, it } from 'vitest';
import {
  appearsOnPage, parseDateText, parseTimeText, verifyOnPage, pageStatesDate, pageStatesTime,
} from './verify';

const PAGE = `Upcoming at the Hall
Saturday, December 12
Holiday Brass Quintet
Doors 6:30 PM · Show 7:30 PM · $25
Sun., Dec. 13 · Family Craft Morning · 10am-noon
Friday 12/18 Open Mic, 8-11pm`;

describe('parseDateText', () => {
  it('reads the common written forms', () => {
    expect(parseDateText('Saturday, December 12')).toEqual({ m: 12, d: 12 });
    expect(parseDateText('Dec. 13, 2026')).toEqual({ m: 12, d: 13, y: 2026 });
    expect(parseDateText('12th of December')).toEqual({ m: 12, d: 12 });
    expect(parseDateText('Friday 12/18')).toEqual({ m: 12, d: 18 });
    expect(parseDateText('2026-12-12')).toEqual({ y: 2026, m: 12, d: 12 });
  });
  it('never fills in a missing day', () => {
    expect(parseDateText('December')).toBeNull();
    expect(parseDateText('Dec 120')).toBeNull();
  });
});

describe('parseTimeText', () => {
  it('reads am and pm, words, ranges and 24h', () => {
    expect(parseTimeText('Show 7:30 PM')).toEqual({ hh: 19, mm: 30, ambiguous: false });
    expect(parseTimeText('7 p.m.')).toEqual({ hh: 19, mm: 0, ambiguous: false });
    expect(parseTimeText('noon')).toEqual({ hh: 12, mm: 0, ambiguous: false });
    expect(parseTimeText('8-11pm')).toEqual({ hh: 20, mm: 0, ambiguous: false });
    expect(parseTimeText('11-2pm')).toEqual({ hh: 11, mm: 0, ambiguous: false });
    expect(parseTimeText('19:30')).toEqual({ hh: 19, mm: 30, ambiguous: false });
    expect(parseTimeText('Show 7:30')).toEqual({ hh: 7, mm: 30, ambiguous: true });
  });
});

describe('verifyOnPage (the D3 code check)', () => {
  it('passes a date and time quoted from the page that say what the reader returned', () => {
    const r = verifyOnPage({ start_date: '2026-12-12', start_time: '19:30', date_text: 'Saturday, December 12', time_text: 'Show 7:30 PM' }, PAGE);
    expect(r.ok).toBe(true);
  });

  it('passes a date-only event on the date alone (it publishes as All day)', () => {
    expect(verifyOnPage({ start_date: '2026-12-12', date_text: 'Saturday, December 12' }, PAGE).ok).toBe(true);
  });

  it('fails a time string that is not on the page', () => {
    const r = verifyOnPage({ start_date: '2026-12-12', start_time: '20:00', date_text: 'Saturday, December 12', time_text: '8:00 PM' }, PAGE);
    expect(r).toMatchObject({ ok: false, failure: 'time_not_on_page' });
  });

  it('fails a real quote that says a different time than the reader returned', () => {
    const r = verifyOnPage({ start_date: '2026-12-12', start_time: '20:00', date_text: 'Saturday, December 12', time_text: 'Show 7:30 PM' }, PAGE);
    expect(r).toMatchObject({ ok: false, failure: 'time_quote_mismatch' });
  });

  it('fails a real date quote that is not the returned date', () => {
    const r = verifyOnPage({ start_date: '2026-12-19', date_text: 'Saturday, December 12' }, PAGE);
    expect(r).toMatchObject({ ok: false, failure: 'date_quote_mismatch' });
  });

  it('fails when the reader gave no quote at all', () => {
    expect(verifyOnPage({ start_date: '2026-12-12', start_time: '19:30' }, PAGE)).toMatchObject({ ok: false, failure: 'no_date_quote' });
    expect(verifyOnPage({ start_date: '2026-12-12', start_time: '19:30', date_text: 'Saturday, December 12' }, PAGE))
      .toMatchObject({ ok: false, failure: 'no_time_quote' });
  });

  it('ignores case, spacing and dash style when looking for the quote', () => {
    expect(appearsOnPage('sun.,  dec. 13', PAGE)).toBe(true);
    expect(appearsOnPage(`10am${String.fromCharCode(0x2013)}noon`, PAGE)).toBe(true);
  });

  it('accepts a quote with no am or pm when the returned time is that clock reading', () => {
    const page = 'Fri Dec 18 · Jazz Trio · Show 7:30';
    expect(verifyOnPage({ start_date: '2026-12-18', start_time: '19:30', date_text: 'Dec 18', time_text: 'Show 7:30' }, page).ok).toBe(true);
  });
});

describe('pageStatesDate and pageStatesTime (submissions)', () => {
  it('finds a submitted date and time in their usual written forms', () => {
    expect(pageStatesDate(PAGE, { y: 2026, m: 12, d: 12 })).toBe(true);
    expect(pageStatesDate(PAGE, { y: 2026, m: 12, d: 18 })).toBe(true);
    expect(pageStatesDate(PAGE, { y: 2026, m: 12, d: 1 })).toBe(false);
    expect(pageStatesTime(PAGE, { hh: 19, mm: 30 })).toBe(true);
    expect(pageStatesTime(PAGE, { hh: 10, mm: 0 })).toBe(true);
    expect(pageStatesTime(PAGE, { hh: 21, mm: 0 })).toBe(false);
  });
});
