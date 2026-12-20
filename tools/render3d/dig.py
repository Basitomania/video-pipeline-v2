"""The dig in Blender: a great canal or railway cutting of about 1860 to 1914, terraced down through the hills, with bucket
excavators, small engines, dump cars and gangs of labourers; or the same cutting years after everybody left.

    blender -b --factory-startup --python tools/render3d/dig.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "state": "working" | "abandoned" (no people, the machines rusted and overgrown, water on the floor). The cameras are the
           same for both, so one can follow the other: the same place, years later
  "land":  "jungle" (red earth, rain forest) | "dry" (sand and scrub, as at Suez)
  "view":  "wide" | "high" | "floor" | "machine" | "bench" | "rim" (see VIEWS below)
  "variant": 0, 1, 2 ... another cutting of the same kind: other hills, trees, light and places for the machines

The machines follow photographs of the French works in Panama in the 1880s (Le Brun's ladder excavator with its bridge
conveyor, at work and then "reclaimed by the jungle": A. B. Nichols collection, Linda Hall Library): a chain of buckets on a
ladder reaching down the slope from a bench, a lattice bridge carrying the spoil away, light track, small tank engines."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector, Matrix, noise
from common import args, reset, srgb, mat, wood, finish, cyl, sphere, capsule, fuse, camera_move, render, cinematic
from kit import Build, copy, hide, plaster, sky, sun

a, spec = args()
scene = reset()
left = spec.get("state") == "abandoned"
dry = spec.get("land") == "dry"
variant = max(0, int(spec.get("variant") or 0)); flip = -1 if variant % 2 else 1       # odd ones have the light from the other side
rnd = random.Random(21 + 97 * variant)
total = max(1, round(a.seconds * a.fps))
SEED = Vector((variant * 37.0, variant * 11.0, 0))

# ---------------------------------------------------------------- the ground
# The cutting runs away from the camera (+y): a floor 20 m wide, then banks and benches, then the hills it goes through.
STEPS = [(10, 0), (15, 6.5), (24, 6.5), (29, 13), (37, 13), (42, 20)]
bend = lambda y: 0.0011 * max(0, y - 95) ** 2


def n3(x, y, s, z=0.0): return noise.noise(Vector((x * s, y * s, z)) + SEED)


def fbm(x, y, s, o=4): return noise.fractal(Vector((x * s, y * s, 3.1)) + SEED, 1.0, 2.0, o)


def hill(x, y):
    """The land as it was before anybody dug."""
    u = abs(x - bend(y)); h = 24 + 9 * fbm(x, y, 0.012) + (0.10 if dry else 0.2) * max(0, u - 45) + 5 * math.sin(y / 70 + variant)
    return h * (0.8 if dry else 1.0)


def ground(x, y, rough=True):
    u, top = abs(x - bend(y)), hill(x, y)
    w = u + (1.1 * n3(x, y, 0.09) + 0.5 * n3(x, y, 0.3) if rough and u > 10.5 else 0)      # the edges were cut by hand, not by ruler
    z = None
    for (u0, z0), (u1, z1) in zip(STEPS, STEPS[1:]):
        if w <= u1:
            t = min(1, max(0, (w - u0) / (u1 - u0))); z = z0 + (z1 - z0) * t; bank = z1 > z0 and 0.02 < t < 0.98; break
    if z is None: t = min(1, (w - 42) / 14); t = t * t * (3 - 2 * t); z = 20 + (top - 20) * t; bank = False
    if not rough: return z
    if bank: z += 0.55 * n3(x * 0.25, y, 0.75) + 0.3 * n3(x, y, 1.3)                       # rain gullies down the banks
    if left: z += max(0, n3(x, y, 0.035, 5.0)) * (3.6 if 8 < u < 44 else 1.2)                # slides nobody cleared
    return z + 0.16 * fbm(x, y, 0.5, 3) + (0.05 * n3(x, y, 2.6))


def earth():
    """Bare earth in bands, turning to what grows on it where the colour layer says so."""
    m = mat("earth", srgb("#8a5436"), 0.95); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    geo = N.new("ShaderNodeNewGeometry"); sep = N.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Position"], sep.inputs["Vector"])
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.22; nz.inputs["Detail"].default_value = 8; L.new(geo.outputs["Position"], nz.inputs["Vector"])
    add = N.new("ShaderNodeMath"); add.operation = "MULTIPLY_ADD"; add.inputs[1].default_value = 7.0; L.new(nz.outputs["Fac"], add.inputs[0]); L.new(sep.outputs["Z"], add.inputs[2])
    sc = N.new("ShaderNodeMath"); sc.operation = "MULTIPLY"; sc.inputs[1].default_value = 1 / 30; L.new(add.outputs[0], sc.inputs[0])
    ramp = N.new("ShaderNodeValToRGB"); cr = ramp.color_ramp; L.new(sc.outputs[0], ramp.inputs["Fac"])
    cols = ["#b99a6c", "#c8ab7b", "#a98658", "#c9ae80", "#b59464"] if dry else ["#4f3626", "#775034", "#5d402c", "#8c6440", "#6b4a31"]
    if left and not dry: cols = ["#453628", "#5c4431", "#4d3c2d", "#664c35", "#54402f"]
    cr.elements[0].position, cr.elements[0].color = 0.05, (*srgb(cols[0]), 1); cr.elements[1].position, cr.elements[1].color = 0.95, (*srgb(cols[4]), 1)
    for p, c in ((0.28, cols[1]), (0.5, cols[2]), (0.72, cols[3])): e = cr.elements.new(p); e.color = (*srgb(c), 1)
    fine = N.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = 1.5; fine.inputs["Detail"].default_value = 12; fine.inputs["Roughness"].default_value = 0.68; L.new(geo.outputs["Position"], fine.inputs["Vector"])
    mul = N.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs[0].default_value = 0.8
    vr = N.new("ShaderNodeValToRGB"); vr.color_ramp.elements[0].position, vr.color_ramp.elements[0].color = 0.34, (0.36, 0.34, 0.33, 1); vr.color_ramp.elements[1].position = 0.62; L.new(fine.outputs["Fac"], vr.inputs["Fac"])
    L.new(ramp.outputs["Color"], mul.inputs[6]); L.new(vr.outputs["Color"], mul.inputs[7])
    col = N.new("ShaderNodeVertexColor"); col.layer_name = "green"; grow = N.new("ShaderNodeMix"); grow.data_type = "RGBA"; L.new(col.outputs["Color"], grow.inputs[0])
    L.new(mul.outputs[2], grow.inputs[6]); grow.inputs[7].default_value = (*srgb("#8d8258" if dry else "#33411f"), 1); L.new(grow.outputs[2], b.inputs["Base Color"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.9; bp.inputs["Distance"].default_value = 0.3; L.new(fine.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Specular IOR Level"].default_value = 0.08
    return m


def axis(fine, near, far, grow):
    out, x, s = [0.0], 0.0, fine
    while x < far: s = fine if x < near else s * grow; x += s; out.append(x)
    return out


half = axis(0.42, 46, 230, 1.07)
xs = [-x for x in half[:0:-1]] + half
ys, y, s = [], -48.0, 0.42
while y < 430: ys.append(y); s = 0.42 if y < 60 else s * 1.014; y += s
v, f, g = [], [], []
for y in ys:
    for x in xs:
        X = x + bend(y); z = ground(X, y); v.append((X, y, z)); u = abs(x)
        k = min(1, max(0, (u - 43 + 5 * n3(X, y, 0.12)) / 5))                                # the forest floor starts where the digging stopped
        if left: k = max(k, min(1, max(0, 0.62 + 1.5 * n3(X, y, 0.13, 2.0)))) * (0.9 if u > 9 else 0.75)
        g.append(k * (0.6 if dry else 1))
W = len(xs)
for j in range(len(ys) - 1): f += [(j * W + i, j * W + i + 1, (j + 1) * W + i + 1, (j + 1) * W + i) for i in range(W - 1)]
me = bpy.data.meshes.new("land"); me.from_pydata(v, [], f); me.polygons.foreach_set("use_smooth", [True] * len(f))
layer = me.color_attributes.new("green", "FLOAT_COLOR", "POINT"); layer.data.foreach_set("color", [c for k in g for c in (k, k, k, 1.0)])
land = bpy.data.objects.new("land", me); bpy.context.collection.objects.link(land); earth_m = earth(); me.materials.append(earth_m); me.update()
for k, (Y, tall_) in enumerate(((470, 46), (680, 82))):                                         # ridges beyond, in the haze
    n, rv = 160, []
    for i in range(n + 1): x = -900 + 1800 * i / n; t = tall_ * (0.5 if dry else 1) * (0.75 + 0.75 * fbm(x, Y, 0.006, 5)); rv += [(x, Y, -20), (x, Y + 60, t)]
    me = bpy.data.meshes.new("ridge"); me.from_pydata(rv, [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)]); me.materials.append(mat(f"ridge{k}", srgb("#8f8466" if dry else "#3c4a35"), 1.0))
    bpy.context.collection.objects.link(bpy.data.objects.new("ridge", me))

# ---------------------------------------------------------------- what grows
LEAF = ["#4c6128", "#3c5524", "#5d6d2e", "#34491f", "#6a7535"] if not dry else ["#7d7a48", "#8b8352", "#6c6b3f"]


def leaf_mat(i, c):
    m = mat(f"leaf{i}", srgb(c), 0.6, **{"Specular IOR Level": 0.25}); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    inf = N.new("ShaderNodeObjectInfo"); hs = N.new("ShaderNodeHueSaturation"); hs.inputs["Color"].default_value = (*srgb(c), 1)
    mr = N.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.65, 1.3
    L.new(inf.outputs["Random"], mr.inputs["Value"]); L.new(mr.outputs["Result"], hs.inputs["Value"]); L.new(hs.outputs["Color"], b.inputs["Base Color"])
    return m


leaves = [leaf_mat(i, c) for i, c in enumerate(LEAF)]
bark = wood("bark", srgb("#584b3c"), srgb("#352c22"), (6, 6, 0.8))


class Plant:
    """Leaves and stems in one mesh, so that a forest is copies of a few."""
    def __init__(self): self.v, self.f, self.m = [], [], []

    def quad(self, p, d, side, ln, wd, m=0):
        n = len(self.v); tip = p + d * ln; mid = p + d * ln * 0.45; self.v += [p, mid + side * wd / 2, tip, mid - side * wd / 2]; self.f.append((n, n + 1, n + 2, n + 3)); self.m.append(m)

    def clump(self, c, r, count, ln=0.7, flat=0.75):
        for _ in range(count):
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0.25, 1))).normalized(); p = c + Vector((d.x * r, d.y * r, d.z * r * flat)) * rnd.uniform(0.72, 1.04)
            out = (d + Vector((rnd.uniform(-.7, .7), rnd.uniform(-.7, .7), rnd.uniform(-.9, .2)))).normalized(); side = out.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 1))).normalized()
            self.quad(p, out, side, ln * rnd.uniform(0.6, 1.3), ln * rnd.uniform(0.35, 0.6))

    def stem(self, pts, r0, r1, m=1, k=7):
        n = len(self.v)
        for j, p in enumerate(pts):
            r = r0 + (r1 - r0) * j / (len(pts) - 1); self.v += [p + Vector((math.cos(i * math.tau / k) * r, math.sin(i * math.tau / k) * r, 0)) for i in range(k)]
        for j in range(len(pts) - 1):
            for i in range(k): self.f.append((n + j * k + i, n + j * k + (i + 1) % k, n + (j + 1) * k + (i + 1) % k, n + (j + 1) * k + i)); self.m.append(m)

    def done(self, name, leaf):
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in self.v], [], self.f); me.materials.append(leaf); me.materials.append(bark)
        me.polygons.foreach_set("material_index", self.m); me.update(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.hide_render = o.hide_viewport = True
        return o


def tree(h, leaf):
    p, lean = Plant(), Vector((rnd.uniform(-.1, .1), rnd.uniform(-.1, .1), 1)); pts = [lean * (h * 0.5 * i / 5) + Vector((0.2 * math.sin(i), 0.2 * math.cos(i * 1.7), -0.6 if i == 0 else 0)) for i in range(6)]
    p.stem(pts, 0.42, 0.2); top = pts[-1]
    for k in range(7):
        ang, rr = k * 2.4 + rnd.random(), (0 if k == 0 else rnd.uniform(1.8, 3.4)); c = top + Vector((math.cos(ang) * rr, math.sin(ang) * rr, rnd.uniform(-0.8, 2.4) + (1.6 if k == 0 else 0)))
        p.stem([top - Vector((0, 0, 1.2)), c], 0.14, 0.05, k=5); p.clump(c, rnd.uniform(1.7, 2.6), 300, 0.75, 0.62)
    return p.done("tree", leaf)


def palm(h, leaf):
    p = Plant(); pts = [Vector((0.9 * (i / 7) ** 2, 0, h * i / 7 - (0.6 if i == 0 else 0))) for i in range(8)]; p.stem(pts, 0.24, 0.15); top = pts[-1]
    for k in range(17):
        ang, up, ln = k * 2.4, rnd.uniform(0.1, 1.15), rnd.uniform(3.0, 4.2); d = Vector((math.cos(ang), math.sin(ang), 0)); prev = top
        for j in range(1, 15):
            t = j / 14; q = top + d * ln * t + Vector((0, 0, ln * (up * t - 1.15 * t * t))); along = (q - prev).normalized(); side = along.cross(Vector((0, 0, 1))).normalized()
            for s_ in (-1, 1): p.quad(q, (side * s_ + along * 0.6 - Vector((0, 0, 0.35))).normalized(), along, 1.05 * math.sin(math.pi * min(1, t * 0.85 + 0.12)), 0.17)
            prev = q
    return p.done("palm", leaf)


def bush(r, leaf, ln=0.5, n=260):
    p = Plant()
    for k in range(4): p.clump(Vector((rnd.uniform(-.6, .6) * r, rnd.uniform(-.6, .6) * r, r * rnd.uniform(0.2, 0.55))), r * rnd.uniform(0.5, 0.75), n // 4, ln, 0.8)
    return p.done("bush", leaf)


def banana(leaf):
    p = Plant()
    for k in range(11):
        ang, up, ln = k * 2.4, rnd.uniform(0.7, 1.7), rnd.uniform(1.5, 2.6); d = Vector((math.cos(ang), math.sin(ang), 0)); side = d.cross(Vector((0, 0, 1))); n = len(p.v)
        for j in range(7):
            t = j / 6; q = d * ln * t + Vector((0, 0, 0.2 + ln * (up * t - 0.95 * t * t))); wd = 0.34 * math.sin(math.pi * (0.08 + 0.9 * t)); p.v += [q + side * wd, q - Vector((0, 0, 0.06)), q - side * wd]
        for j in range(6):
            for i in range(2): p.f.append((n + j * 3 + i, n + j * 3 + i + 1, n + j * 3 + i + 4, n + j * 3 + i + 3)); p.m.append(0)
    return p.done("banana", leaf)


def plant(stock, x, y, s=1.0, sink=0.1):
    c = bpy.data.objects.new("p", rnd.choice(stock).data); bpy.context.collection.objects.link(c); c.location = (x, y, ground(x, y) - sink); c.rotation_euler = (rnd.uniform(-.06, .06), rnd.uniform(-.06, .06), rnd.random() * math.tau); c.scale = [s * rnd.uniform(0.9, 1.1)] * 3


bushes = [bush(rnd.uniform(1.0, 1.5), leaves[i % len(leaves)], 0.5 if not dry else 0.26, 260 if not dry else 130) for i in range(5)]
clear = []                                                                                     # (x, y, r): kept free of plants (cameras, machines)
VIEWER = {"wide": (3, -30, 10), "high": (-34, -24, 12), "floor": (6.5, -8, 5), "machine": (-3, 14, 5), "bench": (19, -12, 5), "rim": (39.5, 2, 3.4)}
clear.append(VIEWER.get(spec.get("view"), VIEWER["wide"]))
BENCH, EX = 6.5, 34 + 6 * (variant % 3)
eye, mark = Vector(VIEWER.get(spec.get("view"), VIEWER["wide"])[:2]), Vector((-15.0, EX))     # where we stand, and the excavator we should see from there


def free(x, y, wide=0.0):
    """Not on top of the camera, nor (for `wide` metres) between it and the first excavator."""
    if any((x - cx) ** 2 + (y - cy) ** 2 <= r * r for cx, cy, r in clear): return False
    d = mark - eye; t = min(1.0, max(0.0, (Vector((x, y)) - eye).dot(d) / d.length_squared))
    return not wide or t < 0.12 or (Vector((x, y)) - eye - d * t).length > wide * (0.45 + 0.55 * t)
if not dry:
    trees, palms, bananas = [tree(rnd.uniform(11, 17), leaves[i % 5]) for i in range(5)], [palm(rnd.uniform(7, 11), leaves[(i + 2) % 5]) for i in range(3)], [banana(leaves[i]) for i in (0, 2)]
    for _ in range(2300):                                                                      # thick by the edge, thinner where the haze takes over
        y = -46 + 380 * rnd.random() ** 1.35; u = 45 + 95 * rnd.random() ** 1.6; x = bend(y) + rnd.choice((-1, 1)) * u
        if free(x, y): plant(trees if rnd.random() < 0.84 else palms, x, y, rnd.uniform(0.7, 1.15) * (0.75 if u < 49 else 1))
    for _ in range(2600):
        y = -46 + 290 * rnd.random() ** 1.3; x = bend(y) + rnd.choice((-1, 1)) * (42.5 + 20 * rnd.random() ** 1.7)
        if free(x, y): plant(bushes if rnd.random() < 0.8 else bananas, x, y, rnd.uniform(0.8, 2.0))
    if left:
        for _ in range(5200):                                                                  # and back over everything that was dug
            y = -46 + 270 * rnd.random() ** 1.25; x = bend(y) + rnd.uniform(-43, 43); u = abs(x - bend(y))
            if u < 8.5 and n3(x, y, 0.08, 9) < 0.08: continue
            if free(x, y, 5.5) and n3(x, y, 0.06, 4) > -0.22: plant(bushes if rnd.random() < 0.86 else bananas, x, y, rnd.uniform(0.45, 1.25))
        for _ in range(330):
            y = -40 + 270 * rnd.random(); x = bend(y) + rnd.choice((-1, 1)) * rnd.uniform(12, 43)
            if free(x, y, 11) and abs(x + 17) + abs(y - EX) > 15: plant(palms if rnd.random() < 0.35 else trees, x, y, rnd.uniform(0.3, 0.75))
else:
    for _ in range(900 if not left else 2300):
        y = -46 + 300 * rnd.random() ** 1.3; x = bend(y) + (rnd.choice((-1, 1)) * rnd.uniform(44, 130) if not left or rnd.random() < 0.4 else rnd.uniform(-43, 43))
        if free(x, y): plant(bushes, x, y, rnd.uniform(0.25, 0.7))

# ---------------------------------------------------------------- track, machines
rusty = plaster("rusty", srgb("#6e3f27"), 0.45, 0.95)
paint, iron, steel = (rusty, rusty, rusty) if left else (plaster("paint", srgb(["#2f3d36", "#3a2f2a", "#2d3640"][variant % 3]), 0.3, 0.5), mat("iron", srgb("#26282a"), 0.5, 0.5), mat("steel", srgb("#5f5a53"), 0.45, 0.7))
trim = rusty if left else mat("trim", srgb("#6f2f22"), 0.55)
timber = wood("timber", srgb("#4a3d2f" if left else "#6b543a"), srgb("#30281f" if left else "#453524"))
dark, spoil = mat("dark", srgb("#17181a"), 0.7), mat("spoil", srgb("#b4946a" if dry else "#5f4029"), 1.0)


def rod(p, q, r, m, k=8):
    p, q = Vector(p), Vector(q); d = q - p
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=k, location=(p + q) / 2); o = bpy.context.object
    o.rotation_mode = "QUATERNION"; o.rotation_quaternion = d.to_track_quat("Z", "Y"); return finish(o, m, smooth=True)


def one(objs, name):
    """Joined into one object, its modifiers applied, about the world origin: quick to copy and to move."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.convert(target="MESH"); bpy.ops.object.join(); o = bpy.context.object; o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True); return o


