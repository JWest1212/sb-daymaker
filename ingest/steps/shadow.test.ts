import { describe, it, expect } from 'vitest';
import type { RawCandidate } from '../../packages/shared/types';
import {
  candidateDay, comparable, matchCandidates, scoreNight, switchDecision, shadowReportLines, compareShadows,
  type ShadowSummary,
} from './shadow';
import type { FetchedSource, SourceConfig } from './fetch';

const NOW = new Date('2026-12-03T18:00:00Z');
const WIN = { fromISO: NOW.toISOString(), toISO: '2027-01-17T18:00:00Z' };

function ev(title: string, startISO?: string, extra: Partial<RawCandidate> = {}): RawCandidate {
  return { source: 'x', title, tier: 1, type: 'event', startISO, startStrategy: startISO ? 'structured' : 'none', ...extra } as RawCandidate;
}

describe('candidateDay and comparable', () => {
  it('reads the SB day of a timed or all-day event', () => {
    expect(candidateDay(ev('A', '2026-12-05T03:30:00Z'))).toBe('2026-12-04');
    expect(candidateDay(ev('A', undefined, { allDay: true, startDate: '2026-12-12' }))).toBe('2026-12-12');
    expect(candidateDay(ev('A'))).toBeNull();
  });
  it('keeps upcoming dated events in the window, and drops failed AI reads', () => {
    const list = [
      ev('past', '2026-12-01T20:00:00-08:00'),
      ev('soon', '2026-12-05T20:00:00-08:00'),
      ev('late', '2027-03-01T20:00:00-08:00'),
      ev('failed', '2026-12-06T20:00:00-08:00', { verification: { method: 'failed' } }),
    ];
    expect(comparable(list, WIN, NOW, false).map((c) => c.title)).toEqual(['soon', 'failed']);
    expect(comparable(list, WIN, NOW, true).map((c) => c.title)).toEqual(['soon']);
  });
});

describe('matchCandidates', () => {
  const day = (d: number, t = '20:00') => `2026-12-${String(d).padStart(2, '0')}T${t}:00-08:00`;
  it('matches same-day events with alike titles, one to one', () => {
    const old = [ev('The Nutcracker', day(12, '14:30')), ev('The Nutcracker', day(12, '19:00')), ev('Herb Alpert', day(5))];
    const ai = [ev('The Nutcracker', day(12, '14:30')), ev('Herb Alpert & The Tijuana Brass', day(5))];
    const m = matchCandidates(old, ai);
    expect(m.matched).toBe(2);
    expect(m.missed).toEqual(['The Nutcracker']);
  });
  it('does not match across days or on unlike titles', () => {
    expect(matchCandidates([ev('Jazz Night', day(5))], [ev('Jazz Night', day(6))]).matched).toBe(0);
    expect(matchCandidates([ev('Jazz Night', day(5))], [ev('Poetry Reading', day(5))]).matched).toBe(0);
  });
  it('matches a title with a presenter added', () => {
    expect(matchCandidates([ev('Stewart Copeland', day(5))], [ev('Goldenvoice Presents Stewart Copeland', day(5))]).matched).toBe(1);
  });
});

describe('scoreNight', () => {
  it('rates matched over the old reader count', () => {
    expect(scoreNight(11, 12, 10)).toEqual({ counted: true, matchRate: 0.909 });
  });
  it('counts an old-zero night as a pass only when the AI reader found something', () => {
    expect(scoreNight(0, 3, 0)).toEqual({ counted: true, matchRate: 1 });
    expect(scoreNight(0, 0, 0)).toEqual({ counted: false, matchRate: null });
  });
});

