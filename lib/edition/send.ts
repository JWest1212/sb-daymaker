// lib/edition/send.ts
//
// Rebuild Wave 5, tasks 1 and 5. The Thursday send, on the server (Vercel
// Cron at 07:00 Pacific, or the cockpit's approve after the time passed).
//
//   1. Sending must be switched on (app_settings.edition_sending; off until Jim
//      approves Gate D).
//   2. The edition must be a draft or approved: never one that is held or sent.
//   3. The list is rebuilt as of now and the checks run again on the four
//      drafted picks (a pick that has gone bad is replaced from the shortlist).
//   4. Hold: do not send, mark it held, alert. Short or send: send to the list,
//      store exactly what went out, refresh the public pages. A short edition
//      also tells Jim (C2: "an edition held back or sent short").

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { getPublishedThings } from "@/lib/things";
import { loadVenueIndex } from "@/lib/venueIndexData";
import { sendAlertOnce } from "@/lib/alerts";
import { artFromSite, emailArtUrl } from "./art";
import { assembleEdition, loadLastIntakeAt, loadLedIds, sendingEnabled, siteUrlFromEnv } from "./build";
import { checkLines, linkWorks } from "./checks";
import type { EditionContent } from "./content";
import { sendToList } from "./deliver";
import { holdReason } from "./draft";

export interface SendResult {
  ok: boolean;
  sent: number;
  verdict?: "send" | "short" | "hold";
  skipReason?: string;
}

export async function sendEdition(sb: SupabaseClient, editionDate: string, now: number = Date.now()): Promise<SendResult> {
  if (!(await sendingEnabled(sb))) {
    return { ok: false, sent: 0, skipReason: "sending is switched off until Jim approves Gate D" };
  }
  const { data: ed, error } = await sb
    .from("editions")
    .select("id, status, content")
    .eq("edition_date", editionDate)
    .maybeSingle();
  if (error) throw new Error(`send: edition read failed: ${error.message}`);
  if (!ed) return { ok: false, sent: 0, skipReason: "no edition for this date" };
  if (!["draft", "approved"].includes(ed.status as string)) {
    return { ok: false, sent: 0, skipReason: `edition is ${ed.status}, not sent` };
  }

  const { data: picks } = await sb
    .from("edition_picks")
    .select("thing_id, slot, position")
    .eq("edition_id", ed.id);
  const ordered = (picks ?? [])
    .filter((p) => p.slot === "hero" || p.slot === "secondary")
    .sort((a, b) => (a.slot === b.slot ? (a.position as number) - (b.position as number) : a.slot === "hero" ? -1 : 1))
    .map((p) => p.thing_id as string);
  const drafted = ed.content as EditionContent | null;

  const siteUrl = siteUrlFromEnv();
  const [things, venues, ledIds, lastIntakeAt] = await Promise.all([
    getPublishedThings(new Date(now), sb),
    loadVenueIndex(sb),
    loadLedIds(sb, editionDate),
    loadLastIntakeAt(sb),
  ]);
  const built = await assembleEdition({
    editionDate,
    things,
    venues,
    now,
    ledIds,
    pinId: drafted?.chosenBy === "pin" ? ordered[0] ?? null : null,
    lastIntakeAt,
    siteUrl,
    choose: {
      mode: "stored",
      ids: ordered,
      chosenBy: drafted?.chosenBy ?? "editor",
      chosen: "the four drafted on Wednesday",
    },
    linkCheck: (url, own) => linkWorks(url, own),
    image: (pic, shape) => emailArtUrl(sb, pic, shape, artFromSite(siteUrl), siteUrl),
  });
  const { content, checks } = built;

  if (checks.verdict === "hold" || !content) {
    await sb
      .from("editions")
      .update({ status: "skipped", skip_reason: holdReason(checks), checks, ...(content ? { content } : {}) })
      .eq("id", ed.id);
    await sendAlertOnce(sb, {
      condition: `edition_held_${editionDate}`,
      subject: `the ${editionDate} edition was held at the send`,
      lines: ["The checks at the send did not pass, so nothing went to the list.", ...checkLines(checks)],
      detail: { editionId: ed.id },
    });
    return { ok: false, sent: 0, verdict: "hold", skipReason: "held by the checks" };
  }

  // Claim the send first, so a second cron call or a cockpit click at the same
  // moment cannot send twice.
  const { data: claimed } = await sb
    .from("editions")
    .update({ status: "sent", sent_at: new Date(now).toISOString(), content, checks, subject: content.subject, preheader: content.preheader })
    .eq("id", ed.id)
    .in("status", ["draft", "approved"])
    .select("id");
  if (!claimed?.length) return { ok: false, sent: 0, skipReason: "another send already took this edition" };

  const res = await sendToList(sb, ed.id as string, content, siteUrl);
  await sb
    .from("editions")
    .update({ sent_count: res.accepted, resend_broadcast_id: res.ids.slice(0, 50).join(",") })
    .eq("id", ed.id);

  if (checks.verdict === "short") {
    await sendAlertOnce(sb, {
      condition: `edition_short_${editionDate}`,
      subject: `the ${editionDate} edition went out short (quiet weekend)`,
      lines: checkLines(checks),
    });
  }

  revalidatePath("/weekend");
  revalidatePath(`/edition/${editionDate}`);
  revalidatePath("/digest/sample");
  return { ok: res.accepted === res.recipients, sent: res.accepted, verdict: checks.verdict };
}
