// lib/errorLog.ts
//
// Rebuild Wave 1, task 12 (R12, T2). Server and page errors captured inside the
// app, with no third-party tracker: one row per error in `error_log`, and one
// plain email to ALERT_TO when more than 5 land in an hour (at most one email
// per Pacific clock hour, through `sendAlertOnce`). Server-side only.
//
// What is stored: the kind (server or client), the page path without its query
// string, the HTTP method, the message, React's digest and a short stack. What
// is never stored: IP addresses, email addresses, cookies, headers or request
// bodies. Addresses that slip into a message or stack are masked, and the token
// in a share, plan or restore link path is replaced with "[token]".
//
// Every function here fails open: a missing table (the owner has not run the
// Wave 1 SQL yet), a missing key or a database error is written to the console
// and swallowed. Logging an error must never cause one.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "./supabaseAdmin";
import { formatPacific, pacificDate, pacificHour, sendAlertOnce } from "./alerts";

export type ErrorKind = "server" | "client";

export interface ErrorReport {
  kind: ErrorKind;
  path?: string | null;
  method?: string | null;
  message: string;
  digest?: string | null;
  stack?: string | null;
}

/** The row as written to `error_log` (id and created_at are set by the database). */
export interface ErrorRow {
  kind: ErrorKind;
  path: string | null;
  method: string | null;
  message: string;
  digest: string | null;
  stack: string | null;
}

export type LogOutcome = "logged" | "flood" | "unconfigured" | "failed";

export const MESSAGE_MAX = 500;
export const STACK_MAX = 2000;
const PATH_MAX = 300;
const DIGEST_MAX = 64;
/** An alert goes out when the last hour holds MORE than this many errors. */
export const ALERT_THRESHOLD = 5;
/** Flood guard: with more than this many rows in the last hour, nothing new is stored. */
export const FLOOD_LIMIT = 200;
const HOUR_MS = 60 * 60 * 1000;

