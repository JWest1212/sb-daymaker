// ingest/gate.test.ts
//
// The 107 seed rows are the regression fixture (Doc 11 §4a):
//   • Every seed row must PASS the gate (its strategy is known-good).
//   • The gate must reproduce the EXACT uuid5 id already in the seed.
//   • Documented drop reasons must reproduce on hand-authored negatives.
// If a seed row fails the gate, the gate is wrong, not the row.

import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { v5 as uuidv5 } from 'uuid';
import { gate, landedEnd, resolveVenue, venuesFromTable, normalizeVenueName, FALLBACK_VENUES } from './gate';
import type { SeedRow } from './parseSeed';
import type { RawCandidate, Tier } from '../packages/shared/types';

const rows: SeedRow[] = JSON.parse(
  readFileSync(resolve('fixtures/seed_rows.json'), 'utf8'),
);

/** Reverse-map a landed seed row back into the pre-gate RawCandidate an adapter
 *  would have emitted, so we can re-run the gate and check it reproduces the row. */
function toRawCandidate(r: SeedRow): RawCandidate {
  const start = typeof r.starts_at === 'string' ? r.starts_at : undefined;
  return {
    source: String(r.source),
    sourceUrl: String(r.source),
    title: r.title == null ? undefined : String(r.title),
    address: r.address == null ? undefined : String(r.address),
    lat: typeof r.lat === 'number' ? r.lat : undefined,
    lng: typeof r.lng === 'number' ? r.lng : undefined,
    tier: Number(r.happening_tier) as Tier,
    category: r.happening_category as RawCandidate['category'],
    type: r.type as RawCandidate['type'],
    startISO: start,
    endISO: typeof r.ends_at === 'string' ? r.ends_at : undefined,
    startStrategy: start ? 'structured' : 'none',
    explicitlyFree: r.price_band === 'free',
    buyUrl: typeof r.buy_url === 'string' ? r.buy_url : undefined,
    placeId: typeof r.place_id === 'string' ? r.place_id : undefined,
    neighborhood: (r.neighborhood as RawCandidate['neighborhood']) ?? undefined,
    reasonToGo: typeof r.reason_to_go === 'string' ? r.reason_to_go : undefined,
    localNote: typeof r.local_note === 'string' ? r.local_note : undefined,
  };
}

describe('seed fixture sanity', () => {
  // NB: the seed's header comment says "54 events + 53 places", but the actual
  // rows are 57 events + 50 places, three recurring market/art-walk rows are
  // typed `event` (the comment predates that). 107 total is the load-bearing count.
  it('loaded the 107-row oracle (57 events + 50 places)', () => {
    expect(rows.length).toBe(107);
    expect(rows.filter((r) => r.type === 'event').length).toBe(57);
    expect(rows.filter((r) => r.type === 'place').length).toBe(50);
  });
});

// ---- Legacy-ID rows: stored IDs minted from an EARLIER title (pre-rename) -----
// Five seed rows carry a stable uuid5 that was generated with the documented
// formula, but from a title that was later edited, so the gate (running the
// formula on the CURRENT title) can't reproduce them. These are benign seed-
// compilation artifacts, NOT random/broken IDs. For four we recovered the exact
// original key (proven below); the fifth (SBMA) is the same mechanism, key not
// recovered, so we pin its stored id. See gate.ts §id-rule and the handoff note.
const NS = '6ba7b811-9dad-11d1-80b4-00c04fd430c8';
const LEGACY: Record<string, { stored: string; originalKey?: string }> = {
  'Inspiration Point':            { stored: 'b3620003-511f-5eaf-a0a6-7151d1f24b31', originalKey: 'seed:google_places|Inspiration Point Trailhead' },
  "Arroyo Burro Beach (Hendry's)":{ stored: 'fad67f60-5854-517b-a38b-0d7d55200214', originalKey: 'seed:google_places|Arroyo Burro Beach County Park' },
  "Lizard's Mouth":               { stored: '06f4fe67-41e1-5472-933d-d972331c51eb', originalKey: 'seed:google_places|Lizards Mouth Rock' },
  'Nite Moves: Summer Sunset Series': { stored: 'e0d29d33-6a46-582a-b8e6-c9a2a96b0d87', originalKey: 'seed:google_places|Nite Moves Summer Sunset Series' },
  'Santa Barbara Museum of Art':  { stored: '921caa91-f437-5e64-b814-9d38305a120c' },
};

