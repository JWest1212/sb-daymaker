#!/usr/bin/env node
// Color exploration, round 1: card art and colored logos from Nano Banana Pro.
//
// Design exploration only. Nothing here changes the app's tokens or art.
//
//   art    two square pictures per palette (day farmers market, evening patio),
//          via Google's OpenAI-compatible images route (gemini-3-pro-image-preview)
//   logos  round 1 logo PNGs recolored into a palette, via Google's native
//          generateContent route (gemini-3-pro-image), which is the only route
//          that accepts an input image; it reads the key from x-goog-api-key
//
// The cloud session's proxy injects the key on both routes, so this script
// never sees or stores it. Locally, set GEMINI_API_KEY instead.
//
// Usage:
//   NODE_USE_ENV_PROXY=1 node scripts/color-explore/generate.mjs art   [--only 1A-day,2B-evening] [--redo ...] [--dry]
//   NODE_USE_ENV_PROXY=1 node scripts/color-explore/generate.mjs logos [--only 1A-C4,...] [--redo ...] [--dry]
//
// Every try is kept as <dir>/attempts/<job>.try<n>.<ext>; the newest also
// becomes <dir>/<job>.<ext>. Every call goes in one ledger.jsonl. A run stops
// before any request that would take total spend past the $40 budget, and
// stops at once on a daily-quota refusal.

import { readFile, writeFile, mkdir, appendFile, copyFile, access, readdir, unlink } from "node:fs/promises";
import { join } from "node:path";
import { buildPalettes } from "./palettes.mjs";

const ROOT = "docs/rebuild-dec-2026/color-explore/round-1";
const LEDGER = join(ROOT, "ledger.jsonl");
const PRICE = 0.134; // Nano Banana Pro, 1K image, Google pricing page, Dec 2026
const BUDGET = 40;

// ---- Card art prompt ------------------------------------------------------
// The live style lock (scripts/art/full-set.json, Appendix B), word for word,
// except its color sentence ("Limited palette: deep Pacific blue, navy, warm
// white, sun gold and roof-tile red.") is replaced by the palette's six colors.
const STYLE_BEFORE = "Flat-shaded editorial illustration with a light gouache texture.";
const STYLE_AFTER =
  "Santa Barbara coastal setting. Simple shapes and generous empty space. Subject centered and readable at thumbnail size. " +
  "Square image. No faces, no text, no lettering, no logos, no borders, no watermark.";

const FAMILY_COLOR_NOTE = {
  1: "the four main colors in even balance on the warm white stucco",
  2: "bright ocean blue doing the most work and terracotta as the accent",
  3: "terracotta roof red doing the most work and ocean blue as the accent",
  4: "mostly white stucco and light mountain green, light and airy",
  5: "everything warmed by late sun, with the sun color glowing in the sky",
  6: "bold, saturated, confident color",
};

export function colorSentence(p) {
  const r = p.roles;
  return (
    `Limited palette: white stucco ${r.stucco} as the largest area, ocean blue ${r.ocean}, ` +
    `very light mountain green ${r.mountain}, terracotta roof red ${r.roof}, ` +
    `a small warm sun accent ${r.sun} and ink ${r.ink} for small details only, ` +
    `with ${FAMILY_COLOR_NOTE[p.family]}. Light overall.`
  );
}

// Subjects in the live sheet's form ("Name: description,") plus a lighting
// suffix. Day keeps the live day suffix; evening replaces the live night suffix
// ("after dark, deep navy sky, warm lamplight, a few stars") with a light dusk.
export const SCENES = {
  day: {
    subject:
      "Farmers market: a striped awning over crates of citrus on a sunlit street with white stucco walls and red tile roofs, mountains behind,",
    light: "late-afternoon light",
  },
  evening: {
    subject: "Wine: two wine glasses on a patio table at dusk with a white wall and the ocean beyond,",
    light: "a warm, light dusk with a soft glowing sky, the whole scene still light and bright",
  },
};

