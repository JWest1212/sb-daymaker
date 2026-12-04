// lib/edition/editor.ts
//
// Rebuild Wave 5, task 2 (E3). The editor half of choosing the best four.
// One Sonnet call a week, in the Wednesday draft job, never per visitor: it
// reads the rules' shortlist of twenty and picks the lead and three more
// against one written test, "would a local text this to a friend?". It
// returns ids only; every word in the email comes from the data.
//
// If the call fails, refuses, or answers with anything but four ids from the
// shortlist, the top four by quality score are used instead (E3). A pin (C6)
// overrides the lead before this is ever asked (lib/edition/draft.ts).

import Anthropic from "@anthropic-ai/sdk";

/** Pinned, never "latest" (canon section 4, model pinning). */
export const EDITOR_MODEL = "claude-sonnet-5-5";
/** If the editor model declines for a policy reason, the API retries on this. */
const FALLBACK_MODEL = "claude-sonnet-5";
const TIMEOUT_MS = 90_000;

export interface EditorEntry {
  id: string;
  title: string;
  when: string;
  venue: string | null;
  area: string | null;
  price: string | null;
  about: string | null;
}

export interface EditorChoice {
  leadId: string;
  otherIds: string[];
  source: "editor" | "score";
  note?: string;
}

export const EDITOR_SYSTEM = `You choose the four events for a weekend email about Santa Barbara, California.

You get a numbered shortlist of this weekend's events, already filtered and ranked by a quality score.
Pick the lead and three more against one test: would a local text this to a friend?

What passes the test: something specific that happens once or rarely, worth planning a Friday night or a
Saturday around, with a real reason to go (a performer, a festival, a season opener, a beloved local event).
What fails: routine programs, generic happy hours, anything a local would shrug at.

Prefer a spread: not four of the same kind, not all on one day, not all in one part of town.
The lead is the single best reason to make plans this weekend.

Answer with ids only, copied exactly from the list.`;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  properties: {
    lead: { type: "string", description: "the id of the lead" },
    others: { type: "array", items: { type: "string" }, description: "exactly three more ids" },
  },
  required: ["lead", "others"],
} as const;

/** The smallest surface of the SDK client this needs, so tests can stub it. */
export interface EditorClient {
  beta: {
    messages: {
      create(params: Anthropic.Beta.MessageCreateParamsNonStreaming, options?: { timeout?: number }): Promise<Anthropic.Beta.BetaMessage>;
    };
  };
}

export function buildEditorMessage(entries: EditorEntry[]): string {
  return entries
    .map((e, i) => {
      const parts = [e.when, [e.venue, e.area].filter(Boolean).join(", "), e.price].filter(Boolean).join(" | ");
      const about = e.about ? `\n   ${e.about}` : "";
      return `${i + 1}. id ${e.id} | ${e.title} | ${parts}${about}`;
    })
    .join("\n");
}

/** One id from the answer, matched to the list: the id itself, with harmless
 *  wrapping taken off ("id ...", "#", quotes, case), a unique start of one of
 *  at least 8 characters, or the item's number in the list (the list the
 *  editor reads is numbered). Anything else is not on the list. */
export function resolveId(v: unknown, ids: string[]): string | null {
  if (typeof v === "number") return Number.isInteger(v) ? (ids[v - 1] ?? null) : null;
  if (typeof v !== "string") return null;
  const s = v.trim().replace(/^["']+|["']+$/g, "").replace(/^(id|#)\s*/i, "").trim().toLowerCase();
  if (!s) return null;
  if (/^\d{1,3}$/.test(s)) return ids[Number(s) - 1] ?? null;
  const exact = ids.find((id) => id.toLowerCase() === s);
  if (exact) return exact;
  if (s.length >= 8) {
    const starts = ids.filter((id) => id.toLowerCase().startsWith(s));
    if (starts.length === 1) return starts[0];
  }
  return null;
}

/** Four ids from the list, lead first, or null when the answer will not do.
 *  The lead must be on the list; of the others, the first three that are on
 *  it, other than the lead and not repeated, are kept. */
export function validateChoice(raw: unknown, ids: string[]): { leadId: string; otherIds: string[] } | null {
  if (!raw || typeof raw !== "object") return null;
  const { lead, others } = raw as { lead?: unknown; others?: unknown };
  if (!Array.isArray(others)) return null;
  const leadId = resolveId(lead, ids);
  if (!leadId) return null;
  const rest: string[] = [];
  for (const o of others) {
    const id = resolveId(o, ids);
    if (id && id !== leadId && !rest.includes(id)) rest.push(id);
    if (rest.length === 3) break;
  }
  if (rest.length !== 3) return null;
  return { leadId, otherIds: rest };
}

/** What the editor answered, cut short, for the worker's log when it will not
 *  do. It holds ids only (the answer is held to them), never an address. */
function logAnswer(why: string, text: string): void {
  console.warn(`[editor] ${why}; the answer was: ${text.replace(/\s+/g, " ").slice(0, 600)}`);
}

/** The top four by score, in shortlist order. */
export function byScore(ids: string[], note?: string): EditorChoice {
  return { leadId: ids[0], otherIds: ids.slice(1, 4), source: "score", ...(note ? { note } : {}) };
}

export async function chooseFour(entries: EditorEntry[], client: EditorClient | null): Promise<EditorChoice> {
  const ids = entries.map((e) => e.id);
  if (ids.length < 4) return byScore(ids, "fewer than four on the shortlist");
  if (!client) return byScore(ids, "no editor key");
  try {
    const res = await client.beta.messages.create(
      {
        model: EDITOR_MODEL,
        max_tokens: 4_000,
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: [{ model: FALLBACK_MODEL }],
        output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
        system: EDITOR_SYSTEM,
        messages: [{ role: "user", content: buildEditorMessage(entries) }],
      },
      { timeout: TIMEOUT_MS },
    );
    if (res.stop_reason === "refusal") return byScore(ids, "editor declined");
    const text = res.content.find((b) => b.type === "text");
    if (!text || text.type !== "text") return byScore(ids, "editor gave no answer");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text.text);
    } catch {
      logAnswer("not JSON", text.text);
      return byScore(ids, "editor answer was not JSON");
    }
    const choice = validateChoice(parsed, ids);
    if (!choice) {
      logAnswer(`not four ids from the list (model ${res.model}, stop ${res.stop_reason})`, text.text);
      return byScore(ids, "editor answer was not four ids from the list");
    }
    return { ...choice, source: "editor" };
  } catch (err) {
    const why = err instanceof Anthropic.APIError ? `editor call failed (${err.status ?? "no status"})` : "editor call failed";
    console.warn(`[editor] ${why}: ${err instanceof Error ? err.message.slice(0, 300) : String(err).slice(0, 300)}`);
    return byScore(ids, why);
  }
}

/** A real client when the key is set, else null (the score decides). */
export function editorClientFromEnv(): EditorClient | null {
  if (!process.env.ANTHROPIC_API_KEY) return null;
  return new Anthropic({ maxRetries: 1 }) as unknown as EditorClient;
}
