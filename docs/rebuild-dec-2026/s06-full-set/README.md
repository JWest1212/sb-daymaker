# S06 full set: Gemini prompts

Design exploration only, December 3, 2026. Nothing in the live app, its tokens or its art changed.

Jim chose the S06 Mission fresco style and is making the full picture set with Gemini (Nano Banana Pro) in its chat app. This folder holds everything needed to do that and to bring the results back.

## The set

- **Size:** the site shows 182 pictures, a day and a night version of each of the 91 subjects in `public/art/manifest.json`.
  - `lib/art/pick.ts` picks the subject from the event, the variant from its id, and night from one hour before sunset.
  - The 91 subjects come from `scripts/art/full-set.json` plus the six Gate B samples in `scripts/art/gate-b.json`.
- **`subjects.json`:** every subject's scene, plus what changes between its day and night pictures.
  - Scenes keep the live descriptions. A few are reworded where the old one was dark (film, cellar, club) or could invite lettering (books, bottles, banners, the courthouse clock).
- **Night pictures:** these follow the color round's feedback: a warm, light dusk with glowing lamps and a peach and lavender sky, never navy or dark.

## Already made

- **`made/`:** 15 of Jim's S06 test paintings already fill one picture of a subject each. They are saved under their slot names, unchanged.
- **The theater painting:** `theater-2-night` has a blank strip below y=872 that finishing will crop.
- **Their partner pictures:** the prompts describe each made picture's partner with the made picture's own scene, so the pair matches.

## The prompts

- **`prompts.md`:** 22 standalone prompts that make the other 167 pictures.
  - Each prompt has 4 to 8 pictures, and a subject's day and night always share a batch.
  - Each one repeats the full style, colors, day and night rules and the card rules, and tells Gemini to finish the batch in one reply and label every picture with its file name.
- **Phone page:** https://claude.ai/artifact/31wp7zNZjmYMQ1zGWeXPVr has the same prompts with a copy button, a done checkbox per batch, and the three reference paintings to attach every time:
  - `farmers-market-1-day`
  - `wine-1-night`
  - `band-1-night`

Rebuild with `python3 -B scripts/s06-full-set/build_prompts.py --images <folder with 1.jpg to 15.jpg> [--page <dir>]`. The script checks that the subjects match the live manifest exactly.

## The API run

Jim switched from the Gemini app to the Gemini API on Dec 3. He stocked $30 for it, and the run's cap is $28.50.

- **Per-picture prompts:** `image-prompts.json`, written by `build_prompts.py`.
  - The API route takes text only, so no reference pictures go with them.
  - Each prompt carries the full S06 style, the colors, that picture's light, the rules and its scene.
- **Runner:** `scripts/s06-full-set/generate.mjs`.
  - Raw tries go to a scratch folder outside the repo, and every billed call is logged in `ledger.jsonl`.
- **Finishing:** `scripts/s06-full-set/finish.py`.
  - It trims with the live `trim_square` and writes WebP at 1024 and 256 into `art/`, laid out like `public/art`.
- **Sample first:** at Jim's request, a sample of 25 ran before the rest, for $3.89 including 4 remakes. Review page: https://claude.ai/artifact/3642FBmg51bnRrKGEPwqd8
  - **Rules tightened:** two tries came back as a photo of a canvas, one had a plaster border, and one had a half-visible face. The rules now forbid canvas edges, plaster borders and unasked-for people.
  - **One crop in code:** `farmers-market-3-day` came back as a canvas photo twice, so its second try is cropped to the painted face (`MANUAL_CROPS`).
- **Jim's notes on the sample, Dec 3:**
  - The beer garden at night and the food festival were too symmetrical.
  - The beer and the Mesa were cartoonish. The Mesa should be Shoreline Park with the cliffs behind.
  - The band pictures need subtle Santa Barbara arches and palms behind the stage.
  - Every picture should carry at least one Santa Barbara element.
