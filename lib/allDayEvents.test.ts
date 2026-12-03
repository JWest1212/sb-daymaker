// Rebuild Wave 2, task 2 (D2). An all-day row (a stated date, no clock time)
// is stored with starts_at at SB midnight and ends_at at 23:59:59 of its last
// day. Its midnight start must never read as "already started": it is listed,
// pickable, saved-as-current and plannable for every day of its range.

import { describe, it, expect } from "vitest";
import { thing } from "./plan/_fixture";
import { withinHorizon, isPickable, pickAutoHero } from "./explore";
import { isPastEvent } from "./savedView";
import { rankCandidates } from "./plan/rankCandidates";
import { violationReason } from "./plan/hardFilter";
import { resolveParams } from "./plan/params";
import { cardMeta, cardFacts, heroTime } from "@/components/explore/derive";
import type { PlanAnswers } from "./plan/types";

// Saturday Dec 12 and Sunday Dec 13, 2026 (PST, -08:00).
const fair = thing({
  id: "fair",
  type: "event",
  happening_tier: 1,
  title: "Holiday Fair",
  address: "Courthouse, 1100 Anacapa St, Santa Barbara, CA",
  starts_at: "2026-12-12T00:00:00-08:00",
  ends_at: "2026-12-13T23:59:59-08:00",
  all_day: true,
});
const market = thing({
  id: "market",
  type: "event",
  happening_tier: 1,
  title: "Craft Market",
  address: "Courthouse, 1100 Anacapa St, Santa Barbara, CA",
  starts_at: "2026-12-12T00:00:00-08:00",
  ends_at: "2026-12-12T23:59:59-08:00",
  all_day: true,
});

const SUN_3PM = new Date("2026-12-13T15:00:00-08:00").getTime();
const SAT_3PM = new Date("2026-12-12T15:00:00-08:00").getTime();
const MON_9AM = new Date("2026-12-14T09:00:00-08:00").getTime();
const THU = new Date("2026-12-10T12:00:00-08:00").getTime();

describe("withinHorizon", () => {
  it("a weekend all-day row is in Sunday's Today, though it began Saturday", () => {
    expect(withinHorizon(fair, "today", SUN_3PM)).toBe(true);
    expect(withinHorizon(fair, "week", SUN_3PM)).toBe(true);
  });
  it("a one-day all-day row is in Today all afternoon and gone the next day", () => {
    expect(withinHorizon(market, "today", SAT_3PM)).toBe(true);
    expect(withinHorizon(market, "today", SUN_3PM)).toBe(false);
  });
  it("is in the coming weekend and in Tomorrow on the eve", () => {
    expect(withinHorizon(fair, "weekend", THU)).toBe(true);
    expect(withinHorizon(market, "tomorrow", new Date("2026-12-11T12:00:00-08:00").getTime())).toBe(true);
  });
  it("is out of every horizon once its last day is over", () => {
    expect(withinHorizon(fair, "today", MON_9AM)).toBe(false);
    expect(withinHorizon(fair, "week", MON_9AM)).toBe(false);
  });
});

describe("the day's pick", () => {
  it("stays pickable all day, not just in the first 30 minutes after midnight", () => {
    expect(isPickable(market, SAT_3PM)).toBe(true);
    expect(isPickable(market, SUN_3PM)).toBe(false);
  });
  it("can be today's pick on the second day of its range", () => {
    expect(pickAutoHero([fair], "2026-12-13", SUN_3PM)?.id).toBe("fair");
  });
});

describe("Saved", () => {
  it("is not 'past' on its own day", () => {
    expect(isPastEvent(market, SAT_3PM)).toBe(false);
    expect(isPastEvent(market, SUN_3PM)).toBe(true);
  });
});

describe("Plan", () => {
  const answers = (over: Partial<PlanAnswers> = {}): PlanAnswers => ({
    dateISO: "2026-12-13", periods: ["afternoon"], who: "friends", vibes: [], zone: null, ...over,
  });
  it("fits any block on any day of its range", () => {
    for (const block of ["morning", "afternoon", "night"] as const) {
      expect(rankCandidates(block, answers({ periods: [block] }), [fair], () => null).map((r) => r.thing.id)).toEqual(["fair"]);
      const params = resolveParams(answers({ periods: [block] }));
      expect(violationReason(fair, { params, block, anchorZone: null })).toBeNull();
    }
    expect(rankCandidates("afternoon", answers({ dateISO: "2026-12-14" }), [fair], () => null)).toEqual([]);
  });
});

describe("card labels", () => {
  it("never show a midnight clock time", () => {
    expect(cardFacts(market)).toContain("All day Sat");
    expect(cardMeta(fair)).toContain("Sat to Sun");
    expect(heroTime(market)).toBe("All day");
    for (const s of [cardMeta(fair), cardMeta(market), heroTime(fair), ...cardFacts(fair)]) {
      expect(s).not.toMatch(/12\s?AM/);
    }
  });
});
