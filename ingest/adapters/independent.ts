// ingest/adapters/independent.ts
//
// The Santa Barbara Independent events calendar (independent.com/events), a
// server-rendered WordPress "Events" listing. Each card carries an explicit
// .event-date + .event-time (server_detail), a detail URL, and a location.
// Cards with no clock time emit startStrategy:'none' and the gate drops them.
//
// Rebuild Wave 4 (R2): the listing card often names only "Santa Barbara", but
// each event's own page states the venue and its street address in its
// structured data. When a card's location has no street number, the reader
// opens that page (a few at a time, capped) and takes the stated venue and
// address, so the event can be placed in its area.

import * as cheerio from 'cheerio';
import type { SourceAdapter } from './types';
import type { RawCandidate, HappeningCategory } from '../../packages/shared/types';
import { sbISO } from '../tz';
import { fetchHtml } from './http';

const ORIGIN = 'https://www.independent.com';
const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "Sat, Jun 27" + "2:00 PM" -> ISO, inferring the year as the next upcoming one. */
export function parseIndependentDate(dateText: string, timeText: string): string | null {
  const d = dateText.match(/([A-Za-z]{3,9})\s+(\d{1,2})/);              // "Jun 27"
  const t = timeText.match(/(\d{1,2}):(\d{2})\s*([AP]M)/i);             // "2:00 PM"
  if (!d || !t) return null;
  const month = MONTHS[d[1].slice(0, 3).toLowerCase()];
  if (!month) return null;
  const day = Number(d[2]);
  let hour = Number(t[1]) % 12;
  if (t[3].toUpperCase() === 'PM') hour += 12;
  const now = new Date();
  let year = now.getUTCFullYear();
  // If the month/day already passed (by > a week) this year, it's next year.
  const guess = new Date(Date.UTC(year, month - 1, day));
  if (guess.getTime() < now.getTime() - 7 * 86_400_000) year += 1;
  return sbISO(year, month, day, hour, Number(t[2]));
}

/** Coarse category from the article's event-category-* classes. */
export function classifyIndependent(classList: string): HappeningCategory {
  const c = classList.toLowerCase();
  if (/music|concert|jazz|band/.test(c)) return 'live_music';
  if (/arts|theat|film|gallery|museum/.test(c)) return 'arts_theater';
  if (/wine|food|beer|culinary/.test(c)) return 'food_drink_event';
  if (/outdoors|recreation|hike|run|sport/.test(c)) return 'sports_outdoors_event';
  if (/festival|fair|market/.test(c)) return 'festival_fair';
  return 'community_gathering';
}

/** The venue and street address an Independent event page states in its
 *  schema.org Event data, or null. Pure. */
export function independentDetailLocation(html: string): { venue: string | null; address: string | null } | null {
  const $ = cheerio.load(html);
  let found: { venue: string | null; address: string | null } | null = null;
  $('script[type="application/ld+json"]').each((_, el) => {
    if (found) return;
    let data: unknown;
    try { data = JSON.parse($(el).text()); } catch { return; }
    for (const node of Array.isArray(data) ? data : [data]) {
      const n = node as { '@type'?: string; location?: { name?: unknown; address?: unknown } };
      if (n?.['@type'] !== 'Event' || !n.location) continue;
      const venue = typeof n.location.name === 'string' ? cheerio.load(n.location.name).text().trim() || null : null;
      const addr = n.location.address;
      const street = typeof addr === 'string' ? addr
        : addr && typeof addr === 'object' && typeof (addr as { streetAddress?: unknown }).streetAddress === 'string'
          ? (addr as { streetAddress: string }).streetAddress : null;
      found = { venue, address: street?.trim() || null };
      return;
    }
  });
  return found;
}

/** True when a location already names a street address ("500 Anacapa St"). */
export function hasStreetNumber(location: string): boolean {
  return /^\s*\d{1,5}\s+\S/.test(location);
}

/** The most event pages one night opens, and how many at once. */
const DETAIL_CAP = 80;
const DETAIL_CONCURRENCY = 4;

/** The town a listing location names, when it is just a town ("Ojai",
 *  "Carpinteria"); else Santa Barbara, where the listing lives. */
const TOWN = /^(santa barbara|goleta|isla vista|montecito|summerland|carpinteria|ojai|ventura|solvang|buellton|los olivos|santa ynez|lompoc|santa maria|los alamos)$/i;

async function fillFromDetailPages(out: RawCandidate[]): Promise<void> {
  const todo = out.filter((c) => c.sourceUrl && !hasStreetNumber(c.address ?? '')).slice(0, DETAIL_CAP);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const c = todo[i++];
      try {
        const loc = independentDetailLocation(await fetchHtml(c.sourceUrl as string, 'independent'));
        if (!loc?.address || !hasStreetNumber(loc.address)) continue;
        const listed = String((c.raw as { location?: string } | undefined)?.location ?? '').trim();
        const town = TOWN.test(listed) ? listed : 'Santa Barbara';
        c.address = /santa barbara|goleta|montecito|carpinteria|summerland|isla vista|ojai|solvang|, ca\b/i.test(loc.address)
          ? loc.address : `${loc.address}, ${town}, CA`;
        if (loc.venue) c.venueName = loc.venue;
      } catch {
        // One page failing keeps the listing's own location.
      }
    }
  };
  await Promise.all(Array.from({ length: DETAIL_CONCURRENCY }, worker));
}

export const independent: SourceAdapter = {
  key: 'independent',
  label: 'The Independent',
  async fetch(): Promise<RawCandidate[]> {
    const $ = cheerio.load(await fetchHtml(`${ORIGIN}/events/`, 'independent'));
    const out: RawCandidate[] = [];
    $('article.events, article.type-events').each((_, el) => {
      const $a = $(el);
      const link = $a.find('h4.entry-title a').first();
      const title = link.text().trim();
      const sourceUrl = link.attr('href');
      if (!title || !sourceUrl) return;
      const dateText = $a.find('.event-date').first().text().trim();
      const timeText = $a.find('.event-time').first().text().trim();
      const location = $a.find('.event-location').first().text().replace(/\s+/g, ' ').trim();
      const startISO = parseIndependentDate(dateText, timeText) ?? undefined;
      out.push({
        source: 'independent',
        title,
        venueName: location || 'Santa Barbara',
        address: location ? `${location}, Santa Barbara, CA` : 'Santa Barbara, CA',
        tier: 1,
        category: classifyIndependent($a.attr('class') ?? ''),
        type: 'event',
        startISO,
        startStrategy: startISO ? 'server_detail' : 'none',
        priceLow: null,
        explicitlyFree: false,
        sourceUrl,
        buyUrl: sourceUrl,
        raw: { dateText, timeText, location },
      });
    });
    await fillFromDetailPages(out);
    return out;
  },
};
