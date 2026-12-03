"""Finish the color-exploration card art the way the live art was finished.

For each <id>.jpg in docs/rebuild-dec-2026/color-explore/round-1/art:
  1. start from the newest raw try in art/attempts (so reruns are safe),
  2. trim a drawn frame or mat and crop a centered square with the live
     pipeline's own trim_square (scripts/art/finish.py), resized back to 1024,
  3. measure the palette rules in code:
       dark_pct   share of pixels as dark as the palette's ink or darker
                  (CIE L* no more than 15 above the ink's); the rule is under 15
       light_pct  share of pixels with L* of 80 or more (light colors)
       mean_L     mean lightness; an evening under 55 reads as night
and write art/metrics.json. Design exploration only.

Usage: python3 scripts/color-explore/finish_art.py
"""
import importlib.util
import json
import os
import re

import numpy as np
from PIL import Image

ROOT = "docs/rebuild-dec-2026/color-explore/round-1"
ART = os.path.join(ROOT, "art")

spec = importlib.util.spec_from_file_location("live_finish", "scripts/art/finish.py")
live = importlib.util.module_from_spec(spec)
spec.loader.exec_module(live)


def srgb_to_L(rgb):
    c = rgb / 255.0
    c = np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    Y = 0.2126 * c[..., 0] + 0.7152 * c[..., 1] + 0.0722 * c[..., 2]
    return np.where(Y > 0.008856, 116 * np.cbrt(Y) - 16, 903.3 * Y)


def hex_L(h):
    return float(srgb_to_L(np.array([[int(h[i:i + 2], 16) for i in (1, 3, 5)]], dtype=float))[0])


palettes = {p["id"]: p for p in json.load(open(os.path.join(ROOT, "palettes.json")))["palettes"]}
metrics = {}
for f in sorted(os.listdir(ART)):
    m = re.match(r"^([1-6][A-F])-(day|evening)\.jpg$", f)
    if not m:
        continue
    pid, scene = m.groups()
    tries = sorted(
        (t for t in os.listdir(os.path.join(ART, "attempts")) if t.startswith(f"{pid}-{scene}.try")),
        key=lambda t: int(re.search(r"try(\d+)", t).group(1)),
    )
    raw = os.path.join(ART, "attempts", tries[-1])
    im, trimmed = live.trim_square(raw)
    if trimmed or im.size != (1024, 1024):
        im = im.resize((1024, 1024), Image.LANCZOS)
        im.save(os.path.join(ART, f), quality=92)
    else:
        with open(raw, "rb") as a, open(os.path.join(ART, f), "wb") as b:
            b.write(a.read())
    a = np.asarray(im.convert("RGB"), dtype=float)
    L = srgb_to_L(a)
    ink_L = hex_L(palettes[pid]["roles"]["ink"])
    metrics[f"{pid}-{scene}"] = {
        "try": int(re.search(r"try(\d+)", tries[-1]).group(1)),
        "trimmed": bool(trimmed),
        "dark_pct": round(float((L <= ink_L + 15).mean() * 100), 1),
        "light_pct": round(float((L >= 80).mean() * 100), 1),
        "mean_L": round(float(L.mean()), 1),
    }

json.dump(metrics, open(os.path.join(ART, "metrics.json"), "w"), indent=1)
bad = {k: v for k, v in metrics.items() if v["dark_pct"] >= 15 or v["light_pct"] < 50 or (k.endswith("evening") and v["mean_L"] < 55)}
print(f"{len(metrics)} pictures; trimmed {sum(v['trimmed'] for v in metrics.values())}")
print("dark_pct max", max(v["dark_pct"] for v in metrics.values()), "| light_pct min", min(v["light_pct"] for v in metrics.values()), "| evening mean_L min", min(v["mean_L"] for k, v in metrics.items() if k.endswith("evening")))
print("outside the rules:", bad or "none")
