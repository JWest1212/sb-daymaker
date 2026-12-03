#!/usr/bin/env node
// Color exploration, round 1: the phone review page and the saved sheets.
//
// Writes docs/rebuild-dec-2026/color-explore/round-1/index.html (phone first,
// one column at 375px, grouped by family) from palettes.json, then, unless
// --no-sheets, opens it in the pre-installed Chromium and saves:
//   sheets/family-1.jpg ... family-6.jpg   one picture per family
//   sheets/five-logos.jpg                  the five favorite logos in 4 palettes
// The sheets are the same page in a wide "sheet" mode (?sheet=family-2).
// Run python3 scripts/color-explore/prep_page.py first (it makes the web copies).
// Design exploration only: nothing here touches the live app.
//
// Usage: node scripts/color-explore/build-page.mjs [--no-sheets]

import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { contrast } from "./palettes.mjs";

const ROOT = "docs/rebuild-dec-2026/color-explore/round-1";
const data = JSON.parse(await readFile(join(ROOT, "palettes.json"), "utf8"));
const P = data.palettes;

// The four palettes that also carry C3, D3, D4 and E3 (one each from families
// 1, 2, 3 and 6), and the three directions Claude thinks are strongest.
const FAVORITE_PALETTES = ["1D", "2B", "3E", "6A"];
const PICKS = { "1D": 1, "5C": 2, "3E": 3 };
const FAVORITE_LOGOS = ["C4", "C3", "D3", "D4", "E3"];

// Two real events from fixtures/seed_rows.json, written as the live card shows them.
const EVENTS = [
  { scene: "day", when: "Thu 3 PM", title: "Carpinteria Certified Farmers’ Market", venue: "Linden Avenue", where: "Carpinteria" },
  { scene: "evening", when: "Fri 6:30 PM", title: "California Wine Festival: Sunset Rare & Reserve Tasting", venue: "Hilton Santa Barbara Beachfront Resort", where: "Waterfront" },
];

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (a) => "#" + a.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase();
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v * t + rgb(b)[i] * (1 - t)));
const rgba = (h, a) => `rgba(${rgb(h).join(",")},${a})`;

// Card text colors from the palette: muted is ink thinned toward white as far
// as it can go while still reading at 4.5:1 on the white card; rule is a pale ink.
function cardColors(ink) {
  let t = 0.5;
  while (contrast(mix(ink, "#FFFFFF", t), "#FFFFFF") < 4.6 && t < 1) t += 0.02;
  return { muted: mix(ink, "#FFFFFF", t), rule: mix(ink, "#FFFFFF", 0.14) };
}

const swatches = (pairs) =>
  `<ul class="sw">${pairs
    .map(([role, h]) => `<li><span class="chip" style="background:${h}"></span><b>${esc(role)}</b><code>${h}</code></li>`)
    .join("")}</ul>`;

const card = (e, pic) => `
      <article class="card">
        <img class="card__pic" src="${pic}" alt="" width="100" height="100" loading="lazy">
        <div class="card__body">
          <p class="card__when">${esc(e.when)}</p>
          <h4 class="card__title">${esc(e.title)}</h4>
          <p class="card__where"><span class="card__venue">${esc(e.venue)}</span><span aria-hidden="true"> · </span>${esc(e.where)}</p>
        </div>
      </article>`;

const vars = ({ ground, ink, accent, muted, rule }) =>
  `--g:${ground};--ink:${ink};--acc:${accent};--muted:${muted};--rule:${rule};--sh1:${rgba(ink, 0.06)};--sh2:${rgba(ink, 0.08)}`;

