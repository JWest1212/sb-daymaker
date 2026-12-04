// lib/edition/build.ts
//
// Rebuild Wave 5, tasks 2 to 5. Builds one edition from the catalog: the
// weekend list, the shortlist, the best four, the checks and the content.
// Used by the Wednesday draft (lib/edition/draft.ts, in the nightly worker)
// and again by the Thursday send (lib/edition/send.ts, on the server), so the
// list that goes out is as of the send, not as of the draft.
//
// Sponsor-blind: it reads the quality score and public facts, never a sponsor
// field (the Trust Rule). Deliberately not "server-only".

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Thing } from "../things";
import type { VenueIndex } from "../venueResolve";
import { artExists } from "../art/pick";
import { hasPicture } from "../home/picture";
import { buildWeekend, windowDaysFor, type Weekend } from "./weekend";
import { buildShortlist, exclusionOf, EXCLUSION_LABEL, type Candidate } from "./shortlist";
import { chooseFour, type EditorClient, type EditorChoice, type EditorEntry } from "./editor";
import { buildContent, pickFor, type EditionContent, type EditionPick } from "./content";
import { judge, pickFails, type EditionChecks, type PickProblem, type Replacement } from "./checks";
import { sendAtFor } from "./window";

/** How many past editions a lead stays out of the lead slot (E3). */
export const LED_EDITIONS = 12;

export type Choose =
  | { mode: "editor"; client: EditorClient | null }
  | { mode: "stored"; ids: string[]; chosenBy: EditionContent["chosenBy"]; chosen: string };

export interface AssembleInput {
  editionDate: string;
  things: Thing[];
  venues: VenueIndex;
  now: number;
  ledIds: Set<string>;
  pinId: string | null;
  lastIntakeAt: string | null;
  siteUrl: string;
  choose: Choose;
  linkCheck: (url: string, own: boolean) => Promise<boolean>;
  /** The email-safe picture: wide for the lead, square for the rest. */
  image: (pic: string, shape: "wide" | "square") => Promise<string>;
}

export interface Assembled {
  content: EditionContent | null;
  checks: EditionChecks;
  weekend: Weekend;
  shortlist: Candidate[];
  /** The four that go out, lead first. */
  ids: string[];
}

function entryOf(c: Candidate): EditorEntry {
  const t = c.thing;
  const about = (t.blurb ?? "").replace(/\s+/g, " ").trim();
  return {
    id: t.id,
    title: c.item.title,
    when: c.item.when,
    venue: c.item.venue,
    area: c.item.where,
    price: t.price_note ?? (t.free ? "Free" : t.price_band),
    about: about ? about.slice(0, 280) : null,
  };
}

function chosenLabel(choice: EditorChoice, pinned: boolean): string {
  if (pinned) return choice.source === "editor" ? "a pin for the lead, the editor for the other three" : `a pin for the lead, the quality score for the rest (${choice.note ?? "no editor"})`;
  return choice.source === "editor" ? "the editor (Sonnet), from the shortlist of the top 20" : `the quality score (${choice.note ?? "no editor"})`;
}

