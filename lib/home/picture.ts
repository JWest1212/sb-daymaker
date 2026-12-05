// lib/home/picture.ts
//
// Rebuild Wave 3, task 3. A card's picture: the illustrated set in public/art,
// chosen by lib/art/pick.ts (subject by rules, variant by id, day or night by
// start time). Served as small WebP files, so a card costs one short <img> tag.

import type { Thing } from "@/lib/things";
import { areaForThing } from "@/lib/areas";
import { artFor, artSrc, hasOwnArt, variantCount, type ArtPic } from "@/lib/art/pick";

export type PicInput = Pick<
  Thing,
  "id" | "title" | "type" | "happening_category" | "activities" | "neighborhood" | "nearby_zone" | "starts_at"
> & { all_day?: boolean | null; blurb?: string | null; art_variant?: string | null };

function input(t: PicInput) {
  return {
    id: t.id,
    title: t.title,
    type: t.type,
    happening_category: t.happening_category,
    activities: t.activities,
    area: areaForThing(t),
    starts_at: t.starts_at,
    all_day: t.all_day ?? null,
    blurb: t.blurb ?? null,
    art_variant: t.art_variant ?? null,
  };
}

export function pictureFor(t: PicInput, bump = 0): ArtPic {
  return artFor(input(t), bump);
}

/** Rebuild Wave 5 (E3): something about the row names its picture. */
export function hasPicture(t: PicInput): boolean {
  return hasOwnArt(input(t));
}

export function pictureVariants(t: PicInput): number {
  return variantCount(input(t));
}

export function pictureSrc(pic: ArtPic, size: 256 | 1024 = 256): string {
  return artSrc(pic, size);
}

/** Rebuild Wave 4 (section 6.4, step 1). The art file for a row, ready for an
 *  <img src>: every public picture slot uses this, never a stored photo. */
export function artUrlFor(t: PicInput, size: 256 | 1024 = 256, bump = 0): string {
  return artSrc(artFor(input(t), bump), size);
}

/** Rebuild Wave 4 (acceptance: no two neighbouring cards share a picture).
 *  The art file for each row of a list, in order, stepping a row to its next
 *  variant when it would repeat the row above and the subject has another.
 *  The same rule the home feed applies (lib/home/feed.ts buildHorizon). */
export function artUrlsFor(list: PicInput[], size: 256 | 1024 = 256): Map<string, string> {
  const out = new Map<string, string>();
  let prev: ArtPic | null = null;
  for (const t of list) {
    let pic = pictureFor(t);
    const n = pictureVariants(t);
    for (let bump = 1; pic === prev && bump < n; bump++) pic = pictureFor(t, bump);
    out.set(t.id, artSrc(pic, size));
    prev = pic;
  }
  return out;
}
