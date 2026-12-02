import { track } from "@vercel/analytics";

/**
 * The seven, and only seven, Wave-1 custom analytics events.
 *
 * Props policy (W1.2 / CLAUDE.md PII boundary): thing ids (uuids), occasion-tag
 * keys, small enums, and counts only. **Never** an email, a share/restore token,
 * a URL, or free-text user input. The overloads below enforce that at compile
 * time, every prop is a `string` id/enum or a `number` count.
 *
 * `trackEvent` also swallows any error so a missing/blocked analytics script can
 * never throw into app code (the SDK is already safe; this is belt-and-braces).
 *
 * Rebuild Wave 1 (T3): events also carry `visit_number` and then
 * `days_since_last_visit`, from the on-device visit counter below, but only in
 * the property slots the event leaves free. Vercel Pro records at most
 * MAX_EVENT_PROPS properties per custom event and does not document what it
 * does with more, so an event's own properties always come first and are never
 * crowded out. With the Web Analytics Plus add-on the limit is 8: raise
 * MAX_EVENT_PROPS then and every event carries both visit numbers.
 */
export const MAX_EVENT_PROPS = 2;

export function trackEvent(name: "save_add", props: { thingId: string } | { count: number }): void;
export function trackEvent(name: "save_been", props: { thingId: string }): void;
export function trackEvent(name: "share_create", props: { kind: "list" | "plan" | "single" | "guide"; count: number }): void;
export function trackEvent(name: "share_open", props: { kind: "list" | "plan"; count: number }): void;
/**
 * R1 W6.10. One event for all three lenses: Occasion, Place and Activity. It
 * used to fire for Occasion only, so two thirds of the filtering people actually
 * do was invisible.
 *
 * `dimension` is here because the key alone is ambiguous: "nightlife" is both an
 * Occasion and an Activity, and without the dimension those two taps are the
 * same row in the report. It is a three-value enum, not content, so it stays
 * inside the props policy above.
 */
export function trackEvent(
  name: "lens_select",
  props: { tag: string; dimension: "vibe" | "place" | "activity" },
): void;
/** R1 W3.7 adds `notes`. Integers only, never free text: a note's wording can
 *  contain a listing title, and no event carries content. */
export function trackEvent(name: "plan_built", props: { stops: number; notes: number }): void;
export function trackEvent(name: "subscribe_submit", props: { status: "pending" | "already" }): void;
export function trackEvent(name: string, props: Record<string, string | number>): void {
  try {
    track(name, withVisitProps(props));
  } catch {
    /* analytics must never throw into app code */
  }
}

// ---------------------------------------------------------------------------
// Return visits (Rebuild Wave 1, task 14, T3; X11 builds on it later).
//
// A visit is a new browser session: the first page load in a tab marks
// sessionStorage, so moving between pages in that session does not count
// again. The device keeps, in localStorage, the visit number and the local
// date (YYYY-MM-DD) of this visit and of the one before. Only two numbers ever
// leave the device, as props on the events above: `visit_number` and
// `days_since_last_visit` (whole days since the previous visit, 0 on the first).
// No cookies, no ids, nothing identifying, no new events. Storage that is
// blocked, full or unreadable degrades to sending no visit props at all.

export const VISITS_KEY = "sbd.visits.v1";
export const VISIT_SESSION_KEY = "sbd.visits.session.v1";

export interface VisitRecord {
  visitNumber: number;
  /** Local date of the current (latest) visit. */
  lastVisitDate: string;
  /** Local date of the visit before it, null on the first visit. */
  previousVisitDate: string | null;
}

