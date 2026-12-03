import { describe, expect, it } from "vitest";
import type { FeedItem } from "./feed";
import { countOf, daysView, headline, isLive, todayView, type Row } from "./view";
import { cardFactsLine, descriptionAddsSomething, withoutTitleEcho } from "./cardFacts";
import { clock12, regularToday, regularWhen, sbWallToMs } from "./regular";
import { previousVisit } from "./lastVisit";
import { artFor, lightingFor, subjectFor } from "@/lib/art/pick";

// Wed Dec 2, 2026, Santa Barbara (PST, UTC-8).
const at = (hhmm: string, day = "2026-12-02") => sbWallToMs(day, hhmm)!;

let n = 0;
function item(o: Partial<FeedItem>): FeedItem {
  n += 1;
  return {
    id: `id-${n}`,
    href: `/thing/x-${n}`,
    title: `Thing ${n}`,
    when: "Wed 7 PM",
    clock: "7 PM",
    venue: null,
    venueHref: null,
    where: "Downtown",
    line: "",
    pic: "band-1-night",
    start: null,
    end: null,
    allDay: false,
    day: "2026-12-02",
    cats: [],
    area: null,
    added: null,
    ...o,
  };
}
const listed = (rows: Row[]) => rows.reduce((k, r) => k + (r.kind === "card" ? 1 : r.items.length), 0);
const opts = (nowMs: number, lastVisit: number | null = null) => ({ nowMs, filter: { area: null, cat: null }, lastVisit });

describe("todayView", () => {
  const items = [
    item({ start: at("10:00"), end: at("11:00") }), // over
    item({ start: at("16:00") }), // began at 4, no end: earlier today by 8
    item({ start: at("19:30"), end: at("21:00") }), // live at 8
    item({ start: at("21:00") }), // ahead
    item({ start: at("21:30"), cats: ["live-music"], area: "funk_zone" }),
    item({ regular: true, day: null, start: null, when: "Every Wednesday · 6 PM" }),
  ];

  it("titles the tab Tonight after 3 PM, with live first and the begun ones folded", () => {
    const v = todayView(items, opts(at("20:00")));
    expect(v.title).toBe("Tonight");
    expect(v.sections[0].heading).toBe("Happening now");
    expect(v.sections[0].rows).toHaveLength(1);
    expect(listed(v.earlier)).toBe(1);
  });

  it("counts exactly the cards it lists, and the heading says the same number", () => {
    const v = todayView(items, opts(at("20:00")));
    const shown = v.sections.reduce((k, s) => k + listed(s.rows), 0);
    expect(v.count).toBe(shown);
    expect(v.count).toBe(4);
    expect(headline(v.title, v.count)).toBe("Tonight · 4 things happening");
    expect(headline("Today", 1)).toBe("Today · 1 thing happening");
  });

  it("is Today before 3 PM, with nothing folded", () => {
    const v = todayView(items, opts(at("10:30")));
    expect(v.title).toBe("Today");
    expect(v.earlier).toHaveLength(0);
  });

  it("filters by area and category and counts what is left", () => {
    const v = todayView(items, { nowMs: at("20:00"), filter: { area: "funk_zone", cat: "live-music" }, lastVisit: null });
    expect(v.count).toBe(1);
  });

  it("groups what is new since the last visit without counting it twice", () => {
    const fresh = items.map((i, k) => ({ ...i, added: k === 3 ? at("12:00") : at("08:00", "2026-11-20") }));
    const v = todayView(fresh, opts(at("20:00"), at("09:00", "2026-12-01")));
    expect(v.sections.some((s) => s.key === "new")).toBe(true);
    expect(v.fresh.has(fresh[3].id)).toBe(true);
    expect(v.count).toBe(4);
  });
});

describe("daysView", () => {
  it("lists one section per day in order, then the regulars, and counts them", () => {
    const list = [
      item({ day: "2026-12-05", start: at("19:00", "2026-12-05") }),
      item({ day: "2026-12-04", start: at("19:00", "2026-12-04") }),
      item({ day: "2026-12-04", start: at("21:00", "2026-12-04") }),
      item({ regular: true, day: null }),
    ];
    const v = daysView(list, "This weekend", "2026-12-04", opts(at("20:00")));
    expect(v.sections.map((s) => s.key)).toEqual(["2026-12-04", "2026-12-05", "regulars"]);
    expect(v.sections[0].heading).toBe("Friday, Dec 4");
    expect(v.count).toBe(4);
    expect(countOf(v)).toBe(4);
  });
});

describe("isLive", () => {
  it("is live between start and end, or for 90 minutes when no end is given", () => {
    const withEnd = item({ start: at("19:00"), end: at("22:00") });
    expect(isLive(withEnd, at("21:30"))).toBe(true);
    expect(isLive(withEnd, at("22:30"))).toBe(false);
    const noEnd = item({ start: at("19:00") });
    expect(isLive(noEnd, at("20:00"))).toBe(true);
    expect(isLive(noEnd, at("21:00"))).toBe(false);
    expect(isLive(item({ start: at("19:00"), allDay: true }), at("20:00"))).toBe(false);
  });
});