function direction(p) {
  const r = p.roles;
  const { muted, rule } = cardColors(r.ink);
  const pick = PICKS[p.id] ? `<span class="pick">Claude’s pick ${PICKS[p.id]}</span>` : "";
  return `
    <article class="dir" id="d-${p.id}" style="${vars({ ground: r.stucco, ink: r.ink, accent: p.derived.oceanText, muted, rule })}">
      <header class="dir__head"><h3><span class="pid">${p.id}</span> ${esc(p.name)}</h3>${pick}</header>
      ${swatches(["ocean", "mountain", "stucco", "roof", "sun", "ink"].map((k) => [k, r[k]]))}
      <figure class="logo"><img src="logos/web/${p.id}-C4.png" alt="C4 logo in ${esc(p.label)} colors" loading="lazy"></figure>
      <div class="art">
        <figure><img src="art/web/${p.id}-day.jpg" alt="Day art: farmers market, ${esc(p.label)}" loading="lazy"><figcaption>Day</figcaption></figure>
        <figure><img src="art/web/${p.id}-evening.jpg" alt="Evening art: wine on a patio at dusk, ${esc(p.label)}" loading="lazy"><figcaption>Evening</figcaption></figure>
      </div>
      <div class="cards">${EVENTS.map((e) => card(e, `art/web/${p.id}-${e.scene}.jpg`)).join("")}
      </div>
    </article>`;
}

function family(n) {
  const f = data.families[n];
  return `
  <section class="family" id="family-${n}" data-sheet="family-${n}">
    <h2><span class="fnum">${n}</span> ${esc(f.name)}</h2>
    <p class="lead">${esc(f.lead[0].toUpperCase() + f.lead.slice(1))}.</p>
    <div class="dirs">${P.filter((p) => p.family === Number(n)).map(direction).join("")}
    </div>
  </section>`;
}

function now() {
  const t = data.now.tokens;
  return `
  <section class="now" id="now">
    <h2>Now</h2>
    <p class="lead">The live palette and two pictures from the site today, for comparison.</p>
    <article class="dir" style="${vars({ ground: t.ground, ink: t.ink, accent: t.accent, muted: t.muted, rule: "#E1E7EE" })}">
      <header class="dir__head"><h3>Live site</h3></header>
      ${swatches([["ground", t.ground], ["surface", t.surface], ["ink", t.ink], ["accent", t.accent], ["warm", t.warm], ["muted", t.muted]])}
      <div class="art">
        <figure><img src="now/farmers-market-1-day.webp" alt="Live art: farmers market, day"><figcaption>Day (live)</figcaption></figure>
        <figure><img src="now/wine-1-night.webp" alt="Live art: wine, night"><figcaption>Night (live)</figcaption></figure>
      </div>
      <div class="cards">${card(EVENTS[0], "now/farmers-market-1-day.webp")}${card(EVENTS[1], "now/wine-1-night.webp")}
      </div>
    </article>
  </section>`;
}

function fiveLogos() {
  return `
  <section class="five" id="five-logos" data-sheet="five-logos">
    <h2>Your five favorite logos in color</h2>
    <p class="lead">C4, C3, D3, D4 and E3 in one palette from each of families 1, 2, 3 and 6. Shapes and letters are the round 1 drawings, unchanged.</p>
    <div class="fives">${FAVORITE_PALETTES.map((id) => P.find((p) => p.id === id))
      .map(
        (p) => `
      <article class="fiverow" style="--g:${p.roles.stucco};--ink:${p.roles.ink}">
        <h3><span class="pid">${p.id}</span> ${esc(p.name)}</h3>
        <div class="fivelogos">${FAVORITE_LOGOS.map(
          (l) => `<figure><img src="logos/web/${p.id}-${l}.png" alt="${l} logo in ${esc(p.label)} colors" loading="lazy"><figcaption>${l}</figcaption></figure>`,
        ).join("")}</div>
      </article>`,
      )
      .join("")}
    </div>
  </section>`;
}

