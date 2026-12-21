"""The study set rendered in Blender (EEVEE): a lamp-lit desk at night, optionally two seated figures, optionally a
real page lying on the desk. Same set, framing and camera move as remotion/src/shots/Scene3D.tsx, with what that
renderer lacks: bevelled edges, real materials, bounced light, soft shadows, haze and depth of field.

    blender -b --factory-startup --python tools/render3d/study.py -- \
        --spec spec.json --out out/dir --seconds 9.0 [--fps 30] [--still 0.8]

spec.json: { "people": true, "shot": "wide" | "page", "paper": "/abs/path/page.jpg" }
Writes out/dir/frame_0001.png ... (or out/dir/still.png with --still, the fraction of the move to show).
"""
import argparse, json, math, os, sys
import bpy
from mathutils import Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import cinematic, lens_for

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
ap = argparse.ArgumentParser()
ap.add_argument("--spec", required=True); ap.add_argument("--out", required=True)
ap.add_argument("--seconds", type=float, default=8.0); ap.add_argument("--fps", type=int, default=30)
ap.add_argument("--still", type=float, default=None); ap.add_argument("--samples", type=int, default=48)
ap.add_argument("--percent", type=int, default=100)  # of 1920x1080; drafts are smaller
a = ap.parse_args(argv)
spec = json.load(open(a.spec))

# Three.js is y-up with the camera's world in metres; Blender is z-up: (x, y, z) -> (x, -z, y).
def V(x, y, z): return Vector((x, -z, y))

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------------------------------------------------------------- materials
def mat(name, color, rough=0.5, metal=0.0, **extra):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    for k, v in extra.items(): b.inputs[k].default_value = v
    return m

def wood(name, base, dark):
    """Wood with a soft grain: stretched noise mixed between two browns."""
    m = mat(name, base, 0.45)
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.0, 12.0, 1.0)
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 6.0; nz.inputs["Detail"].default_value = 8.0
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].color = (*dark, 1); ramp.color_ramp.elements[1].color = (*base, 1)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m

def srgb(h):  # "#rrggbb" -> linear RGB
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)

M = {
    "desk": wood("desk", srgb("#6b4528"), srgb("#3e2615")),
    "floor": wood("floor", srgb("#3b2a1c"), srgb("#22170f")),
    "wall": mat("wall", srgb("#1f1a17"), 0.95),
    "panel": wood("panel", srgb("#3a2a1d"), srgb("#2a1d13")),
    "leather": mat("leather", srgb("#2c4433"), 0.55),
    "paper": mat("paper", srgb("#ece3cc"), 0.85),
    "brass": mat("brass", srgb("#b08d4a"), 0.25, 1.0),
    "shade": mat("shade", srgb("#174a2a"), 0.12, 0.0, **{"Transmission Weight": 0.25, "Emission Color": (*srgb("#2f8a4f"), 1), "Emission Strength": 0.08}),
    "ink": mat("ink", srgb("#101010"), 0.05, 0.0, **{"Transmission Weight": 0.3}),
    "suit": mat("suit", srgb("#26241f"), 0.7, 0.0, **{"Sheen Weight": 0.4}),
    "suit2": mat("suit2", srgb("#32302a"), 0.7, 0.0, **{"Sheen Weight": 0.4}),
    "skin": mat("skin", srgb("#cdb8a0"), 0.6),
    "chair": wood("chair", srgb("#4a2f1c"), srgb("#2b1a0e")),
}
# room "hotel": the same desk in a hotel room, so a meeting there does not read as the study: papered walls over a pale
# dado, a tall curtained window with the city's night behind it, and a frosted globe lamp instead of the green shade.
hotel = spec.get("room") == "hotel"
if hotel:
    M["wall"] = mat("wall", srgb("#3d1d20"), 0.9)
    M["panel"] = mat("panel", srgb("#b3a790"), 0.6)
    M["leather"] = mat("leather", srgb("#4a2023"), 0.55)
    M["shade"] = mat("shade", srgb("#efe6d6"), 0.25, 0.0, **{"Transmission Weight": 0.4, "Emission Color": (*srgb("#ffd6a0"), 1), "Emission Strength": 1.2})
    M["velvet"] = mat("velvet", srgb("#8c2229"), 0.85, 0.0, **{"Sheen Weight": 0.6})
    M["glass"] = mat("glass", srgb("#0a1220"), 0.1, 0.0, **{"Emission Color": (*srgb("#3f5f8f"), 1), "Emission Strength": 0.5})
    M["frame"] = mat("frame", srgb("#d6cebd"), 0.5)

