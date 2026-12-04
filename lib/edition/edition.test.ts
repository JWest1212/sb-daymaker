import { describe, expect, it } from "vitest";
import type { Thing } from "@/lib/things";
import { buildVenueIndex } from "@/lib/venueResolve";
import { sbWallToMs } from "@/lib/home/regular";
import { draftTargetFor, isThursday, nextEditionDate, scheduledSendPassed, sendAtFor } from "./window";
import { buildWeekend, windowDaysFor } from "./weekend";
import { buildShortlist, exclusionOf } from "./shortlist";
import { byScore, chooseFour, resolveId, validateChoice, type EditorClient } from "./editor";
import { countLineFor, daysFor, futureOnly, oneSentence, pickWhen, preheaderFor, subjectFor, MIN_EVENTS } from "./content";
import type { FeedItem } from "@/lib/home/feed";
import { checkLines, judge, linkWorks } from "./checks";
import { assembleEdition, editionDateForWeekendOf, type AssembleInput } from "./build";
import { EDITION_CADENCE, MAILING_ADDRESS, renderEditionHtml, renderEditionText, windowLabel } from "./render";

// The edition of Thursday Dec 10, 2026 covers Fri Dec 11 to Sun Dec 13 (PST).
const ED = "2026-12-10";
const at = (day: string, hhmm: string) => sbWallToMs(day, hhmm)!;
const WED_DRAFT = at("2026-12-09", "12:00");

let n = 0;
function thing(o: Partial<Thing> = {}): Thing {
  n += 1;
  const id = `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
  return {
    id,
    type: "event",
    status: "published",
    title: `Jazz night ${n}`,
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
    starts_at: new Date(at("2026-12-12", "20:00")).toISOString(),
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
    slug: `jazz-${n}`,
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

function input(things: Thing[], o: Partial<AssembleInput> = {}): AssembleInput {
  return {
    editionDate: ED,
    things,
    venues,
    now: WED_DRAFT,
    ledIds: new Set(),
    pinId: null,
    lastIntakeAt: new Date(WED_DRAFT - 3 * 3_600_000).toISOString(),
    siteUrl: "https://www.sbdaymaker.com",
    choose: { mode: "editor", client: null },
    linkCheck: async () => true,
    image: async (pic) => `https://cdn.example/${pic}.jpg`,
    ...o,
  };
}

/** A full weekend: 20 good one-off events plus a class, a meeting, a weekly
 *  program and a holiday notice, each scored highest so the rules must act. */
function fullWeekend(): Thing[] {
  const good = Array.from({ length: 20 }, (_, i) =>
    thing({
      title: `Concert number ${i + 1}`,
      quality_score: 40 + i,
      starts_at: new Date(at(["2026-12-11", "2026-12-12", "2026-12-13"][i % 3], i % 3 === 0 ? "19:00" : "15:00")).toISOString(),
      blurb: "A string quartet plays Beethoven and Dvorak by candlelight in the old adobe hall.",
    }),
  );
  return [
    ...good,
    thing({ title: "Watercolor class for beginners", quality_score: 99 }),
    thing({ title: "City Council meeting", quality_score: 99 }),
    thing({ title: "Weekly trivia", quality_score: 99, happening_tier: 2, starts_at: null, recurring: [{ category: "trivia", day_of_week: 6, start_time: "19:00", end_time: null, label: null, frequency: "weekly", cadence: null, nth_dow: null, last_confirmed: null }] }),
    thing({ title: "Library closed for the holiday", quality_score: 99 }),
    thing({ title: "Storytime at the library", quality_score: 99, is_program: true }),
  ];
}

