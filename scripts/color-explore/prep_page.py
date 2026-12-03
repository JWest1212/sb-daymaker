"""Make the light, phone-sized copies the color review page shows.

  art/web/<id>-<scene>.jpg   720px JPEG copies of the 72 finished pictures
  logos/web/<file>.png       each recolored logo cropped to its drawing,
                             the same crop for every palette of one logo
  now/                       the two live pictures the page compares against
                             (copied from public/art/1024, unchanged)

The full-size art and logos stay where they are; this only adds copies.
Design exploration only. Usage: python3 scripts/color-explore/prep_page.py
"""
import os
import re
import shutil

import numpy as np
from PIL import Image

ROOT = "docs/rebuild-dec-2026/color-explore/round-1"
SRC_LOGOS = "docs/rebuild-dec-2026/logo/round-1"
NOW = ["farmers-market-1-day.webp", "wine-1-night.webp"]

os.makedirs(os.path.join(ROOT, "art/web"), exist_ok=True)
os.makedirs(os.path.join(ROOT, "logos/web"), exist_ok=True)
os.makedirs(os.path.join(ROOT, "now"), exist_ok=True)

n = 0
for f in sorted(os.listdir(os.path.join(ROOT, "art"))):
    if re.match(r"^[1-6][A-F]-(day|evening)\.jpg$", f):
        im = Image.open(os.path.join(ROOT, "art", f)).convert("RGB").resize((720, 720), Image.LANCZOS)
        im.save(os.path.join(ROOT, "art/web", f), quality=84, optimize=True, progressive=True)
        n += 1

crops = {}
for logo in ("C3", "C4", "D3", "D4", "E3"):
    g = np.asarray(Image.open(os.path.join(SRC_LOGOS, f"{logo}.png")).convert("L"))
    ys, xs = np.nonzero(g < 200)
    pad = 28
    crops[logo] = (max(xs.min() - pad, 0), max(ys.min() - pad, 0), min(xs.max() + pad, 1023), min(ys.max() + pad, 1023))

m = 0
for f in sorted(os.listdir(os.path.join(ROOT, "logos"))):
    mm = re.match(r"^[1-6][A-F]-(C3|C4|D3|D4|E3)\.png$", f)
    if mm:
        im = Image.open(os.path.join(ROOT, "logos", f)).crop(crops[mm.group(1)])
        im.save(os.path.join(ROOT, "logos/web", f), optimize=True)
        m += 1

for f in NOW:
    shutil.copyfile(os.path.join("public/art/1024", f), os.path.join(ROOT, "now", f))

print(f"{n} art copies, {m} logo crops, {len(NOW)} live pictures; crops {crops}")