def track(x, y0, y1, gauge=1.1):
    b, y = Build("track", {"rail": steel, "tie": timber}), y0; z = lambda yy: ground(x + bend(yy), yy, False)
    while y < y1:
        X = x + bend(y); hop = rnd.uniform(-.05, .05) if left else 0
        b.box((X, y, z(y) + 0.06 + hop), (1.9, 0.2, 0.14), "tie", rnd.uniform(-.05, .05) * (3 if left else 1)); y += 0.8
    y = y0
    while y < y1:
        for s_ in (-1, 1): b.box((x + bend(y + 1.6) + s_ * gauge / 2, y + 1.6, z(y + 1.6) + 0.26), (0.06, 3.24, 0.13), "rail", -math.atan(0.0022 * max(0, y - 93.4)))
        y += 3.2
    b.done(0.01)


def lattice(p, q, wide, tall, r, m, bays):
    """A girder of two trussed sides from p to q."""
    p, q = Vector(p), Vector(q); d = (q - p); side = d.cross(Vector((0, 0, 1))).normalized() * wide / 2; up = side.cross(d).normalized() * tall; up = up if up.z > 0 else -up; out = []
    for s_ in (-1, 1):
        o = side * s_; out += [rod(p + o, q + o, r, m), rod(p + o + up, q + o + up, r, m)]
        for k in range(bays):
            t0, t1 = p + d * (k / bays) + o, p + d * ((k + 1) / bays) + o; out += [rod(t0, t1 + up, r * 0.6, m, 6), rod(t0 + up, t1, r * 0.6, m, 6), rod(t0, t0 + up, r * 0.7, m, 6)]
    for k in range(bays + 1): c = p + d * (k / bays); out.append(rod(c - side, c + side, r * 0.7, m, 6))
    return out


