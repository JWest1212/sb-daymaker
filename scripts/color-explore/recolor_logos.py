"""Recolor round 1 logos into a palette, in code, keeping every pixel's shape.

Design exploration only. Jim chose code over Nano Banana for this step
(December 3, 2026): Nano Banana Pro takes an input image only on Google's
native route, which this environment's saved key cannot reach.

How it works: each round 1 PNG is black on white. Each pixel's darkness is its
coverage (alpha). Solid parts are split into connected shapes, each shape is
given a palette role by where it sits, edge pixels take the role of the nearest
solid pixel, and every pixel is painted  stucco * (1 - alpha) + role * alpha.
No shape, letter or spacing can change, and only palette colors (and their
soft edges into stucco) appear.

Roles per logo:
  C3, C4  ridge = derived ridge green, wave = ocean, lettering = ink,
          capital D of Daymaker = roof (the "small touch of roof red")
  D3      pier = roof, sun disc = sun, lettering = ink
  D4      pier = roof, horizon line = ocean, sun disc = sun, lettering = ink
  E3      check-and-wave stroke = ocean, hill = ridge green, sun dot = sun,
          lettering = ink, capital D = roof

Usage:
  python3 scripts/color-explore/recolor_logos.py --favorites 1D,2A,3E,6B
Writes docs/rebuild-dec-2026/color-explore/round-1/logos/<palette>-<logo>.png:
C4 for all 36 palettes, and C3, D3, D4, E3 for the favorite palettes.
"""
import argparse
import json
import os

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = "docs/rebuild-dec-2026/color-explore/round-1"
SRC = "docs/rebuild-dec-2026/logo/round-1"
OUT = os.path.join(ROOT, "logos")


def rgb(h):
    return np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)], dtype=float)


def parts(logo):
    """Return alpha (0..1) and a per-pixel role name array for a logo."""
    g = np.asarray(Image.open(os.path.join(SRC, f"{logo}.png")).convert("L"), dtype=float)
    alpha = np.clip((250 - g) / 240, 0, 1)  # the near-white JPEG noise counts as background
    core = g < 128
    lab, n = ndimage.label(core)
    boxes = ndimage.find_objects(lab)
    role_of = {}
    for i, (ys, xs) in enumerate(boxes, start=1):
        x0, y0 = xs.start, ys.start
        if logo in ("C3", "C4"):
            if x0 < 390:  # the symbol: two strokes, ridge above the wave
                others = [b for b in boxes if b[1].start < 390]
                lower = max(others, key=lambda b: b[0].start)
                role_of[i] = "wave" if (ys, xs) == lower else "ridge"
            else:  # lettering; the capital D is the tall shape that starts Daymaker
                is_d = (logo == "C3" and 540 <= x0 <= 550) or (logo == "C4" and 395 <= x0 <= 402 and y0 > 480)
                role_of[i] = "roof" if is_d else "ink"
        elif logo == "D3":
            if y0 >= 580:
                role_of[i] = "ink"
            elif 580 <= x0 <= 590 and y0 < 300:
                role_of[i] = "sun"
            else:
                role_of[i] = "roof"
        elif logo == "D4":
            if x0 < 480 and y0 < 530:
                role_of[i] = "horizon+sun" if (y0 < 340 and xs.stop - x0 > 300) else "roof"
            else:
                role_of[i] = "ink"
        elif logo == "E3":
            if y0 >= 530:
                role_of[i] = "roof" if 460 <= x0 <= 472 else "ink"  # the capital D
            elif xs.stop - x0 > 300:
                role_of[i] = "ocean"  # the check whose rising stroke is the wave
            elif 250 <= x0 <= 255:
                role_of[i] = "sun"
            else:
                role_of[i] = "ridge"  # the hill
    # Edge pixels take the label of the nearest solid pixel.
    _, (iy, ix) = ndimage.distance_transform_edt(~core, return_indices=True)
    near = lab[iy, ix]
    roles = np.empty(g.shape, dtype=object)
    for i, r in role_of.items():
        roles[near == i] = r
    # D4: the horizon line and the sun touch, so split them: the sun is the
    # part that survives an opening wider than the line is thick.
    if logo == "D4":
        hs = near == next(i for i, r in role_of.items() if r == "horizon+sun")
        solid = (lab == next(i for i, r in role_of.items() if r == "horizon+sun"))
        sun = ndimage.binary_opening(solid, structure=np.ones((17, 17)))
        sun = ndimage.binary_dilation(sun, iterations=3) & hs
        roles[hs] = "ocean"
        roles[sun] = "sun"
    roles[roles == None] = "ink"  # noqa: E711  (pixels far from any shape have alpha 0)
    return alpha, roles


def paint(alpha, roles, palette):
    r = palette["roles"]
    colors = {
        "ink": r["ink"], "ocean": r["ocean"], "roof": r["roof"], "sun": r["sun"],
        "ridge": palette["derived"]["ridge"], "wave": r["ocean"],
    }
    out = np.empty(alpha.shape + (3,))
    for name, hexv in colors.items():
        m = roles == name
        out[m] = rgb(hexv)
    bg = rgb(r["stucco"])
    a = alpha[..., None]
    img = bg * (1 - a) + out * a
    return Image.fromarray(np.round(img).astype(np.uint8), "RGB")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--favorites", default="", help="palette ids that also get C3, D3, D4 and E3")
    args = ap.parse_args()
    favs = [f for f in args.favorites.split(",") if f]
    palettes = json.load(open(os.path.join(ROOT, "palettes.json")))["palettes"]
    os.makedirs(OUT, exist_ok=True)
    cache = {}
    count = 0
    for p in palettes:
        for logo in (["C3", "C4", "D3", "D4", "E3"] if p["id"] in favs else ["C4"]):
            if logo not in cache:
                cache[logo] = parts(logo)
            paint(*cache[logo], p).save(os.path.join(OUT, f"{p['id']}-{logo}.png"), optimize=True)
            count += 1
    print(f"{count} logos written to {OUT}")


if __name__ == "__main__":
    main()
