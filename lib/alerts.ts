// lib/alerts.ts
//
// Rebuild Wave 1 (R02, D6, T2). The one way the app tells Jim something is
// off: a plain email to ALERT_TO, at most once per condition per period,
// recorded in `alert_log` (primary key condition + day). Server-side only.
//
// Conditions are short stable names ("nightly_missed", "source_silent",
// "volume_collapse", "site_errors"). A condition that may fire more than once
// a day (site errors, at most hourly) carries its period in the name, for
// example "site_errors@15".

import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "./email";

const PACIFIC = "America/Los_Angeles";

/** YYYY-MM-DD for the given instant in Santa Barbara's time zone. */
export function pacificDate(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: PACIFIC, year: "numeric", month: "2-digit", day: "2-digit",
  }).format(d);
}

/** Hour of day (0 to 23) in Santa Barbara's time zone. */
export function pacificHour(d: Date = new Date()): number {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: PACIFIC, hour: "numeric", hourCycle: "h23" }).format(d));
}

/** Full, unambiguous date and time in Pacific time, for alerts and the cockpit. */
export function formatPacific(iso: string | Date | null | undefined): string {
  if (!iso) return "never";
  const d = typeof iso === "string" ? new Date(iso) : iso;
  if (Number.isNaN(d.getTime())) return "never";
  return new Intl.DateTimeFormat("en-US", {
    timeZone: PACIFIC, weekday: "short", month: "short", day: "numeric", year: "numeric",
    hour: "numeric", minute: "2-digit", timeZoneName: "short",
  }).format(d);
}

/** The alert inbox, or null when ALERT_TO is unset. Callers that exist only to
 *  alert must treat null as a failure, never as "nothing to do" (R02). */
export function alertRecipient(): string | null {
  const to = process.env.ALERT_TO?.trim();
  return to ? to : null;
}

export type AlertOutcome = "sent" | "already_sent" | "send_failed" | "no_recipient" | "log_failed";

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Plain alert email: a subject and a few lines. No marketing template. */
export function renderAlertEmail(
  subject: string,
  lines: string[],
  footer = "SB Daymaker alarm. Each problem alerts once per day (site errors at most once per hour).",
): { html: string; text: string } {
  const html =
    `<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.5;color:#403A36;max-width:560px">` +
    `<p style="font-weight:700;margin:0 0 12px">${escapeHtml(subject)}</p>` +
    lines.map((l) => `<p style="margin:0 0 8px">${escapeHtml(l)}</p>`).join("") +
    `<p style="margin:16px 0 0;color:#686360;font-size:14px">${escapeHtml(footer)}</p>` +
    `</div>`;
  const text = [subject, "", ...lines, "", footer].join("\n");
  return { html, text };
}

/** Claim the (condition, day) slot in alert_log. "claimed" means this caller
 *  owns it and should send; "taken" means it was already sent. */
export async function claimAlertSlot(
  sb: SupabaseClient,
  condition: string,
  day: string,
  detail?: Record<string, unknown> | null,
): Promise<"claimed" | "taken" | "failed"> {
  const { data, error } = await sb
    .from("alert_log")
    .upsert({ condition, day, detail: detail ?? null }, { onConflict: "condition,day", ignoreDuplicates: true })
    .select("condition");
  if (error) {
    console.error("[alerts] alert_log write failed", { condition, error: error.message });
    return "failed";
  }
  return data && data.length > 0 ? "claimed" : "taken";
}

/** Give a claimed slot back after a failed send, so the next check retries. */
export async function releaseAlertSlot(sb: SupabaseClient, condition: string, day: string): Promise<void> {
  await sb.from("alert_log").delete().eq("condition", condition).eq("day", day);
}

/**
 * Send one alert for `condition` in `day` (Pacific date by default), unless
 * one was already sent. The alert_log row is claimed first so two callers
 * racing on the same condition cannot both send; if the email then fails the
 * claim is released so the next check can retry.
 */
export async function sendAlertOnce(
  sb: SupabaseClient,
  opts: { condition: string; subject: string; lines: string[]; day?: string; detail?: Record<string, unknown> },
): Promise<AlertOutcome> {
  const to = alertRecipient();
  if (!to) return "no_recipient";
  const day = opts.day ?? pacificDate();

  const claim = await claimAlertSlot(sb, opts.condition, day, opts.detail);
  if (claim === "failed") return "log_failed";
  if (claim === "taken") return "already_sent";

  const { html, text } = renderAlertEmail(opts.subject, opts.lines);
  const ok = await sendEmail({ to, subject: `SB Daymaker alarm: ${opts.subject}`, html, text });
  if (!ok) {
    await releaseAlertSlot(sb, opts.condition, day);
    console.error("[alerts] alert email failed to send", { condition: opts.condition });
    return "send_failed";
  }
  return "sent";
}
