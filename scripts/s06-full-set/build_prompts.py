"""Gemini prompts for the full SB Daymaker picture set in the S06 Mission fresco style.

Reads docs/rebuild-dec-2026/s06-full-set/subjects.json (91 subjects, a day and a
night picture each) and writes, in that folder:
  prompts.md    every batch prompt, ready to paste into Gemini with Nano Banana Pro
  made/         Jim's own S06 paintings that already fill a slot, under their slot names
and, with --page DIR, a phone page (index.html, prompts.json, thumbs/) with a copy button
per batch. Design exploration only: nothing here touches the live app or its art.

Usage: python3 scripts/s06-full-set/build_prompts.py --images DIR [--page DIR]
  DIR holds 1.jpg to 15.jpg, the S06 test paintings in the order Jim sent them.
"""
import argparse
import json
import os
import shutil
import sys

from PIL import Image

ROOT = "docs/rebuild-dec-2026/s06-full-set"
BATCH = 8  # images per Gemini reply; a subject's day and night always share a batch

ap = argparse.ArgumentParser()
ap.add_argument("--images", required=True)
ap.add_argument("--page")
args = ap.parse_args()

data = json.load(open(os.path.join(ROOT, "subjects.json")))
subjects = data["subjects"]

# Every live variant, and nothing else, so the finished set drops straight into public/art.
manifest = json.load(open("public/art/manifest.json"))
live = {v for s in manifest["subjects"].values() for v in s["variants"]}
ours = [s["id"] for s in subjects]
assert len(ours) == len(set(ours)), "duplicate subject"
assert set(ours) == live, f"missing {sorted(live - set(ours))}, extra {sorted(set(ours) - live)}"
assert all(s["group"] in data["groups"] for s in subjects)
subjects.sort(key=lambda s: data["groups"].index(s["group"]))  # stable: keeps the file's order inside a group

LIGHTS = ("day", "night")
made = {f"{s['id']}-{light}": n for s in subjects for light, n in s.get("made", {}).items()}

# ---- batches ----------------------------------------------------------------
batches, cur = [], []
for s in subjects:
    todo = [light for light in LIGHTS if light not in s.get("made", {})]
    if cur and sum(len(t) for _, t in cur) + len(todo) > BATCH:
        batches.append(cur)
        cur = []
    cur.append((s, todo))
batches.append(cur)
N = len(batches)
TOTAL = sum(len(t) for b in batches for _, t in b)
assert TOTAL + len(made) == 2 * len(subjects)

STYLE = ("A fresco mural painted on lime plaster, like a mural in a Spanish Colonial courtyard or an old California "
         "mission: chalky, matte, sun-softened pigments, soft brushed forms with gentle edges, a fine plaster texture "
         "with tiny surface imperfections, and a calm, timeless feel. The painting covers the whole square; no exposed "
         "raw plaster around it and no cracks framing it.")
COLORS = ("Use Santa Barbara's own colors: bright ocean blue (about #1F86C9), very light sage green hills (about "
          "#CDE8C4), white stucco (about #FFF8EC), terracotta red tile roofs (about #D24E2E) and a small touch of warm "
          "sun gold (about #FFB833). Light, sunny, rich and vibrant but tasteful. No navy, no black or dark skies, "
          "nothing dark or moody.")
