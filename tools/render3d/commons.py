"""The House of Commons in Blender: the chamber as it was rebuilt in 1950, with the House sitting: the two sides facing each other on
green benches, a minister on his feet at the despatch box, the Speaker in the canopied chair, the clerks at the table.

    blender -b --factory-startup --python tools/render3d/commons.py -- --spec spec.json --out dir --seconds 5 [--still 0.8]
spec.json: { "view": see VIEWS }

The room follows photographs of the rebuilt chamber (among them one by Roger W, 1961, on Wikimedia Commons): five rows of ribbed
benches on either side with a gangway half way, panelled walls, galleries carried over the back benches on slanting brackets,
a clock on the gallery's front, microphones hanging on cords. Who sat where is not known: the people have no one's face.
+y is the Speaker's end, the government sits at -x (the Speaker's right), z is up; in metres."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, box, cyl, camera_move, render, cinematic
from kit import Build, copy, hide
from indoors import mesh, lathe, limb, panel, picture, printed, handwriting, sitter, speaker, head_of, lighter, one, place

a, spec = args()
scene = reset()
view = spec.get("view") or "wide"
total = max(1, round(a.seconds * a.fps))
rnd = random.Random(1950)
V = lambda *p: Vector(p)
# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (([V(3.7, -9.6, 3.0), V(-1.3, 2.6, 1.35)], [V(3.1, -8.4, 2.75), V(-1.2, 2.8, 1.35)]), 44, 5.6),          # from the far end: the House, the minister, the Speaker's chair
    "box": (([V(2.7, -0.75, 1.72), V(-1.25, 1.95, 1.35)], [V(2.25, -0.45, 1.68), V(-1.3, 2.0, 1.4)]), 38, 4.0),          # from the other side, at the minister and the benches behind him
    "questions": (([V(-1.7, -0.5, 1.9), V(3.3, -3.35, 1.4)], [V(-1.0, -0.95, 1.85), V(3.35, -3.4, 1.45)]), 34, 4.0),         # from the government's side, at a member on his feet across the floor
    "high": (([V(0.8, -11.6, 6.6), V(0, 1.6, 0.6)], [V(0.4, -10.6, 6.2), V(0, 2.0, 0.6)]), 44, 8),                       # from the gallery, down the whole floor
}
path, lens, stop = VIEWS.get(view, VIEWS["wide"])


def near(p):
    p = Vector(p); return min((p - path[0][0].lerp(path[1][0], k / 12)).length for k in range(13))


W, YS, YN = 6.95, -10.35, 10.35                    # half the floor's width, its two ends
GF, GZ, GB, H = 5.75, 3.75, 9.6, 11.4               # the gallery's front, its floor, its back wall, the ceiling
M = {
    "oak": wood("oak", srgb("#7d5d3a"), srgb("#4d351e"), scale=(4.0, 4.0, 0.7)), "deep": wood("deep", srgb("#5c4026"), srgb("#35230f"), scale=(4.0, 4.0, 0.7)),
    "green": mat("green", srgb("#24512f"), 0.42, 0.0, **{"Coat Weight": 0.12}), "seam": mat("seam", srgb("#1a3c23"), 0.55), "step": mat("step", srgb("#38463a"), 0.95),
    "red": mat("red", srgb("#8e2a2b"), 0.95), "brass": mat("brass", srgb("#b08d4a"), 0.25, 1.0), "gold": mat("gold", srgb("#d0a448"), 0.28, 1.0),
    "dark": mat("dark", srgb("#1b1510"), 0.7), "paper": mat("paper", srgb("#e2dac6"), 0.9), "white": mat("white", srgb("#e6e2d8"), 0.5), "cord": mat("cord", srgb("#cfc8b8"), 0.7),
}
room = Build("room", M)

# ---------------------------------------------------------------- the floor: a green carpet, the two red lines, the tiers
room.box((0, 0, -0.06), (2 * W, YN - YS, 0.12), "step")
for s in (-1, 1): room.box((1.62 * s, -0.6, 0.003), (0.09, 14.5, 0.006), "red")
ROW, UP = 0.95, 0.17
row_x = lambda k: 2.42 + ROW * k
for s in (-1, 1):
    for k in range(1, 5): room.box((s * (row_x(k) - 0.62 + (W - row_x(k) + 0.62) / 2), -0.4, UP * k / 2), (W - row_x(k) + 0.62, 18.4, UP * k), "step")

# ---------------------------------------------------------------- the benches: two blocks a side, a gangway between them
BLOCKS = [(-9.3, -1.15), (-0.15, 7.6)]
seats = []                                           # where a member can sit: place, turn, side, row
for s in (-1, 1):
    face = -s * math.pi / 2
    for k in range(5):
        x, z = row_x(k), UP * k
        for y0, y1 in BLOCKS:
            n, mid = y1 - y0, (y0 + y1) / 2
            room.box((s * (x + 0.02), mid, z + 0.17), (0.5, n, 0.34), "deep"); room.box((s * (x - 0.02), mid, z + 0.395), (0.56, n - 0.04, 0.13), "green")
            room.box((s * (x + 0.31), mid, z + 0.5), (0.07, n, 1.0), "oak"); room.box((s * (x + 0.31), mid, z + 1.02), (0.15, n + 0.04, 0.06), "oak")
            y = y0 + 0.09
            while y < y1 - 0.06:                     # the ribbed leather
                room.box((s * (x + 0.235), y, z + 0.72), (0.09, 0.128, 0.5), "green"); y += 0.142
            room.box((s * (x + 0.262), mid, z + 0.72), (0.05, n - 0.05, 0.48), "seam")
            for e in (y0, y1):
                room.box((s * (x + 0.03), e, z + 0.34), (0.62, 0.08, 0.68), "oak"); room.box((s * (x - 0.02), e, z + 0.7), (0.62, 0.12, 0.05), "oak"); room.box((s * (x + 0.3), e, z + 0.56), (0.14, 0.12, 1.12), "oak")
            y = y0 + 0.42
            while y < y1 - 0.3: seats.append((V(s * (x - 0.02), y, z), face, s, k)); y += 0.62


# ---------------------------------------------------------------- the walls: panels under the galleries, the galleries on their brackets
def panels(at, along, inn, length, z0, z1, pitch=0.62):
    """Oak panelling: a dark ground, posts and rails, and a small arch of tracery at the head of each panel."""
    rot = math.atan2(along.y, along.x); P = lambda u, out, z, sz, m: room.box(at + along * u + inn * out + V(0, 0, z), sz, m, rot)
    P(0, 0.0, (z0 + z1) / 2, (length, 0.08, z1 - z0), "deep"); n = max(1, round(length / pitch)); w = length / n
    for z, h in ((z0 + 0.12, 0.24), (z1 - 0.06, 0.12), (z1 - 0.5, 0.07), ((z0 + z1) / 2 - 0.2, 0.07)): P(0, 0.06, z, (length, 0.06, h), "oak")
    for i in range(n + 1): P(-length / 2 + w * i, 0.07, (z0 + z1) / 2, (0.075, 0.09, z1 - z0), "oak")
    for i in range(n):
        for q in (-1, 0, 1): P(-length / 2 + w * (i + 0.5) + q * w * 0.27, 0.065, z1 - 0.3, (0.03, 0.05, 0.34), "oak")


X, Y = V(1, 0, 0), V(0, 1, 0)
for s in (-1, 1):
    panels(V(s * W, 0, 0), Y, V(-s, 0, 0), YN - YS, 0, GZ - 0.25)
    # the gallery's front, with its frieze of openings, and what carries it
    room.box((s * (GF + (GB - GF) / 2), 0, GZ - 0.12), (GB - GF, YN - YS + 6, 0.24), "deep"); room.box((s * GF, 0, GZ + 0.45), (0.16, YN - YS, 1.05), "oak"); room.box((s * GF, 0, GZ + 1.0), (0.3, YN - YS, 0.09), "oak"); room.box((s * GF, 0, GZ - 0.08), (0.28, YN - YS, 0.12), "oak"); room.box((s * (GF - 0.1), 0, GZ + 0.24), (0.06, YN - YS, 0.05), "oak")
    y = YS + 0.3
    while y < YN - 0.2: room.box((s * (GF - 0.085), y, GZ + 0.6), (0.02, 0.14, 0.42), "dark"); y += 0.235
    for i in range(9):
        y = -9.2 + 2.3 * i; room.box((s * (GF - 0.1), y, GZ + 0.75), (0.17, 0.17, 1.9), "oak"); room.box((s * (GF - 0.1), y, GZ + 1.76), (0.24, 0.24, 0.12), "oak")
        room._add([(s * px, y + q * 0.08, pz) for q in (-1, 1) for px, pz in ((W, GZ - 1.45), (W, GZ - 1.2), (GF, GZ - 0.2), (GF, GZ - 0.42))], [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)], "oak")
    for k in range(3): room.box((s * (GF + 0.85 + 0.95 * k), 0, GZ + 0.2 + 0.36 * k), (0.95, YN - YS, 0.42 + 0.72 * k), "step"); room.box((s * (GF + 1.0 + 0.95 * k), 0, GZ + 0.78 + 0.72 * k), (0.1, YN - YS - 0.6, 0.6), "green"); room.box((s * (GF + 1.06 + 0.95 * k), 0, GZ + 1.1 + 0.72 * k), (0.14, YN - YS - 0.6, 0.06), "oak")
    panels(V(s * GB, 0, 0), Y, V(-s, 0, 0), YN - YS + 6, GZ, 8.2, 0.9)
    room.box((s * (GB + 0.25), 0, (GZ + H) / 2), (0.3, YN - YS + 9, H - GZ + 1), "deep")
    for i in range(8):                               # tall windows high up, dark: a winter's afternoon
        y = -8.75 + 2.5 * i; room.box((s * (GB - 0.02), y, 9.5), (0.1, 1.7, 2.3), "dark")
        for q in (-0.55, 0, 0.55): room.box((s * (GB - 0.1), y + q, 9.5), (0.1, 0.07, 2.3), "oak")
        room.box((s * (GB - 0.1), y + 1.25, 9.6), (0.22, 0.5, 3.4), "oak")
for e, s in ((YN, 1), (YS, -1)):
    panels(V(0, e, 0), X, V(0, -s, 0), 2 * W, 0, GZ - 0.25)
    room.box((0, e - 0.7 * s, GZ + 0.45), (2 * GF, 0.16, 1.05), "oak"); room.box((0, e - 0.7 * s, GZ + 1.0), (2 * GF, 0.3, 0.09), "oak"); room.box((0, e - 0.7 * s, GZ - 0.08), (2 * GF, 0.28, 0.12), "oak"); room.box((0, e + 1.4 * s, GZ - 0.12), (2 * GB, 4.4, 0.24), "deep")
    x = -GF + 0.2
    while x < GF: room.box((x, e - 0.79 * s, GZ + 0.6), (0.14, 0.02, 0.42), "dark"); x += 0.235
    for k in range(3): room.box((0, e + (0.35 + 0.95 * k) * s, GZ + 0.2 + 0.36 * k), (2 * GF, 0.95, 0.42 + 0.72 * k), "step"); room.box((0, e + (0.5 + 0.95 * k) * s, GZ + 0.78 + 0.72 * k), (2 * GF - 0.5, 0.1, 0.6), "green")
    panels(V(0, e + 3.4 * s, 0), X, V(0, -s, 0), 2 * GB, GZ, H, 0.9)
for i in range(-1, 2, 2): room.box((2.9 * i, YN - 0.08, 1.15), (1.0, 0.1, 2.3), "dark"); room.box((2.9 * i, YN - 0.13, 1.15), (0.06, 0.06, 2.3), "oak")
# the ceiling: oak, in deep squares
room.box((0, 0, H + 0.1), (2 * GB, YN - YS + 7, 0.2), "deep")
for i in range(12): room.box((0, -12.6 + 2.3 * i, H - 0.16), (2 * GB, 0.3, 0.42), "oak")
for i in range(9): room.box((-8.8 + 2.2 * i, 0, H - 0.12), (0.22, YN - YS + 7, 0.34), "oak")

# ---------------------------------------------------------------- the table with the despatch boxes and the Mace
T0, T1, TZ = 1.15, 5.3, 0.74
room.box((0, (T0 + T1) / 2, TZ / 2), (1.5, T1 - T0 - 0.2, TZ), "oak"); room.box((0, (T0 + T1) / 2, TZ + 0.03), (1.72, T1 - T0, 0.07), "oak"); room.box((0, (T0 + T1) / 2, TZ + 0.068), (1.5, T1 - T0 - 0.2, 0.012), "green")
for q in range(9):
    for s in (-1, 1): room.box((s * 0.765, T0 + 0.35 + 0.43 * q, TZ / 2), (0.03, 0.3, 0.5), "deep"); room.box((s * 0.785, T0 + 0.13 + 0.43 * q, TZ / 2), (0.05, 0.06, TZ), "oak")
for q in range(3): room.box((-0.48 + 0.48 * q, T0 + 0.09, TZ / 2), (0.34, 0.03, 0.5), "deep")
for s in (-1, 1):
    room.box((0.6 * s, T0 + 0.6, TZ + 0.165), (0.3, 0.46, 0.18), "deep"); room.box((0.6 * s, T0 + 0.6, TZ + 0.262), (0.33, 0.49, 0.022), "brass")
    for q in (-0.2, 0.2): room.box((0.6 * s, T0 + 0.6 + q, TZ + 0.165), (0.315, 0.03, 0.185), "brass")
hue = ("deep", "red", "green", "paper", "dark")
for q in range(26): room.box((-0.3 + 0.024 * q, T0 + 0.42, TZ + 0.15), (0.02, 0.2, rnd.uniform(0.17, 0.23)), rnd.choice(hue))
for _ in range(20): room.box((rnd.uniform(-0.6, 0.6), rnd.uniform(T0 + 1.1, T1 - 0.4), TZ + 0.085), (0.21, 0.3, rnd.uniform(0.01, 0.05)), "paper", rnd.uniform(-0.4, 0.4))
room.done(0.008)
limb([(-0.62, T0 + 0.13, TZ + 0.2, 0.018), (0.3, T0 + 0.13, TZ + 0.2, 0.02)], M["gold"], 14); lathe([(0.0, 0), (0.05, 0.01), (0.03, 0.05), (0.055, 0.12), (0.068, 0.17), (0.045, 0.21), (0.012, 0.26)], (0, 0, 0), M["gold"], 24)
crown = bpy.context.scene.objects[-1]; crown.rotation_euler = (0, math.pi / 2, 0); crown.location = (0.28, T0 + 0.13, TZ + 0.2)

# ---------------------------------------------------------------- the Speaker's chair under its canopy
CY = 7.75; ch = Build("chair", M)
for z, w, d in ((0.1, 2.3, 2.1), (0.29, 1.9, 1.8), (0.47, 1.6, 1.6)): ch.box((0, CY, z), (w, d, 0.2), "deep")
ch.box((0, CY + 0.72, 2.4), (1.5, 0.12, 3.8), "oak"); ch.box((0, CY + 0.62, 1.95), (0.8, 0.1, 1.5), "green"); ch.box((0, CY + 0.2, 0.8), (0.86, 0.78, 0.34), "oak"); ch.box((0, CY + 0.16, 1.0), (0.78, 0.72, 0.1), "green")
for s in (-1, 1):
    ch.box((0.74 * s, CY + 0.66, 2.5), (0.16, 0.2, 4.2), "oak"); ch.box((0.5 * s, CY + 0.16, 1.18), (0.1, 0.74, 0.34), "oak"); ch.box((0.66 * s, CY + 0.4, 3.35), (0.09, 0.66, 0.5), "oak"); ch.roof(0.74 * s - 0.1, 0.74 * s + 0.1, CY + 0.56, CY + 0.76, 4.6, 0.55, "oak", 0.1, 0.1)
    for q in (-0.3, 0.3): ch.box((0.3 * s + q * 0.1, CY + 0.65, 3.0), (0.05, 0.06, 0.9), "oak")
ch.box((0, CY + 0.2, 3.75), (1.62, 1.1, 0.5), "oak"); ch.box((0, CY + 0.2, 4.03), (1.76, 1.22, 0.09), "oak"); ch.box((0, CY - 0.36, 3.75), (1.3, 0.02, 0.26), "deep")
for q in range(9): ch.roof(-0.78 + 0.18 * q - 0.05, -0.78 + 0.18 * q + 0.05, CY - 0.38, CY - 0.28, 4.07, 0.34 if q % 2 else 0.2, "oak", 0.05, 0.05)
ch.box((0, CY - 0.3, 4.3), (0.5, 0.08, 0.5), "oak"); ch.roof(-0.3, 0.3, CY - 0.34, CY - 0.26, 4.55, 0.34, "oak", 0.3, 0.04); ch.done(0.012)
# the clock on the gallery's front
cyl(0.34, 0.06, (1.9, YN - 0.82, GZ + 0.62), M["oak"], verts=40, rot=(math.pi / 2, 0, 0)); cyl(0.29, 0.02, (1.9, YN - 0.86, GZ + 0.62), M["white"], verts=40, rot=(math.pi / 2, 0, 0))
for t, ln in ((0.5, 0.15), (2.1, 0.23)): limb([(1.9, YN - 0.88, GZ + 0.62, 0.009), (1.9 + ln * math.sin(t), YN - 0.88, GZ + 0.62 + ln * math.cos(t), 0.006)], M["dark"], 6)
# microphones on their cords
for s in (-1, 1):
    for k, yy in ((0, -7.4), (2, -5.2), (0, -3.0), (2, -0.9), (0, 3.4), (2, 5.2)):
        x = s * (row_x(k) + 0.1); z = 2.55 + 0.12 * k
        if near((x, yy, z)) < 1.7: continue
        limb([(x, yy, z, 0.007), (x, yy, H - 0.3, 0.007)], M["cord"], 6); cyl(0.045, 0.16, (x, yy, z - 0.06), M["cord"], verts=16, bevel=0.01)

# ---------------------------------------------------------------- the people: a few made once, then copied with other suits, heads and turns
skin = mat("skin", srgb("#c4987c"), 0.55, 0.0, **{"Subsurface Weight": 0.05}); trousers = mat("trousers", srgb("#24252a"), 0.8)
HAIR = {k: mat(k, srgb(c), 0.6) for k, c in (("grey", "#8f8a82"), ("white", "#c4beb2"), ("brown", "#2f1d12"), ("black", "#15110f"), ("sandy", "#6b4a2c"))}
SUITS = [mat(f"suit{k}", srgb(c), 0.8, 0.0, **{"Sheen Weight": 0.12}) for k, c in enumerate(("#1d1f27", "#26262a", "#30333c", "#191a1e", "#3a332b", "#40434a", "#23293a"))]
p = sitter(SUITS[0], trousers, skin, HAIR["brown"], back=True); bpy.data.objects.remove(p["head"]); body = lighter(p["body"], 0.2)
q = sitter(SUITS[0], trousers, skin, HAIR["brown"], writing=True); bpy.data.objects.remove(q["head"]); clerk = [lighter(q["body"], 0.3), lighter(q["arm"], 0.4)]
heads, fine = [], []
for hair, beard, bald in (("grey", None, False), ("white", None, True), ("brown", None, False), ("black", None, False), ("sandy", None, False), ("grey", "moustache", False), ("grey", None, True), ("brown", None, True)):
    h = head_of(skin, HAIR[hair], beard, True, bald); c = h.copy(); c.data = h.data.copy(); bpy.context.collection.objects.link(c); fine.append(lighter(c, 0.35)); heads.append(lighter(h, 0.1))
hide([body, *clerk, *heads, *fine]); moving = []


def show(objs):
    for o in objs: o.hide_render = o.hide_viewport = False


def head(at, rot, k, look, neck=(0.028, 1.158), bow=0.06, live=True):
    src = fine[k] if near(at) < 6 else heads[k]; h = bpy.data.objects.new("head", src.data); bpy.context.collection.objects.link(h)
    base = Vector(at) + V(-math.sin(rot) * neck[0], math.cos(rot) * neck[0], neck[1]); h.location = base; d = Vector(look) - base
    turn = (math.atan2(d.x, -d.y) - rot + math.pi) % (2 * math.pi) - math.pi; turn = max(-1.0, min(1.0, turn)); h.rotation_euler = (bow, 0, rot + turn)
    if live: moving.append((h, bow, rot + turn))


asks = view == "questions"
UPAT = V(row_x(1) - 0.16, -3.35, UP) if asks else V(-1.3, T0 + 0.62, 0)       # who is on his feet: a member across the floor, or the minister at the box
VOICE = UPAT + V(0, 0, 1.55); CHAIR = V(0, CY + 0.18, 0.62)
for at, rot, s, k in seats:
    if (abs(at.y - UPAT.y) < 0.62 and abs(at.x - UPAT.x) < 1.2 if asks else (at - UPAT).length < 1.35) or near(at + V(0, 0, 1)) < 1.75 or rnd.random() > (0.93, 0.86, 0.8, 0.72, 0.6)[k]: continue
    at = at + V(0, rnd.uniform(-0.05, 0.05), 0); r = rot + rnd.uniform(-0.16, 0.16)
    show(copy([body], at, r, 1.0, rnd.choice(SUITS))); w = rnd.random(); head(at, r, rnd.randrange(len(heads)), VOICE if w < 0.78 else CHAIR + V(0, 0, 1.3) if w < 0.88 else at + V(-s * 2, rnd.uniform(-3, 3), 1.1), bow=rnd.uniform(0.0, 0.14), live=rnd.random() < 0.6)
# visitors in the galleries
for _ in range(90 if view in ("wide", "high") else 40):
    s, k = rnd.choice((-1, 1)), rnd.randrange(3); at = V(s * (GF + 0.68 + 0.95 * k), rnd.uniform(-9.3, 9.3), GZ - 0.02 + 0.72 * k); rot = -s * math.pi / 2
    if near(at) > 2.2: show(copy([body], at, rot, 1.0, rnd.choice(SUITS))); head(at, rot, rnd.randrange(len(heads)), VOICE, bow=0.2, live=False)
# the Speaker in gown and wig, three clerks in wigs at the end of the table
gown, wig = mat("gown", srgb("#0f0f12"), 0.7), mat("wig", srgb("#cfc9bb"), 0.85)
wigged = lighter(head_of(skin, wig, None, True, False), 0.3); curls = [cyl(0.034, 0.2, (0.082 * s, 0.03, 0.07), wig, verts=14, bevel=0.012) for s in (-1, 1)]; wigged.location = (0, 0, 0); wigged.rotation_euler = (0, 0, 0); wigged = one([wigged, *curls], "wigged"); fine.append(wigged); heads.append(wigged); hide([wigged]); WIG = len(heads) - 1
show(copy([body], CHAIR, 0.0, 1.0, gown)); head(CHAIR, 0.0, WIG, VOICE)
for k, x in enumerate((-0.55, 0.0, 0.55)): c = V(x, T1 + 0.28, 0); show(copy(clerk, c, 0.0, 1.0, gown)); head(c, 0.0, WIG, c + V(0, -1, 0.7), (-0.112, 1.158), 0.3)

# The one on his feet
sp = speaker(SUITS[6] if asks else SUITS[3], trousers, skin, HAIR["brown" if asks else "grey"]); face = -math.pi / 2 if asks else math.pi / 2
for k in ("body", "head", "arm"): lighter(sp[k], 0.5 if k != "head" else 0.35)
bpy.ops.object.empty_add(location=UPAT); stand = bpy.context.object; stand.rotation_euler = (0, 0, face); sp["head"].location.z -= 0.034
for o in sp.values(): o.parent = stand
rest, h0 = sp["arm"].rotation_euler.copy(), sp["head"].rotation_euler.copy()
for f in range(1, total + 1, 3):                     # speaking: the arm beats the time, the body goes a little with it
    s = f / a.fps; beat = 0.5 + 0.5 * math.sin(s * 2.1) * math.sin(s * 0.9 + 0.6)
    sp["arm"].rotation_euler = (rest.x - 0.3 * beat, 0.08 * beat, rest.z - 0.15 + 0.25 * math.sin(s * 0.8)); sp["arm"].keyframe_insert("rotation_euler", frame=f)
    sp["head"].rotation_euler = (h0.x + 0.05 * math.sin(s * 2.3), 0, 0.28 * math.sin(s * 0.55)); sp["head"].keyframe_insert("rotation_euler", frame=f)
    stand.rotation_euler = (0, 0, face + 0.06 * math.sin(s * 0.55)); stand.keyframe_insert("rotation_euler", frame=f)
for h, b_, r_ in moving:                             # nobody is quite still
    p1, p2, v = rnd.uniform(0, 6), rnd.uniform(0, 6), rnd.uniform(0.4, 0.9)
    for f in range(1, total + 1, 8): s = f / a.fps; h.rotation_euler = (b_ + 0.03 * math.sin(s * v * 1.3 + p1), 0.015 * math.sin(s * v + p2), r_ + 0.1 * math.sin(s * v + p1)); h.keyframe_insert("rotation_euler", frame=f)

# ---------------------------------------------------------------- light: from the ceiling, soft and warm, and lamps under the galleries
def area(at, size, energy, color, turn=(0, 0, 0), shadow=True):
    bpy.ops.object.light_add(type="AREA", location=at); l = bpy.context.object; l.data.shape = "RECTANGLE"; l.data.size, l.data.size_y = size; l.data.energy, l.data.color, l.rotation_euler = energy, color, turn; l.data.use_shadow = shadow; return l


area((0, 0.5, H - 0.6), (7.5, 19), 1750, (1.0, 0.92, 0.78)); area((-3.4, -2.0, H - 1.2), (2.0, 8.0), 620, (1.0, 0.9, 0.74), (0, -0.35, 0))
for s in (-1, 1): area((s * (W - 0.8), 0, GZ - 0.5), (0.5, 19), 95, (1.0, 0.8, 0.55)); area((s * (GB - 1.6), 0, 8.0), (1.5, 19), 230, (1.0, 0.85, 0.64))
area((0, -2, 0.4), (4, 14), 70, (0.9, 1.0, 0.85), (math.pi, 0, 0), False)
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True; world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#6b6350"), 1); world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.25

cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cine = cinematic(scene, spec, fog=srgb("#b9a988"), near=9, far=44, density=0.2, bloom=0.25, threshold=1.3, saturation=0.9, look="AgX - High Contrast")
render(scene, a, frames, exposure=0.55)
