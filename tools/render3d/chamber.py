"""The chamber in Blender: the United States Senate in session, about 1860 to 1949, by daylight from the glass ceiling; a
senator on his feet, the others listening or writing, the presiding officer above the clerks, visitors in the gallery.

    blender -b --factory-startup --python tools/render3d/chamber.py -- --spec spec.json --out dir --seconds 15 [--still 0.8]
spec.json: { "view": see VIEWS }

The room follows photographs in the U.S. Senate Collection: the chamber by H. C. White Co., 1901 (38.00711.001), by John F.
Jarvis, about 1880 (38.00130.001) and by Bell and Brothers (38.01104.001): four curved rows of small desks, a long curved clerks'
desk below the presiding officer's, an arched niche behind, paired pilasters and dark doors, a gallery on all four sides with the
press's stepped desks over the rostrum, busts in niches, a ceiling of glass in an iron grid. The photographs are of an empty
room, and in black and white: the people and the colours are ours. x runs across, +y is the rostrum's end, z is up."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, box, cyl, camera_move, render, cinematic
from kit import Build, copy, hide, plaster, sun
from indoors import mesh, lathe, limb, panel, picture, printed, hexes, carpet, damask, handwriting, desk_chair, bust, sitter, speaker, head_of, lighter, hatted, one, place

a, spec = args()
scene = reset()
view = spec.get("view") or "wide"
total = max(1, round(a.seconds * a.fps))
rnd = random.Random(12)
WX, YN, YS = 12.9, 5.0, -11.2          # the floor: half its width, the rostrum's wall, the wall opposite
GZ, GD, H = 4.15, 4.6, 10.9            # the gallery's parapet, how far the gallery goes back, the ceiling
C = Vector((0, 2.4, 0))                # what the desks curve round

M = {
    "cream": plaster("cream", srgb("#d8cdb2"), 0.12, 0.55), "marble": plaster("marble", srgb("#d9d0bd"), 0.16, 0.3), "gilt": mat("gilt", srgb("#a8833f"), 0.38, 0.8),
    "dark": wood("dark", srgb("#4a2414"), srgb("#24100a"), scale=(4.0, 4.0, 0.8)), "desk": wood("desk", srgb("#5e2c17"), srgb("#2f140a"), scale=(1.0, 14.0, 5.0)),
    "seat": mat("seat", srgb("#4a1712"), 0.5), "bench": mat("bench", srgb("#5a3a26"), 0.55), "brass": mat("brass", srgb("#b08d4a"), 0.25, 1.0), "iron": mat("beam", srgb("#8a7750"), 0.5, 0.3),
    "plaster": mat("bust", srgb("#d6cfc0"), 0.7), "step": mat("step", srgb("#5b2a22"), 0.95), "ink": mat("ink", srgb("#0b0b10"), 0.05), "pane": mat("pane", srgb("#1b1712"), 0.15),
}
damask_m = printed("damask", picture("damask", damask("#8b8259", "#a39768")), 0.8, repeat=(0.46, 0.7))

# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the default (tools/render3d/clips.mjs lists them).
V = lambda *p: Vector(p)
VIEWS = {
    "wide": (([V(9.4, -13.0, 6.7), V(-0.8, 2.4, 6.0)], [V(7.6, -11.6, 6.2), V(-0.6, 2.0, 2.3)]), 46, 5.6),                 # from the gallery: the glass ceiling, then down to the floor
    "rostrum": (([V(3.1, -5.6, 2.15), V(-0.1, 3.4, 1.85)], [V(2.3, -4.3, 1.95), V(-0.05, 3.5, 1.9)]), 28, 5.6),              # from a seat, at the presiding officer
    "speaker": (([V(1.75, 4.25, 3.0), V(-1.2, -6.0, 1.7)], [V(1.35, 3.95, 2.75), V(-1.2, -6.0, 1.7)]), 42, 5.6),              # from behind the presiding officer, at the house
    "members": (([V(-3.0, 0.2, 1.75), V(3.4, -3.6, 1.15)], [V(-1.7, -0.5, 1.62), V(3.6, -3.7, 1.2)]), 32, 4.0),               # along the rows of faces
    "high": (([V(1.2, -13.4, 9.6), V(0, -0.6, 0.6)], [V(0.6, -12.0, 8.9), V(0, -0.4, 0.6)]), 42, 8),                       # from the back of the gallery, the whole floor
}
path, lens, stop = VIEWS.get(view, VIEWS["wide"])


def near(p):
    """How close the camera comes to a point."""
    p = Vector(p); return min((p - path[0][0].lerp(path[1][0], k / 12)).length for k in range(13))


# ---------------------------------------------------------------- the floor and its carpet, the low tiers the desks stand on
rug = printed("carpet", picture("carpet", carpet("#6a2a22", "#3a2422", "#a58a5c", "#7c4a30")), 0.95, bump=0.4, repeat=(5.2, 4.1))
panel("floor", (-WX, YS, 0), (2 * WX, 0, 0), (0, YN - YS, 0), rug, metres=True)
ROWS = [(5.1, 14, 0.0), (6.75, 20, 0.12), (8.4, 24, 0.24), (10.05, 30, 0.36)]                       # radius, desks, height


def tier(r0, r1, z0, z1, m, half=math.pi / 2 + 0.12, n=96):
    """A curved step between two radii, up from z0 to z1, open to the rostrum."""
    v = [(C.x + r * math.sin(-half + 2 * half * i / n), C.y - r * math.cos(-half + 2 * half * i / n), z) for r, z in ((r0, z0), (r0, z1), (r1, z1), (r1, z0)) for i in range(n + 1)]
    f = [(k * (n + 1) + i, k * (n + 1) + i + 1, (k + 1) * (n + 1) + i + 1, (k + 1) * (n + 1) + i) for k in range(3) for i in range(n)]
    o = mesh("tier", v, f, m, smooth=False); uv = o.data.uv_layers.new(name="UVMap")
    for p in o.data.polygons:
        for li, vi in zip(p.loop_indices, p.vertices): i = vi % (n + 1); uv.data[li].uv = (v[vi][0] + 20, v[vi][1] + 20) if n <= p.index < 2 * n else (2 * half * i / n * r0, v[vi][2])
    return o


for k, (r, n, z) in enumerate(ROWS):
    if z: tier(r - 0.95, 12.75 if k == 3 else ROWS[k + 1][0] - 0.94, -0.02, z, rug)

# ---------------------------------------------------------------- the walls, and the gallery behind and above them
# Each wall by its middle, its direction (left to right seen from the room) and which way is into the room.
WALLS = {"n": (Vector((0, YN, 0)), Vector((1, 0, 0)), Vector((0, -1, 0)), WX), "s": (Vector((0, YS, 0)), Vector((-1, 0, 0)), Vector((0, 1, 0)), WX),
         "e": (Vector((WX, (YN + YS) / 2, 0)), Vector((0, -1, 0)), Vector((-1, 0, 0)), (YN - YS) / 2), "w": (Vector((-WX, (YN + YS) / 2, 0)), Vector((0, 1, 0)), Vector((1, 0, 0)), (YN - YS) / 2)}
shell = Build("shell", {k: M[k] for k in ("cream", "marble", "gilt", "dark", "bench", "step", "brass", "pane")})


def part(w, u, out, z, size, m):
    """A box on a wall: u along it, out from it into the room, its height; size = (along, out, up)."""
    o, al, inn, _ = WALLS[w]; shell.box(o + al * u + inn * out + Vector((0, 0, z)), size, m, rot=math.atan2(al.y, al.x))


def door(w, u, out=0.0, z=0.0, h=2.7, wd=1.35):
    part(w, u, out + 0.05, z + h / 2, (wd + 0.36, 0.12, h + 0.36), "marble"); part(w, u, out + 0.1, z + h / 2 - 0.02, (wd, 0.08, h), "dark")
    for s in (-1, 1):
        part(w, u + s * wd / 4, out + 0.145, z + h * 0.29, (wd / 2 - 0.16, 0.02, h * 0.4), "dark"); part(w, u + s * wd / 4, out + 0.143, z + h * 0.72, (wd / 2 - 0.2, 0.012, h * 0.36), "pane")
    part(w, u + 0.07, out + 0.17, z + 1.05, (0.03, 0.05, 0.12), "brass")


niche, busts = plaster("niche", srgb("#7d7052"), 0.2), [lighter(q, 0.25) for q in bust(M["plaster"], 1)]; hide(busts)
seats = []                                                                                            # where visitors can sit: place, turn, row, wall
BENCH = [(0.75 + 0.92 * k, 0.4 * k) for k in range(4)]                                                  # how far back a row is, and how high
for w, (o, al, inn, half) in WALLS.items():
    ang = math.atan2(al.y, al.x)
    part(w, 0, -0.1, GZ / 2, (2 * half + 0.4, 0.2, GZ), "marble"); part(w, 0, 0.05, 0.22, (2 * half, 0.1, 0.44), "marble"); part(w, 0, 0.075, 0.46, (2 * half, 0.15, 0.06), "marble")
    for z, out, t, m in ((3.3, 0.1, 0.14, "marble"), (3.42, 0.14, 0.05, "gilt"), (3.56, 0.12, 0.24, "cream"), (3.72, 0.24, 0.08, "marble"), (3.8, 0.32, 0.08, "marble"), (4.02, 0.06, 0.4, "marble"), (4.25, 0.14, 0.09, "marble")): part(w, 0, out / 2, z, (2 * half, out, t), m)
    n = 7 if w in "ns" else 5; bay = 2 * half / n                                                        # bays: paired pilasters between a panel or a door
    for k in range(n + 1):
        for s in (-1, 1):
            u = -half + bay * k + 0.2 * s
            if abs(u) > half or (w == "n" and abs(u) < 2.0): continue
            part(w, u, 0.06, 1.84, (0.27, 0.12, 2.72), "marble"); part(w, u, 0.08, 0.58, (0.33, 0.17, 0.18), "marble"); part(w, u, 0.09, 3.12, (0.34, 0.19, 0.22), "gilt")
            for q in (-0.07, 0, 0.07): part(w, u + q, 0.122, 1.86, (0.03, 0.012, 2.3), "cream")
    for k in range(n):
        u = -half + bay * (k + 0.5)
        if w == "n" and k == n // 2: continue                                                            # the rostrum
        if (w in "ns" and k in (1, n - 2)) or (w in "ew" and k == 2): door(w, u)
        else:
            pw, ph = bay - 1.35, 1.75
            c = o + al * (u - pw / 2) + inn * 0.02 + Vector((0, 0, 1.92 - ph / 2)); panel("inset", c, al * pw, (0, 0, ph), damask_m, metres=True)
            for s in (-1, 1): part(w, u + s * (pw / 2 + 0.05), 0.04, 1.92, (0.1, 0.08, ph + 0.2), "marble"); part(w, u, 0.04, 1.92 + s * (ph / 2 + 0.05), (pw + 0.2, 0.08, 0.1), "marble"); part(w, u + s * pw / 2, 0.05, 1.92, (0.025, 0.06, ph), "gilt"); part(w, u, 0.05, 1.92 + s * ph / 2, (pw, 0.06, 0.025), "gilt")
    # the gallery: rows of benches with stairs between them, and the wall behind, with doors and busts in niches
    stairs = [-half + 2 * half * q for q in ((0.14, 0.38, 0.62, 0.86) if w in "ns" else (0.2, 0.5, 0.8))]
    for k, (d, up) in enumerate(BENCH):
        ln = 2 * (half + d); part(w, 0, -d, (GZ - 0.6 + up) / 2 + 0.25, (ln, 0.92, GZ - 0.5 + up - 0.0), "step"); z = GZ - 0.0 + up - 0.0 - 0.0
        cuts = [-ln / 2, *stairs, ln / 2]
        for u0, u1 in zip(cuts, cuts[1:]):
            m0, m1 = u0 + 0.5, u1 - 0.5
            if w == "n" and m0 < 2.1 and m1 > -2.1: m0, m1 = (m0, -2.1) if u0 < 0 and k < 3 and abs(m0) > 2.2 else (m0, m1)
            if m1 - m0 < 0.6: continue
            top = GZ + up; part(w, (m0 + m1) / 2, -d - 0.05, top + 0.18, (m1 - m0, 0.42, 0.06), "bench"); part(w, (m0 + m1) / 2, -d - 0.3, top + 0.42, (m1 - m0, 0.05, 0.5), "bench"); part(w, (m0 + m1) / 2, -d - 0.24, top - 0.0, (m1 - m0, 0.05, 0.34), "bench")
            x = m0 + 0.35
            while x < m1 - 0.3: seats.append((o + al * x + inn * (-d - 0.03) + Vector((0, 0, top - 0.26)), math.atan2(inn.x, -inn.y), k, w)); x += 0.62
    b = -GD; part(w, 0, b - 0.1, (GZ + H) / 2, (2 * (half + GD) + 0.4, 0.2, H - GZ + 0.4), "cream"); part(w, 0, b + 0.05, H - 0.9, (2 * (half + GD), 0.12, 0.1), "gilt")
    for z, out in ((H - 0.7, 0.16), (H - 0.5, 0.3), (H - 0.3, 0.5), (H - 0.1, 0.7)): part(w, 0, b + out / 2, z, (2 * (half + GD), out, 0.2), "cream")
    un = 9 if w in "ns" else 6; ub = 2 * (half + GD) / un; zz = GZ + 1.62
    for k in range(un):
        u = -(half + GD) + ub * (k + 0.5)
        for s in (-1, 1): part(w, u + s * (ub / 2 - 0.16), b + 0.04, zz + 1.45, (0.24, 0.1, 3.1), "marble")
        if k % 2 == 0:                                                                                    # a niche: a dark arch, its frame, a bust on a bracket
            x0 = o + al * u + inn * (b + 0.012); arch = [(-0.42, 0.0), (0.42, 0.0)] + [(0.42 * math.cos(t), 1.15 + 0.42 * math.sin(t)) for t in [math.pi * q / 14 for q in range(15)]]
            mesh("niche", [x0 + al * x + Vector((0, 0, zz + 0.45 + z)) for x, z in arch], [tuple(range(len(arch)))], niche, smooth=False)
            limb([(*(x0 + al * x + inn * 0.02 + Vector((0, 0, zz + 0.45 + z))), 0.045) for x, z in [arch[1], *arch[2:], arch[0]]], M["marble"], 8)
            part(w, u, b + 0.16, zz + 0.42, (0.7, 0.34, 0.1), "marble")
            for q in copy(busts, x0 + inn * 0.16 + Vector((0, 0, zz + 0.47)), math.atan2(inn.x, -inn.y), 1.9): q.hide_render = q.hide_viewport = False
        else: door(w, u, b, zz - 0.1, 2.35, 1.2)
    for u in stairs:                                                                                       # the stairs' rails
        p = [o + al * u + inn * (-d) + Vector((0, 0, GZ + up + 0.75)) for d, up in BENCH]; limb([(*q, 0.022) for q in p], M["brass"], 8)
        for q in p: limb([(*q, 0.014), (*(q - Vector((0, 0, 0.8))), 0.014)], M["brass"], 6)

# ---------------------------------------------------------------- the rostrum: a pier with an arched niche, the dais, the presiding officer's desk, the clerks'
for s in (-1, 1):
    part("n", 1.42 * s, 0.25, 1.95, (0.95, 0.5, 3.9), "marble")
    for q in (-0.27, 0.27): part("n", 1.42 * s + q, 0.56, 1.95, (0.27, 0.13, 2.65), "marble"); part("n", 1.42 * s + q, 0.57, 3.28, (0.34, 0.18, 0.24), "gilt"); part("n", 1.42 * s + q, 0.57, 0.6, (0.34, 0.18, 0.2), "marble")
part("n", 0, 0.25, 3.68, (2.0, 0.5, 0.5), "marble")
curve = [(0.95 * math.cos(math.pi * q / 24), 2.36 + 0.95 * math.sin(math.pi * q / 24)) for q in range(25)]
mesh("spandrel", [(x, YN - 0.5, z) for x, z in curve] + [(x, YN - 0.5, 3.5) for x, _ in curve] + [(x, YN, z) for x, z in curve], [(q, q + 1, 26 + q, 25 + q) for q in range(24)] + [(q, q + 1, 51 + q, 50 + q) for q in range(24)], M["marble"], smooth=False)
for z, out, t, m in ((3.5, 0.62, 0.06, "gilt"), (3.75, 0.72, 0.1, "marble"), (3.86, 0.82, 0.1, "marble"), (4.15, 0.6, 0.55, "marble"), (4.47, 0.72, 0.1, "marble")): part("n", 0, out / 2, z, (3.9 if z > 3.6 else 3.7, out, t), m)
ny = YN - 0.02; arch = [(-0.95, 0.5), (0.95, 0.5)] + [(0.95 * math.cos(t), 2.36 + 0.95 * math.sin(t)) for t in [math.pi * q / 24 for q in range(25)]]
mesh("recess", [(-1, ny, 0.5), (1, ny, 0.5), (1, ny, 3.45), (-1, ny, 3.45)], [(0, 1, 2, 3)], mat("recess", srgb("#5a1f1c"), 0.9, 0.0, **{"Sheen Weight": 0.4}), smooth=False)      # a hanging in the arch
for k in range(17): limb([(-0.88 + 0.11 * k, ny - 0.03, 0.5, 0.05), (-0.88 + 0.11 * k, ny - 0.03, 3.45, 0.05)], bpy.data.materials["recess"], 10)
limb([(x, YN - 0.52, z, 0.07) for x, z in [arch[1], *arch[2:], arch[0]]], M["marble"], 10); limb([(x * 0.94, YN - 0.55, z, 0.022) for x, z in [arch[1], *arch[2:], arch[0]]], M["gilt"], 8)
for k, sz in enumerate((3.4, 3.0, 2.6, 2.2)):                                                                # the press's stepped desks, over the rostrum
    d = 0.2 + 0.85 * k; z = 4.45 + 0.5 * k; part("n", 0, -d, z - 0.35, (sz, 0.85, 1.1), "marble"); part("n", 0, -d + 0.44, z - 0.02, (sz - 0.5, 0.03, 0.26), "gilt"); part("n", 0, -d + 0.455, z - 0.02, (sz - 0.62, 0.02, 0.16), "cream"); part("n", 0, -d + 0.2, z + 0.22, (sz + 0.06, 0.5, 0.05), "marble")
shell.done(0.012)


def dais(rx, ry, z0, z1, m, n=56):
    """A step with a round front, against the rostrum's wall."""
    pts = [(rx, YN - 0.1)] + [(rx * math.cos(-math.pi * i / n), 3.0 + ry * math.sin(-math.pi * i / n)) for i in range(n + 1)] + [(-rx, YN - 0.1)]; k = len(pts)
    return mesh("dais", [(*p, z0) for p in pts] + [(*p, z1) for p in pts], [tuple(range(k, 2 * k))[::-1]] + [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)], m, smooth=False)


