"""Finish the illustrated art set (Rebuild Wave 4 groundwork, generated in Wave 2).

For every subject variant in the sheet, in day and night lighting:
  1. pick the newest generated file (r2 beats r1) that the vision check did
     not flag for a face, lettering, a logo or a corner mark,
  2. trim the frame the model sometimes draws around the picture (the Gate B
     decision: Pro images with the frame trimmed) and crop to a centered square,
  3. write optimized WebP at two sizes, 1024 and 256 pixels,
and write a manifest of what exists. Variant 1 of six subjects reuses the
approved Gate B samples.

Usage:
  python3 scripts/art/finish.py --sheet scripts/art/full-set.json --raw <dir> \
      --checks <dir>/checks.jsonl --gateb <gate b dir> --out public/art
  Add --list-rejects to print the ids that need regenerating and stop.
"""
import argparse
import json
import os
import re
import sys

from PIL import Image, ImageStat

REJECT_FLAGS = ("face", "lettering", "logo", "corner_mark")
SIZES = (1024, 256)


def band_uniform(im, box, tol=7):
    st = ImageStat.Stat(im.crop(box).convert("L"))
    return st.stddev[0] < tol


def trim_square(path):
    """Remove a flat border on any side, then crop a centered square."""
    im = Image.open(path).convert("RGB")
    W, H = im.size
    l, t, r, b = 0, 0, W, H
    step = 2
    while l < W * 0.3 and band_uniform(im, (l, t, l + step, b)):
        l += step
    while r > W * 0.7 and band_uniform(im, (r - step, t, r, b)):
        r -= step
    while t < H * 0.3 and band_uniform(im, (l, t, r, t + step)):
        t += step
    while b > H * 0.7 and band_uniform(im, (l, b - step, r, b)):
        b -= step
    trimmed = (l, t, r, b) != (0, 0, W, H)
    if trimmed:  # shave the soft inner edge of the frame
        l, t, r, b = l + 4, t + 4, r - 4, b - 4
    w, h = r - l, b - t
    s = min(w, h)
    cx, cy = l + w // 2, t + h // 2
    box = (cx - s // 2, cy - s // 2, cx - s // 2 + s, cy - s // 2 + s)
    return im.crop(box), trimmed


def load_checks(path):
    flags = {}
    if path and os.path.exists(path):
        for line in open(path):
            if not line.strip():
                continue
            r = json.loads(line)
            flags[r["file"]] = r
    return flags


def rejected(check):
    if check is None:
        return False
    return any(check.get(k) is True for k in REJECT_FLAGS)


def tag_rank(name):
    m = re.search(r"\.r(\d+)\.[a-z]+$", name)
    return int(m.group(1)) if m else 0


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--sheet", required=True)
    ap.add_argument("--raw", required=True)
    ap.add_argument("--checks")
    ap.add_argument("--gateb")
    ap.add_argument("--out", default="public/art")
    ap.add_argument("--list-rejects", action="store_true")
    a = ap.parse_args()

    sheet = json.load(open(a.sheet))
    checks = load_checks(a.checks)
    files = sorted(os.listdir(a.raw))
    lights = list(sheet["lighting"].keys())

    picks, rejects, missing = {}, [], []
    for item in sheet["subjects"]:
        for light in lights:
            key = f"{item['id']}-{light}"
            cands = [f for f in files if f.startswith(key + ".") and f.endswith((".jpg", ".png"))]
            cands.sort(key=tag_rank, reverse=True)
            good = [f for f in cands if not rejected(checks.get(f))]
            if good:
                picks[key] = os.path.join(a.raw, good[0])
            elif cands:
                rejects.append(key)
            else:
                missing.append(key)

    # Variant 1 of the Gate B subjects: the approved samples.
    if a.gateb:
        chosen = json.load(open(os.path.join(a.gateb, "chosen.json")))
        for vid, gate_subject in sheet.get("reused", {}).items():
            for light in lights:
                rel = chosen.get(f"{gate_subject}|3-pro-image|{light}")
                if rel:
                    picks[f"{vid}-{light}"] = os.path.join(a.gateb, rel)

    if a.list_rejects:
        print(json.dumps({"rejects": rejects, "missing": missing}, indent=1))
        return

    for size in SIZES:
        os.makedirs(os.path.join(a.out, str(size)), exist_ok=True)
    subjects = {}
    for item in sheet["subjects"]:
        subjects.setdefault(item["subject"], {"name": item["name"], "variants": []})
        subjects[item["subject"]]["variants"].append(item["id"])
    for vid, gate_subject in sheet.get("reused", {}).items():
        subj = vid.rsplit("-", 1)[0]
        entry = subjects.setdefault(subj, {"name": subj.replace("-", " ").capitalize(), "variants": []})
        if vid not in entry["variants"]:
            entry["variants"].insert(0, vid)

    written = {}
    for key, src in sorted(picks.items()):
        sq, trimmed = trim_square(src)
        for size in SIZES:
            img = sq.resize((size, size), Image.LANCZOS)
            img.save(os.path.join(a.out, str(size), f"{key}.webp"), "WEBP", quality=82 if size == 1024 else 80, method=6)
        written[key] = {"trimmed": trimmed}

    for s in subjects.values():
        s["variants"] = [v for v in s["variants"] if all(f"{v}-{l}" in written for l in lights)]
    manifest = {
        "note": "Illustrated art, locked Appendix B style. Files: <size>/<variant>-<day|night>.webp at 1024 and 256 pixels.",
        "sizes": list(SIZES),
        "lighting": lights,
        "subjects": {k: v for k, v in sorted(subjects.items()) if v["variants"]},
    }
    with open(os.path.join(a.out, "manifest.json"), "w") as fh:
        json.dump(manifest, fh, indent=1)
        fh.write("\n")
    print(f"wrote {len(written)} images, {sum(len(v['variants']) for v in manifest['subjects'].values())} complete variants; "
          f"rejects {len(rejects)}, missing {len(missing)}", file=sys.stderr)


if __name__ == "__main__":
    main()