const CSS = `
:root { --page:#FFFFFF; --text:#1F2328; --soft:#5F6670; --line:#E4E4E0; color-scheme: light; }
* { box-sizing: border-box; }
html { -webkit-text-size-adjust: 100%; }
body { margin: 0; background: var(--page); color: var(--text); font-family: Figtree, system-ui, -apple-system, "Segoe UI", sans-serif; line-height: 1.45; }
main { max-width: 480px; margin: 0 auto; padding: 16px 16px 48px; }
h1 { font-size: 26px; line-height: 1.2; margin: 8px 0 8px; }
h2 { font-size: 22px; line-height: 1.25; margin: 40px 0 4px; }
.lead, .intro p { color: var(--soft); margin: 0 0 16px; font-size: 15px; }
.intro ul { color: var(--soft); font-size: 14px; padding-left: 18px; margin: 0 0 16px; }
nav.jump { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 8px; }
nav.jump a { font-size: 14px; font-weight: 600; color: var(--text); text-decoration: none; border: 1px solid var(--line); border-radius: 999px; padding: 6px 12px; }
.fnum { display: inline-block; min-width: 1.6em; }
.dirs { display: grid; gap: 20px; }
.dir { background: var(--g); color: var(--ink); border: 1px solid rgba(0,0,0,.07); border-radius: 18px; padding: 16px; scroll-margin-top: 12px; }
.now .dir { margin-top: 4px; }
.dir__head { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-bottom: 12px; }
.dir__head h3 { margin: 0; font-size: 19px; line-height: 1.25; }
.pid { font-weight: 800; margin-right: 4px; }
.pick { font-size: 12px; font-weight: 700; white-space: nowrap; color: var(--ink); border: 1.5px solid var(--ink); border-radius: 999px; padding: 2px 8px; }
.sw { list-style: none; margin: 0 0 14px; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0,1fr)); gap: 10px 8px; }
.sw li { display: grid; gap: 1px; font-size: 13px; line-height: 1.25; }
.chip { display: block; height: 40px; border-radius: 10px; border: 1px solid rgba(0,0,0,.12); margin-bottom: 4px; }
.sw b { font-weight: 700; }
.sw code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; opacity: .85; }
figure { margin: 0; }
.logo { margin: 0 -4px 12px; }
.logo img { display: block; width: 100%; height: auto; }
.art { display: grid; gap: 12px; margin-bottom: 14px; }
.art img { display: block; width: 100%; aspect-ratio: 1; object-fit: cover; border-radius: 14px; }
.art figcaption { font-size: 13px; font-weight: 600; margin-top: 4px; opacity: .8; }
.cards { display: grid; gap: 12px; }
.card { display: grid; grid-template-columns: 100px minmax(0,1fr); gap: 12px; align-items: start; padding: 12px; border-radius: 18px; background: #FFFFFF; box-shadow: 0 1px 2px var(--sh1), 0 8px 22px var(--sh2); }
.card__pic { display: block; width: 100px; height: 100px; border-radius: 12px; object-fit: cover; }
.card__body { min-width: 0; padding-right: 28px; }
.card__when { margin: 0 0 2px; font-size: 14px; font-weight: 700; line-height: 1.35; color: var(--acc); }
.card__title { margin: 0; font-size: 18px; font-weight: 700; line-height: 1.35; color: var(--ink); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.card__where { margin: 4px 0 0; font-size: 14px; line-height: 1.35; color: var(--muted); }
.card__venue { color: var(--ink); font-weight: 600; text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
.fives { display: grid; gap: 20px; }
.fiverow { background: var(--g); color: var(--ink); border: 1px solid rgba(0,0,0,.07); border-radius: 18px; padding: 16px; }
.fiverow h3 { margin: 0 0 8px; font-size: 19px; }
.fivelogos { display: grid; gap: 8px; }
.fivelogos img { display: block; width: 100%; max-height: 170px; object-fit: contain; }
.fivelogos figcaption { font-size: 13px; font-weight: 700; opacity: .75; }
footer { color: var(--soft); font-size: 13px; margin-top: 40px; }

/* Sheet mode (?sheet=family-2 or ?sheet=five-logos): one section, laid out wide for a saved picture. */
body.sheet main { max-width: none; width: 1240px; padding: 28px; }
body.sheet .intro, body.sheet nav.jump, body.sheet .now, body.sheet footer, body.sheet section[data-sheet]:not(.on) { display: none; }
body.sheet section.on h2 { margin-top: 0; font-size: 30px; }
body.sheet .dirs { grid-template-columns: repeat(3, minmax(0,1fr)); gap: 24px; }
body.sheet .art { grid-template-columns: 1fr 1fr; gap: 10px; }
body.sheet .fiverow { padding: 18px 20px; }
body.sheet .fivelogos { grid-template-columns: 1.25fr 1.25fr 0.95fr 0.95fr 1.25fr; align-items: end; gap: 18px; }
body.sheet .fivelogos img { height: 150px; max-height: none; }
body.sheet .sheet-title { display: block; }
.sheet-title { display: none; font-size: 15px; color: var(--soft); margin: 0 0 12px; }
`;

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Color directions, round 1</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Figtree:wght@400;600;700;800&display=swap" rel="stylesheet">
<style>${CSS}</style>
</head>
<body>
<main>
  <p class="sheet-title">SB Daymaker color directions, round 1</p>
  <div class="intro">
    <h1>SB Daymaker color directions, round 1</h1>
    <p>Thirty-six palettes built from Santa Barbara’s own colors: ocean blue, light mountain green, white stucco and terracotta roofs. Design exploration only; nothing on the site has changed.</p>
    <ul>
      <li>Each direction shows its six colors, the C4 logo, the two pictures and two real event cards in the live card layout.</li>
      <li>Logos are your round 1 drawings, recolored in code: ridge in a deeper mountain green, wave in ocean, lettering in ink, the capital D in roof red.</li>
      <li>On the cards the when line is the palette’s ocean, made a little deeper where needed so it reads at 4.5:1 on white.</li>
    </ul>
  </div>
  <nav class="jump" aria-label="Jump to">
    <a href="#now">Now</a>${Object.entries(data.families).map(([n, f]) => `<a href="#family-${n}">${n} ${esc(f.name)}</a>`).join("")}<a href="#five-logos">Five logos</a>
  </nav>
  ${now()}
  ${Object.keys(data.families).map(family).join("")}
  ${fiveLogos()}
  <footer>Made December 3, 2026. Palettes: palettes.json. Art: art/ (full size), art/attempts (every try). Logos: logos/ (full size PNG).</footer>
