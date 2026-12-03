import { describe, expect, it } from "vitest";
import { daysWorthADay, distanceKm, listDay, routeHref, sharePayload, stopsForDay, travelLeg } from "./plan";
import type { SavedRow } from "@/lib/saved/rows";

let n = 0;
function row(o: Partial<SavedRow> & { title?: string }): SavedRow {
  n += 1;
  const { title, ...rest } = o;
  return {
    item: {
      id: `id-${n}`, href: `/thing/x-${n}`, title: title ?? `Thing ${n}`, when: "Sat 7 PM", clock: "Sat 7 PM",
      venue: null, venueHref: null, where: null, line: "A line.", pic: "band-1-night", start: null, end: null,
      allDay: false, day: null, cats: [], area: null, added: null,
    },
    kind: "dated", slug: `x-${n}`, startsAt: null, endsAt: null, allDay: false, firstDay: "2026-12-05", lastDay: "2026-12-05",
    over: false, lat: null, lng: null, address: null, venue: null, area: null, blurb: "A line.",
    ...rest,
  };
}

// Granada Theatre and the Lobero, about 0.5 km apart; Goleta Beach about 14 km away.
const GRANADA = { lat: 34.4237, lng: -119.7044 };
const LOBERO = { lat: 34.4205, lng: -119.6983 };
const GOLETA = { lat: 34.4172, lng: -119.8315 };

describe("travelLeg (P2)", () => {
  it("walks a short hop and says about", () => {
    const leg = travelLeg(GRANADA, LOBERO)!;
    expect(distanceKm(GRANADA, LOBERO)).toBeGreaterThan(0.5);
    expect(leg.mode).toBe("walk");
    expect(leg.label).toMatch(/^about \d+ min walk$/);
  });
  it("drives across town, with time to park, in steps of five", () => {
    const leg = travelLeg(GRANADA, GOLETA)!;
    expect(leg.mode).toBe("drive");
    expect(leg.minutes % 5).toBe(0);
    expect(leg.minutes).toBeGreaterThanOrEqual(20);
    expect(leg.minutes).toBeLessThanOrEqual(30);
  });
  it("says Same place for one venue, and nothing without coordinates", () => {
    expect(travelLeg(GRANADA, GRANADA)?.label).toBe("Same place");
    expect(travelLeg(GRANADA, { lat: null, lng: null })).toBeNull();
  });
});

describe("stopsForDay", () => {
  it("lists all-day things first, then by start, and only on their days", () => {
    const late = row({ title: "Late", startsAt: "2026-12-06T04:00:00Z" });
    const early = row({ title: "Early", startsAt: "2026-12-05T18:00:00Z" });
    const run = row({ title: "Run", allDay: true, startsAt: "2026-12-01T08:00:00Z", firstDay: "2026-12-01", lastDay: "2026-12-31" });
    const other = row({ title: "Other", firstDay: "2026-12-06", lastDay: "2026-12-06" });
    const place = row({ title: "Place", kind: "place", firstDay: null, lastDay: null });
    expect(stopsForDay([late, early, run, other, place], "2026-12-05").map((r) => r.item.title)).toEqual(["Run", "Early", "Late"]);
  });
});

describe("Saved offers the day (P1)", () => {
  it("when two or more saved things share a date", () => {
    const a = row({ firstDay: "2026-12-05", lastDay: "2026-12-05" });
    const b = row({ firstDay: "2026-12-05", lastDay: "2026-12-05" });
    const c = row({ firstDay: "2026-12-06", lastDay: "2026-12-06" });
    expect([...daysWorthADay([a, b, c], "2026-12-03")]).toEqual(["2026-12-05"]);
  });
  it("does not count a month-long run on every day, or anything over", () => {
    const run = row({ allDay: true, firstDay: "2026-11-01", lastDay: "2026-12-31" });
    const one = row({ firstDay: "2026-12-05", lastDay: "2026-12-05" });
    const gone = row({ firstDay: "2026-12-05", lastDay: "2026-12-05", over: true });
    expect(daysWorthADay([run, one, gone], "2026-12-03").size).toBe(0);
    expect(listDay(run, "2026-12-03")).toBe("2026-12-03");
    expect(listDay(gone, "2026-12-03")).toBeNull();
  });
});

describe("routeHref (P3)", () => {
  it("builds one directions link through the stops in order", () => {
    const href = routeHref([
      row({ venue: "Granada Theatre", address: "1214 State St, Santa Barbara, CA 93101" }),
      row({ ...LOBERO }),
      row({ address: "Goleta Beach Park, Goleta, CA" }),
    ])!;
    const u = new URL(href);
    expect(u.origin + u.pathname).toBe("https://www.google.com/maps/dir/");
    expect(u.searchParams.get("origin")).toBe("Granada Theatre, 1214 State St, Santa Barbara, CA 93101");
    expect(u.searchParams.get("waypoints")).toBe(`${LOBERO.lat},${LOBERO.lng}`);
    expect(u.searchParams.get("destination")).toBe("Goleta Beach Park, Goleta, CA");
  });
  it("is null with fewer than two places", () => {
    expect(routeHref([row({ address: "1214 State St, Santa Barbara" }), row({})])).toBeNull();
  });
});

describe("sharePayload", () => {
  it("reads like a shared plan, with the travel line above each later stop", () => {
    const stops = [row({ startsAt: "2026-12-05T18:00:00Z" }), row({ startsAt: "2026-12-06T03:00:00Z" })];
    const p = sharePayload("2026-12-05", "Saturday, Dec 5", stops, [travelLeg(GRANADA, LOBERO)]);
    expect(p.dateISO).toBe("2026-12-05");
    expect(p.stops.map((s) => s.block)).toEqual(["morning", "night"]);
    expect(p.stops[0].transition).toBeNull();
    expect(p.stops[1].transition?.label).toMatch(/^about/);
  });
});
