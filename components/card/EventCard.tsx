import Link from "next/link";
import type { FeedItem } from "@/lib/home/feed";
import { pictureSrc } from "@/lib/home/picture";
import { Heart } from "./Heart";

/**
 * Rebuild Wave 3, task 3 (V3, V5, V6, V14, X8). The one card, used everywhere.
 *
 *   [picture]  when            (accent; never cut off)
 *              Title           (the link: the whole card opens the event)
 *              Venue · Area    (the venue name opens the venue page)
 *              facts line      (description only when it adds something)
 *                                                    [heart]
 *
 * No category pills: the picture carries the category (V14). The live tag and
 * the "New" tag sit in the when line. Works on the server and in the browser.
 */
export function EventCard({
  item,
  live,
  isNew = false,
  showDay = true,
  headingLevel = 3,
}: {
  item: FeedItem;
  /** "until 9 PM" or "started 7 PM": the card is in Happening now. */
  live?: string | null;
  isNew?: boolean;
  /** False in a list already grouped by day: the when line shows the clock only. */
  showDay?: boolean;
  headingLevel?: 2 | 3 | 4;
}) {
  const H = `h${headingLevel}` as "h3";
  const when = showDay ? item.when : item.clock;
  return (
    <article className="sbd-card2">
      {/* Decorative: the motif says the category, the title says the thing. */}
      <img
        className="sbd-card2__pic"
        src={pictureSrc(item.pic)}
        alt=""
        width={96}
        height={96}
        loading="lazy"
        decoding="async"
      />
      <div className="sbd-card2__body">
        <p className="sbd-card2__when">
          {live ? (
            <span className="sbd-live">
              <span className="sbd-live__dot" aria-hidden="true" />
              Live
            </span>
          ) : null}
          {isNew ? <span className="sbd-newtag">New</span> : null}
          <span className="sbd-card2__time">{live ? live : when}</span>
          {item.dates && item.dates > 1 ? <span className="sbd-card2__dates">{item.dates} dates</span> : null}
        </p>
        <H className="sbd-card2__title">
          <Link href={item.href} className="sbd-stretch">
            {item.title}
          </Link>
        </H>
        {item.venue || item.where ? (
          <p className="sbd-card2__where">
            {item.venue ? (
              item.venueHref ? (
                <Link href={item.venueHref} className="sbd-card2__venue">
                  {item.venue}
                </Link>
              ) : (
                <span>{item.venue}</span>
              )
            ) : null}
            {item.venue && item.where ? <span aria-hidden="true"> · </span> : null}
            {item.where ? <span>{item.where}</span> : null}
          </p>
        ) : null}
        {item.line ? <p className="sbd-card2__line">{item.line}</p> : null}
      </div>
      <Heart id={item.id} title={item.title} className="sbd-card2__heart" />
    </article>
  );
}
