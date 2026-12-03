#!/usr/bin/env node
// Automatic reject check for the color-exploration card art. Adapted from
// scripts/art/check.mjs (the live art's check), with the palette test swapped
// for each palette's own six colors, plus a dark-night test and a 100px
// readability test.
//
// One small call per image to a Gemini vision model through Google's
// OpenAI-compatible chat route (a fraction of a cent each). The session proxy
// injects the key. Claude still looks at every picture afterwards.
//
// Usage: NODE_USE_ENV_PROXY=1 node scripts/color-explore/check-art.mjs [--only 1A-day,...] [--model gemini-3.5-flash]
// Writes docs/rebuild-dec-2026/color-explore/round-1/art/checks.jsonl, one line per image file checked.

import { readFile, readdir, appendFile } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { buildPalettes } from "./palettes.mjs";

const DIR = "docs/rebuild-dec-2026/color-explore/round-1/art";
const OUT = join(DIR, "checks.jsonl");
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const arg = (n, f) => (process.argv.indexOf(`--${n}`) > -1 ? process.argv[process.argv.indexOf(`--${n}`) + 1] : f);
const MODEL = arg("model", "gemini-3.5-flash");
const only = (arg("only", "") || "").split(",").filter(Boolean);
const palettes = Object.fromEntries(buildPalettes().palettes.map((p) => [p.id, p]));

const SUBJECT = { day: "a farmers market stall: a striped awning over crates of citrus", evening: "two wine glasses on a patio table" };

const prompt = (p, scene) => `You are checking an illustration before it is used on a website. Answer strictly.
The first image is the full picture. The second is the same picture shrunk to 100 pixels.
Its palette is: stucco white ${p.roles.stucco}, ocean blue ${p.roles.ocean}, mountain green ${p.roles.mountain}, terracotta ${p.roles.roof}, sun ${p.roles.sun}, ink ${p.roles.ink}.
Return JSON only, with these boolean keys and a short note:
- face: any human or animal face with visible features (eyes, nose or mouth). A figure seen from behind or far away with no features is false.
- lettering: any letters, words, numbers, signage, labels or text-like scribbles anywhere.
- logo: any logo, brand mark or emblem.
- corner_mark: any signature, watermark, stamp or small mark near a corner or edge.
- frame: the picture sits inside a border, frame, mat or margin instead of filling the whole square.
- off_palette: a clearly visible area in a color far from all six palette colors (for example purple, pink, a strong green, or navy).
- dark_night: the scene reads as night, with a dark or navy sky, instead of daylight or a light dusk.
- readable_small: in the 100 pixel version you can still tell the subject is ${SUBJECT[scene]}.
- note: a few words on anything true.`;

const thumb = (file) =>
  execFileSync("python3", ["-I", "-c", "import sys,io; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); im.thumbnail((100,100)); b=io.BytesIO(); im.save(b,'PNG'); sys.stdout.buffer.write(b.getvalue())", file]);

let done = new Set();
try {
  done = new Set((await readFile(OUT, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l).file));
} catch {}

const files = (await readdir(DIR))
  .filter((f) => /^[1-6][A-F]-(day|evening)\.(jpg|png)$/.test(f))
  .filter((f) => !only.length || only.includes(f.split(".")[0]))
  .filter((f) => only.length || !done.has(f))
  .sort();
console.log(`${files.length} image(s) to check`);

async function check(file) {
  const [id, scene] = file.split(".")[0].match(/^([1-6][A-F])-(day|evening)$/).slice(1);
  const full = await readFile(join(DIR, file));
  const body = {
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt(palettes[id], scene) },
        { type: "image_url", image_url: { url: `data:image/${file.endsWith("png") ? "png" : "jpeg"};base64,${full.toString("base64")}` } },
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
      const verdict = JSON.parse(content.replace(/^```(json)?|```$/g, "").trim());
      return { file, at: new Date().toISOString(), model: MODEL, ...verdict };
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
    console.log(`${r.file}: ${r.error ? "ERROR " + r.error : flags.length ? flags.join(", ") + " | " + (r.note || "") : "clean"}`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