# Bucket excavator: stands on a bench, +x is down the bank. Returns its body; the buckets are separate, so they can run.
TOP, TOE = Vector((2.3, 0, 3.4)), Vector((8.9, 0, -5.7))


def excavator():
    b = Build("exc", {"paint": paint, "iron": iron, "wood": timber, "trim": trim, "dark": dark})
    b.box((-0.6, 0, 1.15), (5.0, 8.4, 0.4), "iron"); b.box((-0.6, 0, 1.42), (5.2, 8.6, 0.12), "wood")
    for s_ in (-1, 1):
        for y in (-3.0, -1.0, 1.0, 3.0): b.box((-0.6 + s_ * 1.5, y, 0.95), (0.3, 1.1, 0.3), "iron")
    b.box((-1.5, 1.5, 3.0), (2.9, 4.6, 3.0), "paint"); b.roof(-3.25, 0.25, -1.1, 4.1, 4.5, 0.55, "iron", 1.1, 0.2)                 # the engine house
    for y in (0.1, 1.5, 2.9): b.box((-0.03, y, 3.4), (0.08, 0.8, 1.0), "dark"); b.box((-2.98, y, 3.4), (0.08, 0.8, 1.0), "dark")
    for y in (-0.78, 3.78): b.box((-1.5, y, 4.4), (3.0, 0.1, 0.18), "trim")
    b.box((1.2, 0, 2.5), (1.6, 2.4, 1.9), "iron"); b.box((-1.5, -2.9, 1.95), (2.0, 1.2, 0.9), "wood")                                  # the hopper, the coal box
    for x, y in ((1.8, -4.1), (-3.0, -4.1), (1.8, 4.1), (-3.0, 4.1)): b.box((x, y, 1.95), (0.06, 0.06, 1.0), "iron")
    for y in (-4.1, 4.1): b.box((-0.6, y, 2.42), (4.9, 0.05, 0.05), "iron")
    out = [b.done(0.02)]
    out += [cyl(0.85, 3.1, (-1.4, -1.9, 3.0), paint, verts=32, bevel=0.06), cyl(0.9, 0.16, (-1.4, -1.9, 4.5), trim, verts=32), cyl(0.27, 4.4, (-1.4, -1.9, 6.7), iron, r2=0.22, verts=24), cyl(0.36, 0.35, (-1.4, -1.9, 8.8), iron, r2=0.3, verts=24)]
    for s_ in (-1, 1):
        for y in (-3.0, -1.0, 1.0, 3.0): out.append(cyl(0.42, 0.14, (-0.6 + s_ * 1.5, y, 0.68), iron, verts=24, rot=(0, math.pi / 2, 0)))
    apex = Vector((4.3, 0, 9.6))                                                                                                        # the A-frame that holds the ladder up
    for s_ in (-1, 1):
        out += [rod((1.0, s_ * 2.1, 1.4), apex, 0.13, paint), rod((1.0, s_ * 2.1, 1.4), (-2.6, s_ * 1.6, 5.0), 0.09, paint), rod((-2.8, s_ * 1.6, 5.0), apex, 0.05, iron)]
        for t in (0.3, 0.55, 0.78): out.append(rod(Vector((1.0, -2.1, 1.4)).lerp(apex, t), Vector((1.0, 2.1, 1.4)).lerp(apex, t), 0.06, paint))
        out.append(rod(apex, TOE.lerp(TOP, 0.12) + Vector((0, s_ * 0.7, 0)), 0.035, iron)); out.append(rod(apex, TOE.lerp(TOP, 0.55) + Vector((0, s_ * 0.7, 0)), 0.03, iron))
    out += lattice(TOE, TOP, 1.5, 0.55, 0.09, paint, 9)
    for p in (TOP, TOE): out.append(cyl(0.62, 1.2, p + Vector((0.2, 0, 0.2)), iron, verts=20, rot=(math.pi / 2, 0, 0)))
    out += lattice((-2.8, 0, 4.9), (-15.5, 0, 9.6), 1.7, 1.5, 0.075, paint, 11)                                                          # the bridge conveyor, over the bench above
    out += [rod((-9.2, s_ * 1.0, 7.2), (-10.4, s_ * 1.6, 0.0 + 6.4), 0.1, iron) for s_ in (-1, 1)]
    belt = Build("belt", {"dark": dark, "spoil": spoil}); d = Vector((-12.7, 0, 4.7)); belt.box((-9.15, 0, 7.45), (d.length, 1.0, 0.1), "dark" if left else "spoil", 0, 0)
    bo = belt.done(); bo.data.transform(Matrix.Translation((-9.15, 0, 7.45)) @ Matrix.Rotation(math.atan2(4.7, 12.7), 4, "Y") @ Matrix.Translation((9.15, 0, -7.45))); out.append(bo)
    return one(out, "excavator")


