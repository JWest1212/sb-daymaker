"use client";

import { useSaves } from "@/components/saves/SavesProvider";
import { rememberSaveTitles } from "@/lib/saveTitles";

/** Rebuild Wave 3 (X7, V15). Saving is one heart. Fills on tap; the fill is the
 *  only motion, and it stops under reduced motion. */
export function Heart({ id, title, className = "" }: { id: string; title: string; className?: string }) {
  const { isSaved, toggle } = useSaves();
  const saved = isSaved(id);
  return (
    <button
      type="button"
      className={`sbd-heart2${saved ? " is-saved" : ""} ${className}`.trim()}
      aria-pressed={saved}
      aria-label={saved ? `Saved ${title}` : `Save ${title}`}
      onClick={() => {
        // R1 W7.4: name it now, so an offline Saved list can too.
        if (!saved) rememberSaveTitles([{ id, title }]);
        toggle(id);
      }}
    >
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
        <path
          d="M12 20.5s-7.5-4.6-7.5-10.4A4.3 4.3 0 0 1 12 7.4a4.3 4.3 0 0 1 7.5 2.7c0 5.8-7.5 10.4-7.5 10.4Z"
          strokeWidth="2"
          strokeLinejoin="round"
        />
      </svg>
    </button>
  );
}
