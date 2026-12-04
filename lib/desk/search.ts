// lib/desk/search.ts
//
// Rebuild Wave 7 (C6, task 3). The cockpit's search: any event, place or
// venue by name, live or not. An event or place opens the editor; a venue
// lists the events at it. Server only.

import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanText } from "../text/stripEmDash";
import { sbDay } from "../explore";
import { dayLabel } from "./rules";

export interface DeskResult {
  kind: "event" | "place" | "venue";
  id: string;
  title: string;
  line: string;
  state: "Live" | "Hidden" | "Held" | "Past" | "Waiting" | "Venue";
  href: string;
}

const TIME_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", minute: "2-digit" });

interface Row {
  id: string;
  title: string;
  type: string;
  status: string;
  hidden_at: string | null;
  happening_tier: number;
  starts_at: string | null;
  all_day: boolean | null;
  venue_name: string | null;
  address: string | null;
}

const SELECT = "id, title, type, status, hidden_at, happening_tier, starts_at, all_day, venue_name, address";

function stateOf(r: Row, today: string): DeskResult["state"] {
  if (r.hidden_at) return "Hidden";
  if (r.status === "archived") return "Past";
  if (r.status === "draft") return "Held";
  if (r.status === "needs_review") return "Waiting";
  if (r.starts_at && Number(r.happening_tier) === 1 && sbDay(Date.parse(r.starts_at)) < today) return "Past";
  return "Live";
}

function toResult(r: Row, today: string): DeskResult {
  const isEvent = Number(r.happening_tier) === 1;
  const when = r.starts_at && isEvent
    ? `${dayLabel(sbDay(Date.parse(r.starts_at)))}${r.all_day ? ", all day" : `, ${TIME_FMT.format(new Date(r.starts_at))}`}`
    : Number(r.happening_tier) === 2 ? "Weekly" : "Place";
  const where = cleanText(r.venue_name) ?? (r.address ? r.address.split(",")[0] : null);
  return {
    kind: isEvent ? "event" : "place",
    id: r.id,
    title: cleanText(r.title) ?? "(no title)",
    line: [when, where].filter(Boolean).join(" · "),
    state: stateOf(r, today),
    href: `/admin/thing/${r.id}`,
  };
}

const ORDER: Record<DeskResult["state"], number> = { Live: 0, Waiting: 1, Held: 2, Hidden: 3, Past: 4, Venue: 5 };

function sortResults(rows: DeskResult[], raw: Map<string, Row>): DeskResult[] {
  return rows.sort((a, b) => {
    if (ORDER[a.state] !== ORDER[b.state]) return ORDER[a.state] - ORDER[b.state];
    const sa = raw.get(a.id)?.starts_at ?? "";
    const sb = raw.get(b.id)?.starts_at ?? "";
    // Upcoming soonest first; past most recent first.
    return a.state === "Past" ? sb.localeCompare(sa) : sa.localeCompare(sb) || a.title.localeCompare(b.title);
  });
}

/** Drop the wildcard and quote characters, so a query only ever matches as
 *  typed. Every filter here is a single ilike, never an .or() list. */
export function cleanQuery(q: string): string {
  return q.replace(/[%_*"\\]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export async function searchDesk(sb: SupabaseClient, rawQuery: string, now: number = Date.now()): Promise<DeskResult[]> {
  const q = cleanQuery(rawQuery);
  if (q.length < 2) return [];
  const today = sbDay(now);
  const [things, venues] = await Promise.all([
    sb.from("things").select(SELECT).ilike("title", `%${q}%`).is("merged_into", null).order("starts_at", { ascending: false, nullsFirst: false }).limit(60),
    sb.from("venues").select("id, key, display_name").eq("status", "active").ilike("display_name", `%${q}%`).limit(8),
  ]);
  const rows = (things.data ?? []) as Row[];
  const raw = new Map(rows.map((r) => [r.id, r]));
  const thingResults = sortResults(rows.map((r) => toResult(r, today)), raw).slice(0, 25);
  const venueResults: DeskResult[] = ((venues.data ?? []) as { id: string; key: string; display_name: string }[]).map((v) => ({
    kind: "venue",
    id: v.id,
    title: cleanText(v.display_name) ?? v.key,
    line: "Venue · see its events",
    state: "Venue",
    href: `/admin?venue=${encodeURIComponent(v.id)}`,
  }));
  return [...venueResults, ...thingResults];
}

/** Events at one venue: attached to it, or naming it. Upcoming first. */
export async function eventsAtVenue(sb: SupabaseClient, venueId: string, now: number = Date.now()): Promise<{ venue: string | null; results: DeskResult[] }> {
  const { data: v } = await sb.from("venues").select("id, display_name").eq("id", venueId).maybeSingle();
  if (!v) return { venue: null, results: [] };
  const name = cleanQuery(v.display_name as string);
  const since = new Date(now - 86_400_000).toISOString();
  const [byId, byName] = await Promise.all([
    sb.from("things").select(SELECT).eq("venue_id", venueId).is("merged_into", null).gte("starts_at", since).order("starts_at").limit(60),
    name.length >= 3
      ? sb.from("things").select(SELECT).ilike("venue_name", name).is("merged_into", null).gte("starts_at", since).order("starts_at").limit(60)
      : Promise.resolve({ data: [] as Row[] }),
  ]);
  const raw = new Map<string, Row>();
  for (const r of [...((byId.data ?? []) as Row[]), ...((byName.data ?? []) as Row[])]) raw.set(r.id, r);
  const today = sbDay(now);
  return { venue: cleanText(v.display_name as string), results: sortResults([...raw.values()].map((r) => toResult(r, today)), raw).slice(0, 40) };
}

/** Venues on file by name, for the editor's venue picker. */
export async function findVenues(sb: SupabaseClient, rawQuery: string): Promise<{ id: string; name: string }[]> {
  const q = cleanQuery(rawQuery);
  if (q.length < 2) return [];
  const { data } = await sb.from("venues").select("id, display_name").eq("status", "active").ilike("display_name", `%${q}%`).order("display_name").limit(12);
  return ((data ?? []) as { id: string; display_name: string }[]).map((v) => ({ id: v.id, name: cleanText(v.display_name) ?? v.display_name }));
}
