// scripts/gen-icons.mjs
//
// The app icon set (December 4, 2026): Jim's painted icon, the roof red map pin
// with the "D" over the Santa Barbara coast. It replaced the Wave 3 arch on
// ink. Every size is made from the one source picture:
//
//   scripts/assets/app-icon-source.png   (180 x 180, the picture as Jim sent it)
//
//   node scripts/gen-icons.mjs
//
// Writes public/apple-icon-180.png (the iPhone and iPad Home Screen icon, the
// source's own pixels), icon-192.png and icon-512.png (Android and the install
// splash), icon-maskable-512.png (Android's shaped icons), and app/favicon.ico
// (16, 32 and 48 px). A larger source makes the 512 px sizes sharper: drop it
// in at the same path and run this again.

import { readFileSync, writeFileSync } from "node:fs";
import sharp from "sharp";

const SOURCE = "scripts/assets/app-icon-source.png";
const src = readFileSync(SOURCE);
const meta = await sharp(src).metadata();
console.log(`source ${meta.width} x ${meta.height}`);

const PNG = { compressionLevel: 9, adaptiveFiltering: true };

/** The whole picture at one size. Upscaling gets a light sharpen. */
function sized(size) {
  const img = sharp(src).removeAlpha().resize(size, size, { kernel: "lanczos3", fit: "cover" });
  return size > meta.width ? img.sharpen({ sigma: 0.6 }) : img;
}

async function write(file, size) {
  await sized(size).png(PNG).toFile(file);
  console.log("wrote", file);
}

await write("public/apple-icon-180.png", 180);
await write("public/icon-192.png", 192);
await write("public/icon-512.png", 512);

// Maskable: Android may crop the icon to a circle as small as 80% of its width,
// which would clip the top of the pin and its point. So the picture sits at 82%
// in the middle, and its edge pixels are carried out to the corners (softened,
// with the picture's own edge feathered into them): the sky runs on above, the
// sea below, with no seam and no frame.
{
  const S = 512;
  const inner = Math.round(S * 0.82);
  const pad = Math.round((S - inner) / 2);
  const feather = 14;
  const front = await sized(inner).png().toBuffer();
  const back = await sharp(front)
    .extend({ top: pad, left: pad, bottom: S - inner - pad, right: S - inner - pad, extendWith: "copy" })
    .blur(10)
    .png()
    .toBuffer();
  const mask = await sharp(
    Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${inner}" height="${inner}"><rect x="${feather}" y="${feather}" width="${inner - 2 * feather}" height="${inner - 2 * feather}" fill="#fff"/></svg>`,
    ),
  )
    .blur(feather / 2.5)
    .extractChannel(3)
    .toBuffer();
  const edged = await sharp(front).joinChannel(mask).png().toBuffer();
  await sharp(back)
    .composite([{ input: edged, left: pad, top: pad }])
    .removeAlpha()
    .png(PNG)
    .toFile("public/icon-maskable-512.png");
  console.log("wrote public/icon-maskable-512.png");
}

// favicon.ico: an ICO directory with 16, 32 and 48 px PNG entries.
{
  const sizes = [16, 32, 48];
  // Entries must be RGBA PNGs: the build's ICO decoder refuses plain RGB.
  const pngs = await Promise.all(sizes.map((s) => sized(s).ensureAlpha().png(PNG).toBuffer()));
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(sizes.length, 4);
  let offset = 6 + 16 * sizes.length;
  const entries = sizes.map((s, i) => {
    const e = Buffer.alloc(16);
    e.writeUInt8(s, 0);
    e.writeUInt8(s, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(pngs[i].length, 8);
    e.writeUInt32LE(offset, 12);
    offset += pngs[i].length;
    return e;
  });
  writeFileSync("app/favicon.ico", Buffer.concat([header, ...entries, ...pngs]));
  console.log("wrote app/favicon.ico");
}
