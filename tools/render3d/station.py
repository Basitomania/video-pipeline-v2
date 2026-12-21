"""The station in Blender: a city railway station of about 1900 at night, seen inside its iron train shed. A steam train
has just come in along the platform (engine, tender and lit coaches, steam rising), gas lamps hang down the platform,
porters and passengers stand about with luggage, and near the camera one man meets two who have just stepped off.

    blender -b --factory-startup --python tools/render3d/station.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "view":  "platform" (down the platform towards the engine, past the meeting) | "meet" (close on the three men) |
           "wide" (high, from the end of the shed)
  "variant": 0, 1, 2 ... other people and luggage

Blender's own axes: x along the platform (the engine is at +x), y across it (the track is at +y), z up, in metres."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, cyl, camera_move, render, cinematic
from kit import Build, People, copy, hide, plaster, glow, sky, sun, lamp_light
from flora import Flora

a, spec = args()
scene = reset()
variant = max(0, int(spec.get("variant") or 0))
rnd = random.Random(1118 + 31 * variant)
total = max(1, round(a.seconds * a.fps))
LONG, PH, TY = 150.0, 0.95, 3.4          # platform length, platform height, the track's y
SPAN_Y0, SPAN_Y1, EAVES = -7.0, 13.0, 7.5  # the train shed: wall to wall across, and the height its arch springs from

brick = plaster("brick", srgb("#5b3a2e"), 0.35, 0.9)
stone = plaster("stone", srgb("#8f8676"), 0.3, 0.8)
flags = plaster("flags", srgb("#5d5850"), 0.35, 0.45)
iron = mat("iron", srgb("#1f2326"), 0.45, 0.6)
roofm = plaster("roof", srgb("#22262a"), 0.2, 0.7)
glass = mat("skylight", srgb("#101a24"), 0.15, **{"Emission Color": (*srgb("#2c3e52"), 1), "Emission Strength": 0.35})
warm = glow("warm", srgb("#e0913f"), 0.45)
dim = glow("dim", srgb("#b97c40"), 0.22)
dark = mat("dark", srgb("#121416"), 0.3, **{"Specular IOR Level": 0.6})
rail = mat("rail", srgb("#6d6a66"), 0.3, 0.9)
ballast = plaster("ballast", srgb("#3a3733"), 0.4, 0.95)
ties = wood("ties", srgb("#3d3127"), srgb("#241d17"))

# ---------------------------------------------------------------- platform, tracks, the station wall
G = Build("ground", {"flags": flags, "stone": stone, "ballast": ballast, "rail": rail, "ties": ties, "brick": brick, "warm": warm, "dim": dim, "dark": dark, "iron": iron})
G.box((0, -2.0, PH / 2), (LONG, 9.0, PH), "flags")                                   # the platform, from the wall to the edge
G.box((0, 2.42, PH - 0.06), (LONG, 0.5, 0.14), "stone")                              # its edge stones
G.box((0, 7.0, -0.1), (LONG, 14.0, 0.2), "ballast")
for ty in (TY, TY + 5.2):
    for k in range(int(LONG / 0.75)): G.box((-LONG / 2 + k * 0.75, ty, 0.07), (0.24, 2.5, 0.14), "ties")
    for s in (-0.72, 0.72): G.box((0, ty + s, 0.22), (LONG, 0.07, 0.16), "rail")
# The station's own wall behind the platform: brick, tall arched openings to the booking hall, warm inside
G.box((0, SPAN_Y0 - 0.4, 6.0), (LONG, 0.8, 12.0), "brick")
for k in range(15):
    x = -LONG / 2 + 6 + k * 9.8
    lit = rnd.random() < 0.7
    G.box((x, SPAN_Y0 + 0.02, PH + 2.0), (3.0, 0.1, 4.0), "warm" if lit else "dark")
    G.box((x, SPAN_Y0 + 0.02, PH + 4.6), (2.2, 0.1, 1.0), "warm" if lit else "dark")          # the fanlight over it
    G.box((x, SPAN_Y0 + 0.12, PH + 4.15), (3.6, 0.2, 0.3), "stone")
    if k % 3 == 1: G.box((x + 4.9, SPAN_Y0 + 0.1, PH + 2.0), (1.6, 0.1, 2.1), "dim")          # a timetable board, lit from below
G.box((0, SPAN_Y0 + 0.15, PH + 0.3), (LONG, 0.3, 0.6), "stone")
G.box((0, SPAN_Y1 + 0.4, 4.0), (LONG, 0.8, 8.0), "brick")                                    # the far wall, beyond the tracks
for k in range(15): G.box((-LONG / 2 + 6 + k * 9.8, SPAN_Y1 - 0.02, 3.6), (2.6, 0.1, 3.4), "dim" if rnd.random() < 0.35 else "dark")
G.done(0.01)

# ---------------------------------------------------------------- the train shed: columns, arched ribs, roof and skylight
R_ = (SPAN_Y1 - SPAN_Y0) / 2; YC = (SPAN_Y0 + SPAN_Y1) / 2; RISE = 6.5
S = Build("shed", {"iron": iron, "roof": roofm, "glass": glass})
def arch(t): return YC - R_ * math.cos(math.pi * t), EAVES + RISE * math.sin(math.pi * t)
N_SEG = 18
for k in range(N_SEG):
    (y0, z0), (y1, z1) = arch(k / N_SEG), arch((k + 1) / N_SEG)
    mid, ln, tilt = ((y0 + y1) / 2, (z0 + z1) / 2), math.hypot(y1 - y0, z1 - z0), math.atan2(z1 - z0, y1 - y0)
    S.box((0, mid[0], mid[1] + 0.25), (LONG + 6, ln + 0.05, 0.08), "glass" if 6 <= k < 12 else "roof", tilt=tilt)   # glazing along the crown
    for x in range(int(-LONG / 2), int(LONG / 2) + 1, 10):
        S.box((x, mid[0], mid[1]), (0.22, ln + 0.04, 0.45), "iron", tilt=tilt)            # the ribs
    if k % 3 == 0: S.box((0, y0, z0 + 0.1), (LONG + 6, 0.12, 0.18), "iron")              # purlins along the shed
for x in range(int(-LONG / 2), int(LONG / 2) + 1, 10):
    for y in (SPAN_Y0 + 0.5, SPAN_Y1 - 0.5): S.box((x, y, EAVES / 2), (0.35, 0.35, EAVES), "iron")
    S.box((x, YC, EAVES + 0.2), (0.12, SPAN_Y1 - SPAN_Y0, 0.12), "iron")                  # a tie rod across
S.done(0.02)

# ---------------------------------------------------------------- the train: engine, tender, coaches
green = mat("engine", srgb("#23302a"), 0.35, 0.3, **{"Coat Weight": 0.6})
brass = mat("brass", srgb("#b08a4a"), 0.3, 1.0)
coach = mat("coach", srgb("#4a221c"), 0.35, 0.1, **{"Coat Weight": 0.5})
lamp_win = glow("coachwin", srgb("#e89a4e"), 0.7)
fire = glow("fire", srgb("#ff7a2a"), 6.0)
E = Build("train", {"green": green, "iron": iron, "coach": coach, "win": lamp_win, "dark": dark, "dim": dim, "roof": roofm, "fire": fire, "brass": brass})
EX = 30.0                                                                              # the engine's cab
def wheels(x, r, n, gap):
    for k in range(n):
        for s in (-0.78, 0.78):
            cyl(r, 0.1, (x + k * gap, TY + s, r + 0.22), iron, verts=28, rot=(math.pi / 2, 0, 0))
            cyl(0.12, 0.14, (x + k * gap, TY + s * 1.02, r + 0.22), brass, verts=12, rot=(math.pi / 2, 0, 0))
cyl(0.85, 7.4, (EX + 5.0, TY, 2.55), green, verts=40, rot=(0, math.pi / 2, 0))        # the boiler
cyl(0.9, 1.3, (EX + 9.2, TY, 2.55), iron, verts=40, rot=(0, math.pi / 2, 0))          # the smokebox
cyl(0.32, 1.1, (EX + 9.3, TY, 3.85), iron, r2=0.4, verts=24)                          # the chimney
cyl(0.38, 0.6, (EX + 4.2, TY, 3.5), brass, r2=0.3, verts=24)                          # the dome
cyl(0.2, 0.5, (EX + 2.2, TY, 3.5), brass, verts=16)                                   # the safety valves
wheels(EX + 1.6, 0.85, 3, 2.0); wheels(EX + 8.0, 0.45, 2, 1.3)
E.box((EX + 5.0, TY, 1.25), (9.0, 1.3, 0.5), "iron")                                  # the frames
for s in (-1, 1): E.box((EX + 5.0, TY + s * 1.05, 1.62), (9.6, 0.5, 0.06), "green")    # the running boards
E.box((EX - 0.6, TY, 2.6), (2.6, 2.7, 2.9), "green"); E.box((EX - 0.6, TY, 4.15), (3.0, 3.0, 0.2), "roof")   # the cab
for s in (-1, 1): E.box((EX - 0.4, TY + s * 1.36, 3.0), (1.0, 0.05, 0.8), "fire")     # the glow of the firebox through it
E.box((EX + 9.95, TY, 1.6), (0.2, 2.6, 0.5), "iron")                                  # the buffer beam
E.box((EX - 5.0, TY, 2.0), (5.6, 2.6, 2.0), "green"); E.box((EX - 5.0, TY, 3.1), (5.4, 2.4, 0.2), "dark")      # the tender
wheels(EX - 6.8, 0.5, 3, 1.8)
X = EX - 8.6
for c in range(4):                                                                     # coaches, behind the tender
    x1, x0 = X, X - 17.0; cx = (x0 + x1) / 2
    E.box((cx, TY, 2.35), (16.6, 2.8, 2.5), "coach"); E.box((cx, TY, 3.7), (16.8, 2.9, 0.2), "roof")
    E.box((cx, TY, 3.95), (11.0, 1.4, 0.4), "roof")                                    # the clerestory
    E.box((cx, TY, 1.0), (15.0, 1.6, 0.4), "iron")
    for k in range(9):
        wx = x0 + 1.4 + k * 1.75
        E.box((wx, TY - 1.41, 2.6), (1.15, 0.04, 0.9), "win" if rnd.random() < 0.85 else "dark")
        E.box((wx, TY + 1.41, 2.6), (1.15, 0.04, 0.9), "win" if rnd.random() < 0.85 else "dark")
    for k in range(10): E.box((x0 + 3.4 + k * 1.1, TY, 3.96), (0.6, 1.42, 0.25), "win")   # clerestory lights
    for wx in (x0 + 2.0, x1 - 2.0): wheels(wx - 1.0, 0.45, 2, 1.8)
    X = x0 - 0.6
# A second train, dark, on the far track
for c in range(5):
    cx = 55 - c * 17.6
    E.box((cx, TY + 5.2, 2.35), (16.6, 2.8, 2.5), "coach"); E.box((cx, TY + 5.2, 3.7), (16.8, 2.9, 0.2), "roof")
    for k in range(9): E.box((cx - 7.0 + k * 1.75, TY + 5.2 - 1.41, 2.6), (1.15, 0.04, 0.9), "dim" if rnd.random() < 0.25 else "dark")
E.done(0.02)

fl = Flora(rnd, seed=(3.0, 7.0))
fl.smoke(lambda f: Vector((EX + 9.3, TY, 4.4)), 14, 0.55, (0, 0, 0), total, a.fps, drift=(-1.2, 0.2), color="#cfc8bd", alpha=0.5, period=5.0)
fl.smoke(lambda f: Vector((EX + 7.6, TY - 1.1, 0.9)), 10, 0.45, (0, 0, 0), total, a.fps, drift=(-2.0, -1.4), color="#d8d2c8", alpha=0.32, period=4.0)   # steam drifting over the platform
fl.smoke(lambda f: Vector((EX + 2.2, TY, 3.9)), 6, 0.3, (0, 0, 0), total, a.fps, drift=(0.2, 0.3), color="#e2ddd4", alpha=0.35, period=3.0)

# ---------------------------------------------------------------- gas lamps, luggage, benches
post = [cyl(0.06, 3.6, (0, 0, PH + 1.8), iron, r2=0.045, verts=16), cyl(0.16, 0.4, (0, 0, PH + 0.2), iron, r2=0.08, verts=16),
        cyl(0.11, 0.42, (0, 0, PH + 3.8), glow("gas", srgb("#ffc47a"), 16.0), r2=0.18, verts=6), cyl(0.22, 0.16, (0, 0, PH + 4.1), iron, r2=0.04, verts=6)]
for k in range(9):
    x = -58 + k * 13; copy(post, (x, 0.6, 0)); lamp_light((x, 0.6, PH + 3.7), 420)
hide(post)
for k in range(6):                                                                     # lamps hung from the ribs over the tracks
    x = -50 + k * 20; cyl(0.02, 2.2, (x, YC, EAVES + RISE - 1.6), iron, verts=8); cyl(0.32, 0.5, (x, YC, EAVES + RISE - 2.9), glow("hung", srgb("#ffcf8a"), 10.0), r2=0.12, verts=12)
    lamp_light((x, YC, EAVES + RISE - 3.3), 900, (1.0, 0.72, 0.45), 0.4)
L = Build("things", {"trunk": wood("trunk", srgb("#6a4a30"), srgb("#3e2a1b")), "iron": iron, "wood": wood("bench", srgb("#5a4330"), srgb("#36281c")), "case": mat("case", srgb("#3b2a22"), 0.5)})
for k in range(int(LONG / 22)):
    x = -LONG / 2 + 12 + k * 22 + rnd.uniform(-3, 3)
    L.box((x, SPAN_Y0 + 1.1, PH + 0.45), (2.4, 0.5, 0.08), "wood"); L.box((x, SPAN_Y0 + 0.9, PH + 0.75), (2.4, 0.08, 0.6), "wood")   # a bench by the wall
for x0 in (-34.0, 8.0, 21.0):                                                          # porters' barrows piled with trunks
    L.box((x0, -0.2, PH + 0.45), (2.2, 1.0, 0.08), "iron")
    for k in range(rnd.randint(2, 4)): L.box((x0 + rnd.uniform(-0.6, 0.6), -0.2 + rnd.uniform(-0.2, 0.2), PH + 0.75 + k * 0.42), (rnd.uniform(0.8, 1.1), rnd.uniform(0.5, 0.7), 0.4), "trunk")
L.box((-11.2, 0.05, PH + 0.22), (0.6, 0.22, 0.44), "case"); L.box((-12.8, 0.35, PH + 0.2), (0.55, 0.2, 0.4), "case")   # the two men's cases
L.done(0.015)

# ---------------------------------------------------------------- people
P = People(23 + variant)
MX = -12.0                                                                             # the meeting: one waiting, two just off the train
P.add("man", MX - 0.2, -1.6, math.pi * 0.92, PH, 0.02)                                 # the man who came to meet them, back half to us
P.add("man", MX + 0.6, -0.35, math.pi * 0.08 - 0.3, PH, 0.02)
P.add("walker", MX - 1.0, -0.15, math.pi * 0.08 + 0.35, PH, 0.02)
for _ in range(22):
    x = rnd.uniform(-60, 40)
    if abs(x - MX) < 5 or x < -22: continue                                           # keep the near platform clear for the camera
    y = rnd.choice((rnd.uniform(-5.6, -3.0), rnd.uniform(-2.5, 1.6)))
    if x > EX - 12 and y > 0.5: continue
    P.add(rnd.choice(("man", "man", "walker", "woman", "woman", "docker")), x, y, rnd.uniform(-math.pi, math.pi), PH)
hide([o for st in P.stock.values() for o in st])

# ---------------------------------------------------------------- night outside the open end, light inside
sky(scene, srgb("#1a2433"), srgb("#05080c"), 0.35); sun((0.4, 0.5, -0.6), 0.25, (0.6, 0.72, 1.0), 6)
for k, (col, z) in enumerate((("#ff3b2a", 4.6), ("#3cff8a", 5.4))):                    # signal lamps out beyond the shed
    cyl(0.12, 0.2, (LONG / 2 + 28, TY + 2.0 + k * 0.4, z), glow(f"sig{k}", srgb(col), 30.0), verts=12)
bpy.ops.object.light_add(type="AREA", location=(0, YC, EAVES + RISE - 0.5)); sk = bpy.context.object   # cold light through the skylight
sk.data.energy = 900; sk.data.size = 60; sk.data.color = (0.62, 0.72, 0.95); sk.rotation_euler = (0, 0, 0); sk.scale = (2.4, 0.12, 1)
# Many lamps at full shadow detail overflow EEVEE's shadow memory and frames flash (street.py, Dec 2026): more memory,
# and no finer shadow than a lamp needs.
try: scene.eevee.shadow_pool_size = "1024"
except Exception: pass
for o in scene.objects:
    if o.type == "LIGHT" and o.data.type == "POINT":
        try: o.data.shadow_maximum_resolution = 0.02
        except Exception: pass

VIEWS = {
    "platform": (([Vector((-34, -2.4, PH + 1.55)), Vector((10, 1.2, PH + 1.6))], [Vector((-27, -2.0, PH + 1.6)), Vector((14, 1.6, PH + 1.7))]), 40, 4.5),
    "meet": (([Vector((-19.5, -3.4, PH + 1.6)), Vector((MX, -0.8, PH + 1.45))], [Vector((-16.8, -2.9, PH + 1.6)), Vector((MX, -0.8, PH + 1.5))]), 34, 2.8),
    "wide": (([Vector((-66, -3.0, 7.6)), Vector((0, 3.0, 2.2))], [Vector((-56, -2.0, 6.6)), Vector((6, 3.0, 2.4))]), 42, 8),
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["platform"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cam.data.clip_start = 0.1
cine = cinematic(scene, spec, fog=srgb("#221d18"), near=14, far=140, density=0.6, bloom=0.55, threshold=1.2, saturation=0.85,
                 lift=(0.0, 0.002, 0.005), gain=(1.05, 1.0, 0.94))
render(scene, a, frames, exposure=0.55 if cine else 0.75, raytracing=True)
