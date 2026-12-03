// lib/venueIndexServer.ts
//
// Rebuild Wave 3, task 7 (X12). Reads what lib/venueResolve.ts needs to tell
// which venue an event is at: the venue registry, the listed places attached to
// a venue (for their street address), and the sources that read one venue's
// own calendar (public_venue_sources(), docs/rebuild-dec-2026/ddl/wave-3.sql).
// Public reads only, through the anon key. Any part that fails to load is
// simply left out: the resolver then answers from what it has.

import { unstable_cache } from "next/cache";
import { getSupabase } from "./supabase";
import { PUBLIC_DATA_TAG } from "./cachedData";
import {
  buildVenueIndex,
  hostOf,
  sourceVenueName,
  type VenueIndex,
  type VenuePlace,
  type VenueRow,
  type VenueSource,
} from "./venueResolve";
import { cleanText } from "./text/stripEmDash";

interface VenueIndexData {
  venues: VenueRow[];
  places: VenuePlace[];
  sources: VenueSource[];
}

async function readVenueIndexData(): Promise<VenueIndexData> {
  const sb = getSupabase();
  if (!sb) return { venues: [], places: [], sources: [] };
  const [venues, places, sources] = await Promise.all([
    sb.from("venues").select("id, key, display_name, name_patterns, lat, lng"),
    sb
      .from("things")
      .select("venue_id, address, buy_url")
      .eq("status", "published")
      .eq("type", "place")
      .not("venue_id", "is", null),
    sb.rpc("public_venue_sources"),
  ]);
  const venueRows: VenueRow[] = (venues.data ?? []).map((v) => ({
    id: v.id as string,
    key: v.key as string,
    display_name: cleanText(v.display_name as string) ?? (v.display_name as string),
    name_patterns: (v.name_patterns as string[] | null) ?? [],
    lat: (v.lat as number | null) ?? null,
    lng: (v.lng as number | null) ?? null,
  }));
  const placeRows: VenuePlace[] = (places.data ?? []).map((p) => ({
    venue_id: p.venue_id as string,
    address: (p.address as string | null) ?? null,
    buy_url: (p.buy_url as string | null) ?? null,
  }));
  const sourceRows: VenueSource[] = ((sources.data as { url: string | null; label: string; venue_address: string }[] | null) ?? [])
    .map((s) => ({
      host: hostOf(s.url),
      name: cleanText(sourceVenueName(s.label)) ?? sourceVenueName(s.label),
      address: s.venue_address,
      url: s.url,
    }))
    .filter((s) => s.host && s.name);
  return { venues: venueRows, places: placeRows, sources: sourceRows };
}

/** The raw rows, kept like the rest of the public catalog: 5 minutes, and
 *  dropped by revalidatePublic(). Plain arrays, because the cache stores JSON
 *  and the index itself is made of Maps. */
const getVenueIndexDataCached = unstable_cache(readVenueIndexData, ["venue-index-data-v1"], {
  revalidate: 300,
  tags: [PUBLIC_DATA_TAG],
});

export async function getVenueIndex(): Promise<VenueIndex> {
  const d = await getVenueIndexDataCached();
  return buildVenueIndex(d.venues, d.places, d.sources);
}
