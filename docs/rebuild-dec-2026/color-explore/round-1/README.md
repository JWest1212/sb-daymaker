# Color directions, round 1

Design exploration only, December 3, 2026. Nothing in the live app, its tokens or its art changed.

Open `index.html` on a phone. The `sheets/` folder holds one picture per family plus `five-logos.jpg`.

## What is here

- `palettes.json`: 36 palettes in 6 families. Each one has six roles (ocean, mountain, stucco, roof, sun, ink), plus derived colors and contrast checks. Every ink passes 4.5:1 on its stucco (8.9 to 14.3), so no ink needed fixing.
- `art/`: 72 finished pictures, one day and one evening per palette, at 1024px. `art/attempts/` keeps every raw try. `art/checks.jsonl` holds the vision checks and `art/metrics.json` the measured dark and light shares. `art/web/` has the 720px copies the page uses.
- `logos/`: C4 in all 36 palettes, plus C3, D3, D4 and E3 in 1D, 2B, 3E and 6A, all as full-size PNG. `logos/web/` has the cropped copies the page uses.
- `now/`: two live pictures, copied unchanged for comparison.
- `ledger.jsonl`: every billed image call.

## How it was made

- Art: the live style instruction from `scripts/art/full-set.json`, unchanged except for two things. The color sentence now names the palette's six colors by name and hex, and the navy night wording is replaced by a light, warm dusk. Model: Nano Banana Pro (preview model code) on Google's OpenAI-compatible images route. Script: `scripts/color-explore/generate.mjs`.
- Logos: recolored in code from the round 1 PNGs, at Jim's choice, because Nano Banana Pro takes an input image only on Google's native route, which this environment's saved key cannot reach. Every shape and letter is the round 1 drawing. The ridge is a deeper mountain green, the wave is ocean, the lettering is ink, and the capital D carries the roof red. Script: `scripts/color-explore/recolor_logos.py`.
- Page and sheets: `scripts/color-explore/prep_page.py`, then `scripts/color-explore/build-page.mjs`.

## Cost and failures

- Images: 84 billed calls at $0.134, $11.26 in total. That is 83 art calls and 1 probe of the image-edit route. The vision checks cost a few cents, and the logos cost nothing.
- Retried, all passing now:
  - Lettering: 2E-day (a price sign) and 2F-day (scribbles).
  - Palette swatches drawn into the picture: 3E-evening.
  - Subject too small at 100px: 1C, 4B and 5F evening, and 2A evening, which needed 3 tries.
  - Largest area not light: 1A-evening, 1C-day and 2D-day.
- 20 pictures had a drawn frame or margin, which the live trimmer removed.
- Noted, not retried: 6C and 6E evening pour a deep burgundy wine that sits a little outside the palette.
