"""Building blocks for the outdoor sets (street.py, harbour.py): many boxes in one mesh, people of about 1900 in a few
poses, wagons and cargo, ground and water materials, and daylight or night. Unlike common.py's V(), everything here is
in Blender's own axes: x across, y away from the camera, z up, in metres.

Kept apart from common.py on purpose: the older sets do not use it, so changing it does not redo their clips."""
import math, random
import bpy
from mathutils import Vector, Matrix
from common import srgb, mat, finish, cyl, sphere, capsule, fuse


class Build:
    """Collects boxes and roofs into one mesh with a few materials: hundreds of parts cost one object."""
    def __init__(self, name, mats):
        self.name, self.mats, self.index = name, list(mats.values()), {k: i for i, k in enumerate(mats)}
        self.v, self.f, self.m = [], [], []

    def _add(self, verts, faces, m):
        n = len(self.v); self.v += verts
        for f in faces: self.f.append([n + i for i in f]); self.m.append(self.index[m])

    def box(self, c, s, m, rot=0.0, tilt=0.0):
        """Centre, size, material key; rot turns it about z, tilt about its own x (awnings, gangways)."""
        M = Matrix.Translation(c) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Rotation(tilt, 4, "X")
        p = [M @ Vector((x * s[0] / 2, y * s[1] / 2, z * s[2] / 2)) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)]
        self._add(p, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], m)

    def roof(self, x0, x1, y0, y1, z, h, m, inset_x=0.0, inset_y=0.0):
        """A roof over a rectangle: the top is the base drawn in by inset_x/inset_y (all the way for a ridge or a point)."""
        a = [(x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z)]
        ix, iy = min(inset_x, (x1 - x0) / 2 - 0.02), min(inset_y, (y1 - y0) / 2 - 0.02)
        b = [(x0 + ix, y0 + iy, z + h), (x1 - ix, y0 + iy, z + h), (x1 - ix, y1 - iy, z + h), (x0 + ix, y1 - iy, z + h)]
        self._add(a + b, [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)], m)

    def done(self, bevel=0.0):
        me = bpy.data.meshes.new(self.name); me.from_pydata([tuple(p) for p in self.v], [], self.f)
        for m in self.mats: me.materials.append(m)
        me.polygons.foreach_set("material_index", self.m); me.update()
        o = bpy.data.objects.new(self.name, me); bpy.context.collection.objects.link(o)
        if bevel:
            b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = 2; b.limit_method = "ANGLE"
        return o


def copy(objs, at, rot=0.0, scale=1.0, tint=None):
    """Linked copies of a group built around the origin; tint gives the first part its own material."""
    out, R = [], Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Scale(scale, 4)
    for k, o in enumerate(objs):
        c = bpy.data.objects.new(o.name + "_c", o.data); bpy.context.collection.objects.link(c)
        for m in o.modifiers:  # bevels travel with the shape
            if m.type == "BEVEL":
                n = c.modifiers.new("bevel", "BEVEL"); n.width, n.segments, n.limit_method = m.width, m.segments, m.limit_method
        c.matrix_world = R @ o.matrix_world
        if tint and k == 0: c.material_slots[0].link = "OBJECT"; c.material_slots[0].material = tint
        out.append(c)
    return out


def hide(objs):
    for o in objs: o.hide_render = True; o.hide_viewport = True


