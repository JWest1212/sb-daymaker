// lib/edition/draft.ts
//
// Rebuild Wave 5, tasks 1 to 5. The Wednesday draft of the Thursday edition.
// Runs in the nightly worker on the GitHub schedule (ingest/draftEdition.ts),
// with the service client. One pass:
//
//   1. read the catalog, the venue index, a pinned lead, the last 12 leads and
//      when the intake last ran;
//   2. build the weekend list, the shortlist of 20 and ask the editor for the
//      best four (lib/edition/build.ts);
//   3. run the checks (E4) and store the edition: content, checks, picks and
//      the shortlist (for the cockpit);
//   4. hold it and alert Jim when the checks say hold; hold it for Gate D while
//      sending is switched off, and send Jim a preview.
//
// It rebuilds a draft, or an edition it held itself (skip_reason starts
// "Held:"), never one that was sent, and never one Jim held by hand.

import { randomUUID } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getPublishedThings } from "../things";
import { loadVenueIndex } from "../venueIndexData";
import { sendAlertOnce, type AlertOutcome } from "../alerts";
import type { EditorClient } from "./editor";
import { emailArtUrl, type ArtSource } from "./art";
import {
  AUTO_HOLD_PREFIX, assembleEdition, loadLastIntakeAt, loadLedIds, loadPin, sendingEnabled,
} from "./build";
import { checkLines, linkWorks, type EditionChecks } from "./checks";
import type { EditionContent } from "./content";
import { sendPreview } from "./deliver";
import { sendAtFor } from "./window";

export interface DraftOptions {
  siteUrl: string;
  artSource: ArtSource;
  editor: EditorClient | null;
  now?: number;
  /** Rebuild even a draft Jim has not touched (always true in practice) or an
   *  edition held by hand. Never rebuilds a sent one. */
  force?: boolean;
  /** Email Jim the preview. Defaults to on while sending is switched off. */
  preview?: boolean;
  /** For tests and dry runs. */
  linkCheck?: (url: string, own: boolean) => Promise<boolean>;
  lastIntakeAt?: string | null;
  /** Dry run: build and check, write nothing, send nothing. */
  dryRun?: boolean;
}

export interface DraftResult {
  ok: boolean;
  editionId: string | null;
  editionDate: string;
  status: "draft" | "skipped" | "noop";
  reason?: string;
  checks?: EditionChecks;
  content?: EditionContent | null;
  preview?: "sent" | "failed" | "not_asked" | "no_recipient";
  /** The hold alert's outcome, when one was raised. */
  alert?: AlertOutcome;
}

export function holdReason(checks: EditionChecks): string {
  const failed = checks.results.filter((r) => !r.ok && r.key !== "count").map((r) => `${r.label}: ${r.detail}`);
  return `${AUTO_HOLD_PREFIX} the checks failed. ${failed.join(" ")}`.trim();
}

export const GATE_D_REASON = `${AUTO_HOLD_PREFIX} sending stays off until Jim approves Gate D (Rebuild Wave 5). Built and checked; not sent.`;

