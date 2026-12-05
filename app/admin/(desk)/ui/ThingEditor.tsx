"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { deskPost } from "./deskFetch";
import { useDeskToast } from "./DeskToast";

// Rebuild Wave 7 (C6, task 3). One section per change; each saves on its own
// and answers with Undo for 10 seconds. No keyboard shortcuts, large targets.

export interface EditorProps {
  id: string;
  title: string;
  publicHref: string;
  kind: "event" | "weekly" | "place";
  live: boolean;
  hidden: boolean;
  statusWord: string;
  time: { date: string; start: string; end: string; allDay: boolean } | null;
  venueName: string | null;
  art: {
    chosen: string | null;
    autoPic: string;
    lighting: "day" | "night";
    subjects: { key: string; name: string; variants: string[] }[];
  };
  pin: { dayLabel: string; pinned: boolean; other: string | null; canPin: boolean } | null;
}

const pic = (variantOrPic: string, lighting?: string) =>
  `/art/256/${lighting ? `${variantOrPic}-${lighting}` : variantOrPic}.webp`;

export function ThingEditor(p: EditorProps) {
  const router = useRouter();
  const toast = useDeskToast();
  const [busy, setBusy] = useState<string | null>(null);

  const send = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    const res = await deskPost(`/api/admin/desk/thing/${p.id}`, body);
    setBusy(null);
    toast(res);
    if (res.ok) router.refresh();
    return res.ok;
  };

  return (
    <>
      <section className="desk-card" aria-labelledby="ed-h">
        <h1 className="desk-h1" id="ed-h">{p.title}</h1>
        <p className="desk-muted">{p.statusWord}</p>
        <div className="desk-row" style={{ marginTop: "var(--space-3)" }}>
          {p.live ? (
            <button type="button" className="desk-btn danger" disabled={!!busy} onClick={() => send("hide", { op: "hide" })}>
              Hide from the site
            </button>
          ) : p.hidden ? (
            <button type="button" className="desk-btn primary" disabled={!!busy} onClick={() => send("show", { op: "show" })}>
              Show on the site again
            </button>
          ) : null}
          <a className="desk-btn" href={p.publicHref} target="_blank" rel="noopener noreferrer">See its page</a>
        </div>
      </section>

      <TitleSection {...p} busy={busy} send={send} />
      {p.time ? <TimeSection time={p.time} busy={busy} send={send} /> : null}
      <VenueSection venueName={p.venueName} busy={busy} send={send} />
      <ArtSection art={p.art} busy={busy} send={send} />
      {p.pin ? <PinSection pin={p.pin} busy={busy} send={send} /> : null}
    </>
  );
}

type Send = (key: string, body: Record<string, unknown>) => Promise<boolean>;

function TitleSection({ title, busy, send }: { title: string; busy: string | null; send: Send }) {
  const [value, setValue] = useState(title);
  const [synced, setSynced] = useState(title);
  if (title !== synced) {
    setSynced(title);
    setValue(title);
  }
  return (
    <section className="desk-card desk-field" aria-labelledby="ed-title-h">
      <h2 className="desk-h2" id="ed-title-h">Title</h2>
      <label htmlFor="ed-title" className="sr-only-desk">Title</label>
      <input id="ed-title" className="desk-input" value={value} maxLength={160} onChange={(e) => setValue(e.target.value)} />
      <button type="button" className="desk-btn primary block" disabled={!!busy || value.trim() === title} onClick={() => send("title", { op: "title", title: value })}>
        Save the title
      </button>
    </section>
  );
}

function TimeSection({ time, busy, send }: { time: NonNullable<EditorProps["time"]>; busy: string | null; send: Send }) {
  const [t, setT] = useState(time);
  const [synced, setSynced] = useState(time);
  if (time !== synced) {
    setSynced(time);
    setT(time);
  }
  const changed = t.date !== time.date || t.start !== time.start || t.end !== time.end || t.allDay !== time.allDay;
  return (
    <section className="desk-card desk-field" aria-labelledby="ed-time-h">
      <h2 className="desk-h2" id="ed-time-h">When</h2>
      <p className="desk-muted">Santa Barbara time.</p>
      <label htmlFor="ed-date">Date</label>
      <input id="ed-date" className="desk-input" type="date" value={t.date} onChange={(e) => setT({ ...t, date: e.target.value })} />
      <label className="desk-check">
        <input type="checkbox" checked={t.allDay} onChange={(e) => setT({ ...t, allDay: e.target.checked })} />
        All day (no clock time stated)
      </label>
      {!t.allDay ? (
        <div className="desk-grid2">
          <div className="desk-field">
            <label htmlFor="ed-start">Starts</label>
            <input id="ed-start" className="desk-input" type="time" value={t.start} onChange={(e) => setT({ ...t, start: e.target.value })} />
          </div>
          <div className="desk-field">
            <label htmlFor="ed-end">Ends (optional)</label>
            <input id="ed-end" className="desk-input" type="time" value={t.end} onChange={(e) => setT({ ...t, end: e.target.value })} />
          </div>
        </div>
      ) : null}
      <button
        type="button"
        className="desk-btn primary block"
        disabled={!!busy || !changed}
        onClick={() => send("time", { op: "time", date: t.date, start: t.allDay ? null : t.start || null, end: t.allDay ? null : t.end || null, allDay: t.allDay })}
      >
        Save the time
      </button>
    </section>
  );
}

