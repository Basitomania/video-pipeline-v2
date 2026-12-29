"""The Palace of Westminster in Blender: the Houses of Parliament from the Thames at nightfall, the clock tower with its lit dials
over the long river front, the lights on the water.

    blender -b --factory-startup --python tools/render3d/westminster.py -- --spec spec.json --out dir --seconds 5 [--still 0.8]
spec.json: { "view": see VIEWS }

Measures follow the building: a river front of about 265 m, the clock tower 96 m high and 12 m wide at its north end, the
Victoria Tower 98 m by 23 m at the south. The ornament is simplified, and which windows are lit is a guess.
+x is north along the river, the river lies at -y, z is up; in metres."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, cyl, camera_move, render, cinematic
from kit import Build, plaster, glow, sky, sun, harbour_water

a, spec = args()
scene = reset()
view = spec.get("view") or "wide"
total = max(1, round(a.seconds * a.fps))
rnd = random.Random(1859)
V = lambda *p: Vector(p)
VIEWS = {
    "wide": (([V(196, -232, 9), V(62, 0, 33)], [V(182, -214, 10), V(66, 0, 34)]), 34, 22),       # from the water, the clock tower and the whole river front
    "clock": (([V(176, -118, 7), V(131, 10, 50)], [V(170, -106, 9), V(131, 10, 56)]), 38, 22),       # up at the clock tower
}
path, lens, stop = VIEWS.get(view, VIEWS["wide"])
M = {"stone": plaster("stone", srgb("#8f7b58"), 0.35, 0.9), "pale": plaster("pale", srgb("#a58f69"), 0.3, 0.9), "shade": mat("shade", srgb("#4e4230"), 0.95), "slate": mat("slate", srgb("#23272b"), 0.55, 0.3), "gilt": mat("gilt", srgb("#a98a45"), 0.35, 0.9),
     "pane": mat("pane", srgb("#0f1114"), 0.15), "lit": glow("lit", srgb("#ffc070"), 3.2), "dim": glow("dim", srgb("#f0a050"), 1.0), "wall": mat("wall", srgb("#3c362b"), 0.95), "lamp": glow("lamp", srgb("#ffd9a0"), 22)}
b = Build("palace", M)


def pinnacle(x, y, z, w, h, m="stone"):
    """A small square turret with a point."""
    b.box((x, y, z + h * 0.22), (w, w, h * 0.44), m); b.roof(x - w * 0.62, x + w * 0.62, y - w * 0.62, y + w * 0.62, z + h * 0.44, h * 0.56, m, w, w)


def window(x, y, z, w, h, p=0.34):
    """Two lights and a transom, seen from the river; some rooms are lit."""
    q = rnd.random(); b.box((x, y, z), (w, 0.12, h), "lit" if q < p * 0.6 else "dim" if q < p else "pane")
    b.box((x, y - 0.1, z), (0.16, 0.14, h), "stone"); b.box((x, y - 0.1, z + h * 0.12), (w, 0.14, 0.14), "stone")


def front(x0, x1, y, top, storeys, bay=4.4):
    """A stretch of the river front: buttresses that end in pinnacles, windows between them, bands of tracery, a pierced parapet."""
    n = max(1, round((x1 - x0) / bay)); w = (x1 - x0) / n; base = 4.0
    b.box(((x0 + x1) / 2, y + 9, (base + top) / 2), (x1 - x0, 18, top - base), "stone")
    fl = (top - base - 1.6) / storeys
    for i in range(n + 1):
        x = x0 + w * i; b.box((x, y - 0.35, (base + top) / 2 + 0.4), (0.95, 0.9, top - base + 0.8), "pale"); pinnacle(x, y - 0.35, top + 0.8, 0.8, 4.6, "pale")
    for i in range(n):
        x = x0 + w * (i + 0.5)
        for k in range(storeys): window(x, y - 0.06, base + 0.9 + fl * (k + 0.46), w - 1.75, fl * 0.66)
        for q in range(4): b.box((x - (w - 1) / 2 + (w - 1) * (q + 0.5) / 4, y - 0.12, top + 0.55), (0.22, 0.3, 1.1), "pale")
    for k in range(storeys + 1): b.box(((x0 + x1) / 2, y - 0.2, base + 0.7 + fl * k), (x1 - x0, 0.36, 0.5), "pale")
    b.box(((x0 + x1) / 2, y - 0.12, top + 1.15), (x1 - x0, 0.34, 0.2), "pale"); b.roof(x0, x1, y + 2.0, y + 16, top, 5.4, "slate", 0.5, 6.2)
    x = x0 + 6
    while x < x1 - 4: b.box((x, y + 9, top + 5.6), (1.5, 1.5, 3.6), "stone"); pinnacle(x, y + 9, top + 7.2, 0.8, 2.8); x += 17


def tower(x, y, w, z0, z1, floors, m="stone", tops=9.0, across=2):
    """A square tower with a turret at each corner."""
    b.box((x, y, (z0 + z1) / 2), (w, w, z1 - z0), m); fl = (z1 - z0) / floors
    for sx in (-1, 1):
        for sy in (-1, 1): b.box((x + sx * w / 2, y + sy * w / 2, (z0 + z1) / 2 + 1), (w * 0.17, w * 0.17, z1 - z0 + 2), "pale"); pinnacle(x + sx * w / 2, y + sy * w / 2, z1 + 2, w * 0.15, tops, "pale")
    for k in range(floors):
        b.box((x, y, z0 + fl * (k + 1) - 0.3), (w + 0.5, w + 0.5, 0.6), "pale")
        for q in range(across):
            u = (q + 0.5) / across * (w * 0.8) - w * 0.4; window(x + u, y - w / 2 - 0.06, z0 + fl * (k + 0.48), w * 0.8 / across - 0.9, fl * 0.62, 0.2)
            b.box((x + w / 2 + 0.06, y + u, z0 + fl * (k + 0.48)), (0.12, w * 0.8 / across - 0.9, fl * 0.62), "pane")


# ---------------------------------------------------------------- the embankment and the river front
b.box((0, 4, 1.4), (276, 24, 5.2), "wall"); b.box((0, -7.9, 4.2), (276, 0.5, 1.1), "pale")
for i in range(32): b.box((-136 + 8.8 * i, -8.05, 1.4), (1.1, 0.7, 5.4), "shade")
for i in range(16):                                   # lamps along the terrace
    x = -128 + 17 * i; b.box((x, -7.6, 5.9), (0.14, 0.14, 2.6), "shade"); b.box((x, -7.6, 7.35), (0.42, 0.42, 0.5), "lamp")
front(-112, -78, -3.5, 27, 4); front(-78, -32, 0, 23, 3); front(-32, 30, -2.2, 27, 4); front(30, 82, 0, 23, 3); front(82, 112, -3.5, 27, 4)
for x in (-112, -78, 82, 112): tower(x, 0.2, 8.4, 4, 33, 5, tops=7)
for x in (-32, 30): tower(x, 1.6, 8.0, 4, 35, 5, tops=7)
# behind: the central tower's spire, the ventilating towers, the Victoria Tower
b.box((-6, 52, 30), (17, 17, 40), "stone"); b.roof(-13, 1, 45, 59, 50, 34, "stone", 6.6, 6.6)
for sx in (-1, 1):
    for sy in (-1, 1): pinnacle(-6 + 8 * sx, 52 + 8 * sy, 49, 2.0, 13)
for x, y, h in ((-58, 40, 40), (52, 34, 42), (88, 40, 36)): tower(x, y, 6.4, 10, h, 4, tops=8)
tower(-128, 48, 22, 4, 82, 6, tops=17, across=3); b.box((-128, 48, 92), (0.4, 0.4, 24), "slate")

# ---------------------------------------------------------------- the clock tower
X0, Y0, S = 131, 10, 12.0
b.box((X0, Y0, 28), (S, S, 50), "stone")
for sx, sy in ((0, -1), (1, 0), (0, 1), (-1, 0)):
    along = V(-sy, sx, 0); inn = V(sx, sy, 0); rot = math.atan2(along.y, along.x); c = V(X0, Y0, 0) + inn * S / 2; P = lambda u, out, z, sz, m: b.box(c + along * u + inn * out + V(0, 0, z), sz, m, rot)
    for q in range(8): P(-S / 2 + S * q / 7, 0.2, 28.5, (0.62 if q in (0, 7) else 0.4, 0.6, 49), "pale")
    for q in range(7):
        for k in range(9): P(-S / 2 + S * (q + 0.5) / 7, 0.03, 7.6 + 5.1 * k, (0.62, 0.1, 3.5), "lit" if rnd.random() < 0.03 else "pane")
    for k in range(10): P(0, 0.24, 4.6 + 5.1 * k, (S + 0.6, 0.6, 0.5), "pale")
    # the stage of the dial, wider than the shaft
    P(0, 0.4, 58.2, (S + 1.6, 1.0, 10.8), "stone"); P(0, 0.95, 52.9, (S + 2.2, 0.5, 0.9), "gilt"); P(0, 0.95, 63.5, (S + 2.2, 0.5, 0.9), "gilt")
    for q in (-1, 1): P(q * (S / 2 + 0.5), 0.75, 58.2, (1.1, 0.9, 11.4), "pale")
    P(0, 0.92, 58.2, (8.3, 0.12, 8.3), "gilt")
    # the belfry: tall openings, lit from within, and the first roof
    for q in range(8): P(-S / 2 + 0.4 + (S - 0.8) * q / 7, 0.3, 67.2, (0.55, 0.7, 6.6), "pale")
    P(0, -0.5, 67.2, (S - 1, 0.2, 6.0), "dim"); P(0, 0.4, 70.9, (S + 1.4, 0.9, 0.9), "gilt")
b.roof(X0 - 6.6, X0 + 6.6, Y0 - 6.6, Y0 + 6.6, 71.3, 9.6, "slate", 3.2, 3.2); b.box((X0, Y0, 82.6), (5.6, 5.6, 3.4), "dim"); b.box((X0, Y0, 84.5), (7.2, 7.2, 0.6), "gilt"); b.box((X0, Y0, 80.9), (7.2, 7.2, 0.6), "gilt")
for sx in (-1, 1):
    for sy in (-1, 1): pinnacle(X0 + 6.8 * sx, Y0 + 6.8 * sy, 64, 1.3, 9.5, "pale"); b.box((X0 + 2.9 * sx, Y0 + 2.9 * sy, 82.6), (0.7, 0.7, 3.6), "gilt")
    for q in (-3.3, 0, 3.3): b.roof(X0 + q - 0.8, X0 + q + 0.8, Y0 + 5.4 * sx - 0.5, Y0 + 5.4 * sx + 0.5, 73.2, 2.4, "gilt", 0.8, 0.3)
b.roof(X0 - 3.4, X0 + 3.4, Y0 - 3.4, Y0 + 3.4, 84.8, 11.6, "slate", 3.38, 3.38); b.box((X0, Y0, 97.4), (0.16, 0.16, 3.0), "gilt")
b.done(0.0)
dial, ink = glow("dial", srgb("#fff0cc"), 5.0), mat("ink", srgb("#14130f"), 0.6)
HOUR = math.radians(5 * 30 + 10); MIN = math.radians(20 * 6)                     # twenty past five: dark in London in winter
for n_, face in ((V(0, -1, 0), 0), (V(1, 0, 0), 1)):
    c = V(X0, Y0, 58.2) + n_ * (S / 2 + 1.02); r_ = (math.pi / 2, 0, 0) if not face else (0, math.pi / 2, 0); al = V(1, 0, 0) if not face else V(0, 1, 0)
    cyl(3.45, 0.1, c, dial, verts=64, rot=r_); g = Build("hands", {"ink": ink})
    def bar(t, r0, r1, w):
        d = al * math.sin(t) + V(0, 0, math.cos(t)); p = al * math.cos(t) - V(0, 0, math.sin(t)); q = c + n_ * 0.08; g._add([q + d * r + p * (w / 2 * s) for r, s in ((r0, -1), (r0, 1), (r1, 1), (r1, -1))], [(0, 1, 2, 3)], "ink")
    for k in range(12): bar(k * math.pi / 6, 2.35, 3.05, 0.26)
    for k in range(60): bar(k * math.pi / 30, 3.16, 3.3, 0.09)
    bar(HOUR, -0.5, 2.0, 0.34); bar(MIN, -0.6, 3.0, 0.22); g.done()

# ---------------------------------------------------------------- the river, the far bank, the light that is left
bpy.ops.mesh.primitive_plane_add(size=6000, location=(0, -2996, 0)); w = bpy.context.object; w.data.materials.append(harbour_water(srgb("#141d24"), total, a.seconds, 0.09))
far = Build("far", {"dark": mat("dark", srgb("#171a20"), 0.95), "dim": M["dim"]})
for i in range(120):                                  # roofs of the city beyond
    x = rnd.uniform(-420, 640); y = rnd.uniform(110, 420); h = rnd.uniform(14, 27); far.box((x, y, h / 2), (rnd.uniform(16, 46), 20, h), "dark")
    for _ in range(3):
        if rnd.random() < 0.5: far.box((x + rnd.uniform(-9, 9), y - 10.1, rnd.uniform(5, h - 3)), (1.1, 0.1, 1.6), "dim")
far.box((250, 120, 2), (900, 260, 4), "dark"); far.box((-330, 120, 2), (400, 260, 4), "dark"); far.done()
sky(scene, srgb("#c98a5c"), srgb("#1f3350"), 0.42)
r = next(n for n in scene.world.node_tree.nodes if n.type == "VALTORGB").color_ramp; r.elements[1].position = 0.42; m_ = r.elements.new(0.13); m_.color = (*srgb("#6d6470"), 1)
sun((0.35, 0.75, -0.42), 0.55, (0.62, 0.74, 1.0), 12)
for x in (-95, -40, 0, 45, 97, 131):                    # lamps on the ground light the stone from below
    bpy.ops.object.light_add(type="AREA", location=(x, -13, 5)); l = bpy.context.object; l.data.shape = "RECTANGLE"; l.data.size, l.data.size_y = 30, 2; l.data.energy, l.data.color = 9000 if x < 130 else 16000, (1.0, 0.72, 0.42); l.rotation_euler = (math.radians(112), 0, 0)
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop); cam.data.clip_end = 9000
cine = cinematic(scene, spec, fog=srgb("#4a4a57"), near=140, far=900, density=0.42, bloom=0.4, threshold=1.2, saturation=0.92, look="AgX - Medium High Contrast")
render(scene, a, frames, exposure=0.7, raytracing=True)
