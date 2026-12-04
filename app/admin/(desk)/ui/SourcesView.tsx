import Link from "next/link";
import type { DeskSource, SourceGroup } from "@/lib/desk/sources";
import { SourceToggle } from "./SourceToggle";

// Rebuild Wave 7 (C6, task 4). Every source: its name, its last result, and
// pause or resume. Silent ones first, so a problem is at the top.

const HEADING: Record<SourceGroup, string> = {
  silent: "Silent (nothing for 3 nights)",
  working: "Working",
  paused: "Paused",
  other: "Not in the nightly run",
};

export function SourcesView({ rows }: { rows: DeskSource[] | null }) {
  const groups = (["silent", "working", "paused", "other"] as SourceGroup[])
    .map((g) => ({ g, list: (rows ?? []).filter((r) => r.group === g) }))
    .filter((x) => x.list.length > 0);

  return (
    <>
      <Link className="desk-back" href="/admin">Back to the cockpit</Link>
      <section className="desk-card">
        <h1 className="desk-h1">Sources</h1>
        <p className="desk-muted">
          {rows
            ? `${rows.filter((r) => r.group === "working").length} working, ${rows.filter((r) => r.group === "paused").length} paused, ${rows.filter((r) => r.group === "silent").length} silent. A pause or resume takes effect at the next nightly run.`
            : "Could not read the sources."}
        </p>
      </section>
      {groups.map(({ g, list }) => (
        <section key={g} className="desk-card" aria-labelledby={`src-${g}`}>
          <h2 className="desk-h2" id={`src-${g}`}>{HEADING[g]} · {list.length}</h2>
          <ul className="desk-lines">
            {list.map((s) => (
              <li key={s.key} className="desk-src">
                <div className="desk-src-text">
                  <span className="desk-line-label">{s.label}</span>
                  <span className="desk-line-sentence">{s.last}</span>
                  {g === "other" ? <span className="desk-muted">{s.status}</span> : null}
                </div>
                {s.canToggle ? <SourceToggle sourceKey={s.key} label={s.label} paused={s.status === "paused"} /> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