export async function draftEdition(sb: SupabaseClient, editionDate: string, opts: DraftOptions): Promise<DraftResult> {
  const now = opts.now ?? Date.now();
  const { data: existing, error: exErr } = await sb
    .from("editions")
    .select("id, status, skip_reason")
    .eq("edition_date", editionDate)
    .maybeSingle();
  if (exErr) throw new Error(`draft: edition lookup failed: ${exErr.message}`);
  if (existing) {
    const autoHeld = existing.status === "skipped" && String(existing.skip_reason ?? "").startsWith(AUTO_HOLD_PREFIX);
    const rebuildable = existing.status === "draft" || autoHeld || (opts.force && existing.status !== "sent");
    if (!rebuildable) {
      return {
        ok: false,
        editionId: existing.id,
        editionDate,
        status: "noop",
        reason: `edition is ${existing.status}${existing.skip_reason ? ` (${existing.skip_reason})` : ""}; left as it is`,
      };
    }
  }
  const editionId: string = existing?.id ?? randomUUID();

  const [things, venues, pinId, ledIds, lastIntakeAt, sending] = await Promise.all([
    getPublishedThings(new Date(now), sb),
    loadVenueIndex(sb),
    loadPin(sb, editionDate),
    loadLedIds(sb, editionDate),
    opts.lastIntakeAt !== undefined ? Promise.resolve(opts.lastIntakeAt) : loadLastIntakeAt(sb),
    sendingEnabled(sb),
  ]);

  const built = await assembleEdition({
    editionDate,
    things,
    venues,
    now,
    ledIds,
    pinId,
    lastIntakeAt,
    siteUrl: opts.siteUrl,
    choose: { mode: "editor", client: opts.editor },
    linkCheck: opts.linkCheck ?? ((url, own) => linkWorks(url, own)),
    image: opts.dryRun
      ? async (pic) => `${opts.siteUrl}/art/1024/${pic}.webp`
      : (pic, shape) => emailArtUrl(sb, pic, shape, opts.artSource, opts.siteUrl),
  });
  const { content, checks } = built;

  const held = checks.verdict === "hold";
  const status: DraftResult["status"] = held || !sending ? "skipped" : "draft";
  const reason = held ? holdReason(checks) : !sending ? GATE_D_REASON : undefined;

  if (opts.dryRun) {
    // A dry run writes no edition and sends nothing to the list or to Jim's
    // preview, but a hold still raises the alert, marked as a dry run, so the
    // alarm itself is tested (Wave 5 acceptance check).
    let alert: DraftResult["alert"];
    if (held) {
      alert = await sendAlertOnce(sb, {
        condition: `edition_held_dryrun_${editionDate}`,
        subject: `(dry run) the ${editionDate} edition would be held and not sent`,
        lines: [
          "This is a dry run: nothing was written and nothing was sent to the list.",
          "On a real run the checks below would hold the Thursday email.",
          ...checkLines(checks),
        ],
        detail: { editionDate, verdict: checks.verdict, dryRun: true },
      });
    }
    return { ok: !held, editionId, editionDate, status, reason, checks, content, alert };
  }

  const { error: upErr } = await sb.from("editions").upsert(
    {
      id: editionId,
      edition_date: editionDate,
      edition_type: "weekend",
      status,
      subject: content?.subject ?? null,
      preheader: content?.preheader ?? null,
      greeting: null,
      content,
      checks,
      skip_reason: reason ?? null,
      approved_at: null,
      scheduled_send_at: new Date(sendAtFor(editionDate)).toISOString(),
    },
    { onConflict: "id" },
  );
  if (upErr) throw new Error(`draft: edition write failed: ${upErr.message}`);

  // The picks (lead in the hero slot, the rest as secondaries) and the
  // shortlist, so the cockpit's edition desk shows and swaps them.
  await sb.from("edition_picks").delete().eq("edition_id", editionId);
  await sb.from("edition_candidates").delete().eq("edition_id", editionId);
  if (content) {
    const four = [content.lead, ...content.others];
    const { error: pErr } = await sb.from("edition_picks").insert(
      four.map((p, i) => ({
        edition_id: editionId,
        thing_id: p.id,
        slot: i === 0 ? "hero" : "secondary",
        position: i === 0 ? 0 : i - 1,
        cached_image_url: p.image,
        is_manual: false,
      })),
    );
    if (pErr) throw new Error(`draft: picks write failed: ${pErr.message}`);
  }
  const chosen = new Set(built.ids);
  const bench = built.shortlist.flatMap((c, rank) =>
    (["hero", "secondary"] as const).map((slot) => ({
      edition_id: editionId,
      slot,
      thing_id: c.thing.id,
      rank,
      selected: slot === "hero" ? c.thing.id === built.ids[0] : chosen.has(c.thing.id) && c.thing.id !== built.ids[0],
    })),
  );
  if (bench.length) {
    const { error: cErr } = await sb.from("edition_candidates").insert(bench);
    if (cErr) throw new Error(`draft: shortlist write failed: ${cErr.message}`);
  }

  let alert: DraftResult["alert"];
  if (held) {
    alert = await sendAlertOnce(sb, {
      condition: `edition_held_${editionDate}`,
      subject: `the ${editionDate} edition is held and will not send`,
      lines: [
        "The checks before sending did not pass, so the Thursday email is held.",
        ...checkLines(checks),
        "Fix the cause (or pin a different lead in the cockpit) and run the draft again.",
      ],
      detail: { editionId, verdict: checks.verdict },
    });
  }

  let preview: DraftResult["preview"] = "not_asked";
  const wantPreview = opts.preview ?? !sending;
  if (wantPreview && content) {
    const res = await sendPreview(sb, editionId, content, checks, opts.siteUrl);
    preview = res.to ? (res.ok ? "sent" : "failed") : "no_recipient";
  }

  return { ok: !held, editionId, editionDate, status, reason, checks, content, preview, alert };
}