describe("card facts (X8)", () => {
  const base = { free: null, price_note: null, price_band: null, is_21_plus: false };
  it("never shows a description that is the title again", () => {
    expect(descriptionAddsSomething("Jazz Night", "Jazz Night", null)).toBe(false);
    expect(cardFactsLine({ ...base, title: "Jazz Night", blurb: "Jazz night!" }, null)).toBe("");
  });
  it("drops an opening sentence that only restates the title", () => {
    expect(withoutTitleEcho("Ensemble Theatre Company presents RENT. A rock musical about artists in New York.", "Ensemble Theatre Company Presents RENT", null)).toBe(
      "A rock musical about artists in New York.",
    );
  });
  it("falls back to price and age limit, and never says Check site", () => {
    expect(cardFactsLine({ ...base, title: "Show", blurb: null, price_note: "$25", is_21_plus: true }, null)).toBe("$25 · 21+");
    expect(cardFactsLine({ ...base, title: "Show", blurb: null, free: true }, null)).toBe("Free");
    expect(cardFactsLine({ ...base, title: "Show", blurb: null }, null)).toBe("");
  });
});

describe("weekly regulars", () => {
  const rec = (day: number, start: string | null, end: string | null = null, extra: Record<string, unknown> = {}) => ({
    category: "x", day_of_week: day, start_time: start, end_time: end, label: null, frequency: "weekly", cadence: null, nth_dow: null, last_confirmed: null, ...extra,
  });
  it("reads plainly", () => {
    expect(regularWhen({ type: "event", recurring: [rec(3, "18:35:00")], happyHours: [] })).toBe("Every Wednesday · 6:35 PM");
    expect(regularWhen({ type: "event", recurring: [1, 2, 3, 4, 5].map((d) => rec(d, "16:00", "18:00")), happyHours: [] })).toBe("Weekdays · 4 PM to 6 PM");
    expect(regularWhen({ type: "event", recurring: [rec(4, "17:00", null, { frequency: "monthly", nth_dow: 1 })], happyHours: [] })).toBe("First Thursday of the month · 5 PM");
    expect(regularWhen({ type: "event", recurring: [], happyHours: [] })).toBe("");
    expect(clock12("12:00")).toBe("12 PM");
  });
  it("carries tonight's times on its own day only", () => {
    const t = { type: "event" as const, recurring: [rec(3, "18:35:00", "20:00:00")], happyHours: [] };
    expect(regularToday(t, at("12:00"))).toEqual({ start: at("18:35"), end: at("20:00") });
    expect(regularToday(t, at("12:00", "2026-12-03"))).toBeNull();
  });
});

describe("sbWallToMs", () => {
  it("reads Santa Barbara wall time in winter and summer", () => {
    expect(new Date(sbWallToMs("2026-12-02", "19:00")!).toISOString()).toBe("2026-12-03T03:00:00.000Z");
    expect(new Date(sbWallToMs("2026-07-04", "19:00")!).toISOString()).toBe("2026-07-05T02:00:00.000Z");
  });
});

describe("previousVisit (X11)", () => {
  const store = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it("is null on a first visit, then the start of the visit before", () => {
    const local = store();
    expect(previousVisit(local, store(), 1000)).toBeNull();
    const session = store();
    expect(previousVisit(local, session, 5000)).toBe(1000);
    // Later pages of the same visit keep the same answer.
    expect(previousVisit(local, session, 9000)).toBe(1000);
  });
});

describe("art pick", () => {
  const ev = (title: string, extra: Record<string, unknown> = {}) => ({ id: "abc", title, ...extra });
  it("reads the subject from the title first", () => {
    expect(subjectFor(ev("Paint & Sip with CareyPaints"))).toBe("workshop");
    expect(subjectFor(ev("Christmas Comedy Show"))).toBe("comedy");
    expect(subjectFor(ev("State Street Ballet - The Nutcracker"))).toBe("dance");
    expect(subjectFor(ev("Helene Grimaud - Santa Barbara", { happening_category: "live_music" }))).toBe("band");
    expect(subjectFor(ev("Live Music: Teresa Russell / Food Truck: TBD!"))).toBe("band");
  });
  it("falls back to the category, the activity, then the area", () => {
    expect(subjectFor(ev("Dusky", { happening_category: "live_music" }))).toBe("band");
    expect(subjectFor(ev("Homespun", { activities: ["arts-galleries"] }))).toBe("gallery");
    expect(subjectFor(ev("Something", { area: "funk_zone" }))).toBe("area-funk_zone");
  });
  it("lights by start: night from an hour before sunset", () => {
    expect(lightingFor("2026-12-03T04:00:00Z")).toBe("night"); // 8 PM
    expect(lightingFor("2026-12-02T20:00:00Z")).toBe("day"); // noon
    expect(lightingFor("2026-12-03T00:30:00Z")).toBe("night"); // 4:30 PM, sunset about 4:50
    expect(lightingFor(null)).toBe("day");
  });
  it("always names a file in the set", () => {
    expect(artFor(ev("Rock show", { starts_at: "2026-12-03T04:00:00Z" }))).toMatch(/^band-[1-5]-night$/);
  });
});

describe("art pick from the description", () => {
  it("reads a performance from the first sentence when the title is only a name", () => {
    expect(subjectFor({ id: "x", title: "Hilary Hahn - Santa Barbara", happening_category: "arts", blurb: "Hilary Hahn, violin virtuoso, evening performance." })).toBe("classical");
  });
  it("never lets a later sentence decide", () => {
    expect(subjectFor({ id: "x", title: "Open House", blurb: "Tour the grounds. Jazz on the patio." })).not.toBe("jazz");
  });
});
