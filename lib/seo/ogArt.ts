// lib/seo/ogArt.ts
//
// Rebuild Wave 4, task 10. A link preview shows the S06 painting under the
// dark scrim, so a shared link looks like the site. The preview renderer reads
// PNG and JPEG but not WebP, so the 1024 px painting is converted once per
// request to a 1200 by 630 JPEG. Read from disk when the file is there (local
// and built), otherwise from the site. Any failure returns null and the
// preview falls back to the colour backing: a picture never costs a preview.

import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { SITE_URL } from "@/lib/seo/site";

async function webpFor(pic: string): Promise<Uint8Array | null> {
  if (!/^[a-z0-9-]+$/.test(pic)) return null;
  try {
    return await readFile(join(process.cwd(), "public", "art", "1024", `${pic}.webp`));
  } catch {
    // Not bundled with this function; fetch the same file from the site.
  }
  try {
    const res = await fetch(`${SITE_URL}/art/1024/${pic}.webp`);
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null;
  } catch {
    return null;
  }
}

export async function ogArtDataUri(pic: string | null | undefined): Promise<string | null> {
  if (!pic) return null;
  const webp = await webpFor(pic);
  if (!webp) return null;
  try {
    const sharp = (await import("sharp")).default;
    const jpg = await sharp(webp).resize(1200, 630, { fit: "cover" }).jpeg({ quality: 80, mozjpeg: true }).toBuffer();
    return `data:image/jpeg;base64,${jpg.toString("base64")}`;
  } catch {
    return null;
  }
}
