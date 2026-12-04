import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { cache } from "react";
import { getPublishedThingsCached } from "@/lib/cachedData";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { buildVenuePage } from "@/lib/venuePage";
import { pageMeta } from "@/lib/seo/pageMeta";
import { jsonLdScript, listPageJsonLd } from "@/lib/seo/jsonLd";
import { happeningLine } from "@/lib/lists/pages";
import { EventCard } from "@/components/card/EventCard";
import { BackButton } from "@/components/detail/BackButton";
import { EmailSignup } from "@/components/signup/EmailSignup";

// Rebuild Wave 3, task 7 (X12). One page per venue: what is coming up there,
// the address, the venue's own website and directions. Built the first time
// someone opens it and kept like the event pages: five minutes, and dropped
// after each nightly run.
export const revalidate = 300;

export async function generateStaticParams() {
  return [];
}

const loadVenue = cache(async (key: string) => {
  const [things, index] = await Promise.all([getPublishedThingsCached(), getVenueIndex()]);
  return buildVenuePage(key, things, index, Date.now());
});

export async function generateMetadata({ params }: { params: Promise<{ key: string }> }): Promise<Metadata> {
  const { key } = await params;
  const v = await loadVenue(key);
  if (!v) return { title: "Not found · SB Daymaker" };
  const n = v.upcoming.length + v.regulars.length;
  const where = v.address ? `, ${v.address}` : "";
  return pageMeta({
    title: `${v.name} · What's on · SB Daymaker`,
    description: n
      ? `${n} upcoming ${n === 1 ? "event" : "events"} at ${v.name}${where}, with the time and the price on every one.`
      : `${v.name}${where}. What's on there, from SB Daymaker.`,
    path: `/venue/${v.key}`,
  });
}

export default async function VenuePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  const v = await loadVenue(key);
  if (!v) notFound();
  const n = v.upcoming.length;
  // Rebuild Wave 6 (T7). The venue's list for search: an ItemList of what is
  // on here and the Home > Venue breadcrumb.
  const json = jsonLdScript(
    listPageJsonLd(v.name, `/venue/${v.key}`, [...v.upcoming, ...v.regulars].map((i) => i.href)),
  );

  return (
    <div className="sbd-page sbd-venue">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
      <BackButton />
      <h1 className="sbd-page__h1">{v.name}</h1>
      {v.address ? <p className="sbd-page__sub">{v.address}</p> : null}
      {/* Rebuild Wave 6 (task 2). The count and the dates, in plain words. */}
      {v.range ? (
        <p className="sbd-page__sub">
          {v.range} · {happeningLine(n)}
        </p>
      ) : v.regulars.length ? (
        <p className="sbd-page__sub">Every week · {happeningLine(v.regulars.length)}</p>
      ) : null}
      {v.site || v.directionsHref ? (
        <div className="sbd-actions">
          {v.site ? (
            <a className="sbd-btn2" href={v.site} target="_blank" rel="noopener noreferrer">
              Website <span aria-hidden="true">↗</span>
            </a>
          ) : null}
          {v.directionsHref ? (
            <a className="sbd-btn2 sbd-btn2--quiet" href={v.directionsHref} target="_blank" rel="noopener noreferrer">
              Directions
            </a>
          ) : null}
        </div>
      ) : null}

      {n > 0 ? (
        <section className="sbd-group" aria-labelledby="sbd-venue-up">
          <h2 id="sbd-venue-up" className="sbd-group__h">
            Coming up<span className="sbd-group__n"> · {n}</span>
          </h2>
          <div className="sbd-list">
            {v.upcoming.map((item) => (
              <EventCard key={item.id} item={{ ...item, venue: null, venueHref: null }} />
            ))}
          </div>
        </section>
      ) : null}

      {v.regulars.length > 0 ? (
        <section className="sbd-group" aria-labelledby="sbd-venue-reg">
          <h2 id="sbd-venue-reg" className="sbd-group__h">
            Every week<span className="sbd-group__n"> · {v.regulars.length}</span>
          </h2>
          <div className="sbd-list">
            {v.regulars.map((item) => (
              <EventCard key={item.id} item={{ ...item, venue: null, venueHref: null }} />
            ))}
          </div>
        </section>
      ) : null}

      {n === 0 && v.regulars.length === 0 ? (
        <div className="sbd-empty2 sbd-section">
          <p>Nothing is listed at {v.name} right now.</p>
          <Link className="sbd-btn2" href="/">
            See what&rsquo;s happening
          </Link>
        </div>
      ) : null}

      <section className="sbd-section sbd-signupslot">
        <EmailSignup />
      </section>
    </div>
  );
}
