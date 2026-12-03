"""Finish the style-exploration art the way the live art was finished.

For each <style>-<subject>.jpg in docs/rebuild-dec-2026/style-explore/round-1/art:
  1. start from the newest raw try in art/attempts (so reruns are safe),
  2. trim a drawn frame, film border or mat and crop a centered square with the
     live pipeline's own trim_square (scripts/art/finish.py), resized back to 1024,
  3. measure: dark_pct (share of pixels with CIE L* of 30 or less), light_pct
     (L* of 80 or more) and mean_L, written to art/metrics.json,
  4. write 720px web copies to art/web/ for review pages.
Two pictures kept their frame through three tries, so their final try is
cropped in code to the artwork inside the frame (MANUAL_CROPS, as fractions).
Design exploration only. Usage: python3 scripts/style-explore/finish_art.py
"""
import importlib.util
import json
import os
import re
import sys

import numpy as np
from PIL import Image

ROOT = "docs/rebuild-dec-2026/style-explore/round-1"
ART = os.path.join(ROOT, "art")

spec = importlib.util.spec_from_file_location("live_finish", "scripts/art/finish.py")
live = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(live)


def srgb_to_L(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    Y = 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]
    return np.where(Y > 0.008856, 116 * np.cbrt(Y) - 16, 903.3 * Y)


# (job, try) -> (left, top, right, bottom) as fractions of the raw image.
MANUAL_CROPS = {
    ("S07-stage", 3): (0.23, 0.235, 0.77, 0.775),   # the scene inside the shadow box
    ("S02-stage", 3): (0.04, 0.04, 0.96, 0.96),       # inside the sketchbook page edge
}

os.makedirs(os.path.join(ART, "web"), exist_ok=True)
metrics = {}
for f in sorted(os.listdir(ART)):
    m = re.match(r"^(S\d\d)-(market|coast|wine|stage)\.jpg$", f)
    if not m:
        continue
    job = f[:-4]
    tries = sorted((t for t in os.listdir(os.path.join(ART, "attempts")) if t.startswith(job + ".try")),
                   key=lambda t: int(re.search(r"try(\d+)", t).group(1)))
    raw = os.path.join(ART, "attempts", tries[-1])
    n = int(re.search(r"try(\d+)", tries[-1]).group(1))
    if (job, n) in MANUAL_CROPS:
        src = Image.open(raw).convert("RGB")
        W, H = src.size
        l, tp, r, b = MANUAL_CROPS[(job, n)]
        im, trimmed = src.crop((round(l * W), round(tp * H), round(r * W), round(b * H))), True
    else:
        im, trimmed = live.trim_square(raw)
    if trimmed or im.size != (1024, 1024):
        im = im.resize((1024, 1024), Image.LANCZOS)
        im.convert("RGB").save(os.path.join(ART, f), quality=92)
    else:
        with open(raw, "rb") as a, open(os.path.join(ART, f), "wb") as b:
            b.write(a.read())
    im = im.convert("RGB")
    im.resize((720, 720), Image.LANCZOS).save(os.path.join(ART, "web", f), quality=84, optimize=True, progressive=True)
    L = srgb_to_L(np.asarray(im, dtype=float))
    metrics[job] = {
        "try": int(re.search(r"try(\d+)", tries[-1]).group(1)),
        "trimmed": bool(trimmed),
        "dark_pct": round(float((L <= 30).mean() * 100), 1),
        "light_pct": round(float((L >= 80).mean() * 100), 1),
        "mean_L": round(float(L.mean()), 1),
    }

json.dump(metrics, open(os.path.join(ART, "metrics.json"), "w"), indent=1)
print(f"{len(metrics)} pictures; trimmed {sum(v['trimmed'] for v in metrics.values())}")
flag = {k: v for k, v in metrics.items() if v["dark_pct"] >= 15 or v["mean_L"] < 55}
print("dark or heavy:", flag or "none")
