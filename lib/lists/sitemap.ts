// lib/lists/sitemap.ts
//
// Rebuild Wave 6 (T7, task 3). Which venue pages belong in the sitemap: every
// venue an upcoming event or weekly regular resolves to, kept only when its
// page lists something today. A venue known from one event that has ended has
// no page worth sending anyone to. Pure given its inputs.

import type { Thing } from "@/lib/things";
import { resolveVenue, type VenueIndex } from "@/lib/venueResolve";
import { buildVenuePage } from "@/lib/venuePage";
import { isOver } from "@/components/explore/derive";

export function listedVenueKeys(things: Thing[], index: VenueIndex, nowMs: number): string[] {
  const keys = new Set<string>();
  for (const t of things) {
    if (t.type !== "event" && t.type !== "happyhour") continue;
    if (t.happening_tier === 3 || isOver(t, nowMs)) continue;
    const v = resolveVenue(t, index);
    if (v) keys.add(v.key);
  }
  return [...keys]
    .filter((key) => {
      const page = buildVenuePage(key, things, index, nowMs);
      return !!page && page.upcoming.length + page.regulars.length > 0;
    })
    .sort();
}
