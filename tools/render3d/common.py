"""Shared pieces for the Blender sets (warship.py, chamber.py): arguments, materials, shapes, fused faceless
figures, the camera move and the EEVEE render settings. Coordinates are given as in the three.js sets (y up) and
converted with V(); see study.py for the conventions."""
import argparse, json, math, os, sys
import bpy
import bmesh
from mathutils import Vector


def args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    ap = argparse.ArgumentParser()
    ap.add_argument("--spec", required=True); ap.add_argument("--out", required=True)
    ap.add_argument("--seconds", type=float, default=8.0); ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--still", type=float, default=None); ap.add_argument("--samples", type=int, default=48)
    ap.add_argument("--percent", type=int, default=100)  # of 1920x1080; drafts are smaller
    a = ap.parse_args(argv)
    spec = json.load(open(a.spec))
    global TALL
    TALL = bool(spec.get("tall"))   # a Short: 1080x1920
    return a, spec


TALL = False
def lens_for(fov_deg, tall):
    """The vertical angle of view: wider in a tall frame, so the sides of the scene are not all lost."""
    return 2 * math.atan(math.tan(math.radians(fov_deg) / 2) * 1.5) if tall else math.radians(fov_deg)


def V(x, y, z):  # three.js (x, y up, z) -> Blender (x, y, z up)
    return Vector((x, -z, y))


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c)


def mat(name, color, rough=0.5, metal=0.0, **extra):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1); b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    for k, v in extra.items(): b.inputs[k].default_value = v
    return m


def wood(name, base, dark, scale=(1.0, 12.0, 1.0)):
    m = mat(name, base, 0.45); nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    tc = nt.nodes.new("ShaderNodeTexCoord"); mp = nt.nodes.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = scale
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 6.0; nz.inputs["Detail"].default_value = 8.0
    ramp = nt.nodes.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].color = (*dark, 1); ramp.color_ramp.elements[1].color = (*base, 1)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"]); nt.links.new(mp.outputs["Vector"], nz.inputs["Vector"])
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"]); nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m


def finish(o, m, bevel=0.0, smooth=False, segments=3):
    o.data.materials.append(m)
    if bevel:
        b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = segments; b.limit_method = "ANGLE"
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o


def box(size, at, m, bevel=0.006, rotz=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at); o = bpy.context.object
    o.scale = size; o.rotation_euler[2] = rotz; bpy.ops.object.transform_apply(scale=True)
    return finish(o, m, bevel)


def cyl(r, h, at, m, r2=None, verts=48, bevel=0.0, rot=None):
    if r2 is None: bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=h, vertices=verts, location=at)
    else: bpy.ops.mesh.primitive_cone_add(radius1=r, radius2=r2, depth=h, vertices=verts, location=at)
    o = bpy.context.object
    if rot: o.rotation_euler = rot
    return finish(o, m, bevel, smooth=True)


def sphere(r, at, m):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=32, ring_count=16, location=at)
    return finish(bpy.context.object, m, smooth=True)


def capsule(r, a, b, m):
    a, b = Vector(a), Vector(b); d = b - a
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=24, location=(a + b) / 2)
    o = bpy.context.object; o.rotation_mode = "QUATERNION"; o.rotation_quaternion = d.to_track_quat("Z", "Y")
    finish(o, m, smooth=True); sphere(r, a, m); sphere(r, b, m)