describe("schedule (E2)", () => {
  it("sends Thursday at 7 AM Pacific, in winter and in summer", () => {
    expect(new Date(sendAtFor("2026-12-10")).toISOString()).toBe("2026-12-10T15:00:00.000Z");
    expect(new Date(sendAtFor("2026-07-09")).toISOString()).toBe("2026-07-09T14:00:00.000Z");
    expect(scheduledSendPassed("2026-12-10", Date.parse("2026-12-10T14:59:00Z"))).toBe(false);
    expect(scheduledSendPassed("2026-12-10", Date.parse("2026-12-10T15:00:00Z"))).toBe(true);
  });
  it("drafts on Wednesday only, for the next day", () => {
    expect(draftTargetFor(WED_DRAFT)).toBe("2026-12-10");
    expect(draftTargetFor(at("2026-12-08", "12:00"))).toBeNull();
    expect(draftTargetFor(at("2026-12-12", "12:00"))).toBeNull();
  });
  it("knows the next edition and the weekend it covers", () => {
    expect(nextEditionDate(at("2026-12-04", "09:00"))).toBe("2026-12-10");
    expect(nextEditionDate(at("2026-12-10", "06:00"))).toBe("2026-12-10");
    expect(nextEditionDate(at("2026-12-10", "08:00"))).toBe("2026-12-17");
    expect(isThursday("2026-12-10")).toBe(true);
    expect(windowDaysFor(ED)).toEqual(["2026-12-11", "2026-12-12", "2026-12-13"]);
    expect(editionDateForWeekendOf(0, "2026-12-11")).toBe("2026-12-10");
  });
});

describe("selection rules (E3, N02)", () => {
  it("removes classes, meetings, weekly programs, holiday notices and recent leads", () => {
    const things = fullWeekend();
    const sendAt = sendAtFor(ED);
    const wk = buildWeekend(things, venues, windowDaysFor(ED), sendAt);
    const byId = new Map(things.map((t) => [t.id, t]));
    const cands = wk.items.filter((i) => byId.has(i.id)).map((item) => ({ thing: byId.get(item.id)!, item }));
    const led = new Set([things[19].id]);
    const { picks, excluded } = buildShortlist({ candidates: cands, ledIds: led, sendAtMs: sendAt });
    const titles = picks.map((p) => p.thing.title);
    expect(titles.some((t) => /class|council|trivia|closed|storytime/i.test(t))).toBe(false);
    expect(titles).not.toContain("Concert number 20");
    expect(excluded.class).toBeGreaterThanOrEqual(2);
    expect(excluded.meeting).toBe(1);
    expect(excluded.holiday_notice).toBe(1);
    expect(excluded.led_recently).toBe(1);
    expect(picks.length).toBe(19);
    // Ranked by the quality score, best first.
    expect(titles[0]).toBe("Concert number 19");
  });

  it("needs a venue and a future start", () => {
    const sendAt = sendAtFor(ED);
    const t = thing({ venue_name: null, address: null });
    const wk = buildWeekend([t], venues, windowDaysFor(ED), sendAt);
    expect(exclusionOf({ thing: t, item: wk.items[0] }, new Set(), sendAt)).toBe("no_venue");
  });
});