# ---------------------------------------------------------------- people
def person(kind, coat, skin, dark):
    """A faceless figure facing -y (towards the camera), as [body, head, extra parts...]. Kinds: man (standing, bowler
    hat), walker (mid-step), woman (long skirt, brimmed hat), soldier (marching, cap, rifle on the shoulder), docker
    (standing, cap, sack on the shoulder)."""
    before = set(bpy.data.objects)
    step = kind in ("walker", "soldier")
    if kind == "woman":
        cyl(0.36, 0.98, (0, 0, 0.5), coat, r2=0.15, verts=32)
        capsule(0.145, (0, 0, 1.0), (0, 0, 1.3), coat)
    else:
        for s in (-1, 1):
            f = -0.26 * s if step else 0.0   # one foot forward
            capsule(0.07, (0.09 * s, f, 0.08), (0.09 * s, f * 0.45, 0.48), coat); capsule(0.085, (0.09 * s, f * 0.45, 0.48), (0.085 * s, 0, 0.9), coat)
        cyl(0.215, 0.5, (0, 0, 0.82), coat, r2=0.18, verts=32)                       # the skirt of the coat
        capsule(0.17, (0, 0, 0.98), (0, 0, 1.34), coat)
    for s in (-1, 1):
        sh, swing = (0.2 * s, 0, 1.33), (0.2 * s if step else 0.0)
        if kind == "docker" or (kind == "soldier" and s == 1):                       # an arm up to the load or the rifle
            el = (0.3 * s, -0.16, 1.08); ha = (0.17 * s, -0.24, 1.3)
        else: el = (0.265 * s, swing * 0.4, 1.06); ha = (0.25 * s, swing * 1.0 - 0.04, 0.84)
        capsule(0.052, sh, el, coat); capsule(0.046, el, ha, coat)
    parts = [o for o in bpy.data.objects if o not in before]
    body = fuse(parts, kind + "_body", voxel=0.018)
    before = set(bpy.data.objects)
    capsule(0.05, (0, 0, 1.42), (0, 0, 1.5), skin); sphere(0.108, (0, 0, 1.6), skin)
    head = fuse([o for o in bpy.data.objects if o not in before], kind + "_head", voxel=0.014)
    extra = []
    if kind in ("man", "walker"): extra += [cyl(0.142, 0.014, (0, 0, 1.672), dark, verts=32), cyl(0.106, 0.115, (0, 0, 1.73), dark, r2=0.085, verts=32, bevel=0.02)]
    if kind == "woman": extra += [cyl(0.185, 0.016, (0, 0, 1.682), dark, verts=32), cyl(0.108, 0.085, (0, 0, 1.725), dark, r2=0.095, verts=32, bevel=0.02)]
    if kind in ("soldier", "docker"): extra += [cyl(0.118, 0.07, (0, 0, 1.69), dark, r2=0.125, verts=32, bevel=0.01), cyl(0.1, 0.014, (0, -0.07, 1.66), dark, verts=24)]
    if kind == "soldier": extra.append(cyl(0.02, 1.25, (0.17, 0.05, 1.62), dark, verts=10, rot=(math.radians(-24), 0, 0)))
    if kind == "docker":
        sack = sphere(0.2, (0, 0, 0), mat("sack", srgb("#a08d68"), 0.95)); sack.scale = (1.5, 0.95, 0.8); sack.location = (0.2, 0.02, 1.52); extra.append(sack)
    # One mesh for hat, rifle or load, with its own materials, so a person is three objects however much they carry.
    if len(extra) > 1:
        bpy.ops.object.select_all(action="DESELECT")
        for o in extra: o.select_set(True)
        bpy.context.view_layer.objects.active = extra[0]; bpy.ops.object.join(); extra = [bpy.context.object]
    return [body, head, *extra]


COATS = ["#45433f", "#5c5246", "#525a61", "#74654f", "#3b4248", "#84745e", "#61493f"]
DRESSES = ["#8a6f63", "#6f7a84", "#9c8468", "#665d70", "#a8967d"]


class People:
    """Stock figures, made once, then copied; each copy gets its own coat, height and slight turn."""
    def __init__(self, seed=3):
        self.r, self.stock = random.Random(seed), {}
        self.skin, self.dark = mat("skin", srgb("#cdb8a0"), 0.6), mat("hat", srgb("#1b1a19"), 0.7)
        self.coats = [mat(f"coat{i}", srgb(c), 0.8) for i, c in enumerate(COATS)]
        self.dresses = [mat(f"dress{i}", srgb(c), 0.8) for i, c in enumerate(DRESSES)]
        self.uniform = mat("uniform", srgb("#6f705a"), 0.8)

    def add(self, kind, x, y, face=0.0, z=0.0, wobble=0.25):
        """face: 0 looks at the camera (-y), pi looks away."""
        if kind not in self.stock:
            self.stock[kind] = person(kind, self.uniform if kind == "soldier" else self.coats[0], self.skin, self.dark); hide(self.stock[kind])
        tint = self.uniform if kind == "soldier" else self.r.choice(self.dresses if kind == "woman" else self.coats)
        s = 1.0 if kind == "soldier" else self.r.uniform(0.93, 1.06) * (0.95 if kind == "woman" else 1.0)
        return copy(self.stock[kind], (x, y, z), face + self.r.uniform(-wobble, wobble), s, tint)


# ---------------------------------------------------------------- things
def wheel(r, at, m, w=0.07):
    """A spoked wheel standing in the y-z plane."""
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=w / 2, major_segments=40, minor_segments=8, location=at, rotation=(0, math.pi / 2, 0))
    out = [finish(bpy.context.object, m, smooth=True), cyl(0.09, 0.2, at, m, verts=16, rot=(0, math.pi / 2, 0))]
    for i in range(5):
        out.append(cyl(0.022, r * 2 - 0.04, at, m, verts=8, rot=(i * math.pi / 5, 0, 0)))
    return out


