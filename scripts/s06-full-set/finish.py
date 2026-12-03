"""Finish the S06 full set the way the live art is finished.

For every picture with a raw try (the newest one wins) and for Jim's 15 made
paintings: trim a drawn frame or mat and crop a centered square with the live
trim_square (scripts/art/finish.py), resize to 1024, and write WebP at 1024 and
256 pixels with the live settings into docs/rebuild-dec-2026/s06-full-set/art/,
laid out like public/art so the set can be dropped in later. Also writes
art/metrics.json (share of dark pixels, mean lightness) for the night check.
Design exploration only: nothing here touches public/art.

Usage: python3 -B scripts/s06-full-set/finish.py --raw DIR --images DIR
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
ap.add_argument("--images", required=True)
a = ap.parse_args()

subjects = json.load(open(os.path.join(ROOT, "subjects.json")))["subjects"]
made = {f"{s['id']}-{light}": n for s in subjects for light, n in s.get("made", {}).items()}
CROPS = {11: (76, 0, 948, 872)}  # the theater painting stops at y=872; below it is blank canvas
# (picture, try) -> crop box in pixels, for a try that came back as a photo of a canvas twice.
MANUAL_CROPS = {("farmers-market-3-day", 2): (106, 105, 916, 915)}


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
        im = Image.open(os.path.join(a.images, f"{n}.jpg")).convert("RGB")
        trimmed = n in CROPS
        if trimmed:
            im = im.crop(CROPS[n])
        else:
            im, trimmed = live.trim_square(os.path.join(a.images, f"{n}.jpg"))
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