DAY_NIGHT = [
    "Most subjects come as two separate images of the same scene from the same viewpoint: a day version and a night version.",
    "- Day: clear Santa Barbara sunshine, a soft pale blue sky, gentle shadows.",
    "- Night: early evening, just after sunset. Lamps, string lights, candles and windows glow warm gold, and the sky "
    "is soft peach, apricot and pale lavender, with at most a first star or two. It stays light and luminous, like a "
    "warm dusk: never navy, black, dark or moody.",
    "- Indoor scenes: by day, light comes in through windows and doors; at night the lamps and stage lights are on and "
    "any window shows the twilight sky.",
]
RULES = [
    "Premium and refined, like art commissioned for a boutique hotel or a beautifully made city guide.",
    # Jim's notes on the sample, Dec 3: the beer garden and the food festival were too symmetrical, the beer and
    # the Mesa lighthouse cartoonish, and every picture needs something that says Santa Barbara.
    "Painterly and believable, like a fine-art painting made from life: natural proportions, real materials and soft, "
    "observed light. Never cartoonish, never a flat illustration or clip art, no outlines, nothing glossy or plastic.",
    "One clear subject that still reads when the image is shrunk to a small thumbnail about 100 pixels wide. Compose it "
    "the way a painter working on location would: a natural, slightly off-center view with depth. Never mirror "
    "symmetrical, never a straight-on view with things lined up evenly on both sides.",
    "Every painting carries at least one unmistakable Santa Barbara element, worked in naturally (red tile roofs and "
    "white stucco, Spanish Colonial arches, tall palms, the green Santa Ynez Mountains close behind the coast, the "
    "Channel Islands on the horizon, Stearns Wharf, the Mesa's sandstone cliffs, bougainvillea). Each scene names its "
    "Santa Barbara touch: include it.",
    "Square 1:1, at the highest resolution you can make, full detail.",
    # Tightened Dec 3 after the 25-picture sample: two came back as a photo of a canvas with its edge and the
    # wall showing, one with a white plaster border, and one with a half-visible face.
    "The painting fills the whole square edge to edge, like a flat scan of the painted surface: never a photo of the "
    "artwork, never the edge or side of a canvas or board, no wall behind it, and no white plaster border, margin "
    "or frame.",
    "No faces. Leave people out unless the scene calls for them; any that appear are small and seen from behind.",
    "No text, letters, numbers, signs, labels, logos, signatures or watermarks anywhere, including on bottles, books, "
    "screens, banners and buildings.",
    "Follow each scene closely and keep it simple: no extra objects that crowd the subject.",
]
REFS = ("STYLE REFERENCES: I attached three finished paintings from this set: a farmers market by day, wine on a "
        "patio at dusk and a live music stage at dusk. Match their style, colors, brushwork and texture exactly, and "
        "give every night image the same warm, light evening glow as the two dusk paintings. Do not copy their "
        "subjects or layouts. If nothing is attached, follow the written style closely.")


def prompt(n, batch):
    k = sum(len(t) for _, t in batch)
    lines, i, names = [], 0, []
    for s, todo in batch:
        head = f"{s['name']} ({s['id']}). Scene: {s['scene']}. Santa Barbara touch: {s['sb']}."
        if len(todo) == 1:
            other = "night" if todo[0] == "day" else "day"
            head += f" The {other} version already exists, so make only the {todo[0]} version."
        lines.append(head)
        for light in todo:
            i += 1
            names.append(f"{s['id']}-{light}")
            lines.append(f"{i}. {s['id']}-{light}: {s[light]}.")
        lines.append("")
    text = "\n".join([
        f"Use Nano Banana Pro to make batch {n} of {N} for SB Daymaker, a Santa Barbara, California events website: "
        f"{k} separate, full-detail square paintings. They belong to one commissioned set of 182 paintings, so every "
        "image must match the rest of the set exactly: the same style, colors, brushwork and level of detail.",
        "",
        f"STYLE: {STYLE}",
        "",
        f"COLORS: {COLORS}",
        "",
        "DAY AND NIGHT: " + "\n".join(DAY_NIGHT),
        "",
        "RULES FOR EVERY IMAGE:",
        *[f"- {r}" for r in RULES],
        "",
        REFS,
        "",
        f"THIS BATCH, {k} images, in this order, one separate image for each numbered line:",
        "",
        *lines,
        f"HOW TO DELIVER: Make all {k} images in this one reply, one after another, without stopping to ask me "
        "anything, to offer options or to check whether to continue. Above each image, write its number and name "
        f"exactly as listed (for example \"1. {names[0]}\") in your reply text, never inside the image. One image per "
        f"numbered line: no grids, collages or extra variations. After the last image, write \"Batch {n} of {N} done.\"",
    ])
    return {"n": n, "k": k, "names": names, "subjects": list(dict.fromkeys(s["name"] for s, _ in batch)),
            "groups": list(dict.fromkeys(s["group"] for s, _ in batch)), "prompt": text}


out = [prompt(i + 1, b) for i, b in enumerate(batches)]

# ---- one prompt per picture, for the API run (scripts/s06-full-set/generate.mjs) -------
# The API route takes text only, so the same style and rules go in every prompt, with
# the light of this one picture instead of the batch's day and night explanation.
LIGHT_RULE = {
    "day": "Daytime: clear Santa Barbara sunshine, a soft pale blue sky, gentle shadows. Indoors, daylight comes in "
           "through windows and doors.",
    "night": "Early evening, just after sunset: lamps, string lights, candles and windows glow warm gold, and the sky is "
             "soft peach, apricot and pale lavender, with at most a first star or two. It stays light and luminous, "
             "like a warm dusk: never navy, black, dark or moody. Indoors, the lamps and stage lights are on and any "
             "window shows the twilight sky.",
}


