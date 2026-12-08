"""Builds src/assets/clawd/*.gif (native 1 px per art pixel) and src/lib/clawdCatalog.ts.

Usage: python -I build_clawd.py <downloaded gifs dir> <index.json> <project dir>
"""
import glob
import json
import os
import sys

from PIL import Image, ImageSequence

SRC, INDEX, PROJ = sys.argv[1:4]
OUT = os.path.join(PROJ, "src", "assets", "clawd")
CELL = 12  # source px per art pixel (480 / 40)
BODY = {(227, 126, 82), (197, 112, 71)}  # Clawd's orange + shading
EYES = (0, 0, 0)

GROUPS = {
    "idle": [("doze", "023"), ("coffee", "020"), ("yawn", "109"), ("tea", "035"),
             ("spinner", "038"), ("vibe", "007"), ("meditate", "073"), ("bubbles", "032")],
    "running": [("laptop", "173"), ("desk_typing", "018"), ("coffee_code", "186"),
                ("wrench", "191"), ("keyboard_smash", "187"), ("bug_hunt", "177")],
    "thinking": [("desk_think", "019"), ("rubber_duck", "184"), ("idea", "036"), ("thinking", "190")],
    "waiting": [("hourglass", "189"), ("tapping", "093"), ("confused", "101"),
                ("microwave", "133"), ("pretty_please", "087")],
    "done": [("happy_skip", "055"), ("victory", "056"), ("thumbs_up", "062"),
             ("ship_it", "196"), ("lgtm", "193")],
    "error": [("dizzy", "100"), ("this_is_fine", "185"), ("facepalm", "107"),
              ("sob", "086"), ("panic", "098")],
}

index = {i["nnn"]: i for i in json.load(open(INDEX, encoding="utf8"))}


def load(nnn):
    f = glob.glob(os.path.join(SRC, nnn + "_*.gif"))[0]
    im = Image.open(f)
    frames = []
    for fr in ImageSequence.Iterator(im):
        a = fr.convert("RGBA").resize((40, 40), Image.NEAREST)  # samples block centres
        a.putalpha(a.getchannel("A").point(lambda v: 255 if v >= 128 else 0))
        frames.append((a, fr.info.get("duration", 100)))
    return frames


def body_box(a):
    px = a.load()
    xs = [x for y in range(a.height) for x in range(a.width) if px[x, y][3] and px[x, y][:3] in BODY]
    ys = [y for y in range(a.height) for x in range(a.width) if px[x, y][3] and px[x, y][:3] in BODY]
    return (min(xs), min(ys), max(xs) + 1, max(ys) + 1) if xs else None


def to_shared_palette(frames):
    """Pixel art has few colours: one exact palette for all frames, index 0 transparent.
    (Pillow otherwise writes a 768-byte local palette into every frame.)"""
    colors = sorted({p[:3] for f in frames for p in f.getdata() if p[3]})
    assert len(colors) <= 255, len(colors)
    lut = {c: i + 1 for i, c in enumerate(colors)}
    flat = [0, 0, 0] + [v for c in colors for v in c]
    out = []
    for f in frames:
        q = Image.new("P", f.size, 0)
        q.putdata([lut[p[:3]] if p[3] else 0 for p in f.getdata()])
        q.putpalette(flat)
        out.append(q)
    return out


def save(name, rgba_frames, durs):
    p = os.path.join(OUT, name + ".gif")
    frames = to_shared_palette(rgba_frames)
    frames[0].save(p, save_all=True, append_images=frames[1:], duration=durs, loop=0, disposal=2,
                   transparency=0, optimize=False)
    frames = rgba_frames
    r = Image.open(p)
    assert r.n_frames == len(frames) or len(set(durs)) < len(durs), (name, r.n_frames, len(frames))
    norm = lambda im: [p if p[3] else (0, 0, 0, 0) for p in im.convert("RGBA").getdata()]
    for i, f in enumerate(frames):
        r.seek(i)
        assert norm(r) == norm(f), (name, i)
    return os.path.getsize(p)


