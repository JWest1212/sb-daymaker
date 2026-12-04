// lib/desk/ops.ts
//
// Rebuild Wave 7 (C2, C6, C7). The other one-tap changes, each with an Undo:
//   dismiss        close a "Needs you" item (not the stale intake, which
//                  stays until a run succeeds)
//   resolve_flag   a visitor flag is dealt with
//   source         pause or resume a source
//   hold / release the next Thursday email. Holding raises nothing. Releasing
//                  after the send time sends at once, after the checks run
//                  again (lib/edition/send.ts); a send cannot be undone.
//
// Server only. The routes check the admin.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEdition, type SendResult } from "../edition/send";
import { sendingEnabled } from "../edition/build";
import { scheduledSendPassed, sendAtFor } from "../edition/window";
import { recordChange } from "./audit";
import { HAND_HOLD_REASON, isHeldByHand } from "./edition";
import type { OpResult } from "./thingOps";

/** Items that cannot be dismissed: they clear themselves when fixed. */
const STICKY = new Set(["intake_stale", "intake_unread"]);

export async function dismissItem(sb: SupabaseClient, key: string): Promise<OpResult> {
  if (!key || key.length > 200 || STICKY.has(key)) return { ok: false, error: "This one clears itself once it is fixed." };
  const { data: existing } = await sb.from("cockpit_dismissals").select("key").eq("key", key).maybeSingle();
  if (existing) return { ok: true, auditId: null, message: "Already dismissed." };
  const { error } = await sb.from("cockpit_dismissals").insert({ key });
  if (error) return { ok: false, error: error.message };
  const auditId = await recordChange(sb, {
    entityType: "cockpit_item",
    entityId: null,
    action: "desk_dismiss",
    after: { key },
    restore: [{ table: "cockpit_dismissals", key, present: false }],
  });
  return { ok: true, auditId, message: "Dismissed." };
}

export async function resolveFlag(sb: SupabaseClient, id: string, now: number = Date.now()): Promise<OpResult> {
  const { data: flag } = await sb.from("content_flags").select("id, status, resolved_at").eq("id", id).maybeSingle();
  if (!flag) return { ok: false, error: "That flag was not found." };
  if (flag.status === "resolved" || flag.status === "dismissed") return { ok: true, auditId: null, message: "Already closed." };
  const values = { status: "resolved", resolved_at: new Date(now).toISOString() };
  const { error } = await sb.from("content_flags").update(values).eq("id", id);
  if (error) return { ok: false, error: error.message };
  const auditId = await recordChange(sb, {
    entityType: "content_flag",
    entityId: id,
    action: "desk_resolve_flag",
    after: values,
    restore: [{ table: "content_flags", id, values: { status: flag.status, resolved_at: flag.resolved_at } }],
  });
  return { ok: true, auditId, message: "Flag closed." };
}

export async function setSourceStatus(sb: SupabaseClient, key: string, status: "active" | "paused"): Promise<OpResult> {
  if (status !== "active" && status !== "paused") return { ok: false, error: "Pause or resume only." };
  const { data: src } = await sb.from("sources").select("id, key, label, status").eq("key", key).maybeSingle();
  if (!src) return { ok: false, error: "That source was not found." };
  if (src.status !== "active" && src.status !== "paused") return { ok: false, error: `This source is ${src.status}; it can only be changed in the old Sources screen.` };
  if (src.status === status) return { ok: true, auditId: null, message: status === "paused" ? "Already paused." : "Already running." };
  const { error } = await sb.from("sources").update({ status }).eq("key", key);
  if (error) return { ok: false, error: error.message };
  const auditId = await recordChange(sb, {
    entityType: "source",
    entityId: src.id as string,
    action: status === "paused" ? "desk_source_pause" : "desk_source_resume",
    after: { status },
    restore: [{ table: "sources", key, values: { status: src.status } }],
  });
  return { ok: true, auditId, message: status === "paused" ? `${src.label} is paused from tonight.` : `${src.label} runs again from tonight.` };
}

