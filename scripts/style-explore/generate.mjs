#!/usr/bin/env node
// Style exploration, round 1: 16 art styles, four subjects each, from Nano Banana Pro.
//
// Design exploration only. Nothing here changes the app's tokens or art.
// Jim's brief (Dec 3, 2026): completely new and different styles, a wide range,
// premium, interesting, cool and local, keeping the color feedback from the
// color round: Santa Barbara's own colors (ocean blue, very light green hills,
// white stucco, terracotta roofs), rich and vibrant but tasteful, light, never
// navy or moody.
//
// Every prompt = STYLE (the medium) + COLORS (shared) + COMMON (the live art's
// rules: centered subject readable at thumbnail size, square, no faces, no text,
// no logos, no borders, no watermark) + SUBJECT + LIGHT.
//
// Usage:
//   NODE_USE_ENV_PROXY=1 node scripts/style-explore/generate.mjs [--only S01-market,...] [--redo ...] [--dry] [--concurrency 4]
// Every try is kept as art/attempts/<job>.try<n>.<ext>; the newest also becomes
// art/<job>.<ext>. Every call goes in ledger.jsonl. A run stops before passing
// the $25 budget, and stops at once on a daily-quota refusal.

import { readFile, writeFile, mkdir, appendFile, copyFile, access, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";

const ROOT = "docs/rebuild-dec-2026/style-explore/round-1";
const ART = join(ROOT, "art");
const LEDGER = join(ROOT, "ledger.jsonl");
const PRICE = 0.134; // Nano Banana Pro, 1K image, Google pricing page, Dec 2026
const BUDGET = 25;

// The colors of 1D Bright postcard, the strongest direction of the color round,
// given as references so every style stays in the same Santa Barbara world.
export const COLORS =
  "Colors taken from Santa Barbara itself: bright ocean blue (about #1F86C9), very light sage green hills (about #CDE8C4), " +
  "white stucco walls (about #FFF8EC), terracotta red tile roofs (about #D24E2E) and a small touch of warm sun gold (about #FFB833). " +
  "Light, sunny, rich and vibrant but tasteful. No navy, no black or dark sky, nothing dark or moody.";

export const COMMON =
  "Santa Barbara, California. Premium and refined, like art commissioned for a boutique hotel or a beautifully made city guide. " +
  "One clear subject, centered and readable at thumbnail size, with breathing room around it. " +
  "Square image, full bleed, the artwork fills the whole square edge to edge. " +
  // Added Dec 3 after the first pass: some styles came back as a photo of the
  // artwork lying on a table, in a sketchbook, in a hand or in a frame. The cut
  // paper (S07) and needlepoint (S11) styles also ask for a close-up crop from
  // inside a larger piece, since those crafts kept arriving with their edge showing.
  "Show only the artwork itself, never a photo of it on a table, on a wall, in a sketchbook, in a hand or in a frame, and no paper margin around it. " +
  "No faces, no text, no lettering, no numbers, no signs, no logos, no borders, no frames, no watermark.";

export const STYLES = [
  { id: "S01", name: "Plein air watercolor", style: "Loose plein air watercolor on white cold-press paper: luminous transparent washes, soft wet edges, small pigment blooms and plenty of untouched white paper, painted fast and confidently in the California plein air tradition." },
  { id: "S02", name: "Sketchbook ink and wash", style: "An architect's travel sketchbook drawing: a confident, slightly loose fine-pen ink line with crisp perspective, finished with light, selective watercolor washes that leave much of the paper white." },
  { id: "S03", name: "Linocut print", style: "A hand-carved linocut relief print in four inks on warm off-white paper: bold carved shapes, visible gouge marks and carved line textures, slightly uneven ink coverage, crisp and graphic." },
  { id: "S04", name: "Risograph", style: "A risograph print in spot inks of ocean blue, coral red, sunflower yellow and mint green on white paper: soft grain, halftone gradients, overprinted inks that mix where they overlap, and slight misregistration, like a print from an independent studio." },
  { id: "S05", name: "Courthouse tile", style: "Hand-painted glazed ceramic art in the style of Santa Barbara's Spanish Colonial Revival tiles: one large painted tile with a glossy glaze and subtle crackle, brushed outlines, flat glazed color fields and a soft sheen of light on the surface. No grout lines and no decorative border." },
  { id: "S06", name: "Mission fresco", style: "A fresco mural painted on lime plaster: chalky, matte, sun-softened pigments, soft brushed forms and a gentle plaster texture, like a mural in a Spanish Colonial courtyard." },
  { id: "S07", name: "Layered cut paper", style: "Layered cut-paper art photographed straight on as a close-up crop from inside a larger piece, so the paper layers run off every edge of the square with no box, frame or outer edge: crisp cut edges, several stacked layers of colored paper with soft natural shadows between them and subtle paper fibers. Tactile and precise." },
  { id: "S08", name: "Clay miniature", style: "A handmade clay miniature diorama photographed with a soft tilt-shift focus: matte plasticine surfaces with tiny fingerprints and tool marks, rounded simplified forms and soft studio daylight." },
  { id: "S09", name: "Citrus crate label", style: "Art in the manner of a 1930s California citrus crate label, without any words: lithographic printing with smooth color blends, crisp outlines, an idealized sunny landscape and rich, clean color." },
  { id: "S10", name: "Modernist shapes", style: "Mid-century modernist graphic art built from bold geometric shapes: arches, circles, half-circles and stripes, flat color with a fine print texture, precise and minimal, in the spirit of Swiss and Bauhaus posters." },
  { id: "S11", name: "Needlepoint", style: "Hand-stitched needlepoint in wool, seen as a close-up crop from inside a larger finished piece, so stitches fill the entire square and no bare canvas or edge shows: visible diagonal stitches forming every shape, soft fuzzy wool texture and slightly stepped stitched edges, cheerful and coastal." },
  { id: "S12", name: "Oil pastel", style: "A bold oil pastel drawing on textured paper: thick waxy strokes, blended color, visible paper tooth, and joyful, slightly naive shapes." },
  { id: "S13", name: "35mm film photo", style: "A sun-washed 35mm film photograph: warm natural light, gentle film grain, soft contrast and true colors, shallow depth of field, an editorial travel-magazine composition. No people." },
  { id: "S14", name: "Clean line comic", style: "Ligne claire comic illustration: one even, clean ink line around every shape, flat bright color with no shading, crisp precise detail and a calm, orderly composition." },
  { id: "S15", name: "Hand-tinted etching", style: "An antique copperplate etching with delicate hand-tinted watercolor: fine engraved hatching and cross-hatching in warm sepia ink, soft transparent color laid over the lines, on cream paper." },
  { id: "S16", name: "Airbrush surf art", style: "1970s airbrushed California surf art: silky smooth gradients, a soft glowing sun, clean airbrushed shapes, dreamy, bright and sunny." },
];

export const SUBJECTS = {
  market: {
    name: "Farmers market (day)",
    subject: "Farmers market: a striped awning over crates of oranges and lemons on a sunny street, white stucco walls and red tile roofs, the green Santa Ynez mountains behind.",
    light: "Bright late-morning sun.",
  },
  coast: {
    name: "Coast (day)",
    subject: "Coast: a long wooden wharf stretching out into a bright blue ocean, a few palm trees along the sand, soft green mountains behind.",
    light: "Clear midday light.",
  },
  wine: {
    name: "Wine (evening)",
    subject: "Wine: two glasses of wine on a small patio table, a white stucco wall with the edge of a red tile roof, the ocean beyond.",
    light: "Golden hour turning to a warm, light dusk; the sky stays bright with peach and soft gold, never dark.",
  },
  stage: {
    name: "Live music (evening)",
    subject: "Live music: a small outdoor stage under strings of cafe lights, with a guitar on a stand, a microphone and a small amp, palm trees and a white stucco wall behind.",
    light: "Golden hour turning to a warm, light dusk; the sky stays bright with peach and soft gold, never dark.",
  },
};

export const prompt = (s, k) => `${s.style} ${COLORS} ${COMMON} ${SUBJECTS[k].subject} ${SUBJECTS[k].light}`;

export const jobs = () => STYLES.flatMap((s) => Object.keys(SUBJECTS).map((k) => ({ id: `${s.id}-${k}`, prompt: prompt(s, k) })));

// ---- Runner (as in scripts/color-explore/generate.mjs) ----------------------

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}
const list = (name) => (arg(name, "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const exists = (p) => access(p).then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const extOf = (buf) => (buf[0] === 0x89 ? "png" : buf[0] === 0xff ? "jpg" : buf[0] === 0x52 ? "webp" : "bin");

async function readLedger() {
  if (!(await exists(LEDGER))) return [];
  return (await readFile(LEDGER, "utf8")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

async function current(id) {
  const files = (await readdir(ART).catch(() => [])).filter((f) => f.startsWith(id + "."));
  return files[0] ? join(ART, files[0]) : null;
}

async function main() {
  const only = list("only"), redo = list("redo");
  const concurrency = Number(arg("concurrency", "4"));
  let all = jobs();
  if (process.argv.includes("--dry")) {
    for (const j of all.slice(0, Number(arg("show", "2")))) console.log(`\n[${j.id}]\n${j.prompt}`);
    console.log(`\n${all.length} jobs`);
    return;
  }
  const pick = new Set([...only, ...redo]);
  if (pick.size) all = all.filter((j) => pick.has(j.id));
  const pending = [];
  for (const j of all) if (redo.includes(j.id) || !(await current(j.id))) pending.push(j);

  await mkdir(join(ART, "attempts"), { recursive: true });
  const ledger = await readLedger();
  const billed = () => ledger.filter((l) => l.billable).length;
  let inflight = 0, stop = "", next = 0;
  console.log(`${pending.length} job(s). Spent so far: $${(billed() * PRICE).toFixed(2)} of $${BUDGET}.`);

  async function worker() {
    while (next < pending.length && !stop) {
      if ((billed() + inflight + 1) * PRICE > BUDGET) {
        stop = `budget: next image would pass $${BUDGET}`;
        break;
      }
      const job = pending[next++];
      inflight++;
      const started = Date.now();
      const r = await generateArt(job.prompt);
      inflight--;
      const tryNo = ledger.filter((l) => l.id === job.id && l.ok).length + 1;
      let file;
      if (r.ok) {
        const ext = extOf(r.buf);
        const kept = join(ART, "attempts", `${job.id}.try${tryNo}.${ext}`);
        await writeFile(kept, r.buf);
        const old = await current(job.id);
        if (old) await unlink(old);
        file = join(ART, `${job.id}.${ext}`);
        await copyFile(kept, file);
      }
      const line = {
        at: new Date().toISOString(), id: job.id, try: r.ok ? tryNo : null, model: r.model, ok: r.ok,
        billable: r.ok || r.maybeBilled || false, file, bytes: r.buf?.length, error: r.error, ms: Date.now() - started, prompt: job.prompt,
      };
      ledger.push(line);
      await appendFile(LEDGER, JSON.stringify(line) + "\n");
      console.log(`${r.ok ? "ok  " : "FAIL"} ${job.id} ${r.ok ? `try ${tryNo}` : r.error.slice(0, 200)}`);
      if (r.daily) stop = "Google's daily quota for this model is used up";
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pending.length) }, worker));
  console.log(`Done. Spent so far: $${(billed() * PRICE).toFixed(2)}.${stop ? ` Stopped early: ${stop}.` : ""}`);
}

const KEY = process.env.GEMINI_API_KEY || "proxy-injected";

async function post(url, headers, body) {
  let lastErr = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 240_000);
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
      const text = await res.text();
      if (res.status === 429 && text.includes("per_day")) return { ok: false, daily: true, error: `HTTP 429 daily quota: ${text.slice(0, 400)}` };
      if (res.status === 429 || res.status === 503) {
        lastErr = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        await sleep(45_000 * attempt);
        continue;
      }
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}: ${text.slice(0, 400)}` };
      return { ok: true, data: JSON.parse(text) };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      if (attempt >= 2) return { ok: false, error: lastErr, maybeBilled: true };
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: lastErr };
}

async function generateArt(prompt) {
  const model = "gemini-3-pro-image-preview";
  const r = await post(
    "https://generativelanguage.googleapis.com/v1beta/openai/images/generations",
    { Authorization: `Bearer ${KEY}` },
    { model, prompt, n: 1, size: "1024x1024", response_format: "b64_json" },
  );
  if (!r.ok) return { ...r, model };
  const b64 = r.data?.data?.[0]?.b64_json;
  if (!b64) return { ok: false, model, maybeBilled: true, error: `No image: ${JSON.stringify(r.data).slice(0, 300)}` };
  return { ok: true, model, buf: Buffer.from(b64, "base64") };
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
