#!/usr/bin/env node
// Logo exploration, round 1: 24 concepts from Google's Nano Banana Pro model.
//
// Design exploration only. Nothing here is used by the app.
//
// Builds each prompt as STYLE LOCK + "Symbol: " + TERRITORY + CRAFT + LETTERING
// + NAME, for territories A to F and variations 1 to 4, and saves each result
// as <out>/<ID>.png (A1 to F4).
//
// Model: Nano Banana Pro. Google's OpenAI-compatible images route serves it
// under its preview code, gemini-3-pro-image-preview; the final code
// (gemini-3-pro-image) answers only on the native routes, which want the key in
// an x-goog-api-key header. This route reads the key from an
// Authorization: Bearer header. The cloud session's proxy injects that header,
// so this script never sees or stores the key. Run it locally with
// GEMINI_API_KEY set instead.
//
// Usage:
//   NODE_USE_ENV_PROXY=1 node scripts/logo-explore/generate.mjs \
//     [--out docs/rebuild-dec-2026/logo/round-1] [--model gemini-3-pro-image-preview]
//     [--only A1,B3] [--redo A1,B3] [--dry] [--max 24] [--concurrency 3]
//
// --only   limits the run to these IDs. IDs whose PNG already exists are skipped.
// --redo   regenerates these IDs even though their PNG exists.
//
// Every image is kept as <out>/attempts/<ID>.try<n>.png, and the newest also
// becomes <out>/<ID>.png. After review, copy a better try over <ID>.png if an
// older one wins.
// --dry    prints the prompts and makes no calls.
// --max    caps how many images this run may request (a spending guard).
//
// The model returns JPEG data, so each result is re-saved as a true PNG with
// Python's Pillow (python3 with PIL must be on the path).
//
// Every call appends one line to <out>/ledger.jsonl (id, try, model, ok, bytes,
// usage, error, prompt), so cost is counted from what was actually generated.

import { readFile, mkdir, appendFile, copyFile, access } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

// Re-save any image bytes as a PNG file, pixels unchanged.
function savePng(buf, file) {
  const py = "import sys; from PIL import Image; Image.open(sys.stdin.buffer).convert('RGB').save(sys.argv[1], optimize=True)";
  const r = spawnSync("python3", ["-I", "-c", py, file], { input: buf });
  if (r.status !== 0) throw new Error(`PNG convert failed: ${r.stderr}`);
}

const ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/openai/images/generations";

// ---- Building blocks (from the round 1 brief, verbatim) -------------------

const STYLE_LOCK =
  "A logo design presented flat on a pure white background. Solid black only. " +
  "A simple symbol with the brand name set beside or beneath it. " +
  "Flat vector style: no gradients, no shading, no 3D, no texture fills, no drop shadows, " +
  "no mockup, no paper, no frame, no extra words or taglines. " +
  "The symbol uses five shapes or fewer and stays recognizable when shrunk to a 32 pixel app icon. " +
  "Generous empty margin. Square image. " +
  "Warm, friendly, local to a California beach town, never corporate. " +
  "No animals, no birds, no sea creatures, no face on the sun, no sun rays, no arches, no bells.";

export const TERRITORIES = {
  A: {
    name: "Horizon",
    symbol: "a plain sun disc half set on a flat ocean horizon line.",
  },
  B: {
    name: "The day's path",
    symbol:
      "an open, thin, asymmetrical curved path with a single dot traveling along it from morning to evening. " +
      "It must not look like an architectural arch or a doorway.",
  },
  C: {
    name: "Ridge and wave",
    symbol: "one mountain ridge line above one wave line, where coastal mountains meet the sea.",
  },
  D: {
    name: "The pier",
    symbol: "a simple wooden pier seen side on, running out toward a small sun disc on the horizon.",
  },
  E: {
    name: "Day made",
    symbol:
      "a checkmark whose rising stroke also reads as a hillside or a wave, with one small dot as the sun.",
  },
  F: {
    name: "The D",
    symbol: "a capital letter D whose rounded bowl doubles as a half sun resting on a horizon line.",
  },
};

const CRAFT = {
  geometric: "Drawn with precise geometry, even line weight and smooth perfect curves.",
  hand:
    "Drawn with a slightly imperfect hand-made quality, like a carved rubber stamp or a linocut print: " +
    "confident shapes with gently irregular edges, still solid black and still simple.",
};

const LETTERING = {
  geometric:
    "The name is in custom lettering: a warm rounded humanist sans with soft terminals and one distinctive letter detail.",
  hand:
    "The name is hand-lettered in a warm upright sans, like a well-painted sign on a neighborhood shop. Not script, not cursive.",
};

const NAME = {
  short: "The name reads exactly: SB Daymaker. Daymaker is one word with a capital D.",
  long:
    "The name reads exactly: Santa Barbara Daymaker. Stack it in two lines: Santa Barbara small on top, " +
    "Daymaker large beneath. Daymaker is one word with a capital D.",
};