describe("the editor (E3)", () => {
  const ids = ["a", "b", "c", "d", "e"];
  it("accepts four ids from the list only", () => {
    expect(validateChoice({ lead: "b", others: ["a", "c", "d"] }, ids)).toEqual({ leadId: "b", otherIds: ["a", "c", "d"] });
    expect(validateChoice({ lead: "z", others: ["a", "c", "d"] }, ids)).toBeNull();
    expect(validateChoice({ lead: "b", others: ["a", "a", "d"] }, ids)).toBeNull();
    expect(validateChoice({ lead: "b", others: ["a", "c"] }, ids)).toBeNull();
  });
  it("matches harmless wrapping, list numbers and an extra or repeated id to the list", () => {
    const long = ["3f2a9c1e-0000-4000-8000-000000000001", "7b1d2e3f-0000-4000-8000-000000000002", "c", "d", "e"];
    expect(resolveId("id 3F2A9C1E-0000-4000-8000-000000000001", long)).toBe(long[0]);
    expect(resolveId("#7b1d2e3f", long)).toBe(long[1]);
    expect(resolveId(3, long)).toBe("c");
    expect(resolveId("4", long)).toBe("d");
    expect(resolveId("9", long)).toBeNull();
    expect(resolveId("zzz", long)).toBeNull();
    expect(validateChoice({ lead: "b", others: ["b", "a", "c", "d", "e"] }, ids)).toEqual({ leadId: "b", otherIds: ["a", "c", "d"] });
    expect(validateChoice({ lead: 2, others: [1, "id c", "z", "d"] }, ids)).toEqual({ leadId: "b", otherIds: ["a", "c", "d"] });
  });
  const entries = ids.map((id) => ({ id, title: id, when: "Sat", venue: null, area: null, price: null, about: null }));
  const client = (fn: () => Promise<unknown>): EditorClient => ({ beta: { messages: { create: fn as never } } });
  it("uses the top four by score when the call fails, refuses or answers badly", async () => {
    expect(await chooseFour(entries, null)).toEqual(byScore(ids, "no editor key"));
    const failed = await chooseFour(entries, client(async () => { throw new Error("boom"); }));
    expect([failed.leadId, ...failed.otherIds]).toEqual(["a", "b", "c", "d"]);
    expect(failed.source).toBe("score");
    const refused = await chooseFour(entries, client(async () => ({ stop_reason: "refusal", content: [] })));
    expect(refused.source).toBe("score");
    const junk = await chooseFour(entries, client(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: "e, d, c, b" }] })));
    expect(junk.source).toBe("score");
  });
  it("takes the editor's four when they are valid", async () => {
    const good = await chooseFour(
      entries,
      client(async () => ({ stop_reason: "end_turn", content: [{ type: "text", text: JSON.stringify({ lead: "e", others: ["d", "c", "b"] }) }] })),
    );
    expect(good).toEqual({ leadId: "e", otherIds: ["d", "c", "b"], source: "editor" });
  });
});

describe("words (E5)", () => {
  it("names this weekend's time for a pick that runs on several dates", () => {
    const t = thing({ starts_at: new Date(at("2026-12-12", "19:00")).toISOString() });
    const run = { when: "Sundays and Saturdays, next Dec 12", dates: 4 } as FeedItem;
    expect(pickWhen(t, run)).toBe("Sat 7 PM, and other dates");
    const once = { when: "Sat 7 PM" } as FeedItem;
    expect(pickWhen(t, once)).toBe("Sat 7 PM");
  });
  it("subject is the lead at its venue and the count; preheader is the day counts", () => {
    expect(subjectFor({ title: "Rent", where: "Ensemble Theatre" }, 86)).toBe("Rent at Ensemble Theatre, and 85 more this weekend");
    expect(preheaderFor([{ name: "Friday", count: 22 }, { name: "Saturday", count: 38 }, { name: "Sunday", count: 26 }])).toBe(
      "22 Friday, 38 Saturday, 26 Sunday",
    );
    expect(countLineFor(86, false)).toBe("86 things happening this weekend");
    expect(countLineFor(9, true)).toBe("A quiet weekend in Santa Barbara: 9 things happening.");
  });
  it("keeps one sentence only when it passes X8", () => {
    expect(oneSentence({ title: "Jazz at the Lobero", blurb: "Jazz at the Lobero." }, "Lobero Theatre")).toBeNull();
    expect(
      oneSentence({ title: "Jazz night", blurb: "A string quartet plays Beethoven by candlelight. Doors at seven." }, "Lobero Theatre"),
    ).toBe("A string quartet plays Beethoven by candlelight.");
  });
});

