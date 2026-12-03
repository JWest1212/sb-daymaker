import { describe, it, expect } from 'vitest';
import { decideLeftover, decideRescue, isGreenChip, HOLD_FLOOR } from './publishGate';
import { chipFor } from '../lib/review';

const start = '2026-12-05T20:00:00-08:00';

describe('decideLeftover (Rebuild Wave 2, C3: nothing stays in needs_review)', () => {
  it('publishes a dated event from a trusted structured source', () => {
    expect(decideLeftover({ confidence: 0.2, lane: 'structured', tier: 1, startsAt: start, source: 'https://www.lobero.org/x' })).toBe('publish');
  });
  it('publishes a recurring rhythm or a place from a trusted structured source', () => {
    expect(decideLeftover({ confidence: 0.5, lane: 'structured', tier: 2, startsAt: null })).toBe('publish');
    expect(decideLeftover({ confidence: 0.5, lane: 'structured', tier: 3, startsAt: null })).toBe('publish');
  });
  it('holds an AI-read row, whatever its start or confidence: it can no longer be verified here', () => {
    expect(decideLeftover({ confidence: 0.99, lane: 'generic', tier: 1, startsAt: start })).toBe('hold');
  });
  it('holds a public suggestion and a row whose source is unknown', () => {
    expect(decideLeftover({ confidence: 0.99, lane: 'structured', tier: 1, startsAt: start, source: 'submission:abc' })).toBe('hold');
    expect(decideLeftover({ confidence: 0.99, lane: undefined, tier: 1, startsAt: start })).toBe('hold');
  });
  it('holds a dated event with no start', () => {
    expect(decideLeftover({ confidence: 0.99, lane: 'structured', tier: 1, startsAt: null })).toBe('hold');
  });
});

describe('decideRescue', () => {
  it('publishes a held trusted row back once it is at the hold floor', () => {
    expect(decideRescue({ confidence: HOLD_FLOOR, lane: 'structured', tier: 1, startsAt: start })).toBe('publish');
  });
  it('leaves it held below the floor, or when the source is not trusted', () => {
    expect(decideRescue({ confidence: HOLD_FLOOR - 0.01, lane: 'structured', tier: 1, startsAt: start })).toBe('stay');
    expect(decideRescue({ confidence: 0.9, lane: 'generic', tier: 1, startsAt: start })).toBe('stay');
  });
});

describe('isGreenChip matches the cockpit chip', () => {
  it('green for a dated or recurring thing with a start, not for evergreen', () => {
    expect(isGreenChip(1, start)).toBe(true);
    expect(isGreenChip(2, start)).toBe(true);
    expect(isGreenChip(3, start)).toBe(false);
    expect(isGreenChip(1, null)).toBe(false);
    expect(chipFor(1, start)).toBe('green');
    expect(chipFor(3, start)).toBe('evergreen');
  });
});
