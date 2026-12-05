import { describe, expect, it } from "vitest";
import type { Thing } from "@/lib/things";
import { buildVenueIndex } from "@/lib/venueResolve";
import { sbWallToMs } from "@/lib/home/regular";
import { buildHorizon } from "@/lib/home/feed";
import { isOverAt } from "@/lib/home/view";
import { AREAS } from "@/lib/areas";
import { itemListJsonLd, jsonLdScript, listPageJsonLd } from "@/lib/seo/jsonLd";
import {
  AREA_PAGES,
  TOPIC_PAGES,
  addDays,
  areaPageBySlug,
  buildArea,
  buildFamily,
  buildFree,
  buildLiveMusic,
  buildTonight,
  happeningLine,
  spanLabel,
  type ListResult,
} from "./pages";
import { listedVenueKeys } from "./sitemap";
import { areaForPostcode, resolveArea, venueLocationFor } from "@/ingest/areasBackfill";
import { whereWord } from "@/lib/home/feed";

// Thursday Dec 3, 2026, Santa Barbara (PST, UTC-8). The weekend is Dec 4 to 6.
const at = (day: string, hhmm: string) => sbWallToMs(day, hhmm)!;
const THU = "2026-12-03";

let n = 0;
function thing(o: Partial<Thing> = {}): Thing {
  n += 1;
  return {
    id: `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`,
    type: "event",
    status: "published",
    title: `Show ${n}`,
    blurb: null,
    blurb_long: null,
    local_note: null,
    reason_to_go: null,
    happening_tier: 1,
    editorial_weight: 50,
    quality_score: 50,
    happening_category: "music",
    neighborhood: "downtown",
    nearby_zone: null,
    address: "33 E Canon Perdido St, Santa Barbara, CA 93101",
    hero_eligible: true,
    is_civic: false,
    source: null,
    venue_name: "Lobero Theatre",
    price_note: "$25",
    series_key: null,
    lat: null,
    lng: null,
    price_band: null,
    free: false,
    starts_at: new Date(at(THU, "20:00")).toISOString(),
    ends_at: null,
    all_day: false,
    buy_url: null,
    quality_tier: 1,
    hours: null,
    verified_at: null,
    verified_by: null,
    last_confirmed: null,
    setting: null,
    practical_note: null,
    slug: `show-${n}`,
    updated_at: null,
    created_at: null,
    time_of_day_fit: null,
    is_21_plus: false,
    indoor: true,
    photo_url: null,
    photo_source: null,
    photo_attribution: null,
    visual_kind: null,
    visual_key: null,
    visual_seed: null,
    venue_id: null,
    tags: [],
    activities: [],
    happyHours: [],
    recurring: [],
    ...o,
  };
}

const venues = buildVenueIndex(
  [{ id: "v1", key: "lobero-theatre", display_name: "Lobero Theatre", name_patterns: ["lobero"], lat: null, lng: null }],
  [{ venue_id: "v1", address: "33 E Canon Perdido St, Santa Barbara, CA 93101", buy_url: null }],
  [],
);

const iso = (day: string, hhmm: string) => new Date(at(day, hhmm)).toISOString();
const ids = (l: ListResult) => l.items.map((i) => i.id);
const shown = (l: ListResult) => l.sections.reduce((k, s) => k + s.count, 0);