dais(4.6, 1.9, 0, 0.18, M["step"]); dais(4.2, 1.6, 0.18, 0.36, M["step"]); dais(1.75, 0.35, 0.36, 0.62, M["step"]); dais(1.55, 0.15, 0.62, 0.86, M["step"])


def bow(r, half, z0, z1, depth, m, cy, n=48):
    """A desk front that bows towards the room."""
    v = [(rr * math.sin(-half + 2 * half * i / n), cy - rr * math.cos(-half + 2 * half * i / n), z) for rr, z in ((r - depth, z0), (r, z0), (r, z1), (r - depth, z1)) for i in range(n + 1)]
    f = [((k % 4) * (n + 1) + i, (k % 4) * (n + 1) + i + 1, ((k + 1) % 4) * (n + 1) + i + 1, ((k + 1) % 4) * (n + 1) + i) for k in range(4) for i in range(n)] + [tuple(k * (n + 1) + e for k in range(4)) for e in (0, n)]
    o = mesh("bow", v, f, m, smooth=False); b = o.modifiers.new("bevel", "BEVEL"); b.width = 0.012; b.segments = 2; b.limit_method = "ANGLE"; return o


# the clerks' long desk, topped with marble, and the presiding officer's above it
CY = 9.0; bow(7.6, 0.3, 0.34, 1.12, 0.12, M["desk"], CY); bow(7.6, 0.31, 1.12, 1.17, 0.62, M["marble"], CY); bow(7.65, 0.302, 0.34, 0.5, 0.1, M["desk"], CY); bow(7.64, 0.302, 1.02, 1.12, 0.1, M["desk"], CY)
for k in range(15): t = -0.28 + 0.04 * k; box((0.2, 0.03, 0.4), Vector((7.61 * math.sin(t), CY - 7.61 * math.cos(t), 0.76)), M["desk"], 0.008, rotz=t)
for k in range(16): t = -0.3 + 0.04 * k; cyl(0.028, 0.56, (7.64 * math.sin(t), CY - 7.64 * math.cos(t), 0.76), M["desk"], verts=14)
PZ, PY = 0.86, 3.5
bow(3.2, 0.29, PZ, PZ + 0.86, 0.1, M["desk"], PY + 2.85); bow(3.22, 0.3, PZ + 0.86, PZ + 0.91, 0.62, M["desk"], PY + 2.85); bow(3.23, 0.292, PZ, PZ + 0.14, 0.08, M["desk"], PY + 2.85)
for k in range(5): t = -0.22 + 0.11 * k; box((0.26, 0.03, 0.5), Vector((3.21 * math.sin(t), PY + 2.85 - 3.21 * math.cos(t), PZ + 0.48)), M["desk"], 0.01, rotz=t)

