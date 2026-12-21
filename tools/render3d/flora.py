"""What grows, the land it grows on, and smoke: the canal set's jungle (dig.py), shared so that every set outdoors can
have it. Plants are built once as a few meshes and copied thousands of times; the land is a height function turned into
a mesh whose colour layer says where the forest floor is. Nothing here draws by itself: a set makes a Flora with its own
random source, so that the same spec always gives the same picture.

    fl = Flora(rnd)                        # materials and a stock of trees, palms, bushes and banana plants
    land = fl.land(height, xs, ys, green)  # height(x, y) -> z; green(x, y, z) -> 0..1 forest floor
    fl.forest(height, spots)               # spots: [(x, y, scale, kind)] with kind "tree" | "palm" | "bush" | "banana"
    fl.smoke(source, n, size, off, frames, fps)
"""
import math, random
import bpy
from mathutils import Vector, noise
from common import srgb, mat, wood

LEAF = ["#4c6128", "#3c5524", "#5d6d2e", "#34491f", "#6a7535"]


def leaf_mat(i, c):
    """A leaf colour that varies a little from copy to copy (Object Info's random)."""
    m = mat(f"leaf{i}", srgb(c), 0.6, **{"Specular IOR Level": 0.25}); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    inf = N.new("ShaderNodeObjectInfo"); hs = N.new("ShaderNodeHueSaturation"); hs.inputs["Color"].default_value = (*srgb(c), 1)
    mr = N.new("ShaderNodeMapRange"); mr.inputs["To Min"].default_value, mr.inputs["To Max"].default_value = 0.65, 1.3
    L.new(inf.outputs["Random"], mr.inputs["Value"]); L.new(mr.outputs["Result"], hs.inputs["Value"]); L.new(hs.outputs["Color"], b.inputs["Base Color"])
    return m


