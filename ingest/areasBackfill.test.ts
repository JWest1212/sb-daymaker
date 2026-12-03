import { describe, it, expect } from 'vitest';
import { areaForTown, areaForPostcode, resolveArea } from './areasBackfill';

describe('areaForTown (Rebuild Wave 2, D8)', () => {
  it('places an address that names a town inside one area', () => {
    expect(areaForTown('Goleta, CA')).toBe('goleta_isla_vista');
    expect(areaForTown('6550 Pardall Rd, Isla Vista, CA')).toBe('goleta_isla_vista');
    expect(areaForTown('5049 6th St, Carpinteria, CA 93013')).toBe('montecito_carpinteria');
    expect(areaForTown('2285 Lillie Ave, Summerland')).toBe('montecito_carpinteria');
  });
  it('leaves Santa Barbara, an empty address, and a two-town address unplaced', () => {
    expect(areaForTown('Santa Barbara, Santa Barbara, CA')).toBeNull();
    expect(areaForTown(null)).toBeNull();
    expect(areaForTown('Goleta or Carpinteria')).toBeNull();
  });
});

describe('resolveArea uses the town after the postcode', () => {
  it('places a brewery listing that only says Goleta', () => {
    const r = resolveArea({ title: 'Live Music w/ Noise for Rent', address: 'Goleta, CA', source: 'https://example.org/e', lat: null, lng: null }, []);
    expect(r.neighborhood).not.toBeNull();
  });
  it('still prefers an unambiguous postcode', () => {
    expect(areaForPostcode('100 Main St, 93105')).toBe('mission_riviera');
  });
});