# ---------------------------------------------------------------- the ceiling: glass in an iron grid, inside a deep border
BX, BY0, BY1 = WX + GD - 3.2, YS - GD + 3.0, YN + GD - 3.0
sky_m = mat("glass", srgb("#e8dcc0"), 0.4, 0.0, **{"Emission Color": (*srgb("#ffeccb"), 1), "Emission Strength": 2.2})
glass = panel("glass", (-BX, BY1, H - 0.02), (2 * BX, 0, 0), (0, BY0 - BY1, 0), sky_m); glass.visible_shadow = False
g = Build("grid", {"iron": M["iron"], "cream": M["cream"], "gilt": M["gilt"]}); nx, ny_ = 12, 8
for k in range(nx + 1): big = k % 3 == 0; g.box((-BX + 2 * BX * k / nx, (BY0 + BY1) / 2, H - 0.12 - 0.06 * big), (0.26 if big else 0.1, BY1 - BY0, 0.34 if big else 0.16), "cream" if big else "iron")
for k in range(ny_ + 1): big = k % 2 == 0; g.box((0, BY0 + (BY1 - BY0) * k / ny_, H - 0.12 - 0.06 * big), (2 * BX, 0.26 if big else 0.1, 0.34 if big else 0.16), "cream" if big else "iron")
for s in (-1, 1):
    g.box((s * (BX + 1.7), (YN + YS) / 2, H - 0.05), (3.4, YN - YS + 2 * GD, 0.12), "cream")
    for k in range(9): g.box((s * (BX + 1.6), BY0 + (BY1 - BY0) * k / 8, H - 0.2), (3.2, 0.2, 0.26), "cream")
