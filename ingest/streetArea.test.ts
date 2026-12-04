import { describe, expect, it } from 'vitest';
import { areaForStreetAddress } from './streetArea';
import { resolveArea } from './areasBackfill';

describe('areaForStreetAddress (Rebuild Wave 4, R2)', () => {
  it('places numbered addresses on streets in the table', () => {
    expect(areaForStreetAddress('618 Anacapa Street #A, Santa Barbara, CA')).toBe('downtown_state');
    expect(areaForStreetAddress('210 State Street, Santa Barbara, CA')).toBe('funk_zone');
    expect(areaForStreetAddress('113 Harbor Way, Suite 190, Santa Barbara, CA 93109')).toBe('waterfront_harbor');
    expect(areaForStreetAddress('4441 Hollister Ave, Santa Barbara, CA')).toBe('goleta_isla_vista');
    expect(areaForStreetAddress('300 N Turnpike Road, Santa Barbara, CA')).toBe('goleta_isla_vista');
    expect(areaForStreetAddress('150 N. Kellogg Ave, Santa Barbara, CA')).toBe('goleta_isla_vista');
    expect(areaForStreetAddress('113 S. Montgomery st., Ojai, CA')).toBeNull();
    expect(areaForStreetAddress('633 E Cabrillo Blvd, Santa Barbara CA')).toBe('waterfront_harbor');
    expect(areaForStreetAddress('1250 Coast Village Road #Suite J, Santa Barbara, CA')).toBe('montecito_carpinteria');
    expect(areaForStreetAddress('15 E. De La Guerra Street, Santa Barbara, CA')).toBe('downtown_state');
    expect(areaForStreetAddress('121 South Hope Avenue, Santa Barbara, CA')).toBe('upper_state');
    expect(areaForStreetAddress('210 Gray Ave, Santa Barbara')).toBe('funk_zone');
  });

  it('leaves unknown streets, unlisted blocks and other towns unresolved', () => {
    expect(areaForStreetAddress('3900 Hollister Avenue, Santa Barbara, CA')).toBeNull();
    expect(areaForStreetAddress('4025 Foothill Road, Santa Barbara, CA')).toBeNull();
    expect(areaForStreetAddress('2000 State St, Santa Barbara')).toBeNull();
    expect(areaForStreetAddress('100 State St, Ventura, CA')).toBeNull();
    expect(areaForStreetAddress('Santa Barbara, Santa Barbara, CA')).toBeNull();
    expect(areaForStreetAddress(null)).toBeNull();
  });
});

describe('resolveArea with the street rule and seeded addresses (R2)', () => {
  const base = { title: 'Something', source: 'https://patch.com/x', lat: null, lng: null };
  it('reads Montecito Street as the city, not the town of Montecito', () => {
    const r = resolveArea({ ...base, address: '115 E Montecito St, Santa Barbara, CA' }, []);
    expect(r.via).toBe('street');
  });
  it('matches a seeded venue named in the address', () => {
    const r = resolveArea({ ...base, address: 'Paseo Nuevo' }, []);
    expect(r.via).toBe('seeded_venue');
  });
  it('gives a single-venue source its home area', () => {
    const r = resolveArea({ ...base, address: 'Santa Barbara', source: 'https://www.corktreecellars.com/calendar' }, []);
    expect(r.via).toBe('source_venue');
    expect(r.neighborhood).toBe('carpinteria');
  });
});
