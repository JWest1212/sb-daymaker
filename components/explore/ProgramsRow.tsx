"use client";

// Rebuild Wave 2, task 8 (D4). One row per day for library and class
// programs: storytime, homework help, ESL, open play and the like. A day with
// twelve of them used to push the evening's real events below the fold. The
// row reads "12 library and class programs" and opens in place on tap; the
// programs inside keep their order (best score first). The classifier is
// lib/programs.ts (isLibraryOrClassProgram); the fold is collapsePrograms.

import { useId, useState } from "react";
import { artUrlFor, artUrlsFor } from "@/lib/home/picture";
import { ListCard, SBIcon } from "@/components/ui";
import { thingPath } from "@/lib/seo/site";
import { programsLabel } from "@/lib/programs";
import type { SeriesGroup } from "@/lib/explore";
import type { Thing } from "@/lib/things";
import { cardBlurb, cardMeta, cardVisual, imageAlt, seriesMeta } from "./derive";

export function ProgramsRow({
  items,
  groupOf,
}: {
  items: Thing[];
  /** The series group a program leads, when the feed collapsed series first. */
  groupOf?: (id: string) => SeriesGroup | undefined;
}) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const label = programsLabel(items.length);

  const art = artUrlsFor(items);
  return (
    <div className="sbd-programs">
      <button
        type="button"
        className="sbd-programs__toggle"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="sbd-programs__label">{label}</span>
        <span className={`sbd-sh2__chev${open ? " sbd-sh2__chev--open" : ""}`} aria-hidden="true">
          <SBIcon name="chevron" size={16} strokeWidth={2} />
        </span>
      </button>
      <div id={listId} className="sbd-programs__list" hidden={!open}>
        {open
          ? items.map((t) => {
              const g = groupOf?.(t.id);
              const many = (g?.occurrences.length ?? 1) > 1;
              return (
                <ListCard
                  key={t.id}
                  id={t.id}
                  href={thingPath(t)}
                  occasionKey={t.tags[0]}
                  title={t.title}
                  blurb={cardBlurb(t)}
                  when={many ? seriesMeta(t, g!.cadence, t.starts_at) : cardMeta(t)}
                  dateCount={many ? g!.occurrences.length : undefined}
                  photo={art.get(t.id) ?? artUrlFor(t)}
                  photoAlt={imageAlt(t)}
                  visual={cardVisual(t)}
                />
              );
            })
          : null}
      </div>
    </div>
  );
}
