#!/usr/bin/env node
// Illustrated art generator (Rebuild spec V4, Appendix B).
//
// Calls Gemini image models through Google's OpenAI-compatible images route,
// which reads the key from an Authorization: Bearer header. The cloud session's
// proxy injects that header, so this script never sees or stores the key. Run
// it locally with GEMINI_API_KEY set instead.
//
// Usage:
//   NODE_USE_ENV_PROXY=1 node scripts/art/generate.mjs --sheet scripts/art/gate-b.json \
//     --out <dir> [--model gemini-2.5-flash-image] [--only live-music-day,hike-night] [--tag r2]
//     [--max 200] [--delay 15000]
//
// --max caps how many images this run may request (a spending guard); jobs
// whose output file already exists are skipped, so a stopped run can resume.
//
// Each job writes <out>/<id>.<model-short>[.<tag>].<ext> and appends one line to
// <out>/ledger.jsonl (id, model, prompt, bytes, ok, error) so cost is counted
// from what was actually generated, rejects included.

import { readFile, writeFile, mkdir, appendFile, readdir } from "node:fs/promises";
import { join } from "node:path";

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/images/generations";

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}

const sheetPath = arg("sheet");
const outDir = arg("out");
const model = arg("model", "gemini-2.5-flash-image");
const only = (arg("only", "") || "").split(",").filter(Boolean);
const tag = arg("tag", "");
const concurrency = Number(arg("concurrency", "3"));
const max = Number(arg("max", "100000"));
// Pause after each request (ms). Google limits how fast a new billing account
// may spend; a refusal for that (HTTP 429) also waits and tries again.
const delay = Number(arg("delay", "0"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (!sheetPath || !outDir) {
  console.error("Need --sheet and --out");
  process.exit(1);
}

const sheet = JSON.parse(await readFile(sheetPath, "utf8"));
const shortModel = model
  .replace("gemini-", "")
  .replace("-preview", "")
  .replace(/[^a-z0-9.]+/g, "-");

// Build one job per subject per lighting.
const jobs = [];
for (const s of sheet.subjects) {
  for (const [light, suffix] of Object.entries(sheet.lighting)) {
    const id = `${s.id}-${light}`;
    if (only.length && !only.includes(id)) continue;
    const prompt = `${sheet.style} ${s.prompt} ${suffix}`;
    jobs.push({ id, prompt });
  }
}

await mkdir(outDir, { recursive: true });

// Resume: skip a job whose file for this model and tag is already on disk.
const existing = new Set(await readdir(outDir));
const stem = (id) => `${id}.${shortModel}${tag ? "." + tag : ""}.`;
const pending = jobs.filter((j) => ![...existing].some((f) => f.startsWith(stem(j.id))));
jobs.length = 0;
jobs.push(...pending.slice(0, max));
console.log(`${jobs.length} image(s) to request${pending.length > jobs.length ? ` (capped by --max ${max})` : ""}`);

async function generate(job) {
  const body = { model, prompt: job.prompt, n: 1, response_format: "b64_json" };
  let lastErr = "";
  for (let attempt = 1; attempt <= 5; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 180_000);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // Placeholder: the session proxy replaces it with the real key.
          Authorization: `Bearer ${process.env.GEMINI_API_KEY || "proxy-injected"}`,
        },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      const text = await res.text();
      if (res.status === 429) {
        lastErr = `HTTP 429: ${text.slice(0, 200)}`;
        await sleep(90_000 * attempt);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      const data = JSON.parse(text);
      const b64 = data?.data?.[0]?.b64_json;
      if (!b64) throw new Error(`No image in response: ${text.slice(0, 300)}`);
      const buf = Buffer.from(b64, "base64");
      const ext = buf[0] === 0x89 ? "png" : "jpg";
      const file = join(outDir, `${job.id}.${shortModel}${tag ? "." + tag : ""}.${ext}`);
      await writeFile(file, buf);
      return { ok: true, file, bytes: buf.length, attempt };
    } catch (e) {
      lastErr = e instanceof Error ? e.message : String(e);
      // Anything but a rate refusal gets one retry only: a timed-out request
      // may still have been billed.
      if (attempt >= 2) break;
    } finally {
      clearTimeout(timer);
    }
  }
  return { ok: false, error: lastErr };
}

let next = 0;
async function worker() {
  while (next < jobs.length) {
    const job = jobs[next++];
    const started = Date.now();
    const r = await generate(job);
    const line = {
      at: new Date().toISOString(),
      id: job.id,
      model,
      tag,
      ok: r.ok,
      file: r.file,
      bytes: r.bytes,
      attempts: r.attempt,
      error: r.error,
      ms: Date.now() - started,
      prompt: job.prompt,
    };
    await appendFile(join(outDir, "ledger.jsonl"), JSON.stringify(line) + "\n");
    console.log(`${r.ok ? "ok  " : "FAIL"} ${job.id} ${model} ${r.ok ? r.file : r.error}`);
    if (delay) await sleep(delay);
  }
}

await Promise.all(Array.from({ length: Math.min(concurrency, jobs.length) }, worker));
