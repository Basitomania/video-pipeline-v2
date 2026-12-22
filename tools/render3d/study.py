"""The study in Blender: a desk by lamplight in a book-lined room with a fire, at night; optionally two people at it, one
writing; optionally a real page lying on it.

    blender -b --factory-startup --python tools/render3d/study.py -- \
        --spec spec.json --out out/dir --seconds 9.0 [--fps 30] [--still 0.8]

spec.json: { "people": true, "shot": "wide" | "page", "paper": "/abs/path/page.jpg", "room": "study" | "hotel", "view": see VIEWS }
Writes out/dir/frame_0001.png ... (or out/dir/still.png with --still, the fraction of the move to show).

The room follows photographs of the time (named in indoors.py): shoulder-high bookcases with busts on them, a mantelpiece with
a clock under a big picture, a patterned carpet, a desk deep in papers. x runs along the desk, y across it, z up."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, finish, box, cyl, sphere, camera_move, render, cinematic
from kit import Build, plaster
from indoors import (mesh, lathe, limb, panel, picture, printed, hexes, carpet, damask, landscape, handwriting, bookcase, framed, curtain, armchair,
                     desk_chair, bust, sitter, place, fire, write, listen)

a, spec = args()
scene = reset()
hotel = spec.get("room") == "hotel"          # the same desk in a hotel's sitting room: red paper over a pale dado, no books
close = spec.get("shot") == "page"
view = spec.get("view") or "wide"
total = max(1, round(a.seconds * a.fps))
rnd = random.Random(5)
X0, X1, Y0, Y1, H = -3.7, 7.4, -3.7, 3.5, 3.7   # the walls and the ceiling

M = {
    "desk": wood("desk", srgb("#5e3219"), srgb("#2e160a"), scale=(1.0, 14.0, 5.0)),
    "dark": wood("dark", srgb("#44281a"), srgb("#22120a"), scale=(4.0, 4.0, 0.8)),
    "floor": wood("floor", srgb("#4a3120"), srgb("#291a10")),
    "panel": mat("panel", srgb("#a89a80"), 0.55) if hotel else wood("panel", srgb("#4a2f1e"), srgb("#2a180e"), scale=(5.0, 5.0, 0.7)),
    "ceiling": plaster("ceiling", srgb("#9b8f78"), 0.12),
    "top": mat("top", srgb("#4a2023") if hotel else srgb("#24402f"), 0.5),
    "gilt": mat("gilt", srgb("#a07a38"), 0.38, 0.85),
    "brass": mat("brass", srgb("#b08d4a"), 0.22, 1.0),
    "marble": plaster("marble", srgb("#cfc6b4") if hotel else srgb("#4a4640"), 0.35, 0.25),
    "soot": mat("soot", srgb("#14100d"), 0.95),
    "leather": mat("leather", srgb("#5a2a1a"), 0.42),
    "seat": mat("seat", srgb("#3a2016"), 0.5),
    "ink": mat("ink", srgb("#0b0b10"), 0.05),
    "crystal": mat("crystal", srgb("#c8d2d0"), 0.05, 0.0, **{"Transmission Weight": 0.6}),
    "plaster": mat("bust", srgb("#cbc2b0"), 0.75),
    "velvet": mat("velvet", srgb("#6e1f24") if hotel else srgb("#4c1d1b"), 0.85, 0.0, **{"Sheen Weight": 0.5}),
}

# ---------------------------------------------------------------- the room
box((X1 - X0, Y1 - Y0, 0.04), Vector(((X0 + X1) / 2, (Y0 + Y1) / 2, -0.02)), M["floor"], 0)
paper_w = printed("wallpaper", picture("damask", damask("#4a1a1e", "#6a2a2c") if hotel else damask("#2b3527", "#3d4a34")), 0.8, repeat=(0.44, 0.66))
panel("north", (X0, Y1, 0), (X1 - X0, 0, 0), (0, 0, H), paper_w, metres=True); panel("west", (X0, Y0, 0), (0, Y1 - Y0, 0), (0, 0, H), paper_w, metres=True)
panel("south", (X1, Y0, 0), (X0 - X1, 0, 0), (0, 0, H), paper_w, metres=True); panel("east", (X1, Y1, 0), (0, Y0 - Y1, 0), (0, 0, H), paper_w, metres=True)
if view != "high": box((X1 - X0, Y1 - Y0, 0.04), Vector(((X0 + X1) / 2, (Y0 + Y1) / 2, H + 0.02)), M["ceiling"], 0)   # the camera above looks through it
trim = Build("trim", {"wood": M["panel"], "ceil": M["ceiling"], "gilt": M["gilt"]}); DADO = 0.95
def along(wall, a0, a1, z, out, t, m):
    """A moulding on a wall from a0 to a1, at height z, standing out by `out`, t high."""
    if wall == "n": trim.box(((a0 + a1) / 2, Y1 - out / 2, z), (a1 - a0, out, t), m)
    else: trim.box((X0 + out / 2, (a0 + a1) / 2, z), (out, a1 - a0, t), m)
for wall, a0, a1 in (("n", X0, X1), ("w", Y0, Y1)):
    along(wall, a0, a1, DADO / 2, 0.02, DADO, "wood"); along(wall, a0, a1, 0.1, 0.05, 0.2, "wood"); along(wall, a0, a1, DADO, 0.06, 0.06, "wood")
    along(wall, a0, a1, H - 0.52, 0.04, 0.05, "gilt")
    for k, (out, t) in enumerate(((0.06, 0.1), (0.12, 0.08), (0.2, 0.08), (0.27, 0.05))): along(wall, a0, a1, H - 0.26 + 0.075 * k, out, t, "ceil")
    n = round((a1 - a0) / 0.72)
    for k in range(n):                                                                             # raised panels below the rail
        c = a0 + (a1 - a0) * (k + 0.5) / n; along(wall, c - 0.27, c + 0.27, 0.56, 0.036, 0.54, "wood"); along(wall, c - 0.22, c + 0.22, 0.56, 0.048, 0.44, "wood")
trim.done(0.006)

# The carpet, with its fringe
panel("carpet", (-2.9, -2.35, 0.012), (5.9, 0, 0), (0, 4.7, 0), printed("carpet", picture("carpet", carpet("#4c2226", "#2a2b33", "#b9a884", "#6d4a35") if hotel else carpet()), 0.95, bump=0.5, **{"Sheen Weight": 0.3}))
fringe = Build("fringe", {"f": mat("fringe", srgb("#b3a279"), 0.95)})
for x in (-2.93, 3.03):
    for k in range(235): fringe.box((x, -2.34 + k * 0.02, 0.008), (0.07, 0.009, 0.005), "f", rot=rnd.uniform(-0.25, 0.25))
fringe.done()

# ---------------------------------------------------------------- the fireplace, on the wall behind the desk
FY = 0.6                                                                                             # to one side, so that it burns between the two at the desk
fp = Build("mantel", {"stone": M["marble"], "wood": M["panel"], "soot": M["soot"]}); bx = X0 + 0.42   # the face of the chimney breast
for s in (-1, 1): fp.box((X0 + 0.2, FY + 0.83 * s, H / 2), (0.4, 0.62, H), "wood"); fp.box((bx + 0.03, FY + 0.72 * s, 0.56), (0.14, 0.26, 1.12), "stone"); fp.box((bx + 0.05, FY + 0.72 * s, 0.09), (0.2, 0.32, 0.18), "stone"); fp.box((bx + 0.06, FY + 0.72 * s, 1.02), (0.2, 0.31, 0.07), "stone")
fp.box((X0 + 0.2, FY, H / 2 + 0.47), (0.4, 1.05, H - 0.94), "wood"); fp.box((bx + 0.03, FY, 1.03), (0.13, 1.2, 0.18), "stone"); fp.box((bx + 0.09, FY, 1.18), (0.34, 2.0, 0.07), "stone"); fp.box((bx + 0.06, FY, 1.125), (0.26, 1.86, 0.045), "stone")
fp.box((X0 + 0.02, FY, 0.5), (0.03, 1.2, 1.0), "soot"); fp.box((X0 + 0.22, FY, 0.03), (0.44, 1.2, 0.06), "soot"); fp.box((bx + 0.32, FY, 0.025), (0.6, 1.9, 0.05), "stone")
for s in (-1, 1): fp.box((X0 + 0.22, FY + 0.56 * s, 0.5), (0.44, 0.06, 1.0), "soot")
fp.done(0.01)
panel("breast", (bx + 0.003, FY + 1.14, 1.3), (0, -2.28, 0), (0, 0, H - 1.82), paper_w, metres=True)
grate = Build("grate", {"iron": mat("iron", srgb("#191817"), 0.5, 0.7), "brass": M["brass"]})
for k in range(4): grate.box((bx - 0.03, FY, 0.12 + 0.05 * k), (0.012, 0.78, 0.012), "iron")
for s in (-1, 1): grate.box((bx - 0.03, FY + 0.39 * s, 0.17), (0.02, 0.02, 0.28), "iron")
grate.box((bx + 0.6, FY, 0.09), (0.03, 1.5, 0.03), "brass"); grate.box((bx + 0.6, FY, 0.02 + 0.03), (0.04, 1.5, 0.02), "brass")   # the fender
for k in range(19): grate.box((bx + 0.6, FY - 0.72 + 0.08 * k, 0.07), (0.008, 0.008, 0.05), "brass")
grate.done(0.002)
for s in (-1, 1): lathe([(0.05, 0), (0.05, 0.02), (0.016, 0.05), (0.022, 0.12), (0.014, 0.2), (0.03, 0.27), (0.034, 0.3), (0.006, 0.34)], (bx + 0.04, FY + 0.44 * s, 0.05), M["brass"], 20)   # firedogs
flame = fire(bx - 0.2, FY, 0.07, 0.86, 0.62, total, a.seconds, a.fps, energy=70 if hotel else 85)

# On the mantelpiece: a clock whose pendulum swings, candlesticks, jars; over it a large picture
mx, mz = bx + 0.09, 1.215
ck = Build("clock", {"wood": M["dark"], "gilt": M["gilt"]}); ck.box((mx, FY, mz + 0.03), (0.17, 0.32, 0.06), "wood"); ck.box((mx, FY, mz + 0.06), (0.15, 0.27, 0.02), "gilt"); ck.box((mx, FY, mz + 0.22), (0.13, 0.23, 0.3), "wood"); ck.roof(mx - 0.075, mx + 0.075, FY - 0.13, FY + 0.13, mz + 0.37, 0.08, "wood", 0.03, 0.09); ck.done(0.005)
cyl(0.082, 0.012, (mx + 0.068, FY, mz + 0.27), M["brass"], rot=(0, math.pi / 2, 0)); cyl(0.073, 0.012, (mx + 0.071, FY, mz + 0.27), mat("dial", srgb("#ddd3ba"), 0.5), rot=(0, math.pi / 2, 0))
for ang, ln in ((-160, 0.042), (118, 0.06)): t = math.radians(ang); limb([(mx + 0.079, FY, mz + 0.27, 0.0035), (mx + 0.079, FY + ln * math.sin(t), mz + 0.27 + ln * math.cos(t), 0.0015)], M["ink"], 6)
for ang in range(0, 360, 30): t = math.radians(ang); sphere(0.0035, (mx + 0.077, FY + 0.063 * math.sin(t), mz + 0.27 + 0.063 * math.cos(t)), M["ink"])
bob = cyl(0.02, 0.006, (0, 0, -0.11), M["brass"], rot=(0, math.pi / 2, 0)); bpy.ops.object.empty_add(location=(mx + 0.068, FY, mz + 0.2)); piv = bpy.context.object; bob.parent = piv
for f in range(1, total + 1, 3): piv.rotation_euler = (0.2 * math.sin(math.pi * f / a.fps), 0, 0); piv.keyframe_insert("rotation_euler", frame=f)
for y in (-0.42, 0.42): lathe([(0.055, 0), (0.05, 0.015), (0.014, 0.04), (0.02, 0.09), (0.011, 0.14), (0.017, 0.2), (0.012, 0.22), (0.028, 0.235), (0.028, 0.24)], (mx, FY + y, mz), M["brass"], 24); lathe([(0.011, 0), (0.0105, 0.13), (0.003, 0.14)], (mx, FY + y, mz + 0.24), mat("wax", srgb("#d8cdb0"), 0.5), 14)
jar = mat("jar", srgb("#27405c"), 0.12)
for y in (-0.78, 0.78): lathe([(0.04, 0), (0.05, 0.02), (0.085, 0.12), (0.088, 0.17), (0.055, 0.24), (0.035, 0.265), (0.045, 0.29)], (mx, FY + y, mz), jar, 32, soft=True)
def hang(w, h, seed, x, y, z, wall):
    g = framed(w, h, picture(f"oil{seed}", landscape(seed)), M["gilt"], seed); place(g, (x, y, z), 0 if wall == "n" else math.pi / 2)
hang(1.25, 0.86, 3, bx + 0.008, FY, 2.18, "w")

# ---------------------------------------------------------------- along the walls
def shelf(width, height, seed, x, y, wall, tops):
    """A bookcase with busts, jars and leaning books on it."""
    g = bookcase(width, height, M["dark"], seed); rot = 0 if wall == "n" else math.pi / 2; place(g, (x, y, 0), rot)
    for k, (kind, off) in enumerate(tops):
        px, py = (x + off, y - 0.17) if wall == "n" else (x + 0.17, y + off)
        if kind == "bust": place(bust(M["plaster"], seed + k), (px, py, height), (0 if wall == "n" else math.pi / 2) + rnd.uniform(-0.3, 0.3))
        elif kind == "jar": lathe([(0.05, 0), (0.06, 0.02), (0.11, 0.16), (0.11, 0.22), (0.06, 0.32), (0.045, 0.35), (0.06, 0.38)], (px, py, height), jar, 32, soft=True)
        else: books((px, py, height), 3 + k, rnd.uniform(-0.4, 0.4))


def books(at, n, rot):
    """A few volumes lying on one another."""
    z = at[2]; b = Build("pile", {**{f"l{i}": mat(f"pile{i}", srgb(c), 0.5) for i, c in enumerate(("#4a1f19", "#26382b", "#5b3a20", "#222c40"))}, "leaves": mat("edges", srgb("#c9ba95"), 0.9), "gilt": M["gilt"]})
    for k in range(n):
        w, d, h, r_ = rnd.uniform(0.15, 0.2), rnd.uniform(0.22, 0.29), rnd.uniform(0.028, 0.05), rot + rnd.uniform(-0.2, 0.2); c = f"l{rnd.randrange(4)}"; at_ = Vector((at[0], at[1], z + h / 2))
        b.box(at_, (w - 0.012, d - 0.014, h - 0.008), "leaves", rot=r_)
        for s in (-1, 1): b.box(at_ + Vector((0, 0, s * (h / 2 - 0.002))), (w, d, 0.004), c, rot=r_)
        side = Vector((-math.cos(r_), -math.sin(r_), 0)) * (w / 2); b.box(at_ + side, (0.005, d, h), c, rot=r_)
        for q in (-0.3, 0.3): b.box(at_ + side * 1.02 + Vector((-math.sin(r_), math.cos(r_), 0)) * d * q, (0.005, 0.006, h * 0.96), "gilt", rot=r_)
        z += h
    b.done(0.002)


WX = -1.55                                                                                          # the window, on the far wall
if hotel:
    hang(0.8, 0.58, 5, 0.75, Y1 - 0.005, 1.95, "n"); hang(0.8, 0.58, 6, 2.6, Y1 - 0.005, 1.95, "n"); hang(0.62, 0.78, 9, X0 + 0.005, 2.6, 1.95, "w"); hang(0.62, 0.78, 8, X0 + 0.005, -1.7, 1.95, "w")
    side_t = Build("console", {"wood": M["dark"], "gilt": M["gilt"], "stone": M["marble"]}); side_t.box((1.65, Y1 - 0.24, 0.82), (1.5, 0.42, 0.04), "stone"); side_t.box((1.65, Y1 - 0.24, 0.75), (1.4, 0.36, 0.1), "wood")
    for x in (1.0, 2.3):
        for y in (Y1 - 0.4, Y1 - 0.1): side_t.box((x, y, 0.36), (0.05, 0.05, 0.72), "wood")
    side_t.done(0.006); lathe([(0.06, 0), (0.07, 0.02), (0.13, 0.2), (0.12, 0.3), (0.06, 0.4), (0.08, 0.44)], (1.65, Y1 - 0.25, 0.84), jar, 32, soft=True)
else:
    shelf(1.6, 1.62, 11, X0, 2.63, "w", (("bust", -0.45), ("jar", 0.25))); shelf(2.9, 1.62, 12, X0, -2.1, "w", (("bust", 0.95), ("books", 0.35), ("jar", -0.35), ("bust", -1.0)))
    shelf(2.9, 2.35, 13, 1.35, Y1, "n", (("bust", -1.05), ("books", -0.3), ("jar", 0.4), ("bust", 1.1))); shelf(2.9, 2.35, 14, 4.6, Y1, "n", (("jar", -0.8), ("bust", 0.6)))
    hang(0.62, 0.46, 5, X0 + 0.005, 2.45, 2.55, "w"); hang(0.8, 0.58, 6, X0 + 0.005, -1.75, 2.5, "w")

# The window: a tall sash with the night behind it, heavy curtains drawn aside
night = mat("night", srgb("#0a1220"), 0.08, 0.0, **{"Emission Color": (*srgb("#40608f"), 1), "Emission Strength": 0.35})
panel("glass", (WX - 0.55, Y1 - 0.012, 0.75), (1.1, 0, 0), (0, 0, 2.15), night)
sash = Build("sash", {"w": mat("sash", srgb("#cfc6b2"), 0.5) if hotel else M["panel"]})
for s in (-1, 1): sash.box((WX + 0.6 * s, Y1 - 0.05, 1.82), (0.1, 0.1, 2.3), "w")
for z, t in ((0.72, 0.08), (1.82, 0.06), (2.94, 0.1)): sash.box((WX, Y1 - 0.05, z), (1.3, 0.1, t), "w")
sash.box((WX, Y1 - 0.035, 1.82), (0.028, 0.04, 2.2), "w")
for z in (1.28, 2.38): sash.box((WX, Y1 - 0.035, z), (1.1, 0.04, 0.024), "w")
sash.box((WX, Y1 - 0.1, 0.68), (1.46, 0.2, 0.04), "w"); sash.done(0.005)
for s in (-1, 1):
    c = curtain(WX + (0.12 if s > 0 else -0.92), WX + (0.92 if s > 0 else -0.12), 0.02, 3.12, M["velvet"], 6, tie=(1.15, 0.55), side=s); c.location.y = Y1 - 0.2
    lathe([(0.02, 0), (0.024, 0.02), (0.02, 0.04)], (WX + 0.86 * s, Y1 - 0.24, 1.13), M["gilt"], 16)
pel = curtain(WX - 1.0, WX + 1.0, 2.86, 3.2, M["velvet"], 14, depth=0.03); pel.location.y = Y1 - 0.3
box((2.06, 0.2, 0.07), Vector((WX, Y1 - 0.2, 3.23)), M["gilt"], 0.012)

place(armchair(M["leather"], M["dark"]), (2.35, 2.05, 0), -0.75); place(armchair(M["leather"], M["dark"]), (-2.15, -1.95, 0), 2.35)
if not hotel:                                                                                       # a globe on its stand by the fire
    gx, gy = -2.5, 2.2
    earth = mat("globe", srgb("#7c7350"), 0.35); gn, gl = earth.node_tree.nodes, earth.node_tree.links; nz, cr = gn.new("ShaderNodeTexNoise"), gn.new("ShaderNodeValToRGB"); tc = gn.new("ShaderNodeTexCoord")   # old paper seas, brown lands
    nz.inputs["Scale"].default_value, nz.inputs["Detail"].default_value = 7.0, 7; cr.color_ramp.interpolation = "CONSTANT"; E = cr.color_ramp.elements; E[0].color, E[1].color, E[1].position = (*srgb("#8d8a68"), 1), (*srgb("#4d2f16"), 1), 0.52; q = E.new(0.505); q.color = (*srgb("#2a1a0c"), 1)
    gl.new(tc.outputs["Object"], nz.inputs["Vector"]); gl.new(nz.outputs["Fac"], cr.inputs["Fac"]); gl.new(cr.outputs["Color"], gn["Principled BSDF"].inputs["Base Color"])
    ball = sphere(0.21, (gx, gy, 0.92), earth); ball.rotation_euler = (0.4, 0, 0)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.25, minor_radius=0.017, major_segments=48, location=(gx, gy, 0.92)); finish(bpy.context.object, M["dark"], smooth=True)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.226, minor_radius=0.008, major_segments=48, location=(gx, gy, 0.92), rotation=(math.pi / 2, 0, 0.6)); finish(bpy.context.object, M["brass"], smooth=True)
    for k in range(3): t = k * 2.094 + 0.4; limb([(gx + 0.24 * math.cos(t), gy + 0.24 * math.sin(t), 0.91, 0.016), (gx + 0.12 * math.cos(t), gy + 0.12 * math.sin(t), 0.42, 0.02), (gx + 0.27 * math.cos(t), gy + 0.27 * math.sin(t), 0.0, 0.014)], M["dark"], 12)

# ---------------------------------------------------------------- the desk
d = Build("desk", {"wood": M["desk"], "gilt": M["gilt"], "brass": M["brass"]})
d.box((0, 0, 0.775), (1.94, 1.04, 0.05), "wood"); d.box((0, 0, 0.735), (1.88, 0.98, 0.03), "wood"); d.box((0, 0, 0.68), (1.8, 0.92, 0.09), "wood")
for s in (-1, 1):
    x = 0.69 * s; d.box((x, 0, 0.36), (0.44, 0.9, 0.62), "wood"); d.box((x, 0, 0.06), (0.49, 0.95, 0.12), "wood"); d.box((x, 0, 0.135), (0.465, 0.925, 0.03), "wood")
    for q in (-0.225, 0.225): d.box((x + 0.222 * s, q, 0.4), (0.014, 0.37, 0.44), "wood"); d.box((x + 0.23 * s, q, 0.4), (0.014, 0.29, 0.36), "wood")   # raised panels on the ends
    for f in (-1, 1):
        for z, h in ((0.57, 0.13), (0.4, 0.16), (0.215, 0.17)): d.box((x, 0.452 * f, z), (0.37, 0.016, h), "wood"); d.box((x, 0.462 * f, z), (0.33, 0.01, h - 0.045), "wood"); d.box((x, 0.478 * f, z - 0.01), (0.1, 0.008, 0.009), "brass"); [d.box((x + 0.046 * e, 0.471 * f, z), (0.016, 0.014, 0.022), "brass") for e in (-1, 1)]
d.done(0.005)
box((1.62, 0.76, 0.006), Vector((0, 0, 0.8015)), M["top"], 0.002)
line = Build("tooling", {"g": M["gilt"]})
for w, h in ((1.56, 0.7), (1.53, 0.67)):
    for s in (-1, 1): line.box((0, h / 2 * s, 0.8048), (w, 0.003, 0.0006), "g"); line.box((w / 2 * s, 0, 0.8048), (0.003, h, 0.0006), "g")
line.done()

# Papers: written pages, a pile of them, letters; one of them the real page
Z = 0.8055
pages = [printed(f"written{k}", picture(f"hand{k}", handwriting(k + 1, title=k % 2 == 0)), 0.9) for k in range(4)]
def sheet(x, y, rot, m, w=0.21, h=0.3, z=Z, curl=0.006, n=8):
    c, s = math.cos(rot), math.sin(rot); ax, up = Vector((c, s, 0)) * w, Vector((-s, c, 0)) * h
    return panel("sheet", Vector((x, y, z)) - ax / 2 - up / 2, ax, up, m, curl=curl, n=n)
page_w, page_h, page_m = 0.24, 0.34, pages[0]
if spec.get("paper") and os.path.exists(spec["paper"]):
    img = bpy.data.images.load(spec["paper"]); page_w = 0.5; page_h = 0.5 * img.size[1] / img.size[0]; page_m = printed("page", img, 0.85)
real = page_m is not pages[0]
busy = [(-0.47, -0.13, 0.25, 1), (-0.36, -0.2, -0.12, 3), (0.46, 0.1, -0.2, 2), (0.53, 0.02, 0.35, 0), (0.42, -0.21, 1.4, 1), (-0.22, 0.27, 3.3, 3), (0.72, -0.16, -0.4, 3)]
for k, (x, y, r_, p) in enumerate(busy):
    if not (real and abs(x) < 0.44): sheet(x, y, r_, pages[p], z=Z + 0.0012 * k, curl=0.004 + 0.003 * (k % 3))
if spec.get("people") and not real:                                                                  # what the two are about: a page each
    sheet(-0.09, 0.2, math.pi - 0.1, pages[0], 0.24, 0.34, Z + 0.011, 0.003); sheet(0.06, -0.27, 0.12, pages[2], 0.24, 0.34, Z + 0.011, 0.003)
else: sheet(0.02, -0.06, 0.05, page_m, page_w, page_h, Z + 0.011, 0.0 if real else 0.004, 1 if real else 8)
stack = Build("stack", {"p": mat("sheets", srgb("#d2c5a4"), 0.9)})
for k in range(26): stack.box((0.76 + rnd.uniform(-0.006, 0.006), 0.27 + rnd.uniform(-0.006, 0.006), Z + 0.0015 + 0.003 * k), (0.22, 0.31, 0.0024), "p", rot=0.12 + rnd.uniform(-0.05, 0.05))
stack.done(); sheet(0.76, 0.27, 0.15, pages[1], z=Z + 0.081, curl=0.012)
books((-0.79, -0.24, Z), 3, 0.2); books((0.79, -0.36, Z), 2, 1.4) if not close else None

# The inkstand, a rocker blotter, a bell
ix, iy = 0.3, 0.33
box((0.3, 0.13, 0.014), Vector((ix, iy, Z + 0.007)), M["brass"], 0.004)
for s in (-1, 1): box((0.055, 0.055, 0.05), Vector((ix + 0.085 * s, iy + 0.01, Z + 0.04)), M["crystal"], 0.008); cyl(0.019, 0.012, (ix + 0.085 * s, iy + 0.01, Z + 0.071), M["brass"], r2=0.013, bevel=0.002); sphere(0.007, (ix + 0.085 * s, iy + 0.01, Z + 0.081), M["brass"])
limb([(ix - 0.12, iy - 0.045, Z + 0.019, 0.0035), (ix + 0.1, iy - 0.045, Z + 0.019, 0.0045)], M["dark"], 10)
lathe([(0.032, 0), (0.034, 0.006), (0.03, 0.02), (0.018, 0.034), (0.006, 0.04), (0.007, 0.07), (0.01, 0.078), (0.004, 0.086)], (0.1, 0.4, Z), M["brass"], 28)

# The lamp: a brass column with a cased glass shade, green outside and white within
lx, ly = -0.62, 0.3
lathe([(0.095, 0), (0.095, 0.012), (0.075, 0.022), (0.03, 0.04), (0.02, 0.07), (0.028, 0.1), (0.016, 0.13), (0.014, 0.22), (0.024, 0.24), (0.05, 0.262), (0.055, 0.29), (0.036, 0.315), (0.018, 0.325), (0.018, 0.35)], (lx, ly, Z), M["brass"], 40, soft=True)
lathe([(0.02, 0), (0.024, 0.05), (0.017, 0.09), (0.0155, 0.24)], (lx, ly, Z + 0.35), mat("chimney", srgb("#ffe9c8"), 0.1, 0.0, **{"Emission Color": (*srgb("#ffc980"), 1), "Emission Strength": 6.0}), 20)
glass = mat("shade", srgb("#e8dcc4") if hotel else srgb("#1a5a33"), 0.12, 0.0, **{"Coat Weight": 0.5}); inside = mat("lining", srgb("#f3e6cc"), 0.6, 0.0, **{"Emission Color": (*srgb("#ffd9a0"), 1), "Emission Strength": 1.6})
N, L = glass.node_tree.nodes, glass.node_tree.links; tc = N.new("ShaderNodeTexCoord"); sp = N.new("ShaderNodeSeparateXYZ"); rp = N.new("ShaderNodeMapRange")   # the light in the glass is strongest low down
L.new(tc.outputs["Object"], sp.inputs[0]); L.new(sp.outputs["Z"], rp.inputs["Value"]); rp.inputs["From Min"].default_value, rp.inputs["From Max"].default_value = Z + 0.37, Z + 0.53; rp.inputs["To Min"].default_value, rp.inputs["To Max"].default_value = (1.3, 0.35) if hotel else (0.55, 0.1)
glass.node_tree.nodes["Principled BSDF"].inputs["Emission Color"].default_value = (*(srgb("#ffd9a4") if hotel else srgb("#2f9a55")), 1); L.new(rp.outputs["Result"], glass.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"])
dome = [(0.168, 0.0), (0.166, 0.012), (0.156, 0.045), (0.134, 0.082), (0.1, 0.112), (0.062, 0.132), (0.04, 0.142), (0.038, 0.16)]
shade = lathe(dome, (lx, ly, Z + 0.37), glass, 56); lining = lathe([(r - 0.004, h - 0.001) for r, h in dome], (lx, ly, Z + 0.37), inside, 56)
for o in (shade, lining):                                                                             # open below and above
    me = o.data; big = [p.index for p in me.polygons if len(p.vertices) > 4]; import bmesh
    bm = bmesh.new(); bm.from_mesh(me); bm.faces.ensure_lookup_table(); bmesh.ops.delete(bm, geom=[bm.faces[i] for i in big], context="FACES_ONLY"); bm.to_mesh(me); bm.free()
shade.visible_shadow = lining.visible_shadow = False                                                   # its light is given by the lamps below, not by what leaks out

# ---------------------------------------------------------------- the people
if spec.get("people"):
    skin = mat("skin", srgb("#c79f84"), 0.5, 0.0, **{"Subsurface Weight": 0.08}); grey, brown = mat("grey", srgb("#8f8a82"), 0.6), mat("brown", srgb("#2a1a11"), 0.5)
    coat, coat2 = mat("coat", srgb("#1e1f24"), 0.75, 0.0, **{"Sheen Weight": 0.12}), mat("coat2", srgb("#2c2621"), 0.75, 0.0, **{"Sheen Weight": 0.12}); trousers = mat("trousers", srgb("#2b2b2e"), 0.8)
    near = sitter(coat2, trousers, skin, brown, "moustache", bow=0.12); far = sitter(coat, trousers, skin, grey, "full", writing=True, bow=0.3)
    write(far["arm"], far["head"], total, a.fps, 0.3); listen(near["head"], total, a.fps, 0.12)
    for who, y, rot in ((near, -0.84, math.pi), (far, 0.84, 0.0)):
        bpy.ops.object.empty_add(location=(0, y, 0)); e = bpy.context.object; e.rotation_euler = (0, 0, rot)      # carries the body, and the parts that move with it
        for o in who.values():
            if o: o.parent = e
for y, rot in ((-0.9, math.pi), (0.9, 0.0)): place(desk_chair(M["desk"], M["seat"]), (0, y if spec.get("people") else y * 1.12, 0), rot if spec.get("people") else rot + 0.35)

# ---------------------------------------------------------------- light: the lamp on the faces and the papers, the fire behind, the night at the window
def area(at, to, size, energy, color):
    bpy.ops.object.light_add(type="AREA", location=at); l = bpy.context.object; l.data.energy, l.data.size, l.data.color = energy, size, color
    l.rotation_mode = "QUATERNION"; l.rotation_quaternion = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y"); return l
warm = (1.0, 0.72, 0.42)
bpy.ops.object.light_add(type="SPOT", location=(lx, ly, Z + 0.47)); spot = bpy.context.object; spot.data.energy, spot.data.color, spot.data.spot_size, spot.data.spot_blend, spot.data.shadow_soft_size = 120, warm, math.radians(150), 0.5, 0.05   # straight down: the pool
bpy.ops.object.light_add(type="POINT", location=(lx, ly, Z + 0.46)); bulb = bpy.context.object; bulb.data.energy, bulb.data.color, bulb.data.shadow_soft_size = 16, warm, 0.09
area((0, 0, 0.95), (0, 0, 3), 1.1, 5, (1.0, 0.8, 0.58))                                               # off the papers, up into the faces
area((WX, Y1 - 0.35, 1.9), (0.3, 0, 0.8), 1.2, 26, (0.5, 0.66, 1.0))                                     # the night
area((1.6, 0.4, H - 0.1), (0.6, 0.4, 0), 4.5, 85, (1.0, 0.72, 0.48))                                      # the room itself: light that has been round it once
bpy.ops.object.light_add(type="POINT", location=(bx + 0.5, FY, 1.75)); glowup = bpy.context.object; glowup.data.energy, glowup.data.color, glowup.data.shadow_soft_size = 9, (1.0, 0.6, 0.32), 0.3   # the picture over the fire
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True; world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.01, 0.009, 0.009, 1)

# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the default (tools/render3d/clips.mjs lists them).
V = lambda *p: Vector(p)
VIEWS = {
    "wide": (([V(4.1, -1.75, 2.0), V(-0.35, 0.12, 1.02)], [V(3.05, -1.25, 1.72), V(-0.35, 0.06, 1.0)]), 34, 4.0),            # the desk, the fire behind it
    "lamp": (([V(0.72, -0.3, 1.3), V(-0.5, 0.2, 0.98)], [V(0.42, -0.24, 1.18), V(-0.55, 0.23, 0.99)]), 34, 4.0),               # the lamp and the papers
    "over": (([V(0.85, -1.95, 1.52), V(-0.12, 0.7, 1.08)], [V(0.68, -1.72, 1.45), V(-0.1, 0.7, 1.08)]), 30, 4.0),               # over one shoulder at the other
    "desk": (([V(2.4, -0.42, 1.24), V(0.0, 0.05, 0.96)], [V(1.95, -0.32, 1.17), V(-0.05, 0.05, 0.97)]), 32, 4.0),                # low along the desk, at the hands
    "high": (([V(0.5, -0.6, 4.9), V(0, 0, 0.7)], [V(0.25, -0.35, 4.1), V(0, 0, 0.75)]), 34, 8.0),                               # from the ceiling
    "far": (([V(6.7, -2.7, 1.62), V(-0.4, 0.25, 1.15)], [V(5.7, -2.25, 1.55), V(-0.4, 0.2, 1.1)]), 32, 5.6),                    # the whole room, the desk small in it
}
path, lens, stop = (([V(0.55, -0.95, 1.55), V(0.02, -0.06, 0.8)], [V(0.2, -0.42, 1.12), V(0.02, -0.04, 0.8)]), 35, 11.0) if close else VIEWS.get(view, VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)       # a page stays readable: deep focus close up
cine = cinematic(scene, spec, fog=srgb("#2a1c12"), near=2.5, far=12.0, density=0.06 if close else 0.3, bloom=0.35, threshold=1.0, saturation=0.86, dispersion=0.003 if close else 0.005, look="AgX - Medium High Contrast")
render(scene, a, frames, exposure=0.9 if close else 1.05)
