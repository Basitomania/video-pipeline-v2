"""The street set in Blender: a town street of about 1850 to 1930 (gas lamps, wagons, no cars) running to a church tower,
with faceless figures, the camera drifting forward at head height.

    blender -b --factory-startup --python tools/render3d/street.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "style": "european" (stone and brick, mansard roofs) | "colonial" (painted walls, shutters, balconies, tiled eaves)
  "crowd": "none" | "few" (passers-by) | "crowd" (gathered round a speaker) | "troops" (a column marching towards us)
  "time":  "day" | "night" (lamps and windows lit)
  "view":  "wide" | "high" | "low" | "side" | "back" | "tower" (see VIEWS below)
  "variant": 0, 1, 2 ... another street of the same kind: other houses, colours, light side, wagons and people
"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, cyl, camera_move, render, cinematic
from kit import Build, People, copy, hide, wagon, barrel, cobbles, plaster, glow, sky, sun, lamp_light

a, spec = args()
scene = reset()
style = "colonial" if spec.get("style") == "colonial" else "european"
crowd = spec.get("crowd") if spec.get("crowd") in ("none", "few", "crowd", "troops") else "few"
night = spec.get("time") == "night"
variant = max(0, int(spec.get("variant") or 0)); flip = -1 if variant % 2 else 1     # odd streets are mirrored in light and traffic
rnd = random.Random(11 + 97 * variant)

ROAD, WALK = 4.2, 2.3            # half the roadway, the pavement's width
F = ROAD + WALK                  # the house fronts stand at x = -F and x = +F
Y0, Y1 = -26.0, 92.0             # the street, from behind the camera to the square

iron = mat("iron", srgb("#1d1f20"), 0.5, 0.6)
timber, dark_wood = wood("timber", srgb("#6b5236"), srgb("#43321f")), mat("dark_wood", srgb("#33271c"), 0.7)
stone = plaster("stone", srgb("#9b9182"), 0.2)
pane = mat("pane", srgb("#14181b"), 0.12, **{"Specular IOR Level": 0.8})
lit = glow("lit", srgb("#ffab55"), 1.1) if night else pane

# ---------------------------------------------------------------- ground
g = Build("ground", {"road": cobbles(srgb("#958d80"), srgb("#4a463f"), 0.75), "walk": plaster("flags", srgb("#a39b8c"), 0.25), "curb": stone})
g.box((0, (Y0 + Y1) / 2, -0.1), (ROAD * 2, Y1 - Y0, 0.2), "road")
for s in (-1, 1):
    g.box((s * (ROAD + WALK / 2 + 0.1), (Y0 + Y1) / 2, 0.02), (WALK - 0.2, Y1 - Y0, 0.24), "walk")
    g.box((s * (ROAD + 0.12), (Y0 + Y1) / 2, 0.03), (0.24, Y1 - Y0, 0.26), "curb")
g.box((0, Y1 + 40, -0.1), (120, 80, 0.2), "road")
g.done()

# ---------------------------------------------------------------- houses
EURO = ["#9a8b76", "#857868", "#a39a89", "#6b4837", "#8f8271", "#5e4a3c"]
COLO = ["#c9a36a", "#b7c0b0", "#c98f78", "#d6cbb0", "#8fa9ad", "#cdb18a"]
if variant: random.Random(variant).shuffle(EURO); random.Random(variant).shuffle(COLO); EURO = EURO[:4]; COLO = COLO[:4]   # fewer wall colours, another balance
TRIM = {"european": "#b3a995", "colonial": "#e2d9c4"}[style]
walls = {f"w{i}": plaster(f"wall{i}", srgb(c), 0.3 if style == "colonial" else 0.22) for i, c in enumerate(EURO if style == "european" else COLO)}
shutters = [mat(f"shutter{i}", srgb(c), 0.7) for i, c in enumerate(["#3e5148", "#5a3b2c", "#38495a"])]
MATS = {**walls, "trim": plaster("trim", srgb(TRIM), 0.15), "pane": pane, "lit": lit, "frame": mat("frame", srgb("#4a3d30"), 0.6), "roof": plaster("roof", srgb("#3c3f43" if style == "european" else "#8a4f37"), 0.3),
        "iron": iron, "shop": mat("shop", srgb("#2f3a34"), 0.5), "shop2": mat("shop2", srgb("#4a2a22"), 0.5), "canvas": mat("awning", srgb("#8d8166"), 0.9),
        "sh0": shutters[0], "sh1": shutters[1], "sh2": shutters[2]}


class House:
    """One front, described from the pavement: u along the street, d out from the wall towards the road, z up."""
    def __init__(self, side, y, w):
        self.b, self.side, self.y, self.w = Build("house", MATS), side, y, w

    def put(self, u, d, z, su, sd, sz, m, tilt=0.0):
        x = self.side * (F - d)
        if tilt: self.b.box((x, self.y + u, z), (su, sd, sz), m, rot=-self.side * math.pi / 2, tilt=tilt)
        else: self.b.box((x, self.y + u, z), (sd, su, sz), m)

    def window(self, u, z, w, h, glass, hood=False, shutter=None):
        self.put(u, 0.0, z + h / 2, w, 0.06, h, glass)
        for s in (-1, 1): self.put(u + s * (w / 2 + 0.07), 0.05, z + h / 2, 0.14, 0.16, h + 0.1, "trim")
        self.put(u, 0.05, z + h + 0.09, w + 0.28, 0.16, 0.18, "trim"); self.put(u, 0.09, z - 0.06, w + 0.4, 0.26, 0.12, "trim")
        self.put(u, 0.03, z + h / 2, 0.05, 0.06, h, "frame"); self.put(u, 0.03, z + h * 0.62, w, 0.06, 0.05, "frame")
        if hood: self.put(u, 0.16, z + h + 0.25, w + 0.5, 0.36, 0.12, "trim")
        if shutter:
            for s in (-1, 1): self.put(u + s * (w / 2 + 0.14 + w / 4), 0.1, z + h / 2, w / 2, 0.06, h, shutter)

    def glass(self, p): return "lit" if night and rnd.random() < p else "pane"


def european(side, y, w):
    h = House(side, y, w); n, gh, sh = rnd.choice([3, 4, 4, 5]), 4.1, 3.25; top = gh + (n - 1) * sh; wall = rnd.choice(list(walls))
    h.put(w / 2, -5, top / 2, w - 0.04, 10, top, wall)
    h.put(w / 2, 0.06, 0.35, w, 0.14, 0.7, "trim"); h.put(w / 2, 0.12, gh, w, 0.28, 0.26, "trim")
    h.put(w / 2, 0.28, top - 0.1, w, 0.62, 0.28, "trim"); h.put(w / 2, 0.16, top - 0.42, w, 0.36, 0.3, "trim"); h.put(w / 2, 0.1, top + 0.3, w, 0.3, 0.6, "trim")
    for u in (0.16, w - 0.16): h.put(u, 0.06, gh + (top - gh) / 2, 0.32, 0.16, top - gh - 0.6, "trim")
    bays = max(2, round(w / 2.7)); bw = w / bays; hood = rnd.random() < 0.5
    for f in range(n - 1):
        for k in range(bays): h.window(bw * (k + 0.5), gh + f * sh + 0.8, 1.1, 1.95 if f < n - 2 else 1.55, h.glass(0.32), hood and f == 0)
    # The ground floor: a shop, or a row of windows and a street door
    if rnd.random() < 0.65:
        c = rnd.choice(["shop", "shop2"]); h.put(w / 2, 0.1, 1.75, w - 0.7, 0.2, 3.5, c); h.put(w / 2, 0.24, 3.45, w - 0.5, 0.34, 0.5, c)
        door = rnd.randrange(bays)
        for k in range(bays):
            if k == door: h.put(bw * (k + 0.5), 0.2, 1.3, 1.0, 0.08, 2.4, "frame"); h.put(bw * (k + 0.5), 0.25, 1.75, 0.6, 0.04, 1.2, h.glass(0.7))
            else: h.put(bw * (k + 0.5), 0.2, 1.85, bw - 0.45, 0.06, 2.0, h.glass(0.7)); h.put(bw * (k + 0.5), 0.24, 1.85, 0.05, 0.06, 2.0, c)
        if rnd.random() < 0.6: h.put(w / 2, 0.95, 2.95, w - 1.0, 1.6, 0.05, "canvas", tilt=0.42)
    else:
        for k in range(bays):
            if k == bays // 2: h.put(bw * (k + 0.5), 0.05, 1.4, 1.25, 0.12, 2.7, "frame"); h.put(bw * (k + 0.5), 0.14, 2.95, 1.7, 0.36, 0.2, "trim")
            else: h.window(bw * (k + 0.5), 1.1, 1.1, 1.9, h.glass(0.4))
    x0, x1 = sorted((side * F, side * (F + 10)))
    h.b.roof(x0 + 0.15, x1, y + 0.1, y + w - 0.1, top + 0.5, 2.4, "roof", 1.5, 0.0)
    for k in range(bays):
        if rnd.random() < 0.7: h.put(bw * (k + 0.5), -0.75, top + 1.5, 1.1, 1.2, 1.5, "trim"); h.put(bw * (k + 0.5), -0.13, top + 1.5, 0.75, 0.06, 1.1, h.glass(0.2))
    for u in (0.5, w - 0.5):
        if rnd.random() < 0.7: h.put(u, -3.5, top + 3.4, 0.6, 1.6, 2.6, wall)
    h.b.done(0.018)


def colonial(side, y, w):
    h = House(side, y, w); n, gh, sh = rnd.choice([2, 2, 3]), 4.3, 3.7; top = gh + (n - 1) * sh; wall, sht = rnd.choice(list(walls)), rnd.choice(["sh0", "sh1", "sh2"])
    h.put(w / 2, -5, top / 2, w - 0.04, 10, top, wall); h.put(w / 2, 0.05, 0.45, w, 0.12, 0.9, "trim")
    for u in (0.2, w - 0.2): h.put(u, 0.06, top / 2, 0.4, 0.16, top, "trim")
    bays = max(2, round(w / 3.0)); bw = w / bays
    for k in range(bays):                                                                  # tall doors to the street
        u = bw * (k + 0.5); h.put(u, 0.03, 1.5, 1.5, 0.08, 3.0, h.glass(0.35) if rnd.random() < 0.5 else sht)
        for s in (-1, 1): h.put(u + s * 0.83, 0.06, 1.55, 0.18, 0.18, 3.1, "trim")
        h.put(u, 0.08, 3.2, 1.95, 0.24, 0.22, "trim")
    for f in range(n - 1):
        z = gh + f * sh
        h.put(w / 2, 0.6, z, w - 0.5, 1.25, 0.16, "trim")                                   # the balcony along the front
        for k in range(bays + 1): h.put(0.35 + k * (w - 0.7) / bays, 0.45, z - 0.3, 0.14, 0.85, 0.45, "frame")
        h.put(w / 2, 1.15, z + 1.05, w - 0.5, 0.08, 0.08, "frame"); h.put(w / 2, 1.15, z + 0.2, w - 0.5, 0.05, 0.05, "frame")
        for k in range(int((w - 0.5) / 0.2) + 1): h.put(0.25 + k * 0.2, 1.15, z + 0.58, 0.035, 0.035, 0.95, "frame")
        for s in (-1, 1): h.put(w / 2 + s * (w / 2 - 0.27), 0.62, z + 1.05, 0.06, 1.1, 0.08, "frame")
        for k in range(bays): h.window(bw * (k + 0.5), z + 0.12, 1.05, 2.5, h.glass(0.4), False, sht)
    for k in range(bays + 1): h.put(0.35 + k * (w - 0.7) / bays, 1.12, gh + (top - gh) / 2, 0.12, 0.12, top - gh, "frame")   # posts up to the eaves
    x0, x1 = sorted((side * (F - 1.5), side * (F + 10)))
    h.b.roof(x0, x1, y - 0.1, y + w + 0.1, top, 0.14, "trim"); h.b.roof(x0, x1, y - 0.1, y + w + 0.1, top + 0.14, 2.1, "roof", 5.7, 0.0)
    h.b.done(0.018)


for side in (-1, 1):
    y = Y0 + rnd.uniform(0, 3)
    while y < Y1 - 7:
        w = min(rnd.uniform(8.0, 13.0), Y1 - y)
        (european if style == "european" else colonial)(side, y, w); y += w

# ---------------------------------------------------------------- the church that closes the view
c, cy = Build("church", {"stone": plaster("church", srgb("#a79c88" if style == "european" else "#ddd3bd"), 0.25), "roof": MATS["roof"], "dark": pane, "trim": MATS["trim"]}), Y1 + 26
c.box((0, cy + 14, 7), (17, 26, 14), "stone"); c.roof(-8.9, 8.9, cy + 1, cy + 27.2, 14, 6.5, "roof", 8.9, 0)
for tx in ([0] if style == "european" else [-6.2, 6.2]):
    tw, th = (8.0, 27.0) if style == "european" else (5.4, 19.0)
    c.box((tx, cy - 1, th / 2), (tw, tw, th), "stone")
    for z in (th * 0.45, th * 0.72, th): c.box((tx, cy - 1, z), (tw + 0.8, tw + 0.8, 0.5), "trim")
    for s in (-1, 1): c.box((tx + s * tw * 0.2, cy - 1 - tw / 2, th * 0.86), (tw * 0.17, 0.3, th * 0.17), "dark")
    c.roof(tx - tw / 2 - 0.2, tx + tw / 2 + 0.2, cy - 1 - tw / 2 - 0.2, cy - 1 + tw / 2 + 0.2, th + 0.2, 15 if style == "european" else 5, "roof", 9, 9)
c.box((0, cy - 5.2 if style == "european" else cy + 0.8, 2.6), (2.6, 0.3, 5.2), "dark")
c.done(0.04)

# ---------------------------------------------------------------- lamps, wagons, barrels
post = [cyl(0.055, 3.1, (0, 0, 1.75), iron, r2=0.04, verts=16), cyl(0.15, 0.5, (0, 0, 0.35), iron, r2=0.07, verts=16), cyl(0.03, 0.7, (0, 0, 3.0), iron, verts=8, rot=(0, math.pi / 2, 0)),
        cyl(0.1, 0.42, (0, 0, 3.55), glow("gas", srgb("#ffc47a"), 16.0) if night else mat("glass", srgb("#b9b6a8"), 0.2), r2=0.17, verts=6), cyl(0.21, 0.16, (0, 0, 3.84), iron, r2=0.04, verts=6)]
for k, y in enumerate(range(-10, int(Y1), 13)):
    for s in (-1, 1):
        yy = y + (6.5 if s > 0 else 0); copy(post, (s * (ROAD + 0.45), yy, 0.05))
        if night and yy < 62: lamp_light((s * (ROAD + 0.3), yy, 3.5), 200)
hide(post)
wag = wagon(timber, dark_wood, mat("canvas", srgb("#b9ab8d"), 0.95)); cart = wagon(timber, dark_wood); brl = barrel(timber, iron)
along = (variant * 7.3) % 9                                                             # how far the traffic has moved on
if crowd in ("none", "few"): copy(wag, (2.9 * flip, 13.5 + along, 0)); copy(cart, (-3.0 * flip, 30 - along, 0), math.pi); copy(wag, (2.8 * flip, 44 + along, 0), math.pi)
for x, y in ((-5.6, 4.2), (-5.9, 5.0), (-5.2, 4.9), (5.8, 24.0), (5.4, 24.8)): copy(brl, (x * flip, y, 0.14), rnd.random() * 6)
hide(wag + cart + brl)

# ---------------------------------------------------------------- people
P = People(5 + variant)
if crowd == "few":
    for x, y, kind, face in ((-1.4, 7.5, "walker", math.pi), (1.1, 12.5, "walker", 0), (-5.3, 9.5, "woman", 0.2), (-4.9, 10.3, "man", -2.6), (5.3, 8.2, "walker", math.pi), (5.4, 17.5, "woman", 0), (4.9, 18.2, "man", 2.5),
                             (-0.6, 21, "walker", 0.3), (-5.4, 20, "walker", math.pi), (2.2, 26, "man", 1.2), (-2.0, 33, "walker", 0), (5.2, 31, "walker", 0), (-5.2, 36, "woman", math.pi), (0.8, 41, "walker", math.pi), (-5.1, 47, "man", 0), (5.2, 50, "walker", 0)):
        P.add(kind, x * flip, y + (along - 4 if variant else 0) * (1 if face == 0 else -0.5), face, 0.14 if abs(x) > ROAD + 0.2 else 0.0)
elif crowd == "crowd":
    stand = Build("stand", {"wood": timber}); stand.box((0, 27, 0.6), (3.4, 2.4, 1.2), "wood"); stand.done(0.02)
    sp = P.add("man", 0, 26.6, 0, 1.2, 0); P.add("man", -1.1, 27.4, 0.2, 1.2); P.add("man", 1.2, 27.5, -0.2, 1.2)
    y = 3.2
    while y < 24.4:                                            # loose rows facing the speaker, thinner at the back
        for k in range(13):
            x = -5.9 + k * 0.97 + P.r.uniform(-0.3, 0.3); yy = y + P.r.uniform(-0.3, 0.3)
            if P.r.random() < 0.55 + 0.4 * min(1, (y - 3) / 8) and abs(x) < F - 0.5:
                P.add("woman" if P.r.random() < 0.24 else "man", x, yy, math.pi + math.atan2(x, 26.6 - yy), 0.14 if abs(x) > ROAD + 0.2 else 0.0, 0.18)
        y += 1.02
elif crowd == "troops":
    for row in range(15):
        for k in range(4): P.add("soldier", -1.95 + k * 1.3, 9.5 + row * 1.75, 0, 0, 0.03)
    P.add("soldier", 0, 6.4, 0, 0, 0)
    for x, y, kind in ((-5.5, 8, "woman"), (-5.2, 10.5, "man"), (5.4, 9.3, "man"), (5.6, 10.2, "woman"), (5.2, 15, "man"), (-5.4, 17, "man"), (-5.2, 18, "man"), (5.4, 22, "woman"), (-5.4, 27, "man"), (5.3, 29, "man")):
        P.add(kind, x, y, math.copysign(math.pi / 2, -x) * -1, 0.14)

# ---------------------------------------------------------------- light and camera
if night:
    sky(scene, srgb("#27313c"), srgb("#0a0f16"), 0.55); sun((0.5 * flip, 0.35, -0.8), 0.18, (0.6, 0.72, 1.0), 3)
else:
    sky(scene, srgb("#c4b79e"), srgb("#767d81"), 0.85); sun((0.6 * flip, 0.42, -0.6), 6.0, (1.0, 0.84, 0.64), 2.0)

eye = {"none": 2.1, "few": 2.1, "crowd": 4.0, "troops": 2.3}[crowd]
path = ([Vector((-1.6, -11.0, eye + 0.5)), Vector((0.3, 22, 4.6))], [Vector((-0.9, -5.6, eye)), Vector((0.2, 22, 3.9))])
if crowd == "crowd": path = ([Vector((-2.2, -8.5, 5.2)), Vector((0.2, 24, 2.9))], [Vector((-1.2, -3.6, 4.2)), Vector((0.1, 25, 2.6))])
# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the set's first and default view; the
# planner picks the others so that a long film does not show one framing twice (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (path, 36, 8),
    "high": (([Vector((-4.9 * flip, -9, 11.0)), Vector((1.2 * flip, 24, 0.8))], [Vector((-4.5 * flip, -4, 9.8)), Vector((1.0 * flip, 25, 0.8))]), 40, 8),      # from an upper window
    "low": (([Vector((1.9 * flip, -5.5, 0.6)), Vector((-0.2, 17, 2.6))], [Vector((1.4 * flip, -2.4, 0.52)), Vector((-0.2, 18, 2.5))]), 42, 5.6),                  # from the cobbles
    "side": (([Vector((-3.7, 3.0, 1.75)), Vector((6.4, 8.0, 2.5))], [Vector((-3.7, 9.5, 1.75)), Vector((6.4, 14.5, 2.5))]), 42, 5.6),                              # gliding past the fronts
    "back": (([Vector((1.5 * flip, 33.5, 3.9)), Vector((0, 12, 1.8))], [Vector((0.9 * flip, 30.6, 3.4)), Vector((0, 11, 1.7))]), 38, 8),                          # the other way, from behind the speaker
    "tower": (([Vector((-1.2, 30, 2.0)), Vector((0, 116, 7))], [Vector((-0.8, 37, 2.0)), Vector((0, 116, 17))]), 40, 8),                                          # up at the church
}
if spec.get("view") == "back":                                                           # something has to close the street on this side too
    b = Build("close", MATS)
    for k, (x0, wd, h) in enumerate(((-26, 15, 12.5), (-11, 12, 15), (1, 13, 13), (14, 14, 16))):
        b.box((x0 + wd / 2, -40, h / 2), (wd - 0.05, 10, h), list(walls)[k % len(walls)]); b.box((x0 + wd / 2, -34.9, h), (wd, 0.6, 0.4), "trim"); b.roof(x0, x0 + wd, -45, -35, h, 2.6, "roof", 0, 2.0)
        for i in range(int(wd // 2.7)):
            for f in range(int((h - 2) // 3.3)): b.box((x0 + 1.6 + i * 2.7, -34.97, 2.8 + f * 3.3), (1.1, 0.1, 1.9), "lit" if night and rnd.random() < 0.35 else "pane"); b.box((x0 + 1.6 + i * 2.7, -34.9, 3.9 + f * 3.3), (1.5, 0.2, 0.18), "trim")
    b.done()
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
if night: cine = cinematic(scene, spec, fog=srgb("#1a222b"), near=14, far=120, density=0.78, bloom=0.5, threshold=1.4, saturation=0.85, lift=(0.0, 0.001, 0.003), gain=(1.03, 1.0, 0.96))
else: cine = cinematic(scene, spec, fog=srgb("#8a8172"), near=18, far=150, density=0.8, bloom=0.2, threshold=1.6, saturation=0.72)
if night:
    # Two dozen lamps at full shadow detail overflow EEVEE's shadow memory, and on some frames a lamp then loses its shadows: a
    # flash on the fronts (107 of 148 frames on Panama, Dec 2026). More memory, and no finer detail than a lamp post needs.
    try: scene.eevee.shadow_pool_size = "1024"
    except Exception: pass
    for o in scene.objects:
        if o.type == "LIGHT" and o.data.type == "POINT":
            try: o.data.shadow_maximum_resolution = 0.02
            except Exception: pass
render(scene, a, frames, exposure=(0.75 if night else 0.08) if cine else (1.0 if night else 0.1))
