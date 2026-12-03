// lib/home/homeData.ts
//
// Rebuild Wave 3, tasks 4 and 5 (T6). What the home page carries in its first
// response, built on the server from the cached catalog: Today and This weekend
// as compact card rows, This month as counts only (its list loads on demand from
// /api/home/month), and the guide teasers for G6.
//
// Server only. The page that calls this is rebuilt every few minutes and after
// each nightly run (revalidatePublic), so this runs once per rebuild, not once
// per visitor.

import { getPublishedThingsCached } from "@/lib/cachedData";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { getPublishedGuides } from "@/lib/guides";
import { areaForNearbyZone, AREAS } from "@/lib/areas";
import { weekendKeys } from "@/lib/explore";
import { guidePath } from "@/lib/seo/site";
import { buildHorizon, dayOf, type FeedItem } from "./feed";
import { daysView, type Filter } from "./view";
import { CATEGORIES } from "./categories";
import type { CountMatrix, GuideTeaser } from "@/components/home/HomeClient";

export interface HomeData {
  today: FeedItem[];
  weekend: FeedItem[];
  weekendFirstDay: string;
  monthFirstDay: string;
  monthCounts: CountMatrix;
  guides: GuideTeaser[];
  serverNow: number;
}

/** This weekend's first day to list: Friday, or today once the weekend began. */
function weekendFirst(nowMs: number): string {
  const today = dayOf(nowMs);
  const { fri } = weekendKeys(nowMs);
  return fri < today ? today : fri;
}

/** This month's items, built from the cached catalog. Shared by the home page
 *  (for its counts) and /api/home/month (for the list), so the two agree. */
export async function monthItems(nowMs: number): Promise<FeedItem[]> {
  const [things, venues] = await Promise.all([getPublishedThingsCached(), getVenueIndex()]);
  return buildHorizon(things, "month", nowMs, venues);
}

/** Month counts for every Area and category pairing, so the tab shows a true
 *  number before the list itself is fetched. */
function monthMatrix(items: FeedItem[], nowMs: number): CountMatrix {
  const firstDay = dayOf(nowMs);
  const areas = ["", ...AREAS.map((a) => a.key)];
  const cats = ["", ...CATEGORIES.map((c) => c.key)];
  const out: CountMatrix = {};
  for (const a of areas) {
    const row: Record<string, number> = {};
    for (const c of cats) {
      const filter = { area: a || null, cat: c || null } as Filter;
      const n = daysView(items, "This month", firstDay, { nowMs, filter, lastVisit: null }).count;
      if (n > 0) row[c] = n;
    }
    out[a] = row;
  }
  return out;
}

export async function getHomeData(nowMs: number): Promise<HomeData> {
  const [things, venues, guides] = await Promise.all([
    getPublishedThingsCached(),
    getVenueIndex(),
    getPublishedGuides(),
  ]);
  const today = buildHorizon(things, "today", nowMs, venues);
  const weekend = buildHorizon(things, "weekend", nowMs, venues);
  const month = buildHorizon(things, "month", nowMs, venues);
  const teasers: GuideTeaser[] = [];
  for (const g of guides) {
    const area = areaForNearbyZone(g.zone);
    if (!area) continue;
    teasers.push({ href: guidePath(g), title: g.title, kicker: g.kicker, area });
  }
  return {
    today,
    weekend,
    weekendFirstDay: weekendFirst(nowMs),
    monthFirstDay: dayOf(nowMs),
    monthCounts: monthMatrix(month, nowMs),
    guides: teasers,
    serverNow: nowMs,
  };
}
