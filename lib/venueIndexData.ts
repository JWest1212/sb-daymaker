// lib/venueIndexData.ts
//
// Rebuild Wave 5. The reads behind the venue index (lib/venueIndexServer.ts),
// without Next's cache, so the edition drafter in the nightly worker can build
// the same index from its own client. Public facts only.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";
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

export interface VenueIndexData {
  venues: VenueRow[];
  places: VenuePlace[];
  sources: VenueSource[];
}

export async function readVenueIndexData(client?: SupabaseClient | null): Promise<VenueIndexData> {
  const sb = client ?? getSupabase();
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

/** The index itself, straight from the database. */
export async function loadVenueIndex(client?: SupabaseClient | null): Promise<VenueIndex> {
  const d = await readVenueIndexData(client);
  return buildVenueIndex(d.venues, d.places, d.sources);
}
