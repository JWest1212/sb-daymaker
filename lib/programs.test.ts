import { describe, it, expect } from "vitest";
import { collapsePrograms, isLibraryOrClassProgram, isProgramSource, programsLabel } from "./programs";

const LIB = "https://calendar.library.santabarbaraca.gov/event/123";
const CITY = "https://calendar.santabarbaraca.gov/event/456";
const ARTS = "https://calendar.google.com/calendar/embed?src=carpinteria";

describe("isProgramSource (D8 library and city share)", () => {
  it("counts library and city calendars, by URL or by source key", () => {
    expect(isProgramSource(LIB)).toBe(true);
    expect(isProgramSource(CITY)).toBe(true);
    expect(isProgramSource("https://www.cityofgoleta.org/events")).toBe(true);
    expect(isProgramSource("libraries")).toBe(true);
    expect(isProgramSource("citysb")).toBe(true);
  });

  it("does not count venues, Visit Santa Barbara or a missing source", () => {
    expect(isProgramSource("https://tickets.sohosb.com/e/1")).toBe(false);
    expect(isProgramSource("https://santabarbaraca.com/events/")).toBe(false);
    expect(isProgramSource(null)).toBe(false);
  });
});

describe("isLibraryOrClassProgram", () => {
  it("folds everything from a library, whatever the title", () => {
    expect(isLibraryOrClassProgram({ title: "Family Movie Night at Eastside Library", source: LIB })).toBe(true);
    expect(isLibraryOrClassProgram({ title: "Library on the Go", source: LIB })).toBe(true);
  });

  it("folds a city calendar's clubs and drop-in programs", () => {
    for (const title of ["Scrabble Club", "Chess Club | Louise Lowry Davis Center", "Mahjong Open Play", "Volunteer Gardening | Alice Keck Park Memorial Garden", "Food Distribution | Westside Neighborhood Center", "Adapted Recreation's Bowling League", "Tea Dance | Carrillo Recreation Center"]) {
      expect(isLibraryOrClassProgram({ title, source: CITY })).toBe(true);
    }
  });

  it("keeps a city calendar's real events as ordinary rows", () => {
    for (const title of ["Santa Barbara Arts & Crafts Show | Cabrillo Boulevard", "68th Annual Downtown Holiday Parade", "Comedy Night at Carrillo Recreation Center", "Pianos on State at Santa Barbara Airport"]) {
      expect(isLibraryOrClassProgram({ title, source: CITY })).toBe(false);
    }
  });

  it("folds a class or workshop from any source", () => {
    expect(isLibraryOrClassProgram({ title: "Heart of Gold - Patchmaking Workshop", source: ARTS })).toBe(true);
    expect(isLibraryOrClassProgram({ title: "Ard Handmade Journal Class 2-5PM", source: ARTS })).toBe(true);
    expect(isLibraryOrClassProgram({ title: "Sensory Friendly Storytime" })).toBe(true);
  });

  it("does not fold a master class, a club night at a venue, or a concert", () => {
    expect(isLibraryOrClassProgram({ title: "Cello Master Class with the Fellows", source: "https://musicacademy.org/x" })).toBe(false);
    expect(isLibraryOrClassProgram({ title: "Masterclass Series: Brass", source: "https://musicacademy.org/x" })).toBe(false);
    expect(isLibraryOrClassProgram({ title: "Comedy Club Late Show", source: "https://sbcomedyclub.com/x" })).toBe(false);
    expect(isLibraryOrClassProgram({ title: "Jazz at the Lobero", source: "https://www.lobero.org/x" })).toBe(false);
  });
});

describe("programsLabel", () => {
  it("counts in words the visitor reads", () => {
    expect(programsLabel(12)).toBe("12 library and class programs");
    expect(programsLabel(1)).toBe("1 library and class program");
  });
});

describe("collapsePrograms", () => {
  type Row = { id: string; day: string | null; is_program?: boolean };
  const dayOf = (r: Row) => r.day;
  const ids = (rows: ReturnType<typeof collapsePrograms<Row>>) =>
    rows.map((r) => (r.kind === "thing" ? r.thing.id : `P(${r.dayKey}:${r.items.map((i) => i.id).join(",")})`));

  it("folds a day's programs into one row, placed where the first one was", () => {
    const rows: Row[] = [
      { id: "show", day: "2026-12-05" },
      { id: "story", day: "2026-12-05", is_program: true },
      { id: "gig", day: "2026-12-05" },
      { id: "chess", day: "2026-12-05", is_program: true },
    ];
    expect(ids(collapsePrograms(rows, dayOf))).toEqual(["show", "P(2026-12-05:story,chess)", "gig"]);
  });

  it("keeps a lone program as its own row", () => {
    const rows: Row[] = [
      { id: "story", day: "2026-12-05", is_program: true },
      { id: "chess", day: "2026-12-06", is_program: true },
    ];
    expect(ids(collapsePrograms(rows, dayOf))).toEqual(["story", "chess"]);
  });

  it("groups per day, never across days, and never folds an undated row", () => {
    const rows: Row[] = [
      { id: "a1", day: "2026-12-05", is_program: true },
      { id: "b1", day: "2026-12-06", is_program: true },
      { id: "a2", day: "2026-12-05", is_program: true },
      { id: "b2", day: "2026-12-06", is_program: true },
      { id: "u1", day: null, is_program: true },
      { id: "u2", day: null, is_program: true },
    ];
    expect(ids(collapsePrograms(rows, dayOf))).toEqual([
      "P(2026-12-05:a1,a2)",
      "P(2026-12-06:b1,b2)",
      "u1",
      "u2",
    ]);
  });
});
