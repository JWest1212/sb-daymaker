# Art styles, round 1

Design exploration only, December 3, 2026. Nothing in the live app, its tokens or its art changed.

Jim's brief: 16 completely new and different art styles, in a wide range, that feel premium, interesting, cool and local. They keep the color feedback from the color round: Santa Barbara's own colors (ocean blue, very light green hills, white stucco, terracotta roofs), rich and vibrant but tasteful, light, never navy or moody.

Open `index.html` on a phone. `sheets/styles-1.jpg` (S01 to S08) and `sheets/styles-2.jpg` (S09 to S16) are the same pictures, one image each.

## What is here

- `art/`: 64 finished pictures at 1024px. Each of the 16 styles has four card subjects:
  - a farmers market (day)
  - the coast with the wharf (day)
  - wine on a patio (dusk)
  - a small music stage (dusk)
- `art/attempts/`: every raw try.
- `art/checks.jsonl`: vision checks. The last line for each file is the current one.
- `art/metrics.json`: measured lightness of each picture.
- `art/web/`: 720px copies for the page.
- `ledger.jsonl`: every billed image call, with its full prompt.

## How it was made

- **Prompt:** every prompt is the style's medium, then one shared color sentence (the 1D Bright postcard colors as references), then the live art's rules, then the subject and its light. The live art's rules are: one centered subject readable at thumbnail size, square, full bleed, no faces, text, logos, borders or watermark. Script: `scripts/style-explore/generate.mjs`.
- **Model:** Nano Banana Pro (preview model code) on Google's OpenAI-compatible images route.
- **Finishing:** the live site's own frame trimmer, then measurements and the web copies. Script: `scripts/style-explore/finish_art.py`. Vision check: `scripts/style-explore/check-art.mjs`.
- **Prompt changes after the first pass:**
  - Some styles came back as a photo of the artwork: on a table, in a sketchbook, in a hand or in a frame. The shared rules now say to show only the artwork.
  - Cut paper (S07) and needlepoint (S11) also ask for a close-up crop from inside a larger piece.
- **Two pictures cropped in code:** S07 stage and S02 stage kept a frame through three tries. Their third try is cropped to the artwork inside the frame; see `MANUAL_CROPS` in `finish_art.py`.

## Cost and failures

- **Images:** 87 billed calls at $0.134, $11.66 in total. The vision checks cost a few cents.
- **Refused calls:** five calls were refused by Google's spending-rate limit. They were not billed, and they ran again more slowly.
- **Retried for a frame or a photographed artwork, all passing now:**
  - S02 market and stage
  - S03 coast, wine and stage
  - S04 stage
  - S06 coast (the third try also removed a small signature)
  - S07 all four
  - S11 all four
  - S12 wine
  - S16 market
- **Kept with a note:** S07 coast and S07 wine show a strip of layered paper at one edge, which reads as part of the cut-paper look. S02 market has small figures seen from the side with no visible features.
