"""The warship set in Blender: one to three gunboats of about 1900 (white hull, buff funnel and masts, wooden deck)
on an animated sea at low sun, framed and moved as in remotion/src/shots/Scene3D.tsx.

    blender -b --factory-startup --python tools/render3d/warship.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json: { "ships": 2 }
"""
import math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
from common import args, V, reset, srgb, mat, wood, finish, box, cyl, camera_move, render, cinematic

a, spec = args()
scene = reset()

white, buff, black = mat("white", srgb("#d8d3c4"), 0.55), mat("buff", srgb("#c49b5f"), 0.5), mat("black", srgb("#1c1b19"), 0.6)
deck = wood("deck", srgb("#a8885f"), srgb("#7a6142"), scale=(1.0, 30.0, 1.0))

def hull(length=70.0, beam=10.0, depth=6.0):
    """A hull lofted from stations: full amidships, fine at the bow (+x), a little rounded at the stern."""
    bm = bmesh.new(); rings = []
    xs = [i / 40 for i in range(41)]
    for u in xs:
        x = -length / 2 + u * length
        if u > 0.72: w = beam / 2 * max(0.02, 1 - ((u - 0.72) / 0.28) ** 1.6)    # bow
        elif u < 0.08: w = beam / 2 * (0.86 + 0.14 * u / 0.08)                   # stern
        else: w = beam / 2
        top, wl, bilge, keel = depth * 0.55, 0.0, -depth * 0.35, -depth * 0.45
        sec = [(w, top), (w * 0.98, wl), (w * 0.8, bilge), (0.0, keel), (-w * 0.8, bilge), (-w * 0.98, wl), (-w, top)]
        rings.append([bm.verts.new((x, y, z)) for (y, z) in sec])
    # Sides: white above the waterline, black below (the boot topping shows as a dark line at the water).
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(len(r0) - 1):
            f = bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i])); f.material_index = 0 if i in (0, 5) else 1
            f.smooth = True
        # The deck: the hull's own top, so it follows the bow.
        d = bm.faces.new((r0[-1], r0[0], r1[0], r1[-1])); d.material_index = 2
    bm.faces.new(rings[0]).material_index = 0
    me = bpy.data.meshes.new("hull"); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new("hull", me); bpy.context.collection.objects.link(o)
    for m in (white, black, deck): o.data.materials.append(m)
    o.modifiers.new("weld", "WELD")
    return o, beam

def gunboat(x, y, rot):
    parts = []
    h, beam = hull(); parts.append(h)
    # bulwarks along the deck edge, stopping where the bow narrows
    box((48, 0.18, 0.9), (-8, beam / 2 - 0.1, 3.75), white, 0.04); parts.append(bpy.context.object)
    box((48, 0.18, 0.9), (-8, -beam / 2 + 0.1, 3.75), white, 0.04); parts.append(bpy.context.object)
    box((18, 7, 2.6), (-4, 0, 4.8), white, 0.12); parts.append(bpy.context.object)                           # deckhouse
    box((5, 6, 2.2), (7, 0, 7.2), white, 0.1); parts.append(bpy.context.object)                              # bridge
    box((8, 5.5, 2.0), (-20, 0, 4.6), white, 0.1); parts.append(bpy.context.object)                          # aft deckhouse
    parts.append(cyl(1.4, 11, (-2, 0, 10.5), buff, r2=1.3))                                                  # funnel
    parts.append(cyl(1.36, 1.2, (-2, 0, 16.4), black))
    for mx in (16, -20):
        parts.append(cyl(0.28, 22, (mx, 0, 14), buff, r2=0.2, verts=16))                                     # masts
        parts.append(cyl(0.14, 9, (mx, 0, 19), buff, verts=12, rot=(math.pi / 2, 0, 0)))                     # yards (across the ship)
    parts.append(cyl(0.5, 5, (20, 0, 5.2), black, r2=0.4, verts=16, rot=(0, math.pi / 2, 0)))                # forward gun
    for vx in (-8, 2):
        parts.append(cyl(0.45, 2.2, (vx, 3.2, 4.6), white, verts=16))                                         # ventilators
    root = bpy.data.objects.new("ship", None); bpy.context.collection.objects.link(root)
    for p in parts: p.parent = root
    root.location = (x, y, 0.4); root.rotation_euler = (0, 0, rot)
    return root

n = max(1, min(3, int(spec.get("ships", 2))))
for i in range(n):
    p = V(-i * 95, 0, -i * 70)
    gunboat(p.x, p.y, 0.12)