# ---------------------------------------------------------------- objects
def finish(o, m, bevel=0.0, smooth=False):
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = 3; b.limit_method = "ANGLE"
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o

def box(size, at, m, bevel=0.006, rot=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object
    o.scale = size; o.rotation_euler[2] = rot
    bpy.ops.object.transform_apply(scale=True)
    return finish(o, m, bevel)

def cyl(r, h, at, m, r2=None, verts=48, bevel=0.0):
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts, location=at)
    else:
        bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h, vertices=verts, location=at)
    return finish(bpy.context.object, m, bevel, smooth=True)

def sphere(r, at, m):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=48, ring_count=24, location=at)
    return finish(bpy.context.object, m, smooth=True)

def capsule(r, length, a, b, m):
    """A rounded limb from point a to point b."""
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=32, location=(a + b) / 2)
    o = bpy.context.object; o.rotation_mode = "QUATERNION"; o.rotation_quaternion = d.to_track_quat("Z", "Y")
    finish(o, m, smooth=True)
    sphere(r, a, m); sphere(r, b, m)

# Room
bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0, 0)); finish(bpy.context.object, M["floor"])
box((14, 0.08, 12), V(0, 6.0, -3.2), M["wall"], 0)
box((14, 0.05, 0.85 if hotel else 1.1), V(0, 0.425 if hotel else 0.55, -3.14), M["panel"], 0.004)
if hotel:  # the window on the back wall, where the cameras that look across the desk see it
    wx, wy, wz, wh = -1.9, 1.75, -3.11, 1.6  # centre and height of the glass, above the dado
    box((1.2, 0.02, wh), V(wx, wy, wz), M["glass"], 0)
    for dy in (-1, 1): box((1.36, 0.07, 0.08), V(wx, wy + dy * (wh / 2 + 0.04), wz + 0.03), M["frame"], 0.004)
    for dx in (-0.64, 0.64): box((0.08, 0.07, wh + 0.16), V(wx + dx, wy, wz + 0.03), M["frame"], 0.004)
    box((0.04, 0.05, wh), V(wx, wy, wz + 0.03), M["frame"], 0.002); box((1.2, 0.05, 0.04), V(wx, wy + wh * 0.18, wz + 0.03), M["frame"], 0.002)
    box((1.5, 0.16, 0.05), V(wx, wy - wh / 2 - 0.1, wz + 0.08), M["frame"], 0.004)  # sill
    top = wy + wh / 2 + 0.3
    for side in (-1, 1):  # curtains to the floor, gathered in three folds each, and the pelmet over them
        for k, (dx, dz) in enumerate(((0.0, 0.0), (0.16, 0.05), (0.32, 0.0))):
            box((0.17, 0.08, top), V(wx + side * (0.72 + dx), top / 2, wz + 0.12 + dz), M["velvet"], 0.03)
    box((2.4, 0.18, 0.26), V(wx, top + 0.1, wz + 0.14), M["velvet"], 0.02)
    bpy.ops.object.light_add(type="AREA", location=V(wx, wy + 0.2, wz - 0.6)); night = bpy.context.object
    night.data.energy = 40; night.data.size = 1.4; night.data.color = (0.55, 0.68, 1.0)
    night.rotation_mode = "QUATERNION"; night.rotation_quaternion = (V(0, 0.8, 0) - night.location).to_track_quat("-Z", "Y")
    bpy.ops.object.light_add(type="POINT", location=V(wx, wy + 0.6, wz + 0.9)); sconce = bpy.context.object  # a dim wall light on the curtains
    sconce.data.energy = 14; sconce.data.color = (1.0, 0.7, 0.45); sconce.data.shadow_soft_size = 0.2
