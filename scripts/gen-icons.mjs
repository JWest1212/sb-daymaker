// scripts/gen-icons.mjs
//
// Rebuild Wave 3, task 2 (V10, V19). The app icon set: the arch with the sun in
// it, on ink. Drawn from the same geometry as components/brand/Mark.tsx, so the
// home screen icon and the mark on every page are one drawing.
//
//   node scripts/gen-icons.mjs
//
// Writes public/icon.svg, icon-192.png, icon-512.png, icon-maskable-512.png,
// apple-icon-180.png and app/favicon.ico (a 32px PNG inside an .ico wrapper).

import { writeFileSync } from "node:fs";
import sharp from "sharp";

// Kept in step with components/brand/Mark.tsx.
const ARCH_PATH = "M7.5 28V15.5a8.5 8.5 0 0 1 17 0V28";
const SUN = { cx: 16, cy: 19.6, r: 4.4 };
const HORIZON_PATH = "M11 24.6h10";

// From app/sbdaymaker_tokens.css.
const INK = "#403A36";
const WARM = "#E8BC6E";
const ARCH = "#FFFFFF";

/**
 * One icon. `inset` is how much of the square the drawing may use: 0.62 for a
 * plain icon, 0.5 for the maskable one (its outer ring may be cropped to a
 * circle), with `radius` for the rounded square of the plain icons.
 */
function svg({ size, inset, radius }) {
  const box = size * inset;
  const scale = box / 32;
  const off = (size - box) / 2;
  const bg = radius
    ? `<rect width="${size}" height="${size}" rx="${size * radius}" fill="${INK}"/>`
    : `<rect width="${size}" height="${size}" fill="${INK}"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
${bg}
<g transform="translate(${off} ${off + scale * 1.2}) scale(${scale})" fill="none">
<path d="${ARCH_PATH}" stroke="${ARCH}" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>
<circle cx="${SUN.cx}" cy="${SUN.cy}" r="${SUN.r}" fill="${WARM}"/>
<path d="${HORIZON_PATH}" stroke="${ARCH}" stroke-width="2.4" stroke-linecap="round"/>
</g>
</svg>`;
}

async function png(file, opts) {
  await sharp(Buffer.from(svg(opts))).png({ compressionLevel: 9 }).toFile(file);
  console.log("wrote", file);
}

writeFileSync("public/icon.svg", svg({ size: 64, inset: 0.7, radius: 0.22 }) + "\n");
console.log("wrote public/icon.svg");
await png("public/icon-192.png", { size: 192, inset: 0.62, radius: 0 });
await png("public/icon-512.png", { size: 512, inset: 0.62, radius: 0 });
await png("public/icon-maskable-512.png", { size: 512, inset: 0.5, radius: 0 });
await png("public/apple-icon-180.png", { size: 180, inset: 0.62, radius: 0 });

// favicon.ico: an ICO directory with one 32px PNG entry.
const fav = await sharp(Buffer.from(svg({ size: 32, inset: 0.78, radius: 0.22 }))).png().toBuffer();
const header = Buffer.alloc(6);
header.writeUInt16LE(0, 0);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(1, 4);
const entry = Buffer.alloc(16);
entry.writeUInt8(32, 0);
entry.writeUInt8(32, 1);
entry.writeUInt8(0, 2);
entry.writeUInt8(0, 3);
entry.writeUInt16LE(1, 4);
entry.writeUInt16LE(32, 6);
entry.writeUInt32LE(fav.length, 8);
entry.writeUInt32LE(22, 12);
writeFileSync("app/favicon.ico", Buffer.concat([header, entry, fav]));
console.log("wrote app/favicon.ico");
