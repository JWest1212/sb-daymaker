#!/usr/bin/env node
// Color exploration, round 1: the 36 palettes (6 families x 6 variants).
//
// Design exploration only. Nothing here changes the app's tokens or art.
//
// Each palette has six roles: ocean, mountain, stucco, roof, sun, ink.
// This script checks ink on stucco in code (WCAG contrast, must be 4.5 to 1
// or better) and darkens any ink that fails, then adds two derived colors:
//   ridge      the mountain green deepened until it reaches 3 to 1 on stucco,
//              so a thin ridge line in a logo stays visible
//   oceanText  ocean deepened only if needed to reach 4.5 to 1 on a white
//              card, for small accent text such as a card's when line
// and writes docs/rebuild-dec-2026/color-explore/round-1/palettes.json.
//
// Usage: node scripts/color-explore/palettes.mjs

import { writeFile, mkdir } from "node:fs/promises";

export const FAMILIES = {
  1: { name: "Postcard classic", lead: "the four colors in even balance on a warm stucco white" },
  2: { name: "Ocean led", lead: "bright mid blues do the most work, terracotta is the accent" },
  3: { name: "Terracotta led", lead: "roof red does the most work, blue is the accent" },
  4: { name: "Sage and stucco", lead: "the lightest and airiest, light mountain green and white dominate" },
  5: { name: "Golden hour", lead: "the four colors warmed by late sun, with peach or gold in the sky" },
  6: { name: "Travel poster", lead: "the most saturated and confident, like a mid-century California travel poster" },
};