def earth(cols=("#4f3626", "#775034", "#5d402c", "#8c6440", "#6b4a31"), grass="#33411f", canopy=None):
    """Bare earth in bands, turning to the forest floor where the 'green' colour layer says so. With canopy=(dark, light),
    the green is a mottled roof of tree crowns instead (for forest seen from far off, under the trees that are placed)."""
    m = mat("earth", srgb(cols[0]), 0.95); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    geo = N.new("ShaderNodeNewGeometry"); sep = N.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Position"], sep.inputs["Vector"])
    nz = N.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 0.22; nz.inputs["Detail"].default_value = 8; L.new(geo.outputs["Position"], nz.inputs["Vector"])
    add = N.new("ShaderNodeMath"); add.operation = "MULTIPLY_ADD"; add.inputs[1].default_value = 7.0; L.new(nz.outputs["Fac"], add.inputs[0]); L.new(sep.outputs["Z"], add.inputs[2])
    sc = N.new("ShaderNodeMath"); sc.operation = "MULTIPLY"; sc.inputs[1].default_value = 1 / 30; L.new(add.outputs[0], sc.inputs[0])
    ramp = N.new("ShaderNodeValToRGB"); cr = ramp.color_ramp; L.new(sc.outputs[0], ramp.inputs["Fac"])
    cr.elements[0].position, cr.elements[0].color = 0.05, (*srgb(cols[0]), 1); cr.elements[1].position, cr.elements[1].color = 0.95, (*srgb(cols[4]), 1)
    for p, c in ((0.28, cols[1]), (0.5, cols[2]), (0.72, cols[3])): e = cr.elements.new(p); e.color = (*srgb(c), 1)
    fine = N.new("ShaderNodeTexNoise"); fine.inputs["Scale"].default_value = 1.5; fine.inputs["Detail"].default_value = 12; fine.inputs["Roughness"].default_value = 0.68; L.new(geo.outputs["Position"], fine.inputs["Vector"])
    mul = N.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"; mul.inputs[0].default_value = 0.8
    vr = N.new("ShaderNodeValToRGB"); vr.color_ramp.elements[0].position, vr.color_ramp.elements[0].color = 0.34, (0.36, 0.34, 0.33, 1); vr.color_ramp.elements[1].position = 0.62; L.new(fine.outputs["Fac"], vr.inputs["Fac"])
    L.new(ramp.outputs["Color"], mul.inputs[6]); L.new(vr.outputs["Color"], mul.inputs[7])
    col = N.new("ShaderNodeVertexColor"); col.layer_name = "green"; grow = N.new("ShaderNodeMix"); grow.data_type = "RGBA"; L.new(col.outputs["Color"], grow.inputs[0])
    L.new(mul.outputs[2], grow.inputs[6]); grow.inputs[7].default_value = (*srgb(grass), 1); L.new(grow.outputs[2], b.inputs["Base Color"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.9; bp.inputs["Distance"].default_value = 0.3; L.new(fine.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    if canopy:   # crowns: cells of light and shadow, and bumps as big as trees
        cells = N.new("ShaderNodeTexVoronoi"); cells.inputs["Scale"].default_value = 0.11; L.new(geo.outputs["Position"], cells.inputs["Vector"])
        crown = N.new("ShaderNodeTexNoise"); crown.inputs["Scale"].default_value = 0.035; crown.inputs["Detail"].default_value = 6; L.new(geo.outputs["Position"], crown.inputs["Vector"])
        mixf = N.new("ShaderNodeMath"); mixf.operation = "MULTIPLY_ADD"; mixf.inputs[1].default_value = 0.55; L.new(crown.outputs["Fac"], mixf.inputs[0]); L.new(cells.outputs["Distance"], mixf.inputs[2])
        cr2 = N.new("ShaderNodeValToRGB"); L.new(mixf.outputs[0], cr2.inputs["Fac"])
        cr2.color_ramp.elements[0].position, cr2.color_ramp.elements[0].color = 0.25, (*srgb(canopy[1]), 1); cr2.color_ramp.elements[1].position, cr2.color_ramp.elements[1].color = 0.95, (*srgb(canopy[0]), 1)
        L.new(cr2.outputs["Color"], grow.inputs[7])
        bp2 = N.new("ShaderNodeBump"); bp2.inputs["Strength"].default_value = 1.0; bp2.inputs["Distance"].default_value = 4.0; L.new(cells.outputs["Distance"], bp2.inputs["Height"]); L.new(bp.outputs["Normal"], bp2.inputs["Normal"]); L.new(bp2.outputs["Normal"], b.inputs["Normal"])
    b.inputs["Specular IOR Level"].default_value = 0.08
    return m


def axis(fine, near, far, grow, start=0.0):
    """Grid lines from `start`: `fine` apart up to `near`, then each step `grow` times the last, up to `far`."""
    out, x, s = [start], start, fine
    while x < far: s = fine if x - start < near else s * grow; x += s; out.append(x)
    return out


class Flora:
    def __init__(self, rnd, seed=(0.0, 0.0)):
        self.rnd = rnd; self.seed = Vector((seed[0], seed[1], 0))
        self.leaves = [leaf_mat(i, c) for i, c in enumerate(LEAF)]
        self.bark = wood("bark", srgb("#584b3c"), srgb("#352c22"), (6, 6, 0.8))
        self._stock = None

    # ------------------------------------------------------------ noise
    def n3(self, x, y, s, z=0.0): return noise.noise(Vector((x * s, y * s, z)) + self.seed)
    def fbm(self, x, y, s, o=4): return noise.fractal(Vector((x * s, y * s, 3.1)) + self.seed, 1.0, 2.0, o)

    # ------------------------------------------------------------ the land
    def land(self, height, xs, ys, green, m=None, name="land"):
        v, f, g = [], [], []
        for y in ys:
            for x in xs: z = height(x, y); v.append((x, y, z)); g.append(max(0.0, min(1.0, green(x, y, z))))
        W = len(xs)
        for j in range(len(ys) - 1): f += [(j * W + i, j * W + i + 1, (j + 1) * W + i + 1, (j + 1) * W + i) for i in range(W - 1)]
        me = bpy.data.meshes.new(name); me.from_pydata(v, [], f); me.polygons.foreach_set("use_smooth", [True] * len(f))
        layer = me.color_attributes.new("green", "FLOAT_COLOR", "POINT"); layer.data.foreach_set("color", [c for k in g for c in (k, k, k, 1.0)])
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(m or earth()); me.update()
        return o

    def ridge(self, y, x0, x1, tall, base, color="#3c4a35", n=160, depth=60, name="ridge"):
        """A far line of hills, a strip that rises from `base` to its crest, for the haze to swallow."""
        rv = []
        for i in range(n + 1): x = x0 + (x1 - x0) * i / n; t = tall * (0.75 + 0.75 * self.fbm(x, y, 0.006, 5)); rv += [(x, y, base), (x, y + depth, base + t)]
        me = bpy.data.meshes.new(name); me.from_pydata(rv, [], [(2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1) for i in range(n)]); me.materials.append(mat(name, srgb(color), 1.0))
        o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o

    # ------------------------------------------------------------ what grows
    class Plant:
        """Leaves and stems in one mesh, so that a forest is copies of a few."""
        def __init__(self, rnd): self.v, self.f, self.m, self.rnd = [], [], [], rnd

        def quad(self, p, d, side, ln, wd, m=0):
            n = len(self.v); tip = p + d * ln; mid = p + d * ln * 0.45; self.v += [p, mid + side * wd / 2, tip, mid - side * wd / 2]; self.f.append((n, n + 1, n + 2, n + 3)); self.m.append(m)

        def clump(self, c, r, count, ln=0.7, flat=0.75):
            rnd = self.rnd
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

        def done(self, name, leaf, bark):
            me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in self.v], [], self.f); me.materials.append(leaf); me.materials.append(bark)
            me.polygons.foreach_set("material_index", self.m); me.update(); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); o.hide_render = o.hide_viewport = True
            return o

    def tree(self, h, leaf, crowns=7, leaves=300):
        rnd, p = self.rnd, Flora.Plant(self.rnd); lean = Vector((rnd.uniform(-.1, .1), rnd.uniform(-.1, .1), 1)); pts = [lean * (h * 0.5 * i / 5) + Vector((0.2 * math.sin(i), 0.2 * math.cos(i * 1.7), -0.6 if i == 0 else 0)) for i in range(6)]
        p.stem(pts, 0.42, 0.2); top = pts[-1]
        for k in range(crowns):
            ang, rr = k * 2.4 + rnd.random(), (0 if k == 0 else rnd.uniform(1.8, 3.4)); c = top + Vector((math.cos(ang) * rr, math.sin(ang) * rr, rnd.uniform(-0.8, 2.4) + (1.6 if k == 0 else 0)))
            p.stem([top - Vector((0, 0, 1.2)), c], 0.14, 0.05, k=5); p.clump(c, rnd.uniform(1.7, 2.6), leaves, 0.75, 0.62)
        return p.done("tree", leaf, self.bark)

    def palm(self, h, leaf):
        rnd, p = self.rnd, Flora.Plant(self.rnd); pts = [Vector((0.9 * (i / 7) ** 2, 0, h * i / 7 - (0.6 if i == 0 else 0))) for i in range(8)]; p.stem(pts, 0.24, 0.15); top = pts[-1]
        for k in range(17):
            ang, up, ln = k * 2.4, rnd.uniform(0.1, 1.15), rnd.uniform(3.0, 4.2); d = Vector((math.cos(ang), math.sin(ang), 0)); prev = top
            for j in range(1, 15):
                t = j / 14; q = top + d * ln * t + Vector((0, 0, ln * (up * t - 1.15 * t * t))); along = (q - prev).normalized(); side = along.cross(Vector((0, 0, 1))).normalized()
                for s_ in (-1, 1): p.quad(q, (side * s_ + along * 0.6 - Vector((0, 0, 0.35))).normalized(), along, 1.05 * math.sin(math.pi * min(1, t * 0.85 + 0.12)), 0.17)
                prev = q
        return p.done("palm", leaf, self.bark)

    def bush(self, r, leaf, ln=0.5, n=260):
        rnd, p = self.rnd, Flora.Plant(self.rnd)
        for k in range(4): p.clump(Vector((rnd.uniform(-.6, .6) * r, rnd.uniform(-.6, .6) * r, r * rnd.uniform(0.2, 0.55))), r * rnd.uniform(0.5, 0.75), n // 4, ln, 0.8)
        return p.done("bush", leaf, self.bark)

    def banana(self, leaf):
        rnd, p = self.rnd, Flora.Plant(self.rnd)
        for k in range(11):
            ang, up, ln = k * 2.4, rnd.uniform(0.7, 1.7), rnd.uniform(1.5, 2.6); d = Vector((math.cos(ang), math.sin(ang), 0)); side = d.cross(Vector((0, 0, 1))); n = len(p.v)
            for j in range(7):
                t = j / 6; q = d * ln * t + Vector((0, 0, 0.2 + ln * (up * t - 0.95 * t * t))); wd = 0.34 * math.sin(math.pi * (0.08 + 0.9 * t)); p.v += [q + side * wd, q - Vector((0, 0, 0.06)), q - side * wd]
            for j in range(6):
                for i in range(2): p.f.append((n + j * 3 + i, n + j * 3 + i + 1, n + j * 3 + i + 4, n + j * 3 + i + 3)); p.m.append(0)
        return p.done("banana", leaf, self.bark)

    def stock(self, light=False):
        """A few of each kind. `light` builds them with fewer leaves, for forest only seen from far off."""
        if self._stock is None:
            rnd, L = self.rnd, self.leaves; leaves = 140 if light else 300
            self._stock = {"tree": [self.tree(rnd.uniform(11, 17), L[i % 5], 6 if light else 7, leaves) for i in range(5)],
                           "palm": [self.palm(rnd.uniform(7, 11), L[(i + 2) % 5]) for i in range(3)],
                           "bush": [self.bush(rnd.uniform(1.0, 1.5), L[i % 5], 0.5, 160 if light else 260) for i in range(5)],
                           "banana": [self.banana(L[i]) for i in (0, 2)]}
        return self._stock

    def put(self, kind, x, y, z, s=1.0):
        rnd = self.rnd; c = bpy.data.objects.new("p", rnd.choice(self.stock()[kind]).data); bpy.context.collection.objects.link(c)
        c.location = (x, y, z); c.rotation_euler = (rnd.uniform(-.06, .06), rnd.uniform(-.06, .06), rnd.random() * math.tau); c.scale = [s * rnd.uniform(0.9, 1.1)] * 3
        return c

    def forest(self, height, spots, sink=0.1):
        for x, y, s, kind in spots: self.put(kind, x, y, height(x, y) - sink, s)

    # ------------------------------------------------------------ smoke
    def smoke(self, source, n, size, off, frames, fps, drift=(2.2, 1.6), color="#b9b0a3", alpha=0.42, period=6.5):
        """Puffs that rise, spread and fade, over and over. source(frame) -> where the chimney is."""
        rnd = self.rnd; m = bpy.data.materials.get("smoke_" + color)
        if not m:
            m = mat("smoke_" + color, srgb(color), 1.0, **{"Specular IOR Level": 0.0}); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]; m.surface_render_method = "BLENDED"
            lw = N.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.5; inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0; L.new(lw.outputs["Facing"], inv.inputs[1])
            pw = N.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 2.2; L.new(inv.outputs[0], pw.inputs[0]); inf = N.new("ShaderNodeObjectInfo"); mu = N.new("ShaderNodeMath"); mu.operation = "MULTIPLY"; L.new(pw.outputs[0], mu.inputs[0]); L.new(inf.outputs["Alpha"], mu.inputs[1]); L.new(mu.outputs[0], b.inputs["Alpha"])
        bpy.ops.mesh.primitive_ico_sphere_add(radius=1, subdivisions=4); s0 = bpy.context.object
        for v_ in s0.data.vertices: v_.co *= 1 + 0.3 * noise.noise(v_.co * 1.7)
        for p_ in s0.data.polygons: p_.use_smooth = True
        s0.data.materials.append(m); s0.hide_render = True; off = Vector(off)
        for i in range(n):
            c = bpy.data.objects.new("puff", s0.data); bpy.context.collection.objects.link(c); c.visible_shadow = False; jit = Vector((rnd.uniform(-.5, .5), rnd.uniform(-.5, .5), 0)); c.rotation_euler = (rnd.random() * 6, rnd.random() * 6, rnd.random() * 6)
            for fr in range(1, frames + 2, 2):
                t = (i / n + (fr - 1) / fps / period) % 1; src = source(fr) + off
                c.location = src + Vector((drift[0] * t * t, drift[1] * t, 7.5 * t ** 0.8)) * size + jit * t * 2 * size; c.scale = [size * (0.22 + 1.5 * t)] * 3; c.color = (1, 1, 1, alpha * min(1, t * 9) * (1 - t) ** 1.5)
                for path_ in ("location", "scale", "color"): c.keyframe_insert(path_, frame=fr)

    # ------------------------------------------------------------ clouds
    def clouds(self, xr, yr, zr, n, size):
        """Fair-weather cumulus: soft-edged puffs, bunched, lit by the sun (they cast no shadow)."""
        rnd = self.rnd; cloud = bpy.data.materials.get("cloud")
        if not cloud:
            cloud = mat("cloud", srgb("#f3f1ea"), 1.0, **{"Specular IOR Level": 0.0, "Emission Color": (*srgb("#f6f2e8"), 1), "Emission Strength": 0.35}); cloud.surface_render_method = "BLENDED"
            N, L, b = cloud.node_tree.nodes, cloud.node_tree.links, cloud.node_tree.nodes["Principled BSDF"]
            lw = N.new("ShaderNodeLayerWeight"); lw.inputs["Blend"].default_value = 0.55; inv = N.new("ShaderNodeMath"); inv.operation = "SUBTRACT"; inv.inputs[0].default_value = 1.0
            L.new(lw.outputs["Facing"], inv.inputs[1]); pw = N.new("ShaderNodeMath"); pw.operation = "POWER"; pw.inputs[1].default_value = 1.6; L.new(inv.outputs[0], pw.inputs[0]); L.new(pw.outputs[0], b.inputs["Alpha"])
        bpy.ops.mesh.primitive_ico_sphere_add(radius=1, subdivisions=3); puff = bpy.context.object; puff.data.materials.append(cloud); puff.hide_render = True
        for v_ in puff.data.vertices: v_.co *= 1 + 0.25 * noise.noise(v_.co * 1.9)
        for p_ in puff.data.polygons: p_.use_smooth = True
        for _ in range(n):
            cx, cy, cz = rnd.uniform(*xr), rnd.uniform(*yr), rnd.uniform(*zr); sz = rnd.uniform(*size)
            for _ in range(rnd.randint(7, 12)):
                c = bpy.data.objects.new("cloud", puff.data); bpy.context.collection.objects.link(c); c.visible_shadow = False
                c.location = (cx + rnd.gauss(0, sz * 0.9), cy + rnd.gauss(0, sz * 0.3), cz + abs(rnd.gauss(0, sz * 0.35))); c.scale = (sz * rnd.uniform(0.5, 1.0), sz * rnd.uniform(0.4, 0.7), sz * rnd.uniform(0.35, 0.6))