export async function assembleEdition(input: AssembleInput): Promise<Assembled> {
  const sendAtMs = Math.max(sendAtFor(input.editionDate), input.now);
  const windowDays = windowDaysFor(input.editionDate);
  const weekend = buildWeekend(input.things, input.venues, windowDays, sendAtMs);
  const byId = new Map(input.things.map((t) => [t.id, t]));
  const candidates: Candidate[] = weekend.items
    .filter((item) => byId.has(item.id))
    .map((item) => ({ thing: byId.get(item.id)!, item }));
  const candById = new Map(candidates.map((c) => [c.thing.id, c]));
  const ledIds = new Set(input.ledIds);
  if (input.pinId) ledIds.delete(input.pinId); // a pin is the explicit override
  const shortlist = buildShortlist({ candidates, ledIds, sendAtMs }).picks;
  const shortIds = shortlist.map((c) => c.thing.id);

  // 1. The four ids, lead first.
  let ids: string[];
  let chosen: string;
  let chosenBy: EditionContent["chosenBy"];
  if (input.choose.mode === "stored") {
    ids = [...input.choose.ids];
    chosen = `${input.choose.chosen}; checked again at the send`;
    chosenBy = input.choose.chosenBy;
  } else {
    const choice = await chooseFour(shortlist.map(entryOf), input.choose.client);
    ids = [choice.leadId, ...choice.otherIds].filter(Boolean);
    const pinned = !!input.pinId && candById.has(input.pinId);
    if (pinned) {
      ids = [input.pinId!, ...ids.filter((id) => id !== input.pinId)].slice(0, 4);
      if (ids.length < 4) ids.push(...shortIds.filter((id) => !ids.includes(id)).slice(0, 4 - ids.length));
    }
    chosen = chosenLabel(choice, pinned);
    chosenBy = pinned ? "pin" : choice.source;
  }
  if (!ids.length) ids = shortIds.slice(0, 4);

  // 2. Each pick's own checks, asked lazily (a link check is a real request).
  const problemCache = new Map<string, Promise<PickProblem>>();
  const problemsOf = (id: string): Promise<PickProblem> => {
    let p = problemCache.get(id);
    if (!p) {
      p = (async () => {
        const c = candById.get(id);
        if (!c) return { ahead: false, link: false, art: false };
        const ahead = c.item.start != null && c.item.start > sendAtMs;
        const art = hasPicture(c.thing) && artExists(c.item.pic);
        const own = await input.linkCheck(`${input.siteUrl}${c.item.href}`, true);
        const theirs = c.thing.buy_url ? await input.linkCheck(c.thing.buy_url, false) : true;
        return { ahead, art, link: own && theirs };
      })();
      problemCache.set(id, p);
    }
    return p;
  };
  const titleOf = (id: string) => candById.get(id)?.item.title ?? byId.get(id)?.title ?? "a row no longer listed";

  // 3. Replace a failing pick other than the lead from the shortlist, in order.
  const replaced: Replacement[] = [];
  const used = new Set(ids);
  const finalIds: string[] = ids.slice(0, 1);
  for (const id of ids.slice(1, 4)) {
    const why = !candById.has(id) ? "no longer listed this weekend" : pickFails(await problemsOf(id));
    if (!why) {
      finalIds.push(id);
      continue;
    }
    let sub: string | null = null;
    for (const next of shortIds) {
      if (used.has(next)) continue;
      used.add(next);
      if (!pickFails(await problemsOf(next))) {
        sub = next;
        break;
      }
    }
    replaced.push({ out: titleOf(id), in: sub ? titleOf(sub) : null, why });
    if (sub) finalIds.push(sub);
  }

  // 4. The lead: the E3 rules and its own checks. Never replaced: a failing
  // lead holds the edition and alerts (E4).
  const leadId = finalIds[0] ?? null;
  const leadCand = leadId ? candById.get(leadId) : undefined;
  let leadRuleFailure: string | null = null;
  if (!leadId) leadRuleFailure = "there is nothing to lead with";
  else if (!leadCand) leadRuleFailure = "it is not on this weekend's list";
  else {
    const why = exclusionOf(leadCand, ledIds, sendAtMs);
    if (why) leadRuleFailure = `it is ${EXCLUSION_LABEL[why]}`;
  }

  const pickChecks = await Promise.all(
    finalIds.map(async (id) => ({ title: titleOf(id), problems: await problemsOf(id) })),
  );
  const checks = judge({
    lastIntakeAt: input.lastIntakeAt,
    now: input.now,
    leadRuleFailure,
    picks: pickChecks,
    count: weekend.count,
    replaced,
    chosen,
  });

  // 5. The content, whenever there is a lead to show (a held edition is still
  // built, so Jim can see what was held).
  let content: EditionContent | null = null;
  if (leadCand) {
    const picks: EditionPick[] = [];
    for (const id of finalIds) {
      const c = candById.get(id);
      if (!c) continue;
      const shape = picks.length === 0 ? "wide" : "square";
      picks.push(pickFor(c.thing, c.item, input.siteUrl, await input.image(c.item.pic, shape)));
    }
    content = buildContent({
      editionDate: input.editionDate,
      weekend,
      lead: picks[0],
      others: picks.slice(1),
      siteUrl: input.siteUrl,
      chosenBy,
      builtAt: input.now,
    });
  }

  return { content, checks, weekend, shortlist, ids: finalIds };
}