export interface VisitInfo {
  visitNumber: number;
  daysSinceLastVisit: number;
  previousVisitDate: string | null;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

/** YYYY-MM-DD in the device's own time zone. */
export function localDateString(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Whole calendar days from `from` to `to` (both YYYY-MM-DD), never negative. */
export function daysBetween(from: string, to: string): number {
  const utc = (s: string) => {
    const [y, m, d] = s.split("-").map(Number);
    return Date.UTC(y, m - 1, d);
  };
  const days = Math.round((utc(to) - utc(from)) / DAY_MS);
  return Number.isFinite(days) && days > 0 ? days : 0;
}

/** A stored record, or null when missing or not in the expected shape. */
export function parseVisitRecord(raw: string | null): VisitRecord | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<VisitRecord> | null;
    if (!v || typeof v !== "object") return null;
    const { visitNumber, lastVisitDate, previousVisitDate } = v;
    if (typeof visitNumber !== "number" || !Number.isInteger(visitNumber) || visitNumber < 1) return null;
    if (typeof lastVisitDate !== "string" || !DATE_RE.test(lastVisitDate)) return null;
    if (previousVisitDate != null && (typeof previousVisitDate !== "string" || !DATE_RE.test(previousVisitDate))) {
      return null;
    }
    return { visitNumber, lastVisitDate, previousVisitDate: previousVisitDate ?? null };
  } catch {
    return null;
  }
}

/**
 * Count this visit if it is the first page of a new session, and return the
 * current record. Returns null when either storage cannot be read or written,
 * so a device that cannot keep the count sends nothing rather than a wrong 1.
 */
export function recordVisit(local: StorageLike, session: StorageLike, now: Date): VisitRecord | null {
  let stored: VisitRecord | null;
  let counted: boolean;
  try {
    stored = parseVisitRecord(local.getItem(VISITS_KEY));
    counted = session.getItem(VISIT_SESSION_KEY) === "1";
  } catch {
    return null;
  }
  if (counted && stored) return stored;

  const today = localDateString(now);
  const next: VisitRecord = {
    visitNumber: (stored?.visitNumber ?? 0) + 1,
    lastVisitDate: today,
    previousVisitDate: stored?.lastVisitDate ?? null,
  };
  try {
    // The session mark goes first: if it cannot be kept, every page load
    // would count as a new visit, so nothing is counted at all.
    session.setItem(VISIT_SESSION_KEY, "1");
    local.setItem(VISITS_KEY, JSON.stringify(next));
  } catch {
    return null;
  }
  return next;
}

export function visitInfoFrom(record: VisitRecord): VisitInfo {
  return {
    visitNumber: record.visitNumber,
    daysSinceLastVisit: record.previousVisitDate ? daysBetween(record.previousVisitDate, record.lastVisitDate) : 0,
    previousVisitDate: record.previousVisitDate,
  };
}

let cachedVisit: VisitInfo | null | undefined;

/**
 * This device's visit number and days since its previous visit, counting the
 * current visit on first call in a session. Null on the server and wherever
 * storage is unavailable. Read once per page load, then cached.
 */
export function getVisitInfo(): VisitInfo | null {
  if (cachedVisit !== undefined) return cachedVisit;
  if (typeof window === "undefined") return null;
  try {
    const record = recordVisit(window.localStorage, window.sessionStorage, new Date());
    cachedVisit = record ? visitInfoFrom(record) : null;
  } catch {
    cachedVisit = null;
  }
  return cachedVisit;
}

function visitProps(): { visit_number: number; days_since_last_visit: number } | Record<string, never> {
  const v = getVisitInfo();
  return v ? { visit_number: v.visitNumber, days_since_last_visit: v.daysSinceLastVisit } : {};
}

/** The event's own props, then the visit props in whatever slots are left. */
export function withVisitProps(
  props: Record<string, string | number>,
  visit: Record<string, number> = visitProps(),
  max: number = MAX_EVENT_PROPS,
): Record<string, string | number> {
  const out: Record<string, string | number> = { ...props };
  for (const [k, v] of Object.entries(visit)) {
    if (Object.keys(out).length >= max) break;
    out[k] = v;
  }
  return out;
}

// Count the visit as soon as this module loads in the browser, not only when
// the first event fires: the root layout's SavesProvider imports this module,
// so every visit is counted even when no event is sent. No-op on the server.
if (typeof window !== "undefined") getVisitInfo();