describe("words", () => {
  it("states ranges and counts in the V9 voice", () => {
    expect(spanLabel("2026-12-03", "2026-12-09")).toBe("Dec 3 to 9");
    expect(spanLabel("2026-12-28", "2027-01-03")).toBe("Dec 28 to Jan 3");
    expect(spanLabel("2026-12-03", "2026-12-03")).toBe("Dec 3");
    expect(happeningLine(1)).toBe("1 thing happening");
    expect(happeningLine(14)).toBe("14 things happening");
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});

describe("the pages", () => {
  it("gives every page its own address and title", () => {
    const paths = [...TOPIC_PAGES.map((p) => p.path), ...AREA_PAGES.map((a) => a.path), "/weekend", "/"];
    expect(new Set(paths).size).toBe(paths.length);
    const titles = [...TOPIC_PAGES.map((p) => p.title), ...AREA_PAGES.map((a) => a.title)];
    expect(new Set(titles).size).toBe(titles.length);
    expect(AREA_PAGES).toHaveLength(AREAS.length);
    expect(areaPageBySlug("funk-zone")?.key).toBe("funk_zone");
    expect(areaPageBySlug("nowhere")).toBeNull();
  });

  it("never writes a dash into a title or description", () => {
    const text = [...TOPIC_PAGES.flatMap((p) => [p.title, p.description, p.h1]), ...AREA_PAGES.map((a) => a.title)].join(" ");
    for (const code of [0x2013, 0x2014]) expect(text).not.toContain(String.fromCharCode(code));
  });
});

describe("/tonight", () => {
  const morning = thing({ starts_at: iso(THU, "10:00"), ends_at: iso(THU, "11:00") });
  const matinee = thing({ starts_at: iso(THU, "14:00") });
  const fair = thing({ starts_at: iso(THU, "15:00"), ends_at: iso(THU, "21:00") });
  const show = thing({ starts_at: iso(THU, "19:30") });
  const late = thing({ starts_at: iso(THU, "22:00") });
  const allDay = thing({ starts_at: iso(THU, "00:00"), ends_at: iso(THU, "23:59"), all_day: true });
  const tomorrow = thing({ starts_at: iso("2026-12-04", "19:00") });
  const all = [morning, matinee, fair, show, late, allDay, tomorrow];

  it("lists what starts from 5 PM, and in the evening what is still on", () => {
    const noon = buildTonight(all, venues, at(THU, "12:00"));
    expect(ids(noon).sort()).toEqual([show.id, late.id].sort());
    const eight = buildTonight(all, venues, at(THU, "20:00"));
    expect(eight.sections[0].heading).toBe("Happening now");
    expect(ids(eight)).toContain(fair.id);
    expect(ids(eight)).toContain(show.id);
    expect(ids(eight)).not.toContain(morning.id);
    expect(ids(eight)).not.toContain(allDay.id);
    expect(ids(eight)).not.toContain(tomorrow.id);
  });

  it("counts exactly what it lists and names tonight's date", () => {
    const l = buildTonight(all, venues, at(THU, "20:00"));
    expect(l.count).toBe(shown(l));
    expect(l.count).toBe(l.items.length);
    expect(l.range).toBe("Thursday, Dec 3");
  });

  it("drops what is over", () => {
    const l = buildTonight(all, venues, at(THU, "23:30"));
    expect(ids(l)).not.toContain(fair.id);
  });
});

describe("/live-music and /free", () => {
  const music = (day: string, hhmm: string, o: Partial<Thing> = {}) =>
    thing({ starts_at: iso(day, hhmm), activities: ["live-music"], ...o });
  const tonightShow = music(THU, "20:00");
  const sat = music("2026-12-05", "21:00");
  const nextThu = music("2026-12-10", "20:00"); // day 8: outside the week
  const notMusic = thing({ starts_at: iso("2026-12-05", "19:00"), activities: ["film-talks"] });
  const freeOne = thing({ starts_at: iso("2026-12-06", "11:00"), free: true });
  const all = [tonightShow, sat, nextThu, notMusic, freeOne];

  it("covers today and the next six days, live music only", () => {
    const l = buildLiveMusic(all, venues, at(THU, "12:00"));
    expect(ids(l).sort()).toEqual([tonightShow.id, sat.id].sort());
    expect(l.range).toBe("Dec 3 to 9");
    expect(l.count).toBe(2);
  });

  it("calls today's section Live music tonight from 3 PM", () => {
    expect(buildLiveMusic(all, venues, at(THU, "12:00")).sections[0].heading).toBe("Live music today");
    expect(buildLiveMusic(all, venues, at(THU, "16:00")).sections[0].heading).toBe("Live music tonight");
  });

  it("lists every live music event the home page's This month has in the week", () => {
    const now = at(THU, "12:00");
    const last = addDays(THU, 6);
    const expected = buildHorizon(all, "month", now, venues)
      .filter((i) => !isOverAt(i, now) && i.cats.includes("live-music") && i.day && i.day <= last)
      .map((i) => i.id);
    expect(ids(buildLiveMusic(all, venues, now)).sort()).toEqual(expected.sort());
  });

  it("free is free things only", () => {
    const l = buildFree(all, venues, at(THU, "12:00"));
    expect(ids(l)).toEqual([freeOne.id]);
    expect(l.sections[0].heading).toBe("Sunday, Dec 6");
  });
});

describe("/family", () => {
  const fam = (day: string, hhmm: string) => thing({ starts_at: iso(day, hhmm), activities: ["family-kids"] });
  const friEarly = fam("2026-12-04", "10:00"); // before 5 PM Friday: not the weekend
  const sat = fam("2026-12-05", "11:00");
  const later = fam("2026-12-12", "11:00");
  const notFamily = thing({ starts_at: iso("2026-12-05", "11:00") });

  it("is the weekend by the email's rule, then what comes after it", () => {
    const l = buildFamily([friEarly, sat, later, notFamily], venues, at(THU, "12:00"));
    expect(l.sections.map((s) => s.heading)).toEqual(["Saturday, Dec 5", "After this weekend"]);
    expect(ids(l)).toEqual([sat.id, later.id]);
    expect(l.count).toBe(1); // the weekend's own count
    expect(l.range).toBe("Dec 4 to 6");
  });
});

describe("area pages", () => {
  it("lists the area's next 30 days and its places, and nothing from elsewhere", () => {
    const here = thing({ starts_at: iso("2026-12-20", "19:00"), neighborhood: "funk_zone" });
    const away = thing({ starts_at: iso("2026-12-20", "19:00"), neighborhood: "mesa" });
    const tooLate = thing({ starts_at: iso("2027-01-10", "19:00"), neighborhood: "funk_zone" });
    const place = thing({ type: "place", happening_tier: 3, starts_at: null, neighborhood: "funk_zone", title: "A Tasting Room" });
    const l = buildArea([here, away, tooLate, place], venues, at(THU, "12:00"), "funk_zone");
    expect(ids(l)).toEqual([here.id]);
    expect(l.places.map((p) => p.title)).toEqual(["A Tasting Room"]);
    expect(l.count).toBe(1);
    expect(l.range).toBe("Dec 3 to Jan 2"); // 30 days from noon reach Jan 2 at noon
  });
});

describe("structured data", () => {
  it("writes an ItemList of absolute event addresses, one each, in order", () => {
    const list = itemListJsonLd("Tonight in Santa Barbara", ["/thing/a", "/thing/b", "/thing/a"]) as {
      itemListElement: { position: number; url: string }[];
      numberOfItems: number;
    };
    expect(list.numberOfItems).toBe(2);
    expect(list.itemListElement.map((e) => e.position)).toEqual([1, 2]);
    expect(list.itemListElement[0].url).toMatch(/^https:\/\/.+\/thing\/a$/);
  });

  it("leaves the ItemList out of an empty page but keeps the breadcrumb", () => {
    expect(itemListJsonLd("x", [])).toBeNull();
    const data = listPageJsonLd("Free this week", "/free", []);
    expect(data).toHaveLength(1);
    expect((data[0] as { "@type": string })["@type"]).toBe("BreadcrumbList");
  });

  it("escapes < so a title cannot close the script tag", () => {
    expect(jsonLdScript({ name: "</script>" })).not.toContain("</script>");
  });
});

describe("sitemap venues", () => {
  it("keeps a venue that lists something and drops one whose events are over", () => {
    const now = at(THU, "12:00");
    const soon = thing({ starts_at: iso("2026-12-12", "20:00") });
    const past = thing({
      starts_at: iso("2026-12-01", "20:00"),
      venue_name: "Gone Bar",
      address: "1 Nowhere Rd, Santa Barbara, CA",
    });
    expect(listedVenueKeys([soon, past], venues, now)).toEqual(["lobero-theatre"]);
  });
});

describe("area fill (nightly, Wave 6 rule 6)", () => {
  it("places a row with no coordinates at its venue's position", () => {
    const at = venueLocationFor(
      { venue_id: null, venue_name: null, address: "33 East Canon Perdido Street, Santa Barbara, CA, 93101", source: null },
      venues,
    );
    expect(at).not.toBeNull();
    const r = resolveArea(
      { title: "Demetri Martin", address: "33 East Canon Perdido Street, Santa Barbara, CA, 93101", source: null, lat: null, lng: null, venueAt: at },
      [],
    );
    // Rebuild Wave 4: the street table now places this address first; the
    // venue position, checked above, agrees.
    expect(r).toEqual({ via: "street", neighborhood: "downtown" });
  });

  it("leaves the city-wide placeholder unresolved", () => {
    const r = resolveArea({ title: "Scrabble Club", address: "Santa Barbara, Santa Barbara, CA", source: null, lat: null, lng: null, venueAt: null }, []);
    expect(r.via).toBe("unresolved");
    expect(areaForPostcode("Santa Barbara, CA 93101")).toBeNull();
  });

  it("says Carpinteria on a Carpinteria card whose address names no town", () => {
    expect(whereWord({ neighborhood: "carpinteria", nearby_zone: "montecito", address: "Island Brewing Company" })).toBe("Carpinteria");
    expect(whereWord({ neighborhood: "montecito", nearby_zone: "montecito", address: "1070 Fairway Rd, Santa Barbara, CA 93108" })).toBe("Montecito");
  });
});