describe("checks (E4)", () => {
  const good = { ahead: true, link: true, art: true };
  const base = {
    lastIntakeAt: new Date(WED_DRAFT - 3_600_000).toISOString(),
    now: WED_DRAFT,
    leadRuleFailure: null,
    picks: [1, 2, 3, 4].map((i) => ({ title: `P${i}`, problems: good })),
    count: 40,
    replaced: [],
    chosen: "the editor",
  };
  it("sends when all pass", () => expect(judge(base).verdict).toBe("send"));
  it("holds when the intake is stale", () => {
    const c = judge({ ...base, lastIntakeAt: new Date(WED_DRAFT - 40 * 3_600_000).toISOString() });
    expect(c.verdict).toBe("hold");
    expect(c.results.find((r) => r.key === "intake")!.ok).toBe(false);
  });
  it("holds when the lead fails", () => {
    expect(judge({ ...base, leadRuleFailure: "it is a class" }).verdict).toBe("hold");
    expect(judge({ ...base, picks: [{ title: "P1", problems: { ...good, link: false } }, ...base.picks.slice(1)] }).verdict).toBe("hold");
  });
  it("sends short when only the count fails", () => {
    const c = judge({ ...base, count: MIN_EVENTS - 1 });
    expect(c.verdict).toBe("short");
    expect(checkLines(c)[0]).toMatch(/short edition/);
  });
  it("checks a link by a real request: our pages must answer, another site only fails on 404 or 410", async () => {
    const res = (status: number) => (async () => new Response(null, { status })) as unknown as typeof fetch;
    expect(await linkWorks("https://x/a", true, res(200))).toBe(true);
    expect(await linkWorks("https://x/a", true, res(404))).toBe(false);
    expect(await linkWorks("https://y/a", false, res(403))).toBe(true);
    expect(await linkWorks("https://y/a", false, res(410))).toBe(false);
  });
});

describe("assembling an edition (the acceptance checks)", () => {
  it("no pick in a test edition is a class, meeting or weekly program", async () => {
    const built = await assembleEdition(input(fullWeekend()));
    const four = [built.content!.lead, ...built.content!.others].map((p) => p.title);
    expect(four).toHaveLength(4);
    for (const t of four) expect(t).not.toMatch(/class|council|trivia|closed|storytime/i);
    expect(built.checks.verdict).toBe("send");
    expect(built.content!.count).toBe(built.weekend.count);
  });

  it("a dry run with the intake marked stale does not send", async () => {
    const built = await assembleEdition(input(fullWeekend(), { lastIntakeAt: new Date(WED_DRAFT - 40 * 3_600_000).toISOString() }));
    expect(built.checks.verdict).toBe("hold");
  });

  it("a dry run with 9 events sends the short edition wording", async () => {
    const nine = Array.from({ length: 9 }, (_, i) =>
      thing({ title: `Gallery opening ${i + 1}`, starts_at: new Date(at("2026-12-12", `1${i}:00`)).toISOString() }),
    );
    const built = await assembleEdition(input(nine));
    expect(built.weekend.count).toBe(9);
    expect(built.checks.verdict).toBe("short");
    expect(built.content!.quiet).toBe(true);
    expect(built.content!.countLine).toBe("A quiet weekend in Santa Barbara: 9 things happening.");
    expect(renderEditionHtml(built.content!, { mode: "email", siteUrl: "https://www.sbdaymaker.com" })).toContain(
      "A quiet weekend in Santa Barbara: 9 things happening.",
    );
  });

  it("replaces a non-lead pick whose link is broken, and holds when the lead's is", async () => {
    const things = fullWeekend();
    const first = await assembleEdition(input(things));
    const second = first.ids[1];
    const bad = things.find((t) => t.id === second)!;
    const replaced = await assembleEdition(input(things, { linkCheck: async (u) => !u.includes(bad.slug!) }));
    expect(replaced.ids).not.toContain(second);
    expect(replaced.ids).toHaveLength(4);
    expect(replaced.checks.replaced[0].why).toMatch(/link/);
    expect(replaced.checks.verdict).toBe("send");
    const lead = things.find((t) => t.id === first.ids[0])!;
    const held = await assembleEdition(input(things, { linkCheck: async (u) => !u.includes(lead.slug!) }));
    expect(held.checks.verdict).toBe("hold");
  });

  it("a pin overrides the lead", async () => {
    const things = fullWeekend();
    const built = await assembleEdition(input(things, { pinId: things[0].id }));
    expect(built.ids[0]).toBe(things[0].id);
    expect(built.content!.chosenBy).toBe("pin");
  });

  it("lists each day with up to six lines, without repeating the four", async () => {
    const built = await assembleEdition(input(fullWeekend()));
    const c = built.content!;
    const four = new Set([c.lead.href, ...c.others.map((p) => p.href)]);
    for (const d of c.days) {
      expect(d.rows.length).toBeLessThanOrEqual(6);
      for (const r of d.rows) expect(four.has(r.href)).toBe(false);
      expect(d.seeAll).toBe(`https://www.sbdaymaker.com/weekend#${d.name.toLowerCase()}`);
    }
    expect(daysFor(built.weekend, new Set(), "https://x").map((d) => d.name)).toEqual(["Friday", "Saturday", "Sunday"]);
  });
});

