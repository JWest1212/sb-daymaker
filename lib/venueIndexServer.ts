// lib/venueIndexServer.ts
//
// Rebuild Wave 3, task 7 (X12). Reads what lib/venueResolve.ts needs to tell
// which venue an event is at: the venue registry, the listed places attached to
// a venue (for their street address), and the sources that read one venue's
// own calendar (public_venue_sources(), docs/rebuild-dec-2026/ddl/wave-3.sql).
// Public reads only, through the anon key. Any part that fails to load is
// simply left out: the resolver then answers from what it has.

import { unstable_cache } from "next/cache";
import { PUBLIC_DATA_TAG } from "./cachedData";
import { buildVenueIndex, type VenueIndex } from "./venueResolve";
import { readVenueIndexData } from "./venueIndexData";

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