// [id, name, ocean, mountain, stucco, roof, sun, ink]
const RAW = [
  // 1 Postcard classic: balance; vary saturation, blue, red, white, ink.
  ["1A", "Mission postcard", "#2E7DB5", "#D3E6CC", "#FBF5EA", "#C2563B", "#F2B23A", "#3B2B21"],
  ["1B", "Sea and tile", "#3B8CC2", "#DCEBD3", "#FDF8EF", "#B9472F", "#F5BE4B", "#1F4A4D"],
  ["1C", "Faded postcard", "#5B95BD", "#DDE8D6", "#FAF6EE", "#C46F55", "#EBC06A", "#3D3A38"],
  ["1D", "Bright postcard", "#1F86C9", "#CDE8C4", "#FFF8EC", "#D24E2E", "#FFB833", "#33261D"],
  ["1E", "Cool white postcard", "#2D86BF", "#D6EAD8", "#F8F7F2", "#BF4E3A", "#F0A93A", "#263F44"],
  ["1F", "Adobe postcard", "#3487B5", "#D9E5C5", "#F9EFDD", "#B4512F", "#E9A23B", "#45311F"],
  // 2 Ocean led: cerulean, teal and cobalt; never navy.
  ["2A", "Cerulean and clay", "#1E90D6", "#D5ECD9", "#F9F7F1", "#CF5B3A", "#F6C04A", "#23413F"],
  ["2B", "Teal harbor", "#1B9AAA", "#D8EEDD", "#F8F6EF", "#C9583C", "#F4B942", "#1D3B3D"],
  ["2C", "Cobalt and brick", "#2F6FD0", "#DDEBD7", "#FAF8F2", "#B94A32", "#F5B53C", "#3A3A3C"],
  ["2D", "Lagoon", "#4FA9DE", "#DCF0E2", "#FBFAF5", "#D9694A", "#F7C75A", "#2B4A52"],
  ["2E", "Bright surf", "#0E8FE0", "#CFEAD6", "#FFFDF7", "#E0573A", "#FFC23D", "#36291F"],
  ["2F", "Deep teal sea", "#0F8C8C", "#D4EBDC", "#F7F4EC", "#C65A3E", "#EFB44A", "#3C3A36"],
  // 3 Terracotta led: clay orange, brick and coral.
  ["3A", "Clay and sky", "#3D93C9", "#DCE9D2", "#FBF3E7", "#D0683F", "#F4B545", "#3E2A1F"],
  ["3B", "Brick and bay", "#3389BE", "#D9E6CF", "#F8F1E6", "#A9432E", "#E8A93C", "#352620"],
  ["3C", "Coral and cerulean", "#2A95CF", "#DDEED8", "#FDF7EF", "#E2694F", "#F7C352", "#2C3F42"],
  ["3D", "Soft terracotta", "#5A9AC2", "#E0EAD9", "#FAF5EC", "#C27A5D", "#E8BC6E", "#403A36"],
  ["3E", "Red tile bright", "#1D86C4", "#D2E8C8", "#FFF7EA", "#D9512C", "#FFB02E", "#3A241A"],
  ["3F", "Rosy clay", "#3F8FB8", "#DFEBDA", "#FBF4EE", "#CC5F4E", "#F2B556", "#1F4644"],
  // 4 Sage and stucco: lightest and airiest.
  ["4A", "Sage and stucco", "#6AAED6", "#DCEBD6", "#FBF9F3", "#D2785A", "#F3C76A", "#33433C"],
  ["4B", "Morning sage", "#7DB8DA", "#E2EFDD", "#FCFBF7", "#D98B6E", "#F5D27E", "#3E4A45"],
  ["4C", "Eucalyptus", "#5CA4C4", "#D4E7D3", "#F9F8F2", "#C8704F", "#EDBE62", "#2E4440"],
  ["4D", "Linen and sage", "#6FA8CF", "#DDE8CF", "#FAF4E8", "#CB7656", "#EFBE68", "#463A2F"],
  ["4E", "Coastal mist", "#8BC0DD", "#E4F1E6", "#F9FAF7", "#DB8C73", "#F2D48A", "#3D4447"],
  ["4F", "Bright sage", "#4FA3D8", "#D6EBCF", "#FCFAF3", "#D9643F", "#F6C24A", "#2F3B35"],
  // 5 Golden hour: warmed by late sun, peach or gold in the sky.
  ["5A", "Golden hour", "#3D8DC0", "#E0E8C8", "#FCF1E2", "#CF5D3C", "#F5A947", "#3F2A1E"],
  ["5B", "Peach sky", "#4A93C2", "#E3EBCF", "#FDF2E8", "#D0644A", "#F7A97E", "#43291F"],
  ["5C", "Honey light", "#3286B8", "#DCE6C2", "#FBF0DC", "#C2522F", "#F2B33A", "#3A2A18"],
  ["5D", "Apricot and teal", "#2F8DBA", "#E2EBCF", "#FDF0E3", "#DB6A43", "#F9A05A", "#2A403E"],
  ["5E", "Soft gold", "#5C98BE", "#E1E8D0", "#FAF2E6", "#C57759", "#E8B967", "#48403A"],
  ["5F", "Sunset tile", "#2A7FBF", "#DDE6C3", "#FCEEDD", "#C8452E", "#F59A3B", "#36221A"],
  // 6 Travel poster: most saturated and confident.
  ["6A", "Travel poster", "#0A7FD1", "#C8E6BE", "#FBF3E3", "#D9442A", "#FFB21F", "#2B2119"],
  ["6B", "Riviera poster", "#0093C9", "#C4E8C9", "#FFF6E6", "#E1502F", "#FFC21A", "#1E3B3F"],
  ["6C", "Cobalt poster", "#1F64D6", "#CDE7C3", "#FAF5EA", "#D84A2B", "#FFB520", "#2E2E30"],
  ["6D", "Teal poster", "#009C9A", "#C9EAD2", "#FCF4E4", "#E35A35", "#FFBE2E", "#2A2620"],
  ["6E", "Coral poster", "#1290D8", "#CBEBC9", "#FFF4E8", "#F05A45", "#FFC33A", "#33261F"],
  ["6F", "Citrus poster", "#0E86C8", "#D0EAB8", "#FDF6E3", "#CF3F25", "#FF9F1C", "#24352F"],
];

// The live palette today, for the "Now" comparison (tokens.css and the art
// style lock's color words).
export const NOW = {
  tokens: { ground: "#F4F7FA", surface: "#FFFFFF", ink: "#0E2238", accent: "#0B6BCB", warm: "#F2A33A", muted: "#5B6B7C" },
  artWords: "deep Pacific blue, navy, warm white, sun gold and roof-tile red",
};

// ---- color math ----------------------------------------------------------

const hexToRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgbToHex = (rgb) => "#" + rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("").toUpperCase();
const lin = (c) => ((c /= 255) <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const luminance = (h) => {
  const [r, g, b] = hexToRgb(h).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
export const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

function rgbToHsl([r, g, b]) {
  (r /= 255), (g /= 255), (b /= 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}
function hslToRgb([h, s, l]) {
  if (s === 0) return [l * 255, l * 255, l * 255];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
  const f = (t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return [f(h + 1 / 3) * 255, f(h) * 255, f(h - 1 / 3) * 255];
}

// Lower lightness (keeping hue) until the color reaches `target` contrast on `ground`.
function deepen(hex, ground, target, satScale = 1) {
  let [h, s, l] = rgbToHsl(hexToRgb(hex));
  s = Math.min(1, s * satScale);
  let out = rgbToHex(hslToRgb([h, s, l]));
  while (contrast(out, ground) < target && l > 0.02) {
    l -= 0.01;
    out = rgbToHex(hslToRgb([h, s, l]));
  }
  return out;
}

// ---- build ---------------------------------------------------------------

export function buildPalettes() {
  const fixes = [];
  const palettes = RAW.map(([id, name, ocean, mountain, stucco, roof, sun, ink]) => {
    const family = Number(id[0]);
    let inkOut = ink;
    if (contrast(ink, stucco) < 4.5) {
      inkOut = deepen(ink, stucco, 4.5);
      fixes.push(`${id} ink ${ink} -> ${inkOut}`);
    }
    const roles = { ocean, mountain, stucco, roof, sun, ink: inkOut };
    // Scale saturation down as it darkens so the ridge stays a sage green
    // rather than turning into a loud grass green.
    const ridge = deepen(mountain, stucco, 3, 0.45);
    const oceanText = contrast(ocean, "#FFFFFF") >= 4.5 ? ocean : deepen(ocean, "#FFFFFF", 4.5);
    return {
      id,
      name,
      label: `${id} ${name}`,
      family,
      familyName: FAMILIES[family].name,
      roles,
      derived: { ridge, oceanText },
      checks: {
        inkOnStucco: +contrast(inkOut, stucco).toFixed(2),
        inkOnWhite: +contrast(inkOut, "#FFFFFF").toFixed(2),
        oceanOnWhite: +contrast(ocean, "#FFFFFF").toFixed(2),
        oceanTextOnWhite: +contrast(oceanText, "#FFFFFF").toFixed(2),
        ridgeOnStucco: +contrast(ridge, stucco).toFixed(2),
        roofOnStucco: +contrast(roof, stucco).toFixed(2),
      },
    };
  });
  return { palettes, fixes };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { palettes, fixes } = buildPalettes();
  const bad = palettes.filter((p) => p.checks.inkOnStucco < 4.5);
  if (bad.length) throw new Error(`Ink fails on ${bad.map((p) => p.id).join(", ")}`);
  const out = "docs/rebuild-dec-2026/color-explore/round-1";
  await mkdir(out, { recursive: true });
  const doc = {
    _about:
      "Color exploration round 1. 36 palettes, 6 families x 6 variants. Roles: ocean (blue), mountain (very light green), stucco (white, the main ground), roof (terracotta red), sun (small warm accent), ink (lettering and outlines). derived.ridge = mountain deepened to 3:1 on stucco for thin logo lines. derived.oceanText = ocean deepened only if needed to reach 4.5:1 on white for small accent text. checks = WCAG contrast ratios computed in scripts/color-explore/palettes.mjs.",
    families: FAMILIES,
    now: NOW,
    inkFixes: fixes,
    palettes,
  };
  await writeFile(`${out}/palettes.json`, JSON.stringify(doc, null, 2) + "\n");
  console.log(`${palettes.length} palettes written. Ink fixes: ${fixes.length ? fixes.join("; ") : "none needed"}`);
  console.log("id  inkOnStucco  oceanOnWhite  oceanText  ridge    ridgeOnStucco");
  for (const p of palettes)
    console.log(
      `${p.id}  ${String(p.checks.inkOnStucco).padEnd(11)}  ${String(p.checks.oceanOnWhite).padEnd(12)}  ${p.derived.oceanText}${p.derived.oceanText !== p.roles.ocean ? "*" : " "}  ${p.derived.ridge}  ${p.checks.ridgeOnStucco}`,
    );
}