- **What changed:**
  - Every subject in `subjects.json` now has an `sb` field, its Santa Barbara touch, which goes into its prompt.
  - The rules ask for an off-center, painted-from-life view, never mirror symmetrical or cartoonish.
  - The flagged scenes were rewritten. `wine-2` read as Tuscany and `theater-4` as any theater, so they were rewritten too.
- **18 of the 25 remade:** every sample picture without a clear Santa Barbara element was remade with the new prompts.
- **Daily limit:** Google allows this account (Tier 1) 250 requests a day for this model, and the earlier style rounds used most of Dec 3's. The run paused at 47 of 167 and finished on Dec 4 (below).
- **Free fixes:** pictures that came back as a photo of a canvas, with a ragged plaster margin or with a faint signature are cropped to the clean painted area in `finish.py` (`MANUAL_CROPS`), with no new call.
- **Automatic check:** `scripts/s06-full-set/check.mjs` asks a Gemini vision model about each finished picture: faces, lettering, frames, dark night, symmetry, cartoonishness and its Santa Barbara element. Results go in `checks.jsonl`, and Claude still looks at every picture.

## The Dec 4 run

The daily limit reset at midnight Pacific, and the run finished the set on Dec 4.

- **Main run:** 120 pictures, 119 back on the first pass. `storytime-2-night` failed after four waits and was made in the first remake batch.
- **Spend limit:** besides the 250 a day, Google has a short-term spend-based rate limit. Running the image calls and the vision check at the same time tripped it.
  - The runner waits and retries a 429 or 503, and a call that never succeeds is not billed.
  - Check records that errored are checked again on the next run of `check.mjs`.
  - The remakes ran two at a time to stay under it.
- **Free crops:** 12 more pictures are cropped in `finish.py` (`MANUAL_CROPS`), for photos of a canvas, ragged plaster or deckle margins, and small signatures. `festival-parade-1-night` is cropped off-center, which drops its signature and eases its symmetry.
  - Several "marks in a corner" from the check were only plaster texture or cracks when zoomed in, and were kept.
- **Angled scenes:** eight scenes that came back mirror symmetrical were rewritten with an angled, off-center view: `museum-1`, `gallery-4`, `theater-1`, `theater-3`, `wine-4`, `classical-1`, `dj-1` and `spectator-sports-1`.
- **Remakes, first batch (13):** the missing `storytime-2-night`, three with lettering or numbers (`family-festival-1-night`, `area-upper_state-1-night`, `spectator-sports-1-day`) and nine symmetrical ones with the angled scenes.
- **Remakes, second batch (7):** `cocktails-1-night` (a flat blue block), `beer-4-night` (a navy patch), `beach-3-day` (mirrored chairs), `beer-1-night` (too dark), `wildlife-1-night` (flat, close to cartoonish), `sunset-1-night` (flat) and `museum-1-day` (its second try looked like a 3D render).
  - `beach-3`, and the night light of `beer-1` and `beer-4`, were reworded in `subjects.json` first.
- **Kept after a look:** a few small off-scene details (an open laptop in `library-class-5-day`, a blue curtain in `storytime-3-day`), flat color blocks in `storytime-2-day` and `storytime-3-night`, and pelicans in `on-the-water` (birds are banned only in the logo).

## Where it ended

- **182 of 182** pictures finished in `art/`: 15 of Jim's own paintings and 167 from the API.
- **38** came from a later try, and **21** are cropped in code at no cost.
- **Cost:** 210 billed calls, $28.14 of the $28.50 cap ($9.51 on Dec 3, $18.63 on Dec 4). About two pictures' worth ($0.36) is left.
- **Review page:** https://claude.ai/artifact/Qr8JxtWcv7F7fbHGHxdni9 shows every pair, with what was remade or cropped and why.

## Next

The API run does the naming, trimming, sizing and checking itself (`generate.mjs`, `finish.py`, `check.mjs`). The finished set in `art/` is laid out like `public/art`, but it goes into the live app only when Jim approves. Until then nothing in `public/art`, the manifest or the live app changes.