</main>
<script>
  (function () {
    var s = new URLSearchParams(location.search).get("sheet");
    if (!s) return;
    var sec = document.querySelector('section[data-sheet="' + s + '"]');
    if (!sec) return;
    document.body.classList.add("sheet");
    sec.classList.add("on");
    document.querySelectorAll("img").forEach(function (i) { i.loading = "eager"; });
  })();
</script>
</body>
</html>
`;

if (/[\u2013\u2014]/.test(html)) throw new Error("an en or em dash slipped into the page");
await writeFile(join(ROOT, "index.html"), html);
console.log(`wrote ${ROOT}/index.html (${(html.length / 1024).toFixed(0)} KB)`);

if (!process.argv.includes("--no-sheets")) {
  const require = createRequire(import.meta.url);
  const { chromium } = require("playwright");
  await mkdir(join(ROOT, "sheets"), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1240, height: 900 }, deviceScaleFactor: 2 });
  const base = "file://" + resolve(ROOT, "index.html");
  for (const s of [...Object.keys(data.families).map((n) => `family-${n}`), "five-logos"]) {
    await page.goto(`${base}?sheet=${s}`, { waitUntil: "networkidle" });
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all([...document.images].filter((i) => i.offsetParent).map((i) => (i.complete ? 0 : new Promise((r) => (i.onload = i.onerror = r)))));
    });
    const out = join(ROOT, "sheets", `${s}.jpg`);
    await page.screenshot({ path: out, fullPage: true, type: "jpeg", quality: 88 });
    console.log("saved", out);
  }
  await browser.close();
}