# Desk: top, leather inset, two pedestals with drawers and brass knobs
box((1.9, 1.0, 0.06), V(0, 0.77, 0), M["desk"], 0.01)
box((1.55, 0.7, 0.006), V(0, 0.803, 0), M["leather"], 0.002)
for x in (-0.7, 0.7):
    box((0.45, 0.9, 0.74), V(x, 0.37, 0), M["desk"], 0.008)
    for i, zc in enumerate((0.58, 0.36, 0.14)):
        box((0.38, 0.01, 0.17), V(x, zc, 0.452), M["desk"], 0.004)
        sphere(0.014, V(x, zc, 0.47), M["brass"])
# Papers; one of them the real page
def sheet(w, h, x, z, rot, m):
    bpy.ops.mesh.primitive_plane_add(size=1, location=V(x, 0.808, z)); o = bpy.context.object
    o.scale = (w, h, 1); o.rotation_euler[2] = rot; bpy.ops.object.transform_apply(scale=True)
    return finish(o, m)
sheet(0.3, 0.42, -0.42, 0.08, 0.25, M["paper"]); sheet(0.3, 0.42, 0.45, -0.05, -0.18, M["paper"])
page_w, page_h, page_m = 0.32, 0.44, M["paper"]
if spec.get("paper") and os.path.exists(spec["paper"]):
    img = bpy.data.images.load(spec["paper"])
    page_w = 0.5; page_h = 0.5 * img.size[1] / img.size[0]
    page_m = mat("page", (1, 1, 1), 0.85)
    tex = page_m.node_tree.nodes.new("ShaderNodeTexImage"); tex.image = img
    page_m.node_tree.links.new(tex.outputs["Color"], page_m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
sheet(page_w, page_h, 0.02, 0.06, 0.05, page_m)
# Lamp: brass base and stem, green glass shade, a warm bulb
cyl(0.09, 0.03, V(-0.62, 0.815, -0.3), M["brass"], bevel=0.004)
cyl(0.012, 0.38, V(-0.62, 1.0, -0.3), M["brass"])
cyl(0.16, 0.12, V(-0.62, 1.18, -0.3), M["shade"], r2=0.07)
bpy.ops.object.light_add(type="POINT", location=V(-0.62, 1.13, -0.3))
bulb = bpy.context.object; bulb.data.energy = 25; bulb.data.color = (1.0, 0.72, 0.42); bulb.data.shadow_soft_size = 0.03
# The lamp's pool of light on the desk: a soft spot from under the shade, aimed at the papers.
bpy.ops.object.light_add(type="SPOT", location=V(-0.62, 1.1, -0.3))
spot = bpy.context.object; spot.data.energy = 260; spot.data.color = (1.0, 0.74, 0.45); spot.data.spot_size = math.radians(110); spot.data.spot_blend = 0.85
spot.data.shadow_soft_size = 0.06
bpy.ops.object.empty_add(location=V(0.02, 0.8, 0.06) if spec.get("shot") == "page" else V(0.15, 0.8, 0.15)); spot_aim = bpy.context.object
sc = spot.constraints.new("TRACK_TO"); sc.target = spot_aim; sc.track_axis = "TRACK_NEGATIVE_Z"; sc.up_axis = "UP_Y"
# Light bouncing off the desk and papers onto the faces above them.
bpy.ops.object.light_add(type="AREA", location=V(0, 0.95, 0)); bounce = bpy.context.object
bounce.data.energy = 18; bounce.data.size = 1.2; bounce.data.color = (1.0, 0.8, 0.6); bounce.rotation_euler = (math.pi, 0, 0)
# A faint cool fill from the room, so the figures read against the dark
bpy.ops.object.light_add(type="AREA", location=V(3.5, 2.6, 3.2)); fill = bpy.context.object
fill.data.energy = 90; fill.data.size = 3; fill.data.color = (0.75, 0.68, 0.6)
fill.rotation_mode = "QUATERNION"; fill.rotation_quaternion = (V(0, 0.8, 0) - fill.location).to_track_quat("-Z", "Y")
cyl(0.035, 0.06, V(0.6, 0.83, 0.25), M["ink"])  # inkwell

def chair(x, z, facing):
    g = []
    box((0.5, 0.5, 0.06), V(x, 0.46, z), M["chair"], 0.01)
    back_z = z - 0.24 * facing
    box((0.5, 0.06, 0.55), V(x, 0.75, back_z), M["chair"], 0.01)
    for dx in (-0.22, 0.22):
        for dz in (-0.22, 0.22):
            box((0.045, 0.045, 0.46), V(x + dx, 0.23, z + dz), M["chair"], 0.006)

def fuse(objs, name):
    """Join a figure's parts into one body and remesh it, so the joints are smooth (no seams where parts overlap)."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); body = bpy.context.object; body.name = name
    r = body.modifiers.new("remesh", "REMESH"); r.mode = "VOXEL"; r.voxel_size = 0.009; r.use_smooth_shade = True
    sm = body.modifiers.new("smooth", "SMOOTH"); sm.iterations = 6; sm.factor = 0.6
    return body

def seated(x, z, facing, suit):
    """A faceless seated figure at a desk; facing = +1 looks towards +z (three.js), -1 towards -z."""
    before = set(bpy.data.objects)
    f = facing
    sphere(0.105, V(x, 1.36, z + 0.02 * f), M["skin"])
    capsule(0.05, 0, V(x, 1.2, z), V(x, 1.28, z + 0.01 * f), M["skin"])          # neck
    capsule(0.16, 0, V(x, 0.72, z - 0.02 * f), V(x, 1.08, z), suit)                 # torso
    for s in (-1, 1):
        capsule(0.075, 0, V(x + 0.1 * s, 0.55, z), V(x + 0.1 * s, 0.55, z + 0.42 * f), suit)            # thigh
        capsule(0.065, 0, V(x + 0.1 * s, 0.55, z + 0.42 * f), V(x + 0.1 * s, 0.08, z + 0.46 * f), suit)  # shin
        capsule(0.05, 0, V(x + 0.2 * s, 1.08, z), V(x + 0.22 * s, 0.86, z + 0.2 * f), suit)              # upper arm
        capsule(0.045, 0, V(x + 0.22 * s, 0.86, z + 0.2 * f), V(x + 0.12 * s, 0.84, z + 0.48 * f), suit) # forearm on the desk
    parts = [o for o in bpy.data.objects if o not in before]
    head = [o for o in parts if o.data.materials and o.data.materials[0] == M["skin"]]
    fuse([o for o in parts if o not in head], "body"); fuse(head, "head")

if spec.get("people"):
    # Chair backs go behind each sitter: facing +1 (towards the desk from -z) puts the back at more negative z.
    chair(0, -0.85, 1); seated(0, -0.85 + 0.08, 1, M["suit"])
    chair(0, 0.85, -1); seated(0, 0.85 - 0.08, -1, M["suit2"])

# ---------------------------------------------------------------- world, haze, camera, render
world = bpy.data.worlds.new("world"); scene.world = world; world.use_nodes = True
wn = world.node_tree.nodes; wn["Background"].inputs["Color"].default_value = (0.006, 0.005, 0.004, 1)
# No in-scene haze: it needs many samples to render clean; the video adds its own vignette and grain.

close = spec.get("shot") == "page"
# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the set's first and default view; the
# planner picks the others so that a long film does not show one framing twice (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (([V(4.2, 3.2, 1.6), V(0, 0.8, 0)], [V(3.1, 2.5, 0.9), V(0, 0.82, 0)]), 35, 4.0),
    "lamp": (([V(0.62, 1.38, 0.1), V(-0.5, 0.95, -0.16)], [V(0.34, 1.24, 0.06), V(-0.55, 0.97, -0.2)]), 36, 5.6),         # the lamp and the papers
    "over": (([V(1.5, 1.95, 1.75), V(-0.22, 0.98, -0.3)], [V(1.22, 1.8, 1.55), V(-0.24, 0.98, -0.34)]), 32, 5.6),          # over one shoulder at the other
    "desk": (([V(1.75, 1.06, 0.28), V(0.0, 0.92, 0)], [V(1.38, 1.0, 0.12), V(-0.05, 0.92, 0)]), 34, 4.0),                    # low along the desk, at the hands
    "high": (([V(0.9, 4.6, 0.9), V(0, 0.7, 0)], [V(0.45, 3.9, 0.5), V(0, 0.75, 0)]), 34, 8.0),                              # from the ceiling
    "far": (([V(6.2, 1.7, 2.5), V(0, 1.0, 0)], [V(5.3, 1.6, 2.0), V(0, 1.0, 0)]), 30, 5.6),                                  # a small pool of light in the dark
}
path, lens, stop = (([V(0.55, 1.55, 0.95), V(0.02, 0.8, 0.06)], [V(0.2, 1.12, 0.42), V(0.02, 0.8, 0.04)]), 35, 11.0) if close else VIEWS.get(spec.get("view"), VIEWS["wide"])
bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam
cam.data.sensor_fit = "VERTICAL"; cam.data.angle_y = lens_for(lens, spec.get("tall"))
bpy.ops.object.empty_add(location=path[0][1]); aim = bpy.context.object
track = cam.constraints.new("TRACK_TO"); track.target = aim; track.track_axis = "TRACK_NEGATIVE_Z"; track.up_axis = "UP_Y"
# A page must stay readable: deep focus close up; a little depth of field on the wide room.
cam.data.dof.use_dof = True; cam.data.dof.focus_object = aim; cam.data.dof.aperture_fstop = stop

frames = max(1, round(a.seconds * a.fps))
scene.frame_start, scene.frame_end = 1, frames
scene.render.fps = a.fps
def ease(u): return 0.5 - 0.5 * math.cos(math.pi * u)
for f in range(1, frames + 1):
    u = ease((f - 1) / max(1, frames - 1))
    cam.location = path[0][0].lerp(path[1][0], u); cam.keyframe_insert("location", frame=f)
    aim.location = path[0][1].lerp(path[1][1], u); aim.keyframe_insert("location", frame=f)

for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
    try: scene.render.engine = engine; break
    except TypeError: continue
ee = scene.eevee
for k, v in {"taa_render_samples": a.samples, "use_raytracing": False, "use_shadows": True, "shadow_ray_count": 2, "shadow_step_count": 8,
             "use_gtao": True, "gtao_distance": 0.6}.items():
    try: setattr(ee, k, v)
    except Exception: pass
try: ee.ray_tracing_options.resolution_scale = "1"
except Exception: pass
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = (*((1080, 1920) if spec.get("tall") else (1920, 1080)), a.percent)
scene.render.use_motion_blur = True
# Cinematic look: a warm haze that swallows the back of the room (light on the page shot, so the text stays sharp).
cine = cinematic(scene, spec, fog=srgb("#120d09"), near=2.5, far=9.0, density=0.08 if close else 0.2,
                 bloom=0.55 if close else 0.9, threshold=0.4, dispersion=0.003 if close else 0.006)
scene.view_settings.view_transform = "AgX"
try: scene.view_settings.look = scene.get("_look", "AgX - Medium High Contrast")
except Exception: pass
scene.view_settings.exposure = 1.7 if close else 1.1
scene.render.image_settings.file_format = "PNG"
os.makedirs(a.out, exist_ok=True)
if a.still is not None:
    scene.frame_set(max(1, round(1 + a.still * (frames - 1))))
    scene.render.filepath = os.path.join(a.out, "still.png"); bpy.ops.render.render(write_still=True)
else:
    scene.render.filepath = os.path.join(a.out, "frame_"); bpy.ops.render.render(animation=True)
