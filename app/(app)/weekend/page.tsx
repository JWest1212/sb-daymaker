import type { Metadata } from "next";
import { pageMeta } from "@/lib/seo/pageMeta";
import { getPublishedThingsCached } from "@/lib/cachedData";
import { getVenueIndex } from "@/lib/venueIndexServer";
import { weekendKeys } from "@/lib/explore";
import { buildWeekend } from "@/lib/edition/weekend";
import { windowLabel } from "@/lib/edition/render";
import type { Row } from "@/lib/home/view";
import { jsonLdScript, listPageJsonLd } from "@/lib/seo/jsonLd";
import { EventCard } from "@/components/card/EventCard";
import { EmailSignup } from "@/components/signup/EmailSignup";

// Rebuild Wave 5, task 7 (E9 A, T7). "This weekend in Santa Barbara": the same
// list as the Thursday email (lib/edition/weekend.ts builds both), with every
// event by day and the signup block. The email's "See all N on Saturday" lines
// land on the day's anchor here. Built ahead: rebuilt at most every five
// minutes, after each nightly run and after each send (revalidatePath).
export const revalidate = 300;

export const metadata: Metadata = pageMeta({
  title: "This Weekend in Santa Barbara · SB Daymaker",
  description:
    "Everything happening in Santa Barbara this weekend, Friday night to Sunday, by day, with the time and the place on every one.",
  path: "/weekend",
});

function RowView({ row }: { row: Row }) {
  if (row.kind === "programs") {
    return (
      <details className="sbd-programs">
        <summary className="sbd-programs__sum">
          <span className="sbd-programs__label">{row.label}</span>
          <span className="sbd-programs__hint">Show</span>
        </summary>
        <div className="sbd-list">
          {row.items.map((it) => (
            <EventCard key={it.id} item={it} showDay={false} headingLevel={4} />
          ))}
        </div>
      </details>
    );
  }
  return <EventCard item={row.item} showDay={false} />;
}

export default async function WeekendPage() {
  // eslint-disable-next-line react-hooks/purity -- a server component, rendered once per rebuild
  const now = Date.now();
  const [things, venues] = await Promise.all([getPublishedThingsCached(), getVenueIndex()]);
  const { fri, sat, sun } = weekendKeys(now);
  const weekend = buildWeekend(things, venues, [fri, sat, sun], now);
  const days = weekend.days;
  // Rebuild Wave 6 (T7). The weekend's ItemList and breadcrumb for search.
  const json = jsonLdScript(listPageJsonLd("This weekend in Santa Barbara", "/weekend", weekend.items.map((i) => i.href)));

  return (
    <section className="sbd-feed sbd-weekend" aria-labelledby="sbd-weekend-h">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
      <h1 id="sbd-weekend-h" className="sbd-feed__h">
        This weekend in Santa Barbara
      </h1>
      <p className="sbd-feed__filters">
        {windowLabel([fri, sat, sun])} · {weekend.count} {weekend.count === 1 ? "thing" : "things"} happening
      </p>
      <nav className="sbd-weekend__jump" aria-label="Days">
        {days.map((d) => (
          <a key={d.key} href={`#${d.name.toLowerCase()}`} className="sbd-chip">
            {d.name} · {d.count}
          </a>
        ))}
      </nav>
      {days.map((d, i) => (
        <div key={d.key} className="sbd-group" id={d.name.toLowerCase()}>
          <h2 className="sbd-group__h">
            {d.heading}
            <span className="sbd-group__n"> · {d.count}</span>
          </h2>
          {d.rows.length ? (
            <div className="sbd-list">
              {d.rows.map((row) => (
                <RowView key={row.kind === "card" ? row.item.id : row.key} row={row} />
              ))}
            </div>
          ) : (
            <p className="sbd-feed__note">Nothing listed for {d.name} yet.</p>
          )}
          {i === 0 ? (
            <div className="sbd-signupslot" id="subscribe">
              <EmailSignup />
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}
