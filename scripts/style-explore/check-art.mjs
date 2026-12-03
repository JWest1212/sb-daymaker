#!/usr/bin/env node
// Automatic reject check for the style-exploration art, adapted from
// scripts/color-explore/check-art.mjs: the live art's rules (no faces, text,
// logos, marks or frames), the color feedback (no navy, no dark night), a
// 100px readability test, and whether the picture reads as its named medium.
//
// One small call per image to a Gemini vision model through Google's
// OpenAI-compatible chat route; the session proxy injects the key.
// Claude still looks at every picture afterwards.
//
// Usage: NODE_USE_ENV_PROXY=1 node scripts/style-explore/check-art.mjs [--only S01-market,...]
// Writes docs/rebuild-dec-2026/style-explore/round-1/art/checks.jsonl.

import { readFile, readdir, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { STYLES, SUBJECTS } from "./generate.mjs";

const DIR = "docs/rebuild-dec-2026/style-explore/round-1/art";
const OUT = join(DIR, "checks.jsonl");
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const arg = (n, f) => (process.argv.indexOf(`--${n}`) > -1 ? process.argv[process.argv.indexOf(`--${n}`) + 1] : f);
const MODEL = arg("model", "gemini-3.5-flash");
const only = (arg("only", "") || "").split(",").filter(Boolean);
const style = Object.fromEntries(STYLES.map((s) => [s.id, s]));
const WHAT = { market: "a farmers market stall with a striped awning over crates of citrus", coast: "a wooden wharf or pier going out into the ocean", wine: "two wine glasses on a patio table", stage: "a small outdoor music stage with a guitar" };

const prompt = (s, k) => `You are checking an illustration before it is used on a website. Answer strictly.
The first image is the full picture. The second is the same picture shrunk to 100 pixels.
It is meant to be: ${s.name}, ${s.style}
Its colors should be Santa Barbara's: bright ocean blue, very light sage green, white stucco, terracotta red and a touch of sun gold.
Return JSON only, with these boolean keys and a short note:
- face: any human or animal face with visible features (eyes, nose or mouth). A figure seen from behind or far away with no features is false.
- lettering: any letters, words, numbers, signage, labels or text-like scribbles anywhere.
- logo: any logo, brand mark or emblem.
- corner_mark: any signature, watermark, stamp or small mark near a corner or edge.
- frame: the picture sits inside a border, frame, mat, film border or margin instead of filling the whole square.
- off_palette: a large area in navy, black, purple or another color far from the Santa Barbara colors.
- dark_night: the scene reads as night, with a dark or navy sky, instead of daylight or a light dusk.
- readable_small: in the 100 pixel version you can still tell the subject is ${WHAT[k]}.
- style_match: the picture clearly looks like ${s.name.toLowerCase()}.
- note: a few words on anything true.`;

const thumb = (file) =>
  execFileSync("python3", ["-I", "-c", "import sys,io; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); im.thumbnail((100,100)); b=io.BytesIO(); im.save(b,'PNG'); sys.stdout.buffer.write(b.getvalue())", file]);

let done = new Set();
try {
  done = new Set((await readFile(OUT, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l).file));
} catch {}

const files = (await readdir(DIR))
  .filter((f) => /^S\d\d-(market|coast|wine|stage)\.jpg$/.test(f))
  .filter((f) => !only.length || only.includes(f.split(".")[0]))
  .filter((f) => only.length || !done.has(f))
  .sort();
console.log(`${files.length} image(s) to check`);

async function check(file) {
  const [id, k] = file.split(".")[0].split("-");
  const full = await readFile(join(DIR, file));
  const body = {
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt(style[id], k) },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${full.toString("base64")}` } },
        { type: "image_url", image_url: { url: `data:image/png;base64,${thumb(join(DIR, file)).toString("base64")}` } },
      ],
    }],
  };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${process.env.GEMINI_API_KEY || "proxy-injected"}` },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 200)}`);
      const content = JSON.parse(text).choices?.[0]?.message?.content ?? "";
      return { file, at: new Date().toISOString(), model: MODEL, ...JSON.parse(content.replace(/^```(json)?|```$/g, "").trim()) };
    } catch (e) {
      if (attempt === 3) return { file, at: new Date().toISOString(), model: MODEL, error: String(e).slice(0, 300) };
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

let next = 0;
async function worker() {
  while (next < files.length) {
    const r = await check(files[next++]);
    await appendFile(OUT, JSON.stringify(r) + "\n");
    const flags = ["face", "lettering", "logo", "corner_mark", "frame", "off_palette", "dark_night"].filter((k) => r[k]);
    if (r.readable_small === false) flags.push("not_readable_small");
    if (r.style_match === false) flags.push("style_mismatch");
    console.log(`${r.file}: ${r.error ? "ERROR " + r.error : flags.length ? flags.join(", ") + " | " + (r.note || "") : "clean"}`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