# The sea: Blender's ocean simulation, gently moving through the shot.
bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0)); sea = bpy.context.object
oc = sea.modifiers.new("ocean", "OCEAN"); oc.geometry_mode = "GENERATE"; oc.size = 6.0; oc.spatial_size = 120; oc.repeat_x = oc.repeat_y = 14
oc.resolution = 14 if a.percent >= 100 else 7   # simulating the sea is most of the render time; a draft gets a coarser one
oc.wave_scale = 2.2; oc.choppiness = 1.1; oc.wind_velocity = 12; oc.wave_alignment = 0.25
sea.location = (-200, 200, 0)
water = mat("water", srgb("#2c3a40"), 0.14, 0.0, **{"IOR": 1.33, "Specular IOR Level": 0.6})
if spec.get("look") != "clean": water.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.24
finish(sea, water, smooth=True)
fps = a.fps
oc.time = 1.0; oc.keyframe_insert("time", frame=1)
oc.time = 1.0 + a.seconds; oc.keyframe_insert("time", frame=max(2, round(a.seconds * fps)))

# Sky: a warm low-sun gradient, reflected by the water; the sun behind the ships. The cinematic look swaps it for a
# low overcast: a dark slate sky, the sun a soft glow behind cloud (no disc), cold light.
moody = spec.get("look") != "clean"
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True; nt = world.node_tree
tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); ramp = nt.nodes.new("ShaderNodeValToRGB")
nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"]); nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
ramp.color_ramp.elements[0].position = 0.5; ramp.color_ramp.elements[0].color = (*srgb("#8d9294" if moody else "#e8cfa8"), 1)
ramp.color_ramp.elements[1].position = 0.75; ramp.color_ramp.elements[1].color = (*srgb("#353b40" if moody else "#7c7a76"), 1)
nt.links.new(ramp.outputs["Color"], nt.nodes["Background"].inputs["Color"]); nt.nodes["Background"].inputs["Strength"].default_value = 0.9 if moody else 1.4
bpy.ops.object.light_add(type="SUN", location=(0, 0, 50)); sun = bpy.context.object
sun.data.energy = 2.2 if moody else 3.5; sun.data.color = (0.92, 0.95, 1.0) if moody else (1.0, 0.82, 0.62); sun.data.angle = math.radians(9 if moody else 2)
d = (Vector((0, 0, 0)) - (V(-250, 520, 260) if moody else V(-400, 90, -600))).normalized()   # overcast: light from high and aside
sun.rotation_mode = "QUATERNION"; sun.rotation_quaternion = d.to_track_quat("-Z", "Y")
bpy.ops.mesh.primitive_uv_sphere_add(radius=40, location=V(-1300, 220, -2000)); disc = bpy.context.object
glow = mat("sun", (1, 0.9, 0.75), 1.0, 0.0, **{"Emission Color": (1, 0.88, 0.7, 1), "Emission Strength": 8.0}); finish(disc, glow)
disc.hide_render = moody

# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the set's first and default view; the
# planner picks the others so that a long film does not show one framing twice (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (([V(80, 22, 140), V(-35, 4, -30)], [V(20, 18, 118), V(-50, 5, -35)]), 28, 11),
    "bow": (([V(86, 4.5, 34), V(8, 8, -4)], [V(70, 4.0, 25), V(6, 8, -4)]), 32, 11),                     # low on the water, the bow coming at us
    "broadside": (([V(34, 7, 74), V(16, 8, 0)], [V(-22, 7, 74), V(-10, 8, 0)]), 30, 11),                 # gliding along her side
    "high": (([V(70, 92, 120), V(-30, 0, -25)], [V(30, 80, 105), V(-45, 0, -35)]), 32, 11),              # looking down on the fleet
    "horizon": (([V(-60, 6, 175), V(-98, 26, -70)], [V(-95, 6, 160), V(-104, 26, -70)]), 46, 11),           # dark shapes far out
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, fps, fstop=stop)
# Cinematic look: a cold sea haze that thickens with distance (the far ship and the sky fade into it).
cine = cinematic(scene, spec, fog=srgb("#3c4347"), near=60, far=600, density=0.7, bloom=0.25, threshold=1.0, saturation=0.62,
                 lift=(0.0, 0.002, 0.004), gain=(1.0, 1.0, 0.98))
render(scene, a, frames, exposure=0.0 if cine else 0.6, raytracing=True)