// ---- reads --------------------------------------------------------------------

/** Things that led one of the last 12 editions that went out. */
export async function loadLedIds(sb: SupabaseClient, beforeDate: string): Promise<Set<string>> {
  const { data: eds, error } = await sb
    .from("editions")
    .select("id")
    .eq("status", "sent")
    .lt("edition_date", beforeDate)
    .order("edition_date", { ascending: false })
    .limit(LED_EDITIONS);
  if (error) throw new Error(`edition: led editions read failed: ${error.message}`);
  const ids = (eds ?? []).map((e) => e.id as string);
  if (!ids.length) return new Set();
  const { data: picks, error: pErr } = await sb
    .from("edition_picks")
    .select("thing_id")
    .in("edition_id", ids)
    .eq("slot", "hero");
  if (pErr) throw new Error(`edition: led picks read failed: ${pErr.message}`);
  return new Set((picks ?? []).map((p) => p.thing_id as string));
}

/** The pinned lead for the weekend (C6): the first pin on Friday, Saturday or
 *  Sunday, or on the edition's own date. */
export async function loadPin(sb: SupabaseClient, editionDate: string): Promise<string | null> {
  const days = [editionDate, ...windowDaysFor(editionDate)];
  const { data, error } = await sb.from("hero_pins").select("pin_date, thing_id").in("pin_date", days);
  if (error) throw new Error(`edition: pins read failed: ${error.message}`);
  const byDate = new Map((data ?? []).map((p) => [p.pin_date as string, p.thing_id as string]));
  for (const d of days.slice(1).concat(days[0])) if (byDate.has(d)) return byDate.get(d)!;
  return null;
}

/** When the intake last finished a successful run (the heartbeat's rule). */
export async function loadLastIntakeAt(sb: SupabaseClient): Promise<string | null> {
  const { data, error } = await sb
    .from("source_runs")
    .select("finished_at, started_at")
    .eq("ok", true)
    .order("started_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`edition: intake read failed: ${error.message}`);
  return (data?.finished_at as string | null) ?? (data?.started_at as string | null) ?? null;
}

/** Is sending to the list switched on? (Gate D; off until Jim approves.) */
export async function sendingEnabled(sb: SupabaseClient): Promise<boolean> {
  const { data, error } = await sb.from("app_settings").select("value").eq("key", "edition_sending").maybeSingle();
  if (error || !data) return false;
  return (data.value as { enabled?: unknown })?.enabled === true;
}

/** A held edition's reason starts with this, so the next draft may rebuild it.
 *  A hold Jim set by hand (the cockpit) has no such reason and is left alone. */
export const AUTO_HOLD_PREFIX = "Held:";

export function siteUrlFromEnv(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL || "https://www.sbdaymaker.com").trim().replace(/\/+$/, "");
}

/** The Thursday that starts the weekend a moment belongs to: on Friday to
 *  Sunday the one just gone, on Monday to Thursday the next one. */
export function editionDateForWeekendOf(nowMs: number, friKey: string): string {
  const [y, m, d] = friKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1, 12)).toISOString().slice(0, 10);
}

/** A sample built live from the catalog, when no recent edition went out: the
 *  quality score picks the four (no editor call on a page view), links and
 *  pictures are taken as they are (the page serves the site's own art). */
export async function sampleEdition(
  things: Thing[],
  venues: VenueIndex,
  nowMs: number,
  friKey: string,
  siteUrl: string,
): Promise<EditionContent | null> {
  const built = await assembleEdition({
    editionDate: editionDateForWeekendOf(nowMs, friKey),
    things,
    venues,
    now: nowMs,
    ledIds: new Set(),
    pinId: null,
    lastIntakeAt: new Date(nowMs).toISOString(),
    siteUrl,
    choose: { mode: "editor", client: null },
    linkCheck: async () => true,
    image: async (pic) => `${siteUrl}/art/1024/${pic}.webp`,
  });
  return built.content;
}
