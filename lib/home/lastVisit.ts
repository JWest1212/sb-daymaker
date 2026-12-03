// lib/home/lastVisit.ts
//
// Rebuild Wave 3, task 4 (X11). When this device last opened the site, kept on
// the device only, for the home page's "New" tags and "New since your last
// visit" group. Nothing here leaves the browser.
//
// The visit counter (lib/analytics.ts, T3) keeps calendar dates, which is too
// coarse: the nightly run lands events at 11 PM, so a visit that afternoon and
// one the next morning share no useful date boundary. This keeps the moment a
// visit began instead. A visit is a browser session: the first page of a new
// session moves "this visit" to "last visit" and stamps a new one.

export const SEEN_KEY = "sbd.seen.v1";
export const SEEN_SESSION_KEY = "sbd.seen.session.v1";

type StorageLike = Pick<Storage, "getItem" | "setItem">;

interface SeenRecord {
  /** When the current visit began (ms). */
  current: number;
  /** When the visit before it began (ms), null on the first visit. */
  previous: number | null;
}

function parse(raw: string | null): SeenRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<SeenRecord> | null;
    if (!v || typeof v.current !== "number" || !Number.isFinite(v.current)) return null;
    const previous = typeof v.previous === "number" && Number.isFinite(v.previous) ? v.previous : null;
    return { current: v.current, previous };
  } catch {
    return null;
  }
}

/**
 * The start of this device's previous visit, recording this one if it is the
 * first page of a new session. Null on a first visit, or when storage cannot be
 * read or written (then nothing is marked new, which is the safe answer).
 */
export function previousVisit(local: StorageLike, session: StorageLike, nowMs: number): number | null {
  let stored: SeenRecord | null;
  let counted: boolean;
  try {
    stored = parse(local.getItem(SEEN_KEY));
    counted = session.getItem(SEEN_SESSION_KEY) === "1";
  } catch {
    return null;
  }
  if (counted) return stored?.previous ?? null;
  const next: SeenRecord = { current: nowMs, previous: stored?.current ?? null };
  try {
    session.setItem(SEEN_SESSION_KEY, "1");
    local.setItem(SEEN_KEY, JSON.stringify(next));
  } catch {
    return null;
  }
  return next.previous;
}

let cached: number | null | undefined;

/** previousVisit() for this page load, read once. Null on the server. */
export function getPreviousVisit(): number | null {
  if (cached !== undefined) return cached;
  if (typeof window === "undefined") return null;
  try {
    cached = previousVisit(window.localStorage, window.sessionStorage, Date.now());
  } catch {
    cached = null;
  }
  return cached;
}