for y, sgn in ((BY0, -1), (BY1, 1)):
    g.box((0, y + sgn * 1.6, H - 0.05), (2 * (WX + GD), 3.2, 0.12), "cream")
    for k in range(13): g.box((-BX + 2 * BX * k / 12, y + sgn * 1.5, H - 0.2), (0.2, 3.0, 0.26), "cream")
g.done(0.01)

# ---------------------------------------------------------------- the people: a few made once, then copied with other coats, heads and turns
skin = mat("skin", srgb("#c4987c"), 0.55, 0.0, **{"Subsurface Weight": 0.05}); trousers = mat("trousers", srgb("#26262a"), 0.8)
HAIR = {k: mat(k, srgb(c), 0.6) for k, c in (("grey", "#8f8a82"), ("white", "#c4beb2"), ("brown", "#2f1d12"), ("black", "#15110f"), ("sandy", "#6b4a2c"))}
COATS = [mat(f"coat{k}", srgb(c), 0.75, 0.0, **{"Sheen Weight": 0.12}) for k, c in enumerate(("#1d1e23", "#26221f", "#2c2d33", "#191a1c", "#33291f", "#3a3a3e"))]
GOWNS = [mat(f"gown{k}", srgb(c), 0.8) for k, c in enumerate(("#5e4a58", "#7a6a55", "#3e4d57", "#6b3a36", "#85806f", "#2d2a30"))]
bodies, heads = [], []
for pose in ("desk", "write", "back"):
    p = sitter(COATS[0], trousers, skin, HAIR["brown"], writing=pose == "write", back=pose == "back"); bpy.data.objects.remove(p["head"])
    bodies.append([lighter(p["body"], 0.16)] + ([lighter(p["arm"], 0.3)] if p["arm"] else []))
