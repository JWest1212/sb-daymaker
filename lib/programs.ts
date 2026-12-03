// lib/programs.ts
//
// Rebuild Wave 2, task 8 (D4). Library and class programs.
//
// A library's storytime, a city recreation center's chess club and an arts
// center's Sunday journal class are real, but a day with twelve of them used
// to read as twelve separate recommendations. Public lists now fold them into
// one row per day ("12 library and class programs") that opens on tap.
//
// Two questions, two functions, both pure and shared:
//
//   isProgramSource(source)    Did this row come from a library or a city
//                              calendar? D8's "library and city share" is
//                              measured with this one.
//   isLibraryOrClassProgram(t) Should this row fold into the day's programs
//                              row? Everything from a library, the clubs,
//                              classes and drop-in programs from a city
//                              calendar, and a class or workshop from anyone.
//
// The word lists are DATA, in the same spirit as ingest/civic.ts: adding a word
// is a one-line edit and the matcher never changes. A city calendar's real
// events (the Arts and Crafts Show, the Holiday Parade, Comedy Night) match no
// program word and stay ordinary rows.

/** Library calendars. Anything from one of these is a program. Matched against
 *  the row's source URL or its source key. */
const LIBRARY_SOURCE = /library|sbplibrary\.org|^libraries$/i;

/** City and county calendars (source URL host, or the adapter's source key).
 *  The library calendar lives under santabarbaraca.gov too and is caught above. */
const CITY_SOURCE =
  /(?:^|\/\/|\.)(?:calendar\.)?santabarbaraca\.gov|cityofgoleta\.org|carpinteriaca\.gov|carpinteria\.ca\.us|countyofsb\.org|^citysb$|^goletaCivic$|^carpinteriaCivic$/i;

/** True when the row came from a library or a city calendar. */
export function isProgramSource(source: string | null | undefined): boolean {
  if (!source) return false;
  return LIBRARY_SOURCE.test(source) || CITY_SOURCE.test(source);
}

function isLibrarySource(source: string | null | undefined): boolean {
  return !!source && LIBRARY_SOURCE.test(source);
}

/** A program wherever it is listed: no venue puts on "Homework Help" as a show. */
export const PROGRAM_WORDS_ANY_SOURCE: RegExp[] = [
  /\bstory\s?times?\b/i,
  /\bhomework\s+help\b/i,
  /\btutoring\b/i,
  /\b(?:english|spanish|esl)\s+conversation\b/i,
  /\bconversation\s+(?:group|class|club)\b/i,
  /\besl\b/i,
  /\btyping\s+course\b/i,
  /\b(?:tech|computer)\s+help\b/i,
  /\blap\s?sit\b/i,
  /\bbaby\s+(?:&|and)\s+me\b/i,
  /\bstay\s+(?:&|and)\s+play\b/i,
  /\bread\s+to\s+a\s+dog\b/i,
  // A class or workshop is a program, from anyone. "Master class" is the
  // exception: a public master class is a performance people buy tickets for.
  /(?<!\bmaster\s)\b(?:class|classes|course|workshop|workshops|lesson|lessons)\b/i,
];

/** On a city calendar these mark a drop-in program rather than an event. */
export const PROGRAM_WORDS_CITY: RegExp[] = [
  /\bclub\b/i,
  /\bopen\s+play\b/i,
  /\bmah\s?-?jong+g?\b/i,
  /\bscrabble\b/i,
  /\bchess\b/i,
  /\bbingo\b/i,
  /\bvolunteer/i,
  /\bfood\s+distribution\b/i,
  /\bleague\b/i,
  /\btea\s+dance\b/i,
  /\b(?:lap|recreation|rec)\s+swim\b/i,
  /\bopen\s+gym\b/i,
  /\bpickleball\b/i,
  /\b(?:yoga|zumba|tai\s+chi|fitness)\b/i,
  /\btherapy\s+dogs?\b/i,
  /\bseniors?\b/i,
];

export interface ProgramInput {
  title: string;
  source?: string | null;
}

/** Should this row fold into its day's "library and class programs" row? */
export function isLibraryOrClassProgram(t: ProgramInput): boolean {
  const title = t.title ?? "";
  if (isLibrarySource(t.source)) return true;
  if (PROGRAM_WORDS_ANY_SOURCE.some((re) => re.test(title))) return true;
  if (isProgramSource(t.source) && PROGRAM_WORDS_CITY.some((re) => re.test(title))) return true;
  return false;
}

/** The label on a day's programs row. */
export function programsLabel(n: number): string {
  return `${n} library and class ${n === 1 ? "program" : "programs"}`;
}

/** A day needs at least this many programs before they fold into one row. A
 *  lone program reads better as its own card than as "1 program". */
export const MIN_PROGRAMS_TO_COLLAPSE = 2;

export type FeedRow<T> =
  | { kind: "thing"; thing: T }
  | { kind: "programs"; dayKey: string; items: T[] };

/**
 * Fold each day's programs into one row, keeping every other row where it was.
 *
 * `dayOf` returns the item's day key (the SB calendar date) or null for an
 * undated item, which never folds. The programs row takes the place of the
 * day's first program in the input, so a list already ordered by score puts
 * the row where its best program would have been. Input order is otherwise
 * untouched.
 */
export function collapsePrograms<T extends { is_program?: boolean }>(
  items: T[],
  dayOf: (t: T) => string | null,
  min: number = MIN_PROGRAMS_TO_COLLAPSE,
): FeedRow<T>[] {
  const byDay = new Map<string, T[]>();
  for (const t of items) {
    if (!t.is_program) continue;
    const day = dayOf(t);
    if (!day) continue;
    (byDay.get(day) ?? byDay.set(day, []).get(day)!).push(t);
  }

  const out: FeedRow<T>[] = [];
  const placed = new Set<string>();
  for (const t of items) {
    const day = t.is_program ? dayOf(t) : null;
    const group = day ? byDay.get(day) : undefined;
    if (!day || !group || group.length < min) {
      out.push({ kind: "thing", thing: t });
      continue;
    }
    if (placed.has(day)) continue;
    placed.add(day);
    out.push({ kind: "programs", dayKey: day, items: group });
  }
  return out;
}
