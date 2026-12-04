// lib/home/picture.ts
//
// Rebuild Wave 3, task 3. A card's picture: the illustrated set in public/art,
// chosen by lib/art/pick.ts (subject by rules, variant by id, day or night by
// start time). Served as small WebP files, so a card costs one short <img> tag.

import type { Thing } from "@/lib/things";
import { areaForThing } from "@/lib/areas";
import { artFor, artSrc, hasOwnArt, variantCount, type ArtPic } from "@/lib/art/pick";

type PicInput = Pick<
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
