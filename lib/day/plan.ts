// lib/day/plan.ts
//
// Rebuild Wave 3, task 8 (P1, P2, P3). My day: the saved things on one date,
// in time order, with a travel estimate between stops and one maps link for
// the whole route. No paid maps service: the estimate is a straight-line
// distance turned into minutes, always labelled "about". Pure, so the tests can
// pin every number.

import type { SharedPlanPayload, Block } from "@/lib/plan/types";
import type { SavedRow } from "@/lib/saved/rows";

const BLOCK_LABEL: Record<Block, string> = { morning: "Morning", afternoon: "Afternoon", night: "Evening" };

/** Roads are longer than a straight line; this is the usual allowance. */
const ROAD_FACTOR = 1.25;
/** At or under this road distance, the leg is a walk. */
const WALK_MAX_KM = 1.2;
const WALK_KMH = 4.8;
/** A drive is town streets for its first few kilometres, then the freeway
 *  (Carpinteria, Goleta and Montecito are all on the 101). */
const TOWN_KM = 4;
const TOWN_KMH = 28;
const FREEWAY_KMH = 80;
/** Finding parking, at the far end of a drive. */
const PARK_MIN = 5;

export interface LatLng {
  lat: number | null;
  lng: number | null;
}

export interface Leg {
  minutes: number;
  mode: "walk" | "drive" | "same";
  /** "about 10 min drive", "about 5 min walk", "Same place". */
  label: string;
}

/** Great-circle distance in kilometres. */
export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const roundUp5 = (m: number) => Math.max(5, Math.ceil(m / 5) * 5);

/** The travel between two stops, or null when either has no coordinates. */
export function travelLeg(a: LatLng, b: LatLng): Leg | null {
  if (a.lat == null || a.lng == null || b.lat == null || b.lng == null) return null;
  const km = distanceKm({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng });
  if (km < 0.08) return { minutes: 0, mode: "same", label: "Same place" };
  const road = km * ROAD_FACTOR;
  if (road <= WALK_MAX_KM) {
    const minutes = roundUp5((road / WALK_KMH) * 60);
    return { minutes, mode: "walk", label: `about ${minutes} min walk` };
  }
  const town = Math.min(road, TOWN_KM);
  const freeway = Math.max(0, road - TOWN_KM);
  const minutes = roundUp5((town / TOWN_KMH) * 60 + (freeway / FREEWAY_KMH) * 60 + PARK_MIN);
  return { minutes, mode: "drive", label: `about ${minutes} min drive` };
}

/** Saved things on one SB day, all-day ones first, then by start time. */
export function stopsForDay(rows: SavedRow[], day: string): SavedRow[] {
  return rows
    .filter((r) => r.kind === "dated" && r.firstDay && r.lastDay && r.firstDay <= day && day <= r.lastDay)
    .sort((a, b) => {
      if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
      return (a.startsAt ?? "").localeCompare(b.startsAt ?? "") || a.item.title.localeCompare(b.item.title);
    });
}

/** The day a dated saved thing is listed under on Saved: its first day, or
 *  today for a run that already began. Null when it is over. */
export function listDay(r: SavedRow, today: string): string | null {
  if (r.kind !== "dated" || r.over || !r.firstDay) return null;
  if (r.lastDay && r.lastDay < today) return null;
  return r.firstDay < today ? today : r.firstDay;
}

/** Days on which two or more saved things fall, so Saved can offer the day.
 *  A run of several days counts only on the day it starts: an exhibition
 *  that is on all month does not make every day a "day". */
export function daysWorthADay(rows: SavedRow[], today: string): Set<string> {
  const tally = new Map<string, number>();
  for (const r of rows) {
    const d = listDay(r, today);
    if (!d) continue;
    if (r.allDay && r.firstDay !== r.lastDay && d !== r.firstDay) continue;
    tally.set(d, (tally.get(d) ?? 0) + 1);
  }
  return new Set([...tally].filter(([, n]) => n >= 2).map(([d]) => d));
}

function placeText(r: SavedRow): string | null {
  if (r.address) return r.venue && !r.address.toLowerCase().startsWith(r.venue.toLowerCase()) ? `${r.venue}, ${r.address}` : r.address;
  if (r.lat != null && r.lng != null) return `${r.lat},${r.lng}`;
  return null;
}

/** One standard maps directions link through the stops in order. Null with
 *  fewer than two stops that can be placed. Google allows nine waypoints. */
export function routeHref(stops: SavedRow[]): string | null {
  const points = stops.map(placeText).filter((p): p is string => !!p);
  const deduped = points.filter((p, i) => i === 0 || p !== points[i - 1]);
  if (deduped.length < 2) return null;
  const origin = deduped[0];
  const destination = deduped[deduped.length - 1];
  const waypoints = deduped.slice(1, -1).slice(0, 9);
  const q = new URLSearchParams({ api: "1", origin, destination, travelmode: "driving" });
  if (waypoints.length) q.set("waypoints", waypoints.join("|"));
  return `https://www.google.com/maps/dir/?${q.toString()}`;
}

const SB_HOUR = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23" });

function blockOf(r: SavedRow): Block {
  if (r.allDay || !r.startsAt) return "morning";
  const h = Number(SB_HOUR.format(new Date(r.startsAt))) % 24;
  return h < 12 ? "morning" : h < 17 ? "afternoon" : "night";
}

/** The shared-day payload, read by the existing /p/[token] page. */
export function sharePayload(day: string, title: string, stops: SavedRow[], legs: (Leg | null)[]): SharedPlanPayload {
  return {
    title,
    dateISO: day,
    stops: stops.map((r, i) => {
      const block = blockOf(r);
      const leg = i > 0 ? legs[i - 1] : null;
      return {
        block,
        blockLabel: BLOCK_LABEL[block],
        startsAt: r.allDay ? null : r.startsAt,
        title: r.item.title,
        area: r.area,
        blurb: r.blurb,
        category: "Event",
        thingId: r.item.id,
        slug: r.slug,
        pic: r.item.pic,
        meal: null,
        transition: leg ? { label: leg.label } : null,
      };
    }),
  };
}
