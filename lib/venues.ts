// lib/venues.ts
//
// Public-side venue reads: display names for header search and the
// dog-friendly flag. Rebuild Wave 4 (section 6.4) removed the venue photo
// pool read: every picture is S06 art now.

import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabase } from "./supabase";

/** Home Rework spec §9.2/§18, venue id -> display name, for header search's
 *  "Venue" group. RLS (public_read_venues) already restricts this to active rows. */
export async function getVenueNames(): Promise<Record<string, string>> {
  const sb = getSupabase();
  if (!sb) return {};
  const { data, error } = await sb.from("venues").select("id, display_name");
  if (error || !data) return {};

  const names: Record<string, string> = {};
  for (const row of data) names[row.id as string] = row.display_name as string;
  return names;
}

/** Occasion Tags spec §3, the ids of founder-marked dog-friendly venues.
 *  lib/things.ts joins this in at read time (same pattern as `indoor` ->
 *  `rainy_day`, Doc 22 §2.2): a thing at one of these venues is stamped
 *  `dog_friendly` live, no stored tag, always in sync with the venue flag. */
export async function getDogFriendlyVenueIds(signal?: AbortSignal, client?: SupabaseClient): Promise<Set<string>> {
  const sb = client ?? getSupabase();
  if (!sb) return new Set();
  // R1 W7.4. `signal` lets a caller with a deadline (the offline-aware Saved
  // lookup) stop waiting on this too, instead of sitting out its retries.
  const q = sb.from("venues").select("id").eq("dog_friendly", true);
  const { data, error } = await (signal ? q.abortSignal(signal) : q);
  if (error || !data) return new Set();
  return new Set(data.map((row) => row.id as string));
}
