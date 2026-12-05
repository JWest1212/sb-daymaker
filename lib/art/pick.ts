// lib/art/pick.ts
//
// Rebuild Wave 3 (V3, V4, I3, I4). Which picture of the illustrated set
// (public/art, manifest.json) a listing shows. Deterministic: the same row
// always gets the same picture, and nothing here calls a model.
//
//   1. Subject: rules on the title first (the most specific words win), then
//      the row's category, then its first activity, then its area's picture.
//   2. Variant: a stable hash of the row's id, so a busy subject's repeats are
//      spread across its variants.
//   3. Lighting: night from one hour before sunset in Santa Barbara on the
//      event's day; day otherwise, and for anything without a start time.
//
// Wave 4 moves the subject into the nightly describe step (stored, with a
// model for what the rules miss) and adds the cockpit override. Until then this
// is the whole assignment.

import manifest from "@/public/art/manifest.json";
import type { ActivityKey } from "@/lib/activities";
import type { AreaKey } from "@/lib/areas";

type Subjects = Record<string, { name: string; variants: string[] }>;
const SUBJECTS = (manifest as { subjects: Subjects }).subjects;

export type Lighting = "day" | "night";

/** A picture: "band-3-night". The file is /art/<size>/<pic>.webp. */
export type ArtPic = string;

