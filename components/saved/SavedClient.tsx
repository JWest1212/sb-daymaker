"use client";

// Rebuild Wave 3, task 8 (X7, P1). Saved is one heart list.
//
//   Coming up      Dated saves by day, soonest first. A day with two or more
//                  offers "See it as a day" (My day, /day/[date]).
//   Every week     Weekly regulars.
//   Places         Saved places.
//   No longer listed, and Past: kept, never auto-removed (R1 W1.1).
//
// "Been", the recap and the "did you make it" prompt are hidden (X7). Every
// save already on a device is kept and shown, whatever state it was filed
// under; nothing here changes a save's state.

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSaves } from "@/components/saves/SavesProvider";
import { useTour } from "@/components/tour/useTour";
import { EventCard } from "@/components/card/EventCard";
import { createSharedList } from "@/lib/shares";
import { trackEvent } from "@/lib/analytics";
import { readSaveTitles } from "@/lib/saveTitles";
import { sbDay } from "@/lib/explore";
import { dayHeading } from "@/lib/home/view";
import { daysWorthADay, listDay } from "@/lib/day/plan";
import type { SavedRow } from "@/lib/saved/rows";
import { HOW_IT_WORKS } from "@/lib/strings";
import { MissingSavedCard } from "./MissingSavedCard";
import { RestorePanel } from "./RestorePanel";
import { useSavedRows } from "./useSavedRows";
import { useShareLink } from "./useShareLink";