function VenueSection({ venueName, busy, send }: { venueName: string | null; busy: string | null; send: Send }) {
  const [q, setQ] = useState("");
  const [venues, setVenues] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    if (q.trim().length < 2) return;
    let live = true;
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/admin/desk/venues?q=${encodeURIComponent(q.trim())}`);
        const data = (await res.json()) as { venues?: { id: string; name: string }[] };
        if (live) setVenues(data.venues ?? []);
      } catch {
        if (live) setVenues([]);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [q]);
  const shown = q.trim().length >= 2 ? venues : [];
  return (
    <section className="desk-card desk-field" aria-labelledby="ed-venue-h">
      <h2 className="desk-h2" id="ed-venue-h">Venue</h2>
      <p className="desk-muted">Now: {venueName ?? "none set; the card names the venue from the address"}.</p>
      <label htmlFor="ed-venue">Find a venue on file</label>
      <input id="ed-venue" className="desk-input" type="search" autoComplete="off" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name of the venue" />
      {shown.length ? (
        <ul className="desk-venues">
          {shown.map((v) => (
            <li key={v.id}>
              <button
                type="button"
                className="desk-btn block"
                disabled={!!busy}
                onClick={async () => {
                  if (await send("venue", { op: "venue", venueId: v.id })) setQ("");
                }}
              >
                Set to {v.name}
              </button>
            </li>
          ))}
        </ul>
      ) : q.trim().length >= 2 ? (
        <p className="desk-muted">No venue on file by that name.</p>
      ) : null}
    </section>
  );
}

function ArtSection({ art, busy, send }: { art: EditorProps["art"]; busy: string | null; send: Send }) {
  const chosenSubject = art.chosen ? art.subjects.find((s) => s.variants.includes(art.chosen!))?.key ?? "" : "";
  const [subject, setSubject] = useState(chosenSubject);
  const current = art.subjects.find((s) => s.key === subject) ?? null;
  return (
    <section className="desk-card desk-field" aria-labelledby="ed-art-h">
      <h2 className="desk-h2" id="ed-art-h">Picture</h2>
      <div className="desk-art-now">
        {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 96px file from the set */}
        <img src={pic(art.chosen ? `${art.chosen}-${art.lighting}` : art.autoPic)} alt="" width={96} height={96} />
        <p className="desk-muted">
          {art.chosen ? "Chosen by hand." : "Chosen by the rules."} The {art.lighting === "night" ? "night" : "day"} version shows, from the start time.
        </p>
      </div>
      <label htmlFor="ed-subject">Subject</label>
      <select id="ed-subject" className="desk-select" value={subject} onChange={(e) => setSubject(e.target.value)}>
        <option value="">Pick a subject</option>
        {art.subjects.map((s) => (
          <option key={s.key} value={s.key}>{s.name}</option>
        ))}
      </select>
      {current ? (
        <fieldset>
          <legend className="sr-only-desk">Variants of {current.name}</legend>
          <div className="desk-art-grid">
            {current.variants.map((v, i) => (
              <button
                key={v}
                type="button"
                className="desk-art-pick"
                aria-pressed={art.chosen === v}
                aria-label={`${current.name}, picture ${i + 1}`}
                disabled={!!busy}
                onClick={() => send("art", { op: "art", variant: v })}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- a fixed 96px file from the set */}
                <img src={pic(v, art.lighting)} alt="" width={96} height={96} loading="lazy" />
              </button>
            ))}
          </div>
        </fieldset>
      ) : null}
      {art.chosen ? (
        <button type="button" className="desk-btn block" disabled={!!busy} onClick={() => send("art", { op: "art", variant: null })}>
          Back to the automatic picture
        </button>
      ) : null}
    </section>
  );
}

function PinSection({ pin, busy, send }: { pin: NonNullable<EditorProps["pin"]>; busy: string | null; send: Send }) {
  return (
    <section className="desk-card desk-field" aria-labelledby="ed-pin-h">
      <h2 className="desk-h2" id="ed-pin-h">Lead of the day</h2>
      <p className="desk-muted">
        {pin.pinned
          ? `It leads ${pin.dayLabel}: first in that day's list on the site, and the email's lead when the day is in its weekend.`
          : pin.other
            ? `${pin.other} leads ${pin.dayLabel} now. Pinning this replaces it.`
            : `Nothing is pinned on ${pin.dayLabel}; the quality score orders the day.`}
      </p>
      {pin.pinned ? (
        <button type="button" className="desk-btn block" disabled={!!busy} onClick={() => send("unpin", { op: "unpin" })}>
          Stop leading {pin.dayLabel}
        </button>
      ) : (
        <button type="button" className="desk-btn primary block" disabled={!!busy || !pin.canPin} onClick={() => send("pin", { op: "pin" })}>
          Pin as the lead for {pin.dayLabel}
        </button>
      )}
      {!pin.canPin && !pin.pinned ? <p className="desk-muted">Only a live event on a day still to come can lead it.</p> : null}
    </section>
  );
}
