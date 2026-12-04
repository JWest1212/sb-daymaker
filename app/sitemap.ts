import { getPublishedThingsCached } from "@/lib/cachedData";
import type { MetadataRoute } from "next";
import { getPublishedGuides } from "@/lib/guides";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { SITE_URL, thingPath, guidePath } from "@/lib/seo/site";
import { isOver } from "@/components/explore/derive";
import { listedVenueKeys } from "@/lib/lists/sitemap";
import { AREA_PAGES } from "@/lib/lists/pages";

// Elevation v1 · Gate 2 · G2.7, the sitemap: every published thing + guide slug
// and the core routes, with lastModified from updated_at. getPublishedThings
// already excludes quality_tier=3, so quarantined entries never enter the sitemap.
//
// Rebuild Wave 6 (T7, task 3). Adds the lasting list pages (/tonight,
// /live-music, /free, /family), the 8 area pages and every venue page that
// lists something. An event leaves the sitemap the moment it is over; its page
// stays and says so, with a link to its venue (app/(app)/thing/[id]).

export const revalidate = 3600; // rebuild hourly, and after each nightly run

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const now = Date.now();
  const [things, guides, venues] = await Promise.all([getPublishedThingsCached(), getPublishedGuides(), getVenueIndex()]);

  const core: MetadataRoute.Sitemap = [
    { url: SITE_URL, changeFrequency: "daily", priority: 1 },
    { url: `${SITE_URL}/tonight`, changeFrequency: "hourly", priority: 0.9 },
    { url: `${SITE_URL}/weekend`, changeFrequency: "daily", priority: 0.9 },
    { url: `${SITE_URL}/live-music`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/free`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/family`, changeFrequency: "daily", priority: 0.8 },
    { url: `${SITE_URL}/discover`, changeFrequency: "weekly", priority: 0.8 },
    { url: `${SITE_URL}/saved`, changeFrequency: "monthly", priority: 0.3 },
  ];

  const areaEntries: MetadataRoute.Sitemap = AREA_PAGES.map((a) => ({
    url: `${SITE_URL}${a.path}`,
    changeFrequency: "daily",
    priority: 0.7,
  }));

  const venueEntries: MetadataRoute.Sitemap = listedVenueKeys(things, venues, now).map((key) => ({
    url: `${SITE_URL}/venue/${key}`,
    changeFrequency: "daily",
    priority: 0.6,
  }));

  const guideEntries: MetadataRoute.Sitemap = guides
    .filter((g) => g.slug)
    .map((g) => ({
      url: `${SITE_URL}${guidePath(g)}`,
      lastModified: g.updated_at ? new Date(g.updated_at) : undefined,
      changeFrequency: "weekly",
      priority: 0.8,
    }));

  const thingEntries: MetadataRoute.Sitemap = things
    .filter((t) => t.slug && !isOver(t, now))
    .map((t) => ({
      url: `${SITE_URL}${thingPath(t)}`,
      lastModified: t.updated_at ? new Date(t.updated_at) : undefined,
      changeFrequency: t.type === "event" ? "daily" : "weekly",
      priority: 0.6,
    }));

  return [...core, ...areaEntries, ...venueEntries, ...guideEntries, ...thingEntries];
}
