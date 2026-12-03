#!/usr/bin/env node
// Builds the round 1 review pages from the generated PNGs:
//   <dir>/index.html          phone-first contact page, grouped by territory
//   <dir>/round-1-sheet.png   one labeled grid of all 24 (4 variations x 6 territories)
//
// Reads <dir>/review.json (Claude's pass or fail notes) and <dir>/ledger.jsonl
// (for the spend line). Design exploration only; nothing here touches the app.
//
// Usage: node scripts/logo-explore/build-sheet.mjs [--dir docs/rebuild-dec-2026/logo/round-1]

import { readFile, writeFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { createRequire } from "node:module";
import { TERRITORIES, VARIATIONS } from "./generate.mjs";

const PRICE_PER_IMAGE = 0.134; // Nano Banana Pro, 1K output, Google pricing page, Dec 2026

const i = process.argv.indexOf("--dir");
const dir = i > -1 ? process.argv[i + 1] : "docs/rebuild-dec-2026/logo/round-1";

const review = JSON.parse(await readFile(join(dir, "review.json"), "utf8"));
const ledger = (await readFile(join(dir, "ledger.jsonl"), "utf8"))
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const billed = ledger.filter((l) => l.ok || l.billable).length;
const spend = (billed * PRICE_PER_IMAGE).toFixed(2);
const failing = Object.entries(review).filter(([id, r]) => id !== "_about" && r.status === "fail");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// Shared tokens, mirrored from Core Project Files/sbdaymaker_tokens.css.
const TOKENS = `
  --ground: #F4F7FA; --surface: #FFFFFF; --ink: #0E2238; --muted: #5B6B7C;
  --rule: #E1E7EE; --accent: #0B6BCB; --danger: #B42318; --danger-soft: #FDECEA;
  --font: "Figtree", system-ui, -apple-system, "Segoe UI", sans-serif;`;

// ---- index.html ---------------------------------------------------------

function card(id, t, v) {
  const r = review[id] || {};
  const fail = r.status === "fail";
  const src = `${id}.png`;
  return `
    <article class="card${fail ? " is-fail" : ""}" id="${id}">
      <header class="card-head">
        <span class="id">${id}</span>
        <span class="meta"><strong>${esc(t.name)}</strong><br>${esc(v.label)}</span>
      </header>
      ${fail ? `<p class="flag">Still fails: ${esc(r.note)}</p>` : r.note ? `<p class="note">${esc(r.note)}</p>` : ""}
      <img class="large" src="${src}" alt="${id}, ${esc(t.name)}, ${esc(v.label)}" width="1024" height="1024" loading="lazy">
      <div class="sizes">
        <figure><img src="${src}" width="64" height="64" alt="" loading="lazy"><figcaption>64px</figcaption></figure>
        <figure><img src="${src}" width="32" height="32" alt="" loading="lazy"><figcaption>32px</figcaption></figure>
      </div>
      <div class="navy" aria-label="${id} white on navy">
        <img src="${src}" alt="" loading="lazy">
      </div>
      <p class="caption">White on navy #0E2238 (CSS invert, no new image)</p>
    </article>`;
}

const sections = Object.entries(TERRITORIES)
  .map(
    ([t, terr]) => `
  <section class="territory" id="t-${t}">
    <h2><span class="letter">${t}</span> ${esc(terr.name)}</h2>
    <p class="brief">${esc(terr.symbol.charAt(0).toUpperCase() + terr.symbol.slice(1))}</p>
    ${Object.entries(VARIATIONS)
      .map(([v, varn]) => card(`${t}${v}`, terr, varn))
      .join("")}
  </section>`,
  )
  .join("");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Logo Round 1</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  :root {${TOKENS}
    color-scheme: light;
  }
  * { box-sizing: border-box; }
  html { -webkit-text-size-adjust: 100%; }
  body { margin: 0; background: var(--ground); color: var(--ink); font-family: var(--font); line-height: 1.5; }
  main { max-width: 560px; margin: 0 auto; padding: 20px 16px 64px; }
  h1 { font-size: 1.5rem; line-height: 1.2; margin: 0 0 8px; }
  .lede { color: var(--muted); font-size: 0.875rem; margin: 0 0 12px; }
  .legend { list-style: none; padding: 0; margin: 0 0 12px; font-size: 0.875rem; }
  .legend li { padding: 2px 0; }
  .legend b { display: inline-block; width: 1.25em; }
  .status { font-size: 0.875rem; background: var(--surface); border: 1px solid var(--rule); border-radius: 12px; padding: 10px 12px; margin: 0 0 16px; }
  .status a { color: var(--accent); }
  nav.jump { position: sticky; top: 0; z-index: 2; display: flex; gap: 8px; padding: 8px 0; background: var(--ground); overflow-x: auto; }
  nav.jump a { flex: 0 0 auto; min-width: 44px; min-height: 44px; display: grid; place-items: center; border: 1px solid var(--rule); border-radius: 999px; background: var(--surface); color: var(--ink); font-weight: 700; text-decoration: none; }
  .territory { padding-top: 16px; scroll-margin-top: 60px; }
  h2 { font-size: 1.25rem; margin: 8px 0 4px; display: flex; align-items: center; gap: 10px; }
  .letter { display: inline-grid; place-items: center; width: 32px; height: 32px; border-radius: 8px; background: var(--ink); color: var(--surface); font-size: 1rem; }
  .brief { color: var(--muted); font-size: 0.875rem; margin: 0 0 12px; }
  .card { background: var(--surface); border: 1px solid var(--rule); border-radius: 16px; padding: 14px; margin: 0 0 16px; scroll-margin-top: 60px; }
  .card.is-fail { border-color: var(--danger); }
  .card-head { display: flex; align-items: center; gap: 12px; margin-bottom: 10px; }
  .id { font-size: 1.5rem; font-weight: 700; line-height: 1; }
  .meta { font-size: 0.875rem; color: var(--muted); line-height: 1.35; }
  .meta strong { color: var(--ink); font-weight: 600; }
  .flag { margin: 0 0 10px; padding: 8px 10px; border-radius: 8px; background: var(--danger-soft); color: var(--danger); font-size: 0.875rem; font-weight: 600; }
  .note { margin: 0 0 10px; color: var(--muted); font-size: 0.875rem; }
  img.large { display: block; width: 100%; height: auto; border: 1px solid var(--rule); border-radius: 8px; }
  .sizes { display: flex; align-items: flex-end; gap: 20px; margin: 12px 0; }
  .sizes figure { margin: 0; display: flex; flex-direction: column; align-items: center; gap: 4px; }
  .sizes img { display: block; border: 1px solid var(--rule); }
  figcaption, .caption { font-size: 0.75rem; color: var(--muted); }
  /* White on navy: invert turns the art white on black, then screen blends the
     black away into the navy ground. No second image file is needed. */
  .navy { background: var(--ink); border-radius: 8px; overflow: hidden; isolation: isolate; }
  .navy img { display: block; width: 100%; height: auto; filter: invert(1); mix-blend-mode: screen; }
  .caption { margin: 6px 0 0; }
</style>
</head>
<body>
<main>
  <h1>SB Daymaker logo, round 1</h1>
  <p class="lede">24 concepts from Nano Banana Pro (gemini-3-pro-image-preview), black on white, 1024px. Each one shows large, then at 64px and 32px, then white on navy.</p>
  <ul class="legend">
    ${Object.entries(VARIATIONS)
      .map(([v, varn]) => `<li><b>${v}</b>${esc(varn.label)}</li>`)
      .join("")}
  </ul>
  <p class="status">${
    failing.length
      ? `${24 - failing.length} of 24 pass. Still failing: ${failing.map(([id]) => `<a href="#${id}">${id}</a>`).join(", ")}.`
      : "All 24 pass."
  } Image spend so far: $${spend} (${billed} images at $${PRICE_PER_IMAGE}). <a href="round-1-sheet.png">One-picture sheet</a></p>
  <nav class="jump" aria-label="Territories">
    ${Object.entries(TERRITORIES)
      .map(([t, terr]) => `<a href="#t-${t}" title="${esc(terr.name)}">${t}</a>`)
      .join("")}
  </nav>
  ${sections}
</main>
</body>
</html>
`;
await writeFile(join(dir, "index.html"), html);
console.log(`wrote ${join(dir, "index.html")}`);

// ---- round-1-sheet.png --------------------------------------------------

const tile = (id) => {
  const r = review[id] || {};
  const fail = r.status === "fail";
  return `<figure class="tile${fail ? " fail" : ""}"><img src="${id}.png"><figcaption><b>${id}</b>${fail ? `<span class="x">still fails</span>` : ""}</figcaption></figure>`;
};
const sheet = `<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700&display=swap" rel="stylesheet">
<style>
  :root {${TOKENS} }
  body { margin: 0; background: var(--surface); color: var(--ink); font-family: var(--font); }
  .wrap { width: 1200px; padding: 32px; }
  h1 { font-size: 30px; margin: 0 0 4px; }
  .sub { color: var(--muted); font-size: 17px; margin: 0 0 20px; }
  .grid { display: grid; grid-template-columns: 150px repeat(4, 1fr); gap: 10px; align-items: center; }
  .colhead { font-size: 16px; font-weight: 700; text-align: center; color: var(--muted); padding-bottom: 2px; }
  .rowhead { font-size: 20px; font-weight: 700; line-height: 1.2; }
  .rowhead span { display: block; font-size: 15px; font-weight: 400; color: var(--muted); }
  .tile { margin: 0; border: 1px solid var(--rule); border-radius: 10px; overflow: hidden; background: var(--surface); }
  .tile.fail { border: 3px solid var(--danger); }
  .tile img { display: block; width: 100%; height: auto; }
  .tile figcaption { display: flex; justify-content: space-between; align-items: center; padding: 4px 10px 6px; font-size: 18px; border-top: 1px solid var(--rule); }
  .x { font-size: 14px; font-weight: 700; color: var(--danger); }
</style></head><body><div class="wrap">
  <h1>SB Daymaker logo, round 1</h1>
  <p class="sub">Nano Banana Pro, 24 concepts. Columns: 1 geometric short, 2 geometric long, 3 hand-made short, 4 hand-made long.</p>
  <div class="grid">
    <div></div>${Object.values(VARIATIONS)
      .map((v, n) => `<div class="colhead">${n + 1}. ${esc(v.label)}</div>`)
      .join("")}
    ${Object.entries(TERRITORIES)
      .map(
        ([t, terr]) =>
          `<div class="rowhead">${t}<span>${esc(terr.name)}</span></div>` +
          Object.keys(VARIATIONS)
            .map((v) => tile(`${t}${v}`))
            .join(""),
      )
      .join("")}
  </div>
</div></body></html>`;

const tmp = join(dir, "_sheet.tmp.html");
await writeFile(tmp, sheet);
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 2 });
  await page.goto("file://" + resolve(tmp), { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  await page.locator(".wrap").screenshot({ path: join(dir, "round-1-sheet.png") });
  console.log(`wrote ${join(dir, "round-1-sheet.png")}`);
} finally {
  await browser.close();
  await rm(tmp, { force: true });
}
