#!/usr/bin/env node
// Style exploration, round 1: the phone review page and two saved sheets.
//
// Writes docs/rebuild-dec-2026/style-explore/round-1/index.html (phone first,
// one column) and, unless --no-sheets, renders it wide with Chromium into
//   sheets/styles-1.jpg  (S01 to S08)   sheets/styles-2.jpg  (S09 to S16)
// Run python3 scripts/style-explore/finish_art.py first (it makes art/web/).
// Design exploration only: nothing here touches the live app.
//
// Usage: node scripts/style-explore/build-page.mjs [--no-sheets]

import { writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { STYLES, SUBJECTS, COLORS } from "./generate.mjs";

const ROOT = "docs/rebuild-dec-2026/style-explore/round-1";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const ORDER = ["market", "coast", "wine", "stage"];
const PICKS = JSON.parse(process.env.PICKS || "{}");

const style = (s, i) => `
    <article class="st" id="${s.id}" data-sheet="${i < 8 ? 1 : 2}">
      <header><h2><span class="sid">${s.id}</span> ${esc(s.name)}</h2>${PICKS[s.id] ? `<span class="pick">Claude’s pick ${PICKS[s.id]}</span>` : ""}</header>
      <p class="how">${esc(s.style)}</p>
      <div class="grid">${ORDER.map((k) => `
        <figure><img src="art/web/${s.id}-${k}.jpg" alt="${esc(s.name)}: ${esc(SUBJECTS[k].name)}" loading="lazy"><figcaption>${esc(SUBJECTS[k].name)}</figcaption></figure>`).join("")}
      </div>
    </article>`;

const CSS = `
:root { --page: #FFF8EC; --card: #FFFFFF; --ink: #33261D; --soft: #6B5D52; --line: #EADFCF; --accent: #1A73AD; color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--page); color: var(--ink); font-family: Figtree, system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.45; }
main { max-width: 520px; margin: 0 auto; padding: 16px 16px 48px; }
h1 { font-size: 26px; line-height: 1.2; margin: 8px 0; text-wrap: balance; }
.intro p { color: var(--soft); margin: 0 0 12px; font-size: 15px; }
.styles { display: grid; gap: 20px; margin-top: 20px; }
.st { background: var(--card); border: 1px solid var(--line); border-radius: 18px; padding: 16px; }
.st header { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
.st h2 { margin: 0; font-size: 20px; line-height: 1.25; }
.sid { font-weight: 800; margin-right: 4px; color: var(--accent); }
.pick { font-size: 12px; font-weight: 700; white-space: nowrap; border: 1.5px solid var(--ink); border-radius: 999px; padding: 2px 8px; }
.how { color: var(--soft); font-size: 14px; margin: 6px 0 12px; }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
figure { margin: 0; }
.grid img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 12px; }
figcaption { font-size: 12px; font-weight: 600; color: var(--soft); margin-top: 3px; }
footer { color: var(--soft); font-size: 13px; margin-top: 32px; }
body.sheet main { max-width: none; width: 1240px; padding: 28px; }
body.sheet .intro p, body.sheet footer, body.sheet .st:not(.on) { display: none; }
body.sheet h1 { font-size: 30px; margin: 0 0 4px; }
body.sheet .styles { grid-template-columns: 1fr 1fr; gap: 22px; margin-top: 16px; }
body.sheet .how { display: none; }
body.sheet .grid { grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 10px; }
body.sheet figcaption { display: none; }
`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>SB Daymaker art styles, round 1</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<main>
  <div class="intro">
    <h1>SB Daymaker art styles, round 1</h1>
    <p>Sixteen different ways to draw Santa Barbara, each shown on four card subjects: a farmers market, the coast, wine at dusk and live music at dusk. Design exploration only; nothing on the site has changed.</p>
    <p>Every style keeps the colors from the color round: ${esc(COLORS.replace(/\s*\(about #[0-9A-F]{6}\)/g, ""))}</p>
  </div>
  <div class="styles">${STYLES.map(style).join("")}
  </div>
  <footer>Made December 3, 2026. Full-size pictures: art/. Every try: art/attempts/. Prompts: ledger.jsonl.</footer>
</main>
<script>
  (function () {
    var s = new URLSearchParams(location.search).get("sheet");
    if (!s) return;
    document.body.classList.add("sheet");
    document.querySelectorAll('.st[data-sheet="' + s + '"]').forEach(function (e) { e.classList.add("on"); });
    document.querySelectorAll("img").forEach(function (i) { i.loading = "eager"; });
  })();
</script>
</body>
</html>
`;

if (/[\u2013\u2014]/.test(html)) throw new Error("an en or em dash slipped into the page");
await writeFile(join(ROOT, "index.html"), html);
console.log(`wrote ${ROOT}/index.html`);

if (!process.argv.includes("--no-sheets")) {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  await mkdir(join(ROOT, "sheets"), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 }, deviceScaleFactor: 2 });
  for (const n of [1, 2]) {
    await page.goto(`file://${resolve(ROOT, "index.html")}?sheet=${n}`, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].filter((i) => i.offsetParent).map((i) => (i.complete ? 0 : new Promise((r) => (i.onload = i.onerror = r)))));
    });
    const out = join(ROOT, "sheets", `styles-${n}.jpg`);
    await page.screenshot({ path: out, fullPage: true, type: "jpeg", quality: 88 });
    console.log("saved", out);
  }
  await browser.close();
}
