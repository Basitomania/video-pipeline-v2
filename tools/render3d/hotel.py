"""The hotel in Blender: the front of a grand city hotel of about 1900 at night (the Waldorf-Astoria on Fifth Avenue is
the model): brick and stone, a dozen storeys, corner towers under steep roofs, cornices, rows of windows with a few lit,
an entrance canopy; below, the avenue with gas lamps, wet cobbles, cabs and people going by. The camera rises from the
street to one lit window high up ("room", default 11: the floor it is on), where the meeting is.

    blender -b --factory-startup --python tools/render3d/hotel.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "view":  "rise" (from the street up to the window) | "street" (across the avenue at the entrance) | "window" (close on it)
  "room":  the floor of the window the shot ends on (default 11)
  "variant": 0, 1, 2 ... other lit windows, traffic and people

Blender's own axes: x along the front, y away from the camera (the front is at y = 0), z up, in metres."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, finish, cyl, camera_move, render, cinematic
from kit import Build, People, copy, hide, wagon, cobbles, plaster, glow, sky, sun, lamp_light

a, spec = args()
scene = reset()
variant = max(0, int(spec.get("variant") or 0))
rnd = random.Random(1162 + 97 * variant)
total = max(1, round(a.seconds * a.fps))
STOREY, FLOORS, WIDTH = 3.7, 13, 118.0
ROOM = max(3, min(FLOORS - 1, int(spec.get("room") or 11)))

brick = plaster("brick", srgb("#6e4434"), 0.3, 0.9)
stone = plaster("stone", srgb("#b3a58c"), 0.2, 0.8)
bN, bL, bB = brick.node_tree.nodes, brick.node_tree.links, brick.node_tree.nodes["Principled BSDF"]
_bt = bN.new("ShaderNodeTexBrick"); _bt.inputs["Scale"].default_value = 9.0; _bt.inputs["Mortar Size"].default_value = 0.02; _tc = bN.new("ShaderNodeTexCoord"); _mp = bN.new("ShaderNodeMapping"); _mp.inputs["Rotation"].default_value = (math.pi / 2, 0, 0)
bL.new(_tc.outputs["Object"], _mp.inputs["Vector"]); bL.new(_mp.outputs["Vector"], _bt.inputs["Vector"]); _bp = bN.new("ShaderNodeBump"); _bp.inputs["Strength"].default_value = 0.35; bL.new(_bt.outputs["Fac"], _bp.inputs["Height"]); bL.new(_bp.outputs["Normal"], bB.inputs["Normal"])
dark = mat("dark", srgb("#14171a"), 0.2, **{"Specular IOR Level": 0.7})
warm = glow("warm", srgb("#e8913f"), 0.9)
warm2 = glow("warm2", srgb("#d9a15c"), 0.45)
roofm = plaster("slate", srgb("#3c4146"), 0.25, 0.55)
copper = plaster("copper", srgb("#4f7564"), 0.3, 0.6)
blind = mat("blind", srgb("#d9b98a"), 0.9, **{"Emission Color": (*srgb("#ffbf73"), 1), "Emission Strength": 3.2})

# ---------------------------------------------------------------- the front
F = Build("front", {"brick": brick, "stone": stone, "dark": dark, "warm": warm, "warm2": warm2, "roof": roofm, "copper": copper, "blind": blind})
H = FLOORS * STOREY + 2.0
F.box((0, 8, H / 2), (WIDTH, 16, H), "brick")
F.box((0, -0.3, 2.6), (WIDTH + 0.6, 0.6, 5.2), "stone")                                       # the stone base storey
for z in (5.2, 2 * STOREY + 1.6, H - 3.2): F.box((0, -0.45, z), (WIDTH + 1.0, 0.9, 0.55), "stone")   # cornices
F.box((0, -0.9, H - 0.2), (WIDTH + 1.6, 1.8, 0.8), "stone")                                    # the main cornice
lit = {}
cols = [x for x in [(-WIDTH / 2 + 4.0 + 3.2 * i) for i in range(int((WIDTH - 8) // 3.2) + 1)]]
WX = min(cols, key=lambda x: abs(x - 9.6))                                       # the window column the meeting is in
for f in range(1, FLOORS):
    z = 2.0 + f * STOREY
    for x in cols:
        if abs(x) < 7.5 and f < 2: continue                                                     # over the entrance
        on = rnd.random() < (0.13 if f > 2 else 0.3)
        if f == ROOM and abs(x - WX) < 0.1: on = True
        key = "blind" if (f == ROOM and abs(x - WX) < 0.1) else ("warm" if on and rnd.random() < 0.55 else "warm2" if on else "dark")
        F.box((x, -0.06, z + 1.4), (1.3, 0.12, 2.1), key)
        F.box((x, -0.14, z + 1.4), (0.07, 0.06, 2.1), "stone"); F.box((x, -0.14, z + 1.75), (1.3, 0.06, 0.07), "stone")   # the window bars
        F.box((x, -0.2, z + 2.6), (1.7, 0.4, 0.22), "stone"); F.box((x, -0.18, z + 0.28), (1.6, 0.36, 0.14), "stone")   # lintel and sill
        if f % 3 == 0: F.box((x, -0.25, z + 2.95), (1.9, 0.5, 0.35), "stone")                   # a pediment every third floor
cols_exact = min(cols, key=lambda x: abs(x - WX))
for x in cols:                                                                                  # ground floor: tall arched shop windows, lit
    if abs(x) < 7.5: continue
    F.box((x, -0.65, 2.4), (2.2, 0.1, 3.4), "warm2" if rnd.random() < 0.6 else "dark")
# The entrance: steps, doors, a canopy out over the pavement on iron posts
F.box((0, -0.7, 2.2), (10.0, 0.2, 4.0), "warm2"); [F.box((px, -0.5, H / 2 + 2.6), (1.0, 1.0, H - 5.2), "stone") for px in [cols[0] - 1.6] + [cols[i] + 1.6 for i in range(3, len(cols) - 1, 4)] + [cols[-1] + 1.6]]; F.box((0, -7.5, 4.5), (12.0, 13.0, 0.4), "copper")
for x in (-5.6, 5.6):
    for y in (-13.6, -1.6): F.box((x, y, 2.2), (0.2, 0.2, 4.4), "dark")
for k in range(3): F.box((0, -1.4 - k * 0.45, 0.12 + k * 0.12), (12, 0.6, 0.24), "stone")
# Towers at the corners and gables between, under steep slate and copper
for tx in (-WIDTH / 2 + 7, WIDTH / 2 - 7):
    F.box((tx, 8, H + 7), (14, 16, 14), "brick"); F.box((tx, -0.5, H + 13.6), (15, 1.0, 0.6), "stone")
    F.roof(tx - 7.5, tx + 7.5, -0.4, 16.4, H + 14, 12, "roof", 7.4, 8.3)
    F.box((tx, 8, H + 27.0), (0.3, 0.3, 4.0), "dark")
    for wx_ in (tx - 3.2, tx, tx + 3.2):
        for f in range(3): F.box((wx_, -0.06, H + 2.5 + f * 3.6), (1.2, 0.12, 2.0), "warm2" if rnd.random() < 0.3 else "dark")
for gx in (-30, -10, 10, 30):
    F.roof(gx - 6, gx + 6, -0.6, 2.0, H, 8, "brick", 6, 0); F.box((gx, -0.4, H + 3.0), (2.0, 0.12, 2.6), "warm2" if rnd.random() < 0.4 else "dark")
F.roof(-WIDTH / 2, WIDTH / 2, 0, 16, H, 6, "roof", 0, 8)
F.done(0.03)
# Neighbours either side, lower and plainer
N_ = Build("next", {"b": plaster("brick2", srgb("#5d4a3e"), 0.3, 0.9), "s": stone, "d": dark, "w": warm2})
for side in (-1, 1):
    x0 = side * (WIDTH / 2 + 18); h_ = 26
    N_.box((x0, 8, h_ / 2), (34, 16, h_), "b"); N_.box((x0, -0.4, h_ - 0.3), (35, 0.8, 0.6), "s")
    for f in range(1, 7):
        for k in range(9): N_.box((x0 - 14 + k * 3.5, -0.06, 1.6 + f * 3.6), (1.2, 0.12, 2.0), "w" if rnd.random() < 0.2 else "d")
N_.done(0.03)

# ---------------------------------------------------------------- the avenue
S = Build("street", {"setts": cobbles(srgb("#4b4a48"), srgb("#1d1d1e"), 0.95, 0.3), "kerb": stone, "flags": plaster("flags", srgb("#6d685f"), 0.3, 0.35)})
S.box((0, -5.5, 0.1), (300, 11, 0.2), "flags"); S.box((0, -11.1, 0.12), (300, 0.3, 0.24), "kerb")
S.box((0, -24, -0.05), (300, 26, 0.1), "setts"); S.box((0, -37.1, 0.12), (300, 0.3, 0.24), "kerb"); S.box((0, -42, 0.1), (300, 10, 0.2), "flags")
S.done(0.01)
iron = mat("iron", srgb("#1d1f21"), 0.4, 0.6)
post = [cyl(0.07, 4.2, (0, 0, 2.1), iron, r2=0.05, verts=16), cyl(0.18, 0.5, (0, 0, 0.25), iron, r2=0.09, verts=16),
        cyl(0.12, 0.46, (0, 0, 4.4), glow("gas", srgb("#ffc47a"), 18.0), r2=0.2, verts=6), cyl(0.24, 0.18, (0, 0, 4.7), iron, r2=0.04, verts=6)]
for k in range(9):
    x = -64 + k * 16; copy(post, (x, -10.4, 0)); lamp_light((x + 0.35, -10.8, 4.3), 700)
hide(post)
cab = wagon(wood("cab", srgb("#2a2422"), srgb("#161312")), mat("cabdark", srgb("#111111"), 0.6), mat("hood", srgb("#1e1f22"), 0.7))
for x, y, r in ((-18, -16.5, math.pi / 2), (22, -29, -math.pi / 2), (55, -18, math.pi / 2)): copy(cab, (x, y, 0), r)
hide(cab)
P = People(77 + variant)
for _ in range(26):
    x, y = rnd.uniform(-60, 60), rnd.choice((rnd.uniform(-9.5, -1.5), rnd.uniform(-46, -38)))
    if abs(x) < 6 and y > -9: continue
    P.add(rnd.choice(("man", "man", "woman", "walker")), x, y, rnd.choice((math.pi / 2, -math.pi / 2)) + rnd.uniform(-0.4, 0.4), 0.2)
hide([o for st in P.stock.values() for o in st])
across = Build("across", {"b": plaster("brick3", srgb("#4a3e36"), 0.3, 0.9), "w": warm2, "d": dark})  # the dark fronts across the avenue, behind us
for k in range(8): across.box((-140 + k * 40, -62, 14), (38, 20, 28), "b")
across.done()

# ---------------------------------------------------------------- night
sky(scene, srgb("#1c2836"), srgb("#06090e"), 0.5); sun((0.3, 0.6, -0.5), 0.35, (0.6, 0.72, 1.0), 4)
bpy.ops.object.light_add(type="AREA", location=(WX, -3.0, 2.0 + ROOM * STOREY + 1.4)); wl = bpy.context.object      # the window's glow on the stone round it
wl.data.energy = 300; wl.data.size = 1.6; wl.data.color = (1.0, 0.7, 0.42); wl.rotation_euler = (math.radians(-90), 0, 0)
lamp_light((0, -6, 4.2), 2600, (1.0, 0.75, 0.48), 1.5)                                              # under the canopy
wz = 2.0 + ROOM * STOREY + 1.4
VIEWS = {
    "rise": (([Vector((WX - 12, -38, 1.7)), Vector((WX - 4, 0, 9))], [Vector((WX - 2.2, -10.5, wz - 3.2)), Vector((WX, 0, wz - 0.2))]), 40, 8),     # from the avenue up to the window
    "street": (([Vector((-20, -36, 2.0)), Vector((0, 0, 8))], [Vector((-6, -33, 2.2)), Vector((2, 0, 10))]), 44, 8),                    # across the avenue at the entrance
    "window": (([Vector((WX - 6, -22, wz - 3)), Vector((WX, 0, wz))], [Vector((WX - 2.5, -12, wz - 0.6)), Vector((WX, 0, wz))]), 36, 8), # close on it
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["rise"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cine = cinematic(scene, spec, fog=srgb("#1a222c"), near=25, far=220, density=0.55, bloom=0.55, threshold=1.2, saturation=0.85,
                 lift=(0.0, 0.002, 0.006), gain=(1.04, 1.0, 0.95))
render(scene, a, frames, exposure=0.6 if cine else 0.8, raytracing=True)