fine = {}                                                                                # the same heads with more points, for whoever is near the camera
for hair, beard, bald in (("grey", "full", False), ("white", "moustache", True), ("brown", "moustache", False), ("black", None, False), ("grey", None, False), ("sandy", "full", False), ("white", "full", True), ("grey", "moustache", False), ("brown", "full", True), ("black", "moustache", False)):
    p = head_of(skin, HAIR[hair], beard, True, bald); c = p.copy(); c.data = p.data.copy(); bpy.context.collection.objects.link(c); fine[len(heads)] = lighter(c, 0.3); heads.append(lighter(p, 0.085))
small_b, small_h = [], []
for b in (bodies[0][0], bodies[2][0]):
    c = b.copy(); c.data = b.data.copy(); bpy.context.collection.objects.link(c); small_b.append(lighter(c, 0.3))
for k in range(5):
    c = heads[k].copy(); c.data = heads[k].data.copy(); bpy.context.collection.objects.link(c); small_h.append(lighter(c, 0.35))
hats = []
for k, hue in enumerate(("#241f24", "#6a5a48", "#3b2b30")):
    c = small_h[3].copy(); c.data = c.data.copy(); bpy.context.collection.objects.link(c); hats.append(hatted(c, mat(f"straw{k}", srgb(hue), 0.8), mat(f"ribbon{k}", srgb(("#8a4a44", "#d8cfb8", "#b08a7a")[k]), 0.8)))