describe('gate() passes every seed row (all 107)', () => {
  for (const r of rows) {
    const title = String(r.title);
    it(`passes: ${title}`, () => {
      const res = gate(toRawCandidate(r));
      expect(res.ok, `dropped as ${res.reason} (${res.detail ?? ''})`).toBe(true);
      expect(res.candidate!.status).toBe('published');
    });
  }
});

describe('gate() reproduces the exact stored uuid5 for the 102 conforming rows', () => {
  for (const r of rows) {
    const title = String(r.title);
    if (title in LEGACY) continue; // handled separately below
    it(`id matches: ${title}`, () => {
      expect(gate(toRawCandidate(r)).candidate!.id).toBe(r.id);
    });
  }
});

describe('exactly five rows are legacy-ID (pre-rename) exceptions, no silent drift', () => {
  it('the set of non-reproducing rows is precisely the documented five', () => {
    const drifted = rows
      .filter((r) => gate(toRawCandidate(r)).candidate!.id !== r.id)
      .map((r) => String(r.title))
      .sort();
    expect(drifted).toEqual(Object.keys(LEGACY).sort());
  });

  for (const [title, { stored, originalKey }] of Object.entries(LEGACY)) {
    it(`legacy id is explained for: ${title}`, () => {
      const row = rows.find((r) => r.title === title)!;
      expect(row.id).toBe(stored); // the seed still carries the pinned legacy id
      if (originalKey) {
        // Prove the legacy id IS formula-derived, just from the earlier title.
        expect(uuidv5(originalKey, NS)).toBe(stored);
      }
    });
  }
});

describe('spot-check known ids', () => {
  it('Royel Otis (event, url-sourced)', () => {
    const row = rows.find((r) => r.title === 'Royel Otis: meet me in the car tour')!;
    expect(gate(toRawCandidate(row)).candidate!.id).toBe('98d33791-b5d3-5891-9a37-41bb506b5318');
  });
  it('Topa Topa Brewing Co. (place, seed:google_places-sourced)', () => {
    const row = rows.find((r) => r.title === 'Topa Topa Brewing Co.')!;
    expect(gate(toRawCandidate(row)).candidate!.id).toBe('2cc96eca-454f-5254-9b15-893f4ec48267');
  });
  it('SB Biergarten (URL-sourced PLACE still keys on seed:google_places)', () => {
    const row = rows.find((r) => r.title === 'SB Biergarten')!;
    expect(gate(toRawCandidate(row)).candidate!.id).toBe('e9b2b6b8-52b1-5c9d-acb9-c09f654d28c9');
  });
});

// ---- Negatives: each documented drop reason the gate itself can emit ----------
// (Note: 'duplicate' is produced by dedupe.ts in Phase 10, not by the gate.)

const base: RawCandidate = {
  source: 'https://example.com/x',
  sourceUrl: 'https://example.com/x',
  title: 'A Thing',
  address: '100 State St, Santa Barbara, CA',
  tier: 1,
  category: 'live_music',
  type: 'event',
  startISO: '2026-07-04T20:00:00-07:00',
  startStrategy: 'structured',
};