export const VARIATIONS = {
  1: { craft: "geometric", lettering: "geometric", name: "short", label: "Geometric, short name" },
  2: { craft: "geometric", lettering: "geometric", name: "long", label: "Geometric, long name" },
  3: { craft: "hand", lettering: "hand", name: "short", label: "Hand-made, short name" },
  4: { craft: "hand", lettering: "hand", name: "long", label: "Hand-made, long name" },
};

export function buildJobs() {
  const jobs = [];
  for (const [t, territory] of Object.entries(TERRITORIES)) {
    for (const [v, variation] of Object.entries(VARIATIONS)) {
      const prompt = [
        STYLE_LOCK,
        "Symbol: " + territory.symbol,
        CRAFT[variation.craft],
        LETTERING[variation.lettering],
        NAME[variation.name],
      ].join(" ");
      jobs.push({
        id: `${t}${v}`,
        territory: territory.name,
        variation: variation.label,
        expectedName: variation.name === "short" ? "SB Daymaker" : "Santa Barbara Daymaker",
        prompt,
      });
    }
  }
  return jobs;
}

// ---- Runner --------------------------------------------------------------

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}
const flag = (name) => process.argv.includes(`--${name}`);
const list = (name) => (arg(name, "") || "").split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
const exists = (p) => access(p).then(() => true, () => false);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const outDir = arg("out", "docs/rebuild-dec-2026/logo/round-1");
  const model = arg("model", "gemini-3-pro-image-preview");
  const only = list("only");
  const redo = list("redo");
  const max = Number(arg("max", "24"));
  const concurrency = Number(arg("concurrency", "3"));

  let jobs = buildJobs();
  if (flag("dry")) {
    for (const j of jobs) console.log(`\n[${j.id}] ${j.territory} / ${j.variation}\n${j.prompt}`);
    return;
  }

  await mkdir(join(outDir, "attempts"), { recursive: true });

  const pick = new Set([...only, ...redo]);
  if (pick.size) jobs = jobs.filter((j) => pick.has(j.id));

  const ledgerPath = join(outDir, "ledger.jsonl");
  const ledger = (await exists(ledgerPath))
    ? (await readFile(ledgerPath, "utf8")).trim().split("\n").filter(Boolean).map((l) => JSON.parse(l))
    : [];
  const triesSoFar = (id) => ledger.filter((l) => l.id === id && l.ok).length;

  const pending = [];
  for (const j of jobs) {
    const file = join(outDir, `${j.id}.png`);
    if (redo.includes(j.id) || !(await exists(file))) {
      pending.push(j);
    }
  }
  const run = pending.slice(0, max);
  console.log(`${run.length} image(s) to request with ${model}${pending.length > run.length ? ` (capped by --max ${max})` : ""}`);

  let next = 0;
  async function worker() {
    while (next < run.length) {
      const job = run[next++];
      const started = Date.now();
      const r = await generate(model, job.prompt);
      const tryNo = triesSoFar(job.id) + 1;
      if (r.ok) {
        const kept = join(outDir, "attempts", `${job.id}.try${tryNo}.png`);
        savePng(r.buf, kept);
        await copyFile(kept, join(outDir, `${job.id}.png`));
        ledger.push({ id: job.id, ok: true });
      }
      const line = {
        at: new Date().toISOString(),
        id: job.id,
        try: tryNo,
        model,
        ok: r.ok,
        bytes: r.buf?.length,
        format: r.format,
        usage: r.usage,
        error: r.error,
        ms: Date.now() - started,
        prompt: job.prompt,
      };
      await appendFile(ledgerPath, JSON.stringify(line) + "\n");
      console.log(`${r.ok ? "ok  " : "FAIL"} ${job.id} try ${tryNo} ${r.ok ? `${r.format} ${r.buf.length} bytes` : r.error}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, run.length) }, worker));
}

async function generate(model, prompt) {
  const body = { model, prompt, n: 1, size: "1024x1024", response_format: "b64_json" };
  let lastErr = "";
  for (let attempt = 1; attempt <= 4; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 240_000);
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
      if (res.status === 429 && text.includes("per_day")) {
        // A daily quota does not clear in minutes; stop instead of waiting.
        return { ok: false, error: `HTTP 429 daily quota: ${text.slice(0, 600)}` };
      }
      if (res.status === 429 || res.status === 503) {
        lastErr = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        await sleep(60_000 * attempt);
        continue;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 300)}`);
      const data = JSON.parse(text);
      const b64 = data?.data?.[0]?.b64_json;
      if (!b64) throw new Error(`No image in response: ${text.slice(0, 300)}`);
      const buf = Buffer.from(b64, "base64");
      const format = buf[0] === 0x89 ? "png" : buf[0] === 0xff ? "jpeg" : "other";
      return { ok: true, buf, format, usage: data.usage };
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

if (import.meta.url === `file://${process.argv[1]}`) await main();
