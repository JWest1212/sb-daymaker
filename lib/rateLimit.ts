// lib/rateLimit.ts
//
// Rebuild Wave 1, task 13 (T5). The two public email forms (/api/subscribe and
// /api/restore-link) send at most 3 emails per address per hour and 5 per
// visitor per hour, counted in `email_rate_limits` by the SQL function
// `email_rate_limit_hit` (docs/rebuild-dec-2026/ddl/wave-1.sql). Server-side
// only.
//
// Only keyed hashes reach the database, never an address or an IP: HMAC-SHA-256
// of the lowercased, trimmed address (or the visitor's IP) with a server salt.
//
// Fails open. If the service key is missing, the table or function is not there
// yet, or the call errors, the send is allowed and the problem goes to the
// console: a broken counter must not stop a real person subscribing.

import { createHmac } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getAdminSupabase } from "./supabaseAdmin";

export const ADDRESS_LIMIT = 3;
export const VISITOR_LIMIT = 5;

export type RateLimitKind = "address" | "visitor";

/** Just the part of the Supabase client this module calls, so tests can fake it. */
export type RateLimitClient = Pick<SupabaseClient, "rpc">;

const FALLBACK_SALT = "sbd-email-rate-limit-v1";

export function rateLimitSalt(): string {
  return process.env.RATE_LIMIT_SALT?.trim() || process.env.CRON_SECRET?.trim() || FALLBACK_SALT;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Hex HMAC-SHA-256 of `value` keyed by the server salt. */
export function hashKey(value: string, salt: string = rateLimitSalt()): string {
  return createHmac("sha256", salt).update(value).digest("hex");
}

/** The visitor's IP: the first x-forwarded-for value (Vercel sets it), else
 *  x-real-ip, else null. Used only to build a hash, never stored. */
export function visitorIp(headers: Headers): string | null {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  if (forwarded) return forwarded.slice(0, 100);
  const real = headers.get("x-real-ip")?.trim();
  return real ? real.slice(0, 100) : null;
}

export interface RateLimitDecision {
  allowed: boolean;
  /** true or false from the counter; null when not checked or the check failed. */
  address: boolean | null;
  visitor: boolean | null;
}

async function hit(sb: RateLimitClient, kind: RateLimitKind, keyHash: string, limit: number): Promise<boolean | null> {
  try {
    const { data, error } = await sb.rpc("email_rate_limit_hit", {
      p_kind: kind,
      p_key_hash: keyHash,
      p_limit: limit,
    });
    if (error) {
      console.error("[rateLimit] email_rate_limit_hit failed, allowing", { kind, error: error.message });
      return null;
    }
    if (typeof data !== "boolean") {
      console.error("[rateLimit] email_rate_limit_hit returned no answer, allowing", { kind });
      return null;
    }
    return data;
  } catch (e) {
    console.error("[rateLimit] email_rate_limit_hit threw, allowing", {
      kind,
      error: e instanceof Error ? e.message : String(e),
    });
    return null;
  }
}

/**
 * Count one email request against both limits and decide. Allowed unless the
 * address counter or the visitor counter says the hour's limit is passed. A
 * request with no visitor IP is checked by address only. `sb` defaults to the
 * service-role client; pass one in tests.
 */
export async function checkEmailRateLimit(opts: {
  email: string;
  headers: Headers;
  sb?: RateLimitClient | null;
}): Promise<RateLimitDecision> {
  const sb = opts.sb !== undefined ? opts.sb : getAdminSupabase();
  if (!sb) {
    console.error("[rateLimit] service-role client not configured, allowing");
    return { allowed: true, address: null, visitor: null };
  }
  const salt = rateLimitSalt();
  const ip = visitorIp(opts.headers);
  const [address, visitor] = await Promise.all([
    hit(sb, "address", hashKey(normalizeEmail(opts.email), salt), ADDRESS_LIMIT),
    ip ? hit(sb, "visitor", hashKey(ip, salt), VISITOR_LIMIT) : Promise.resolve(null),
  ]);
  return { allowed: address !== false && visitor !== false, address, visitor };
}

/** True when the email may be sent. See checkEmailRateLimit. */
export async function allowEmailSend(opts: {
  email: string;
  headers: Headers;
  sb?: RateLimitClient | null;
}): Promise<boolean> {
  return (await checkEmailRateLimit(opts)).allowed;
}