stock = [q for b in bodies for q in b] + heads + small_b + small_h + hats + list(fine.values()); hide(stock)
writing = []
moving = []                                                                                                    # heads that turn a little: object, its rest
NECK = {0: (-0.112, 1.158), 1: (-0.112, 1.158), 2: (0.028, 1.158)}                                              # where the neck is, by pose


def seat(at, rot, pose, head, coat, look=None, bow_=0.12, far=False, live=False):
    """Somebody on a chair at `at`, facing rot; look: a point the head turns to."""
    if near(Vector(at) + Vector((0, 0, 1.2))) < (3.4 if view == "rostrum" else 2.5): return
    if head in heads and near(at) < 6.5: head = fine[heads.index(head)]
    parts = [small_b[1 if pose == 2 else 0]] if far else bodies[pose]
    for q, src in zip(copy([parts[0]], at, rot, 1.0, coat), parts): q.hide_render = q.hide_viewport = False
    if len(parts) > 1: arm = copy([parts[1]], at, rot, 1.0, coat)[0]; arm.hide_render = arm.hide_viewport = False; writing.append((arm, rot))
    ny_, nz_ = NECK[pose]; h = bpy.data.objects.new("head", head.data); bpy.context.collection.objects.link(h); base = Vector(at) + Vector((-math.sin(rot) * ny_, math.cos(rot) * ny_, nz_)); h.location = base
    turn = 0.0
    if look is not None: d = Vector(look) - base; turn = (math.atan2(d.x, -d.y) - rot + math.pi) % (2 * math.pi) - math.pi; turn = max(-0.95, min(0.95, turn)); turn = turn if abs(turn) < 0.94 else turn * 0.5
    h.rotation_euler = (bow_, 0, rot + turn)
    if live: moving.append((h, bow_, rot + turn))
    return h