describe('switchDecision', () => {
  const n = (night: string, match_rate: number | null, counted = true) => ({ night, match_rate, counted });
  it('switches after three counted nights in a row at 90% or better', () => {
    const d = switchDecision([n('2026-12-01', 0.95), n('2026-12-02', 0.9), n('2026-12-03', 1)]);
    expect(d).toMatchObject({ switchNow: true, streak: 3 });
  });
  it('skips nights that did not count', () => {
    const d = switchDecision([n('2026-12-01', 0.95), n('2026-12-02', null, false), n('2026-12-03', 0.92), n('2026-12-04', 0.91)]);
    expect(d.switchNow).toBe(true);
  });
  it('does not switch with a recent night below the line, or with too few nights', () => {
    expect(switchDecision([n('2026-12-01', 0.95), n('2026-12-02', 0.95), n('2026-12-03', 0.89)])).toMatchObject({ switchNow: false, streak: 0 });
    expect(switchDecision([n('2026-12-01', 0.5), n('2026-12-02', 0.95), n('2026-12-03', 0.95)])).toMatchObject({ switchNow: false, streak: 2 });
    expect(switchDecision([n('2026-12-02', 1), n('2026-12-03', 1)])).toMatchObject({ switchNow: false, streak: 2 });
  });
});

describe('compareShadows without a database', () => {
  const cfg = (): SourceConfig => ({
    authorityByKey: new Map(), labelByKey: new Map([['lobero', 'Lobero Theatre']]), laneByKey: new Map(),
    statusByKey: new Map([['lobero', 'active'], ['lobero.org#shadow', 'shadow'], ['soho', 'active']]),
    shadowOfByKey: new Map([['lobero.org#shadow', 'lobero']]),
  });
  const fs = (source: string, raw: RawCandidate[]): FetchedSource => ({ run: { id: 0, source, fetched: raw.length, qualified: 0, dropped: 0, landed: 0 }, label: source, raw });
  it('holds back the side-by-side read and compares it', async () => {
    const d = '2026-12-10T19:30:00-08:00';
    const { kept, summary } = await compareShadows(null, [
      fs('lobero', [ev('Holiday Show', d)]),
      fs('lobero.org#shadow', [ev('Holiday Show', d)]),
      fs('soho', [ev('Band', d)]),
    ], cfg(), WIN, NOW);
    expect(kept.map((k) => k.run.source)).toEqual(['lobero', 'soho']);
    expect(summary.heldBack).toBe(1);
    expect(summary.pairs[0]).toMatchObject({ outcome: 'compared', oldCount: 1, aiCount: 1, matched: 1, matchRate: 1 });
  });
  it('records no comparison when one side did not read', async () => {
    const { summary } = await compareShadows(null, [fs('lobero', [ev('Holiday Show', '2026-12-10T19:30:00-08:00')])], cfg(), WIN, NOW);
    expect(summary.pairs[0].outcome).toBe('ai_not_read');
  });
});

describe('shadowReportLines', () => {
  it('writes one short line per pair', () => {
    const s: ShadowSummary = {
      heldBack: 2,
      pairs: [
        { shadowKey: 'lobero.org#shadow', oldKey: 'lobero', label: 'Lobero Theatre', outcome: 'compared', oldCount: 11, aiCount: 12, matched: 10, matchRate: 0.909, counted: true, streak: 2, switched: false, missed: [] },
        { shadowKey: 'sohosb.com#shadow', oldKey: 'soho', label: 'SOhO', outcome: 'compared', oldCount: 5, aiCount: 5, matched: 5, matchRate: 1, counted: true, streak: 3, switched: true, missed: [] },
        { shadowKey: 'sbbowl.com#shadow', oldKey: 'sbbowl', label: 'Santa Barbara Bowl', outcome: 'compared', oldCount: 0, aiCount: 0, matched: 0, matchRate: null, counted: false, streak: 0, switched: false, missed: [] },
      ],
    };
    expect(shadowReportLines(s)).toEqual([
      'Lobero Theatre: AI reader found 10 of 11 (91%), night 2 of 3',
      'SOhO: AI reader found 5 of 5 (100%), switched to the AI reader, old reader retired',
      'Santa Barbara Bowl: neither reader found an upcoming event, night not counted',
    ]);
  });
});