export const artPrompt = (p, scene) =>
  `${STYLE_BEFORE} ${colorSentence(p)} ${STYLE_AFTER} ${SCENES[scene].subject} ${SCENES[scene].light}`;

// ---- Logo recolor prompt --------------------------------------------------

export const LOGO_SRC = "docs/rebuild-dec-2026/logo/round-1";
const KEEP =
  "Recolor this logo. Keep every shape, line and letter exactly the same: the same drawing, the same lettering and spelling, " +
  "the same layout, size and position. Change only the colors. Use flat solid color only: no gradients, no shading, no texture, " +
  "no new elements, no extra words.";

export const LOGO_MAP = {
  C3: (p) =>
    `Background: flat ${p.roles.stucco}. Mountain ridge line: ${p.derived.ridge}, a deeper shade of the mountain green. ` +
    `Wave line: ocean blue ${p.roles.ocean}. All lettering: ink ${p.roles.ink}. ` +
    `One small touch of terracotta ${p.roles.roof} on a single small detail of the existing drawing, such as the curl of the wave.`,
  C4: (p) =>
    `Background: flat ${p.roles.stucco}. Mountain ridge line: ${p.derived.ridge}, a deeper shade of the mountain green. ` +
    `Wave line: ocean blue ${p.roles.ocean}. All lettering: ink ${p.roles.ink}. ` +
    `One small touch of terracotta ${p.roles.roof} on a single small detail of the existing drawing, such as the curl of the wave.`,
  D3: (p) =>
    `Background: flat ${p.roles.stucco}. The pier: terracotta ${p.roles.roof}. The sun disc: ${p.roles.sun}. ` +
    `All lettering: ink ${p.roles.ink}.`,
  D4: (p) =>
    `Background: flat ${p.roles.stucco}. The pier: terracotta ${p.roles.roof}. The horizon line: ocean blue ${p.roles.ocean}. ` +
    `The sun disc: ${p.roles.sun}. All lettering: ink ${p.roles.ink}.`,
  E3: (p) =>
    `Background: flat ${p.roles.stucco}. The checkmark: terracotta ${p.roles.roof}. The hill: ${p.derived.ridge}, a deeper shade of the mountain green. ` +
    `The wave curl: ocean blue ${p.roles.ocean}. The sun dot: ${p.roles.sun}. All lettering: ink ${p.roles.ink}.`,
};

export const logoPrompt = (p, logo) =>
  `${KEEP} New colors, and no others: ${LOGO_MAP[logo](p)} The result must use only these colors.`;

// The four palettes that also get the five favorite logos (one each from
// families 1, 2, 3 and 6). Chosen after looking at the C4 results.
export const FAVORITE_PALETTES = (process.env.FAV_PALETTES || "").split(",").filter(Boolean);
export const FAVORITE_LOGOS = ["C3", "C4", "D3", "D4", "E3"];

// ---- Jobs -----------------------------------------------------------------

export function jobs(kind) {
  const { palettes } = buildPalettes();
  if (kind === "art")
    return palettes.flatMap((p) =>
      ["day", "evening"].map((scene) => ({ id: `${p.id}-${scene}`, dir: join(ROOT, "art"), palette: p, prompt: artPrompt(p, scene) })),
    );
  return palettes.flatMap((p) =>
    (FAVORITE_PALETTES.includes(p.id) ? FAVORITE_LOGOS : ["C4"]).map((logo) => ({
      id: `${p.id}-${logo}`,
      dir: join(ROOT, "logos"),
      palette: p,
      logo,
      prompt: logoPrompt(p, logo),
    })),
  );
}

// ---- Runner ---------------------------------------------------------------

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

async function current(dir, id) {
  const files = (await readdir(dir).catch(() => [])).filter((f) => f.startsWith(id + "."));
  return files[0] ? join(dir, files[0]) : null;
}