def bucket():
    b = Build("bucket", {"iron": iron, "spoil": spoil}); b.roof(-0.24, 0.24, -0.5, 0.5, 0, 0.72, "iron", -0.14, -0.1); b.roof(-0.3, 0.3, -0.54, 0.54, 0.7, 0.2, "iron" if left else "spoil", 0.18, 0.2); [b.box((0, s_ * 0.36, -0.03), (1.7, 0.08, 0.1), "iron") for s_ in (-1, 1)]; return b.done(0.02)


def chain(at, rot, speed):
    """The buckets on their ladder: full ones up the upper side, empty ones back down underneath."""
    d = (TOP - TOE); L = d.length; d.normalize(); nrm = Vector((-d.z, 0, d.x)); nrm = nrm if nrm.x > 0 else -nrm; gap = 1.65; R = Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z")
    loop = 2 * L + 2 * math.pi * 0.75; n = int(loop / gap); gap = loop / n; b = bucket(); b.hide_render = True

    def where(s_):
        s_ %= loop
        if s_ < L: return TOE + d * s_ + nrm * 0.95, 0.0
        s_ -= L
        if s_ < math.pi * 0.75: t = s_ / 0.75; return TOP + (nrm * math.cos(t) + d * math.sin(t)) * 0.95, t
        s_ -= math.pi * 0.75
        if s_ < L: return TOP - d * s_ - nrm * 0.75, math.pi
        t = (s_ - L) / 0.75; return TOE + (-nrm * math.cos(t) - d * math.sin(t)) * 0.85, math.pi + t
    base = math.atan2(nrm.x, nrm.z)
    for i in range(n):
        c = bpy.data.objects.new("bk", b.data); bpy.context.collection.objects.link(c); c.rotation_mode = "QUATERNION"
        for fr in ([1] if left or not speed else range(1, total + 2)):
            p, t = where(i * gap + speed * (fr - 1) / a.fps); M = R @ Matrix.Translation(p) @ Matrix.Rotation(base - t, 4, "Y"); c.location, c.rotation_quaternion = M.to_translation(), M.to_quaternion()
            if not left and speed: c.keyframe_insert("location", frame=fr); c.keyframe_insert("rotation_quaternion", frame=fr)