def wagon(wood_m, dark, canvas=None):
    """A freight wagon along y, about 3.4 m, shafts forward (-y)."""
    b = Build("wagon", {"wood": wood_m, "dark": dark})
    b.box((0, 0, 0.95), (1.5, 3.2, 0.1), "wood")
    for s in (-1, 1):
        b.box((0.74 * s, 0, 1.22), (0.06, 3.2, 0.46), "wood"); b.box((0.45 * s, -2.7, 0.8), (0.07, 2.3, 0.07), "dark")
    b.box((0, 1.6, 1.22), (1.5, 0.06, 0.46), "wood"); b.box((0, -1.6, 1.15), (1.5, 0.06, 0.32), "wood")
    for y in (-1.05, 1.05): b.box((0, y, 0.66), (1.6, 0.1, 0.1), "dark")
    parts = [b.done(0.012)]
    for s in (-1, 1):
        parts += wheel(0.48, (0.86 * s, -1.05, 0.5), dark); parts += wheel(0.6, (0.86 * s, 1.05, 0.62), dark)
    if canvas:
        parts.append(cover(0.8, 3.15, 1.35, canvas))
    return parts


def cover(r, length, z, m, lift=0.45):
    """A wagon's canvas cover on hoops: straight sides, a round top, slightly ribbed."""
    prof = [(-r, 0.0), (-r, lift)] + [(-r * math.cos(t), lift + r * 0.85 * math.sin(t)) for t in [math.pi * i / 18 for i in range(1, 18)]] + [(r, lift), (r, 0.0)]
    v, f, rows, n = [], [], 13, len(prof)
    for k in range(rows):
        y, s = -length / 2 + length * k / (rows - 1), 1.0 if k % 2 == 0 else 0.965
        v += [(x * s, y, z + h * (1 if h < lift else s)) for x, h in prof]
    for k in range(rows - 1): f += [(k * n + i, k * n + i + 1, (k + 1) * n + i + 1, (k + 1) * n + i) for i in range(n - 1)]
    f += [tuple(range(n)), tuple(range((rows - 1) * n, rows * n))]
    me = bpy.data.meshes.new("cover"); me.from_pydata(v, [], f); o = bpy.data.objects.new("cover", me); bpy.context.collection.objects.link(o)
    finish(o, m)
    for p in me.polygons[:-2]: p.use_smooth = True
    return o


def barrel(wood_m, iron):
    out = [cyl(0.3, 0.46, (0, 0, 0.23), wood_m, r2=0.36, verts=28), cyl(0.36, 0.46, (0, 0, 0.69), wood_m, r2=0.3, verts=28)]
    for z in (0.1, 0.36, 0.56, 0.82): out.append(cyl(0.31 + 0.055 * math.sin(math.pi * z / 0.92), 0.05, (0, 0, z), iron, verts=28))
    return out


# ---------------------------------------------------------------- surfaces
def _nodes(m): return m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]