async function main() {
  const kind = process.argv[2];
  if (!["art", "logos"].includes(kind)) throw new Error("First argument: art or logos");
  const only = list("only"), redo = list("redo");
  const concurrency = Number(arg("concurrency", "3"));
  let all = jobs(kind);
  if (process.argv.includes("--dry")) {
    for (const j of all.slice(0, Number(arg("show", "4")))) console.log(`\n[${j.id}]\n${j.prompt}`);
    console.log(`\n${all.length} jobs`);
    return;
  }
  const pick = new Set([...only, ...redo]);
  if (pick.size) all = all.filter((j) => pick.has(j.id));
  const pending = [];
  for (const j of all) if (redo.includes(j.id) || !(await current(j.dir, j.id))) pending.push(j);

  const ledger = await readLedger();
  const billed = () => ledger.filter((l) => l.billable).length;
  let inflight = 0, stop = "";
  console.log(`${pending.length} ${kind} job(s). Spent so far: $${(billed() * PRICE).toFixed(2)} of $${BUDGET}.`);

  let next = 0;
  async function worker() {
    while (next < pending.length && !stop) {
      if ((billed() + inflight + 1) * PRICE > BUDGET) {
        stop = `budget: next image would pass $${BUDGET}`;
        break;
      }
      const job = pending[next++];
      inflight++;
      const started = Date.now();
      const r = kind === "art" ? await generateArt(job.prompt) : await recolorLogo(job);
      inflight--;
      const tryNo = ledger.filter((l) => l.id === job.id && l.ok).length + 1;
      let file;
      if (r.ok) {
        await mkdir(join(job.dir, "attempts"), { recursive: true });
        const ext = extOf(r.buf);
        const kept = join(job.dir, "attempts", `${job.id}.try${tryNo}.${ext}`);
        await writeFile(kept, r.buf);
        const old = await current(job.dir, job.id);
        if (old) await unlink(old);
        file = join(job.dir, `${job.id}.${ext}`);
        await copyFile(kept, file);
      }
      // A refused call (4xx before generation) is not billed; anything that
      // came back with an image, or timed out mid-generation, is counted.
      const line = {
        at: new Date().toISOString(),
        kind,
        id: job.id,
        try: r.ok ? tryNo : null,
        model: r.model,
        ok: r.ok,
        billable: r.ok || r.maybeBilled || false,
        file,
        bytes: r.buf?.length,
        usage: r.usage,
        error: r.error,
        ms: Date.now() - started,
        prompt: job.prompt,
      };
      ledger.push(line);
      await appendFile(LEDGER, JSON.stringify(line) + "\n");
      console.log(`${r.ok ? "ok  " : "FAIL"} ${job.id} ${r.ok ? `try ${tryNo} ${r.buf.length} bytes` : r.error.slice(0, 200)}`);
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
  return { ok: true, model, buf: Buffer.from(b64, "base64"), usage: r.data.usage };
}

async function recolorLogo(job) {
  const model = "gemini-3-pro-image";
  const src = await readFile(join(LOGO_SRC, `${job.logo}.png`));
  const r = await post(
    `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
    { "x-goog-api-key": KEY },
    {
      contents: [{ role: "user", parts: [{ inlineData: { mimeType: "image/png", data: src.toString("base64") } }, { text: job.prompt }] }],
      generationConfig: { responseModalities: ["IMAGE"], imageConfig: { aspectRatio: "1:1", imageSize: "1K" } },
    },
  );
  if (!r.ok) return { ...r, model };
  const part = r.data?.candidates?.[0]?.content?.parts?.find((p) => p.inlineData);
  if (!part) return { ok: false, model, maybeBilled: true, error: `No image: ${JSON.stringify(r.data).slice(0, 300)}` };
  return { ok: true, model, buf: Buffer.from(part.inlineData.data, "base64"), usage: r.data.usageMetadata };
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
