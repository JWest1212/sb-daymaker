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
- **Daily limit:** Google allows this account (Tier 1) 250 requests a day for this model, and the earlier style rounds used most of Dec 3's. The run paused at 47 of 167 and continues after midnight Pacific.
- **Free fixes:** pictures that came back as a photo of a canvas, with a ragged plaster margin or with a faint signature are cropped to the clean painted area in `finish.py` (`MANUAL_CROPS`), with no new call.
- **Automatic check:** `scripts/s06-full-set/check.mjs` asks a Gemini vision model about each finished picture: faces, lettering, frames, dark night, symmetry, cartoonishness and its Santa Barbara element. Results go in `checks.jsonl`, and Claude still looks at every picture.

## Next

The API run does the naming, trimming, sizing and checking itself (`generate.mjs`, `finish.py`, `check.mjs`). The finished set in `art/` is laid out like `public/art`, but it goes into the live app only when Jim approves.
