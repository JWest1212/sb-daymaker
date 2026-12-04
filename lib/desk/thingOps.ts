// lib/desk/thingOps.ts
//
// Rebuild Wave 7 (C6, task 3). What the cockpit editor may change on an event
// or place, each as one small change with its own Undo:
//
//   hide / show    off the site and back. Hidden rows move to status 'draft'
//                  (every public read leaves drafts out) and carry hidden_at,
//                  which the nightly rescue respects, so they stay hidden.
//   title          the name on every card and page.
//   time           the date and start (and end) time, or all day, Santa
//                  Barbara time.
//   venue          one of the venues on file.
//   art            a picture from the illustrated set, or back to the rules.
//   pin / unpin    the lead of its own day: first in that day's list on the
//                  site and the email's lead when the day is in its weekend.
//
// Server only. The route (app/api/admin/desk/thing/[id]) checks the admin.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sbISO } from "../../ingest/tz";
import { sbDay } from "../explore";
import { cleanText } from "../text/stripEmDash";
import { subjectOfVariant } from "../art/pick";
import { recordChange, type Restore } from "./audit";

export const EDITOR_SELECT =
  "id, title, slug, type, status, hidden_at, happening_tier, starts_at, ends_at, all_day, venue_id, venue_name, art_variant, address, neighborhood, nearby_zone, happening_category, activities, blurb";

export interface EditorRow {
  id: string;
  title: string;
  slug: string | null;
  type: string;
  status: string;
  hidden_at: string | null;
  happening_tier: number;
  starts_at: string | null;
  ends_at: string | null;
  all_day: boolean | null;
  venue_id: string | null;
  venue_name: string | null;
  art_variant: string | null;
  address: string | null;
  neighborhood: string | null;
  nearby_zone: string | null;
  happening_category: string | null;
  activities: string[] | null;
  blurb: string | null;
}

export type ThingOp =
  | { op: "hide" }
  | { op: "show" }
  | { op: "title"; title: string }
  | { op: "time"; date: string; start: string | null; end: string | null; allDay: boolean }
  | { op: "venue"; venueId: string }
  | { op: "art"; variant: string | null }
  | { op: "pin" }
  | { op: "unpin" };

export interface OpResult {
  ok: boolean;
  error?: string;
  auditId?: string | null;
  message?: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Santa Barbara wall clock to an ISO instant with the right offset. */
export function sbInstant(date: string, time: string): string {
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return sbISO(y, m, d, hh, mm);
}

function nextDay(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1, 12)).toISOString().slice(0, 10);
}

/** The new start, end and all-day values for a time edit, or an error. Pure. */
export function timePatch(input: { date: string; start: string | null; end: string | null; allDay: boolean }):
  | { ok: true; values: { starts_at: string; ends_at: string | null; all_day: boolean } }
  | { ok: false; error: string } {
  if (!DATE_RE.test(input.date) || Number.isNaN(Date.parse(`${input.date}T12:00:00Z`))) return { ok: false, error: "Pick a date." };
  if (input.allDay) {
    // D2: a date with no clock time is stored as the whole day.
    return { ok: true, values: { starts_at: sbInstant(input.date, "00:00"), ends_at: sbInstant(input.date, "23:59"), all_day: true } };
  }
  if (!input.start || !TIME_RE.test(input.start)) return { ok: false, error: "Pick a start time, or choose All day." };
  if (input.end && !TIME_RE.test(input.end)) return { ok: false, error: "The end time is not a time." };
  const starts_at = sbInstant(input.date, input.start);
  let ends_at: string | null = null;
  if (input.end) {
    // An end at or before the start runs past midnight.
    ends_at = input.end > input.start ? sbInstant(input.date, input.end) : sbInstant(nextDay(input.date), input.end);
  }
  return { ok: true, values: { starts_at, ends_at, all_day: false } };
}

async function loadRow(sb: SupabaseClient, id: string): Promise<EditorRow | null> {
  const { data } = await sb.from("things").select(EDITOR_SELECT).eq("id", id).maybeSingle();
  return (data as EditorRow | null) ?? null;
}

async function update(sb: SupabaseClient, id: string, values: Record<string, unknown>): Promise<string | null> {
  const { error } = await sb.from("things").update(values).eq("id", id);
  return error?.message ?? null;
}

function pick(row: EditorRow, keys: (keyof EditorRow)[]): Record<string, unknown> {
  return Object.fromEntries(keys.map((k) => [k, row[k]]));
}

