import { describe, it, expect } from "vitest";
import { blurbSourceFor, loadRenderableEdition, type ThingRow } from "./renderData";
import type { SupabaseClient } from "@supabase/supabase-js";

function thing(over: Partial<ThingRow> = {}): ThingRow {
  return {
    title: "Sunset jazz on the Mesa",
    slug: "sunset-jazz-on-the-mesa",
    blurb: "The quartet plays the bluff until the sun gives up.",
    blurb_long: "Grab a spot on the grass an hour early. The quartet plays the bluff until the sun gives up, and the crowd always sticks around after.",
    local_note: null,
    reason_to_go: "A standing Friday tradition worth building a night around.",
    neighborhood: "Mesa",
    starts_at: "2026-07-10T18:00:00-07:00",
    happening_tier: 1,
    photo_attribution: null,
    recurring_schedules: null,
    ...over,
  };
}

describe("blurbSourceFor, per-slot blurb mapping", () => {
  it("hero prefers the longer blurb_long over the short blurb", () => {
    const t = thing();
    expect(blurbSourceFor("hero", t)).toBe(t.blurb_long);
  });
  it("hero falls back to the short blurb when blurb_long is missing", () => {
    const t = thing({ blurb_long: null });
    expect(blurbSourceFor("hero", t)).toBe(t.blurb);
  });
  it("secondary uses the short blurb, never blurb_long", () => {
    const t = thing();
    expect(blurbSourceFor("secondary", t)).toBe(t.blurb);
  });
  it("anchor uses reason_to_go, never blurb", () => {
    const t = thing();
    expect(blurbSourceFor("anchor", t)).toBe(t.reason_to_go);
  });
  it("nonevent uses blurb, falling back to reason_to_go", () => {
    expect(blurbSourceFor("nonevent", thing())).toBe(thing().blurb);
    expect(blurbSourceFor("nonevent", thing({ blurb: null }))).toBe(thing().reason_to_go);
  });
});

describe("loadRenderableEdition, ended events at send time (Rebuild Wave 1 task 10)", () => {
  const ed = { id: "ed1", edition_date: "2026-07-09", edition_type: "weekend", status: "approved", subject: "s", preheader: "p", greeting: "g" };
  const pick = (slot: string, position: number, over: Partial<ThingRow>) => ({
    slot, position, thing_id: `${slot}${position}`, override_title: null, override_blurb: null, override_when: null,
    override_neighborhood: null, override_local_note: null, override_image_url: null, cached_image_url: null,
    things: thing(over),
  });
  const picks = [
    pick("hero", 0, { title: "Still ahead", starts_at: "2026-07-11T02:00:00Z" }),
    pick("secondary", 0, { title: "Already over", starts_at: "2026-07-08T18:00:00Z", ends_at: null }),
    pick("secondary", 1, { title: "Evergreen", starts_at: null, happening_tier: 3 }),
  ];
  function fakeDb(): SupabaseClient {
    const chain = (result: unknown) => {
      const q: Record<string, unknown> = {};
      for (const m of ["select", "eq", "order"]) q[m] = () => q;
      q.maybeSingle = async () => result;
      q.then = (resolve: (v: unknown) => void) => resolve(result);
      return q;
    };
    return {
      from: (table: string) => chain(table === "editions" ? { data: ed, error: null } : { data: picks, error: null }),
    } as unknown as SupabaseClient;
  }
  const NOW = Date.parse("2026-07-09T14:00:00Z");

  it("drops a pick that has ended when rendering for a send", async () => {
    const out = await loadRenderableEdition(fakeDb(), "2026-07-09", { siteUrl: "https://x", dropEndedAt: NOW }, true);
    expect(out?.hero?.title).toBe("Still ahead");
    expect(out?.secondaries.map((p) => p.title)).toEqual(["Evergreen"]);
  });

  it("keeps every pick for the permalink (no send instant given)", async () => {
    const out = await loadRenderableEdition(fakeDb(), "2026-07-09", { siteUrl: "https://x" }, true);
    expect(out?.secondaries.map((p) => p.title)).toEqual(["Already over", "Evergreen"]);
  });
});
