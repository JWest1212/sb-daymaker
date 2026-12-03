import { describe, it, expect } from "vitest";
import {
  allDayCardWhen,
  allDayDateBounds,
  allDayLabel,
  cardWhen,
  clockOrAllDay,
  coversSbDay,
  detailWhen,
} from "./eventTime";

// Rebuild Wave 2, task 2 (D2). Contract for an all-day row: starts_at is SB
// midnight of the first day, ends_at is 23:59:59 SB of the last day.
// December is PST (-08:00).
const startOf = (ymd: string) => `${ymd}T00:00:00-08:00`;
const endOf = (ymd: string) => `${ymd}T23:59:59-08:00`;
const NOW = new Date("2026-12-03T20:00:00Z");

describe("all-day labels never show a clock time", () => {
  it("a single day says All day", () => {
    expect(allDayLabel(startOf("2026-12-12"), endOf("2026-12-12"))).toBe("All day");
    expect(allDayLabel(startOf("2026-12-12"), null)).toBe("All day");
    expect(allDayCardWhen(startOf("2026-12-12"), endOf("2026-12-12"))).toBe("All day Sat");
  });
  it("a weekend says Sat to Sun", () => {
    expect(allDayLabel(startOf("2026-12-12"), endOf("2026-12-13"))).toBe("Sat to Sun");
    expect(allDayCardWhen(startOf("2026-12-12"), endOf("2026-12-13"))).toBe("Sat to Sun");
  });
  it("a range longer than a week uses dates", () => {
    expect(allDayLabel(startOf("2026-12-12"), endOf("2027-01-04"))).toBe("Dec 12 to Jan 4");
  });
  it("an end before the start reads as one day", () => {
    expect(allDayLabel(startOf("2026-12-12"), endOf("2026-12-10"))).toBe("All day");
  });
  it("no label contains 12 AM", () => {
    const t = { starts_at: startOf("2026-12-12"), ends_at: endOf("2026-12-12"), all_day: true };
    for (const s of [cardWhen(t), clockOrAllDay(t), detailWhen(t, NOW)]) expect(s).not.toMatch(/12\s?AM/);
  });
});

describe("cardWhen and detailWhen", () => {
  const timed = { starts_at: "2026-12-12T20:30:00-08:00", ends_at: null, all_day: false };
  it("timed rows are unchanged", () => {
    expect(cardWhen(timed)).toBe("Sat 8:30 PM");
    expect(clockOrAllDay(timed)).toBe("8:30 PM");
    expect(detailWhen(timed, NOW)).toBe("Saturday, Dec 12, 8:30 PM");
  });
  it("a row without the column renders as timed", () => {
    expect(cardWhen({ starts_at: timed.starts_at, ends_at: null })).toBe("Sat 8:30 PM");
  });
  it("Saturday, December 12 with no time reads All day on the detail page", () => {
    const t = { starts_at: startOf("2026-12-12"), ends_at: endOf("2026-12-12"), all_day: true };
    expect(detailWhen(t, NOW)).toBe("Saturday, Dec 12, All day");
  });
  it("a two-day all-day row on the detail page names both days", () => {
    const t = { starts_at: startOf("2026-12-12"), ends_at: endOf("2026-12-13"), all_day: true };
    expect(detailWhen(t, NOW)).toBe("Saturday, Dec 12 to Sunday, Dec 13");
  });
  it("adds the year when the first day is not in the current month", () => {
    const t = { starts_at: startOf("2027-01-09"), ends_at: endOf("2027-01-09"), all_day: true };
    expect(detailWhen(t, NOW)).toBe("Saturday, Jan 9, 2027, All day");
  });
  it("empty with no start", () => {
    expect(cardWhen({ starts_at: null, ends_at: null, all_day: true })).toBe("");
    expect(detailWhen({ starts_at: null, ends_at: null, all_day: true }, NOW)).toBe("");
  });
});

describe("coversSbDay", () => {
  const weekend = { starts_at: startOf("2026-12-12"), ends_at: endOf("2026-12-13"), all_day: true };
  it("an all-day range covers every one of its days", () => {
    expect(coversSbDay(weekend, "2026-12-11")).toBe(false);
    expect(coversSbDay(weekend, "2026-12-12")).toBe(true);
    expect(coversSbDay(weekend, "2026-12-13")).toBe(true);
    expect(coversSbDay(weekend, "2026-12-14")).toBe(false);
  });
  it("a timed row covers only its start day", () => {
    const t = { starts_at: "2026-12-12T20:00:00-08:00", ends_at: "2026-12-13T01:00:00-08:00", all_day: false };
    expect(coversSbDay(t, "2026-12-12")).toBe(true);
    expect(coversSbDay(t, "2026-12-13")).toBe(false);
  });
});

describe("allDayDateBounds", () => {
  it("date-only bounds for all-day rows, null for timed rows", () => {
    expect(allDayDateBounds({ starts_at: startOf("2026-12-12"), ends_at: endOf("2026-12-13"), all_day: true }))
      .toEqual({ start: "2026-12-12", end: "2026-12-13" });
    expect(allDayDateBounds({ starts_at: "2026-12-12T20:00:00-08:00", ends_at: null, all_day: false })).toBeNull();
  });
});
