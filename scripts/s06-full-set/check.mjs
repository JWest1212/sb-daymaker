#!/usr/bin/env node
// Automatic reject check for the S06 full set, adapted from
// scripts/style-explore/check-art.mjs. It checks the finished 1024 picture
// (after finish.py) against the card rules and Jim's notes on the sample:
// no faces, lettering, marks or frames, no dark night, a Santa Barbara
// element in every picture, nothing mirror symmetrical or cartoonish.
//
// One small call per picture to a Gemini vision model through Google's
// OpenAI-compatible chat route; the session proxy injects the key.
// Claude still looks at every picture afterwards.
//
// Usage: NODE_USE_ENV_PROXY=1 node scripts/s06-full-set/check.mjs [--only id,id] [--model gemini-3.5-flash]
// Checks every generated picture whose current try has no check yet.
// Appends to docs/rebuild-dec-2026/s06-full-set/checks.jsonl.

import { readFile, appendFile, access } from "node:fs/promises";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = "docs/rebuild-dec-2026/s06-full-set";
const OUT = join(ROOT, "checks.jsonl");
const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const arg = (n, f) => (process.argv.indexOf(`--${n}`) > -1 ? process.argv[process.argv.indexOf(`--${n}`) + 1] : f);
const MODEL = arg("model", "gemini-3.5-flash");
const only = (arg("only", "") || "").split(",").map((s) => s.trim()).filter(Boolean);
const exists = (p) => access(p).then(() => true, () => false);

const subjects = Object.fromEntries(JSON.parse(await readFile(join(ROOT, "subjects.json"), "utf8")).subjects.map((s) => [s.id, s]));
const metrics = JSON.parse(await readFile(join(ROOT, "art/metrics.json"), "utf8"));
const done = new Set((await exists(OUT) ? (await readFile(OUT, "utf8")).split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [])
  .filter((r) => !r.error).map((r) => `${r.id}|${r.source}`));

const ids = Object.keys(metrics)
  .filter((k) => metrics[k].source.startsWith("try"))
  .filter((k) => (only.length ? only.includes(k) : !done.has(`${k}|${metrics[k].source}`)))
  .sort();
console.log(`${ids.length} picture(s) to check`);

const prompt = (s, light) => `You are checking a painting before it is used on a Santa Barbara events website. Answer strictly.
The first image is the full painting. The second is the same painting shrunk to 100 pixels.
It is meant to show: ${s.scene}. Santa Barbara touch: ${s.sb}. Light: ${s[light]}.
It should be a soft fresco painting in light Santa Barbara colors: ocean blue, light sage green, white stucco, terracotta red and a touch of sun gold.
Return JSON only, with these keys:
- face: true if any human or animal face shows visible features (eyes, nose or mouth). A figure seen from behind or far away with no features is false.
- lettering: true if there are any letters, words, numbers, signage, labels or text-like scribbles anywhere.
- logo: true if there is any logo, brand mark or emblem.
- corner_mark: true if there is any signature, watermark, stamp or small mark near a corner or edge.
- frame: true if the painting does not fill the whole square: a border, frame, mat, plaster margin, the edge or side of a canvas, a wall around it, or a photo of an artwork.
- dark_night: true if the scene reads as a dark night with a navy or black sky, instead of daylight or a light, warm dusk.
- sb_element: the Santa Barbara element you can actually see (red tile roofs, white stucco, Spanish arches, palms, the Santa Ynez Mountains, the Channel Islands, Stearns Wharf, sandstone cliffs, bougainvillea), or "" if there is none.
- symmetric: true if the composition is close to mirror symmetrical, a straight-on view with things lined up evenly on both sides.
- cartoonish: true if it looks like a cartoon, clip art or a flat illustration instead of a painting from life.
- matches_scene: true if it clearly shows the scene described.
- readable_small: true if in the 100 pixel version you can still tell what the subject is.
- note: a few words on anything wrong.`;

const thumb = (file) =>
  execFileSync("python3", ["-I", "-c", "import sys,io; from PIL import Image; im=Image.open(sys.argv[1]).convert('RGB'); im.thumbnail((100,100)); b=io.BytesIO(); im.save(b,'PNG'); sys.stdout.buffer.write(b.getvalue())", file]);

function flagsOf(r) {
  const f = ["face", "lettering", "logo", "corner_mark", "frame", "dark_night", "symmetric", "cartoonish"].filter((k) => r[k] === true);
  if (!r.sb_element) f.push("no_sb_element");
  if (r.matches_scene === false) f.push("off_scene");
  if (r.readable_small === false) f.push("not_readable_small");
  return f;
}

async function check(id) {
  const [, subject, light] = id.match(/^(.+)-(day|night)$/);
  const file = join(ROOT, "art/1024", `${id}.webp`);
  const full = execFileSync("python3", ["-I", "-c", "import sys,io; from PIL import Image; b=io.BytesIO(); Image.open(sys.argv[1]).convert('RGB').save(b,'JPEG',quality=88); sys.stdout.buffer.write(b.getvalue())", file]);
  const body = {
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [{
      role: "user",
      content: [
        { type: "text", text: prompt(subjects[subject], light) },
        { type: "image_url", image_url: { url: `data:image/jpeg;base64,${full.toString("base64")}` } },
        { type: "image_url", image_url: { url: `data:image/png;base64,${thumb(file).toString("base64")}` } },
      ],
    }],
  };
  const base = { id, source: metrics[id].source, at: new Date().toISOString(), model: MODEL };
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
      return { ...base, ...JSON.parse(content.replace(/^```(json)?|```$/g, "").trim()) };
    } catch (e) {
      if (attempt === 3) return { ...base, error: String(e).slice(0, 300) };
      await new Promise((r) => setTimeout(r, 5000 * attempt));
    }
  }
}

let next = 0;
async function worker() {
  while (next < ids.length) {
    const r = await check(ids[next++]);
    await appendFile(OUT, JSON.stringify(r) + "\n");
    const flags = r.error ? [] : flagsOf(r);
    console.log(`${r.id} (${r.source}): ${r.error ? "ERROR " + r.error : flags.length ? flags.join(", ") + " | " + (r.note || "") : `clean [${r.sb_element}]`}`);
  }
}
await Promise.all(Array.from({ length: 6 }, worker));
