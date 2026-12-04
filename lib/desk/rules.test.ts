import { describe, expect, it } from "vitest";
import { buildDesk, erroringHours, intakeIsStale, needItems, type DeskFacts } from "./rules";

// Rebuild Wave 7 acceptance: the status is never green with the intake 36
// hours stale; a visitor flag is an item with a one-tap Done.

const NOW = Date.parse("2026-12-04T20:00:00Z"); // Fri noon in Santa Barbara
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

function facts(over: Partial<DeskFacts> = {}): DeskFacts {
  return {
    now: NOW,
    intake: {
      lastRunAt: hoursAgo(13),
      stale: false,
      counts: { active: 40, paused: 2, retired: 5, silent: 0 },
      silent: [],
      volume: { night: "2026-12-04", latest: 300, median: 310, collapsed: false } as never,
      workingLatestNight: 33,
    },
    live7: 190,
    errors24h: [],
    errors7d: 0,
    email: { sendingOn: true, webhookReady: true, lastSent: { date: "2026-12-03", sentCount: 40, opened: 18 }, next: { date: "2026-12-10", state: "drafted Wednesday" }, events: [] },
    flags: [],
    guides: { linked: 30, live: 30, closed: [] },
    dismissed: new Set(),
    ...over,
  };
}

describe("status", () => {
  it("is green, All clear, when nothing needs Jim", () => {
    const d = buildDesk(facts());
    expect(d.status.level).toBe("green");
    expect(d.status.headline).toBe("All clear");
    expect(d.items).toHaveLength(0);
    expect(d.lines.map((l) => l.key)).toEqual(["intake", "live", "sources", "email", "site", "guides"]);
  });

  it("is red with the intake stopped 36 hours, even with every other line fine", () => {
    const f = facts();
    f.intake!.lastRunAt = hoursAgo(36.5);
    // The loader's flag says fresh; the clock alone is enough.
    f.intake!.stale = false;
    const d = buildDesk(f);
    expect(intakeIsStale(f)).toBe(true);
    expect(d.status.level).toBe("red");
    expect(d.status.headline).toBe("The nightly intake has not run");
    expect(d.lines.find((l) => l.key === "intake")!.dot).toBe("red");
  });

  it("is not red at 35 hours", () => {
    const f = facts();
    f.intake!.lastRunAt = hoursAgo(35);
    expect(buildDesk(f).status.level).toBe("green");
  });

  it("cannot be dismissed into green while the intake is stale", () => {
    const f = facts({ dismissed: new Set(["intake_stale"]) });
    f.intake!.lastRunAt = hoursAgo(40);
    f.intake!.stale = true;
    const d = buildDesk(f);
    expect(d.status.level).toBe("red");
    expect(d.items[0].key).toBe("intake_stale");
    expect(d.items[0].actions.some((a) => a.op === "dismiss")).toBe(false);
  });

  it("is red when the run log cannot be read", () => {
    const d = buildDesk(facts({ intake: null }));
    expect(d.status.level).toBe("red");
    expect(d.items[0].key).toBe("intake_unread");
  });

  it("is red with no run ever recorded", () => {
    const f = facts();
    f.intake!.lastRunAt = null;
    expect(buildDesk(f).status.level).toBe("red");
  });

  it("is amber with one ordinary item, and says how many", () => {
    const d = buildDesk(facts({ email: { ...facts().email!, events: [{ kind: "held", date: "2026-12-03", detail: "The lead failed." }] } }));
    expect(d.status.level).toBe("amber");
    expect(d.status.headline).toBe("1 thing needs you");
  });
});

describe("Needs you items", () => {
  it("a visitor flag is an item with Fix the time and a one-tap Done", () => {
    const items = needItems(
      facts({
        flags: [{ id: "f1", reason: "wrong_time", reasonLabel: "Wrong time", detail: "It starts at 8", createdAt: hoursAgo(0.01), thingId: "t1", thingTitle: "Jazz at SOhO", guideTitle: null, guideSlug: null }],
      }),
    );
    expect(items).toHaveLength(1);
    expect(items[0].key).toBe("flag@f1");
    expect(items[0].actions).toEqual([
      { label: "Fix the time", kind: "link", href: "/admin/thing/t1" },
      { label: "Done", kind: "post", op: "resolve_flag", arg: "f1" },
    ]);
    expect(items[0].actions.length).toBeLessThanOrEqual(2);
  });

  it("every item has one or two buttons", () => {
    const f = facts({
      flags: [{ id: "f2", reason: "closed", reasonLabel: "Closed now", detail: null, createdAt: hoursAgo(1), thingId: null, thingTitle: null, guideTitle: "Mesa walk", guideSlug: "mesa-walk" }],
      guides: { linked: 30, live: 29, closed: [{ stopId: "s1", guideTitle: "Mesa walk", guideSlug: "mesa-walk", stopLabel: "Stop 3", why: "its listing is no longer live" }] },
      errors24h: Array.from({ length: 7 }, (_, i) => ({ at: new Date(NOW - 20 * 60_000 - i * 60_000).toISOString(), message: "boom" })),
    });
    f.intake!.volume = { night: "2026-12-04", latest: 50, median: 310, collapsed: true } as never;
    for (const it of needItems(f)) {
      expect(it.actions.length).toBeGreaterThanOrEqual(1);
      expect(it.actions.length).toBeLessThanOrEqual(2);
    }
  });

  it("a dismissed item stays closed", () => {
    const f = facts({ dismissed: new Set(["guide_stop@s1"]), guides: { linked: 2, live: 1, closed: [{ stopId: "s1", guideTitle: "G", guideSlug: null, stopLabel: "Stop 1", why: "gone" }] } });
    expect(needItems(f)).toHaveLength(0);
  });

  it("recent site errors are urgent and make the status red", () => {
    const errs = Array.from({ length: 6 }, (_, i) => ({ at: new Date(NOW - 10 * 60_000 - i * 30_000).toISOString(), message: "TypeError" }));
    const d = buildDesk(facts({ errors24h: errs }));
    expect(d.status.level).toBe("red");
    expect(d.lines.find((l) => l.key === "site")!.dot).toBe("red");
  });

  it("only makes items from the C2 list (no subscriber item, no source-silent item)", () => {
    const f = facts();
    f.intake!.counts.silent = 2;
    f.intake!.silent = [{ key: "a", label: "A" }, { key: "b", label: "B" }];
    const d = buildDesk(f);
    expect(d.items).toHaveLength(0);
    expect(d.lines.find((l) => l.key === "sources")!.dot).toBe("amber");
  });
});

describe("erroringHours", () => {
  it("needs more than five errors in one hour", () => {
    // All inside 12:00 to 1:00 PM Pacific.
    const base = NOW + 40 * 60_000;
    const five = Array.from({ length: 5 }, (_, i) => ({ at: new Date(base - i * 60_000).toISOString(), message: "x" }));
    expect(erroringHours(five)).toHaveLength(0);
    const six = [...five, { at: new Date(base - 6 * 60_000).toISOString(), message: "y" }];
    const hot = erroringHours(six);
    expect(hot).toHaveLength(1);
    expect(hot[0].count).toBe(6);
    expect(hot[0].top).toBe("x");
  });
});
