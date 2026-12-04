// lib/edition/deliver.ts
//
// Rebuild Wave 5, tasks 6, 10 and 12. Putting an edition in inboxes:
//   sendToList        the Thursday send, to confirmed subscribers only
//   sendPreview       one copy to Jim with the check results on top (Gate D,
//                     later the edition desk)
//   sendWelcomeEdition  the current edition to a subscriber who just confirmed
//                     (E10), at most once each
//
// Rendered once per send: every recipient gets the same HTML except their own
// one-tap unsubscribe link (List-Unsubscribe and List-Unsubscribe-Post stay).
// Every message is tagged with the edition id, so the Resend webhook can count
// readers, opens and clicks by edition. Not "server-only": the Wednesday draft
// sends Jim's preview from the nightly worker.

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail, sendEmailBatch, type BatchEmailMessage } from "../email";
import type { EditionContent } from "./content";
import type { EditionChecks } from "./checks";
import { renderEditionHtml, renderEditionText } from "./render";

const UNSUB_SENTINEL = "__SBD_UNSUB_TOKEN__";
const BATCH_SIZE = 100; // Resend's cap per call
/** A new subscriber gets the current edition if it went out this recently (E10). */
export const WELCOME_WINDOW_DAYS = 6;

export function unsubscribeUrlFor(siteUrl: string, token: string): string {
  return `${siteUrl}/api/unsubscribe?token=${token}`;
}

/** One-way reader id for the open and click counts: never the address. */
export function readerHash(email: string): string {
  return createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32);
}

function message(
  to: string,
  token: string,
  editionId: string,
  content: EditionContent,
  html: string,
  text: string,
  siteUrl: string,
): BatchEmailMessage {
  const oneTap = unsubscribeUrlFor(siteUrl, token);
  return {
    to,
    subject: content.subject,
    html: html.replaceAll(UNSUB_SENTINEL, token),
    text: text.replaceAll(UNSUB_SENTINEL, token),
    headers: {
      "List-Unsubscribe": `<${oneTap}>`,
      "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
    },
    tags: [{ name: "edition_id", value: editionId }],
  };
}

function templates(content: EditionContent, siteUrl: string) {
  const opts = { mode: "email" as const, siteUrl, unsubscribeUrl: unsubscribeUrlFor(siteUrl, UNSUB_SENTINEL) };
  return { html: renderEditionHtml(content, opts), text: renderEditionText(content, opts) };
}

export interface ListSendResult {
  recipients: number;
  accepted: number;
  ids: string[];
}

/** The Thursday send. The caller has already checked the switch and the
 *  checks (lib/edition/send.ts). Counters start from zero here, so a preview's
 *  test opens and clicks never count as readers. */
export async function sendToList(
  sb: SupabaseClient,
  editionId: string,
  content: EditionContent,
  siteUrl: string,
): Promise<ListSendResult> {
  const { data: subs, error } = await sb
    .from("subscribers")
    .select("email, unsubscribe_token")
    .eq("status", "confirmed");
  if (error) throw new Error(`send: subscribers read failed: ${error.message}`);
  const recipients = (subs ?? []).filter((s) => s.email && s.unsubscribe_token);

  await Promise.all([
    sb.from("editions").update({ open_count: 0, click_count: 0 }).eq("id", editionId),
    sb.from("edition_reader_events").delete().eq("edition_id", editionId),
    sb.from("edition_link_clicks").delete().eq("edition_id", editionId),
  ]);

  const { html, text } = templates(content, siteUrl);
  const ids: string[] = [];
  let accepted = 0;
  for (let i = 0; i < recipients.length; i += BATCH_SIZE) {
    const chunk = recipients.slice(i, i + BATCH_SIZE);
    const res = await sendEmailBatch(
      chunk.map((r) => message(r.email as string, r.unsubscribe_token as string, editionId, content, html, text, siteUrl)),
    );
    if (res.ok) {
      accepted += chunk.length;
      ids.push(...res.ids);
    }
  }
  return { recipients: recipients.length, accepted, ids };
}

