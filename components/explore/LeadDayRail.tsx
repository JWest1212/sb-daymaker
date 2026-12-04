import { ListCard } from "@/components/ui";
import { artUrlFor, artUrlsFor } from "@/lib/home/picture";
import { thingPath } from "@/lib/seo/site";
import { collapseSeries, feedDayOf, groupByDay } from "@/lib/explore";
import { collapsePrograms } from "@/lib/programs";
import { ProgramsRow } from "./ProgramsRow";
import { cardBlurb, cardMeta, cardVisual, imageAlt, seriesMeta } from "./derive";
import type { Thing } from "@/lib/things";

const SB_TZ = "America/Los_Angeles";

// Build "WEDNESDAY · JULY 1" from a starts_at ISO string, SB local time.
function formatDayLabel(starts_at: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: SB_TZ,
    weekday: "long",
    month: "long",
    day: "numeric",
  }).formatToParts(new Date(starts_at));
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${value("weekday")} · ${value("month")} ${value("day")}`.toUpperCase();
}

// Groups Tier-1 week items by SB-local day; each day shows a sticky header
// (.sbd-dayhead) followed by ListCard rows. Same sticky-handoff mechanic as
// Month's .sbd-weekhead, see components.css. groupByDay() order/logic unchanged.
export function LeadDayRail({ items }: { items: Thing[] }) {
  // R1 W6.4 (D6). One card per series per horizon, so a weekly thing appears
  // once under its next date instead of on every day it runs. Collapsed BEFORE
  // the day grouping, for the same reason Month collapses before week grouping:
  // grouping first means a series only ever meets itself across groups.
  const groups = collapseSeries(items);
  const byLeadId = new Map(groups.map((g) => [g.lead.id, g]));
  const days = groupByDay(groups.map((g) => g.lead));

  return (
    <div className="sbd-daygroup-list">
      {days.map(({ dayLabel, dateNum, items: dayItems }) => {
        const firstStarts = dayItems[0]?.starts_at ?? null;
        const headLabel = firstStarts ? formatDayLabel(firstStarts) : dayLabel;
        const dayRows = collapsePrograms(dayItems, feedDayOf);
        const art = artUrlsFor(dayRows.flatMap((r) => (r.kind === "programs" ? [] : [r.thing])));

        return (
          <div className="sbd-daygroup" key={`${dayLabel}-${dateNum}`}>
            <div className="sbd-dayhead">
              <div className="sbd-dayhead__label">{headLabel}</div>
              <div className="sbd-dayhead__rule" aria-hidden="true" />
            </div>
            <div className="sbd-daygroup__list">
              {/* Rebuild Wave 2 (D4): the day's library and class programs fold
                  into one row that opens on tap. */}
              {dayRows.map((row, i) => {
                if (row.kind === "programs") {
                  return (
                    <div
                      key={`programs-${row.dayKey}`}
                      className="sbd-reveal"
                      style={{ transitionDelay: `${Math.min(i, 5) * 60}ms` }}
                    >
                      <ProgramsRow items={row.items} groupOf={(id) => byLeadId.get(id)} />
                    </div>
                  );
                }
                const t = row.thing;
                return (
                <div
                  key={t.id}
                  className="sbd-reveal"
                  style={{ transitionDelay: `${Math.min(i, 5) * 60}ms` }}
                >
                  <ListCard
                    id={t.id}
                    title={t.title}
                    blurb={cardBlurb(t)}
                    occasionKey={t.tags[0]}
                    when={
                      (byLeadId.get(t.id)?.occurrences.length ?? 1) > 1
                        ? seriesMeta(t, byLeadId.get(t.id)!.cadence, t.starts_at)
                        : cardMeta(t)
                    }
                    dateCount={byLeadId.get(t.id)?.occurrences.length}
                    href={thingPath(t)}
                    photo={art.get(t.id) ?? artUrlFor(t)}
                    photoAlt={imageAlt(t)}
                    visual={cardVisual(t)}
                  />
                </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
