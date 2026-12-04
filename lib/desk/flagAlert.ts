// lib/desk/flagAlert.ts
//
// Rebuild Wave 7 (C2). A visitor flag is a cockpit item at once (the screen
// refreshes every minute) and one alert email, the first flag of a Santa
// Barbara day only, so a busy day or a bot cannot fill the inbox. Server only.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendAlertOnce, type AlertOutcome } from "../alerts";
import { FLAG_REASON_LABEL, type FlagReason } from "../flags";
import { cleanText } from "../text/stripEmDash";

export async function alertVisitorFlag(
  sb: SupabaseClient,
  flag: { thing_id: string | null; guide_id: string | null; reason: FlagReason; detail: string | null },
): Promise<AlertOutcome> {
  const table = flag.thing_id ? "things" : "guides";
  const id = flag.thing_id ?? flag.guide_id;
  const { data } = id ? await sb.from(table).select("title").eq("id", id).maybeSingle() : { data: null };
  const title = cleanText((data?.title as string | undefined) ?? null) ?? (flag.thing_id ? "an event" : "a guide");
  return sendAlertOnce(sb, {
    condition: "visitor_flag",
    subject: `a visitor flagged ${title}`,
    lines: [
      `Reason: ${FLAG_REASON_LABEL[flag.reason]}.${flag.detail ? ` They wrote: "${flag.detail}"` : ""}`,
      "It is in the cockpit under Needs you, with a button to fix it and one to close it.",
      "Only the first flag of a day is emailed; any later ones wait in the cockpit.",
    ],
    detail: { reason: flag.reason, thing_id: flag.thing_id, guide_id: flag.guide_id },
  });
}
