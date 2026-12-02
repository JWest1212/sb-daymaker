import { describe, it, expect } from 'vitest';
import {
  summarizeNights, consecutiveEmptyNights, assessSourceNights, medianCount,
  type RunHistoryRow,
} from './sourceHealth';

// 23:30 Pacific standard time on the given December day is 07:30 UTC the next day.
const at = (day: number, hourUtc = 7): string => `2026-12-${String(day).padStart(2, '0')}T${String(hourUtc).padStart(2, '0')}:30:00Z`;
const run = (day: number, fetched: number, ok = true, hourUtc = 7): RunHistoryRow => ({ started_at: at(day, hourUtc), fetched, ok });

describe('summarizeNights (Rebuild Wave 1, R03)', () => {
  it('uses the Santa Barbara calendar date of the run, newest first', () => {
    // 07:30 UTC on Dec 3 is 23:30 on Dec 2 in Santa Barbara.
    const nights = summarizeNights([run(3, 5), run(5, 2)]);
    expect(nights.map((n) => n.night)).toEqual(['2026-12-04', '2026-12-02']);
  });

  it('counts several runs in one night once, and the night is empty only if every run was', () => {
    // Two runs on the same Pacific night (05:30 and 07:30 UTC, 21:30 and 23:30
    // Pacific on Dec 2): one empty, one with items.
    const nights = summarizeNights([run(3, 0, true, 5), run(3, 4, true, 7)]);
    expect(nights).toEqual([{ night: '2026-12-02', empty: false }]);
  });

  it('counts a run delayed past Pacific midnight on the next date, as the heartbeat does', () => {
    // 09:30 UTC on Dec 3 is 01:30 on Dec 3 in Santa Barbara.
    expect(summarizeNights([run(3, 4, true, 9)])).toEqual([{ night: '2026-12-03', empty: false }]);
  });

  it('treats an errored run as empty even when it reports a fetched count', () => {
    expect(summarizeNights([run(3, 12, false)])).toEqual([{ night: '2026-12-02', empty: true }]);
  });
});

describe('consecutiveEmptyNights', () => {
  it('counts leading empty nights and stops at the first night with items', () => {
    const nights = summarizeNights([run(10, 0), run(9, 0, false), run(8, 0), run(7, 3), run(6, 0)]);
    expect(consecutiveEmptyNights(nights)).toBe(3);
  });

  it('is zero when tonight returned something, however quiet earlier nights were', () => {
    const nights = summarizeNights([run(10, 1), run(9, 0), run(8, 0)]);
    expect(consecutiveEmptyNights(nights)).toBe(0);
  });

  it('a night with no run at all neither breaks nor extends a streak (weekly sources)', () => {
    // Runs on the 10th and the 3rd only, both empty.
    const nights = summarizeNights([run(10, 0), run(3, 0)]);
    expect(consecutiveEmptyNights(nights)).toBe(2);
  });
});

describe('assessSourceNights: alert, never pause', () => {
  const healthyHistory = [9, 8, 7, 6, 5, 4].map((d) => run(d, 10));

  it('is silent after three empty nights from a source that normally yields', () => {
    const rows = [run(12, 0), run(11, 0, false), run(10, 0), ...healthyHistory];
    expect(assessSourceNights(rows)).toEqual({ consecutiveEmpty: 3, normallyYields: true, silent: true });
  });

  it('is not silent after two empty nights', () => {
    const rows = [run(11, 0), run(10, 0), ...healthyHistory];
    expect(assessSourceNights(rows).silent).toBe(false);
    expect(assessSourceNights(rows).consecutiveEmpty).toBe(2);
  });

  it('is not silent when the source rarely yields anyway (fewer than 3 of the 14 nights before)', () => {
    const rows = [run(12, 0), run(11, 0), run(10, 0), run(9, 4), run(8, 0), run(7, 2), run(6, 0)];
    const h = assessSourceNights(rows);
    expect(h.consecutiveEmpty).toBe(3);
    expect(h.normallyYields).toBe(false);
    expect(h.silent).toBe(false);
  });

  it('runs that landed nothing new but fetched items are NOT empty (the old rule paused these)', () => {
    const rows = [run(12, 7), run(11, 7), run(10, 7), run(9, 7), run(8, 7), run(7, 7)];
    expect(assessSourceNights(rows)).toEqual({ consecutiveEmpty: 0, normallyYields: true, silent: false });
  });

  it('handles an empty history', () => {
    expect(assessSourceNights([])).toEqual({ consecutiveEmpty: 0, normallyYields: false, silent: false });
  });
});

describe('medianCount', () => {
  it('rounds the middle of an even list and ignores order', () => {
    expect(medianCount([4, 1, 3, 2])).toBe(3);
    expect(medianCount([5, 1, 9])).toBe(5);
    expect(medianCount([])).toBe(0);
  });
});