// Title rules, in priority order. The first that matches names the subject.
// Specific forms come before the general ones they contain ("Paint and Sip"
// is a class, not a wine tasting; "Christmas Comedy Show" is comedy).
const RULES: [string, RegExp][] = [
  ["band", /^live music\b/],
  ["game-night", /\b(trivia|bingo|game night|chess|scrabble|mah ?jong|board games?|poker|quiz)\b/],
  ["volunteer", /\b(volunteer|clean ?up|food distribution|food bank|pantry|blood drive)\b/],
  ["sound-bath", /\b(sound bath|meditation|mindful|breathwork|reiki)\b/],
  ["yoga", /\b(yoga|pilates|fitness|boot ?camp|zumba|workout|tai chi|barre)\b/],
  ["storytime", /\b(story ?time|toddlers?|preschool|lapsit|baby)\b/],
  ["family-festival", /\b(family (day|fest|festival|fun)|kids'? (fest|festival|day))\b/],
  ["science", /\b(science|stem|planetarium|astronomy|robotics?|coding)\b/],
  ["workshop", /\b(workshop|paint (and|&) sip|sip (and|&) paint|terrarium|journal class|pottery|ceramics?|knit|crochet|patchmaking|wreath|calligraphy|ornament making|craft night|succulent|succlent|on canvas)\b/],
  ["library-class", /\b(library|book club|esl|tutoring|homework|class|classes|course|lesson)\b/],
  ["comedy", /\b(comedy|comedian|stand ?up|improv)\b/],
  ["dance", /\b(nutcracker|ballet|dance company|line danc\w*|tea dance|tango|swing danc\w*|folklorico)\b/],
  ["film", /\b(film|films|movie|screening|cinema)\b/],
  ["theater", /\b(theat(?:er|re)|musical|play|christmas carol|revels|opera|cabaret)\b/],
  ["talk", /\b(talk|talks|talkback|lecture|author|book signing|reading|panel|in conversation|summit|symposium)\b/],
  ["open-mic", /\b(open mic|karaoke|sing ?-?a ?-?long|jam session)\b/],
  ["jazz", /\b(jazz|blues|swing band|big band)\b/],
  ["classical", /\b(symphony|orchestra|chamber (?:music|orchestra|ensemble|players|series)|quartet|recital|piano|pianos|choir|chorale|choral|philharmonic|concerto|violin|cello|classical|camerata)\b/],
  ["latin", /\b(latin|salsa|mariachi|flamenco|cumbia|samba|bossa|reggae|afrobeat)\b/],
  ["acoustic", /\b(acoustic|folk|songwriters?|bluegrass|unplugged|americana)\b/],
  ["dj", /\b(dj|djs|dance party|rave|techno|house music|edm|disco)\b/],
  ["farmers-market", /\b(farmers'? market|certified market|produce market)\b/],
  ["makers-market", /\b(makers'?|bazaar|crafts? (show|fair|market)|arts (and|&) crafts|holiday market|christmas market|marketplace|flea|swap meet|market)\b/],
  ["food-festival", /\b(food (festival|fest)|taste of|chili cook ?-?off|food truck (festival|fest|night))\b/],
  ["beer", /\b(beer|brew\w*|taproom|oktoberfest|ale)\b/],
  ["wine", /\b(wine|winery|wines|vineyard|vintner|tasting room)\b/],
  ["cocktails", /\b(cocktails?|happy hour|mixology|spirits|distillery|speakeasy)\b/],
  ["dinner", /\b(dinner|chef|supper|brunch|pairing|feast|tasting menu|empanadas?|luncheon)\b/],
  ["gala", /\b(gala|benefit|fundraiser|auction|raffle)\b/],
  ["art-walk", /\b(art ?walk|studio tour|open studios|first thursday|1st thursday)\b/],
  ["gallery", /\b(gallery|galleries|opening reception|art show|art opening|exhibit opening)\b/],
  ["museum", /\b(museum|exhibit|exhibition)\b/],
  ["spectator-sports", /\b(gauchos|basketball|baseball|softball|football|soccer|volleyball|water polo|polo|rugby)\b/],
  ["rec-sports", /\b(league|pickleball|bowling|kickball|open gym|rec sports)\b/],
  ["run-ride", /\b(run|5k|10k|half marathon|marathon|race|bike|cycling|ride)\b/],
  ["hike", /\b(hike|hiking|trail|trek)\b/],
  ["wildlife", /\b(whales?|whale watch\w*|wildlife|birding|bird walk|tide ?pools?|seals?|dolphins?|butterfl\w*)\b/],
  ["garden", /\b(garden|gardening|nature walk|botanic\w*|plant sale|tree planting)\b/],
  ["on-the-water", /\b(sail\w*|boat|kayak\w*|paddle\w*|harbor cruise|cruise|surf\w*|regatta)\b/],
  ["beach", /\b(beach)\b/],
  ["sunset", /\b(sunset|stargaz\w*|star party|night sky|moon|solstice walk)\b/],
  ["festival-parade", /\b(parade|festival|fiesta|fair|street party|block party)\b/],
  ["holiday", /\b(christmas|holiday|holidays|menorah|hanukkah|chanukah|solstice|tree lighting|festival of trees|julefest|new year'?s?|santa(?! barbara| ynez| maria| monica| paula| cruz| rosa| clara)|halloween|thanksgiving|easter|diwali|lunar new year|hanging of the greens|winter)\b/],
  ["band", /\b(band|live music|concert|tribute|tour|rock|punk|funk|hoedown|country)\b/],
];

const BY_CATEGORY: Record<string, string> = {
  live_music: "band",
  arts_theater: "theater",
  community_gathering: "festival-parade",
  food_drink_spot: "dinner",
  food_drink_event: "food-festival",
  sports_outdoors_event: "spectator-sports",
  culture_spot: "museum",
  scenic_chill: "beach",
  recurring_nightlife: "cocktails",
  recurring_outdoors: "hike",
  recurring_market: "farmers-market",
  recurring_arts: "gallery",
  shopping_browse: "makers-market",
  outdoor_activity: "hike",
  festival_fair: "festival-parade",
};

const BY_PLACE_CATEGORY: Record<string, string> = {
  drink: "cocktails",
  food: "dinner",
  outdoors: "hike",
  culture: "museum",
  shopping: "makers-market",
};

const BY_ACTIVITY: Record<ActivityKey, string> = {
  "live-music": "band",
  "arts-galleries": "gallery",
  "film-talks": "talk",
  "food-drink": "dinner",
  outdoors: "hike",
  "wellness-fitness": "yoga",
  markets: "farmers-market",
  "family-kids": "storytime",
  nightlife: "cocktails",
  "community-festivals": "festival-parade",
};

/** The last resort, when nothing about a row names a subject or an area. */
const DEFAULT_SUBJECT = "sunset";

export interface ArtInput {
  id: string;
  title: string;
  type?: string | null;
  category?: string | null;
  happening_category?: string | null;
  activities?: ActivityKey[] | null;
  area?: AreaKey | null;
  starts_at?: string | null;
  all_day?: boolean | null;
  /** The short description. Only its first sentence is read, and only for
   *  the performance subjects a bare name cannot show ("Hilary Hahn"). */
  blurb?: string | null;
  /** Rebuild Wave 7 (C6). A variant Jim chose by hand in the cockpit
   *  ("band-3"). Wins over every rule; lighting still follows the start. */
  art_variant?: string | null;
}

/** The subject a variant key belongs to ("band-3" is "band"), or null when
 *  the key is not a picture in the set. */
export function subjectOfVariant(variant: string | null | undefined): string | null {
  if (!variant) return null;
  for (const [key, s] of Object.entries(SUBJECTS)) if (s.variants.includes(variant)) return key;
  return null;
}

/** Every subject in the set with its plain name and variants, for the
 *  cockpit's picture chooser. Areas come last. */
export function artSubjects(): { key: string; name: string; variants: string[] }[] {
  return Object.entries(SUBJECTS)
    .map(([key, s]) => ({ key, name: s.name, variants: s.variants }))
    .sort((a, b) => Number(a.key.startsWith("area-")) - Number(b.key.startsWith("area-")) || a.name.localeCompare(b.name));
}

/** Subjects the description's first sentence may decide, when the title does not. */
const LEAD_SUBJECTS = new Set(["classical", "jazz", "comedy", "dance", "film", "latin", "acoustic"]);

function plain(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/<[^>]*>/g, " ")
    .replace(/&[a-z#0-9]+;/g, " ")
    .replace(/[‘’]/g, "'")
    .replace(/[“”"]/g, " ");
}

/** How a row's subject was found: from its own words, its category or
 *  activity, its area, or the last resort when nothing names one. */
export type SubjectBasis = "chosen" | "title" | "lead" | "category" | "place" | "activity" | "area" | "default";

/** The subject for a row and how it was found, by the rules above. */
export function subjectMatch(t: ArtInput): { subject: string; basis: SubjectBasis } {
  const chosen = subjectOfVariant(t.art_variant);
  if (chosen) return { subject: chosen, basis: "chosen" };
  const title = plain(t.title ?? "");
  for (const [subject, re] of RULES) if (re.test(title) && SUBJECTS[subject]) return { subject, basis: "title" };
  const lead = plain(t.blurb ?? "").split(/[.!?](?:\s|$)/)[0] ?? "";
  if (lead) {
    for (const [subject, re] of RULES) {
      if (LEAD_SUBJECTS.has(subject) && re.test(lead) && SUBJECTS[subject]) return { subject, basis: "lead" };
    }
  }
  const cat = t.happening_category ? BY_CATEGORY[t.happening_category] : undefined;
  if (cat && SUBJECTS[cat]) return { subject: cat, basis: "category" };
  const placeCat = t.type === "place" && t.category ? BY_PLACE_CATEGORY[t.category] : undefined;
  if (placeCat && SUBJECTS[placeCat]) return { subject: placeCat, basis: "place" };
  const act = t.activities?.[0] ? BY_ACTIVITY[t.activities[0]] : undefined;
  if (act && SUBJECTS[act]) return { subject: act, basis: "activity" };
  if (t.area && SUBJECTS[`area-${t.area}`]) return { subject: `area-${t.area}`, basis: "area" };
  return { subject: DEFAULT_SUBJECT, basis: "default" };
}

/** The subject for a row, by the rules above. Always a subject in the set. */
export function subjectFor(t: ArtInput): string {
  return subjectMatch(t).subject;
}

/** Rebuild Wave 5 (E3). A row "has art" when something about it names a
 *  picture: its words, category, activity or area. The last-resort picture
 *  is a placeholder, not art for that row, so the email never leads with it. */
export function hasOwnArt(t: ArtInput): boolean {
  return subjectMatch(t).basis !== "default";
}

/** True when the picture key is a file in the set ("band-3-night"). */
export function artExists(pic: ArtPic): boolean {
  const m = pic.match(/^(.+)-(day|night)$/);
  if (!m) return false;
  return Object.values(SUBJECTS).some((s) => s.variants.includes(m[1]));
}

/** FNV-1a, 32 bit. Stable across runs and machines. */
export function stableHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// ---- Sunset in Santa Barbara ------------------------------------------------
// The NOAA approximation, good to a few minutes, which is all "one hour before
// sunset" needs.
const LAT = 34.42;
const LNG = -119.7;

function sunsetUtcMs(dayKey: string): number {
  const [y, m, d] = dayKey.split("-").map(Number);
  const start = Date.UTC(y, 0, 1);
  const noon = Date.UTC(y, m - 1, d, 12);
  const n = Math.floor((noon - start) / 86_400_000) + 1;
  const g = ((2 * Math.PI) / 365) * (n - 1);
  const decl =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) +
    0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  const eqt =
    229.18 *
    (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const lat = (LAT * Math.PI) / 180;
  const zenith = (90.833 * Math.PI) / 180;
  const ha = Math.acos(Math.cos(zenith) / (Math.cos(lat) * Math.cos(decl)) - Math.tan(lat) * Math.tan(decl));
  const minutes = 720 - 4 * (LNG - (ha * 180) / Math.PI) - eqt; // minutes after UTC midnight
  return Date.UTC(y, m - 1, d) + minutes * 60_000;
}

const SB_DAY = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Los_Angeles",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

/** Night from one hour before sunset on the event's own day (I4). */
export function lightingFor(startsAt: string | null | undefined, allDay?: boolean | null): Lighting {
  if (!startsAt || allDay) return "day";
  const ms = Date.parse(startsAt);
  if (!Number.isFinite(ms)) return "day";
  const sunset = sunsetUtcMs(SB_DAY.format(ms));
  // After sunset and before about 4 AM the next morning counts as night too:
  // a 1 AM set belongs to the night before.
  const hourSb = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hour12: false }).format(ms),
  );
  if (hourSb < 4) return "night";
  return ms >= sunset - 3_600_000 ? "night" : "day";
}

/** The picture for a row: subject, variant by id, lighting by start. */
export function artFor(t: ArtInput, bump = 0): ArtPic {
  if (subjectOfVariant(t.art_variant)) return `${t.art_variant}-${lightingFor(t.starts_at, t.all_day)}`;
  const subject = subjectFor(t);
  const variants = SUBJECTS[subject].variants;
  const v = variants[(stableHash(t.id) + bump) % variants.length];
  return `${v}-${lightingFor(t.starts_at, t.all_day)}`;
}

/** How many variants a row's subject has (1 means a neighbour can't differ). */
export function variantCount(t: ArtInput): number {
  // A picture Jim chose is never swapped for a neighbour's sake.
  if (subjectOfVariant(t.art_variant)) return 1;
  return SUBJECTS[subjectFor(t)].variants.length;
}

export function artSrc(pic: ArtPic, size: 256 | 1024 = 256): string {
  return `/art/${size}/${pic}.webp`;
}