def anchor(frames):
    """Clawd's body centre (art px) in the cropped frame, median over frames."""
    cs = sorted((b[0] + b[2]) / 2 for b in (body_box(f) for f in frames) if b)
    return cs[len(cs) // 2] if cs else frames[0].width / 2


for old in glob.glob(os.path.join(OUT, "*.gif")):
    os.remove(old)

entries = []
total = 0
for group, items in GROUPS.items():
    for gid, nnn in items:
        frs = load(nnn)
        box = None
        for a, _ in frs:
            b = a.getbbox()
            if b:
                box = b if box is None else (min(box[0], b[0]), min(box[1], b[1]), max(box[2], b[2]), max(box[3], b[3]))
        crops = [a.crop(box) for a, _ in frs]
        durs = [d for _, d in frs]
        total += save(gid, crops, durs)
        meta = index[nnn]
        entries.append(dict(id=gid, group=group, src=f"{nnn}_{meta['slug']}", w=box[2] - box[0], h=box[3] - box[1],
                            ax=anchor(crops), ms=sum(durs), frames=len(crops), en=meta["en"], zh=meta["zh"]))

# Walk: frames 2 and 3 of 027 "Out the door" are a clean two-pose side-view
# step (body only; the door is masked out). Each frame moves 2 art px right,
# so the in-place cycle is cut at x = 2*i - 1.
frs = load("027")
walk = []
for i in (2, 3):
    a = frs[i][0].copy()
    px = a.load()
    for y in range(40):
        for x in range(40):
            p = px[x, y]
            if p[3] and p[:3] not in BODY and p[:3] != EYES:
                px[x, y] = (0, 0, 0, 0)
    walk.append(a.crop((2 * i - 1, 20, 2 * i - 1 + 23, 38)))
total += save("walk", walk, [110, 110])
m = index["027"]
entries.append(dict(id="walk", group="walk", src="027_" + m["slug"] + " (frames 3-4, door removed)", w=23, h=18,
                    ax=anchor(walk), ms=220, frames=2, en="Walking", zh="走路"))

for e in entries:
    print(f"{e['group']:9} {e['id']:15} {e['w']:>2}x{e['h']:<2} ax={e['ax']:<5} {e['ms']:>5}ms {e['frames']:>2}f  {e['en']} / {e['zh']}")
print("total bytes", total, "files", len(entries))

lines = [
    "// Generated by scripts/build-clawd.py from khiqwq/clawd-400 (CC BY 4.0). Do not edit by hand.",
    "// w/h: cropped size in art pixels (1 art px = 1 file px); ax: Clawd's body centre x;",
    "// ms: one loop. Names come from the upstream index.",
    "",
    'export type ClawdGroup = "idle" | "walk" | "running" | "thinking" | "waiting" | "done" | "error";',
    "",
    "export interface ClawdClip {",
    "  id: string;",
    "  group: ClawdGroup;",
    "  w: number;",
    "  h: number;",
    "  ax: number;",
    "  ms: number;",
    '  name: { en: string; "zh-CN": string };',
    "  /** Upstream file (for attribution). */",
    "  src: string;",
    "}",
    "",
    "export const CLAWD_CLIPS: readonly ClawdClip[] = [",
]
for e in entries:
    lines.append(
        f'  {{ id: {json.dumps(e["id"])}, group: {json.dumps(e["group"])}, w: {e["w"]}, h: {e["h"]}, ax: {e["ax"]}, '
        f'ms: {e["ms"]}, name: {{ en: {json.dumps(e["en"], ensure_ascii=False)}, "zh-CN": {json.dumps(e["zh"], ensure_ascii=False)} }}, '
        f'src: {json.dumps(e["src"])} }},'
    )
lines.append("];")
open(os.path.join(PROJ, "src", "lib", "clawdCatalog.ts"), "w", encoding="utf8", newline="\n").write("\n".join(lines) + "\n")
