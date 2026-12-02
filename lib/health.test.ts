import { describe, expect, it } from "vitest";
import {
  intakeLevel, isStale, lastSuccessfulRunAt, silentSources, volumeByNight, volumeCheck, type RunLite,
} from "./health";

// 15:00 UTC is 07:00 or 08:00 Pacific, safely inside one Pacific calendar day.
const at = (day: string) => `${day}T15:00:00.000Z`;

function run(source: string, day: string, fetched: number, opts: Partial<RunLite> = {}): RunLite {
  return { source, started_at: at(day), finished_at: at(day), fetched, qualified: fetched, ok: true, ...opts };
}

function days(n: number, from = "2026-11-01"): string[] {
  const start = Date.parse(`${from}T00:00:00Z`);
  return Array.from({ length: n }, (_, i) => new Date(start + i * 86_400_000).toISOString().slice(0, 10));
}

describe("staleness", () => {
  const now = new Date("2026-12-02T20:00:00Z");
  it("is not stale 35 hours after the last success", () => {
    expect(isStale("2026-12-01T09:00:00Z", now)).toBe(false);
  });
  it("is stale 37 hours after the last success", () => {
    expect(isStale("2026-12-01T07:00:00Z", now)).toBe(true);
  });
  it("is stale when there has never been a run", () => {
    expect(isStale(null, now)).toBe(true);
  });
  it("is never green when stale, even with healthy sources", () => {
    expect(intakeLevel({ lastRunAt: "2026-11-20T07:00:00Z", silent: 0, collapsed: false, now })).toBe("red");
    expect(intakeLevel({ lastRunAt: "2026-12-02T07:30:00Z", silent: 0, collapsed: false, now })).toBe("green");
    expect(intakeLevel({ lastRunAt: "2026-12-02T07:30:00Z", silent: 1, collapsed: false, now })).toBe("amber");
  });
  it("ignores failed runs when finding the last success", () => {
    const runs = [run("a", "2026-12-01", 3), run("a", "2026-12-02", 0, { ok: false })];
    expect(lastSuccessfulRunAt(runs)).toBe(at("2026-12-01"));
  });
});

describe("silent sources", () => {
  it("flags a source that normally yields and fetched nothing three nights running", () => {
    const nights = days(10);
    const runs = nights.map((d, i) => run("soho", d, i < 7 ? 30 : 0));
    expect(silentSources(runs, ["soho"])).toEqual(["soho"]);
  });

  it("counts an errored night as empty", () => {
    const nights = days(10);
    const runs = nights.map((d, i) => (i < 7 ? run("soho", d, 30) : run("soho", d, 0, { ok: false })));
    expect(silentSources(runs, ["soho"])).toEqual(["soho"]);
  });

  it("does not flag two empty nights", () => {
    const nights = days(10);
    const runs = nights.map((d, i) => run("soho", d, i < 8 ? 30 : 0));
    expect(silentSources(runs, ["soho"])).toEqual([]);
  });

  it("does not flag a source that never yields", () => {
    const runs = days(10).map((d) => run("granada", d, 0));
    expect(silentSources(runs, ["granada"])).toEqual([]);
  });

  it("counts nights, not runs: a second empty run the same night is still one night", () => {
    const nights = days(9);
    const runs = nights.map((d, i) => run("soho", d, i < 7 ? 30 : 0));
    // Night 8 has two empty runs; only two empty NIGHTS in total.
    runs.push(run("soho", nights[8], 0, { started_at: `${nights[8]}T18:00:00.000Z` }));
    expect(silentSources(runs, ["soho"])).toEqual([]);
  });

  it("a good run later the same night rescues the night", () => {
    const nights = days(10);
    const runs = nights.map((d, i) => run("soho", d, i < 7 ? 30 : 0));
    runs.push(run("soho", nights[9], 12, { started_at: `${nights[9]}T19:00:00.000Z` }));
    expect(silentSources(runs, ["soho"])).toEqual([]);
  });

  it("only considers the active keys it is given", () => {
    const nights = days(10);
    const runs = nights.map((d, i) => run("old", d, i < 7 ? 30 : 0));
    expect(silentSources(runs, [])).toEqual([]);
  });
});

describe("volume", () => {
  it("sums the best run per source per night", () => {
    const runs = [run("a", "2026-12-01", 10), run("a", "2026-12-01", 12), run("b", "2026-12-01", 5)];
    expect(volumeByNight(runs)).toEqual([{ night: "2026-12-01", total: 17 }]);
  });

  it("flags a night under half the 14-night median", () => {
    const nights = days(15);
    const runs = nights.map((d, i) => run("a", d, i < 14 ? 100 : 40));
    expect(volumeCheck(runs)).toMatchObject({ latest: 40, median: 100, collapsed: true });
  });

  it("does not flag a night at half or more", () => {
    const nights = days(15);
    const runs = nights.map((d, i) => run("a", d, i < 14 ? 100 : 50));
    expect(volumeCheck(runs).collapsed).toBe(false);
  });

  it("needs three earlier nights before it judges", () => {
    const runs = [run("a", "2026-12-01", 100), run("a", "2026-12-02", 1)];
    expect(volumeCheck(runs).collapsed).toBe(false);
  });
});