export async function applyThingOp(sb: SupabaseClient, id: string, body: ThingOp, now: number = Date.now()): Promise<OpResult> {
  const row = await loadRow(sb, id);
  if (!row) return { ok: false, error: "Not found." };

  const record = (action: string, after: Record<string, unknown>, restore: Restore[]) =>
    recordChange(sb, { entityType: "thing", entityId: id, action, after, restore });

  switch (body.op) {
    case "hide": {
      if (row.status !== "published") return { ok: false, error: "Only something live on the site can be hidden." };
      const values = { status: "draft", hidden_at: new Date(now).toISOString() };
      const err = await update(sb, id, values);
      if (err) return { ok: false, error: err };
      const auditId = await record("desk_hide", values, [{ table: "things", id, values: pick(row, ["status", "hidden_at"]) }]);
      return { ok: true, auditId, message: "Hidden from the site." };
    }
    case "show": {
      if (!row.hidden_at) return { ok: false, error: "This was not hidden from the cockpit." };
      const values = { status: "published", hidden_at: null };
      const err = await update(sb, id, values);
      if (err) return { ok: false, error: err };
      const auditId = await record("desk_show", values, [{ table: "things", id, values: pick(row, ["status", "hidden_at"]) }]);
      return { ok: true, auditId, message: "Back on the site." };
    }
    case "title": {
      const title = cleanText((body.title ?? "").replace(/\s+/g, " ").trim()) ?? "";
      if (title.length < 2) return { ok: false, error: "The title is too short." };
      if (title.length > 160) return { ok: false, error: "The title is too long (160 characters at most)." };
      if (title === row.title) return { ok: false, error: "That is already the title." };
      const err = await update(sb, id, { title });
      if (err) return { ok: false, error: err };
      const auditId = await record("desk_title", { title }, [{ table: "things", id, values: { title: row.title } }]);
      return { ok: true, auditId, message: "Title saved." };
    }
    case "time": {
      if (Number(row.happening_tier) !== 1) return { ok: false, error: "Only a dated event has a time to edit." };
      const p = timePatch(body);
      if (!p.ok) return { ok: false, error: p.error };
      const err = await update(sb, id, p.values);
      if (err) return { ok: false, error: err };
      const auditId = await record("desk_time", p.values, [{ table: "things", id, values: pick(row, ["starts_at", "ends_at", "all_day"]) }]);
      return { ok: true, auditId, message: "Time saved." };
    }
    case "venue": {
      const { data: v } = await sb.from("venues").select("id, display_name, status").eq("id", body.venueId).maybeSingle();
      if (!v || v.status !== "active") return { ok: false, error: "Pick a venue from the list." };
      const values = { venue_id: v.id as string, venue_name: v.display_name as string };
      if (row.venue_id === values.venue_id && row.venue_name === values.venue_name) return { ok: false, error: "That is already the venue." };
      const err = await update(sb, id, values);
      if (err) return { ok: false, error: err };
      const auditId = await record("desk_venue", values, [{ table: "things", id, values: pick(row, ["venue_id", "venue_name"]) }]);
      return { ok: true, auditId, message: `Venue set to ${values.venue_name}.` };
    }
    case "art": {
      const variant = body.variant ?? null;
      if (variant && !subjectOfVariant(variant)) return { ok: false, error: "That picture is not in the set." };
      if (variant === row.art_variant) return { ok: false, error: "That picture is already chosen." };
      const err = await update(sb, id, { art_variant: variant });
      if (err) return { ok: false, error: err };
      const auditId = await record("desk_art", { art_variant: variant }, [{ table: "things", id, values: { art_variant: row.art_variant } }]);
      return { ok: true, auditId, message: variant ? "Picture chosen." : "Back to the automatic picture." };
    }
    case "pin": {
      if (row.status !== "published") return { ok: false, error: "Only something live on the site can lead its day." };
      if (Number(row.happening_tier) !== 1 || !row.starts_at) return { ok: false, error: "Only a dated event can lead its day." };
      const day = sbDay(Date.parse(row.starts_at));
      if (day < sbDay(now)) return { ok: false, error: "That day has passed." };
      const { data: existing } = await sb.from("hero_pins").select("thing_id").eq("pin_date", day).maybeSingle();
      if (existing?.thing_id === id) return { ok: false, error: "It already leads its day." };
      const { error } = await sb.from("hero_pins").upsert({ pin_date: day, thing_id: id }, { onConflict: "pin_date" });
      if (error) return { ok: false, error: error.message };
      const auditId = await recordChange(sb, {
        entityType: "hero_pin",
        entityId: id,
        action: "desk_pin",
        after: { pin_date: day, thing_id: id },
        restore: [{ table: "hero_pins", pin_date: day, thing_id: (existing?.thing_id as string | undefined) ?? null }],
      });
      return { ok: true, auditId, message: "It now leads its day." };
    }
    case "unpin": {
      if (!row.starts_at) return { ok: false, error: "Not pinned." };
      const day = sbDay(Date.parse(row.starts_at));
      const { data: existing } = await sb.from("hero_pins").select("thing_id").eq("pin_date", day).maybeSingle();
      if (existing?.thing_id !== id) return { ok: false, error: "Not pinned." };
      const { error } = await sb.from("hero_pins").delete().eq("pin_date", day).eq("thing_id", id);
      if (error) return { ok: false, error: error.message };
      const auditId = await recordChange(sb, {
        entityType: "hero_pin",
        entityId: id,
        action: "desk_unpin",
        after: { pin_date: day, thing_id: null },
        restore: [{ table: "hero_pins", pin_date: day, thing_id: id }],
      });
      return { ok: true, auditId, message: "No longer leads its day." };
    }
  }
}
