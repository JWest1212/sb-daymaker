"use client";

// Rebuild Wave 5, task 8 (E9 B). After a visitor's first save, one dismissible
// line: "Want the weekend sent to you on Thursdays?". Never twice on a device:
// the flag is written the moment it shows. Not shown to a device that already
// signed up (EmailSignup sets SUBSCRIBED_KEY), and not for saves restored from
// storage or a link: only a save the visitor just made.

import { useEffect, useRef, useState } from "react";
import { useSaves } from "./SavesProvider";
import { SAVE_ASK_LINE } from "@/lib/strings";

export const SAVE_ASK_KEY = "sbd.saveask.v1";
export const SUBSCRIBED_KEY = "sbd.subscribed.v1";

function seen(key: string): boolean {
  try {
    return localStorage.getItem(key) != null;
  } catch {
    return true; // no storage: never risk asking twice
  }
}

export function FirstSaveAsk() {
  const { hydrated, counts } = useSaves();
  const prev = useRef<number | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!hydrated) return;
    const before = prev.current;
    prev.current = counts.total;
    if (before == null || counts.total <= before) return;
    if (seen(SAVE_ASK_KEY) || seen(SUBSCRIBED_KEY)) return;
    try {
      localStorage.setItem(SAVE_ASK_KEY, new Date().toISOString());
    } catch {
      return;
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacts to a save the visitor just made; the flag above is the once-per-device guard
    setOpen(true);
  }, [hydrated, counts.total]);

  if (!open) return null;
  return (
    <div className="sbd-saveask" role="status">
      <a
        className="sbd-saveask__link"
        href="/weekend#subscribe"
        onClick={() => setOpen(false)}
      >
        {SAVE_ASK_LINE}
      </a>
      <button type="button" className="sbd-saveask__x" aria-label="Dismiss" onClick={() => setOpen(false)}>
        ×
      </button>
    </div>
  );
}
