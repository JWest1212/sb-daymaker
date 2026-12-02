import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@vercel/analytics", () => ({ track: vi.fn() }));

import {
  VISITS_KEY,
  VISIT_SESSION_KEY,
  daysBetween,
  localDateString,
  parseVisitRecord,
  recordVisit,
  visitInfoFrom,
} from "./analytics";

/** In-memory Storage. `fail` makes reads, writes or both throw. */
class MemStorage {
  data = new Map<string, string>();
  constructor(public fail: "none" | "read" | "write" = "none") {}
  getItem(k: string): string | null {
    if (this.fail === "read") throw new Error("SecurityError");
    return this.data.has(k) ? (this.data.get(k) as string) : null;
  }
  setItem(k: string, v: string): void {
    if (this.fail === "write") throw new Error("QuotaExceededError");
    this.data.set(k, v);
  }
}

/** Local noon on the given day, so the local date is that day in any time zone. */
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12, 0, 0);

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("dates", () => {
  it("formats the device's local date as YYYY-MM-DD", () => {
    expect(localDateString(at(2026, 3, 7))).toBe("2026-03-07");
  });
  it("counts whole calendar days, across month ends and DST, never negative", () => {
    expect(daysBetween("2026-12-01", "2026-12-02")).toBe(1);
    expect(daysBetween("2026-02-28", "2026-03-01")).toBe(1);
    expect(daysBetween("2026-03-07", "2026-03-09")).toBe(2); // US DST starts Mar 8
    expect(daysBetween("2025-12-31", "2026-01-30")).toBe(30);
    expect(daysBetween("2026-12-02", "2026-12-02")).toBe(0);
    expect(daysBetween("2026-12-05", "2026-12-02")).toBe(0);
  });
});

describe("recordVisit", () => {
  it("counts a new session once, not every page in it", () => {
    const local = new MemStorage();
    const session = new MemStorage();

    const first = recordVisit(local, session, at(2026, 12, 1));
    expect(first).toEqual({ visitNumber: 1, lastVisitDate: "2026-12-01", previousVisitDate: null });
    expect(visitInfoFrom(first!)).toEqual({ visitNumber: 1, daysSinceLastVisit: 0, previousVisitDate: null });

    // Another page load in the same session, even a day later, is the same visit.
    expect(recordVisit(local, session, at(2026, 12, 2))).toEqual(first);
    expect(session.data.get(VISIT_SESSION_KEY)).toBe("1");
  });

  it("numbers later sessions and measures days since the previous visit", () => {
    const local = new MemStorage();
    recordVisit(local, new MemStorage(), at(2026, 12, 1));

    const second = recordVisit(local, new MemStorage(), at(2026, 12, 4));
    expect(second).toEqual({ visitNumber: 2, lastVisitDate: "2026-12-04", previousVisitDate: "2026-12-01" });
    expect(visitInfoFrom(second!).daysSinceLastVisit).toBe(3);

    const third = recordVisit(local, new MemStorage(), at(2026, 12, 4));
    expect(third).toEqual({ visitNumber: 3, lastVisitDate: "2026-12-04", previousVisitDate: "2026-12-04" });
    expect(visitInfoFrom(third!).daysSinceLastVisit).toBe(0);

    expect(JSON.parse(local.data.get(VISITS_KEY)!)).toEqual(third);
  });

  it("starts over at 1 when the stored record is unreadable", () => {
    const local = new MemStorage();
    local.data.set(VISITS_KEY, "{not json");
    expect(recordVisit(local, new MemStorage(), at(2026, 12, 2))?.visitNumber).toBe(1);
    local.data.set(VISITS_KEY, JSON.stringify({ visitNumber: -3, lastVisitDate: "yesterday" }));
    expect(recordVisit(local, new MemStorage(), at(2026, 12, 2))?.visitNumber).toBe(1);
  });

  it("counts again if the record vanished mid-session", () => {
    const local = new MemStorage();
    const session = new MemStorage();
    recordVisit(local, session, at(2026, 12, 1));
    local.data.clear();
    expect(recordVisit(local, session, at(2026, 12, 1))?.visitNumber).toBe(1);
  });

  it("gives nothing when storage is blocked, and never half-writes", () => {
    expect(recordVisit(new MemStorage("read"), new MemStorage(), at(2026, 12, 2))).toBeNull();
    expect(recordVisit(new MemStorage(), new MemStorage("read"), at(2026, 12, 2))).toBeNull();
    expect(recordVisit(new MemStorage("write"), new MemStorage(), at(2026, 12, 2))).toBeNull();

    const local = new MemStorage();
    expect(recordVisit(local, new MemStorage("write"), at(2026, 12, 2))).toBeNull();
    expect(local.data.size).toBe(0);
  });

  it("parses only well-formed records", () => {
    expect(parseVisitRecord(null)).toBeNull();
    expect(parseVisitRecord("null")).toBeNull();
    expect(parseVisitRecord(JSON.stringify({ visitNumber: 2, lastVisitDate: "2026-12-02" }))).toEqual({
      visitNumber: 2,
      lastVisitDate: "2026-12-02",
      previousVisitDate: null,
    });
    expect(parseVisitRecord(JSON.stringify({ visitNumber: 2.5, lastVisitDate: "2026-12-02" }))).toBeNull();
  });
});

