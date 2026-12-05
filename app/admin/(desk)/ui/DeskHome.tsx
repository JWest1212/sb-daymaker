import Link from "next/link";
import type { DeskData } from "@/lib/desk/server";
import { DeskRefresh } from "./DeskRefresh";
import { DeskSearch } from "./DeskSearch";
import { ItemActions } from "./ItemActions";

// Rebuild Wave 7 (C1, C2, C5). The one screen, drawn from what lib/desk
// decided: one status, the "Needs you" items, search, six health lines.

const LEVEL_WORD = { green: "All clear", amber: "Needs you", red: "Problem" } as const;
const DOT_WORD = { green: "OK", amber: "Watch", red: "Problem" } as const;
const MARK = { green: "✓", amber: "!", red: "!" } as const;

export function DeskHome({ desk, venue }: { desk: DeskData; venue: string | null }) {
  const s = desk.status;
  return (
    <>
      <DeskRefresh />
      <section className={`desk-card desk-status ${s.level}`} aria-labelledby="desk-status-h">
        <span className="desk-status-mark" aria-hidden="true">{MARK[s.level]}</span>
        <div>
          <span className="desk-status-word">{LEVEL_WORD[s.level]}</span>
          <h1 className="desk-h1" id="desk-status-h">{s.headline}</h1>
          <p className="desk-muted">{s.sub}</p>
        </div>
      </section>

      {!desk.configured ? (
        <p className="desk-banner" role="alert">The cockpit has no database key here, so nothing below is real.</p>
      ) : null}

      {desk.items.length > 0 ? (
        <section aria-labelledby="desk-needs-h">
          <h2 className="desk-h2" id="desk-needs-h">Needs you</h2>
          <ul className="desk-items">
            {desk.items.map((it) => (
              <li key={it.key} className={`desk-card desk-item${it.urgent ? " urgent" : ""}`}>
                <h3>{it.title}</h3>
                <p>{it.sentence}</p>
                <ItemActions actions={it.actions} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <DeskSearch venueId={venue} />

      <section className="desk-card" aria-labelledby="desk-health-h">
        <h2 className="desk-h2" id="desk-health-h">Health</h2>
        <ul className="desk-lines">
          {desk.lines.map((l) => {
            const body = (
              <>
                <span className={`desk-line-dot ${l.dot}`} aria-hidden="true" />
                <span className="desk-line-label">
                  {l.label}
                  <span className="sr-only-desk">, {DOT_WORD[l.dot]}</span>
                </span>
                <span className="desk-line-num">
                  {l.number}
                  {l.unit ? <small>{l.unit}</small> : null}
                </span>
                <span className="desk-line-sentence">{l.sentence}</span>
              </>
            );
            return (
              <li key={l.key}>
                {l.href ? <Link className="desk-line" href={l.href}>{body}</Link> : <div className="desk-line">{body}</div>}
              </li>
            );
          })}
        </ul>
      </section>

      <p className="desk-foot">
        <span>Read at {new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" }).format(new Date(desk.generatedAt))}, refreshed every minute.</span>
        <Link href="/admin/today">Old tabs</Link>
      </p>
    </>
  );
}
