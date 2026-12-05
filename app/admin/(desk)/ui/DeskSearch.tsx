"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { DeskResult } from "@/lib/desk/search";

// Rebuild Wave 7 (C6, task 3). Find any event, place or venue. An event or
// place opens its editor; a venue lists its events.

export function DeskSearch({ venueId }: { venueId: string | null }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<DeskResult[] | null>(null);
  const [venueName, setVenueName] = useState<string | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const seq = useRef(0);

  useEffect(() => {
    const url = venueId
      ? `/api/admin/desk/search?venue=${encodeURIComponent(venueId)}`
      : q.trim().length >= 2
        ? `/api/admin/desk/search?q=${encodeURIComponent(q.trim())}`
        : null;
    if (!url) return;
    const id = ++seq.current;
    const t = setTimeout(async () => {
      setState("loading");
      try {
        const res = await fetch(url);
        const data = (await res.json()) as { ok: boolean; results?: DeskResult[]; venue?: string | null };
        if (id !== seq.current) return;
        setResults(data.results ?? []);
        setVenueName(data.venue ?? null);
        setState("idle");
      } catch {
        if (id === seq.current) setState("error");
      }
    }, venueId ? 0 : 250);
    return () => clearTimeout(t);
  }, [q, venueId]);

  const shown = venueId || q.trim().length >= 2 ? results : null;

  return (
    <section className="desk-card desk-search" aria-labelledby="desk-search-h">
      {venueId ? (
        <>
          <h2 className="desk-h2" id="desk-search-h">{venueName ? `At ${venueName}` : "At this venue"}</h2>
          <Link className="desk-back" href="/admin">Back to search</Link>
        </>
      ) : (
        <>
          <label htmlFor="desk-q" id="desk-search-h">Find an event, place or venue</label>
          <input
            id="desk-q"
            className="desk-input"
            type="search"
            inputMode="search"
            autoComplete="off"
            placeholder="Name of the event, place or venue"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </>
      )}
      <div aria-live="polite">
        {state === "error" ? <p className="desk-muted">Search did not answer. Try again.</p> : null}
        {state === "loading" && !shown ? <p className="desk-muted">Searching.</p> : null}
        {shown && shown.length === 0 && state !== "loading" ? <p className="desk-muted">Nothing by that name.</p> : null}
      </div>
      {shown && shown.length > 0 ? (
        <ul className="desk-results">
          {shown.map((r) => (
            <li key={`${r.kind}-${r.id}`}>
              <Link className="desk-result" href={r.href}>
                <span className="desk-result-text">
                  <span className="desk-result-title">{r.title}</span>
                  <span className="desk-result-line">{r.line}</span>
                </span>
                <span className={`desk-chip${r.state === "Live" || r.state === "Venue" ? "" : " off"}`}>{r.state}</span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
