// lib/edition/art.ts
//
// Rebuild Wave 5, task 3 (E7). The best four carry the same event art as the
// site. The site serves it as WebP, which some mail apps (Outlook on Windows)
// do not show, so each picture is converted once to a JPEG and kept in the
// public edition-media bucket: art/<picture>-wide.jpg (640 by 360, for the
// lead) and art/<picture>-square.jpg (240 by 240, for the other three). The
// next edition that uses the same picture finds it there.
//
// This replaces the old step that copied Google and other outside photos into
// the bucket (Wave 5, task 14): the email no longer carries outside photos.
//
// If anything fails, the picture's WebP address on the site is used, so a
// trouble with the bucket never stops an edition.

import type { SupabaseClient } from "@supabase/supabase-js";

const BUCKET = "edition-media";

export type ArtShape = "wide" | "square";
const SIZE: Record<ArtShape, { width: number; height: number }> = {
  wide: { width: 640, height: 360 },
  square: { width: 240, height: 240 },
};

/** The site's own copy, the fallback. */
export function siteArtUrl(siteUrl: string, pic: string): string {
  return `${siteUrl}/art/1024/${pic}.webp`;
}

/** Reads the WebP bytes for a picture: from disk in the worker, over the
 *  network on the server. */
export type ArtSource = (pic: string) => Promise<Uint8Array | null>;

export function artFromDisk(root: string): ArtSource {
  return async (pic) => {
    const { readFile } = await import("node:fs/promises");
    const { join } = await import("node:path");
    try {
      return await readFile(join(root, "public", "art", "1024", `${pic}.webp`));
    } catch {
      return null;
    }
  };
}

export function artFromSite(siteUrl: string): ArtSource {
  return async (pic) => {
    try {
      const res = await fetch(siteArtUrl(siteUrl, pic), { signal: AbortSignal.timeout(15_000) });
      if (!res.ok) return null;
      return new Uint8Array(await res.arrayBuffer());
    } catch {
      return null;
    }
  };
}

const PIC_RE = /^[a-z0-9_-]+$/;

/** An email-safe image URL for a picture key. */
export async function emailArtUrl(
  sb: SupabaseClient,
  pic: string,
  shape: ArtShape,
  source: ArtSource,
  siteUrl: string,
): Promise<string> {
  const fallback = siteArtUrl(siteUrl, pic);
  if (!PIC_RE.test(pic)) return fallback;
  const name = `${pic}-${shape}.jpg`;
  const path = `art/${name}`;
  const { data: pub } = sb.storage.from(BUCKET).getPublicUrl(path);
  try {
    const { data: found } = await sb.storage.from(BUCKET).list("art", { search: name, limit: 5 });
    if (found?.some((f) => f.name === name)) return pub.publicUrl;
    const webp = await source(pic);
    if (!webp) return fallback;
    const sharp = (await import("sharp")).default;
    const jpg = await sharp(webp)
      .resize({ ...SIZE[shape], fit: "cover", position: "centre" })
      .flatten({ background: "#ffffff" })
      .jpeg({ quality: 78, mozjpeg: true })
      .toBuffer();
    const { error } = await sb.storage.from(BUCKET).upload(path, jpg, {
      contentType: "image/jpeg",
      upsert: true,
      cacheControl: "31536000",
    });
    return error ? fallback : pub.publicUrl;
  } catch {
    return fallback;
  }
}
