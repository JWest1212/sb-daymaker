// lib/desk/editionView.ts
//
// Rebuild Wave 7 (C7, task 5). What the cockpit's email page shows: the next
// edition, when it sends, which checks passed, and whether the one button is
// Hold or Release. Server only.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendingEnabled } from "../edition/build";
import type { EditionChecks } from "../edition/checks";
import { scheduledSendPassed, sendAtFor } from "../edition/window";
import { editionState, editionStateWords, editionTarget, isHeldByHand, type EditionRowLite, type EditionState } from "./edition";
import { dayLabel, whenLabel } from "./rules";

export interface EditionView {
  date: string;
  dayLabel: string;
  id: string | null;
  state: EditionState;
  stateWords: string;
  sendsAt: string;
  sendPassed: boolean;
  sendingOn: boolean;
  /** Confirmed subscribers: who the next edition goes to once sending is on. */
  confirmed: number | null;
  checks: EditionChecks | null;
  sentCount: number | null;
  button: "hold" | "release" | null;
}

export async function loadEditionView(sb: SupabaseClient, nowMs: number = Date.now()): Promise<EditionView> {
  const since = new Date(nowMs - 10 * 86_400_000).toISOString().slice(0, 10);
  const [sendingOn, subs, res] = await Promise.all([
    sendingEnabled(sb),
    sb.from("subscribers").select("id", { count: "exact", head: true }).eq("status", "confirmed"),
    sb
      .from("editions")
      .select("id, edition_date, status, skip_reason, checks, sent_count, has_content:content->>subject")
      .gte("edition_date", since)
      .order("edition_date", { ascending: true }),
  ]);
  if (res.error) throw new Error(res.error.message);
  const rows = (res.data ?? []) as (EditionRowLite & { checks: EditionChecks | null; sent_count: number | null; has_content: string | null })[];
  const date = editionTarget(nowMs, rows);
  const row = rows.find((r) => r.edition_date === date) ?? null;
  const state = editionState(row, !!row?.has_content);
  const button: EditionView["button"] =
    state === "sent" || state === "failed" ? null : isHeldByHand(row) ? "release" : "hold";
  return {
    date,
    dayLabel: dayLabel(date),
    id: row?.id ?? null,
    state,
    stateWords: editionStateWords(state),
    sendsAt: whenLabel(new Date(sendAtFor(date)).toISOString()),
    sendPassed: scheduledSendPassed(date, nowMs),
    sendingOn,
    confirmed: subs.error ? null : (subs.count ?? 0),
    checks: row?.checks ?? null,
    sentCount: row?.sent_count ?? null,
    button,
  };
}
