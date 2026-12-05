// lib/desk/subscriberAlert.ts
//
// Rebuild Wave 7 (C2, section 3 item 3). "A new subscriber joined" is an
// alert only, never a cockpit item. The first four of a Santa Barbara day go
// out one by one as they confirm; from the fifth on, the day's count arrives
// as one line the next morning (app/api/cron/daily). No address is ever in
// the alert. Server only.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sbISO } from "../../ingest/tz";
import { pacificDate, sendAlertOnce, type AlertOutcome } from "../alerts";

/** Fewer than this many a day: one alert each. */
export const SUBSCRIBER_ROLLUP_AT = 5;

/** Pure: alert this confirmation now, or leave it for the daily line. */
export function subscriberAlertNow(countToday: number): boolean {
  return countToday > 0 && countToday < SUBSCRIBER_ROLLUP_AT;
}

/** Santa Barbara midnight at the start of a YYYY-MM-DD day, and of the next. */
export function sbDayBounds(day: string): { from: string; to: string } {
  const [y, m, d] = day.split("-").map(Number);
  const next = new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10).split("-").map(Number);
  return { from: sbISO(y, m, d, 0, 0), to: sbISO(next[0], next[1], next[2], 0, 0) };
}

async function countConfirmedOn(sb: SupabaseClient, day: string): Promise<number> {
  const { from, to } = sbDayBounds(day);
  const { count, error } = await sb
    .from("subscribers")
    .select("id", { count: "exact", head: true })
    .gte("confirmed_at", from)
    .lt("confirmed_at", to);
  if (error) throw new Error(error.message);
  return count ?? 0;
}

async function countConfirmed(sb: SupabaseClient): Promise<number | null> {
  const { count } = await sb.from("subscribers").select("id", { count: "exact", head: true }).eq("status", "confirmed");
  return count ?? null;
}

/** Called once a confirmation succeeds. A second tap of the same link finds
 *  the same count, so the alert log keeps it to one email. */
export async function alertNewSubscriber(sb: SupabaseClient, now: number = Date.now()): Promise<AlertOutcome | "rolled_up"> {
  const today = pacificDate(new Date(now));
  const n = await countConfirmedOn(sb, today);
  if (!subscriberAlertNow(n)) return "rolled_up";
  const total = await countConfirmed(sb);
  return sendAlertOnce(sb, {
    condition: `new_subscriber_${n}`,
    day: today,
    subject: "a new subscriber joined",
    lines: [
      `Someone confirmed their subscription. That is ${n} today${total != null ? ` and ${total} in all` : ""}.`,
      `From the ${SUBSCRIBER_ROLLUP_AT}th in a day on, they arrive as one line the next morning instead.`,
      "Nothing to do. This is good news.",
    ],
    detail: { today: n, total },
  });
}

/** The next morning's one line, when a day had five or more. */
export async function alertSubscriberRollup(sb: SupabaseClient, now: number = Date.now()): Promise<AlertOutcome | "none"> {
  const [y, m, d] = pacificDate(new Date(now)).split("-").map(Number);
  const yesterday = new Date(Date.UTC(y, m - 1, d - 1, 12)).toISOString().slice(0, 10);
  const n = await countConfirmedOn(sb, yesterday);
  if (n < SUBSCRIBER_ROLLUP_AT) return "none";
  const total = await countConfirmed(sb);
  return sendAlertOnce(sb, {
    condition: "new_subscribers_daily",
    day: yesterday,
    subject: `${n} new subscribers yesterday`,
    lines: [`${n} people confirmed their subscription yesterday${total != null ? `, ${total} in all` : ""}. The first ${SUBSCRIBER_ROLLUP_AT - 1} were sent one by one.`],
    detail: { yesterday: n, total },
  });
}
