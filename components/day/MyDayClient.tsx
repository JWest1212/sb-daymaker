"use client";

// Rebuild Wave 3, task 8 (P1, P2, P3). My day: the saved things on one date in
// time order, "about N min" between stops (a straight-line estimate, never a
// promise), one maps link for the route, and "Share this day", which makes the
// same /p/ link a shared plan always made, so those pages keep working.

import { useMemo, useState } from "react";
import Link from "next/link";
import { Fragment } from "react";
import { EventCard } from "@/components/card/EventCard";
import { useSavedRows } from "@/components/saved/useSavedRows";
import { useShareLink } from "@/components/saved/useShareLink";
import { createSharedPlan } from "@/lib/shares";
import { trackEvent } from "@/lib/analytics";
import { routeHref, sharePayload, stopsForDay, travelLeg } from "@/lib/day/plan";

export function MyDayClient({ date, heading }: { date: string; heading: string }) {
  const { rows, resolving, unreachable } = useSavedRows();
  const { share, sheet } = useShareLink();
  const [note, setNote] = useState<string | null>(null);

  const stops = useMemo(() => stopsForDay(rows, date), [rows, date]);
  const legs = useMemo(() => stops.slice(1).map((s, i) => travelLeg(stops[i], s)), [stops]);
  const route = useMemo(() => routeHref(stops), [stops]);

  const shareDay = async () => {
    const token = await createSharedPlan(sharePayload(date, heading, stops, legs));
    if (!token) {
      setNote("Couldn't create a link. Try again.");
      return;
    }
    trackEvent("share_create", { kind: "plan", count: stops.length });
    const result = await share(`${window.location.origin}/p/${token}`, `My day, ${heading}`);
    if (result === "shared") setNote("Shared");
  };

  return (
    <div className="sbd-page sbd-myday sbd-fill">
      <p className="sbd-myday__back">
        <Link href="/saved" className="sbd-linkbtn">
          ‹ Saved
        </Link>
      </p>
      <h1 className="sbd-page__h1">{heading}</h1>
      <p className="sbd-page__sub" aria-live="polite">
        {stops.length > 0
          ? `My day · ${stops.length} ${stops.length === 1 ? "stop" : "stops"}`
          : resolving
            ? unreachable
              ? "We couldn’t reach SB Daymaker just now."
              : "Loading your day..."
            : "My day"}
      </p>

      {stops.length > 0 ? (
        <>
          <ol className="sbd-day sbd-section">
            {stops.map((r, i) => (
              <Fragment key={r.item.id}>
                {i > 0 ? (
                  <li className="sbd-day__leg" aria-label={legs[i - 1]?.label ?? "Travel time unknown"}>
                    {legs[i - 1]?.label ?? "Travel time unknown"}
                  </li>
                ) : null}
                <li className="sbd-day__stop">
                  <EventCard item={r.item} showDay={r.allDay && r.firstDay !== r.lastDay} />
                </li>
              </Fragment>
            ))}
          </ol>
          <p className="sbd-myday__fine">Travel times are estimates from the distance between stops.</p>
          <div className="sbd-day__route">
            {route ? (
              <a className="sbd-btn2" href={route} target="_blank" rel="noopener noreferrer">
                Open route in Maps
              </a>
            ) : null}
            <button type="button" className="sbd-btn2 sbd-btn2--quiet" onClick={shareDay}>
              Share this day
            </button>
          </div>
        </>
      ) : !resolving ? (
        <div className="sbd-empty2 sbd-section">
          <p>Nothing saved for {heading}.</p>
          <Link className="sbd-btn2" href="/saved">
            Back to Saved
          </Link>
        </div>
      ) : null}

      {sheet}
      {note ? (
        <div className="sbd-toast" role="status">
          {note}
        </div>
      ) : null}
    </div>
  );
}
