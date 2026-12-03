import { describe, it, expect } from 'vitest';
import { computeD8Week, d8Lines, funnelLine, funnelTotals, inWeek, type WeekRow } from './funnel';
import type { RunRow } from './land';

const NOW = new Date('2026-12-03T18:00:00Z');
const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();
const row = (id: string, o: Partial<WeekRow> = {}): WeekRow => ({
  id, starts_at: at(1), happening_tier: 1, neighborhood: 'downtown', nearby_zone: null, source: 'https://www.lobero.org/x', ...o,
});

describe('inWeek', () => {
  it('counts events starting in the next 7 days, not places or later events', () => {
    expect(inWeek(row('a'), NOW, new Date(at(7)))).toBe(true);
    expect(inWeek(row('b', { starts_at: at(8) }), NOW, new Date(at(7)))).toBe(false);
    expect(inWeek(row('c', { happening_tier: 3 }), NOW, new Date(at(7)))).toBe(false);
  });
  it('counts a multi-day event that started earlier and is still running', () => {
    expect(inWeek(row('d', { starts_at: at(-3), ends_at: at(2) }), NOW, new Date(at(7)))).toBe(true);
    expect(inWeek(row('e', { starts_at: at(-3), ends_at: at(-1) }), NOW, new Date(at(7)))).toBe(false);
  });
});

describe('computeD8Week', () => {
  it('measures the week against the D8 targets', () => {
    const rows = [
      row('1'), row('2'), row('3', { neighborhood: 'funk_zone' }), row('4', { neighborhood: 'goleta' }),
      row('5', { neighborhood: null, source: 'https://calendar.library.santabarbaraca.gov/event/1' }),
      row('5', { neighborhood: null }), // same row twice counts once
    ];
    const d = computeD8Week(rows, NOW);
    expect(d.weekly).toBe(5);
    expect(d.outsideDowntown).toBe(2);
    expect(d.unknownArea).toBe(1);
    expect(d.libraryCity).toBe(1);
    expect(d.outsideShare).toBeCloseTo(0.4);
    expect(d.weeklyOk).toBe(false); // under 150
    expect(d.outsideOk).toBe(true);
    expect(d.libraryCityOk).toBe(true);
    const lines = d8Lines(d);
    expect(lines[0]).toBe('Events in the next 7 days: 5 (target 150 to 250, missed)');
    expect(lines[1]).toContain('40%');
    expect(lines[2]).toContain('20%');
  });
  it('an empty week meets nothing', () => {
    const d = computeD8Week([], NOW);
    expect(d.weekly).toBe(0);
    expect(d.libraryCityOk).toBe(false);
  });
});

describe('funnel lines', () => {
  const run: RunRow = {
    id: 1, source: 'lobero', fetched: 12, qualified: 0, dropped: 0, landed: 3,
    verified: 9, second_checked: 2, second_passed: 1, duplicate: 5, new_count: 3, published: 3,
    drop_reasons: { duplicate: 5, unverified: 1, past_date: 2 },
  };
  it('reads each stage of the funnel', () => {
    expect(funnelLine(run)).toBe(
      '12 fetched · 3 new · 5 duplicate · 9 verified · 1 of 2 passed second check · 3 dropped (2 past date, 1 unverified) · 3 published',
    );
    expect(funnelLine({ ...run, ok: false, error: 'HTTP 403' })).toBe('down: HTTP 403');
  });
  it('totals across sources', () => {
    const t = funnelTotals([run, { ...run, source: 'soho' }]);
    expect(t.fetched).toBe(24);
    expect(t.published).toBe(6);
    expect(t.dropReasons.unverified).toBe(2);
  });
});