describe('gate() drops bad candidates with the right reason', () => {
  it("no_start, open mic at '8-ish' (prose only)", () => {
    const res = gate({ ...base, title: 'Open Mic Night', startISO: undefined, startStrategy: 'none' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_start');
  });

  it("no_start, yoga 'at dusk' (prose only)", () => {
    const res = gate({ ...base, title: 'Sunset Yoga', startISO: undefined, startStrategy: 'none' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_start');
  });

  // Rebuild Wave 2 (D2): a stated date with no clock time is no longer a drop.
  // It passes as all-day: midnight to 23:59 Santa Barbara time, never a guessed time.
  it('all-day, a date with no clock time passes as all-day (D2)', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const res = gate({ ...base, title: 'Holiday Market', startISO: '2026-12-12', startStrategy: 'structured' }, undefined, now);
    expect(res.ok).toBe(true);
    expect(res.candidate!.all_day).toBe(true);
    expect(res.candidate!.starts_at).toBe('2026-12-12T00:00:00-08:00');
    expect(res.candidate!.ends_at).toBe('2026-12-12T23:59:00-08:00');
    expect(res.candidate!.time_of_day_fit).toEqual(['morning', 'afternoon', 'evening']);
  });

  it('all-day, an AI-read "Saturday, December 12" with no time publishes as all-day', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const res = gate({
      ...base, title: 'Craft Fair', startISO: undefined, startStrategy: 'ai_extracted', allDay: true, startDate: '2026-12-12',
      verification: { method: 'code' },
    }, undefined, now);
    expect(res.ok).toBe(true);
    expect(res.candidate).toMatchObject({ status: 'published', all_day: true, verify_method: 'code' });
  });

  it('all-day range, "Sat to Sun" keeps both days', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const res = gate({ ...base, title: 'Art Fair', startISO: undefined, startStrategy: 'ai_extracted', allDay: true, startDate: '2026-12-12', endDate: '2026-12-13' }, undefined, now);
    expect(res.candidate!.ends_at).toBe('2026-12-13T23:59:00-08:00');
  });

  it('long_run, a range over two weeks is a season or an exhibition, not an event', () => {
    const now = new Date('2026-12-01T12:00:00Z');
    const res = gate({ ...base, title: 'Exhibit', startISO: undefined, startStrategy: 'structured', allDay: true, startDate: '2026-12-01', endDate: '2027-02-28' }, undefined, now);
    expect(res.reason).toBe('long_run');
  });

  it('past_date, an all-day event whose last day has passed', () => {
    const now = new Date('2026-12-20T12:00:00Z');
    const res = gate({ ...base, title: 'Old Fair', startISO: '2026-12-12', startStrategy: 'structured' }, undefined, now);
    expect(res.reason).toBe('past_date');
  });

  it('no_start, a date the source never stated (strategy none) is still a drop', () => {
    const res = gate({ ...base, title: 'Trivia Night', startISO: '2026-07-04', startStrategy: 'none' });
    expect(res.reason).toBe('no_start');
  });

  it('no_title, blank title', () => {
    const res = gate({ ...base, title: '   ' });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_title');
  });

  it('no_address, no address and no resolvable venue', () => {
    const res = gate({ ...base, address: undefined, venueName: undefined });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_address');
  });

  it('no_source, missing source url', () => {
    const res = gate({ ...base, sourceUrl: undefined });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_source');
  });

  it('tier-3 with no reason_to_go is dropped (no_address bucket, detail says why)', () => {
    const res = gate({ ...base, tier: 3, category: 'scenic_chill', type: 'place', startISO: undefined, startStrategy: 'none', reasonToGo: undefined });
    expect(res.ok).toBe(false);
    expect(res.reason).toBe('no_address');
    expect(res.detail).toContain('reason_to_go');
  });
});

describe('gate() honors the address-resolution relaxation', () => {
  it('resolves a known venue name when address is absent', () => {
    const res = gate({ ...base, address: undefined, venueName: 'Santa Barbara Bowl' });
    expect(res.ok).toBe(true);
    expect(res.candidate!.address).toContain('1122 N. Milpas');
  });
});

describe('venue lookup from the venues table (Rebuild Wave 1, R07)', () => {
  const table = venuesFromTable([
    { display_name: 'Santa Barbara Bowl', name_patterns: ['santa barbara bowl', 'sb bowl'], lat: 34.435115, lng: -119.693409, status: 'active' },
    { display_name: 'Soho Music Club', name_patterns: ['soho restaurant and music club', 'soho'], lat: 34.42, lng: -119.70, status: 'active' },
    { display_name: 'Lucky Penny', name_patterns: ['lucky penny'], lat: 34.414, lng: -119.692, status: 'active' },
    { display_name: 'Lobero Theatre', name_patterns: ['lobero theatre'], lat: 34.42, lng: -119.70, status: 'archived' },
  ]);

  it('resolves a venue the table knows and the old hand list never did', () => {
    const res = gate({ ...base, address: undefined, venueName: 'The Lucky Penny' }, table);
    expect(res.ok).toBe(true);
    expect(res.candidate!.address).toBe('Lucky Penny');
    // Its coordinates come with it, so the event can be placed on the map.
    expect(res.candidate!.lat).toBe(34.414);
    expect(res.candidate!.lng).toBe(-119.692);
  });

  it('keeps the street address the old list had for a venue the table also names', () => {
    expect(resolveVenue('sb bowl', table)).toContain('1122 N. Milpas');
    expect(resolveVenue('SOhO Restaurant & Music Club', table)).toBe('1221 State St #205, Santa Barbara, CA 93101');
  });

  it('drops a venue the founder archived in the table, even one the old list had', () => {
    expect(resolveVenue('Lobero Theatre', table)).toBeUndefined();
  });

  it('keeps old-list venues the table does not mention at all', () => {
    expect(resolveVenue('Music Academy of the West', table)).toContain('1070 Fairway Rd');
  });

  it('matches whole names only, never a fragment', () => {
    expect(resolveVenue('Bowl', table)).toBeUndefined();
    expect(resolveVenue('Santa Barbara Bowl Parking Lot', table)).toBeUndefined();
  });

  it("never overrides an address or coordinates the source gave", () => {
    const res = gate({ ...base, address: '9 Elsewhere Rd', lat: 1, lng: 2, venueName: 'Lucky Penny' }, table);
    expect(res.candidate!.address).toBe('9 Elsewhere Rd');
    expect(res.candidate!.lat).toBe(1);
  });

  it('falls back to the old list when no table is passed (DRY_RUN, or the read failed)', () => {
    expect(FALLBACK_VENUES).toHaveLength(11);
    expect(gate({ ...base, address: undefined, venueName: 'Granada Theatre' }).candidate!.address).toBe('1214 State St, Santa Barbara, CA 93101');
  });

  it('normalizes case, accents, punctuation, "&" and a leading "The"', () => {
    expect(normalizeVenueName('The Alcázar Theater!')).toBe('alcazar theater');
    expect(normalizeVenueName('SOhO Restaurant & Music Club')).toBe('soho restaurant and music club');
  });
});

// Rebuild Wave 6. The page reader states an end with no zone. It is Santa
// Barbara time, never UTC, and an end before the start never lands.
describe('landedEnd reads a stated end as Santa Barbara time (Wave 6)', () => {
  const start = '2026-12-04T18:00:00-08:00'; // Fri 6 PM
  it('a clock time with no zone is local', () => {
    expect(landedEnd('2026-12-04T21:00', start)).toBe('2026-12-04T21:00:00-08:00');
    expect(landedEnd('2026-12-04T21:00:00', start)).toBe('2026-12-04T21:00:00-08:00');
    expect(landedEnd('2026-07-04 22:30', '2026-07-04T20:00:00-07:00')).toBe('2026-07-04T22:30:00-07:00');
  });
  it('a bare date is the end of that day, an end with a zone stays as given', () => {
    expect(landedEnd('2026-12-06', start)).toBe('2026-12-06T23:59:00-08:00');
    expect(landedEnd('2026-12-05T05:00:00Z', start)).toBe('2026-12-05T05:00:00Z');
  });
  it('an end before the start, or unreadable, or absent, lands as none', () => {
    expect(landedEnd('2026-12-04T13:00', start)).toBeNull();
    expect(landedEnd('2026-12-04T20:00:00Z', start)).toBeNull();
    expect(landedEnd('9 pm', start)).toBeNull();
    expect(landedEnd(undefined, start)).toBeNull();
  });
  it('the gate lands the local end', () => {
    const res = gate(
      { ...base, startISO: '2026-12-04T18:00:00-08:00', endISO: '2026-12-04T21:00' },
      FALLBACK_VENUES,
      new Date('2026-12-01T12:00:00Z'),
    );
    expect(res.ok).toBe(true);
    expect(res.candidate!.ends_at).toBe('2026-12-04T21:00:00-08:00');
  });
});