describe("the email (E1, E6, E7, E12)", () => {
  it("renders the layout, the footer and no dashes", async () => {
    const built = await assembleEdition(input(fullWeekend()));
    const c = built.content!;
    const html = renderEditionHtml(c, { mode: "email", siteUrl: "https://www.sbdaymaker.com", unsubscribeUrl: "https://www.sbdaymaker.com/api/unsubscribe?token=t" });
    const text = renderEditionText(c, { mode: "email", siteUrl: "https://www.sbdaymaker.com", unsubscribeUrl: "https://www.sbdaymaker.com/api/unsubscribe?token=t" });
    for (const s of [html, text]) {
      expect(s.includes(String.fromCharCode(0x2013)) || s.includes(String.fromCharCode(0x2014))).toBe(false);
      expect(s).toContain("Share this");
      expect(s).toContain("api/unsubscribe?token=t");
    }
    expect(html).toContain(MAILING_ADDRESS.replace("·", "&middot;").replace("&middot;", "·"));
    expect(text).toContain("78 Brandon Drive, Goleta, CA 93117");
    expect(html).toContain(c.countLine);
    expect(html).toContain(c.preheader);
    expect(html).toContain(`See all ${c.days[1].count} on Saturday`);
    expect(html).toContain(EDITION_CADENCE);
    expect(html).not.toMatch(/Good morning|Hey there|Hi friend/i);
    expect(windowLabel(c.windowDays)).toBe("Friday to Sunday, Dec 11 to 13");
  });

  it("puts the check results on Jim's preview only, and a subscribe button on the web page", async () => {
    const built = await assembleEdition(input(fullWeekend()));
    const c = built.content!;
    const preview = renderEditionHtml(c, { mode: "preview", siteUrl: "https://x", checks: built.checks });
    expect(preview).toContain("Preview for Jim only");
    expect(preview).toContain("Intake ran in the last 36 hours");
    const email = renderEditionHtml(c, { mode: "email", siteUrl: "https://x" });
    expect(email).not.toContain("Preview for Jim only");
    const web = renderEditionHtml(c, { mode: "web", siteUrl: "https://x" });
    expect(web).toContain("Subscribe, it's free");
    expect(web).not.toContain("Unsubscribe");
  });

  it("the sample leaves out what has already started", async () => {
    const built = await assembleEdition(input(fullWeekend()));
    const c = built.content!;
    const sunday = at("2026-12-13", "09:00");
    const left = futureOnly(c, sunday)!;
    for (const p of [left.lead, ...left.others]) expect(p.start == null || p.start > sunday).toBe(true);
    expect(futureOnly(c, at("2026-12-14", "09:00"))).toBeNull();
  });
});

describe("email markup safety", () => {
  it("never puts a double quote inside a style attribute, and decodes stray entities once", async () => {
    const things = fullWeekend();
    things[19].title = "Tina Schlieske &amp; Friends";
    const built = await assembleEdition(input(things));
    const html = renderEditionHtml(built.content!, { mode: "email", siteUrl: "https://x" });
    for (const m of html.matchAll(/style="([^"]*)"/g)) expect(m[1]).not.toMatch(/Segoe UI"|^\s*$/);
    expect(html).not.toContain("&amp;amp;");
    expect(html).toContain("Tina Schlieske &amp; Friends");
  });
});
