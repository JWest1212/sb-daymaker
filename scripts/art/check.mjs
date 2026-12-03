#!/usr/bin/env node
// Automatic reject check for generated art (Rebuild spec Appendix B).
//
// Asks a Gemini vision model, through Google's OpenAI-compatible chat route,
// whether each image shows a face, lettering, a logo, a mark in a corner, a
// frame or border, or color outside the five-color palette. One small call
// per image (a fraction of a cent). The session proxy injects the key, as in
// generate.mjs. A human still scans the contact sheet afterwards: this check
// only decides what is redrawn before that.
//
// Usage:
//   NODE_USE_ENV_PROXY=1 node scripts/art/check.mjs --dir <dir> [--out checks.jsonl] [--concurrency 6]
//     [--model gemini-3.5-flash]
//
// Appends one JSON line per image: { file, face, lettering, logo, corner_mark,
// frame, off_palette, note }. Files already in the output are skipped.

import { readFile, readdir, appendFile } from "node:fs/promises";
import { join, extname } from "node:path";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const dir = arg("dir");
const MODEL = arg("model", "gemini-3.5-flash");
const out = arg("out", join(dir ?? ".", "checks.jsonl"));
const concurrency = Number(arg("concurrency", "6"));
if (!dir) {
  console.error("Need --dir");
  process.exit(1);
}

const PROMPT = `You are checking an illustration before it is used on a website. Answer strictly.
Return JSON only, with these boolean keys and a short note:
- face: any human or animal face with visible features (eyes, nose or mouth). A figure seen from behind or far away with no features is false.
- lettering: any letters, words, numbers, signage, labels or text-like scribbles anywhere.
- logo: any logo, brand mark or emblem.
- corner_mark: any signature, watermark, stamp or small mark near a corner or edge.
- frame: the picture sits inside a border, frame, mat or margin instead of filling the whole square.
- off_palette: a clearly visible color outside deep blue, navy, warm white or cream, gold or yellow, and red or terracotta (for example a strong green, purple or pink area).
- note: a few words on anything true.`;

let done = new Set();
try {
  const prev = await readFile(out, "utf8");
  done = new Set(prev.split("\n").filter(Boolean).map((l) => JSON.parse(l).file));
} catch {}

const files = (await readdir(dir))
  .filter((f) => [".jpg", ".jpeg", ".png", ".webp"].includes(extname(f).toLowerCase()))
  .filter((f) => !done.has(f))
  .sort();
console.log(`${files.length} image(s) to check`);

async function check(file) {
  const buf = await readFile(join(dir, file));
  const ext = extname(file).slice(1).toLowerCase();
  const mime = ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`;
  const body = {
    model: MODEL,
    response_format: { type: "json_object" },
    messages: [{
      role: "user",
      content: [
        { type: "text", text: PROMPT },
        { type: "image_url", image_url: { url: `data:${mime};base64,${buf.toString("base64")}` } },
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
      const json = JSON.parse(content.replace(/^```(?:json)?\s*|\s*```$/g, ""));
      return { file, ...json };
    } catch (e) {
      if (attempt === 3) return { file, error: e instanceof Error ? e.message : String(e) };
    }
  }
}

let next = 0;
async function worker() {
  while (next < files.length) {
    const file = files[next++];
    const r = await check(file);
    await appendFile(out, JSON.stringify(r) + "\n");
    const flags = ["face", "lettering", "logo", "corner_mark", "frame", "off_palette"].filter((k) => r[k] === true);
    console.log(`${r.error ? "ERR " : flags.length ? "FLAG" : "ok  "} ${file} ${r.error ?? flags.join(",")}`);
  }
}
await Promise.all(Array.from({ length: Math.min(concurrency, files.length) }, worker));
