"""The chamber set in Blender: a legislative chamber, curved tiers of desks with seated faceless figures around a
rostrum, under a soft skylight, framed and moved as in remotion/src/shots/Scene3D.tsx.

    blender -b --factory-startup --python tools/render3d/chamber.py -- --spec spec.json --out dir --seconds 15 [--still 0.8]
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
from common import args, V, reset, srgb, mat, wood, finish, box, cyl, seated_figure, standing_figure, instance, camera_move, render, cinematic

a, spec = args()
scene = reset()

desk_wood = wood("desk", srgb("#5a3a22"), srgb("#2f1d10"))
tier_wood = wood("tier", srgb("#3e2818"), srgb("#24160c"))
floor_m = wood("floor", srgb("#2c1f15"), srgb("#1a120b"))
carpet = mat("carpet", srgb("#33140f"), 0.95)
stone = mat("stone", srgb("#9a8c74"), 0.7)
wall = mat("wall", srgb("#2a231d"), 0.9)
suit, suit2, skin = mat("suit", srgb("#26241f"), 0.7), mat("suit2", srgb("#35322b"), 0.7), mat("skin", srgb("#cdb8a0"), 0.6)

def ring_sector(r0, r1, a0, a1, h, m, n=64):
    """A curved tier between radii r0..r1 over angles a0..a1 (0 = three.js +z), raised to height h."""
    bm = bmesh.new(); top, bot = [], []
    outer_t, inner_t, outer_b, inner_b = [], [], [], []
    for i in range(n + 1):
        t = a0 + (a1 - a0) * i / n
        po, pi = V(r1 * math.sin(t), 0, r1 * math.cos(t)), V(r0 * math.sin(t), 0, r0 * math.cos(t))
        outer_b.append(bm.verts.new((po.x, po.y, 0))); inner_b.append(bm.verts.new((pi.x, pi.y, 0)))
        outer_t.append(bm.verts.new((po.x, po.y, h))); inner_t.append(bm.verts.new((pi.x, pi.y, h)))
    for i in range(n):
        bm.faces.new((inner_t[i], inner_t[i + 1], outer_t[i + 1], outer_t[i]))   # top
        bm.faces.new((inner_b[i], inner_b[i + 1], inner_t[i + 1], inner_t[i]))   # riser facing the centre
        bm.faces.new((outer_t[i], outer_t[i + 1], outer_b[i + 1], outer_b[i]))   # back
    for e in (0, n):
        bm.faces.new((inner_b[e], inner_t[e], outer_t[e], outer_b[e]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("tier"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("tier", me); bpy.context.collection.objects.link(o)
    return finish(o, m, bevel=0.02)

# Floor, carpet, rostrum, presiding officer
bpy.ops.mesh.primitive_plane_add(size=80); finish(bpy.context.object, floor_m)
bpy.ops.mesh.primitive_circle_add(radius=3.2, vertices=64, fill_type="NGON", location=(0, 0, 0.005)); finish(bpy.context.object, carpet)
box((3.2, 1.2, 1.2), V(0, 0.6, -1.5), desk_wood, 0.03)
box((4.5, 2.2, 0.3), V(0, 0.15, -2.6), desk_wood, 0.03)
pb, ph = standing_figure(suit, skin, "speaker")
for o in (pb, ph): o.location = V(0, 0.3, -2.6)   # fused parts have their origin at the feet

# One seated figure, then linked copies around the tiers (fast to build and render)
fig = seated_figure(suit, skin, "member"); fig2 = seated_figure(suit2, skin, "member2")
for o in (*fig, *fig2): o.hide_render = True; o.hide_viewport = True
seed = [7]
def rnd():
    seed[0] = (seed[0] * 16807) % 2147483647; return seed[0] / 2147483647
for ring in range(6):
    r, y = 5.5 + ring * 1.7, ring * 0.38
    ring_sector(r - 0.95, r + 0.75, -math.pi * 0.42, math.pi * 0.42, y + 0.05, tier_wood)
    steps = round((math.pi * 0.8 * r) / 1.05)
    for i in range(steps + 1):
        t = -math.pi * 0.4 + math.pi * 0.8 * i / steps
        dp = V((r - 0.55) * math.sin(t), y + 0.42, (r - 0.55) * math.cos(t))
        box((0.9, 0.35, 0.75), dp, desk_wood, 0.015, rotz=t)          # along the tier
        if rnd() < 0.82:
            src = fig if rnd() < 0.5 else fig2
            p = V(r * math.sin(t), y, r * math.cos(t))
            for o in instance(src, p, t + math.pi): o.hide_render = False; o.hide_viewport = False   # facing the rostrum

# Columns and a back wall around the chamber
for i in range(14):
    t = -math.pi * 0.45 + math.pi * 0.9 * i / 13; r = 17.5
    p = V(r * math.sin(t), 4.5, r * math.cos(t))
    cyl(0.45, 9, p, stone, r2=0.4, verts=32)
    cyl(0.62, 0.5, (p.x, p.y, 0.25), stone, verts=32, bevel=0.04)
    cyl(0.62, 0.5, (p.x, p.y, 9.0), stone, verts=32, bevel=0.04)
# An open-topped round wall (no lid, or it would shut out the skylight)
bpy.ops.mesh.primitive_cylinder_add(radius=19.5, depth=14, vertices=96, location=(0, 0, 7), end_fill_type="NOTHING"); w = bpy.context.object
for f in w.data.polygons: f.use_smooth = True
w.data.materials.append(wall)
w.modifiers.new("solid", "SOLIDIFY").thickness = 0.3

# Light: a large soft skylight overhead, a warm key and the room's dim fill
bpy.ops.object.light_add(type="AREA", location=V(0, 12, 4)); sky = bpy.context.object
sky.data.shape = "DISK"; sky.data.size = 14; sky.data.energy = 12000; sky.data.color = (1.0, 0.88, 0.72)
bpy.ops.object.light_add(type="SPOT", location=V(-8, 11, -6)); key = bpy.context.object
key.data.energy = 30000; key.data.spot_size = math.radians(60); key.data.spot_blend = 0.7; key.data.color = (1.0, 0.82, 0.6); key.data.shadow_soft_size = 1.5
d = (V(0, 0, 6) - key.location).normalized(); key.rotation_mode = "QUATERNION"; key.rotation_quaternion = d.to_track_quat("-Z", "Y")
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True
world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#1a1511"), 1); world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6

# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the set's first and default view; the
# planner picks the others so that a long film does not show one framing twice (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (([V(6, 6.5, 15.5), V(0, 1.4, 0)], [V(2.5, 5.2, 12.5), V(0, 1.2, -0.5)]), 35, 8),
    "rostrum": (([V(3.0, 3.6, 10.4), V(0, 1.5, -2.4)], [V(1.7, 3.2, 8.8), V(0, 1.5, -2.5)]), 26, 8),     # from a seat, at the speaker
    "speaker": (([V(1.7, 3.0, -7.0), V(0, 2.0, 7)], [V(1.1, 2.8, -5.6), V(0, 2.0, 7)]), 42, 8),          # from behind the speaker, at the house
    "members": (([V(-3.2, 1.75, 0.9), V(2.6, 1.7, 6.6)], [V(-1.4, 1.7, 1.2), V(3.4, 1.75, 6.4)]), 34, 5.6),  # along the front rows' faces
    "high": (([V(0.8, 12.5, 10.5), V(0, 0.4, 2.2)], [V(0.4, 11.2, 8.5), V(0, 0.4, 1.8)]), 48, 8),        # from the gallery
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
# Cinematic look: haze hanging in the hall, so the far tiers and columns recede under the skylight.
cine = cinematic(scene, spec, fog=srgb("#1d1712"), near=9, far=34, density=0.55, bloom=0.25, threshold=1.6)
render(scene, a, frames, exposure=0.7 if cine else 0.8)
