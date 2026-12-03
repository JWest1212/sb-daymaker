import { describe, it, expect } from 'vitest';
import { computeQualityScore, qualityBreakdown, raritySignal, type QualityInput } from './qualityScore';

const base: QualityInput = {
  title: 'Something',
  happening_tier: 1,
  occurrences: 1,
  source_count: 1,
  sourceAuthority: 0.7,
};

describe('computeQualityScore (Wave 2, D4)', () => {
  it('a ticketed one-off at a marquee venue from a trusted source scores high', () => {
    const s = computeQualityScore({
      ...base,
      title: 'An Evening with a Songwriter',
      venue_name: 'Lobero Theatre',
      buy_url: 'https://www.lobero.org/tickets/1',
      sourceAuthority: 0.98,
      source_count: 2,
    });
    // 0.25 venue + 0.15 ticketed + 0.25 rarity + 0.15*0.6 sources + 0.2*0.98 trust = 0.936
    expect(s).toBe(0.94);
  });

  it('a free weekly library program scores low', () => {
    const s = computeQualityScore({
      ...base,
      title: 'Homework Help',
      occurrences: 12,
      free: true,
      price_band: 'free',
      sourceAuthority: 0.69,
    });
    // 0 venue + 0 ticketed + 0.25*0.15 rarity + 0 sources + 0.2*0.69 trust
    expect(s).toBeCloseTo(0.18, 2);
  });

  it('a one-off beats the same event as a weekly', () => {
    const once = computeQualityScore({ ...base, occurrences: 1 });
    const weekly = computeQualityScore({ ...base, occurrences: 6 });
    expect(once).toBeGreaterThan(weekly);
  });

  it('more sources and more trust both raise the score', () => {
    expect(computeQualityScore({ ...base, source_count: 3 })).toBeGreaterThan(computeQualityScore(base));
    expect(computeQualityScore({ ...base, sourceAuthority: 0.95 })).toBeGreaterThan(computeQualityScore(base));
  });

  it('a stated paid price counts as ticketed, a free one does not', () => {
    expect(qualityBreakdown({ ...base, price_band: '$$' }).ticketed).toBe(0.7);
    expect(qualityBreakdown({ ...base, price_band: '$$', free: true }).ticketed).toBe(0);
    expect(qualityBreakdown({ ...base, price_band: 'free' }).ticketed).toBe(0);
  });

  it('any attached venue is worth half a marquee venue', () => {
    expect(qualityBreakdown({ ...base, venue_id: 'v1' }).venue).toBe(0.5);
    expect(qualityBreakdown({ ...base, title: 'Concert at the Santa Barbara Bowl' }).venue).toBe(1);
  });

  it('an unknown source gets the stand-in trust, never zero', () => {
    expect(qualityBreakdown({ ...base, sourceAuthority: null }).trust).toBe(0.6);
  });

  it('stays inside 0 to 1 and rounds to two decimals', () => {
    const s = computeQualityScore({ ...base, sourceAuthority: 7 });
    expect(s).toBeLessThanOrEqual(1);
    expect(Math.round(s * 100) / 100).toBe(s);
  });

  it('never reads sponsor fields (same score when set adversarially)', () => {
    const spiked = { ...base, is_featured: true, sponsor_id: 'paid', hero_eligible: true } as unknown as QualityInput;
    expect(computeQualityScore(spiked)).toBe(computeQualityScore(base));
  });
});

describe('raritySignal', () => {
  it('grades dated events by series size and fixes tier 2 and tier 3', () => {
    expect([1, 2, 3, 4, 5, 8, 9, 40].map((n) => raritySignal({ happening_tier: 1, occurrences: n }))).toEqual([
      1, 0.75, 0.5, 0.5, 0.3, 0.3, 0.15, 0.15,
    ]);
    expect(raritySignal({ happening_tier: 2, occurrences: 1 })).toBe(0.2);
    expect(raritySignal({ happening_tier: 3, occurrences: 1 })).toBe(0.5);
  });
});
