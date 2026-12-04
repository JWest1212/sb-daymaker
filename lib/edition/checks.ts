// lib/edition/checks.ts
//
// Rebuild Wave 5, task 5 (E4). The checks before every send.
//
// All must pass:
//   intake      the nightly intake ran successfully in the last 36 hours
//   lead        the lead passes the E3 rules (lib/edition/shortlist.ts)
//   ahead       every pick starts after the send
//   links       every pick's link works (checked by a real request)
//   art         every pick has its own picture
//   count       at least 15 events in the window
//
// The verdict: if only the count fails, send the short edition (its first line
// says it is a quiet weekend). If the intake or the lead fails, do not send:
// the edition is held and Jim is alerted. A pick other than the lead that
// fails is replaced from the shortlist before the verdict (lib/edition/build.ts),
// so the checks judge the four that would actually go out.

import { STALE_HOURS, hoursSince } from "../health";
import { MIN_EVENTS } from "./content";

export type CheckKey = "intake" | "lead" | "ahead" | "links" | "art" | "count";
export type Verdict = "send" | "short" | "hold";

export interface CheckResult {
  key: CheckKey;
  label: string;
  ok: boolean;
  detail: string;
}

export interface Replacement {
  out: string;
  in: string | null;
  why: string;
}

export interface EditionChecks {
  verdict: Verdict;
  results: CheckResult[];
  /** Picks swapped out before the verdict, with the reason. */
  replaced: Replacement[];
  /** How the four were chosen, and why the editor was not used, if it was not. */
  chosen: string;
  ranAt: string;
}

export const CHECK_LABEL: Record<CheckKey, string> = {
  intake: "Intake ran in the last 36 hours",
  lead: "The lead passes the selection rules",
  ahead: "Every pick starts after the send",
  links: "Every pick's link works",
  art: "Every pick has its own picture",
  count: `At least ${MIN_EVENTS} events this weekend`,
};

/** A pick's own problems: started already, a broken link, no picture. */
export interface PickProblem {
  ahead: boolean;
  link: boolean;
  art: boolean;
}

export function pickFails(p: PickProblem): string | null {
  if (!p.ahead) return "starts before the send";
  if (!p.link) return "its link does not work";
  if (!p.art) return "no picture of its own";
  return null;
}

export interface JudgeInput {
  lastIntakeAt: string | null;
  now: number;
  /** Null when the lead passes the rules, else the reason. */
  leadRuleFailure: string | null;
  /** The four that would go out, lead first, with their problems. */
  picks: { title: string; problems: PickProblem }[];
  count: number;
  replaced: Replacement[];
  chosen: string;
}

export function judge(input: JudgeInput): EditionChecks {
  const { picks } = input;
  const hrs = hoursSince(input.lastIntakeAt, new Date(input.now));
  const intakeOk = hrs <= STALE_HOURS;
  const lead = picks[0];
  const leadOwn = lead ? pickFails(lead.problems) : "there is no lead";
  const leadOk = !input.leadRuleFailure && !leadOwn;
  const failing = (k: keyof PickProblem) => picks.filter((p) => !p.problems[k]).map((p) => p.title);
  const notAhead = failing("ahead");
  const badLinks = failing("link");
  const noArt = failing("art");
  const countOk = input.count >= MIN_EVENTS;

  const results: CheckResult[] = [
    {
      key: "intake",
      label: CHECK_LABEL.intake,
      ok: intakeOk,
      detail: input.lastIntakeAt
        ? `Last successful run ${Number.isFinite(hrs) ? Math.round(hrs) : "?"} hours ago.`
        : "No successful run on record.",
    },
    {
      key: "lead",
      label: CHECK_LABEL.lead,
      ok: leadOk,
      detail: leadOk ? `${lead.title}.` : `${lead?.title ?? "No lead"}: ${input.leadRuleFailure ?? leadOwn}.`,
    },
    {
      key: "ahead",
      label: CHECK_LABEL.ahead,
      ok: notAhead.length === 0,
      detail: notAhead.length ? `Not ahead: ${notAhead.join("; ")}.` : `All ${picks.length} start after the send.`,
    },
    {
      key: "links",
      label: CHECK_LABEL.links,
      ok: badLinks.length === 0,
      detail: badLinks.length ? `Broken: ${badLinks.join("; ")}.` : `All ${picks.length} answered.`,
    },
    {
      key: "art",
      label: CHECK_LABEL.art,
      ok: noArt.length === 0,
      detail: noArt.length ? `No picture: ${noArt.join("; ")}.` : `All ${picks.length} have one.`,
    },
    {
      key: "count",
      label: CHECK_LABEL.count,
      ok: countOk,
      detail: `${input.count} event${input.count === 1 ? "" : "s"}.${countOk ? "" : " The short edition says it is a quiet weekend."}`,
    },
  ];

  // The intake and the lead decide whether anything goes out. The other pick
  // checks have already replaced what they could; anything left failing is a
  // pick that could not be replaced, which also holds the edition.
  const picksOk = notAhead.length === 0 && badLinks.length === 0 && noArt.length === 0;
  let verdict: Verdict;
  if (!intakeOk || !leadOk || !picksOk) verdict = "hold";
  else if (!countOk) verdict = "short";
  else verdict = "send";

  return { verdict, results, replaced: input.replaced, chosen: input.chosen, ranAt: new Date(input.now).toISOString() };
}

/** One line per check, for the preview, the alert and the cockpit. */
export function checkLines(c: EditionChecks): string[] {
  const head =
    c.verdict === "send"
      ? "Verdict: ready to send."
      : c.verdict === "short"
        ? "Verdict: send the short edition (quiet weekend)."
        : "Verdict: hold. This edition will not send.";
  return [
    head,
    ...c.results.map((r) => `${r.ok ? "PASS" : "FAIL"} · ${r.label}. ${r.detail}`),
    ...c.replaced.map((r) => `Replaced ${r.out} (${r.why})${r.in ? ` with ${r.in}` : ", nothing left to replace it"}.`),
    `Chosen by: ${c.chosen}.`,
  ];
}

/** Does a link answer? A real GET, following redirects. Our own pages must
 *  answer 200. Another site's link fails only on 404 or 410 (many sites turn
 *  away robots with 403 or 429; that is not a broken link). */
export async function linkWorks(url: string, own: boolean, fetcher: typeof fetch = fetch): Promise<boolean> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetcher(url, {
        method: "GET",
        redirect: "follow",
        headers: { "user-agent": "SBDaymakerLinkCheck/1.0 (+https://www.sbdaymaker.com)" },
        signal: AbortSignal.timeout(12_000),
      });
      await res.body?.cancel().catch(() => {});
      if (own) {
        if (res.ok) return true;
        if (res.status === 404 || res.status === 410) return false;
      } else {
        return res.status !== 404 && res.status !== 410;
      }
    } catch {
      if (!own) return true; // an unreachable outside site is not proof of a broken link
    }
  }
  return false;
}