chair_s = [lighter(q, 0.5) for q in desk_chair(M["desk"], M["seat"])]; hide(chair_s)
# A senator's desk: a mahogany box on turned legs with a sloping lid, a brass rail, an inkwell; papers of three kinds
pages = [printed(f"written{k}", picture(f"hand{k}", handwriting(k + 1, w=240, h=330, lines=14)), 0.9) for k in range(3)]
d = Build("desk", {"wood": M["desk"], "brass": M["brass"], "ink": M["ink"]}); d.box((0, 0, 0.7), (0.8, 0.5, 0.15), "wood"); d.box((0, 0, 0.79), (0.84, 0.54, 0.025), "wood"); d.box((0, -0.235, 0.83), (0.84, 0.05, 0.07), "wood")
d.box((0, 0.255, 0.7), (0.7, 0.012, 0.09), "wood"); d.box((0, -0.255, 0.7), (0.7, 0.012, 0.09), "wood"); d.box((0.3, -0.19, 0.82), (0.05, 0.05, 0.04), "ink"); d.box((0, 0, 0.16), (0.72, 0.05, 0.04), "wood")
desk_o = [d.done(0.006)] + [lathe([(0.018, 0), (0.026, 0.04), (0.02, 0.1), (0.034, 0.3), (0.022, 0.38), (0.036, 0.5), (0.03, 0.63)], (x, y, 0), M["desk"], 12) for x in (-0.36, 0.36) for y in (-0.2, 0.2)]
desk_o = [one(desk_o, "senators_desk")]; hide(desk_o)
kinds = []
for k in range(3):
    g_ = [panel("p", Vector((x, y, 0.8045 + 0.002 * i)) - Vector((math.cos(r_), math.sin(r_), 0)) * 0.1 - Vector((-math.sin(r_), math.cos(r_), 0)) * 0.14, Vector((math.cos(r_), math.sin(r_), 0)) * 0.2, Vector((-math.sin(r_), math.cos(r_), 0)) * 0.28, pages[(k + i) % 3], curl=0.006, n=4) for i, (x, y, r_) in enumerate(((-0.05 + 0.1 * k, 0.03, 3.1 + 0.2 * k), (0.2 - 0.2 * k, 0.05, 3.4), (-0.24 + 0.06 * k, 0.02, 2.8))[: 3 - (k == 1)])]
    if k != 1: s_ = Build("books", {"a": mat("cloth", srgb("#5b3a20"), 0.6), "b": mat("leaf", srgb("#c9ba95"), 0.9)}); [s_.box((-0.3 + 0.012 * q + 0.004 * (h_ == 0), -0.05, 0.825 + 0.041 * q + h_), (0.165 if h_ else 0.158, 0.22, 0.006 if h_ else 0.03), "a" if h_ else "b", rot=0.12 * q) for q in range(1 + k // 2) for h_ in (0, 0.017, -0.017)]; g_.append(s_.done(0.002))
    kinds.append([one(g_, f"papers{k}")])
hide([q for k in kinds for q in k])

def show(objs):
    for q in objs: q.hide_render = q.hide_viewport = False


UP = (1, 13 if view == "rostrum" else 7)                                                                                                    # who is on his feet: the row, the desk
R1, N1, Z1 = ROWS[UP[0]]; angle = lambda n, i: -math.pi / 2 + 0.05 + (math.pi - 0.1) * i / (n - 1)
def spot(r, t, z): return Vector((C.x + r * math.sin(t), C.y - r * math.cos(t), z))
FLOOR = spot(R1, -angle(N1, UP[1]), Z1); VOICE = FLOOR + Vector((0, 0, 1.55))
CHAIR = Vector((0, PY + 0.62, PZ))
for row, (r, n, z) in enumerate(ROWS):
    for i in range(n):
        t = -angle(n, i); at = spot(r, t, z); face = t + math.pi; dsk = spot(r - 0.62, t, z)
        show(copy(desk_o, dsk, face)); show(copy(kinds[rnd.randrange(3)], dsk, face + rnd.uniform(-0.05, 0.05)))
        up = (row, i) == UP; push = spot(r + (0.75 if up else 0.03), t + (0.05 if up else 0), z); show(copy(chair_s, push, face + (0.5 if up else rnd.uniform(-0.12, 0.12))))
        if up or rnd.random() < (0.05 if row < 2 else 0.12): continue
        pose = rnd.choices((0, 1, 2), (3, 2, 4))[0]; what = rnd.random(); look = None if pose == 1 else VOICE if what < 0.66 else CHAIR + Vector((0, 0, 1.3)) if what < 0.85 else at + Vector((rnd.uniform(-3, 3), 3, 1.2))
        seat(at, face + rnd.uniform(-0.12, 0.12), pose, rnd.choice(heads), rnd.choice(COATS), look, 0.32 if pose == 1 else rnd.uniform(0.0, 0.12), live=rnd.random() < 0.5)

# The one on his feet
sp = speaker(COATS[3], trousers, skin, HAIR["black"], "moustache"); t = -angle(N1, UP[1]); at = spot(R1 - 0.02, t, Z1); face = t + math.pi
for k in ("body", "head", "arm"): lighter(sp[k], 0.5 if k != "head" else 0.25)
bpy.ops.object.empty_add(location=at); stand = bpy.context.object; stand.rotation_euler = (0, 0, face)
sp["head"].location.z -= 0.034
for q in sp.values(): q.parent = stand
rest, h0 = sp["arm"].rotation_euler.copy(), sp["head"].rotation_euler.copy()
for f in range(1, total + 1, 3):                                                                                # speaking: the arm beats the time, the body goes a little with it
    s = f / a.fps; beat = 0.5 + 0.5 * math.sin(s * 2.3) * math.sin(s * 0.9 + 0.6)
    sp["arm"].rotation_euler = (rest.x - 0.42 * beat + 0.06 * math.sin(s * 5.1), 0.1 * beat, rest.z - 0.25 + 0.4 * math.sin(s * 0.8)); sp["arm"].keyframe_insert("rotation_euler", frame=f)
    sp["head"].rotation_euler = (h0.x + 0.05 * math.sin(s * 2.3), 0, 0.3 * math.sin(s * 0.55)); sp["head"].keyframe_insert("rotation_euler", frame=f)
    stand.rotation_euler = (0, 0, face + 0.07 * math.sin(s * 0.55)); stand.keyframe_insert("rotation_euler", frame=f)

# The presiding officer in a high-backed chair, clerks at the long desk, shorthand writers at two tables below
seat(CHAIR, 0.0, 0, heads[1], COATS[3], VOICE, 0.06, live=True)
hb = Build("high", {"wood": M["desk"], "seat": M["seat"]}); hb.box((0, 0.3, 0.95), (0.66, 0.08, 1.1), "wood"); hb.box((0, 0.255, 0.98), (0.52, 0.03, 0.85), "seat"); hb.roof(-0.36, 0.36, 0.25, 0.35, 1.5, 0.14, "wood", 0.22, 0.02); hb.box((0, 0.05, 0.4), (0.62, 0.56, 0.12), "seat"); hb.box((0, 0.05, 0.18), (0.6, 0.54, 0.32), "wood")
for s in (-1, 1): hb.box((0.33 * s, 0.05, 0.66), (0.07, 0.56, 0.06), "wood")
place([hb.done(0.015)], CHAIR)
lathe([(0.02, 0), (0.024, 0.006), (0.022, 0.05), (0.024, 0.056), (0.02, 0.06)], (0.34, PY - 0.2, PZ + 0.91), M["desk"], 16); limb([(0.34, PY - 0.2, PZ + 0.94, 0.008), (0.5, PY - 0.12, PZ + 0.925, 0.009)], M["desk"], 8)      # a gavel
for k, x in enumerate((-1.5, -0.5, 0.55, 1.6)):
    p = Vector((x, CY - 7.6 * math.cos(math.asin(x / 7.6)) + 0.72, 0.36)); show(copy(chair_s, p, 0.13 * x / 1.5)); seat(p, 0.0, (1, 0, 1, 2)[k], heads[(2, 4, 3, 5)[k]], COATS[k], None if k in (0, 2) else VOICE, 0.3 if k in (0, 2) else 0.05, live=True)
    show(copy(kinds[k % 3], (x, CY - 7.6 * math.cos(math.asin(x / 7.6)) + 0.28, 0.37)))
for s in (-1, 1):
    tb = Build("table", {"wood": M["desk"]}); tb.box((0, 0, 0.77), (1.7, 0.62, 0.05), "wood"); tb.box((0, 0, 0.7), (1.6, 0.52, 0.1), "wood"); [tb.box((0.74 * e, 0.22 * q, 0.35), (0.06, 0.06, 0.7), "wood") for e in (-1, 1) for q in (-1, 1)]
    place([tb.done(0.006)], (1.25 * s, 0.02, 0), 0.1 * s)
    for e in (-0.42, 0.42): p = Vector((1.25 * s + e, -0.62, 0)); show(copy(chair_s, p, math.pi)); seat(p, math.pi, 1, heads[(2 + int(e > 0) + s) % 8], COATS[(2 + s) % 6], None, 0.34, live=e > 0); show(copy(kinds[1 + s], (1.25 * s + e, -0.02, 0.003), math.pi))

# The gallery: men and women, thicker over the doors, none where the camera stands
for at, rot, k, w in seats:
    if (w == "n" and abs(at.x) < 2.3) or rnd.random() > (0.62, 0.55, 0.4, 0.25)[k]: continue
    if view in ("wide", "high") and w == "s" and (k > 0 or (view == "high" and abs(at.x) < 3)): continue
    lady = rnd.random() < 0.42; seat(at, rot + rnd.uniform(-0.2, 0.2), rnd.choice((0, 2, 2)), rnd.choice(hats if lady else small_h), rnd.choice(GOWNS if lady else COATS), VOICE if rnd.random() < 0.8 else None, rnd.uniform(0.08, 0.3), far=True, live=w == "s" and view == "wide" and rnd.random() < 0.4)
for k, (x, d, z) in enumerate(((-1.0, 0.75, 4.35), (0.1, 0.75, 4.35), (0.95, 0.75, 4.35), (-0.6, 1.6, 4.85), (0.55, 1.6, 4.85), (0.0, 2.45, 5.35))):                    # the press
    seat((x, YN + d + 0.1, z - 0.18), 0.0, (0, 1)[k % 2], small_h[k % 5], COATS[k % 6], VOICE, 0.2, far=True, live=True)

for k, (o, r_) in enumerate(writing):                                                                             # pens go along their lines
    p1 = rnd.uniform(0, 6)
    for f in range(1, total + 1, 3): s = f / a.fps + p1; line = s * 0.17 % 1.0; u = line / 0.86 if line < 0.86 else 1 - (line - 0.86) / 0.14; o.rotation_euler = (0.004 * math.sin(s * 9), 0, r_ - 0.1 + 0.12 * u + 0.005 * math.sin(s * 11)); o.keyframe_insert("rotation_euler", frame=f)
for k, (h, b_, r_) in enumerate(moving):                                                                          # nobody is quite still
    p1, p2 = rnd.uniform(0, 6), rnd.uniform(0, 6); v = rnd.uniform(0.4, 0.9)
    for f in range(1, total + 1, 8): s = f / a.fps; h.rotation_euler = (b_ + 0.03 * math.sin(s * v * 1.3 + p1), 0.015 * math.sin(s * v + p2), r_ + 0.11 * math.sin(s * v + p1)); h.keyframe_insert("rotation_euler", frame=f)

# ---------------------------------------------------------------- light: day through the glass, stronger from one side
bpy.ops.object.light_add(type="AREA", location=(0, (BY0 + BY1) / 2, H - 0.6)); top = bpy.context.object; top.data.shape = "RECTANGLE"; top.data.size, top.data.size_y = 2 * BX * 0.9, (BY1 - BY0) * 0.9; top.data.energy, top.data.color = 2100, (1.0, 0.95, 0.86)
sun((0.62, 0.42, -0.72), 4.2, (1.0, 0.86, 0.66), 2.0)
bpy.ops.object.light_add(type="AREA", location=(0, -3, 0.5)); lift = bpy.context.object; lift.data.size, lift.data.energy, lift.data.color, lift.rotation_euler = 14, 220, (1.0, 0.8, 0.62), (math.pi, 0, 0); lift.data.use_shadow = False      # the floor gives some back
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True; world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#8f8268"), 1); world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.3

cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cine = cinematic(scene, spec, fog=srgb("#cbbd9f"), near=11, far=52, density=0.24, bloom=0.3, threshold=1.3, saturation=0.84, look="AgX - High Contrast")
render(scene, a, frames, exposure=0.3)
