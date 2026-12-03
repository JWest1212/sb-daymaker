import { getThingBySlugOrIdOnce } from "@/lib/cachedData";
import { buildIcs, icsFileName } from "@/lib/calendar/ics";
import { absoluteUrl, thingPath } from "@/lib/seo/site";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { resolveVenue } from "@/lib/venueResolve";
import { cleanText } from "@/lib/text/stripEmDash";

// Rebuild Wave 3, task 6 (X14). The event page's "Add to calendar": one
// standard calendar file for one event, built from the cached catalog row.
// Phones open it straight into the calendar app. No feed, no account.
export const revalidate = 300;

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = await getThingBySlugOrIdOnce(id);
  if (!t || !t.starts_at) return new Response("Not found", { status: 404 });
  const venue = resolveVenue(t, await getVenueIndex());
  const address = t.address?.trim() || null;
  const location =
    venue && address && !address.toLowerCase().startsWith(venue.name.toLowerCase())
      ? `${venue.name}, ${address}`
      : (address ?? venue?.name ?? null);
  const ics = buildIcs(
    {
      id: t.id,
      title: cleanText(t.title) ?? t.title,
      starts_at: t.starts_at,
      ends_at: t.ends_at,
      all_day: t.all_day ?? false,
      location,
      description: cleanText(t.blurb_long ?? t.blurb ?? null),
      url: absoluteUrl(thingPath(t)),
    },
    Date.now(),
  );
  if (!ics) return new Response("Not found", { status: 404 });
  return new Response(ics, {
    headers: {
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename="${icsFileName(t.slug)}"`,
      "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
    },
  });
}
