"""Gold in Blender: a close-up of a fortune on a strongroom table: stacked bars, canvas sacks of coin, one spilled open,
stacks and scattered coins, under a warm lamp in the dark (a price paid in gold, a treasury, a ransom).

    blender -b --factory-startup --python tools/render3d/gold.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "view":    "push" (slowly in over the table) | "slide" (along the bars) | "top" (from above)
  "variant": 0, 1, 2 ... another heap

Blender's own axes: x across, y away from the camera, z up, in metres."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, noise
from common import args, reset, srgb, mat, wood, finish, cyl, camera_move, render, cinematic
from kit import Build, plaster, glow

a, spec = args()
scene = reset()
variant = max(0, int(spec.get("variant") or 0))
rnd = random.Random(1000 + 97 * variant)

goldm = mat("gold", srgb("#d9a83c"), 0.22, 1.0)
N, L, b = goldm.node_tree.nodes, goldm.node_tree.links, goldm.node_tree.nodes["Principled BSDF"]
nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 40; nz.inputs["Detail"].default_value = 6
rr = N.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value, rr.inputs["To Max"].default_value = 0.14, 0.34; L.new(nz.outputs["Fac"], rr.inputs["Value"]); L.new(rr.outputs["Result"], b.inputs["Roughness"])
coinm = mat("coin", srgb("#e0b04a"), 0.28, 1.0)
canvas = plaster("sack", srgb("#a08c66"), 0.3, 0.95)
cord = mat("cord", srgb("#5a4630"), 0.8)
table = wood("table", srgb("#6a4326"), srgb("#3a2414"), (1, 14, 1))
wall = plaster("wall", srgb("#2a2420"), 0.3, 0.95)
iron = mat("iron", srgb("#1b1c1e"), 0.45, 0.7)

# ---------------------------------------------------------------- the room: a heavy table, a wall, a safe door in the dark
T = Build("room", {"table": table, "wall": wall, "iron": iron})
T.box((0, 0.4, -0.04), (3.2, 1.8, 0.08), "table"); T.box((0, 0.4, -0.42), (3.0, 1.6, 0.7), "table")
T.box((0, 2.8, 1.0), (8, 0.2, 4), "wall"); T.box((1.7, 2.66, 0.9), (1.4, 0.1, 1.8), "iron")
T.done(0.01)
bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 0, -0.78)); finish(bpy.context.object, wall)

# ---------------------------------------------------------------- bars: trapezoids, stacked in courses that cross
B = Build("bars", {"g": goldm})
def bar(x, y, z, rot):
    B.roof(-0.125, 0.125, -0.06, 0.06, 0, 0.045, "g", 0.012, 0.012)                     # placed below by a transform
    n = 8 * 6 * 0 + len(B.v) - 8
    c, s_ = math.cos(rot), math.sin(rot)
    for i in range(n, n + 8):
        vx, vy, vz = B.v[i]; B.v[i] = (x + vx * c - vy * s_, y + vx * s_ + vy * c, z + vz)
base = Vector((-0.42, 0.32, 0.0))
for course in range(5):
    k = 5 - course; rot = 0.0 if course % 2 == 0 else math.pi / 2
    for i in range(k):
        for j in range(2 if course % 2 == 0 else 1):
            off = Vector(((i - (k - 1) / 2) * (0.13 if rot else 0.26), (j - 0.5) * 0.13 if rot == 0 else 0, course * 0.046))
            bar(base.x + off.x + rnd.uniform(-.004, .004), base.y + off.y + rnd.uniform(-.004, .004), off.z, rot + rnd.uniform(-.02, .02))
for x, y, r in ((0.05, 0.05, 0.35), (0.25, 0.12, -0.2)):                                   # two lying loose in front
    bar(x, y, 0.0, r)
B.done(0.004)


# ---------------------------------------------------------------- sacks of coin
def sack(at, size, open_=False):
    """A canvas sack lathed round: a full belly slumped on the table, a neck gathered in folds and tied (or opened out)."""
    H, R, A = 1.3 * size, size, 48; seed = Vector((at[0] * 13, at[1] * 7, 0))
    def r(h):
        if h < 0.08: return R * (0.55 + 0.45 * math.sin(h / 0.08 * math.pi / 2))
        if h < 0.55: return R * (1.0 + 0.06 * math.sin(h * 6))
        if open_: return R * (1.0 - 0.35 * (h - 0.55) / 0.45)
        if h < 0.82: t = (h - 0.55) / 0.27; return R * (1.0 - 0.8 * t * t * (3 - 2 * t))
        return R * (0.2 + 0.16 * (h - 0.82) / 0.18)
    bm = bmesh.new(); rings = []
    for i in range(41):
        h = i / 40; ring = []
        for j in range(A):
            t = j / A * math.tau; fold = 1 + (0.1 if h > 0.6 else 0.02) * math.sin(t * (14 if h > 0.6 else 5) + h * 3) + 0.06 * noise.noise(Vector((math.cos(t), math.sin(t), h * 3)) * 2 + seed)
            ring.append(bm.verts.new((at[0] + math.cos(t) * r(h) * fold, at[1] + math.sin(t) * r(h) * fold * 0.9, h * H * (0.9 if h < 0.5 else 1.0))))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(A): bm.faces.new((r0[j], r0[(j + 1) % A], r1[(j + 1) % A], r1[j]))
    bm.faces.new(list(reversed(rings[0])))
    me = bpy.data.meshes.new("sack"); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new("sack", me); bpy.context.collection.objects.link(o); finish(o, canvas, smooth=True)
    if not open_: cyl(R * 0.21, size * 0.06, (at[0], at[1], 0.8 * H), cord, verts=32)       # the cord at the neck
    return H
sack((0.55, 0.62), 0.17); sack((0.86, 0.5), 0.15); mouth = sack((0.28, 0.82), 0.16, open_=True)

# ---------------------------------------------------------------- coins: stacks, a spill from the open sack, a scatter
bpy.ops.mesh.primitive_cylinder_add(radius=0.017, depth=0.0028, vertices=32); coin = bpy.context.object; finish(coin, coinm, 0.0006, smooth=True); coin.hide_render = True
def put(x, y, z, tilt=0.0):
    c = bpy.data.objects.new("coin", coin.data); bpy.context.collection.objects.link(c); c.location = (x, y, z); c.rotation_euler = (tilt, rnd.uniform(-tilt, tilt), rnd.uniform(0, 6)); return c
for sx, sy, n in ((-0.02, 0.2, 14), (0.02, 0.24, 9), (0.11, 0.21, 18), (0.07, 0.29, 6), (-0.1, 0.12, 11), (0.42, 0.28, 12)):
    for k in range(n): put(sx + rnd.gauss(0, .0008), sy + rnd.gauss(0, .0008), 0.0014 + k * 0.0029)
for _ in range(420):                                                                           # spilled out of the open sack, thinning away from it
    d, ang = 0.02 + 0.32 * rnd.random() ** 1.7, rnd.uniform(-2.6, -0.2); x, y = 0.28 + d * math.cos(ang), 0.82 + d * math.sin(ang) * 0.8
    z = 0.0014 + max(0.0, 0.05 - d * 0.16) * rnd.random()
    put(x, y, z, rnd.uniform(0, 0.35) if z > 0.004 else rnd.uniform(0, 0.08))
for _ in range(60): put(rnd.uniform(-0.6, 0.9), rnd.uniform(-0.15, 0.25), 0.0014, rnd.uniform(0, 0.06))
for _ in range(90):                                                                            # the open sack's mouth, brimming
    r_, ang = 0.06 * rnd.random() ** 0.5, rnd.uniform(0, 6.3); put(0.28 + r_ * 1.4 * math.cos(ang), 0.82 + r_ * 1.2 * math.sin(ang), mouth * 0.93 + rnd.uniform(0, 0.025), rnd.uniform(0.2, 0.9))

# ---------------------------------------------------------------- light: one warm lamp, a cold rim, dark everywhere else
w = bpy.data.worlds.new("world"); scene.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.004, 0.0035, 0.003, 1)
bpy.ops.object.light_add(type="SPOT", location=(-0.9, -0.6, 1.9)); key = bpy.context.object; key.data.energy = 520; key.data.color = (1.0, 0.78, 0.5); key.data.spot_size = math.radians(55); key.data.spot_blend = 0.7; key.data.shadow_soft_size = 0.25
key.rotation_mode = "QUATERNION"; key.rotation_quaternion = (Vector((0.15, 0.45, 0.05)) - key.location).to_track_quat("-Z", "Y")
bpy.ops.object.light_add(type="AREA", location=(1.6, 1.8, 0.9)); rim = bpy.context.object; rim.data.energy = 60; rim.data.size = 1.2; rim.data.color = (0.7, 0.8, 1.0)
rim.rotation_mode = "QUATERNION"; rim.rotation_quaternion = (Vector((0.3, 0.4, 0.1)) - rim.location).to_track_quat("-Z", "Y")
bpy.ops.object.light_add(type="AREA", location=(0.2, -1.2, 0.6)); fill = bpy.context.object; fill.data.energy = 8; fill.data.size = 2; fill.data.color = (1.0, 0.85, 0.7)
fill.rotation_mode = "QUATERNION"; fill.rotation_quaternion = (Vector((0.2, 0.4, 0.05)) - fill.location).to_track_quat("-Z", "Y")

VIEWS = {
    "push": (([Vector((-0.55, -0.95, 0.42)), Vector((0.12, 0.42, 0.06))], [Vector((-0.32, -0.6, 0.3)), Vector((0.15, 0.45, 0.06))]), 34, 2.2),
    "slide": (([Vector((-0.95, -0.35, 0.16)), Vector((-0.4, 0.32, 0.08))], [Vector((0.2, -0.45, 0.16)), Vector((0.3, 0.5, 0.08))]), 34, 2.0),
    "top": (([Vector((0.1, -0.1, 1.5)), Vector((0.2, 0.45, 0.0))], [Vector((0.15, 0.05, 1.15)), Vector((0.2, 0.45, 0.0))]), 34, 4.0),
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["push"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cine = cinematic(scene, spec, fog=srgb("#0b0908"), near=1.2, far=4.0, density=0.5, bloom=0.5, threshold=0.9, saturation=0.92,
                 lift=(0.0, 0.001, 0.003), gain=(1.05, 1.0, 0.92))
render(scene, a, frames, exposure=0.2 if cine else 0.4, raytracing=True)