export interface EditionOpResult extends OpResult {
  sent?: SendResult;
}

export async function holdEdition(sb: SupabaseClient, date: string): Promise<EditionOpResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: "No edition date." };
  const { data: row } = await sb.from("editions").select("id, edition_date, status, skip_reason").eq("edition_date", date).maybeSingle();
  if (row && !["draft", "approved", "skipped"].includes(row.status as string)) {
    return { ok: false, error: `This edition is ${row.status}; it can no longer be held.` };
  }
  if (row && isHeldByHand(row as never)) return { ok: true, auditId: null, message: "Already on hold." };

  if (!row) {
    // Held before Wednesday's draft: a row that says so, which the draft
    // leaves alone because the reason is not an automatic one.
    const { data: created, error } = await sb
      .from("editions")
      .insert({
        edition_date: date,
        edition_type: "weekend",
        status: "skipped",
        skip_reason: HAND_HOLD_REASON,
        scheduled_send_at: new Date(sendAtFor(date)).toISOString(),
      })
      .select("id")
      .single();
    if (error || !created) return { ok: false, error: error?.message ?? "Could not hold it." };
    const auditId = await recordChange(sb, {
      entityType: "edition",
      entityId: created.id as string,
      action: "desk_edition_hold",
      after: { status: "skipped", skip_reason: HAND_HOLD_REASON },
      restore: [{ table: "editions_insert", id: created.id as string }],
    });
    return { ok: true, auditId, message: "On hold. Nothing goes to the list until you release it." };
  }

  const values = { status: "skipped", skip_reason: HAND_HOLD_REASON };
  const { error } = await sb.from("editions").update(values).eq("id", row.id).in("status", ["draft", "approved", "skipped"]);
  if (error) return { ok: false, error: error.message };
  const auditId = await recordChange(sb, {
    entityType: "edition",
    entityId: row.id as string,
    action: "desk_edition_hold",
    after: values,
    restore: [{ table: "editions", id: row.id as string, values: { status: row.status, skip_reason: row.skip_reason } }],
  });
  return { ok: true, auditId, message: "On hold. Nothing goes to the list until you release it." };
}

export async function releaseEdition(sb: SupabaseClient, date: string, now: number = Date.now()): Promise<EditionOpResult> {
  const { data: row } = await sb.from("editions").select("id, edition_date, status, skip_reason").eq("edition_date", date).maybeSingle();
  if (!row || !isHeldByHand(row as never)) return { ok: false, error: "This edition is not on hold." };
  const values = { status: "draft", skip_reason: null };
  const { error } = await sb.from("editions").update(values).eq("id", row.id).eq("status", "skipped");
  if (error) return { ok: false, error: error.message };

  const sendingOn = await sendingEnabled(sb);
  if (scheduledSendPassed(date, now) && sendingOn) {
    // Past its send time: send now, after the checks run again. No Undo.
    await recordChange(sb, {
      entityType: "edition",
      entityId: row.id as string,
      action: "desk_edition_release_send",
      after: values,
      restore: [],
    });
    const sent = await sendEdition(sb, date, now);
    const message = sent.sent > 0
      ? `Sent to ${sent.sent} reader${sent.sent === 1 ? "" : "s"}${sent.verdict === "short" ? " as the short edition" : ""}.`
      : `Not sent: ${sent.skipReason ?? "the checks held it"}.`;
    return { ok: true, auditId: null, sent, message };
  }

  const auditId = await recordChange(sb, {
    entityType: "edition",
    entityId: row.id as string,
    action: "desk_edition_release",
    after: values,
    restore: [{ table: "editions", id: row.id as string, values: { status: row.status, skip_reason: row.skip_reason } }],
  });
  return {
    ok: true,
    auditId,
    message: sendingOn ? "Released. It sends at its normal time." : "Released. Sending is off until Gate D, so nothing goes to the list yet.",
  };
}