def engine():
    b = Build("loco", {"paint": paint, "iron": iron, "trim": trim, "dark": dark, "steel": steel})
    b.box((0, 0, 0.85), (1.7, 5.0, 0.3), "iron"); b.box((0, -2.55, 0.8), (1.9, 0.16, 0.42), "trim"); b.box((0, 2.55, 0.8), (1.9, 0.16, 0.42), "trim")
    for s_ in (-1, 1): b.box((s_ * 0.78, -0.5, 1.5), (0.42, 2.5, 1.0), "paint"); b.box((s_ * 0.86, 0.1, 0.5), (0.07, 2.0, 0.1), "steel"); b.box((s_ * 0.88, 1.75, 2.3), (0.06, 0.1, 1.5), "paint"); b.box((s_ * 0.88, 1.1, 2.3), (0.06, 0.1, 1.5), "paint")
    b.box((0, 1.65, 1.45), (1.9, 1.6, 1.0), "paint"); b.box((0, 0.92, 2.5), (1.85, 0.08, 1.2), "paint"); b.box((0, 2.42, 2.5), (1.85, 0.08, 1.2), "paint"); b.roof(-1.1, 1.1, 0.7, 2.7, 3.08, 0.2, "iron", 0.35, 0.1)
    for s_ in (-1, 1): b.box((s_ * 0.5, 0.87, 2.65), (0.45, 0.05, 0.5), "dark")
    out = [b.done(0.03), cyl(0.6, 3.1, (0, -0.85, 1.75), paint, verts=32, rot=(math.pi / 2, 0, 0)), cyl(0.63, 0.5, (0, -2.3, 1.75), iron, verts=32, rot=(math.pi / 2, 0, 0)), cyl(0.17, 1.5, (0, -2.25, 2.95), iron, r2=0.21, verts=24), cyl(0.28, 0.2, (0, -2.25, 3.75), iron, r2=0.25, verts=24),
           cyl(0.24, 0.5, (0, -0.9, 2.5), trim, verts=24, bevel=0.06), sphere(0.24, (0, -0.9, 2.75), trim), cyl(0.2, 0.12, (0, -2.6, 2.1), steel, verts=20, rot=(math.pi / 2, 0, 0))]
    for y in (-1.5, -0.3, 1.1):
        for s_ in (-1, 1): out += [cyl(0.46, 0.12, (s_ * 0.58, y, 0.62), iron, verts=28, rot=(0, math.pi / 2, 0)), cyl(0.1, 0.16, (s_ * 0.66, y, 0.62), steel, verts=12, rot=(0, math.pi / 2, 0))]
    return one(out, "engine")


