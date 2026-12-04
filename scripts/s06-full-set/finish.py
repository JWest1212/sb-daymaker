"""Finish the S06 full set the way the live art is finished.

For every picture with a raw try (the newest one wins) and for Jim's 15 made
paintings: trim a drawn frame or mat and crop a centered square with the live
trim_square (scripts/art/finish.py), resize to 1024, and write WebP at 1024 and
256 pixels with the live settings into docs/rebuild-dec-2026/s06-full-set/art/,
laid out like public/art so the set can be dropped in later. Also writes
art/metrics.json (share of dark pixels, mean lightness) for the night check.
Design exploration only: nothing here touches public/art.

Usage: python3 -B scripts/s06-full-set/finish.py --raw DIR
"""
import argparse
import importlib.util
import json
import os
import re
import sys

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True
ROOT = "docs/rebuild-dec-2026/s06-full-set"
ART = os.path.join(ROOT, "art")
spec = importlib.util.spec_from_file_location("live_finish", "scripts/art/finish.py")
live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(live)

ap = argparse.ArgumentParser()
ap.add_argument("--raw", required=True)
a = ap.parse_args()

subjects = json.load(open(os.path.join(ROOT, "subjects.json")))["subjects"]
made = {f"{s['id']}-{light}": n for s in subjects for light, n in s.get("made", {}).items()}
CROPS = {11: (76, 0, 948, 872)}  # the theater painting stops at y=872; below it is blank canvas
# (picture, try) -> crop box in pixels, for a try that came back as a photo of a canvas, with a ragged
# plaster margin or a signature, or (theater-4-day) straight down the middle after three tries.
MANUAL_CROPS = {
    ("farmers-market-3-day", 2): (106, 105, 916, 915),
    ("gallery-3-day", 2): (57, 52, 971, 966),  # painted face x 49..978, y 45..971, inset past the canvas edge
    ("gallery-3-night", 2): (84, 72, 940, 928),  # painted face x 78..946, y 66..935
    ("hike-2-night", 1): (0, 0, 968, 968),  # a faint signature at x 917..977, y 980..997
    ("band-5-day", 1): (93, 92, 931, 930),  # a photo of a canvas on a wall
    ("band-1-day", 1): (73, 72, 953, 952),  # a ragged plaster margin, face x 53..973, y 43..981
    ("open-mic-1-night", 1): (52, 50, 975, 973),  # a ragged plaster margin
    ("theater-3-day", 1): (107, 106, 918, 917),  # a ragged plaster margin, face x 87..938, y 86..937
    ("latin-1-day", 1): (100, 0, 1024, 924),  # a scribble like a signature at x 50..85, y 929..944
    ("theater-4-day", 3): (180, 140, 1024, 984),  # three tries came back straight down the aisle; off-center crop
    # Dec 4, the rest of the set
    ("beer-4-day", 1): (47, 45, 981, 979),  # a ragged plaster margin
    ("dance-1-night", 1): (47, 25, 977, 955),  # a ragged border, and a small signature at x 820..870, y 965..975
    ("talk-1-day", 1): (46, 44, 980, 978),  # a white deckle margin, face x 38..988, y 38..983
    ("wine-4-day", 1): (66, 66, 957, 957),  # a photo of the canvas lying on a wooden floor
    ("dinner-1-night", 1): (28, 24, 1000, 996),  # a ragged plaster margin
    ("farmers-market-5-day", 1): (68, 64, 954, 950),  # a photo of a canvas, face x 61..961, y 56..1000
    ("farmers-market-2-day", 1): (166, 157, 858, 849),  # a small canvas photographed on a wall, face x 157..866, y 145..855
    ("area-funk_zone-1-night", 1): (46, 44, 980, 978),  # a white deckle margin
    ("area-montecito_carpinteria-1-night", 1): (36, 32, 990, 986),  # a ragged plaster margin
    ("area-mission_riviera-1-night", 1): (0, 0, 980, 980),  # a faint signature at x 30..75, y 985..1000
    ("festival-parade-1-night", 1): (0, 30, 940, 970),  # a signature at x 964..1004, y 991..1011; off-center crop
    ("hike-5-day", 1): (20, 0, 1004, 984),  # a faint signature at x 623..666, y 989..996
}


def L_of(im):
    c = np.asarray(im, dtype=float) / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    Y = 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]
    return np.where(Y > 0.008856, 116 * np.cbrt(Y) - 16, 903.3 * Y)


sources = {}
for f in os.listdir(a.raw):
    m = re.match(r"^(.+)\.try(\d+)\.\w+$", f)
    if m and (m.group(1) not in sources or int(m.group(2)) > sources[m.group(1)][0]):
        sources[m.group(1)] = (int(m.group(2)), os.path.join(a.raw, f))

for size in (1024, 256):
    os.makedirs(os.path.join(ART, str(size)), exist_ok=True)
metrics_path = os.path.join(ART, "metrics.json")
metrics = json.load(open(metrics_path)) if os.path.exists(metrics_path) else {}

jobs = [(k, n, None) for k, n in made.items()] + [(k, None, v) for k, v in sources.items()]
for key, n, src in jobs:
    if n is not None:
        path = os.path.join(ROOT, "made", f"{key}.jpg")  # Jim's painting, unchanged, saved by build_prompts.py
        im = Image.open(path).convert("RGB")
        trimmed = n in CROPS
        if trimmed:
            im = im.crop(CROPS[n])
        else:
            im, trimmed = live.trim_square(path)
    elif (key, src[0]) in MANUAL_CROPS:
        im, trimmed = Image.open(src[1]).convert("RGB").crop(MANUAL_CROPS[(key, src[0])]), True
    else:
        im, trimmed = live.trim_square(src[1])
    im = im.convert("RGB")
    if im.size != (1024, 1024):
        im = im.resize((1024, 1024), Image.LANCZOS)
    for size in (1024, 256):
        out = im if size == 1024 else im.resize((256, 256), Image.LANCZOS)
        out.save(os.path.join(ART, str(size), f"{key}.webp"), "WEBP", quality=82 if size == 1024 else 80, method=6)
    L = L_of(im)
    metrics[key] = {"source": f"made image {n}" if n is not None else f"try {src[0]}", "trimmed": bool(trimmed),
                    "dark_pct": round(float((L <= 30).mean() * 100), 1), "mean_L": round(float(L.mean()), 1)}

json.dump(dict(sorted(metrics.items())), open(metrics_path, "w"), indent=1)
print(f"{len(jobs)} pictures finished ({len(made)} made, {len(sources)} generated); trimmed",
      sum(1 for k, *_ in jobs if metrics[k]["trimmed"]))
heavy = {k: v for k, v in metrics.items() if v["dark_pct"] >= 10 or v["mean_L"] < 55}
print("dark or heavy:", heavy or "none")
