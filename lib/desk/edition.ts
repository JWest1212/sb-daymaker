// lib/desk/edition.ts
//
// Rebuild Wave 7 (C7). Which Thursday edition the cockpit shows, and how its
// state reads. Pure, so the tests and both cockpit screens agree.
//
// The edition shown is this week's when its weekend is not over and it was not
// sent (so a held edition can still be released, which sends it at once), and
// otherwise the next Thursday whose send time has not passed.

import { sbDay, sbDayOfWeek } from "../explore";
import { nextEditionDate } from "../edition/window";
import { AUTO_HOLD_PREFIX } from "../edition/build";

/** What a hold set from the cockpit says. It must not start with "Held:", so
 *  the Wednesday draft leaves it alone (lib/edition/draft.ts). */
export const HAND_HOLD_REASON = "On hold from the cockpit. Release it to send.";

export interface EditionRowLite {
  id: string;
  edition_date: string;
  status: string;
  skip_reason: string | null;
}

/** The Thursday of the weekend in progress (Thursday to Sunday), else null. */
export function thisWeeksThursday(nowMs: number): string | null {
  const dow = sbDayOfWeek(nowMs);
  if (dow !== 4 && dow !== 5 && dow !== 6 && dow !== 0) return null;
  const back = dow === 0 ? 3 : dow - 4;
  const [y, m, d] = sbDay(nowMs).split("-").map(Number);
  return sbDay(Date.UTC(y, m - 1, d - back, 12));
}

export function editionTarget(nowMs: number, rows: EditionRowLite[]): string {
  const thu = thisWeeksThursday(nowMs);
  if (thu) {
    const row = rows.find((r) => r.edition_date === thu);
    if (row && ["draft", "approved", "skipped"].includes(row.status)) return thu;
  }
  return nextEditionDate(nowMs);
}

export type EditionState = "not_built" | "ready" | "gate_d" | "checks_held" | "hand_held" | "auto_held" | "sent" | "failed";

export function editionState(row: EditionRowLite | null, hasContent: boolean): EditionState {
  if (!row) return "not_built";
  if (row.status === "sent") return "sent";
  if (row.status === "failed") return "failed";
  if (row.status === "skipped") {
    const why = row.skip_reason ?? "";
    if (!why.startsWith(AUTO_HOLD_PREFIX)) return "hand_held";
    if (why.includes("Gate D")) return hasContent ? "gate_d" : "not_built";
    if (why.includes("checks failed")) return "checks_held";
    return hasContent ? "auto_held" : "not_built";
  }
  return hasContent ? "ready" : "not_built";
}

export function editionStateWords(s: EditionState): string {
  switch (s) {
    case "not_built": return "drafted Wednesday";
    case "ready": return "ready to send";
    case "gate_d": return "built, held until Gate D";
    case "checks_held": return "held by its checks";
    case "hand_held": return "on hold (you held it)";
    case "auto_held": return "held";
    case "sent": return "sent";
    case "failed": return "failed to send";
  }
}

/** Held by hand, so Release is the button; otherwise Hold. */
export function isHeldByHand(row: EditionRowLite | null): boolean {
  return !!row && row.status === "skipped" && !(row.skip_reason ?? "").startsWith(AUTO_HOLD_PREFIX);
}
