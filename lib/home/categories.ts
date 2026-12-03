// lib/home/categories.ts
//
// Rebuild Wave 3, task 4 (X3, V14). The home page's category chips: one row,
// one tap filters, no sheet. Built on the Activity vocabulary the nightly job
// already writes (things.activities), plus Free. A chip with nothing in the
// current list is hidden (Rebuild Wave 1, task 10).

import { ACTIVITY_BY_KEY, type ActivityKey } from "@/lib/activities";

export type CategoryKey = ActivityKey | "free";

export interface Category {
  key: CategoryKey;
  label: string;
}

/** In the order shown, busiest first (December 2026 counts). Labels are the
 *  Activity labels (CLAUDE.md §8 rule 12). All of them filter; the row shows
 *  the first CHIP_ROW_MAX that have anything in the current list. */
const ORDER: CategoryKey[] = [
  "live-music",
  "arts-galleries",
  "film-talks",
  "community-festivals",
  "free",
  "food-drink",
  "outdoors",
  "wellness-fitness",
  "markets",
  "family-kids",
  "nightlife",
];

/** X3: about eight chips after Area, in one row. */
export const CHIP_ROW_MAX = 8;

export const CATEGORIES: Category[] = ORDER.map((key) => ({
  key,
  label: key === "free" ? "Free" : ACTIVITY_BY_KEY[key].label,
}));

export const CATEGORY_BY_KEY: Record<CategoryKey, Category> = Object.fromEntries(
  CATEGORIES.map((c) => [c.key, c]),
) as Record<CategoryKey, Category>;

export function isCategoryKey(s: string | null | undefined): s is CategoryKey {
  return !!s && s in CATEGORY_BY_KEY;
}

/** The categories a thing counts under. */
export function categoriesOf(t: { activities: ActivityKey[]; free: boolean | null }): CategoryKey[] {
  const out: CategoryKey[] = t.activities.filter((a) => a in CATEGORY_BY_KEY);
  if (t.free) out.push("free");
  return out;
}