def wagon(full):
    b = Build("car", {"iron": iron, "wood": timber, "spoil": spoil})
    b.box((0, 0, 0.62), (1.0, 2.5, 0.18), "iron"); b.roof(-0.42, 0.42, -1.05, 1.05, 0.95, 0.85, "wood", -0.42, -0.1)
    for y in (-0.9, 0.9): b.box((0, y, 0.84), (0.5, 0.14, 0.34), "iron")
    for s_ in (-1, 1): b.box((s_ * 0.85, 0, 1.78), (0.08, 2.35, 0.1), "iron")
    if full: b.roof(-0.78, 0.78, -1.1, 1.1, 1.72, 0.42, "spoil", 0.55, 0.7)
    out = [b.done(0.02)]
    for y in (-0.75, 0.75):
        for s_ in (-1, 1): out.append(cyl(0.3, 0.1, (s_ * 0.56, y, 0.5), iron, verts=20, rot=(0, math.pi / 2, 0)))
    return one(out, "wagon")


def put(o, at, rot=0.0, tilt=0.0):
    c = bpy.data.objects.new(o.name + "_c", o.data); bpy.context.collection.objects.link(c); c.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Rotation(tilt, 4, "Y"); return c


def creepers(o, n, size=0.42):
    """Leaves over a machine, thickest low down and along its edges."""
    p, M, V_ = Plant(), o.matrix_world, o.data.vertices
    for _ in range(n):
        c = M @ V_[rnd.randrange(len(V_))].co; hang = rnd.random()
        for _ in range(7):
            q = c + Vector((rnd.gauss(0, .34), rnd.gauss(0, .34), rnd.gauss(0.05, .25) - hang * rnd.random() * 0.9)); d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(-.3, .7))).normalized()
            p.quad(q, d, d.cross(Vector((rnd.random(), rnd.random(), 1))).normalized(), size * rnd.uniform(0.6, 1.3), size * rnd.uniform(0.45, 0.8))
    g_ = p.done("creepers", leaves[rnd.randrange(3) if not dry else 0]); g_.hide_render = False


track(-17.5, -46, 150); track(4.0, -46, 210); track(19.5, -46, 160); track(-33.0, 10, 190)
exc, eng, full, empty = excavator(), engine(), wagon(True), wagon(False)
spots = [((-17.5, EX, BENCH + 0.02), 0.0), ((19.5, EX + 62, BENCH + 0.02), math.pi), ((-17.5, EX + 98, BENCH), 0.0)]
for k, (at, r) in enumerate(spots):
    o = put(exc, at, r, 0.05 if left and k == 0 else 0); chain(at, r, 0.9)
    if left and k < 2: creepers(o, 1500 if not dry else 120)
    if not left or not dry:                                                                    # the heap under the end of the conveyor
        h = Build("heap", {"s": spoil}); x = at[0] + (-15.2 if r == 0 else 15.2); h.roof(x - 4.5, x + 4.5, at[1] - 5, at[1] + 5, 12.6, 3.0, "s", 4.1, 4.6); h.done(0.4)


def train(x, y, cars, speed, filled, z):
    """The engine in front (nearer the camera), moving towards it."""
    parts = [(put(eng, (x, y, z)), 0)] + [(put(full if filled and not left else empty, (x, y + 4.6 + k * 3.05, z), 0, (0.5 if rnd.random() < 0.3 else 0.03) if left else 0), 4.6 + k * 3.05) for k in range(cars)]
    for o, dy in parts:
        if left: creepers(o, 330 if dy == 0 else 90) if y + dy < 70 and not dry else None; continue
        for fr in (1, total + 1):
            o.location.y = y + dy - speed * (fr - 1) / a.fps; o.keyframe_insert("location", frame=fr)
        from kit import linear_curves
        for fc in linear_curves(o.animation_data.action):
            for kp in fc.keyframe_points: kp.interpolation = "LINEAR"
    return parts[0][0]


RAIL = 0.14
front = train(4.0, 17, 13, 0 if left else 1.5, True, RAIL); second = train(19.5, 20, 7, 0 if left else -0.9, False, BENCH + RAIL)
for o in (exc, eng, full, empty): o.hide_render = True


# ---------------------------------------------------------------- smoke
def smoke(source, n, size, off):
    """Puffs that rise, spread and fade, over and over."""
    m = bpy.data.materials.get("smoke")
    if not m:
        m = mat("smoke", srgb("#b9b0a3"), 1.0, **{"Specular IOR Level": 0.0}); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]; m.surface_render_method = "BLENDED"
        lw = N.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.5; inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0; L.new(lw.outputs["Facing"], inv.inputs[1])
        pw = N.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 2.2; L.new(inv.outputs[0], pw.inputs[0]); inf = N.new("ShaderNodeObjectInfo"); mu = N.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; L.new(pw.outputs[0], mu.inputs[0]); L.new(inf.outputs["Alpha"], mu.inputs[1]); L.new(mu.outputs[0], b.inputs["Alpha"])
    bpy.ops.mesh.primitive_ico_sphere_add(radius=1, subdivisions=4); s0 = bpy.context.object
    for v_ in s0.data.vertices: v_.co *= 1 + 0.3 * noise.noise(v_.co * 1.7)
    for p_ in s0.data.polygons: p_.use_smooth = True
    s0.data.materials.append(m); s0.hide_render = True; off = Vector(off)
    for i in range(n):
        c = bpy.data.objects.new("puff", s0.data); bpy.context.collection.objects.link(c); c.visible_shadow = False; jit = Vector((rnd.uniform(-.5, .5), rnd.uniform(-.5, .5), 0)); c.rotation_euler = (rnd.random() * 6, rnd.random() * 6, rnd.random() * 6)
        for fr in range(1, total + 2, 2):
            t = (i / n + (fr - 1) / a.fps / 6.5) % 1; src = source(fr) + off
            c.location = src + Vector((2.2 * t * t * flip, 1.6 * t, 7.5 * t ** 0.8)) * size + jit * t * 2 * size; c.scale = [size * (0.22 + 1.5 * t)] * 3; c.color = (1, 1, 1, 0.42 * min(1, t * 9) * (1 - t) ** 1.5)
            for path_ in ("location", "scale", "color"): c.keyframe_insert(path_, frame=fr)


if not left:
    smoke(lambda fr: Vector((4.0, 17 - 1.5 * (fr - 1) / a.fps, RAIL)), 16, 0.8, (0, -2.25, 3.8)); smoke(lambda fr: Vector((19.5, 20 + 0.9 * (fr - 1) / a.fps, BENCH + RAIL)), 12, 0.7, (0, -2.25, 3.8))
    for (at, r) in spots[:2]: smoke(lambda fr, at=at: Vector(at), 14, 1.0, (-1.4 if r == 0 else 1.4, -1.9 if r == 0 else 1.9, 9.0))