describe("trackEvent with visit props", () => {
  it("adds visit props after the event's own props, within the property limit", async () => {
    const local = new MemStorage();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(at(2026, 12, 4));
    local.data.set(VISITS_KEY, JSON.stringify({ visitNumber: 4, lastVisitDate: "2026-12-02", previousVisitDate: null }));
    vi.stubGlobal("window", { localStorage: local, sessionStorage: new MemStorage() });
    vi.resetModules();
    const { track } = await import("@vercel/analytics");
    const mod = await import("./analytics");

    // Loading the module in a browser counts the visit before any event fires.
    expect(JSON.parse(local.data.get(VISITS_KEY)!).visitNumber).toBe(5);

    mod.trackEvent("save_add", { thingId: "abc" });
    expect(track).toHaveBeenLastCalledWith("save_add", { thingId: "abc", visit_number: 5 });
    expect(Object.keys(vi.mocked(track).mock.lastCall![1]!)).toEqual(["thingId", "visit_number"]);

    // An event that already uses both slots is sent exactly as before.
    mod.trackEvent("plan_built", { stops: 3, notes: 0 });
    expect(track).toHaveBeenLastCalledWith("plan_built", { stops: 3, notes: 0 });
    // With a higher limit (Web Analytics Plus) both visit numbers ride along.
    expect(mod.withVisitProps({ stops: 3, notes: 0 }, { visit_number: 5, days_since_last_visit: 2 }, 8))
      .toEqual({ stops: 3, notes: 0, visit_number: 5, days_since_last_visit: 2 });
    expect(mod.getVisitInfo()?.visitNumber).toBe(5);
  });

  it("sends the event's own props only when storage is blocked", async () => {
    vi.stubGlobal("window", { localStorage: new MemStorage("read"), sessionStorage: new MemStorage("read") });
    vi.resetModules();
    const { track } = await import("@vercel/analytics");
    const mod = await import("./analytics");
    mod.trackEvent("save_been", { thingId: "abc" });
    expect(track).toHaveBeenLastCalledWith("save_been", { thingId: "abc" });
    expect(mod.getVisitInfo()).toBeNull();
  });

  it("sends the event's own props only on the server", async () => {
    vi.resetModules();
    const { track } = await import("@vercel/analytics");
    const mod = await import("./analytics");
    mod.trackEvent("subscribe_submit", { status: "pending" });
    expect(track).toHaveBeenLastCalledWith("subscribe_submit", { status: "pending" });
    expect(mod.getVisitInfo()).toBeNull();
  });
});
