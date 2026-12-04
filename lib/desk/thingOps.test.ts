import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { sbInstant, timePatch } from "./thingOps";
import { lastResultWords } from "./sources";
import { sbDayBounds, subscriberAlertNow } from "./subscriberAlert";
import { cleanQuery } from "./search";

describe("time edits", () => {
  it("writes Santa Barbara wall time with the right offset", () => {
    expect(sbInstant("2026-12-05", "19:30")).toBe("2026-12-05T19:30:00-08:00");
    expect(sbInstant("2026-07-04", "21:00")).toBe("2026-07-04T21:00:00-07:00");
  });
  it("stores all day as the whole day", () => {
    const p = timePatch({ date: "2026-12-05", start: null, end: null, allDay: true });
    expect(p).toEqual({ ok: true, values: { starts_at: "2026-12-05T00:00:00-08:00", ends_at: "2026-12-05T23:59:00-08:00", all_day: true } });
  });
  it("rolls an end before the start past midnight", () => {
    const p = timePatch({ date: "2026-12-05", start: "21:00", end: "01:00", allDay: false });
    expect(p.ok && p.values.ends_at).toBe("2026-12-06T01:00:00-08:00");
  });
  it("refuses a missing start or a bad date", () => {
    expect(timePatch({ date: "2026-12-05", start: null, end: null, allDay: false }).ok).toBe(false);
    expect(timePatch({ date: "Dec 5", start: "19:00", end: null, allDay: false }).ok).toBe(false);
    expect(timePatch({ date: "2026-12-05", start: "25:00", end: null, allDay: false }).ok).toBe(false);
  });
});

describe("sources list words", () => {
  it("says what the last run brought", () => {
    expect(lastResultWords(null)).toBe("No run in the last two weeks.");
    expect(lastResultWords({ started_at: "2026-12-04T07:10:00Z", ok: true, fetched: 12, published_count: 3 })).toMatch(/found 12 listings, 3 published\.$/);
    expect(lastResultWords({ started_at: "2026-12-04T07:10:00Z", ok: true, fetched: 0 })).toMatch(/ran, found nothing\.$/);
    expect(lastResultWords({ started_at: "2026-12-04T07:10:00Z", ok: false, fetched: 0, error: "HTTP 500" })).toMatch(/failed \(HTTP 500\)\.$/);
  });
});

describe("new subscriber alerts", () => {
  it("sends the first four of a day one by one, then rolls up", () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(subscriberAlertNow)).toEqual([false, true, true, true, true, false, false]);
  });
  it("counts a Santa Barbara day, midnight to midnight", () => {
    expect(sbDayBounds("2026-12-04")).toEqual({ from: "2026-12-04T00:00:00-08:00", to: "2026-12-05T00:00:00-08:00" });
    expect(sbDayBounds("2026-12-31").to).toBe("2027-01-01T00:00:00-08:00");
  });
});

describe("search", () => {
  it("keeps names as typed, drops only wildcards and quotes", () => {
    expect(cleanQuery("St. Mark's, Goleta")).toBe("St. Mark's, Goleta");
    expect(cleanQuery("50%_off*")).toBe("50 off");
  });
});

describe("a hand-chosen picture", () => {
  it("wins over the rules and keeps its own lighting", async () => {
    const { artFor, lightingFor, variantCount } = await import("../art/pick");
    const t = { id: "a", title: "Comedy night", starts_at: "2026-12-05T04:00:00Z", all_day: false, art_variant: "acoustic-1" };
    expect(artFor(t)).toBe(`acoustic-1-${lightingFor(t.starts_at, t.all_day)}`);
    expect(variantCount(t)).toBe(1);
    // A name not in the set is ignored.
    expect(artFor({ ...t, art_variant: "nope-9" })).not.toMatch(/^nope/);
  });
});