# ---------------------------------------------------------------- the gangs
SHIRT, TROUSER, SKIN = ["#a89d88", "#8f8571", "#b5aa94", "#6f7a80", "#84705a", "#9a8a6e"], ["#4a4640", "#5b5346", "#3d4248"], ["#4d3527", "#5d4130", "#6e4d38", "#3f2c21", "#9a7355"]


def labourer(pose):
    """A faceless labourer facing -y in shirt, trousers and straw hat: digging, swinging a pick, carrying or standing."""
    shirt, trousers, skin, straw, tool = (mat(k, c, 0.85) for k, c in (("shirt", srgb(SHIRT[0])), ("trousers", srgb(TROUSER[0])), ("skin", srgb(SKIN[0])), ("straw", srgb("#b79f6b")), ("tool", srgb("#6b5233"))))
    bend_ = {"dig": 0.75, "pick": 0.35, "carry": 0.1, "stand": 0.0}[pose]; hip, sh = Vector((0, 0, 0.88)), Vector((0, -math.sin(bend_) * 0.5, 0.88 + math.cos(bend_) * 0.5)); head = sh + Vector((0, -math.sin(bend_ * 1.2) * 0.26, 0.1 + math.cos(bend_) * 0.17))
    legs = []
    for s_ in (-1, 1):
        fy = {"dig": -0.2 * s_, "pick": -0.18 * s_, "carry": -0.2 * s_, "stand": 0.0}[pose]; before = set(bpy.data.objects); kn = Vector((0.12 * s_, fy * 0.6 - 0.07 * bend_, 0.47))
        capsule(0.065, (0.13 * s_, fy, 0.07), kn, trousers); capsule(0.085, kn, hip + Vector((0.08 * s_, 0, 0)), trousers); legs += [o for o in bpy.data.objects if o not in before]
    before = set(bpy.data.objects); capsule(0.15, hip + Vector((0, 0, 0.06)), sh - Vector((0, 0, 0.02)), shirt)
    hands = {"dig": ((-0.05, -0.72, 0.72), (0.06, -0.5, 0.98)), "pick": ((-0.07, -0.42, 1.78), (0.07, -0.34, 1.72)), "carry": ((-0.2, -0.16, 1.62), (0.2, -0.16, 1.62)), "stand": ((-0.27, -0.06, 0.82), (0.1, -0.24, 1.08))}[pose]
    for s_, h in zip((-1, 1), hands):
        S0, h = sh + Vector((0.19 * s_, 0, -0.02)), Vector(h); el = (S0 + h) / 2 + Vector((0.1 * s_, 0.05, -0.1)); capsule(0.052, S0, el, shirt); capsule(0.042, el, h, shirt)
    torso = fuse([o for o in bpy.data.objects if o not in before], "torso", 0.02); legs = fuse(legs, "legs", 0.02)
    before = set(bpy.data.objects); capsule(0.05, sh, head, skin); sphere(0.105, head, skin); hd = fuse([o for o in bpy.data.objects if o not in before], "head", 0.015)
    tilt = (bend_ * 0.9, 0, 0); up = Matrix.Rotation(bend_ * 0.9, 3, "X") @ Vector((0, 0, 1)); ext = [cyl(0.2, 0.016, head + up * 0.06, straw, verts=28, rot=tilt), cyl(0.105, 0.1, head + up * 0.11, straw, r2=0.085, verts=24, rot=tilt)]
    if pose == "dig": ext += [rod((0.08, -0.42, 1.06), (-0.12, -1.1, 0.24), 0.018, tool), cyl(0.12, 0.3, (-0.14, -1.2, 0.14), iron, r2=0.07, verts=4, rot=(0.9, 0, 0))]
    if pose == "pick": ext += [rod((0, -0.2, 1.6), (0, -0.62, 2.3), 0.018, tool), rod((0, -0.86, 2.14), (0, -0.4, 2.42), 0.026, iron)]
    if pose == "carry": ext.append(cyl(0.24, 0.24, (0, -0.02, 1.86), tool, r2=0.33, verts=24)); ext.append(cyl(0.3, 0.12, (0, -0.02, 2.0), spoil, r2=0.1, verts=20))
    return [torso, legs, hd, one(ext, "ext")]


if not left:
    stock = {k: labourer(k) for k in ("dig", "pick", "carry", "stand")}; hide([o for l in stock.values() for o in l])
    wear = [[mat(f"{n_}{i}", srgb(c), 0.85) for i, c in enumerate(l)] for n_, l in (("sh", SHIRT), ("tr", TROUSER), ("sk", SKIN))]

    def man(pose, x, y, face):
        s_ = rnd.uniform(0.94, 1.06); parts = copy(stock[pose], (x, y, ground(x, y) - 0.03), face + rnd.uniform(-.3, .3), s_)
        for o, l in zip(parts, wear): o.material_slots[0].link = "OBJECT"; o.material_slots[0].material = rnd.choice(l)
    gangs = [(-6.5, 8, 11, 2.6, 5), (-7.5, 24, 14, 2.4, 6), (8.6, 6, 8, 1.3, 6), (-5.5, 47, 14, 3, 7), (8.2, 33, 10, 1.4, 9), (-4, 70, 18, 4, 10), (15.8, 2, 8, 0.6, 7), (16.2, 40, 14, 0.8, 14), (-21.8, 12, 10, 0.9, 9), (-21.5, 52, 12, 1, 9), (22.6, 12, 9, 0.7, 10), (-32, 40, 14, 2, 16), (31, 46, 14, 2, 14), (-6, 100, 16, 4, 12)]
    for gx, gy, n_, sx, sy in gangs:
        for _ in range(n_):
            x, y = gx + rnd.gauss(0, sx), gy + rnd.uniform(-sy, sy) ; x += bend(y)
            if any(u0 - 0.6 < abs(x - bend(y)) < u1 + 0.3 for u0, u1 in ((10, 15), (24, 29), (37, 42))): continue       # nobody works on a bank that steep
            if min(abs(x - bend(y) - t) for t in (4.0, 19.5, -17.5, -33.0)) < 1.6 or (abs(x - 1) < 2 and y < -2): continue
            man(rnd.choices(("dig", "pick", "carry", "stand"), (4, 3, 2, 2))[0], x, y, rnd.uniform(-math.pi, math.pi) if abs(gx) < 9 else (math.pi / 2 if gx < 0 else -math.pi / 2) * rnd.choice((1, 1, -0.4)))
