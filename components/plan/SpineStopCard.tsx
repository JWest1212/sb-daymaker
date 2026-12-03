"use client";

import { sizedPhoto } from "@/lib/photoSize";

import Link from "next/link";
import { thingPath } from "@/lib/seo/site";
import { areaForThing } from "@/lib/areas";
import { Badge } from "@/components/ui";
import { SaveHeart } from "@/components/ui/SaveHeart";
import { useSaves } from "@/components/saves/SavesProvider";
import { planZoneLabel } from "@/lib/plan/labels";
import type { Stop } from "@/lib/plan/types";
import type { Thing } from "@/lib/things";
import { allDayLabel } from "@/lib/format/eventTime";

// Format a real starts_at ISO datetime as a clock time in SB local time.
function formatClockTime(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(new Date(iso));
}

interface SpineStopCardProps {
  stop: Stop;
  thing: Thing;
  onRemove: () => void;
  onSwap?: () => void;
}

export function SpineStopCard({ stop, thing, onRemove, onSwap }: SpineStopCardProps) {
  const { isSaved, toggle } = useSaves();
  const saved = isSaved(thing.id);

  const zone = areaForThing(thing) ? planZoneLabel(areaForThing(thing)) : null;
  const meta = [zone ? `📍 ${zone}` : null, thing.reason_to_go]
    .filter(Boolean)
    .join(" · ");

  // Rule 3: only show a time if the thing has a real starts_at datetime.
  // Rebuild Wave 2 (D2): an all-day row has no clock time to show.
  const timeStr = thing.starts_at
    ? thing.all_day ? allDayLabel(thing.starts_at, thing.ends_at) : formatClockTime(thing.starts_at)
    : null;

  return (
    <div className="sbd-scard">
      {/* Thumb */}
      {thing.photo_url ? (
        <img
          className="sbd-scard__thumb"
          src={sizedPhoto(thing.photo_url, "rail") ?? thing.photo_url}
          alt=""
          loading="lazy"
        />
      ) : (
        <div className="sbd-scard__thumb sbd-media--sage" aria-hidden="true" />
      )}

      {/* Body, stretch link lives on the title for full-card tap */}
      <div className="sbd-scard__body">
        {timeStr ? (
          <span className="sbd-scard__eb">{timeStr}</span>
        ) : null}
        <h3 className="sbd-scard__nm">
          <Link href={thingPath(thing)} className="sbd-stretch">
            {thing.title}
          </Link>
          {/* R1 W3.5. Separated from the title, so this reads "Cooking dinner"
              rather than "Cookingdinner". */}
          {stop.meal ? (
            <Badge tone="meal" label={`the ${stop.meal} stop`} className="sbd-scard__meal">{stop.meal}</Badge>
          ) : null}
        </h3>
        {meta ? <span className="sbd-scard__mt">{meta}</span> : null}
        {/* R1 W3.6. One provenance badge, never both. A stop the visitor already
            saved is theirs first; "Suggested" is only for a planner choice. */}
        {stop.fromSaved ? (
          <Badge tone="saved" label="from your saved list" className="sbd-scard__chip sbd-scard__chip--saved">♥ From your saves</Badge>
        ) : stop.fromDraft ? (
          <Badge tone="suggested" label="suggested by the planner" className="sbd-scard__chip sbd-scard__chip--suggested">Suggested</Badge>
        ) : null}
      </div>

      {/* Acts column */}
      <div className="sbd-scard__acts">
        <div className="sbd-scard__acttop">
          {/* ⓘ info, visual affordance; stretch link is the keyboard path */}
          <Link
            href={thingPath(thing)}
            className="sbd-scard__info"
            aria-label={`Details for ${thing.title}`}
            tabIndex={-1}
            aria-hidden="true"
          >
            <span aria-hidden="true">i</span>
          </Link>
          <SaveHeart
            saved={saved}
            onToggle={() => toggle(thing.id)}
            title={thing.title}
          />
        </div>
        <div className="sbd-scard__actbottom">
          {onSwap ? (
            <button
              type="button"
              className="sbd-scard__swap"
              aria-label={`Swap ${thing.title} for the next best option`}
              onClick={onSwap}
            >
              ↺ Swap
            </button>
          ) : null}
          <button
            type="button"
            className="sbd-scard__remove"
            aria-label={`Remove ${thing.title}`}
            onClick={onRemove}
          >
            ×
          </button>
        </div>
      </div>
    </div>
  );
}
