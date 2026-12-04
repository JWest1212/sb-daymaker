// lib/venuePage.ts
//
// Rebuild Wave 3, task 7 (X12). One page per venue: its upcoming events as
// cards, its address, a link out and directions. The events are the catalog
// rows that lib/venueResolve.ts places at this venue, so the page lists exactly
// what the cards link to it from. Pure given its inputs; the page reads the
// cached catalog and venue index and passes them in.

import type { Thing } from "@/lib/things";
import { collapseSeries } from "@/lib/explore";
import { isOver } from "@/components/explore/derive";
import { toFeedItem, type FeedItem } from "@/lib/home/feed";
import { pictureFor, pictureVariants } from "@/lib/home/picture";
import { regularWhen } from "@/lib/home/regular";
import { sbDay } from "@/lib/explore";
import { spanLabel } from "@/lib/lists/pages";
import {
  KNOWN_VENUES,
  addressName,
  normName,
  normStreet,
  resolveVenue,
  type VenueIndex,
} from "@/lib/venueResolve";

export interface VenuePage {
  key: string;
  name: string;
  address: string | null;
  /** The venue's own website, when known. */
  site: string | null;
  directionsHref: string | null;
  /** Dated events, soonest first, one card per series. */
  upcoming: FeedItem[];
  /** Weekly regulars here. */
  regulars: FeedItem[];
  /** Rebuild Wave 6. The dates the upcoming list covers, "Dec 4 to Jan 30",
   *  or null when nothing dated is listed. */
  range: string | null;
}

function usefulAddress(a: string | null | undefined): string | null {
  const v = a?.trim();
  return v && (normStreet(v) || addressName(v)) ? v : null;
}

/** The address most of the venue's own rows give, when nothing better is known. */
function commonAddress(things: Thing[]): string | null {
  const tally = new Map<string, { address: string; n: number }>();
  for (const t of things) {
    const a = usefulAddress(t.address);
    const street = a ? normStreet(a) : null;
    if (!a || !street) continue;
    const cur = tally.get(street) ?? { address: a, n: 0 };
    cur.n += 1;
    tally.set(street, cur);
  }
  let best: { address: string; n: number } | null = null;
  for (const v of tally.values()) if (!best || v.n > best.n) best = v;
  return best?.address ?? null;
}

function originOf(url: string | null | undefined): string | null {
  try {
    return url ? new URL(url).origin : null;
  } catch {
    return null;
  }
}

export function buildVenuePage(key: string, things: Thing[], index: VenueIndex, nowMs: number): VenuePage | null {
  const here = things.filter(
    (t) =>
      (t.type === "event" || t.type === "happyhour") &&
      t.happening_tier !== 3 &&
      resolveVenue(t, index)?.key === key &&
      !isOver(t, nowMs),
  );
  const known = KNOWN_VENUES.find((k) => k.key === key) ?? null;
  const row = [...index.byId.values()].find((v) => v.key === key && index.trusted.has(v.id)) ?? null;
  const resolvedName = here.length ? resolveVenue(here[0], index)?.name ?? null : null;
  const name = known?.name ?? resolvedName ?? row?.display_name ?? null;
  if (!name) return null;

  const place = row ? index.placeByVenue.get(row.id) : undefined;
  const address = known?.address ?? usefulAddress(place?.address) ?? commonAddress(here);
  const street = normStreet(address);
  const source = street ? index.sourceByStreet.get(street) : undefined;
  const sourceByName = [...index.sourceByHost.values()].find((s) => normName(s.name) === normName(name));
  const site = known?.site ?? originOf(place?.buy_url) ?? originOf(source?.url) ?? originOf(sourceByName?.url);

  const dest = address ?? (row?.lat != null && row?.lng != null ? `${row.lat},${row.lng}` : null);
  const directionsHref = dest
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(address ? `${name}, ${address}` : dest)}`
    : null;

  const dated = here
    .filter((t) => t.happening_tier === 1 && t.starts_at)
    .sort((a, b) => a.starts_at!.localeCompare(b.starts_at!));
  const upcoming: FeedItem[] = [];
  let prev: string | null = null;
  for (const g of collapseSeries(dated)) {
    const item = toFeedItem(g.lead, index, { dates: g.occurrences.length, cadence: g.cadence });
    // Neighbouring cards never share a picture when the subject has another.
    const n = pictureVariants(g.lead);
    for (let bump = 1; item.pic === prev && bump < n; bump++) item.pic = pictureFor(g.lead, bump);
    prev = item.pic;
    upcoming.push(item);
  }
  const regulars = here
    .filter((t) => t.happening_tier === 2 && regularWhen(t))
    .map((t) => toFeedItem(t, index));

  // A run that began before today counts from today, as on the lists.
  const today = sbDay(nowMs);
  const days = upcoming.map((i) => (i.day && i.day > today ? i.day : today)).sort();
  const range = days.length ? spanLabel(days[0], days[days.length - 1]) : null;

  return { key, name, address, site, directionsHref, upcoming, regulars, range };
}
