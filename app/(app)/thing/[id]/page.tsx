import { getPublishedThingsCached, getThingBySlugOrIdOnce } from "@/lib/cachedData";
import { buildVenuePage } from "@/lib/venuePage";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import {getNearbyThings, type Thing } from "@/lib/things";
import { getGuidesFeaturingThing } from "@/lib/guides";
import { areaLabelForThing, areaShortForThing } from "@/lib/areas";
import { AREA_FIELD, nearbyIn } from "@/lib/strings";
import { DetailActions } from "@/components/detail/DetailActions";
import { FlagButton } from "@/components/detail/FlagButton";
import { OpenNow } from "@/components/detail/OpenNow";
import { BackButton } from "@/components/detail/BackButton";
import { ArchivedBanner } from "@/components/detail/ArchivedBanner";
import { EmailSignup } from "@/components/signup/EmailSignup";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { addressName, normStreet, resolveVenue } from "@/lib/venueResolve";
import { pictureFor, pictureSrc } from "@/lib/home/picture";
import { regularWhen } from "@/lib/home/regular";
import { whereWord } from "@/lib/home/feed";
import { cleanText } from "@/lib/text/stripEmDash";
import { detailWhen } from "@/lib/format/eventTime";
import { eventPageTitle } from "@/lib/seo/pageMeta";
import { resolveOutbound } from "@/lib/links/outbound";
import { isRealSecret } from "@/lib/quality/localSecret";
import { thingJsonLd } from "@/lib/seo/jsonLd";
import { absoluteUrl, thingPath, guidePath, isUuid } from "@/lib/seo/site";
import { redirectTargetFor } from "@/lib/links/redirects";
import { isOver } from "@/components/explore/derive";

export const revalidate = 300; // R1 W1.6, ISR safety net behind /api/revalidate

/**
 * Performance pass (2026-09-22). An empty list turns on caching for pages that
 * are built the first time someone visits them. Without it, this route could
 * not be cached at all (TP-A3-03) and every visitor waited for a full rebuild
 * from the database (measured 0.7 to 0.9 s on production). Now the first
 * visitor builds the page and everyone after gets the stored copy, refreshed on
 * the same 5-minute window and immediately by revalidatePublic().
 */
export async function generateStaticParams() {
  return [];
}

const SETTING_LABEL: Record<NonNullable<Thing["setting"]>, string> = {
  indoor: "Indoor",
  outdoor: "Outdoor",
  both: "Indoor & outdoor",
};

const STAMP_FMT = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Los_Angeles",
  month: "short",
  year: "numeric",
});

/** R1 W2.2 (DET-014). "Verified · Jul 2026", but ONLY while the check is still
 *  worth something. A stamp older than 90 days is not reassurance, it is a claim
 *  the site cannot stand behind, so it is hidden rather than shown stale. */
export const VERIFIED_MAX_AGE_DAYS = 90;

export function verifiedLabel(iso: string | null, now: Date = new Date()): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const ageDays = (now.getTime() - d.getTime()) / 86_400_000;
  if (ageDays > VERIFIED_MAX_AGE_DAYS) return null;
  // A stamp dated in the future is not credible either.
  if (ageDays < -1) return null;
  return `Verified · ${STAMP_FMT.format(d)}`;
}

/** The human-readable neighborhood/zone for titles + JSON-LD, "Santa Barbara"
 *  as the safe fallback (never the placeholder "other"). */
function whereLabel(t: Thing): string {
  // R1 W4.1: one label, from the one module. The city name is still the fallback
  // HERE, because a page title needs some place name; on the page body itself an
  // unknown area renders as nothing (see neighborhoodLabel below).
  return areaLabelForThing(t) ?? "Santa Barbara";
}

function truncate(s: string, n: number): string {
  const clean = s.trim();
  return clean.length <= n ? clean : `${clean.slice(0, n - 1).trimEnd()}…`;
}

// Elevation v1 · Gate 2 · G2.3, per-page metadata: a unique title + the real
// what-it-is description + a self-referential canonical at the slug URL. Never the
// sitewide default. The per-thing OG image comes from the colocated
// opengraph-image route (G2.4), auto-wired by Next.
export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const t = await getThingBySlugOrIdOnce(id);
  if (!t) return { title: "Not found · SB Daymaker" };
  // Rebuild Wave 2 (R06). An event's title carries its date and venue.
  const title = t.type === "event" && t.starts_at
    ? eventPageTitle(t, whereLabel(t))
    : `${t.title} · ${whereLabel(t)} · SB Daymaker`;
  const description = truncate(
    t.blurb ?? t.reason_to_go ?? t.blurb_long ?? `${t.title} in Santa Barbara.`,
    155,
  );
  const canonical = thingPath(t);
  return {
    title,
    description,
    alternates: { canonical },
    openGraph: { title, description, url: canonical, type: t.type === "event" ? "article" : "website" },
    twitter: { card: "summary_large_image", title, description },
    // R1 W2.2. An archived page stays reachable so saved and shared links never
    // 404, but it is not something search should be sending new people to.
    ...(t.status === "archived" ? { robots: { index: false, follow: true } } : {}),
  };
}

