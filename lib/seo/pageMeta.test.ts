import { describe, it, expect } from "vitest";
import { pageMeta, eventPageTitle } from "./pageMeta";

// R1 W7.8 (META-001). Every page writes its own openGraph, so none inherits
// the root layout's bare "SB Daymaker".
describe("pageMeta", () => {
  const m = pageMeta({ title: "Your Saved List · SB Daymaker", description: "d", path: "/saved" });
  it("writes the page's own og:title, without repeating the site name", () => {
    expect(m.openGraph?.title).toBe("Your Saved List");
    expect((m.openGraph as { siteName?: string }).siteName).toBe("SB Daymaker");
  });
  it("sets canonical and og:url from the path", () => {
    expect(m.alternates?.canonical).toBe("/saved");
    expect((m.openGraph as { url?: string }).url).toBe("/saved");
  });
  it("token pages get noindex and no canonical", () => {
    const t = pageMeta({ title: "Shared picks · SB Daymaker", description: "d", noindex: true });
    expect(t.alternates).toBeUndefined();
    expect(t.robots).toEqual({ index: false, follow: false });
  });
});

// Rebuild Wave 2 (R06). Event page titles carry the date and the venue.

describe("eventPageTitle", () => {
  it("title, date and venue, joined by middle dots", () => {
    expect(
      eventPageTitle({ title: "Jazz Night", venue_name: "SOhO", starts_at: "2026-12-12T20:00:00-08:00", ends_at: null }, "Downtown"),
    ).toBe("Jazz Night · Sat, Dec 12 · SOhO · SB Daymaker");
  });
  it("falls back to a named address part, then the area, never a street number", () => {
    const base = { title: "Show", starts_at: "2026-12-12T20:00:00-08:00", ends_at: null, venue_name: null };
    expect(eventPageTitle({ ...base, address: "Lobero Theatre, 33 E. Canon Perdido St" }, "Downtown"))
      .toBe("Show · Sat, Dec 12 · Lobero Theatre · SB Daymaker");
    expect(eventPageTitle({ ...base, address: "33 E. Canon Perdido St, Santa Barbara" }, "Downtown"))
      .toBe("Show · Sat, Dec 12 · Downtown · SB Daymaker");
  });
  it("an all-day range shows its dates", () => {
    expect(
      eventPageTitle(
        { title: "Holiday Fair", venue_name: "Courthouse", all_day: true, starts_at: "2026-12-12T00:00:00-08:00", ends_at: "2026-12-13T23:59:59-08:00" },
        "Downtown",
      ),
    ).toBe("Holiday Fair · Dec 12 to 13 · Courthouse · SB Daymaker");
  });
});
