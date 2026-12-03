// lib/saved/rows.ts
//
// Rebuild Wave 3, task 8 (X7, P1, P2). What Saved and My day need for each
// saved id: the same card the home page shows (so a venue name reads the same
// everywhere), plus the few facts that order a day and draw a route. Built on
// the server, where the venue index lives (app/api/saved/cards), and sent to
// the browser, which holds the saves themselves.

import type { Thing } from "@/lib/things";
import { isOver } from "@/components/explore/derive";
import { toFeedItem, whereWord, type FeedItem } from "@/lib/home/feed";
import { regularWhen } from "@/lib/home/regular";
import { allDayLastKey, sbDayKey } from "@/lib/format/eventTime";
import { addressName, normStreet, resolveVenue, venueCoords, type VenueIndex } from "@/lib/venueResolve";

export interface SavedRow {
  item: FeedItem;
  /** dated: has a start; regular: a weekly schedule; place: neither. */
  kind: "dated" | "regular" | "place";
  slug: string | null;
  startsAt: string | null;
  endsAt: string | null;
  allDay: boolean;
  /** SB days the row covers, first and last (the same day for a timed event). */
  firstDay: string | null;
  lastDay: string | null;
  /** Over at the time the server answered. */
  over: boolean;
  lat: number | null;
  lng: number | null;
  /** A street address or a named place, never a bare town. */
  address: string | null;
  venue: string | null;
  area: string | null;
  /** One line for a shared day. */
  blurb: string;
}

export function toSavedRow(t: Thing, index: VenueIndex, nowMs: number): SavedRow {
  const item = toFeedItem(t, index);
  const kind: SavedRow["kind"] =
    t.happening_tier === 2 && regularWhen(t) ? "regular" : t.starts_at && t.happening_tier !== 3 ? "dated" : "place";
  const firstDay = kind === "dated" && t.starts_at ? sbDayKey(t.starts_at) : null;
  const lastDay =
    kind === "dated" && t.starts_at ? (t.all_day ? allDayLastKey(t.starts_at, t.ends_at) : firstDay) : null;
  const raw = t.address?.trim() || null;
  const address = raw && (normStreet(raw) || addressName(raw)) ? raw : null;
  const venue = t.type === "event" || t.type === "happyhour" ? resolveVenue(t, index) : null;
  // The row's own position, else its venue's (most event rows carry none).
  const at = t.lat != null && t.lng != null ? { lat: t.lat, lng: t.lng } : venueCoords(venue?.key, index);
  return {
    item,
    kind,
    slug: t.slug,
    startsAt: t.starts_at,
    endsAt: t.ends_at,
    allDay: !!t.all_day,
    firstDay,
    lastDay,
    over: isOver(t, nowMs),
    lat: at?.lat ?? null,
    lng: at?.lng ?? null,
    address,
    venue: venue?.name ?? (t.type === "place" ? item.title : null),
    area: whereWord(t),
    blurb: item.line,
  };
}