export default async function ThingPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const t = await getThingBySlugOrIdOnce(id);

  // R1 W6.7 (DET-007). A page with a slug has ONE address. A UUID URL still
  // works, because old saves, old shares and old inbound links use it, but it
  // moves permanently to the slug: a 308, so a share of a share carries the
  // readable URL and search engines fold the two into one page.
  if (t?.slug && isUuid(id)) permanentRedirect(thingPath(t));

  // R1 W7.3. When this render happened, for "already happened". A server
  // component, so there is no client render to disagree with it.
  // eslint-disable-next-line react-hooks/purity -- async server component, renders once per request, so reading the request's clock here is correct
  const renderedAt = Date.now();

  // G3.5, cross-link data: guides this thing stars in, and nearby same-zone things.
  const [guidesFeaturing, nearby] = t
    ? await Promise.all([
        getGuidesFeaturingThing(t.id),
        // R1 W2.6, five distinct titles, deduped by series inside getNearbyThings.
        t.nearby_zone ? getNearbyThings(t.nearby_zone, t.id, 5) : Promise.resolve([]),
      ])
    : [[], []];

  if (!t) {
    // R1 W6.7 (DET-007). Before giving up, ask whether this path MOVED. An old
    // slug (one that was shortened, or a duplicate folded into its survivor) has
    // a row in url_redirects; the proxy only catches UUID-shaped segments, so
    // until now an old slug fell straight through to this dead end.
    const moved = await redirectTargetFor(`/thing/${id}`);
    if (moved) permanentRedirect(moved);
    // R1 W6.7 (EDG-001). notFound(), not an inline empty state: the words were
    // already right, the STATUS was not. This used to answer 200, which tells a
    // crawler a dead listing is a healthy page. The copy now lives in this
    // segment's not-found.tsx and the response is a real 404.
    notFound();
  }

  // R1 W4.1 (DET-009). One area label from lib/areas.ts. Unknown renders as
  // nothing: never "other", never the city name standing in for an answer.
  const neighborhoodLabel = areaLabelForThing(t);
  const areaShort = whereWord(t);

  // Rebuild Wave 3, task 6 (X12). Where it is: the venue (linked to its page),
  // then the area, then the street address on a line of its own.
  const venueIndex = t.type === "event" || t.type === "happyhour" ? await getVenueIndex() : null;
  const venue = venueIndex ? resolveVenue(t, venueIndex) : null;
  // Rebuild Wave 6 (task 3). A passed event's page stays and says so, with a
  // link to its venue's page when that page exists (a venue known only from
  // its own upcoming events has none once they are over).
  const over = isOver(t, renderedAt);
  const pastVenue =
    over && venue && venueIndex && buildVenuePage(venue.key, await getPublishedThingsCached(), venueIndex, renderedAt)
      ? { name: venue.name, href: `/venue/${venue.key}` }
      : null;
  // A town alone ("Santa Barbara, Santa Barbara, CA") says nothing the area
  // does not, so it is shown only when it has a street or a place name.
  const rawAddress = t.address?.trim() || null;
  const address = rawAddress && (normStreet(rawAddress) || addressName(rawAddress)) ? rawAddress : null;
  const whereText = areaShort && areaShort !== venue?.name ? areaShort : null;

  // G1.3, the Directions destination: a real address, else stored coordinates.
  const directionsDest = address ?? (t.lat != null && t.lng != null ? `${t.lat},${t.lng}` : null);
  const directionsHref = directionsDest
    ? `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(directionsDest)}`
    : null;

  // When it is, said first (X8: facts first). A weekly regular reads
  // "Every Wednesday · 6:35 PM"; a dated event "Saturday, Dec 12, 8 PM".
  const regular = t.happening_tier === 2;
  const when = regular ? regularWhen(t) : t.starts_at ? detailWhen(t) : "";

  // The remaining facts. Price only when it is known: the outbound button
  // covers the rest, so the page never says "Check site".
  const facts: { k: string; v: string }[] = [];
  const price = t.price_note?.trim() || (t.free ? "Free" : t.price_band);
  if (price) facts.push({ k: "Price", v: price });
  if (t.is_21_plus) facts.push({ k: "Age", v: "21+" });
  if (t.setting) facts.push({ k: "Setting", v: SETTING_LABEL[t.setting] });
  if (!address && neighborhoodLabel && neighborhoodLabel !== areaShort) facts.push({ k: AREA_FIELD, v: neighborhoodLabel });

  // G1.4, the outbound link label adapts to type, price and destination.
  const outbound = resolveOutbound(t);

  // R1 W8.2 (XC-004). "Verified" means a person checked it: verified_at only.
  const stamp = t.quality_tier === 1 ? verifiedLabel(t.verified_at) : null;

  // G1.8, Local's Secret only when it is a genuine secret.
  const showSecret = t.local_note ? isRealSecret(t.local_note, t) : false;

  const body = cleanText(t.blurb_long ?? t.blurb ?? null);
  const reason = cleanText(t.reason_to_go ?? null);

  // The same picture as the card, drawn larger (lib/art/pick.ts).
  const pic = pictureFor(t);

  // G2.5, Event / LocalBusiness + Breadcrumb JSON-LD for crawlers.
  // "<" escaped (Next's JSON-LD guide) so a scraped title can never close the tag.
  // Rebuild Wave 6. The Event's location names the venue the page shows, when
  // the row carries no venue name of its own (the resolver found it).
  // Rebuild Wave 4: the image is the painting, never a stored photo.
  const ldThing = { ...t, venue_name: t.venue_name ?? venue?.name ?? null, art: absoluteUrl(pictureSrc(pic, 1024)) };
  const jsonLd = JSON.stringify(thingJsonLd(ldThing, absoluteUrl(thingPath(t)), thingPath(t))).replace(/</g, "\\u003c");

  return (
    <div className="sbd-page sbd-ev">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: jsonLd }}
      />
      <BackButton />

      {/* R1 W2.2 and W7.3. Said before anything else, so a finished event is
          never read as an upcoming one. */}
      {over ? <ArchivedBanner startsAt={t.starts_at} venue={pastVenue} /> : null}

      <img
        className="sbd-ev__pic"
        src={pictureSrc(pic, 1024)}
        srcSet={`${pictureSrc(pic, 256)} 256w, ${pictureSrc(pic, 1024)} 1024w`}
        sizes="(max-width: 600px) calc(100vw - 32px), 560px"
        alt=""
        width={1024}
        height={1024}
        fetchPriority="high"
        decoding="async"
      />

      <div className="sbd-ev__lead">
        {when ? <p className="sbd-ev__when">{when}</p> : null}
        <h1 className="sbd-page__h1">{cleanText(t.title) ?? t.title}</h1>
        {venue || whereText || address ? (
          <p className="sbd-ev__where">
            {venue ? <Link href={`/venue/${venue.key}`}>{venue.name}</Link> : null}
            {venue && whereText ? <span aria-hidden="true"> · </span> : null}
            {whereText ? <span>{whereText}</span> : null}
            {address && address !== venue?.name ? <span className="sbd-ev__addr">{address}</span> : null}
          </p>
        ) : null}
      </div>

      {/* G1.5, open now, from stored hours; nothing when hours are unknown. */}
      <OpenNow hours={t.hours} />

      <div className="sbd-ev__actions">
        {outbound ? (
          <a className="sbd-btn2 sbd-btn2--block" href={outbound.href} target="_blank" rel="noopener noreferrer">
            {outbound.label}
          </a>
        ) : null}
        <DetailActions
          id={t.id}
          title={t.title}
          path={thingPath(t)}
          directionsHref={directionsHref}
          calendarHref={t.starts_at && !regular && !over ? `/api/calendar/${t.id}` : null}
        />
      </div>

      {facts.length > 0 ? (
        <dl className="sbd-facts sbd-section">
          {facts.map((f) => (
            <div key={f.k} className="sbd-facts__row">
              <dt>{f.k}</dt>
              <dd>{f.v}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      {reason || body ? (
        <div className="sbd-prose sbd-section">
          {reason && reason !== body ? <p className="sbd-ev__reason">{reason}</p> : null}
          {body ? <p>{body}</p> : null}
        </div>
      ) : null}

      {/* G1.7, the outdoor "Before you go" note, only when present. */}
      {t.practical_note ? (
        <aside className="sbd-panel sbd-section">
          <h2 className="sbd-section__h">Before you go</h2>
          <p className="sbd-prose">{t.practical_note}</p>
        </aside>
      ) : null}

      {showSecret ? (
        <aside className="sbd-panel sbd-section">
          <h2 className="sbd-section__h">Local&rsquo;s secret</h2>
          <p className="sbd-prose">{t.local_note}</p>
        </aside>
      ) : null}

      {stamp ? <p className="sbd-ev__stamp">{stamp}</p> : null}

      {/* G3.5, Thing to Guide: this thing is in a published guide. */}
      {guidesFeaturing.length > 0 ? (
        <p className="sbd-ev__featured">
          In the guide{guidesFeaturing.length > 1 ? "s" : ""}{" "}
          {guidesFeaturing.map((g, i) => (
            <span key={g.id}>
              {i > 0 ? ", " : ""}
              <Link href={guidePath(g)}>{g.title}</Link>
            </span>
          ))}
        </p>
      ) : null}

      {/* G3.5, nearby: a few same-area things. */}
      {nearby.length > 0 && t.nearby_zone ? (
        <section className="sbd-section">
          <h2 className="sbd-section__h">{nearbyIn(areaShortForThing(t) ?? neighborhoodLabel ?? "")}</h2>
          <ul className="sbd-ev__nearby">
            {nearby.map((n) => (
              <li key={n.id}>
                <Link href={thingPath(n)}>{cleanText(n.title) ?? n.title}</Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {/* Rebuild Wave 3 (E8). The signup block closes the page. */}
      <section className="sbd-section sbd-signupslot">
        <EmailSignup />
      </section>

      {/* G3.6, one-tap correction flag (no personal data). */}
      <div className="sbd-ev__flag">
        <FlagButton thingId={t.id} />
      </div>
    </div>
  );
}
