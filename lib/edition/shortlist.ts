// lib/edition/shortlist.ts
//
// Rebuild Wave 5, task 2 (E3, N02). The rules half of choosing the Thursday
// email's best four. Pure and sponsor-blind: it reads the quality score and
// the facts on the row, never a sponsor field.
//
// From the weekend's list, a row cannot be picked when it is:
//   a class          a library or class program, a workshop, a lesson, storytime
//   a meeting        a civic row, or a council, board, commission or hearing
//   a weekly program a weekly regular, or a series that runs every week
//   a holiday notice a closure or holiday-hours notice
//   without a venue  no venue we can name
//   without art      nothing about it names a picture (lib/art/pick.ts)
//   led recently     the lead in one of the last 12 editions
//   already started  it begins before the send
// The rest are ranked by the quality score (Rebuild Wave 2, D4) and the top
// twenty go to the editor (lib/edition/editor.ts), which picks four.

import type { Thing } from "@/lib/things";
import type { FeedItem } from "@/lib/home/feed";
import { rankScore } from "@/lib/quality/rank";
import { hasPicture } from "@/lib/home/picture";

export const SHORTLIST_SIZE = 20;

export type Exclusion =
  | "class"
  | "meeting"
  | "weekly_program"
  | "holiday_notice"
  | "no_venue"
  | "no_art"
  | "led_recently"
  | "not_ahead";

export const EXCLUSION_LABEL: Record<Exclusion, string> = {
  class: "a class",
  meeting: "a meeting",
  weekly_program: "a weekly program",
  holiday_notice: "a holiday notice",
  no_venue: "no venue",
  no_art: "no art",
  led_recently: "led one of the last 12 editions",
  not_ahead: "starts before the send",
};

const CLASS_RE = /\b(class|classes|course|courses|lesson|lessons|workshop|workshops|tutoring|homework help|esl|story ?time|lapsit|bootcamp|boot camp|training|certification)\b/i;
const MEETING_RE = /\b(meeting|meetings|council|commission|committee|board of|board meeting|hearing|town hall|study session|public comment|planning commission)\b/i;
const HOLIDAY_RE = /\b(closed|closure|closures|holiday hours|no (?:school|service|classes|class)|office hours|observed|cancell?ed|postponed)\b/i;
const WEEKLY_RE = /^(every (?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)|weekdays|daily|most days|several days a week)\b/i;
const WEEKLY_TITLE_RE = /\b(weekly|every (?:sunday|monday|tuesday|wednesday|thursday|friday|saturday|week))\b/i;

export interface Candidate {
  thing: Thing;
  item: FeedItem;
}

export interface ShortlistInput {
  candidates: Candidate[];
  /** Things that led one of the last 12 editions. */
  ledIds: Set<string>;
  /** The send time (ms): a pick must begin after it. */
  sendAtMs: number;
}

/** Why a row cannot be one of the four, or null when it can. The lead check
 *  before sending (lib/edition/checks.ts) asks the same question. */
export function exclusionOf(c: Candidate, ledIds: Set<string>, sendAtMs: number): Exclusion | null {
  const { thing: t, item } = c;
  const title = t.title ?? "";
  if (t.is_program || CLASS_RE.test(title)) return "class";
  if (t.is_civic || MEETING_RE.test(title)) return "meeting";
  if (item.regular || t.happening_tier === 2 || t.recurring.length > 0 || WEEKLY_RE.test(item.when) || WEEKLY_TITLE_RE.test(title)) {
    return "weekly_program";
  }
  if (HOLIDAY_RE.test(title)) return "holiday_notice";
  if (!item.venue) return "no_venue";
  if (!hasPicture(t)) return "no_art";
  if (ledIds.has(t.id)) return "led_recently";
  if (item.start == null || item.start <= sendAtMs) return "not_ahead";
  return null;
}

export interface Shortlist {
  /** Best first, at most SHORTLIST_SIZE. */
  picks: Candidate[];
  /** How many rows each rule removed, for the check report. */
  excluded: Partial<Record<Exclusion, number>>;
}

export function buildShortlist(input: ShortlistInput, size = SHORTLIST_SIZE): Shortlist {
  const excluded: Partial<Record<Exclusion, number>> = {};
  const ok: Candidate[] = [];
  for (const c of input.candidates) {
    const why = exclusionOf(c, input.ledIds, input.sendAtMs);
    if (why) excluded[why] = (excluded[why] ?? 0) + 1;
    else ok.push(c);
  }
  ok.sort((a, b) => {
    const d = rankScore(b.thing) - rankScore(a.thing);
    if (d !== 0) return d;
    return (a.item.start ?? 0) - (b.item.start ?? 0);
  });
  return { picks: ok.slice(0, size), excluded };
}