def image_prompt(s, light):
    return "\n".join([
        "A single square painting for SB Daymaker, a Santa Barbara, California events website. It is one of a "
        "commissioned set of 182 paintings that must all match in style, colors, brushwork and level of detail.",
        f"STYLE: {STYLE}",
        f"COLORS: {COLORS}",
        f"LIGHT: {LIGHT_RULE[light]}",
        "RULES: " + " ".join(RULES),
        f"THE PAINTING: {s['name']}. Scene: {s['scene']}. Santa Barbara touch: {s['sb']}. Light: {s[light]}.",
    ])


IMAGES = [{"id": f"{s['id']}-{light}", "subject": s["id"], "name": s["name"], "light": light, "prompt": image_prompt(s, light)}
          for s in subjects for light in LIGHTS if light not in s.get("made", {})]
assert len(IMAGES) == TOTAL
json.dump(IMAGES, open(os.path.join(ROOT, "image-prompts.json"), "w"), indent=1)

# ---- prompts.md ---------------------------------------------------------------
REF_NAMES = {15: "farmers-market-1-day (your farmers market)", 14: "wine-1-night (your wine on a patio)",
             13: "band-1-night (your live music stage)"}
md = [
    "# S06 full set: Gemini prompts",
    "",
    f"The site needs 182 pictures: 91 subjects, each in a day and a night version (`public/art/manifest.json`). "
    f"{len(made)} of Jim's S06 paintings already fill a slot (see `made/`), so these {N} prompts make the other {TOTAL}.",
    "",
    "How to run a batch:",
    "",
    "1. Open a new Gemini chat set to Nano Banana Pro.",
    "2. Attach the same three reference paintings every time: " + ", ".join(REF_NAMES[r] for r in data["references"]) + ".",
    "3. Paste the batch prompt and send. Gemini makes the whole batch in one reply and labels each picture.",
    "4. Save the pictures with the labels Gemini gives them. Bring them back to Claude to name, trim, size and check.",
    "",
    "Already made, from the S06 test set:",
    "",
    *[f"- `{slot}`: image {n}" for slot, n in sorted(made.items())],
    "",
]
for b in out:
    md += [f"## Batch {b['n']} of {N}: {', '.join(b['subjects'])} ({b['k']} images)", "", "```", b["prompt"], "```", ""]
os.makedirs(ROOT, exist_ok=True)
open(os.path.join(ROOT, "prompts.md"), "w").write("\n".join(md))

# ---- made/: Jim's paintings under their slot names, unchanged -------------------
os.makedirs(os.path.join(ROOT, "made"), exist_ok=True)
for slot, n in made.items():
    shutil.copyfile(os.path.join(args.images, f"{n}.jpg"), os.path.join(ROOT, "made", f"{slot}.jpg"))

# ---- the phone page's data -------------------------------------------------------
if args.page:
    os.makedirs(os.path.join(args.page, "thumbs"), exist_ok=True)
    for slot, n in made.items():
        im = Image.open(os.path.join(args.images, f"{n}.jpg")).convert("RGB")
        if n == 11:  # the theater painting stops at y=872; below it is blank canvas
            im = im.crop((76, 0, 948, 872))
        im.resize((320, 320), Image.LANCZOS).save(os.path.join(args.page, "thumbs", f"{slot}.jpg"), quality=82, optimize=True)
    by_n = {n: slot for slot, n in made.items()}
    page = {"total": TOTAL, "made": [{"slot": s, "n": n} for s, n in sorted(made.items(), key=lambda x: x[1])],
            "refs": [by_n[r] for r in data["references"]], "batches": out}
    json.dump(page, open(os.path.join(args.page, "prompts.json"), "w"), indent=0)

text = open(os.path.join(ROOT, "prompts.md")).read() + json.dumps(out) + json.dumps(IMAGES)
if "\u2013" in text or "\u2014" in text:
    sys.exit("an en or em dash slipped into the prompts")
print(f"{N} batches, {TOTAL} images to make, {len(made)} already made;",
      "sizes", sorted({b['k'] for b in out}), "longest prompt", max(len(b["prompt"]) for b in out), "chars")
for b in out:
    print(f"  {b['n']:2d} ({b['k']}) {', '.join(b['subjects'])}")