/** One copy to Jim (DIGEST_TO, else ALERT_TO), with the check results on top.
 *  Tagged with the edition id, so opening and clicking it moves the counters
 *  (the Wave 5 test); the list send resets them. */
export async function sendPreview(
  sb: SupabaseClient,
  editionId: string,
  content: EditionContent,
  checks: EditionChecks,
  siteUrl: string,
): Promise<{ ok: boolean; to: "DIGEST_TO" | "ALERT_TO" | null }> {
  const digestTo = process.env.DIGEST_TO?.trim();
  const alertTo = process.env.ALERT_TO?.trim();
  const to = digestTo || alertTo;
  if (!to) return { ok: false, to: null };
  const opts = { mode: "preview" as const, siteUrl, checks, unsubscribeUrl: null };
  const label = checks.verdict === "hold" ? "HELD" : checks.verdict === "short" ? "short edition" : "ready";
  const res = await sendEmailBatch([
    {
      to,
      subject: `Preview (${label}): ${content.subject}`,
      html: renderEditionHtml(content, opts),
      text: renderEditionText(content, opts),
      tags: [{ name: "edition_id", value: editionId }],
    },
  ]);
  if (res.ok) await sb.from("editions").update({ preview_sent_at: new Date().toISOString() }).eq("id", editionId);
  return { ok: res.ok, to: digestTo ? "DIGEST_TO" : "ALERT_TO" };
}

export interface SentEdition {
  id: string;
  edition_date: string;
  sent_at: string;
  content: EditionContent;
}

/** The edition a new subscriber should get: the latest one sent to the list in
 *  the last six days, built by this wave's drafter (it has stored content). */
export async function currentSentEdition(sb: SupabaseClient, now: number = Date.now()): Promise<SentEdition | null> {
  const since = new Date(now - WELCOME_WINDOW_DAYS * 86_400_000).toISOString();
  const { data } = await sb
    .from("editions")
    .select("id, edition_date, sent_at, content")
    .eq("status", "sent")
    .not("content", "is", null)
    .gte("sent_at", since)
    .order("sent_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (!data?.content) return null;
  return data as unknown as SentEdition;
}

export type WelcomeOutcome = "sent" | "none" | "already" | "failed";

/** E10. Send the current edition to one subscriber who just confirmed, at most
 *  once (the claim on welcome_edition_at is taken before sending and given
 *  back if the send fails). */
export async function sendWelcomeEdition(
  sb: SupabaseClient,
  subscriberId: string,
  siteUrl: string,
  now: number = Date.now(),
): Promise<{ outcome: WelcomeOutcome; editionDate?: string }> {
  const edition = await currentSentEdition(sb, now);
  if (!edition) return { outcome: "none" };
  const { data: claimed } = await sb
    .from("subscribers")
    .update({ welcome_edition_at: new Date(now).toISOString() })
    .eq("id", subscriberId)
    .eq("status", "confirmed")
    .is("welcome_edition_at", null)
    .select("email, unsubscribe_token");
  const sub = claimed?.[0];
  if (!sub) return { outcome: "already", editionDate: edition.edition_date };
  const { html, text } = templates(edition.content, siteUrl);
  const m = message(sub.email as string, sub.unsubscribe_token as string, edition.id, edition.content, html, text, siteUrl);
  const res = await sendEmailBatch([m]);
  if (!res.ok) {
    await sb.from("subscribers").update({ welcome_edition_at: null }).eq("id", subscriberId);
    return { outcome: "failed", editionDate: edition.edition_date };
  }
  return { outcome: "sent", editionDate: edition.edition_date };
}

/** A plain note to Jim (the drafter's report when no preview can be built). */
export async function sendNoteToJim(subject: string, lines: string[]): Promise<boolean> {
  const to = process.env.DIGEST_TO?.trim() || process.env.ALERT_TO?.trim();
  if (!to) return false;
  const html = lines.map((l) => `<p style="margin:0 0 8px;font-family:sans-serif;font-size:15px">${l.replace(/</g, "&lt;")}</p>`).join("");
  return sendEmail({ to, subject, html, text: lines.join("\n") });
}
