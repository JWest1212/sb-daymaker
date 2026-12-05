// lib/desk/audit.ts
//
// Rebuild Wave 7 (C6). Every change made from the new cockpit is written to
// audit_log with what it changed and how to put it back, and can be undone
// for a short while. The screen offers Undo for 10 seconds; the server accepts
// it for a minute, so a slow phone connection does not lose it.
//
// Server only (service-role client).

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

/** One step that puts a change back. */
export type Restore =
  | { table: "things"; id: string; values: Record<string, unknown> }
  | { table: "hero_pins"; pin_date: string; thing_id: string | null }
  | { table: "content_flags"; id: string; values: Record<string, unknown> }
  | { table: "cockpit_dismissals"; key: string; present: boolean }
  | { table: "sources"; key: string; values: Record<string, unknown> }
  | { table: "editions"; id: string; values: Record<string, unknown> }
  | { table: "editions_insert"; id: string }
  | { table: "app_settings"; key: string; value: unknown };

export const UNDO_SCREEN_SECONDS = 10;
const UNDO_SERVER_MS = 60_000;

export interface ChangeRecord {
  entityType: string;
  entityId: string | null;
  action: string;
  after: Record<string, unknown>;
  restore: Restore[];
}

/** Write the audit row and return its id (the Undo handle). */
export async function recordChange(sb: SupabaseClient, c: ChangeRecord): Promise<string | null> {
  const { data, error } = await sb
    .from("audit_log")
    .insert({
      entity_type: c.entityType,
      entity_id: c.entityId,
      action: c.action,
      actor: "founder",
      payload: { via: "cockpit", after: c.after, restore: c.restore },
    })
    .select("id")
    .single();
  if (error) {
    console.error("[desk] audit write failed", error.message);
    return null;
  }
  return data?.id as string;
}

async function applyRestore(sb: SupabaseClient, r: Restore): Promise<string | null> {
  switch (r.table) {
    case "things": {
      const { error } = await sb.from("things").update(r.values).eq("id", r.id);
      return error?.message ?? null;
    }
    case "hero_pins": {
      if (r.thing_id) {
        const { error } = await sb.from("hero_pins").upsert({ pin_date: r.pin_date, thing_id: r.thing_id }, { onConflict: "pin_date" });
        return error?.message ?? null;
      }
      const { error } = await sb.from("hero_pins").delete().eq("pin_date", r.pin_date);
      return error?.message ?? null;
    }
    case "content_flags": {
      const { error } = await sb.from("content_flags").update(r.values).eq("id", r.id);
      return error?.message ?? null;
    }
    case "cockpit_dismissals": {
      if (r.present) {
        const { error } = await sb.from("cockpit_dismissals").upsert({ key: r.key }, { onConflict: "key" });
        return error?.message ?? null;
      }
      const { error } = await sb.from("cockpit_dismissals").delete().eq("key", r.key);
      return error?.message ?? null;
    }
    case "sources": {
      const { error } = await sb.from("sources").update(r.values).eq("key", r.key);
      return error?.message ?? null;
    }
    case "editions": {
      // Never touch an edition that went out in the meantime.
      const { error } = await sb.from("editions").update(r.values).eq("id", r.id).neq("status", "sent");
      return error?.message ?? null;
    }
    case "app_settings": {
      const { error } = await sb.from("app_settings").update({ value: r.value, updated_at: new Date().toISOString() }).eq("key", r.key);
      return error?.message ?? null;
    }
    case "editions_insert": {
      // The row the cockpit created to hold an edition before its draft.
      const { error } = await sb.from("editions").delete().eq("id", r.id).eq("status", "skipped").is("content", null);
      return error?.message ?? null;
    }
  }
}

export interface UndoResult {
  ok: boolean;
  error?: string;
  /** The audit row of the change that was undone (for revalidation). */
  entityType?: string;
}

export async function undoChange(sb: SupabaseClient, auditId: string, now: number = Date.now()): Promise<UndoResult> {
  const { data: row, error } = await sb
    .from("audit_log")
    .select("id, entity_type, entity_id, action, actor, payload, created_at")
    .eq("id", auditId)
    .maybeSingle();
  if (error || !row) return { ok: false, error: "That change was not found." };
  const payload = (row.payload ?? {}) as { via?: string; restore?: Restore[] };
  if (row.actor !== "founder" || payload.via !== "cockpit" || !Array.isArray(payload.restore)) {
    return { ok: false, error: "That change cannot be undone here." };
  }
  if (now - Date.parse(row.created_at as string) > UNDO_SERVER_MS) {
    return { ok: false, error: "Too late to undo. Make the change again by hand." };
  }
  const { count } = await sb
    .from("audit_log")
    .select("id", { count: "exact", head: true })
    .eq("action", "desk_undo")
    .eq("payload->>of", auditId);
  if ((count ?? 0) > 0) return { ok: false, error: "Already undone." };

  // Put back in reverse order of how the change was made.
  for (const r of [...payload.restore].reverse()) {
    const err = await applyRestore(sb, r);
    if (err) return { ok: false, error: `Undo failed: ${err}` };
  }
  await sb.from("audit_log").insert({
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    action: "desk_undo",
    actor: "founder",
    payload: { via: "cockpit", of: auditId, undid: row.action },
  });
  return { ok: true, entityType: row.entity_type as string };
}
