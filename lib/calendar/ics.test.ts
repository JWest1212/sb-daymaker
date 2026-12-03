import { describe, expect, it } from "vitest";
import { buildIcs, foldLine, icsFileName, icsText } from "./ics";

const base = {
  id: "11111111-2222-3333-4444-555555555555",
  title: "Jazz Night, with friends; live",
  starts_at: "2026-12-05T04:00:00Z", // Fri Dec 4, 8 PM in Santa Barbara
  ends_at: "2026-12-05T06:30:00Z",
  all_day: false,
  location: "SOhO Restaurant & Music Club, 1221 State St, Santa Barbara, CA 93101",
  description: "Two sets.\nBring a friend.",
  url: "https://sbdaymaker.com/thing/jazz-night",
};
const NOW = Date.parse("2026-12-03T12:00:00Z");
const lines = (s: string) => s.replace(/\r\n /g, "").split("\r\n");

describe("buildIcs (X14)", () => {
  it("writes one standard event with UTC times and CRLF lines", () => {
    const ics = buildIcs(base, NOW)!;
    expect(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n")).toBe(true);
    expect(ics.endsWith("END:VEVENT\r\nEND:VCALENDAR\r\n")).toBe(true);
    const l = lines(ics);
    expect(l).toContain("DTSTART:20261205T040000Z");
    expect(l).toContain("DTEND:20261205T063000Z");
    expect(l).toContain("DTSTAMP:20261203T120000Z");
    expect(l).toContain(`UID:${base.id}@sbdaymaker.com`);
    expect(l).toContain("SUMMARY:Jazz Night\\, with friends\\; live");
    expect(l).toContain("URL:https://sbdaymaker.com/thing/jazz-night");
  });
  it("gives an event with no stated end two hours", () => {
    const l = lines(buildIcs({ ...base, ends_at: null }, NOW)!);
    expect(l).toContain("DTEND:20261205T060000Z");
  });
  it("writes an all-day run as dates, ending the day after the last day", () => {
    const l = lines(buildIcs({ ...base, all_day: true, starts_at: "2026-12-12T08:00:00Z", ends_at: "2026-12-14T07:59:00Z" }, NOW)!);
    expect(l).toContain("DTSTART;VALUE=DATE:20261212");
    expect(l).toContain("DTEND;VALUE=DATE:20261214");
  });
  it("has nothing to give without a date", () => {
    expect(buildIcs({ ...base, starts_at: null }, NOW)).toBeNull();
  });
  it("folds long lines at 75 octets", () => {
    const ics = buildIcs({ ...base, description: "x".repeat(300) }, NOW)!;
    for (const raw of ics.split("\r\n")) expect(new TextEncoder().encode(raw).length).toBeLessThanOrEqual(75);
    expect(foldLine("a".repeat(80))).toBe(`${"a".repeat(75)}\r\n ${"a".repeat(5)}`);
  });
});

describe("helpers", () => {
  it("escapes text values", () => {
    expect(icsText("a,b;c\\d\ne")).toBe("a\\,b\\;c\\\\d\\ne");
  });
  it("names the file from the slug", () => {
    expect(icsFileName("ensemble-theatre-company-presents-rent")).toBe("ensemble-theatre-company-presents-rent.ics");
    expect(icsFileName(null)).toBe("event.ics");
  });
});
