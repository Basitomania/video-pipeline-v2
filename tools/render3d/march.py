"""The march in Blender: a column of soldiers on the move along a railway through the jungle, the telegraph line beside
it, forest closing in on both sides and hills going back into the haze (troops on the isthmus, an army moving up the line).
The jungle is the canal set's (flora.py), so the two look like the same country.

    blender -b --factory-startup --python tools/render3d/march.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "view":    "wide" | "low" | "high" | "side" (see VIEWS below)
  "variant": 0, 1, 2 ... another stretch of line: other hills, trees and light

Blender's own axes: x across, y along the line away from the camera, z up, in metres. The column marches towards -y."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, camera_move, render, cinematic
from kit import Build, People, copy, hide, plaster, sky, sun, linear_curves
from flora import Flora, axis, earth

a, spec = args()
scene = reset()
variant = max(0, int(spec.get("variant") or 0)); flip = -1 if variant % 2 else 1
rnd = random.Random(500 + 97 * variant)
fl = Flora(rnd, seed=(variant * 37.0 + 5, variant * 11.0 + 2))
total = max(1, round(a.seconds * a.fps))

# ---------------------------------------------------------------- the land: a level railway bed, banks, then hills
bend = lambda y: 9 * math.sin(y / 70.0) * (min(1, max(0, y) / 60))


def height(x, y):
    u = abs(x - bend(y)); bed = 0.0 if u < 4.2 else (u - 4.2) * 0.12 if u < 9 else 0.58
    hills = min(1.0, max(0.0, u - 26) / 140); hills = hills * hills * (3 - 2 * hills)
    return bed + hills * (38 + 30 * fl.fbm(x, y, 0.006, 5)) + (0 if u < 6 else 0.45 * fl.fbm(x, y, 0.08, 3) * min(1, (u - 6) / 6))


def green(x, y, z):
    u = abs(x - bend(y)); return (u - 7.5 + 2.5 * fl.n3(x, y, 0.15)) / 3.5


half = axis(0.4, 30, 520, 1.05)
xs = [-x for x in half[:0:-1]] + half
ys = axis(0.45, 70, 900, 1.025, -40)
fl.land(height, xs, ys, green, earth(("#5a3c2a", "#7a5236", "#644530", "#8a6442", "#6d4c33"), "#33421f", canopy=("#1c2c15", "#4a6729")), "land")
fl.ridge(1100, -1600, 1600, 150, 0, "#3e4c37", name="ridge1"); fl.ridge(1700, -2400, 2400, 240, 0, "#5a6857", name="ridge2")

# ---------------------------------------------------------------- the track and the telegraph
steel, timber = mat("steel", srgb("#5f5a53"), 0.4, 0.75), wood("ties", srgb("#5b4a37"), srgb("#3a2f23"))
ballast = plaster("ballast", srgb("#7d7466"), 0.4, 0.95)
T = Build("track", {"rail": steel, "tie": timber, "stone": ballast})
y = -40.0
while y < 700:
    X = bend(y); dx = (bend(y + 0.5) - bend(y - 0.5)); r = -math.atan(dx)
    T.box((X, y, 0.04), (3.6, 0.85, 0.16), "stone", r); T.box((X, y, 0.16), (2.2, 0.22, 0.13), "tie", r)
    y += 0.75
y = -40.0
while y < 700:
    for s_ in (-1, 1): T.box((bend(y + 1.5) + s_ * 0.72, y + 1.5, 0.29), (0.07, 3.04, 0.13), "rail", -math.atan(bend(y + 2) - bend(y + 1)))
    y += 3.0
T.done(0.01)
pole = Build("poles", {"wood": wood("pole", srgb("#6c5a44"), srgb("#463a2c")), "glass": mat("insulator", srgb("#5f7f6f"), 0.2)})
tops = []
y = -36.0
while y < 640:
    X = bend(y) - 5.6 * flip; z = height(X, y); pole.box((X, y, z + 3.8), (0.22, 0.22, 7.6), "wood", 0); pole.box((X, y, z + 7.0), (1.6, 0.14, 0.14), "wood")
    for dx in (-0.6, 0.6): pole.box((X + dx, y, z + 7.16), (0.09, 0.09, 0.2), "glass"); tops.append((X + dx, y, z + 7.25))
    y += 34.0
pole.done(0.01)
wire = mat("wire", srgb("#2b2b2b"), 0.5, 0.5)
W = Build("wires", {"w": wire})
for side in (0, 1):
    pts = tops[side::2]
    for p, q in zip(pts, pts[1:]):
        for j in range(8):
            t0, t1 = j / 8, (j + 1) / 8; A, B = Vector(p).lerp(Vector(q), t0), Vector(p).lerp(Vector(q), t1)
            A.z -= 0.9 * math.sin(math.pi * t0); B.z -= 0.9 * math.sin(math.pi * t1); d = B - A; c = (A + B) / 2
            W.box(c, (0.02, d.length, 0.02), "w", -math.atan2(d.x, d.y), math.atan2(d.z, math.hypot(d.x, d.y)))
W.done()

# A section hut by the line, with a water tank on its tower
hut = Build("hut", {"wall": plaster("hutwall", srgb("#cbbf9c"), 0.25), "roof": plaster("hutroof", srgb("#7c4632"), 0.3), "wood": timber, "dark": mat("hutdark", srgb("#2a241e"), 0.7)})
hx, hy = bend(120) + 9.5 * flip, 120.0; hz = height(hx, hy)
hut.box((hx, hy, hz + 1.8), (5.0, 8.0, 3.6), "wall"); hut.roof(hx - 3.0, hx + 3.0, hy - 4.6, hy + 4.6, hz + 3.6, 1.8, "roof", 3.0, 0)
hut.box((hx - 2.52 * flip, hy - 1.5, hz + 1.2), (0.06, 1.0, 2.0), "dark"); hut.box((hx - 2.52 * flip, hy + 1.8, hz + 2.0), (0.06, 1.0, 1.0), "dark")
for dx in (-1.2, 1.2):
    for dy in (-1.2, 1.2): hut.box((hx + dx + 6 * flip, hy + 6 + dy, hz + 3.0), (0.2, 0.2, 6.0), "wood")
hut.box((hx + 6 * flip, hy + 6, hz + 7.2), (3.2, 3.2, 2.4), "wood")
hut.done(0.03)

# ---------------------------------------------------------------- the forest, closing in on both sides
clear = lambda x, y: abs(x - bend(y)) < 8.5 or (abs(x - hx) < 9 and abs(y - hy) < 12) or (y < 6 and abs(x - bend(y)) < 22)   # the line, the hut, and room round the cameras
spots = []
for _ in range(9000):
    y = -45 + 760 * rnd.random() ** 1.25; u = 9 + 220 * rnd.random() ** 1.7; x = bend(y) + rnd.choice((-1, 1)) * u
    if not clear(x, y): spots.append((x, y, rnd.uniform(0.75, 1.2) * (0.85 if u < 14 else 1.0), "tree" if rnd.random() < 0.78 else "palm"))
for _ in range(5000):
    y = -45 + 520 * rnd.random() ** 1.3; x = bend(y) + rnd.choice((-1, 1)) * (7.5 + 18 * rnd.random() ** 1.6)
    if not clear(x, y) or rnd.random() < 0.2: spots.append((x, y, rnd.uniform(0.8, 1.9), "bush" if rnd.random() < 0.8 else "banana"))
fl.forest(height, spots)

# ---------------------------------------------------------------- the column
P = People(41 + variant)
P.uniform = mat("uniform", srgb("#5d6150"), 0.85)
SPEED = 1.35                                                                    # metres a second, a route march
col = []
side = 2.4 * flip                                                               # beside the rails, on the bed
for row in range(64):
    for k in range(3):
        y0 = 7.0 + row * 1.45 + rnd.uniform(-0.12, 0.12); x0 = bend(y0) + side + (k - 1) * 0.85 + rnd.uniform(-0.08, 0.08)
        col.append((P.add("soldier", x0, y0, 0.0, height(x0, y0), 0.05), x0, y0, rnd.random() * 6))
for k in range(2):                                                              # two leading the column
    y0 = 4.4 - k * 1.5; x0 = bend(y0) + side; col.append((P.add("soldier", x0, y0, 0.0, height(x0, y0), 0.05), x0, y0, rnd.random() * 6))
hide([o for st in P.stock.values() for o in st])
for objs, x0, y0, ph in col:
    base = [o.location.copy() for o in objs]
    for fr in range(1, total + 2, 2):
        t = (fr - 1) / a.fps; dy = -SPEED * t; bob = 0.03 * abs(math.sin(math.pi * 1.9 * t + ph))
        for o, b in zip(objs, base):
            o.location = (b.x + (bend(y0 + dy) - bend(y0)), b.y + dy, b.z + bob); o.keyframe_insert("location", frame=fr)

# ---------------------------------------------------------------- light and camera
sky(scene, srgb("#d4cdb6"), srgb("#6f8ea6"), 0.95); sun((0.6 * flip, 0.35, -0.6), 5.4, (1.0, 0.85, 0.64), 1.6)
fl.clouds((-1800, 1800), (1500, 2600), (220, 420), 12, (80, 170))
B0 = bend(0)
VIEWS = {
    "wide": (([Vector((B0 - 2.6 * flip, -19, 6.4)), Vector((B0 + 1.5 * flip, 40, 1.6))], [Vector((B0 - 2.2 * flip, -13, 5.8)), Vector((B0 + 1.5 * flip, 42, 1.5))]), 36, 6),   # ahead of the column, looking down the line
    "low": (([Vector((B0 + 4.5 * flip, -6, 0.9)), Vector((B0 + 2 * flip, 30, 2.0))], [Vector((B0 + 4.2 * flip, -3.5, 0.85)), Vector((B0 + 2 * flip, 31, 2.0))]), 40, 4),   # on the ballast, the boots coming at us
    "high": (([Vector((B0 - 16 * flip, -24, 24)), Vector((B0, 50, 0))], [Vector((B0 - 13 * flip, -18, 21)), Vector((B0, 54, 0))]), 40, 8),                           # from the trees, the whole column
    "side": (([Vector((B0 + 12 * flip, 4, 2.4)), Vector((B0 + 2 * flip, 18, 1.8))], [Vector((B0 + 12 * flip, 20, 2.4)), Vector((B0 + 2 * flip, 34, 1.8))]), 34, 5.6),   # gliding past the ranks
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cine = cinematic(scene, spec, fog=srgb("#b9ab8e"), near=30, far=900, density=0.85, bloom=0.2, threshold=1.6, saturation=0.82)
render(scene, a, frames, exposure=0.25 if cine else 0.2, raytracing=False)