else:
    # Rain has collected where the canal was to be.
    if not dry:
        bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 190, 0.22)); w = bpy.context.object; w.scale = (60, 480, 1); bpy.ops.object.transform_apply(location=False, scale=True)
        pool = mat("pool", srgb("#2f3422"), 0.3, **{"IOR": 1.33, "Specular IOR Level": 0.22}); N, L, b_ = pool.node_tree.nodes, pool.node_tree.links, pool.node_tree.nodes["Principled BSDF"]
        geo = N.new("ShaderNodeNewGeometry"); nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.16; nz.inputs["Detail"].default_value = 9; nz.inputs["Roughness"].default_value = 0.65; L.new(geo.outputs["Position"], nz.inputs["Vector"])
        scum = N.new("ShaderNodeValToRGB"); scum.color_ramp.elements[0].position, scum.color_ramp.elements[0].color = 0.47, (*srgb("#2b3023"), 1); scum.color_ramp.elements[1].position, scum.color_ramp.elements[1].color = 0.57, (*srgb("#56642c"), 1)   # weed on still water
        L.new(nz.outputs["Fac"], scum.inputs["Fac"]); L.new(scum.outputs["Color"], b_.inputs["Base Color"])
        rf = N.new("ShaderNodeMapRange"); rf.inputs["From Min"].default_value, rf.inputs["From Max"].default_value, rf.inputs["To Min"].default_value, rf.inputs["To Max"].default_value = 0.47, 0.57, 0.16, 0.85; L.new(nz.outputs["Fac"], rf.inputs["Value"]); L.new(rf.outputs["Result"], b_.inputs["Roughness"])
        finish(w, pool)

# ---------------------------------------------------------------- things lying about
logs = []
for x, y in ((-4.4, 3), (-2.2, 31), (9.0, 17), (-9.0, 58), (22.6, 13), (-22.5, 2)):
    for k in range(7): z, ln, t = ground(x, y, False) + 0.13 + 0.2 * (k // 4), rnd.uniform(1.4, 2.2), rnd.uniform(-.16, .16); cx, cy = x + rnd.gauss(0, .25), y + (k % 4) * 0.3 + 0.15 * (k // 4); logs.append(rod((cx - ln, cy - ln * t, z), (cx + ln, cy + ln * t, z), rnd.uniform(0.08, 0.13), timber, 10))
one(logs, "logs")
clods = []
for k in range(4):
    bpy.ops.mesh.primitive_ico_sphere_add(radius=1, subdivisions=3); o = bpy.context.object
    for v_ in o.data.vertices: d = 1 + 0.5 * noise.noise(v_.co * 1.3 + Vector((k * 9, 0, 0))) + 0.18 * noise.noise(v_.co * 3.7); v_.co = Vector((v_.co.x * d, v_.co.y * d * 0.85, v_.co.z * d * 0.62))
    o.data.materials.append(earth_m); o.hide_render = True; clods.append(o)
for _ in range(1500):
    y = -34 + 150 * rnd.random() ** 1.2; x = rnd.choice((rnd.uniform(-10.5, 10.5), rnd.uniform(-24, 24))); s_ = 0.05 + 0.32 * rnd.random() ** 3
    if min(abs(x - t) for t in (4.0, 19.5, -17.5)) > 1.2: c = bpy.data.objects.new("clod", rnd.choice(clods).data); bpy.context.collection.objects.link(c); c.location = (x, y, ground(x, y) + s_ * 0.1); c.rotation_euler = (rnd.uniform(-.4, .4), rnd.uniform(-.4, .4), rnd.random() * 6); c.scale = [s_] * 3

# ---------------------------------------------------------------- light and camera
if left and not dry: sky(scene, srgb("#b4bcae"), srgb("#78877f"), 1.0); sun((0.5 * flip, 0.35, -0.75), 2.6, (0.98, 0.95, 0.86), 6.0)
elif dry: sky(scene, srgb("#dccfae"), srgb("#8ea0aa"), 0.8); sun((0.62 * flip, 0.28, -0.5), 5.0, (1.0, 0.86, 0.66), 1.5)
else: sky(scene, srgb("#d6c4a0"), srgb("#8b9690"), 0.85); sun((0.62 * flip, 0.3, -0.52), 5.4, (1.0, 0.83, 0.61), 1.8)
# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the default (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (([Vector((2.0, -33, 17.5)), Vector((-3, 45, 3.5))], [Vector((1.0, -24, 15.5)), Vector((-3.5, 48, 4))]), 36, 8),          # down the length of the cutting
    "high": (([Vector((-40, -26, 40)), Vector((4, 50, 2))], [Vector((-34, -18, 36)), Vector((4, 54, 2))]), 40, 8),                      # from the hill above
    "floor": (([Vector((7.6, -7.5, 1.5)), Vector((-2.5, 34, 5.2))], [Vector((7.2, -4.5, 1.6)), Vector((-2.8, 36, 5.6))]), 42, 5.6),       # on the floor, beside the track
    "machine": (([Vector((2.2, EX - 25, 2.6)), Vector((-12.0, EX, 6.4))], [Vector((1.2, EX - 20.5, 2.5)), Vector((-12.4, EX, 7.4))]), 42, 5.6),   # at the excavator's feet
    "bench": (([Vector((21.9, -12, 9.0)), Vector((4, 42, 5.0))], [Vector((21.6, -7.5, 8.8)), Vector((4, 45, 5.2))]), 40, 5.6),         # along a terrace
    "rim": (([Vector((41, 0, 25.5)), Vector((-14, 37, 7))], [Vector((38.5, 3, 24.0)), Vector((-14, 38, 7))]), 40, 5.6),                # from the edge of the forest, across
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
if left and not dry: cine = cinematic(scene, spec, fog=srgb("#a3ab9c"), near=18, far=330, density=0.93, bloom=0.2, threshold=1.5, saturation=0.76, gain=(1.0, 1.01, 0.95))
else: cine = cinematic(scene, spec, fog=srgb("#c3b290" if dry else "#b09c7c"), near=26, far=420, density=0.9, bloom=0.2, threshold=1.6, saturation=0.8)
render(scene, a, frames, exposure=(0.35 if left else 0.25) if cine else 0.2, raytracing=False)
