// lib/home/cardFacts.ts
//
// Rebuild Wave 3, task 3 (X8). Facts first on cards.
//
// A card's last line is the description only when it adds something the title
// and venue do not already say. Otherwise it is the facts a person decides on:
// the price, an age limit, or "Free". The full description stays on the event
// page. Pure, so the card, the email (Wave 5) and the tests share one rule.

import { cleanText } from "@/lib/text/stripEmDash";

const STOP = new Set([
  "a", "an", "the", "and", "or", "of", "at", "in", "on", "for", "with", "to", "by",
  "is", "are", "be", "this", "that", "it", "its", "from", "as", "your", "you", "our",
  "join", "us", "event", "events", "come", "enjoy", "presents", "featuring", "live",
  "santa", "barbara", "sb",
]);

function words(s: string | null | undefined): string[] {
  return (s ?? "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 1 && !STOP.has(w));
}

/** Fewer content words than this and a description says nothing new. */
const MIN_NEW_WORDS = 3;

/**
 * True when the description adds something: it is not empty, not the title or
 * the venue said again, and it carries at least three content words that are in
 * neither of them.
 */
export function descriptionAddsSomething(
  description: string | null | undefined,
  title: string,
  venue: string | null | undefined,
): boolean {
  const d = (description ?? "").trim();
  if (!d) return false;
  const known = new Set([...words(title), ...words(venue)]);
  const dWords = words(d);
  if (dWords.length === 0) return false;
  const fresh = dWords.filter((w) => !known.has(w));
  if (fresh.length < MIN_NEW_WORDS) return false;
  // Mostly the title again, with a word or two added.
  return fresh.length / dWords.length >= 0.4;
}

export interface FactsInput {
  title: string;
  blurb: string | null;
  free: boolean | null;
  price_note: string | null;
  price_band: string | null;
  is_21_plus: boolean;
}

/** The price a card states: the written note, "Free", or the band. Null when
 *  nothing is known (a card never says "Check site"). */
export function cardPrice(t: Pick<FactsInput, "free" | "price_note" | "price_band">): string | null {
  const note = t.price_note?.trim();
  if (note) return cleanText(note) ?? note;
  if (t.free) return "Free";
  if (t.price_band) return t.price_band;
  return null;
}

/** A description that opens by restating the title ("Ensemble Theatre Company
 *  presents RENT. The musical..."): that opening sentence goes, and the rest
 *  is judged on its own. */
export function withoutTitleEcho(description: string, title: string, venue: string | null): string {
  const m = description.match(/^(.+?[.!?])\s+(\S[\s\S]*)$/);
  if (!m) return description;
  const known = new Set([...words(title), ...words(venue)]);
  const first = words(m[1]);
  if (first.length === 0) return description;
  const fresh = first.filter((w) => !known.has(w)).length;
  return fresh === 0 ? m[2] : description;
}

/** The card's last line: the description when it adds something, otherwise the
 *  price and age limit ("$25 · 21+", "Free"). Empty when there is nothing. */
export function cardFactsLine(t: FactsInput, venue: string | null): string {
  const blurb = withoutTitleEcho(cleanText(t.blurb) ?? "", t.title, venue);
  if (descriptionAddsSomething(blurb, t.title, venue)) return blurb;
  return [cardPrice(t), t.is_21_plus ? "21+" : null].filter(Boolean).join(" · ");
}