/** First path segments whose second segment is a private link token. */
const TOKEN_ROUTES = new Set(["p", "r", "s"]);

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const IPV4_RE = /\b(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)\b/g;
const IPV6_FULL_RE = /\b(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}\b/gi;
const IPV6_SHORT_RE = /\b(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?/gi;
const JWT_RE = /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;

/** Mask anything in free text that could identify a visitor or unlock something. */
export function scrubText(s: string): string {
  return s
    .replace(EMAIL_RE, "[email]")
    .replace(JWT_RE, "[token]")
    .replace(BEARER_RE, "Bearer [token]")
    .replace(IPV6_FULL_RE, "[ip]")
    .replace(IPV6_SHORT_RE, "[ip]")
    .replace(IPV4_RE, "[ip]");
}

/** The page path only: no scheme, host, query string or hash, and no link token. */
export function cleanPath(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let p = input.trim();
  if (!p) return null;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(p)) {
    try {
      p = new URL(p).pathname;
    } catch {
      return null;
    }
  }
  p = p.split(/[?#]/, 1)[0] ?? "";
  if (!p) return null;
  if (!p.startsWith("/")) p = `/${p}`;
  const segs = p.split("/");
  if (segs.length > 2 && TOKEN_ROUTES.has(segs[1]) && segs[2]) segs[2] = "[token]";
  return scrubText(segs.join("/")).slice(0, PATH_MAX);
}

function cleanMethod(input: unknown): string | null {
  return typeof input === "string" && /^[A-Za-z]{1,10}$/.test(input) ? input.toUpperCase() : null;
}

function cleanDigest(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const d = input.replace(/[^\w.:-]/g, "").slice(0, DIGEST_MAX);
  return d || null;
}

function cleanLongText(input: unknown, max: number): string | null {
  if (typeof input !== "string") return null;
  const t = scrubText(input).trim().slice(0, max);
  return t || null;
}

/** Normalize a report into the row that is stored. Pure, so it is unit-tested. */
export function toErrorRow(report: ErrorReport): ErrorRow {
  return {
    kind: report.kind === "client" ? "client" : "server",
    path: cleanPath(report.path),
    method: cleanMethod(report.method),
    message: cleanLongText(report.message, MESSAGE_MAX) ?? "(no message)",
    digest: cleanDigest(report.digest),
    stack: cleanLongText(report.stack, STACK_MAX),
  };
}

/**
 * Store one error and, when the last 60 minutes hold more than 5, send the
 * hourly "site errors" alert. Never throws. `deps` exists for tests; callers
 * pass nothing and get the service-role client and the current time.
 */
export async function logError(
  report: ErrorReport,
  deps: { sb?: SupabaseClient | null; now?: Date } = {},
): Promise<LogOutcome> {
  try {
    const sb = deps.sb !== undefined ? deps.sb : getAdminSupabase();
    if (!sb) return "unconfigured";
    const now = deps.now ?? new Date();
    const row = toErrorRow(report);
    const since = new Date(now.getTime() - HOUR_MS).toISOString();

    const { count, error: countError } = await sb
      .from("error_log")
      .select("id", { count: "exact", head: true })
      .gte("created_at", since);
    if (countError) {
      console.error("[errorLog] could not count recent errors", { error: countError.message });
      return "failed";
    }
    const before = count ?? 0;

    let total = before;
    let outcome: LogOutcome = "flood";
    if (before <= FLOOD_LIMIT) {
      const { error: insertError } = await sb.from("error_log").insert(row);
      if (insertError) {
        console.error("[errorLog] could not store error", { error: insertError.message });
        return "failed";
      }
      total = before + 1;
      outcome = "logged";
    }

    if (total > ALERT_THRESHOLD) await alertSiteErrors(sb, total, row, now);
    return outcome;
  } catch (e) {
    console.error("[errorLog] logError failed", { error: e instanceof Error ? e.message : String(e) });
    return "failed";
  }
}

async function alertSiteErrors(sb: SupabaseClient, total: number, row: ErrorRow, now: Date): Promise<void> {
  const where = row.path ?? "an unknown page";
  const what = row.kind === "server" ? "server error" : "page error";
  const howMany = total > FLOOD_LIMIT ? `More than ${FLOOD_LIMIT}` : String(total);
  const outcome = await sendAlertOnce(sb, {
    condition: `site_errors@${pacificHour(now)}`,
    day: pacificDate(now),
    subject: "site errors",
    lines: [
      `${howMany} errors were captured on the site in the last hour. The alarm goes off above ${ALERT_THRESHOLD}.`,
      `Latest: a ${what} on ${where}: ${row.message.slice(0, 200)}`,
      `Time: ${formatPacific(now)}.`,
      "Every error is listed in Supabase: Table Editor, error_log.",
    ],
    detail: { count: total, kind: row.kind, path: row.path },
  });
  if (outcome !== "sent" && outcome !== "already_sent") {
    console.error("[errorLog] site errors alert not sent", { outcome });
  }
}

// ---------------------------------------------------------------------------
// Helpers for /api/client-error (kept here so the route file exports only POST).

/**
 * True when a browser request came from this site. Requires a matching Origin
 * header (or, without one, Sec-Fetch-Site: same-origin) and refuses any request
 * the browser marks as cross-site.
 */
export function isSameOriginRequest(headers: Headers, requestOrigin: string): boolean {
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const origin = headers.get("origin");
  if (!origin) return site === "same-origin";
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  const hosts = new Set<string>();
  for (const h of [headers.get("x-forwarded-host"), headers.get("host")]) {
    const first = h?.split(",")[0]?.trim().toLowerCase();
    if (first) hosts.add(first);
  }
  try {
    hosts.add(new URL(requestOrigin).host.toLowerCase());
  } catch {
    /* a bad request URL adds nothing */
  }
  return hosts.has(originHost);
}

/** The fields an error screen may send. Anything else in the body is ignored. */
export function parseClientReport(body: unknown): Omit<ErrorReport, "kind" | "method"> | null {
  if (typeof body !== "object" || body === null || Array.isArray(body)) return null;
  const b = body as Record<string, unknown>;
  if (typeof b.message !== "string" || !b.message.trim()) return null;
  const optional = (v: unknown) => (typeof v === "string" ? v : null);
  return { message: b.message, path: optional(b.path), digest: optional(b.digest), stack: optional(b.stack) };
}