def fuse(objs, name, voxel=0.01):
    """Join parts into one body and remesh it, so joints are smooth; the modifiers are applied."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); body = bpy.context.object; body.name = name
    r = body.modifiers.new("remesh", "REMESH"); r.mode = "VOXEL"; r.voxel_size = voxel; r.use_smooth_shade = True
    sm = body.modifiers.new("smooth", "SMOOTH"); sm.iterations = 6; sm.factor = 0.6
    bpy.ops.object.convert(target="MESH")
    # The origin goes to the world origin (the figure's feet), so placing and rotating a figure is simple.
    bpy.context.scene.cursor.location = (0, 0, 0); bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return body


def seated_figure(suit, skin, name="figure"):
    """A faceless seated figure at the origin, seat height 0.48 m, facing three.js +z; returns (body, head)."""
    before = set(bpy.data.objects)
    capsule(0.05, V(0, 1.2, 0), V(0, 1.28, 0.01), skin)
    capsule(0.16, V(0, 0.72, -0.02), V(0, 1.08, 0), suit)
    for s in (-1, 1):
        capsule(0.075, V(0.1 * s, 0.55, 0), V(0.1 * s, 0.55, 0.42), suit)
        capsule(0.065, V(0.1 * s, 0.55, 0.42), V(0.1 * s, 0.08, 0.46), suit)
        capsule(0.05, V(0.2 * s, 1.08, 0), V(0.22 * s, 0.86, 0.2), suit)
        capsule(0.045, V(0.22 * s, 0.86, 0.2), V(0.12 * s, 0.84, 0.44), suit)
    parts = [o for o in bpy.data.objects if o not in before]
    neck = [o for o in parts if o.data.materials[0] == skin]   # picked out before the body's parts are joined away
    body = fuse([o for o in parts if o.data.materials[0] == suit], name + "_body")
    head = fuse([sphere(0.105, V(0, 1.36, 0.02), skin), *neck], name + "_head", voxel=0.008)
    return body, head


def standing_figure(suit, skin, name="standing"):
    before = set(bpy.data.objects)
    capsule(0.05, V(0, 1.47, 0), V(0, 1.55, 0), skin)
    capsule(0.17, V(0, 0.98, 0), V(0, 1.38, 0), suit)
    for s in (-1, 1):
        capsule(0.075, V(0.09 * s, 0.08, 0), V(0.09 * s, 0.86, 0), suit)
        capsule(0.05, V(0.25 * s, 1.36, 0), V(0.27 * s, 0.9, 0.04), suit)
    parts = [o for o in bpy.data.objects if o not in before]
    neck = [o for o in parts if o.data.materials[0] == skin]   # picked out before the body's parts are joined away
    body = fuse([o for o in parts if o.data.materials[0] == suit], name + "_body")
    head = fuse([sphere(0.11, V(0, 1.66, 0), skin), *neck], name + "_head", voxel=0.008)
    return body, head


def instance(objs, at, rot_three_y):
    """Linked copies of a figure placed at a three.js position with a three.js y rotation (Blender z rotation)."""
    out = []
    for o in objs:
        c = bpy.data.objects.new(o.name + "_i", o.data); bpy.context.collection.objects.link(c)
        c.location = Vector(at) + o.location.copy()
        c.rotation_euler = (0, 0, rot_three_y)
        # rotate the offset of the part around the figure's origin
        off = o.location.copy(); ca, sa = math.cos(rot_three_y), math.sin(rot_three_y)
        c.location = Vector(at) + Vector((off.x * ca - off.y * sa, off.x * sa + off.y * ca, off.z))
        out.append(c)
    return out


def camera_move(scene, path, fov_deg, seconds, fps, fstop=5.6, lens_shift=0.0):
    bpy.ops.object.camera_add(); cam = bpy.context.object; scene.camera = cam
    cam.data.sensor_fit = "VERTICAL"; cam.data.angle_y = lens_for(fov_deg, TALL); cam.data.clip_end = 8000
    cam.data.shift_y = lens_shift
    bpy.ops.object.empty_add(location=path[0][1]); aim = bpy.context.object
    t = cam.constraints.new("TRACK_TO"); t.target = aim; t.track_axis = "TRACK_NEGATIVE_Z"; t.up_axis = "UP_Y"
    cam.data.dof.use_dof = True; cam.data.dof.focus_object = aim; cam.data.dof.aperture_fstop = fstop
    frames = max(1, round(seconds * fps))
    scene.frame_start, scene.frame_end = 1, frames; scene.render.fps = fps
    for f in range(1, frames + 1):
        u = 0.5 - 0.5 * math.cos(math.pi * (f - 1) / max(1, frames - 1))
        cam.location = path[0][0].lerp(path[1][0], u); cam.keyframe_insert("location", frame=f)
        aim.location = path[0][1].lerp(path[1][1], u); aim.keyframe_insert("location", frame=f)
    return cam, frames


def render(scene, a, frames, exposure=1.0, raytracing=False):
    for engine in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
        try: scene.render.engine = engine; break
        except TypeError: continue
    for k, v in {"taa_render_samples": a.samples, "use_raytracing": raytracing, "use_shadows": True, "shadow_ray_count": 2,
                 "shadow_step_count": 8, "use_gtao": True, "gtao_distance": 0.8}.items():
        try: setattr(scene.eevee, k, v)
        except Exception: pass
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = (*((1080, 1920) if TALL else (1920, 1080)), a.percent)
    scene.render.use_motion_blur = True
    scene.view_settings.view_transform = "AgX"
    try: scene.view_settings.look = scene.get("_look", "AgX - Medium High Contrast")   # cinematic() asks for more contrast
    except Exception: pass
    scene.view_settings.exposure = exposure
    scene.render.image_settings.file_format = "PNG"
    os.makedirs(a.out, exist_ok=True)
    if a.still is not None:
        scene.frame_set(max(1, round(1 + a.still * (frames - 1))))
        scene.render.filepath = os.path.join(a.out, "still.png"); bpy.ops.render.render(write_still=True)
    else:
        scene.render.filepath = os.path.join(a.out, "frame_"); bpy.ops.render.render(animation=True)


# ---------------------------------------------------------------- the cinematic look
# Depth haze, bloom, a slight lens fringe and a film grade (teal-leaning shadows, warm highlights, less saturation),
# built in the compositor from the depth pass: no volumetrics, so no grain or flicker. A set calls this before
# render(); a spec with "look": "clean" keeps the plain look. Blender 5 keeps the compositor in a node group.
# Sockets by identifier (Blender 5 repeats display names, e.g. a Mix node's three "A" inputs).
def In(node, key): return next(x for x in node.inputs if x.identifier == key or x.name == key)
def Out(node, key): return next(x for x in node.outputs if x.identifier == key or x.name == key)


def cinematic(scene, spec, fog=(0.02, 0.02, 0.02), near=5.0, far=40.0, density=0.6, bloom=0.3, threshold=0.85,
              saturation=0.82, lift=(0.0, 0.0012, 0.0028), gain=(1.05, 1.0, 0.92), dispersion=0.006, look="AgX - High Contrast"):
    if (spec or {}).get("look") == "clean":
        return False
    scene.view_layers[0].use_pass_z = True
    g = bpy.data.node_groups.new("cinematic", "CompositorNodeTree")
    g.interface.new_socket("Image", in_out="OUTPUT", socket_type="NodeSocketColor")
    scene.compositing_node_group = g
    N, L = g.nodes, g.links
    rl = N.new("CompositorNodeRLayers")
    depth = next(o for o in rl.outputs if o.name in ("Depth", "Z"))
    mr = N.new("ShaderNodeMapRange"); mr.clamp = True
    for k, v in (("From Min", near), ("From Max", far), ("To Min", 0.0), ("To Max", density)): mr.inputs[k].default_value = v
    L.new(depth, In(mr, "Value"))
    mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MIX"
    L.new(Out(mr, "Result"), In(mix, "Factor_Float"))
    L.new(Out(rl, "Image"), In(mix, "A_Color"))
    In(mix, "B_Color").default_value = (*fog, 1.0)
    glare = N.new("CompositorNodeGlare")
    In(glare, "Type").default_value = "Bloom"
    In(glare, "Quality").default_value = "High"
    In(glare, "Highlights Threshold").default_value = threshold
    In(glare, "Strength").default_value = bloom
    In(glare, "Size").default_value = 0.8
    L.new(Out(mix, "Result_Color"), In(glare, "Image"))
    lens = N.new("CompositorNodeLensdist")
    In(lens, "Dispersion").default_value = dispersion
    In(lens, "Fit").default_value = True
    L.new(Out(glare, "Image"), In(lens, "Image"))
    # Grade: warm the image by a gain colour (a multiply), then lift the blacks a touch towards teal (an add).
    warm = N.new("ShaderNodeMix"); warm.data_type = "RGBA"; warm.blend_type = "MULTIPLY"
    In(warm, "Factor_Float").default_value = 1.0
    L.new(Out(lens, "Image"), In(warm, "A_Color")); In(warm, "B_Color").default_value = (*gain, 1.0)
    cb = N.new("ShaderNodeMix"); cb.data_type = "RGBA"; cb.blend_type = "ADD"
    In(cb, "Factor_Float").default_value = 1.0
    L.new(Out(warm, "Result_Color"), In(cb, "A_Color")); In(cb, "B_Color").default_value = (*lift, 1.0)
    hs = N.new("CompositorNodeHueSat")
    In(hs, "Saturation").default_value = saturation
    L.new(Out(cb, "Result_Color"), In(hs, "Image"))
    out = N.new("NodeGroupOutput")
    L.new(Out(hs, "Image"), out.inputs[0])
    scene.render.use_compositing = True
    scene["_look"] = look
    return True
