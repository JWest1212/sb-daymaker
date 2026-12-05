import { describe, expect, it } from "vitest";
import { HAND_HOLD_REASON, editionState, editionTarget, isHeldByHand, thisWeeksThursday } from "./edition";
import { GATE_D_REASON } from "../edition/draft";

const at = (iso: string) => Date.parse(iso);

describe("which edition the cockpit shows", () => {
  it("knows the Thursday of the weekend in progress", () => {
    expect(thisWeeksThursday(at("2026-12-04T20:00:00Z"))).toBe("2026-12-03"); // Friday
    expect(thisWeeksThursday(at("2026-12-06T20:00:00Z"))).toBe("2026-12-03"); // Sunday
    expect(thisWeeksThursday(at("2026-12-08T20:00:00Z"))).toBeNull(); // Tuesday
  });

  it("shows this week's held edition so it can be released, else the next one", () => {
    const fri = at("2026-12-04T20:00:00Z");
    expect(editionTarget(fri, [{ id: "a", edition_date: "2026-12-03", status: "skipped", skip_reason: HAND_HOLD_REASON }])).toBe("2026-12-03");
    expect(editionTarget(fri, [{ id: "a", edition_date: "2026-12-03", status: "sent", skip_reason: null }])).toBe("2026-12-10");
    expect(editionTarget(fri, [])).toBe("2026-12-10");
  });
});

describe("edition state", () => {
  const row = (status: string, skip_reason: string | null = null) => ({ id: "x", edition_date: "2026-12-10", status, skip_reason });
  it("tells a hand hold from an automatic one", () => {
    expect(editionState(row("skipped", HAND_HOLD_REASON), true)).toBe("hand_held");
    expect(isHeldByHand(row("skipped", HAND_HOLD_REASON))).toBe(true);
    expect(editionState(row("skipped", GATE_D_REASON), true)).toBe("gate_d");
    expect(isHeldByHand(row("skipped", GATE_D_REASON))).toBe(false);
    expect(editionState(row("draft"), true)).toBe("ready");
    expect(editionState(null, false)).toBe("not_built");
    expect(editionState(row("sent"), true)).toBe("sent");
  });
  it("the hand-hold reason is not one the Wednesday draft rebuilds", () => {
    expect(HAND_HOLD_REASON.startsWith("Held:")).toBe(false);
  });
});