def cobbles(light, dark, wet=0.5, size=0.32):
    """Stone setts with worn, damp patches that catch the light."""
    m = mat("cobbles", light, 0.7); N, L, b = _nodes(m)
    tc = N.new("ShaderNodeTexCoord")
    br = N.new("ShaderNodeTexBrick"); br.inputs["Scale"].default_value = 1 / size; br.inputs["Mortar Size"].default_value = 0.035; br.inputs["Mortar Smooth"].default_value = 0.6
    br.inputs["Brick Width"].default_value = 0.8; br.inputs["Row Height"].default_value = 0.5
    br.inputs["Color1"].default_value = (*light, 1); br.inputs["Color2"].default_value = (*[c * 0.72 for c in light], 1); br.inputs["Mortar"].default_value = (*dark, 1)
    L.new(tc.outputs["Object"], br.inputs["Vector"]); L.new(br.outputs["Color"], b.inputs["Base Color"])
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.35; nz.inputs["Detail"].default_value = 3; L.new(tc.outputs["Object"], nz.inputs["Vector"])
    rg = N.new("ShaderNodeMapRange"); rg.inputs["From Min"].default_value, rg.inputs["From Max"].default_value = 0.4, 0.62
    rg.inputs["To Min"].default_value, rg.inputs["To Max"].default_value = 0.78, 0.78 - 0.5 * wet
    L.new(nz.outputs["Fac"], rg.inputs["Value"]); L.new(rg.outputs["Result"], b.inputs["Roughness"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.5; bp.inputs["Distance"].default_value = 0.02; bp.invert = True
    L.new(br.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def plaster(name, color, grime=0.25, rough=0.88):
    """A wall colour with soft stains, so a facade is not one flat tone."""
    m = mat(name, color, rough); N, L, b = _nodes(m)
    tc = N.new("ShaderNodeTexCoord"); mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1, 1, 0.35)
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.8; nz.inputs["Detail"].default_value = 6
    ramp = N.new("ShaderNodeValToRGB"); ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.35, 0.65
    ramp.color_ramp.elements[0].color = (*[c * (1 - grime) for c in color], 1); ramp.color_ramp.elements[1].color = (*color, 1)
    L.new(tc.outputs["Object"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], nz.inputs["Vector"]); L.new(nz.outputs["Fac"], ramp.inputs["Fac"]); L.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return m


def glow(name, color, strength):
    return mat(name, color, 0.4, **{"Emission Color": (*color, 1), "Emission Strength": strength})


def harbour_water(color, frames, seconds, rough=0.12):
    """Sheltered water: small ripples drawn as a moving bump (the open sea in warship.py is simulated, and slow)."""
    m = mat("water", color, rough, **{"IOR": 1.33}); N, L, b = _nodes(m)
    tc = N.new("ShaderNodeTexCoord"); last = None
    for scale, dist, speed in ((0.22, 0.28, 0.16), (1.1, 0.05, 0.32)):
        mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1.0, 0.6, 1.0)
        nz = N.new("ShaderNodeTexNoise"); nz.noise_dimensions = "4D"; nz.inputs["Scale"].default_value = scale; nz.inputs["Detail"].default_value = 3
        w = nz.inputs["W"]; w.default_value = 0; w.keyframe_insert("default_value", frame=1); w.default_value = seconds * speed; w.keyframe_insert("default_value", frame=max(2, frames))
        bp = N.new("ShaderNodeBump"); bp.inputs["Distance"].default_value = dist; bp.inputs["Strength"].default_value = 0.6
        L.new(tc.outputs["Object"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], nz.inputs["Vector"]); L.new(nz.outputs["Fac"], bp.inputs["Height"])
        if last: L.new(last.outputs["Normal"], bp.inputs["Normal"])
        last = bp
    L.new(last.outputs["Normal"], b.inputs["Normal"])
    act = m.node_tree.animation_data.action if m.node_tree.animation_data else None
    for fc in linear_curves(act): fc.extrapolation = "LINEAR"; [setattr(k, "interpolation", "LINEAR") for k in fc.keyframe_points]
    return m


def linear_curves(act):
    """Every curve of an action (Blender 5 keeps them in layers)."""
    if not act: return []
    if hasattr(act, "fcurves"): return list(act.fcurves)
    return [fc for la in act.layers for st in la.strips for bag in st.channelbags for fc in bag.fcurves]


# ---------------------------------------------------------------- light
def sky(scene, horizon, zenith, strength):
    w = bpy.data.worlds.new("world"); scene.world = w; w.use_nodes = True; nt = w.node_tree
    tc = nt.nodes.new("ShaderNodeTexCoord"); sep = nt.nodes.new("ShaderNodeSeparateXYZ"); ramp = nt.nodes.new("ShaderNodeValToRGB")
    nt.links.new(tc.outputs["Generated"], sep.inputs["Vector"]); nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[0].color = 0.0, (*horizon, 1)
    ramp.color_ramp.elements[1].position, ramp.color_ramp.elements[1].color = 0.45, (*zenith, 1)
    nt.links.new(ramp.outputs["Color"], nt.nodes["Background"].inputs["Color"]); nt.nodes["Background"].inputs["Strength"].default_value = strength


def sun(towards, energy, color, soft=2.0):
    bpy.ops.object.light_add(type="SUN", location=(0, 0, 50)); s = bpy.context.object
    s.data.energy, s.data.color, s.data.angle = energy, color, math.radians(soft)
    s.rotation_mode = "QUATERNION"; s.rotation_quaternion = Vector(towards).normalized().to_track_quat("-Z", "Y")
    return s


def lamp_light(at, energy, color=(1.0, 0.66, 0.34), radius=0.12):
    bpy.ops.object.light_add(type="POINT", location=at); p = bpy.context.object
    p.data.energy, p.data.color, p.data.shadow_soft_size = energy, color, radius
    return p
