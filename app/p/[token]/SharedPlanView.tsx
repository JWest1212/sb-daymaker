"use client";

import { sizedPhoto } from "@/lib/photoSize";

import { Fragment, useEffect } from "react";
import Link from "next/link";
import { BannerImage } from "@/components/brand/Banner";
import { shortStamp } from "@/lib/plan/dates";
import { BLOCK_LABEL } from "@/lib/plan/labels";
import { trackEvent } from "@/lib/analytics";
import type { SharedPlanPayload, Block } from "@/lib/plan/types";

const BLOCK_NODE: Record<Block, { glyph: string; color: string }> = {
  morning:   { glyph: "🌅", color: "var(--tod-morning)" },
  afternoon: { glyph: "⛅", color: "var(--tod-afternoon)" },
  night:     { glyph: "🌙", color: "var(--tod-night)" },
};

// Format a real startsAt ISO datetime as a clock time in SB local time (Rule 3).
function formatClockTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

export function SharedPlanView({ payload }: { payload: SharedPlanPayload }) {
  // Event 4: a shared plan was opened (fires on mount; count is stable here).
  useEffect(() => {
    trackEvent("share_open", { kind: "plan", count: payload.stops.length });
  }, [payload.stops.length]);


  const stopCount = payload.stops.length;
  const dateLabel = shortStamp(payload.dateISO);

  return (
    <div className="sbd-shplan">
      <a href="#main" className="sbd-skip">Skip to content</a>
      {/* The brand banner, then the view-only line */}
      <header className="sbd-shplan__hd">
        <div className="sbd-shplan__banner">
          <Link href="/" className="sbd-bar__home" aria-label="Santa Barbara Daymaker, home">
            <BannerImage />
          </Link>
        </div>
        <div className="sbd-shplan__hd-inner">
          <span className="sbd-shplan__lock" aria-label="View-only shared plan">
            🔒 View-only
          </span>
        </div>
      </header>

      {/* Scrollable body */}
      <main id="main" className="sbd-shplan__body">
        {/* Hero */}
        <div className="sbd-shplan__hero">
          <p className="sbd-shplan__eyebrow">Shared with you</p>
          <h1 className="sbd-shplan__title">{payload.title}</h1>
          {/* R1 W7.3 (SHR-002). One line saying what SB Daymaker is, for a
              recipient who has never seen it. */}
          <p className="sbd-shplan__explainer">
            A friend&rsquo;s day plan from SB Daymaker, what&rsquo;s worth doing in Santa Barbara.
          </p>
          <p className="sbd-shplan__meta">
            {dateLabel} · {stopCount} {stopCount === 1 ? "stop" : "stops"}
          </p>
          {payload.params ? (
            <div className="sbd-plan-params" aria-label="Plan settings">
              {[payload.params.who, payload.params.transport, payload.params.budget, payload.params.meals]
                .filter(Boolean)
                .map((c, i) => (
                  <span key={i} className="sbd-ptag">{c}</span>
                ))}
            </div>
          ) : null}
        </div>

        {/* Read-only spine */}
        <div className="sbd-spine">
          <div className="sbd-spine__rail" aria-hidden="true" />
          {payload.stops.map((s, idx) => {
            // Safe fallback for old payload blocks ('evening'/'late'/'midday') from stored data.
            const safeBlock: Block =
              s.block === ("evening" as string) || s.block === ("late" as string)
                ? "night"
                : s.block === ("midday" as string)
                  ? "afternoon"
                  : s.block;
            const node = BLOCK_NODE[safeBlock] ?? BLOCK_NODE.morning;
            // Rule 3: show clock time only if startsAt is present.
            const timeStr = s.startsAt ? formatClockTime(s.startsAt) : null;
            const blockLabel = s.blockLabel ?? BLOCK_LABEL[safeBlock];

            return (
              <Fragment key={idx}>
                {s.transition ? (
                  <div className="sbd-transit">
                    <span className="sbd-transit__ln" aria-hidden="true" />
                    <span className="sbd-transit__tx">{s.transition.label}</span>
                    <span className="sbd-transit__ln" aria-hidden="true" />
                  </div>
                ) : null}
                <div className="sbd-stop">
                <div
                  className="sbd-node"
                  style={{ background: node.color }}
                  aria-hidden="true"
                >
                  {node.glyph}
                </div>
                <div className="sbd-rcard">
                  {s.photo_url ? (
                    <img
                      className="sbd-rcard__thumb"
                      src={sizedPhoto(s.photo_url, "rail") ?? s.photo_url}
                      alt=""
                      loading="lazy"
                    />
                  ) : (
                    <div className="sbd-rcard__thumb sbd-media--sage" aria-hidden="true" />
                  )}
                  <div className="sbd-rcard__body">
                    {/* Show section label; add clock time only if real */}
                    <span className="sbd-rcard__eb">
                      {timeStr ? `${blockLabel} · ${timeStr}` : blockLabel}
                    </span>
                    <h2 className="sbd-rcard__nm">
                      {s.title}
                      {s.meal ? <span className="sbd-scard__meal">{s.meal}</span> : null}
                    </h2>
                    <span className="sbd-rcard__mt">
                      {s.area}
                      {s.blurb ? ` · ${s.blurb}` : ""}
                    </span>
                  </div>
                  <Link
                    /* R1 W6.7 (MAP-001). The slug when the share carries one.
                       Older shares only stored the id; that URL still resolves,
                       and now redirects to the slug. */
                    href={`/thing/${s.slug ?? s.thingId}`}
                    className="sbd-rcard__det"
                    aria-label={`Details for ${s.title}`}
                  >
                    Details ›
                  </Link>
                </div>
                </div>
              </Fragment>
            );
          })}
        </div>

        <div style={{ height: "120px" }} />
      </main>

      {/* Sticky footer. R1 W7.3 (SHR-002): a footer landmark with a nav, and
          "Open SB Daymaker" always on the page, not only in the header mark. */}
      <footer className="sbd-shplan__foot">
        {/* R1 W8.2 (XC-004). "Save this plan" saved to a "Saved › Days" tab
            that does not exist: no screen lists saved plans (MyPlansDrawer is
            not mounted anywhere). Hidden until there is somewhere to find it;
            recorded as an open item. */}
        <nav className="sbd-shplan__footnav" aria-label="SB Daymaker">
          <Link href="/" className="sbd-shplan__footlink">Open SB Daymaker →</Link>
          <Link href="/" className="sbd-shplan__footlink">See what&rsquo;s happening →</Link>
        </nav>
      </footer>
    </div>
  );
}