function shiftDay(day: string, n: number): string {
  const [y, m, d] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function headingFor(day: string, today: string): string {
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  return dayHeading(day);
}

function Card({ r }: { r: SavedRow }) {
  // Under a day heading the clock is enough; a run of several days keeps its range.
  const multi = r.allDay && r.firstDay !== r.lastDay;
  return <EventCard item={r.item} showDay={multi} />;
}

export function SavedClient() {
  const { remove, counts, hydrated } = useSaves();
  const { openTour } = useTour();
  const { share, sheet } = useShareLink();
  const { rows, missing, pending, resolving, unreachable } = useSavedRows();
  const [toast, setToast] = useState<string | null>(null);
  const [titleCache] = useState<Record<string, string>>(readSaveTitles);
  // The page's own clock, read once after mount so the server shell and the
  // first client render agree.
  const [today, setToday] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the clock exists only after mount; reading it during render would mismatch the server HTML
    setToday(sbDay(Date.now()));
  }, []);

  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(id);
  }, [toast]);

  const view = useMemo(() => {
    const day = today ?? "0000-00-00";
    const byDay = new Map<string, SavedRow[]>();
    const regulars: SavedRow[] = [];
    const places: SavedRow[] = [];
    const past: SavedRow[] = [];
    for (const r of rows) {
      if (r.kind === "regular") regulars.push(r);
      else if (r.kind === "place") places.push(r);
      else {
        const d = listDay(r, day);
        if (!d) past.push(r);
        else (byDay.get(d) ?? byDay.set(d, []).get(d)!).push(r);
      }
    }
    const days = [...byDay.keys()].sort().map((d) => ({
      day: d,
      rows: byDay.get(d)!.sort((a, b) => Number(b.allDay) - Number(a.allDay) || (a.startsAt ?? "").localeCompare(b.startsAt ?? "")),
    }));
    past.sort((a, b) => (b.startsAt ?? "").localeCompare(a.startsAt ?? ""));
    return { days, regulars, places, past, worth: daysWorthADay(rows, day) };
  }, [rows, today]);

  const shareList = async () => {
    const ids = [...view.days.flatMap((d) => d.rows), ...view.regulars, ...view.places].map((r) => r.item.id);
    if (ids.length === 0) return;
    const token = await createSharedList(ids);
    if (!token) {
      setToast("Couldn't create a link. Try again.");
      return;
    }
    trackEvent("share_create", { kind: "list", count: ids.length });
    const result = await share(`${window.location.origin}/s/${token}`, "My Santa Barbara picks");
    if (result === "shared") setToast("Shared");
  };

  if (hydrated && counts.total === 0) {
    return (
      <div className="sbd-page sbd-fill">
        <h1 className="sbd-page__h1">Saved</h1>
        <div className="sbd-empty2 sbd-section">
          <p>Nothing saved yet. Tap the heart on anything you want to do and it lives here, on this phone. No account.</p>
          <div className="sbd-actions" style={{ justifyContent: "center" }}>
            <Link className="sbd-btn2" href="/">
              See what&rsquo;s happening
            </Link>
            <Link className="sbd-btn2 sbd-btn2--quiet" href="/discover">
              Read a guide
            </Link>
          </div>
          <button type="button" className="sbd-linkbtn" aria-haspopup="dialog" onClick={openTour}>
            {HOW_IT_WORKS}
          </button>
        </div>
      </div>
    );
  }

  const upcomingCount = view.days.reduce((n, d) => n + d.rows.length, 0);
  const shown = upcomingCount + view.regulars.length + view.places.length;

  return (
    <div className="sbd-page sbd-saved2 sbd-fill">
      <h1 className="sbd-page__h1">Saved</h1>
      <p className="sbd-page__sub" aria-live="polite">
        {hydrated ? `${counts.total} saved · on this phone, no account` : " "}
      </p>

      {unreachable ? (
        <p className="sbd-note" role="status">
          {unreachable === "offline"
            ? "You’re offline, showing your saved list."
            : "We couldn’t reach SB Daymaker just now, showing your saved list."}
        </p>
      ) : null}
      {unreachable && pending.length > 0 ? (
        <div className="sbd-list sbd-section">
          {pending.map((id) => (
            <MissingSavedCard key={id} title={titleCache[id] ?? null} offline={unreachable} onRemove={() => remove(id)} />
          ))}
        </div>
      ) : null}
      {resolving && !unreachable && rows.length === 0 ? (
        <p className="sbd-page__sub" aria-live="polite">
          Loading your list...
        </p>
      ) : null}

      {view.days.map(({ day, rows: dayRows }) => (
        <section key={day} className="sbd-group" aria-labelledby={`sbd-saved-${day}`}>
          <h2 id={`sbd-saved-${day}`} className="sbd-group__h">
            {today ? headingFor(day, today) : dayHeading(day)}
            <span className="sbd-group__n"> · {dayRows.length}</span>
          </h2>
          {view.worth.has(day) ? (
            <Link className="sbd-dayoffer" href={`/day/${day}`}>
              See it as a day <span aria-hidden="true">→</span>
            </Link>
          ) : null}
          <div className="sbd-list">
            {dayRows.map((r) => (
              <Card key={r.item.id} r={r} />
            ))}
          </div>
        </section>
      ))}

      {view.regulars.length > 0 ? (
        <section className="sbd-group" aria-labelledby="sbd-saved-reg">
          <h2 id="sbd-saved-reg" className="sbd-group__h">
            Every week<span className="sbd-group__n"> · {view.regulars.length}</span>
          </h2>
          <div className="sbd-list">
            {view.regulars.map((r) => (
              <EventCard key={r.item.id} item={r.item} />
            ))}
          </div>
        </section>
      ) : null}

      {view.places.length > 0 ? (
        <section className="sbd-group" aria-labelledby="sbd-saved-places">
          <h2 id="sbd-saved-places" className="sbd-group__h">
            Places<span className="sbd-group__n"> · {view.places.length}</span>
          </h2>
          <div className="sbd-list">
            {view.places.map((r) => (
              <EventCard key={r.item.id} item={r.item} />
            ))}
          </div>
        </section>
      ) : null}

      {/* R1 W1.1. Saved ids the database did not return. Never auto-removed. */}
      {missing.length > 0 ? (
        <section className="sbd-group" aria-labelledby="sbd-saved-missing">
          <h2 id="sbd-saved-missing" className="sbd-group__h">
            No longer listed<span className="sbd-group__n"> · {missing.length}</span>
          </h2>
          <p className="sbd-page__sub">We kept these on your list. Remove one whenever you like.</p>
          <div className="sbd-list">
            {missing.map((id) => (
              <MissingSavedCard key={id} title={titleCache[id] ?? null} onRemove={() => remove(id)} />
            ))}
          </div>
        </section>
      ) : null}

      {view.past.length > 0 ? (
        <details className="sbd-earlier sbd-section">
          <summary className="sbd-earlier__sum">Past · {view.past.length}</summary>
          <div className="sbd-list">
            {view.past.map((r) => (
              <EventCard key={r.item.id} item={r.item} />
            ))}
          </div>
        </details>
      ) : null}

      <div className="sbd-section sbd-saved2__bottom">
        {shown > 0 ? (
          <button type="button" className="sbd-btn2 sbd-btn2--quiet sbd-btn2--block" onClick={shareList}>
            Share my list
          </button>
        ) : null}
        {counts.total >= 1 ? <RestorePanel compact={counts.total < 5} /> : null}
      </div>

      {sheet}
      {toast ? (
        <div className="sbd-toast" role="status">
          {toast}
        </div>
      ) : null}
    </div>
  );
}
