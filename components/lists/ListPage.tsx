import Link from "next/link";
import type { ReactNode } from "react";
import type { Row } from "@/lib/home/view";
import { AREA_PAGES, TOPIC_PAGES, happeningLine, type ListResult } from "@/lib/lists/pages";
import { AREA_BY_KEY } from "@/lib/areas";
import { jsonLdScript, listPageJsonLd } from "@/lib/seo/jsonLd";
import { EventCard } from "@/components/card/EventCard";
import { EmailSignup } from "@/components/signup/EmailSignup";

/**
 * Rebuild Wave 6 (T7). The one layout every lasting list page uses: the h1,
 * the count and dates in plain words (V9, "Dec 3 to 9 · 23 things happening"),
 * the sections, the signup block after the first section (E8), the other
 * lists and the 8 areas as plain links, and the page's ItemList and
 * breadcrumb for search. Server rendered, so every card is a crawlable link in
 * the first response.
 */

/** A row of jump links helps up to about a week of days; past that it is a
 *  wall of chips, and the headings do the job. */
const JUMP_MAX = 8;

function RowView({ row, showDay }: { row: Row; showDay: boolean }) {
  if (row.kind === "programs") {
    return (
      <details className="sbd-programs">
        <summary className="sbd-programs__sum">
          <span className="sbd-programs__label">{row.label}</span>
          <span className="sbd-programs__hint">Show</span>
        </summary>
        <div className="sbd-list">
          {row.items.map((it) => (
            <EventCard key={it.id} item={it} showDay={showDay} headingLevel={4} />
          ))}
        </div>
      </details>
    );
  }
  return <EventCard item={row.item} showDay={showDay} />;
}

export function ListPage({
  h1,
  path,
  list,
  empty,
  children,
}: {
  h1: string;
  /** The page's own address, for the breadcrumb and to leave it out of the links below. */
  path: string;
  list: ListResult;
  /** What to say when the window has nothing in it. */
  empty: ReactNode;
  /** Extra sections after the list (an area's places and guide). */
  children?: ReactNode;
}) {
  const json = jsonLdScript(listPageJsonLd(h1, path, list.items.map((i) => i.href)));
  const others = [
    { path: "/weekend", label: "This weekend" },
    ...TOPIC_PAGES.map((p) => ({ path: p.path, label: p.label })),
  ].filter((p) => p.path !== path);

  return (
    <section className="sbd-feed sbd-weekend sbd-listpage" aria-labelledby="sbd-listpage-h">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: json }} />
      <h1 id="sbd-listpage-h" className="sbd-feed__h">
        {h1}
      </h1>
      <p className="sbd-feed__filters">
        {list.range} · {happeningLine(list.count)}
      </p>

      {list.sections.length > 1 && list.sections.length <= JUMP_MAX ? (
        <nav className="sbd-weekend__jump" aria-label="Jump to">
          {list.sections.map((s) => (
            <a key={s.key} href={`#${s.key}`} className="sbd-chip">
              {s.heading} · {s.count}
            </a>
          ))}
        </nav>
      ) : null}

      {list.sections.length === 0 ? <div className="sbd-empty2">{empty}</div> : null}

      {list.sections.map((s, i) => (
        <div key={s.key} className="sbd-group" id={s.key}>
          <h2 className="sbd-group__h">
            {s.heading}
            <span className="sbd-group__n"> · {s.count}</span>
          </h2>
          <div className="sbd-list">
            {s.rows.map((row) => (
              <RowView key={row.kind === "card" ? row.item.id : row.key} row={row} showDay={s.showDay} />
            ))}
          </div>
          {i === 0 ? (
            <div className="sbd-signupslot" id="subscribe">
              <EmailSignup />
            </div>
          ) : null}
        </div>
      ))}

      {children}

      <nav className="sbd-group" aria-labelledby="sbd-listpage-more">
        <h2 id="sbd-listpage-more" className="sbd-group__h">
          More lists
        </h2>
        <div className="sbd-weekend__jump">
          {others.map((o) => (
            <Link key={o.path} href={o.path} className="sbd-chip">
              {o.label}
            </Link>
          ))}
        </div>
      </nav>

      <nav className="sbd-group" aria-labelledby="sbd-listpage-areas">
        <h2 id="sbd-listpage-areas" className="sbd-group__h">
          By area
        </h2>
        <div className="sbd-weekend__jump">
          {AREA_PAGES.filter((a) => a.path !== path).map((a) => (
            <Link key={a.slug} href={a.path} className="sbd-chip">
              {AREA_BY_KEY[a.key].short}
            </Link>
          ))}
        </div>
      </nav>

      {list.sections.length === 0 ? (
        <div className="sbd-signupslot" id="subscribe">
          <EmailSignup />
        </div>
      ) : null}
    </section>
  );
}
