"""Building blocks for rooms (study.py): people of about 1850 to 1930 seated or at work, books by the shelf, framed pictures,
carpets, wallpaper, curtains, a fire. In Blender's own axes: x across, y away, z up, in metres. The patterns are drawn here
with numbers, so a set needs no picture files.

The rooms follow photographs of the time: a private library held by the Library of Congress (LCCN 2012647919), George von
Lengerke Meyer's library at Hamilton, Horace Howard Furness at a desk in the Lindenshade library, William Pinkerton's office."""
import math, random
import bpy
import numpy as np
from mathutils import Vector, Matrix
from common import srgb, mat, finish, cyl, sphere, capsule, fuse
from kit import Build


# ---------------------------------------------------------------- shapes
def mesh(name, verts, faces, m, smooth=True):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(v) for v in verts], [], faces); me.update()
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(m)
    if smooth: me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    return o


def rings(name, rows, m, close=True):
    """Joins rings of points (each the same number) into one skin, closed at both ends."""
    n, v, f = len(rows[0]), [p for r in rows for p in r], []
    for k in range(len(rows) - 1): f += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    if close: f += [tuple(reversed(range(n))), tuple(range((len(rows) - 1) * n, len(rows) * n))]
    return mesh(name, v, f, m)


def lathe(profile, at, m, n=40, soft=False):
    """Turned on a lathe: (radius, height) pairs from the foot up; soft draws a flowing line through them."""
    x, y, z = at
    if soft:
        P = [np.array(p, float) for p in (profile[0], *profile, profile[-1])]
        profile = [tuple(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)) for a, b, c, d in zip(P, P[1:], P[2:], P[3:]) for t in (0, 0.2, 0.4, 0.6, 0.8)] + [profile[-1]]
    o = rings("turned", [[(x + r * math.cos(2 * math.pi * i / n), y + r * math.sin(2 * math.pi * i / n), z + h) for i in range(n)] for r, h in profile], m)
    e = o.modifiers.new("edges", "EDGE_SPLIT"); e.split_angle = math.radians(50)
    return o


def body(sections, m, n=36):
    """A torso from cross-sections (centre x, y, z, half width, half depth), a little squarer than an ellipse."""
    def ring(cx, cy, cz, rx, ry):
        out = []
        for i in range(n):
            t = 2 * math.pi * i / n; c, s = math.cos(t), math.sin(t); out.append((cx + rx * math.copysign(abs(c) ** 0.85, c), cy + ry * math.copysign(abs(s) ** 0.85, s), cz))
        return out
    return rings("torso", [ring(*s) for s in sections], m)


def limb(points, m, n=20):
    """A sleeve or a leg along a line of (x, y, z, radius)."""
    P, rows = [Vector(p[:3]) for p in points], []
    for k, p in enumerate(points):
        d = (P[min(k + 1, len(P) - 1)] - P[max(k - 1, 0)]).normalized(); a = d.orthogonal().normalized() if k == 0 else (a - d * a.dot(d)).normalized(); b = d.cross(a)
        rows.append([P[k] + p[3] * (a * math.cos(2 * math.pi * i / n) + b * math.sin(2 * math.pi * i / n)) for i in range(n)])
    return rings("limb", rows, m)


def egg(at, size, m, turn=(0, 0, 0)):
    """A stretched ball. Its size goes into its points, not its scale: joined parts take on the first one's scale, and with it
    the fineness of fuse(), which made a bust of a million points."""
    from mathutils import Euler
    o = sphere(1.0, (0, 0, 0), m); o.data.transform(Matrix.Translation(at) @ Euler(turn).to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1))); o.data.update(); return o


def one(objs, name):
    """Joins parts, their shapes made final first, into one object that keeps all their materials; its origin is the world's."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.convert(target="MESH")
    if len(objs) > 1: bpy.ops.object.join()
    o = bpy.context.object; o.name = name
    bpy.context.scene.cursor.location = (0, 0, 0); bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    return o


def place(objs, at, rot=0.0):
    """Stands a finished group somewhere, turned about z."""
    M = Matrix.Translation(at) @ Matrix.Rotation(rot, 4, "Z")
    bpy.context.view_layer.update()
    for o in objs:
        if o.parent is None: o.matrix_world = M @ o.matrix_world
    return objs


# ---------------------------------------------------------------- patterns, drawn with numbers
def picture(name, rgb):
    """An image from an array of rows (top first) of sRGB colours, 0 to 1."""
    h, w, _ = rgb.shape
    img = bpy.data.images.new(name, w, h)
    px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(rgb[::-1], 0, 1); img.pixels.foreach_set(px.ravel()); img.update(); img.pack()
    return img


def hexes(*cs): return np.array([[int(c[i:i + 2], 16) / 255 for i in (1, 3, 5)] for c in cs], np.float32)


def printed(name, img, rough=0.85, glow=0.0, bump=0.0, repeat=None, **extra):
    """A material that shows a picture by the object's UVs, or, with repeat (metres each way), across it by position."""
    m = mat(name, (1, 1, 1), rough, **extra); N, L = m.node_tree.nodes, m.node_tree.links; b = N["Principled BSDF"]
    t = N.new("ShaderNodeTexImage"); t.image = img
    tc = N.new("ShaderNodeTexCoord")
    if repeat:
        mp = N.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (1 / repeat[0], 1 / repeat[1], 1); L.new(tc.outputs["UV"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], t.inputs["Vector"])
    else: L.new(tc.outputs["UV"], t.inputs["Vector"])
    L.new(t.outputs["Color"], b.inputs["Base Color"])
    if glow: L.new(t.outputs["Color"], b.inputs["Emission Color"]); b.inputs["Emission Strength"].default_value = glow
    if bump:
        bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.004; L.new(t.outputs["Color"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def panel(name, corner, across, up, m, metres=False, curl=0.0, n=1):
    """A flat piece with UVs: its lower left corner and its two sides. metres: the UVs count metres (for a repeated pattern)."""
    c, a, u = Vector(corner), Vector(across), Vector(up); nrm = a.cross(u).normalized()
    v = [c + a * (i / n) + u * (j / n) + nrm * curl * ((2 * i / n - 1) ** 2 * 0.6 + (j / n) ** 3) for j in range(n + 1) for i in range(n + 1)]
    f = [(j * (n + 1) + i, j * (n + 1) + i + 1, (j + 1) * (n + 1) + i + 1, (j + 1) * (n + 1) + i) for j in range(n) for i in range(n)]
    o = mesh(name, v, f, m, smooth=n > 1); uv = o.data.uv_layers.new(name="UVMap"); sx, sy = (a.length, u.length) if metres else (1, 1)
    for p in o.data.polygons:
        for li, vi in zip(p.loop_indices, p.vertices): uv.data[li].uv = ((vi % (n + 1)) / n * sx, (vi // (n + 1)) / n * sy)
    return o


def carpet(field="#5a1d1c", dark="#1d2433", light="#a08a62", accent="#7d4a2a", w=1650, h=1300, seed=4):
    """A Persian-style carpet: a field of small flowers around a medallion, inside three borders, slightly worn."""
    P = hexes(field, dark, light, accent); r = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w].astype(np.float32); X, Y = np.abs(x - w / 2), np.abs(y - h / 2)
    def flowers(u, v, s):
        """0 field, 1 stem, 2 petal, 3 heart: a flower in every cell of a half-dropped lattice, joined by stems."""
        out = np.zeros(u.shape, int); stem = np.abs(np.sin(u * np.pi / s) - np.sin(v * np.pi / s)) < 0.09; out[stem] = 1
        for du, dv, size in ((0, 0, 0.36), (0.5, 0.5, 0.25)):
            a, b = ((u / s + du) % 1) - 0.5, ((v / s + dv) % 1) - 0.5; q, t = np.hypot(a, b) / size, np.arctan2(b, a)
            edge = 0.72 + 0.28 * np.cos(8 * t); out = np.where(q < edge, 2, out); out = np.where(q < edge * 0.72, 3, out); out = np.where(q < 0.26, 2, out)
        return out
    small = flowers(X, Y, 62); idx = np.array([0, 3, 2, 1])[small]
    d = np.hypot(X / (w * 0.2), Y / (h * 0.27)) + 0.045 * np.cos(16 * np.arctan2(Y / h, X / w + 1e-6))      # the medallion, and a quarter of one in each corner
    e = np.hypot((X - w * 0.41) / (w * 0.15), (Y - h * 0.39) / (h * 0.2)) + 0.045 * np.cos(16 * np.arctan2((Y - h * 0.39) / h, (X - w * 0.41) / w + 1e-6))
    for m in (d, e): idx = np.where(m < 1, np.array([1, 3, 2, 0])[flowers(X, Y, 44)], idx); idx = np.where(np.abs(m - 1) < 0.035, 2, idx); idx = np.where(np.abs(m - 0.55) < 0.025, 2, idx); idx = np.where(m < 0.5, np.array([3, 1, 2, 0])[flowers(X, Y, 31)], idx)
    edge = np.minimum(w / 2 - X, h / 2 - Y); along = np.where(w / 2 - X < h / 2 - Y, Y, X)                  # the borders, from the outside in
    for a, b, look, s in ((0, 12, (1, 1, 1, 1), 40), (12, 40, (3, 1, 2, 1), 28), (40, 46, (2, 2, 2, 2), 40), (46, 132, (1, 3, 2, 0), 86), (132, 138, (2, 2, 2, 2), 40), (138, 166, (3, 1, 2, 1), 28), (166, 172, (1, 1, 1, 1), 40)):
        idx = np.where((edge >= a) & (edge < b), np.array(look)[flowers(along, edge - a, s)], idx)
    rgb = P[idx] * (0.84 + 0.16 * r.random((h, w, 1), np.float32)) * (0.93 + 0.07 * np.cos(y / 1.6))[..., None]
    return rgb * (1 + 0.1 * np.sin(y / 97 + np.sin(x / 210)))[..., None]


def damask(ground, figure, w=512, h=768):
    """Wallpaper: a leafy figure in half drops, a shade lighter than its ground. One repeat."""
    G, F = hexes(ground)[0], hexes(figure)[0]; y, x = np.mgrid[0:h, 0:w].astype(np.float32); u, v = x / w * 2 * np.pi, y / h * 2 * np.pi
    def one_(u, v):
        U, W = np.cos(u), np.cos(v); return U + W * 0.9 + 0.55 * np.cos(3 * u) * np.cos(2 * v) + 0.5 * np.cos(2 * u) * np.cos(5 * v) + 0.35 * np.cos(5 * u) * np.cos(4 * v)
    s = np.maximum(one_(u, v), one_(u + np.pi, v + np.pi)); k = 1 / (1 + np.exp(-(np.cos(s * 3.1) + 0.15) * 9))
    return G + (F - G) * k[..., None]


def landscape(seed, w=420, h=300):
    """An old oil landscape, dark with varnish: a low sun, hills, a stand of trees, water."""
    r = np.random.default_rng(seed); y, x = np.mgrid[0:h, 0:w].astype(np.float32); u, v = x / w, y / h
    sky = hexes("#7d7355")[0] * (1 - v[..., None]) + hexes("#d8b67a")[0] * v[..., None] * 1.3; sx = r.uniform(0.3, 0.7)
    im = sky + (0.35 * np.exp(-((u - sx) ** 2 * 18 + (v - 0.5) ** 2 * 40)))[..., None] * hexes("#ffe0a0")[0]
    wave = lambda a, b: sum(r.uniform(0.2, 1) / k * np.sin(u * k * b + r.uniform(0, 6)) for k in range(1, 12)) * a
    for lvl, c in ((0.55, "#6a6247"), (0.63, "#453f2a"), (0.8, "#231f14")): im = np.where((v > lvl + wave(0.035, 6))[..., None], hexes(c)[0] * (0.85 + 0.3 * r.random((h, w, 1))), im)
    for _ in range(7):
        cx, cy, s = r.choice([r.uniform(0, 0.25), r.uniform(0.78, 1)]), r.uniform(0.3, 0.55), r.uniform(0.07, 0.15)
        blob = ((u - cx) / s) ** 2 + ((v - cy) / (s * 1.5)) ** 2 + 0.35 * np.sin(u * 90 + cy * 9) * np.sin(v * 70); im = np.where((blob < 1)[..., None], hexes("#1d1c11")[0] * (0.9 + 0.5 * r.random((h, w, 1))), im)
    return im * 0.75


def handwriting(seed, lines=17, w=480, h=660, title=True):
    """A written page seen from too far away to read: rows of joined strokes with gaps for words. It says nothing."""
    r = np.random.default_rng(seed); im = np.ones((h, w, 3), np.float32) * hexes("#e6dabd")[0] * (0.97 + 0.03 * r.random((h, w, 1)))
    ink = np.zeros((h, w), np.float32); top = 92 if title else 50; step = (h - top - 60) / lines
    rows = [(top + step * k, 44 + (26 if k % 6 == 0 else 0), w - 44 - (r.uniform(60, 260) if k % 6 == 5 else r.uniform(0, 26)), 4.0) for k in range(lines)] + ([(50, w * 0.28, w * 0.72, 8.0)] if title else [])
    for base, x0, x1, amp in rows:
        x, word = x0, r.uniform(24, 62)
        while x < x1:
            for _ in range(int(word * 2)):
                x += 0.5; y = base + amp * (math.sin(x * 0.95 + base) * 0.6 + math.sin(x * 0.41 + base * 3) * 0.55) - (amp * 1.5 if math.sin(x * 0.23 + base * 7) > 0.93 else 0)
                xi, yi = int(x), int(y)
                if 1 < xi < w - 2 and 1 < yi < h - 2: ink[yi, xi] = 1; ink[yi + 1, xi] = max(ink[yi + 1, xi], 0.6)
            x += r.uniform(7, 12); word = r.uniform(14, 62)
    return im * (1 - 0.8 * ink[..., None]) + hexes("#2a2018")[0] * 0.8 * ink[..., None]


# ---------------------------------------------------------------- furniture
LEATHERS = ["#4a1f19", "#5b3a20", "#26382b", "#222c40", "#6e5433", "#2b211b", "#6b2a22", "#7d6a48", "#3a2a20", "#4d4630"]


def bookcase(width, height, wood_m, seed=1, shelves=None, depth=0.34, busy=0.95):
    """A bookcase along x, its back at y = 0, open towards -y, filled with sets and single volumes."""
    r = random.Random(seed); shelves = shelves or max(2, round((height - 0.22) / 0.36))
    b = Build("bookcase", {"wood": wood_m}); bays = max(1, round(width / 0.95)); bw = width / bays
    b.box((0, -0.01, height / 2), (width, 0.02, height), "wood"); b.box((0, -depth / 2 - 0.02, 0.06), (width + 0.04, depth + 0.04, 0.12), "wood")
    b.box((0, -depth / 2 - 0.03, height - 0.03), (width + 0.1, depth + 0.1, 0.06), "wood"); b.box((0, -depth / 2 - 0.015, height - 0.09), (width + 0.05, depth + 0.05, 0.06), "wood")
    for k in range(bays + 1): b.box((-width / 2 + bw * k, -depth / 2, height / 2), (0.05, depth, height), "wood")
    step = (height - 0.24) / shelves
    for s in range(shelves): b.box((0, -depth / 2 + 0.01, 0.12 + step * s), (width, depth - 0.03, 0.026), "wood")
    out = [b.done(0.004)]
    leather = {f"l{i}": mat(f"book{i}", srgb(c), 0.5) for i, c in enumerate(LEATHERS)}; leather["gilt"] = mat("gilt", srgb("#b8924a"), 0.35, 0.8); leather["leaves"] = mat("leaves", srgb("#cbbd9a"), 0.9)
    k_ = Build("books", leather)
    for bay in range(bays):
        for s in range(shelves):
            x, end, z = -width / 2 + bw * bay + 0.03, -width / 2 + bw * (bay + 1) - 0.03, 0.133 + step * s; room = step - 0.05
            while x < end - 0.03:
                if r.random() > busy: x += r.uniform(0.05, 0.16); continue
                n, w, h, d, c = r.choice((1, 1, 1, 2, 3, 5, 6, 8)), r.uniform(0.022, 0.052), min(room, r.uniform(0.19, 0.31)), r.uniform(0.15, 0.21), f"l{r.randrange(len(LEATHERS))}"
                bands = [q for q in (0.14, 0.3, 0.68, 0.86) if r.random() < 0.7]
                for _ in range(n):
                    if x + w > end: break
                    y = -depth + 0.045 + d / 2 + r.uniform(0, 0.012); hh = h - r.uniform(0, 0.004)
                    k_.box((x + w / 2, y, z + hh / 2), (w - 0.002, d, hh), c); k_.box((x + w / 2, y + 0.004, z + hh - 0.003), (w - 0.008, d - 0.01, 0.004), "leaves")
                    for q in bands: k_.box((x + w / 2, y - d / 2 - 0.0008, z + hh * q), (w - 0.006, 0.003, 0.005), "gilt")
                    x += w
    out.append(k_.done(0.003)); return out


def framed(w, h, img, gilt, seed=0):
    """A picture in a deep moulded frame, hanging on a wall at y = 0, seen from -y. Its centre is the origin."""
    b = Build("frame", {"gilt": gilt})
    for t, y, off in ((0.075, 0.05, 0.0), (0.05, 0.075, 0.018), (0.018, 0.03, -0.018)):
        for s in (-1, 1): b.box(((w / 2 + 0.03 + off) * s, -y / 2, 0), (t, y, h + 0.06 + t + 2 * off), "gilt"); b.box((0, -y / 2, (h / 2 + 0.03 + off) * s), (w + 0.06 + t + 2 * off, y, t), "gilt")
    return [b.done(0.008), panel("canvas", (-w / 2, -0.012, -h / 2), (w, 0, 0), (0, 0, h), printed(f"canvas{seed}", img, 0.35))]


def curtain(x0, x1, z0, z1, m, folds=7, tie=None, side=1, depth=0.055):
    """A heavy curtain in folds across x; tie = (height, how far it is drawn aside, 0 to 1), side = the way it is drawn."""
    nx, nz, v = folds * 12, 46, []
    for j in range(nz + 1):
        z = z0 + (z1 - z0) * j / nz; pull = 0.0
        if tie:
            q = (z - tie[0]) / ((z1 - tie[0]) if z > tie[0] else (tie[0] - z0) * 1.6); pull = tie[1] * max(0.0, 1 - min(1, abs(q)) ** 1.25)
        for i in range(nx + 1):
            u = i / nx; w = x0 + (x1 - x0) * u; anchor = x1 if side > 0 else x0; x = w + (anchor - w) * pull
            v.append((x, -depth * (1 + 0.5 * pull) * (0.9 + math.sin(u * folds * 2 * math.pi + 0.25 * math.sin(z * 3.1)) + 0.25 * math.sin(u * folds * 4.4 * math.pi + z)), z))
    f = [(j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i) for j in range(nz) for i in range(nx)]
    return mesh("curtain", v, f, m)


def armchair(leather_m, wood_m):
    """A deep buttoned armchair facing -y, the kind that stands by a fire."""
    out = []
    def pad(at, size, r=0.07, tilt=0.0):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)); o = bpy.context.object; o.scale = size; bpy.ops.object.transform_apply(scale=True)
        b = o.modifiers.new("soft", "BEVEL"); b.width = min(r, min(size) * 0.48); b.segments = 6; finish(o, leather_m, smooth=True); o.rotation_euler = (tilt, 0, 0); o.location = at; out.append(o)
    pad((0, 0, 0.3), (0.62, 0.66, 0.2)); pad((0, -0.03, 0.43), (0.56, 0.62, 0.15)); pad((0, 0.34, 0.74), (0.7, 0.17, 0.86), 0.08, -0.16)
    for s in (-1, 1):
        pad((0.37 * s, 0.0, 0.4), (0.15, 0.72, 0.42), 0.06); out.append(cyl(0.095, 0.74, (0.38 * s, -0.01, 0.62), leather_m, rot=(math.pi / 2, 0, 0), bevel=0.03)); pad((0.35 * s, 0.24, 0.86), (0.1, 0.24, 0.5), 0.05, -0.12)
        for y in (-0.29, 0.31): out.append(lathe([(0.018, 0), (0.03, 0.05), (0.024, 0.1), (0.036, 0.2)], (0.31 * s, y, 0), wood_m, 16))
    brass = mat("studs", srgb("#8f7038"), 0.35, 0.9)
    for z in range(4):
        for k in range(4 - z % 2): out.append(sphere(0.011, (-0.24 + 0.16 * k + 0.08 * (z % 2), 0.245 + 0.03 * z, 0.62 + 0.13 * z), brass))
    return [one(out, "armchair")]


def desk_chair(wood_m, seat_m):
    """A round-backed wooden chair on turned legs, facing -y; the back and arms are one bent rail on spindles."""
    out = [cyl(0.25, 0.05, (0, 0, 0.44), wood_m, bevel=0.012), cyl(0.225, 0.035, (0, -0.005, 0.475), seat_m, r2=0.2, bevel=0.012)]
    for x, y in ((-0.17, -0.17), (0.17, -0.17), (-0.17, 0.17), (0.17, 0.17)): out.append(lathe([(0.014, 0), (0.02, 0.03), (0.017, 0.1), (0.027, 0.2), (0.018, 0.24), (0.026, 0.3), (0.022, 0.43)], (x, y, 0), wood_m, 16))
    for y in (-0.17, 0.17): out.append(cyl(0.011, 0.34, (0, y, 0.16), wood_m, rot=(0, math.pi / 2, 0), verts=12))
    arc = lambda t, r=0.28: (r * math.sin(t), 0.02 + r * math.cos(t))
    T = [math.radians(-128 + 256 * k / 40) for k in range(41)]
    out.append(limb([(*arc(t), 0.72 + 0.05 * max(0, math.cos(t)), 0.022 + 0.006 * math.sin(3 * t) ** 2) for t in T], wood_m, 14))
    out.append(limb([(*arc(t, 0.292), 0.8 + 0.045 * math.cos(t * 1.6), 0.026) for t in T if abs(t) < math.radians(62)], wood_m, 14))
    for k in range(13):
        t = math.radians(-120 + 20 * k); x, y = arc(t); out.append(limb([(x * 0.8, y * 0.8, 0.45, 0.009), (x * 0.92, y * 0.92, 0.58, 0.013), (x, y, 0.73, 0.009)], wood_m, 10))
    return [one(out, "chair")]


def bust(m, seed=0):
    """A plaster head on a socle, for the top of a bookcase: about 0.5 m."""
    parts = [egg((0, 0, 0.36), (0.066, 0.082, 0.1), m), egg((0, -0.018, 0.3), (0.05, 0.062, 0.06), m), egg((0, -0.088, 0.335), (0.012, 0.018, 0.024), m), egg((0, 0.012, 0.385), (0.074, 0.09, 0.088), m),
             limb([(0, 0.01, 0.17, 0.06), (0, 0.006, 0.23, 0.048), (0, 0, 0.29, 0.046)], m), body([(0, 0.01, 0.1, 0.07, 0.05), (0, 0.01, 0.14, 0.13, 0.075), (0, 0.01, 0.18, 0.14, 0.072), (0, 0.01, 0.21, 0.06, 0.05)], m)]
    if seed % 2: parts.append(egg((0, -0.045, 0.27), (0.045, 0.045, 0.062), m))
    return [soften(fuse(parts, "bust", voxel=0.004), 8), lathe([(0.075, 0), (0.075, 0.02), (0.05, 0.035), (0.045, 0.08), (0.06, 0.1), (0.06, 0.112)], (0, 0, 0), m)]


# ---------------------------------------------------------------- people
def sitter(coat, trousers, skin, hair, beard=None, writing=False, bow=0.2, back=False):
    """Somebody seated at a desk, at the origin, facing -y: a dark suit, a white collar, hair, hands on the desk (0.8 m high).
    The face has a nose, brows and ears but no eyes or mouth: a person, and nobody in particular. beard: None, "full" or
    "moustache". back: leaning back in the chair, the hands in the lap, instead of over the desk. writing: the right hand holds a pen, and it and the head are parts of their own, so that they can move.
    Returns {"body", "head", "arm" (or None)}; the head turns about its neck, the arm about its elbow."""
    shirt, tie, shoe = mat("linen", srgb("#d9d4c6"), 0.8), mat("tie", srgb("#15151a"), 0.45), mat("shoe", srgb("#120f0d"), 0.25)
    lean = -0.03 if back else 0.1                                                                                  # the shoulders are over the desk
    def fwd(z): return -lean * max(0, (z - 0.55)) / 0.6
    coat_parts = [body([(0, 0.02, 0.44, 0.17, 0.13), (0, 0.015, 0.52, 0.19, 0.15), (0, fwd(0.68), 0.68, 0.168, 0.128), (0, fwd(0.84), 0.84, 0.186, 0.135), (0, fwd(1.0), 1.0, 0.2, 0.13), (0, fwd(1.07), 1.07, 0.186, 0.112), (0, fwd(1.12), 1.12, 0.14, 0.09), (0, fwd(1.16), 1.155, 0.098, 0.074), (0, fwd(1.2), 1.195, 0.064, 0.06)], coat)]
    sh = fwd(1.08); arm = None; bits = []
    for s in (-1, 1):
        elbow, wrist = Vector((0.265 * s, sh - 0.09, 0.845)), Vector(((0.1 if s < 0 else 0.13) * s, sh - 0.34, 0.842))
        if back: elbow, wrist = Vector((0.275 * s, sh - 0.03, 0.81)), Vector((0.12 * s, sh - 0.25, 0.665 + 0.02 * s))
        coat_parts.append(limb([(0.15 * s, sh, 1.075, 0.045), (0.182 * s, sh, 1.058, 0.056), (0.215 * s, sh - 0.015, 0.995, 0.057), (0.243 * s, sh - 0.05, 0.92, 0.053), (*elbow, 0.055), *([] if writing and s < 0 else [(*elbow.lerp(wrist, 0.5), 0.05), (*wrist, 0.04)])], coat))
        coat_parts.append(egg(elbow, (0.054, 0.054, 0.052), coat)); coat_parts.append(egg((0.168 * s, sh, 1.055), (0.06, 0.068, 0.056), coat))
        d = (wrist - elbow).normalized()
        cuff = limb([(*(wrist - d * 0.015), 0.034), (*(wrist + d * 0.016), 0.0335)], shirt)
        hand = hand_of(wrist + d * 0.02, d, s, skin, pen=writing and s < 0)
        if writing and s < 0: arm = [limb([(*(elbow - d * 0.01), 0.053), (*elbow.lerp(wrist, 0.5), 0.05), (*wrist, 0.04)], coat), cuff, *hand]
        else: bits += [cuff, *hand]
        # Legs: under the desk, seen from the side.
        bits.append(limb([(0.09 * s, 0.02, 0.53, 0.088), (0.1 * s, -0.2, 0.535, 0.08), (0.105 * s, -0.4, 0.53, 0.064), (0.107 * s, -0.445, 0.49, 0.062), (0.108 * s, -0.45, 0.42, 0.058), (0.11 * s, -0.43, 0.22, 0.05), (0.11 * s, -0.42, 0.07, 0.052)], trousers))
        bits.append(egg((0.113 * s, -0.485, 0.042), (0.042, 0.125, 0.042), shoe))
    torso = soften(fuse(coat_parts, "coat", voxel=0.007), 26)
    bits += shirt_front(torso, shirt, tie, coat)
    nz, nh = fwd(1.2), 1.19
    bits.append(limb([(0, nz - 0.002, nh - 0.022, 0.067), (0, nz - 0.006, nh + 0.034, 0.057)], shirt))                          # the stand-up collar
    whole = one([torso, *bits], "sitter")
    head = head_of(skin, hair, beard); head.rotation_euler = (bow, 0, 0); head.location = (0, nz - 0.004, nh + 0.002)
    out = {"body": whole, "head": head, "arm": None}
    if arm:
        e = Vector((-0.265, sh - 0.09, 0.845)); o = one(arm, "writing"); o.data.transform(Matrix.Translation(-e)); o.location = e; out["arm"] = o
    return out


def soften(o, times):
    m = o.modifiers.new("soften", "SMOOTH"); m.iterations = times; m.factor = 0.5
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.convert(target="MESH")
    return bpy.context.object


def shirt_front(torso, shirt, tie, coat, up=0.0):
    """Shirt, tie and lapels, laid on the chest from in front, so that their edges are crisp. up: how much higher than seated."""
    bits = []
    def laid(points, m, off, name):
        ring = [Vector((x, -0.6, z + up)) for x, z in points]; me = bpy.data.meshes.new(name); me.from_pydata(ring, [], [tuple(range(len(ring)))]); o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); me.materials.append(m)
        bpy.context.view_layer.objects.active = o; bpy.ops.object.select_all(action="DESELECT"); o.select_set(True)
        t = o.modifiers.new("t", "TRIANGULATE"); s_ = o.modifiers.new("s", "SUBSURF"); s_.subdivision_type = "SIMPLE"; s_.levels = s_.render_levels = 4
        w = o.modifiers.new("w", "SHRINKWRAP"); w.target = torso; w.wrap_method = "PROJECT"; w.use_project_y = True; w.use_project_x = w.use_project_z = False; w.use_negative_direction = False; w.use_positive_direction = True; w.offset = off
        if off > 0.004: k = o.modifiers.new("k", "SOLIDIFY"); k.thickness = 0.006; k.offset = 0
        return o
    bits.append(laid([(-0.046, 1.192), (0.046, 1.192), (0.062, 1.11), (0.008, 0.86), (-0.008, 0.86), (-0.062, 1.11)], shirt, 0.003, "front"))
    bits.append(laid([(-0.011, 1.188), (0.011, 1.188), (0.014, 1.12), (0.021, 0.95), (0.0, 0.89), (-0.021, 0.95), (-0.014, 1.12)], tie, 0.0045, "tie"))
    for s in (-1, 1): bits.append(laid([(0.05 * s, 1.17), (0.09 * s, 1.15), (0.108 * s, 1.075), (0.082 * s, 1.06), (0.086 * s, 1.035), (0.012 * s, 0.83), (0.004 * s, 0.84), (0.05 * s, 1.09)][::s], coat, 0.007, "lapel"))
    return bits


def speaker(coat, trousers, skin, hair, beard=None):
    """Somebody on their feet in a long coat, at the origin, facing -y: one hand rests on the desk in front (0.8 m high), the
    other arm is out, and can move. Returns the same parts as sitter()."""
    shirt, tie, shoe = mat("linen", srgb("#d9d4c6"), 0.8), mat("tie", srgb("#15151a"), 0.45), mat("shoe", srgb("#120f0d"), 0.25); U = 0.345
    parts = [body([(0, 0.02, 0.56, 0.2, 0.165), (0, 0.015, 0.8, 0.185, 0.145), (0, 0.01, 0.98, 0.16, 0.12), (0, 0, 1.18, 0.184, 0.132), (0, 0, 1.33, 0.198, 0.128), (0, 0, 1.415, 0.186, 0.112), (0, 0, 1.465, 0.14, 0.09), (0, 0, 1.5, 0.098, 0.074), (0, 0, 1.54, 0.064, 0.06)], coat)]
    bits, arm = [], None
    for s in (-1, 1):
        elbow, wrist = (Vector((-0.29, -0.07, 1.16)), Vector((-0.27, -0.32, 1.235))) if s < 0 else (Vector((0.29, -0.05, 1.12)), Vector((0.24, -0.27, 0.9)))
        d = (wrist - elbow).normalized(); fore = [(*elbow.lerp(wrist, 0.5), 0.05), (*wrist, 0.04)]
        parts += [limb([(0.15 * s, 0, 1.42, 0.045), (0.182 * s, 0, 1.403, 0.056), (0.222 * s, -0.01, 1.33, 0.057), (0.26 * s, -0.035, 1.24, 0.053), (*elbow, 0.055), *([] if s < 0 else fore)], coat), egg((0.168 * s, 0, 1.4), (0.06, 0.068, 0.056), coat), egg(elbow, (0.054, 0.054, 0.052), coat)]
        cuff = limb([(*(wrist - d * 0.015), 0.034), (*(wrist + d * 0.016), 0.0335)], shirt); hand = hand_of(wrist + d * 0.02, d, s, skin)
        if s < 0: arm = [limb([(*(elbow - d * 0.01), 0.053), *fore], coat), cuff, *hand]
        else: bits += [cuff, *hand]
        bits += [limb([(0.085 * s, 0.01, 0.75, 0.085), (0.09 * s, 0.0, 0.45, 0.064), (0.095 * s, 0.015, 0.08, 0.055)], trousers), egg((0.1 * s, -0.05, 0.042), (0.042, 0.125, 0.042), shoe)]
    torso = soften(fuse(parts, "frock", voxel=0.007), 26)
    whole = one([torso, *shirt_front(torso, shirt, tie, coat, U), *bits, limb([(0, -0.002, 1.513, 0.067), (0, -0.006, 1.569, 0.057)], shirt)], "standing")
    head = head_of(skin, hair, beard, True); head.location = (0, -0.004, 1.537); head.rotation_euler = (0.02, 0, 0)
    e = Vector((-0.29, -0.07, 1.16)); o = one(arm, "gesture"); o.data.transform(Matrix.Translation(-e)); o.location = e
    return {"body": whole, "head": head, "arm": o}


def lighter(o, ratio):
    """The same shape with fewer points, for somebody who is seen from further away, or a hundred times over."""
    d = o.modifiers.new("lighter", "DECIMATE"); d.ratio = ratio
    bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
    keep = (o.location.copy(), o.rotation_euler.copy()); bpy.ops.object.convert(target="MESH"); o.location, o.rotation_euler = keep
    o.data.polygons.foreach_set("use_smooth", [True] * len(o.data.polygons)); return o


def hatted(head, m, band):
    """A lady's wide hat on a head."""
    hat = [lathe([(0.0, 0.222), (0.15, 0.218), (0.188, 0.224), (0.19, 0.232), (0.15, 0.232), (0.1, 0.232), (0.108, 0.3), (0.095, 0.335), (0.0, 0.345)], (0, 0.0, 0), m, 32), lathe([(0.103, 0.234), (0.106, 0.27), (0.102, 0.272)], (0, 0, 0), band, 32), *[egg((0.07 + 0.03 * k, -0.05 + 0.03 * k, 0.262), (0.03, 0.03, 0.026), band) for k in range(3)]]
    at = (head.location.copy(), head.rotation_euler.copy()); head.location = (0, 0, 0); head.rotation_euler = (0, 0, 0); o = one([head, *hat], "hatted"); o.location, o.rotation_euler = at
    return o


def hand_of(at, d, s, skin, pen=False):
    """A hand at rest on the desk, or closed round a pen: at the wrist, pointing along d; s = -1 the right hand."""
    d = Vector((d.x, d.y, 0)).normalized(); side = Vector((d.y, -d.x, 0)) * s; z = Vector((0, 0, 1)); w = Vector((at.x, at.y, at.z - 0.006))
    if side.dot(Vector((-s, 0, 0))) < 0: side = -side                                          # towards the thumb
    P = lambda f, a, u: w + d * f + side * a + z * u
    parts = [limb([(*P(-0.02, 0, 0.003), 0.022), (*P(0.02, 0, 0.002), 0.026), (*P(0.055, 0, 0.0), 0.029), (*P(0.082, 0, -0.004), 0.024)], skin, 16)]
    for k in range(4):
        a, ln = 0.027 - 0.018 * k, (0.036, 0.041, 0.038, 0.029)[k]
        if pen: p = [P(0.075, a, 0.0), P(0.105, a * 0.9 + 0.004, 0.006), P(0.112, a * 0.8 + 0.008, -0.014), P(0.098, a * 0.7 + 0.01, -0.026)] if k else [P(0.075, a, 0.002), P(0.112, a + 0.002, 0.008), P(0.132, a + 0.004, -0.012)]
        else: p = [P(0.074, a, -0.002), P(0.074 + ln, a * 1.08, 0.0), P(0.074 + ln * 1.75, a * 1.12, -0.014), P(0.074 + ln * 2.1, a * 1.12, -0.024)]
        parts.append(limb([(*q, r) for q, r in zip(p, (0.0105, 0.0095, 0.0085, 0.0065))], skin, 10))
    t = [P(0.012, 0.024, -0.004), P(0.045, 0.045, -0.01), P(0.078, 0.047, -0.014), P(0.1, 0.038, -0.018)] if pen else [P(0.01, 0.024, -0.006), P(0.04, 0.046, -0.014), P(0.075, 0.054, -0.02), P(0.09, 0.053, -0.023)]
    parts.append(limb([(*q, r) for q, r in zip(t, (0.014, 0.0125, 0.0105, 0.007))], skin, 10))
    out = [fuse(parts, "hand", voxel=0.0028)]
    if pen:
        tip, back = P(0.142, 0.03, -0.0335), P(0.03, 0.055, 0.105)
        out += [limb([(*tip, 0.0008), (*tip.lerp(back, 0.12), 0.0035)], mat("nib", srgb("#c9b070"), 0.25, 1.0), 8), limb([(*tip.lerp(back, 0.12), 0.0042), (*tip.lerp(back, 0.5), 0.0045), (*back, 0.002)], mat("penholder", srgb("#1c0f0a"), 0.3), 10)]
    return out


def head_of(skin, hair, beard=None, awake=False, bald=False):
    """A head whose origin is the base of the neck, facing -y, about 0.27 m from collar to crown. One surface, shaped by
    soft hills and hollows (brow, nose, lowered eyelids, cheekbones, lips, chin), so it is smooth from every side. Hair and
    beard are the same surface a little further out, and hidden inside it where there is none, so their edges follow the head.
    awake: the eyes open, looking ahead, for somebody who listens or speaks. bald: hair at the sides and the back only."""
    c = np.array([0, -0.012, 0.142]); nu, nv = 300, 210                                          # c: the middle of the skull
    th, ph = np.meshgrid(2 * np.pi * np.arange(nu) / nu, np.pi * (np.arange(nv) + 0.5) / nv); p = np.stack([np.sin(ph) * np.sin(th), -np.sin(ph) * np.cos(th), np.cos(ph)], -1)
    step = lambda a, b, v: (lambda q: q * q * (3 - 2 * q))(np.clip((v - a) / (b - a), 0, 1))
    low, front = step(0.05, -0.95, p[..., 2]), step(0.35, -0.75, p[..., 1])
    x = 0.0745 * p[..., 0] * (1 - 0.34 * low * front - 0.12 * low); y = 0.094 * p[..., 1] * (1 - 0.1 * low * front) + 0.022 * low * (1 - front); z = np.where(p[..., 2] > 0, 0.102, 0.122 * front + 0.075 * (1 - front)) * p[..., 2]
    face = step(-0.02, -0.055, y); hill = lambda x0, z0, sx, sz, h: h * np.exp(-((np.abs(x) - x0) / sx) ** 2 - ((z - z0) / sz) ** 2)
    ridge = step(0.016, -0.028, z) * step(-0.0445, -0.0355, z)
    out = 0.0245 * ridge * np.exp(-(x / (0.0065 + 0.0035 * step(0.0, -0.034, z))) ** 2) + hill(0.0115, -0.034, 0.0062, 0.0062, 0.009)     # the nose and its wings
    out += hill(0.03, 0.006, 0.0155, 0.011, -0.0095) + hill(0.03, 0.002, 0.0125, 0.0085, 0.0068) + hill(0.026, 0.021, 0.024, 0.0075, 0.0045)     # sockets, lids, brow
    out += hill(0.043, -0.018, 0.017, 0.015, 0.0035) + hill(0.027, -0.062, 0.012, 0.02, -0.0025)                                                # cheekbones, and the hollow beside the mouth
    out += hill(0, -0.0585, 0.018, 0.004, 0.0042) + hill(0, -0.0625, 0.02, 0.0016, -0.0036) + hill(0, -0.068, 0.0155, 0.005, 0.0048) + hill(0, -0.079, 0.016, 0.006, -0.0025) + hill(0, -0.098, 0.017, 0.013, 0.0065)     # lips and chin
    y = y - out * face; S = np.stack([x, y, z], -1)
    n = np.cross(np.roll(S, -1, 1) - np.roll(S, 1, 1), np.gradient(S, axis=0)); n /= np.linalg.norm(n, axis=-1, keepdims=True) + 1e-9
    if (n * S).sum() < 0: n = -n
    quads = [(j * nu + i, (j + 1) * nu + i, (j + 1) * nu + (i + 1) % nu, j * nu + (i + 1) % nu) for j in range(nv - 1) for i in range(nu)] + [tuple(range(nu)), tuple((nv - 1) * nu + i for i in reversed(range(nu)))]
    def skinned(off, m, name): return mesh(name, (S + n * off[..., None] + c).reshape(-1, 3).tolist(), quads, m)
    def on(px, pz): k = np.where(y < 0, (x - px) ** 2 + (z - pz) ** 2, 9).argmin(); return Vector((S + c).reshape(-1, 3)[k])            # the point of the face at x, z
    parts = [skinned(np.zeros_like(x), skin, "face"), limb([(0, 0.004, -0.02, 0.05), (0, 0.004, 0.03, 0.047), (0, 0.008, 0.1, 0.05)], skin)]
    strands = 0.0011 * np.sin(np.arctan2(x, z + 0.02) * 40 + y * 60) + 0.0006 * np.sin(np.arctan2(x, z + 0.02) * 91)
    line = 0.056 - 0.012 * step(0.02, 0.055, np.abs(x)); back = step(-0.05, 0.0, y)                                                                # the hairline: high in front, round the ears, down to the nape
    edge = line * (1 - back) + (0.018 - 0.095 * step(0.012, 0.05, y)) * back; k = step(-0.007, 0.012, z - edge)
    if awake:                                                                                                                                     # seen from further off, and from in front: whiskers before the ears, bare temples, a parting
        side = step(-0.05, -0.022, y); line = 0.052 + 0.013 * np.exp(-((np.abs(x) - 0.036) / 0.014) ** 2); edge = (line * (1 - side) - 0.024 * side) * (1 - back) + (0.0 - 0.075 * step(0.012, 0.05, y)) * back; k = step(-0.008, 0.012, z - edge)
        if bald: k = k * (1 - step(0.028, 0.05, z - 0.25 * np.maximum(0, y - 0.03)))
        else: k = k * (1 - 0.4 * np.exp(-((x - 0.03) / 0.0045) ** 2) * step(0.05, 0.075, z) * step(0.03, -0.02, y)); strands = strands * 0.45
    parts.append(skinned(np.where(k > 0, -0.004 + (0.0145 if awake and not bald else 0.0125) * k + strands * k, -0.006), hair, "hair"))
    for s in (-1, 1):
        ear = egg((0, 0, 0), (0.0075, 0.0175, 0.029), skin, (0.18, 0, 0.42 * s)); ear.location = Vector(c) + Vector((0.0725 * s, 0.01, -0.012)); lobe = egg((0, 0, 0), (0.005, 0.011, 0.018), skin, (0.18, 0, 0.42 * s)); lobe.location = Vector(c) + Vector((0.079 * s, 0.006, -0.01)); parts += [ear, lobe]
        parts.append(limb([(*(on(q * s, z0) + Vector((0, 0.0008, 0))), w) for q, z0, w in ((0.013, 0.0185, 0.0024), (0.024, 0.0235, 0.0034), (0.036, 0.0235, 0.003), (0.047, 0.017, 0.0014))], hair, 10))                    # brow
        parts.append(limb([(*(on(q * s, z0) + Vector((0, 0.0002, 0))), w) for q, z0, w in (((0.0185, -0.002, 0.0006), (0.024, 0.0032, 0.0013), (0.031, 0.0048, 0.0015), (0.038, 0.003, 0.0014), (0.0435, -0.002, 0.0008)) if awake else ((0.0195, -0.0035, 0.0005), (0.025, -0.0068, 0.0009), (0.031, -0.0078, 0.001), (0.037, -0.0066, 0.001), (0.0425, -0.0025, 0.0006)))], mat("lash", srgb("#2a1a14"), 0.8), 8))     # the edge of the lowered lid
        if awake:
            e = on(0.031 * s, -0.0012); parts += [egg(e + Vector((0, 0.0012, 0)), (0.0108, 0.0034, 0.0056), mat("eye", srgb("#cfc6b8"), 0.25)), egg(e + Vector((0, -0.0006, 0.0004)), (0.0049, 0.0028, 0.0052), mat("iris", srgb("#2b1d14"), 0.12))]
        if beard: parts.append(limb([(*(on(q * s, z0) + Vector((0, 0.001, 0))), w) for q, z0, w in ((0.0, -0.049, 0.0058), (0.012, -0.05, 0.0072), (0.024, -0.054, 0.006), *(((0.035, -0.056, 0.0035), (0.042, -0.051, 0.0012)) if beard == "moustache" else ((0.031, -0.062, 0.005), (0.034, -0.072, 0.003))))], hair, 12))
    if beard == "full":
        k = step(-0.05, -0.066, z + 0.32 * np.maximum(0, 0.03 - np.abs(x)) - 0.028 * step(0.045, 0.062, np.abs(x)) * step(-0.045, -0.02, y)) * step(0.028, 0.008, y); lips = np.exp(-(x / 0.021) ** 4 - ((z + 0.0625) / 0.0105) ** 4)
        k = k * (1 - lips); grow = 0.012 + 0.012 * np.exp(-(x / 0.032) ** 2) * step(-0.07, -0.105, z); parts.append(skinned(np.where(k > 0, -0.004 + grow * k + strands * 1.4 * k, -0.006), hair, "beard"))
    return one(parts, "head")


# ---------------------------------------------------------------- what moves
def fire(x, y, z, w, h, frames, seconds, fps, facing=(1, 0), energy=90, seed=2):
    """Flames over logs and the light they throw, unsteady. (x, y, z) is the middle of the hearth; facing = where it looks."""
    f = Vector((*facing, 0)).normalized(); across = Vector((-f.y, f.x, 0)); at = Vector((x, y, z)); r = random.Random(seed)
    bark, ember = mat("log", srgb("#1a120d"), 0.95), mat("ember", srgb("#e0561a"), 0.9, **{"Emission Color": (*srgb("#f0620a"), 1), "Emission Strength": 2.2})
    for k, (a, d, u, tilt) in enumerate(((0, 0.05, 0.075, 0.05), (0.02, -0.07, 0.07, -0.08), (-0.03, 0, 0.165, 0.14))):
        c = at + across * a * w + f * d + Vector((0, 0, u)); e = across * w * 0.4 + Vector((0, 0, tilt * w * 0.4)); limb([(*(c - e), 0.05), (*c, 0.056), (*(c + e), 0.045)], bark, 14)
    for _ in range(46): sphere(r.uniform(0.012, 0.03), at + across * r.uniform(-0.4, 0.4) * w + f * r.uniform(-0.1, 0.12) + Vector((0, 0, r.uniform(0.0, 0.05))), ember)
    for k, (d, off, sc) in enumerate(((0.05, 0.0, 1.0), (0.0, 3.7, 0.86), (-0.06, 8.1, 1.12))):
        m = bpy.data.materials.new(f"flame{k}"); m.use_nodes = True; N, L = m.node_tree.nodes, m.node_tree.links; N.clear()
        m.surface_render_method = "BLENDED"
        out, mix, tr, em = N.new("ShaderNodeOutputMaterial"), N.new("ShaderNodeMixShader"), N.new("ShaderNodeBsdfTransparent"), N.new("ShaderNodeEmission")
        tc, sep, nz, mp = N.new("ShaderNodeTexCoord"), N.new("ShaderNodeSeparateXYZ"), N.new("ShaderNodeTexNoise"), N.new("ShaderNodeMapping")
        nz.noise_dimensions = "4D"; nz.inputs["Scale"].default_value = 3.2; nz.inputs["Detail"].default_value = 3; nz.inputs["Distortion"].default_value = 0.6
        mp.inputs["Scale"].default_value = (1.7, 0.62, 1); loc = mp.inputs["Location"]
        for fr, t in ((1, 0.0), (max(2, frames), seconds)):
            loc.default_value = (off, -1.15 * t, 0); loc.keyframe_insert("default_value", frame=fr); nz.inputs["W"].default_value = off + 0.5 * t; nz.inputs["W"].keyframe_insert("default_value", frame=fr)
        steady(m.node_tree)
        def op(kind, a, b=None, clamp=False):
            n = N.new("ShaderNodeMath"); n.operation = kind; n.use_clamp = clamp
            for i, v in enumerate((a, b)):
                if v is None: continue
                if isinstance(v, (int, float)): n.inputs[i].default_value = v
                else: L.new(v, n.inputs[i])
            return n.outputs[0]
        L.new(tc.outputs["UV"], sep.inputs[0]); L.new(tc.outputs["UV"], mp.inputs[0]); L.new(mp.outputs[0], nz.inputs["Vector"])
        side = op("POWER", op("ABSOLUTE", op("SUBTRACT", op("MULTIPLY", sep.outputs[0], 2), 1)), 2.2)
        dens = op("ADD", op("MULTIPLY", op("SUBTRACT", nz.outputs["Fac"], 0.5), 3.1), op("SUBTRACT", op("SUBTRACT", 0.82, op("MULTIPLY", sep.outputs[1], 1.35)), side))
        alpha = op("MULTIPLY", op("MULTIPLY", dens, 2.6, True), 0.8); ramp = N.new("ShaderNodeValToRGB"); E = ramp.color_ramp.elements
        E[0].position, E[0].color = 0.05, (*srgb("#a83a04"), 1); E[1].position, E[1].color = 0.95, (*srgb("#ffb52e"), 1); q = E.new(0.45); q.color = (*srgb("#f07a08"), 1)
        L.new(dens, ramp.inputs["Fac"]); L.new(ramp.outputs["Color"], em.inputs["Color"]); em.inputs["Strength"].default_value = 1.6
        L.new(alpha, mix.inputs["Fac"]); L.new(tr.outputs[0], mix.inputs[1]); L.new(em.outputs[0], mix.inputs[2]); L.new(mix.outputs[0], out.inputs["Surface"])
        p = panel("flame", at + f * d - across * w * 0.4 * sc + Vector((0, 0, 0.04)), across * w * 0.8 * sc, (0, 0, h * sc), m); p.visible_shadow = False
    bpy.ops.object.light_add(type="AREA", location=at + f * 0.2 + Vector((0, 0, h * 0.55))); l = bpy.context.object
    l.data.shape = "RECTANGLE"; l.data.size, l.data.size_y = w * 0.8, h * 0.8; l.data.color = (1.0, 0.45, 0.16)
    l.rotation_mode = "QUATERNION"; l.rotation_quaternion = (f + Vector((0, 0, 0.12))).to_track_quat("-Z", "Y")
    phase = [r.uniform(0, 6) for _ in range(4)]                                                   # unsteady, but the same every time it is drawn
    for fr in range(1, frames + 1, max(1, round(fps / 15))):
        t = fr / fps; l.data.energy = energy * (1 + 0.1 * math.sin(t * 7.1 + phase[0]) + 0.08 * math.sin(t * 12.7 + phase[1]) + 0.07 * math.sin(t * 3.3 + phase[2]) + 0.05 * math.sin(t * 21 + phase[3])); l.data.keyframe_insert("energy", frame=fr)
    return l


def steady(tree):
    """Movement at one speed from the first frame to the last."""
    from kit import linear_curves
    for fc in linear_curves(tree.animation_data.action if tree.animation_data else None):
        for k in fc.keyframe_points: k.interpolation = "LINEAR"


def write(arm, head, frames, fps, bow, seed=0):
    """The hand goes along a line of writing and back for the next, the head follows it a little."""
    e = arm.location.copy(); r = random.Random(seed)
    for f in range(1, frames + 1, 2):
        t = f / fps; line = (t * 0.16 + 0.2) % 1.0; u = line / 0.88 if line < 0.88 else 1 - (line - 0.88) / 0.12
        arm.rotation_euler = (0.004 * math.sin(t * 9.1), 0, -0.1 + 0.12 * u + 0.005 * math.sin(t * 11.3)); arm.location = e + Vector((0, 0.0025 * math.sin(t * 13.7), 0)); arm.keyframe_insert("rotation_euler", frame=f); arm.keyframe_insert("location", frame=f)
        head.rotation_euler = (bow + 0.012 * math.sin(t * 0.9), 0, 0.05 - 0.06 * u); head.keyframe_insert("rotation_euler", frame=f)


def listen(head, frames, fps, bow, turn=0.0):
    """Hardly still: somebody watching another write."""
    for f in range(1, frames + 1, 5):
        t = f / fps; head.rotation_euler = (bow + 0.03 * math.sin(t * 0.7 + 1), 0.012 * math.sin(t * 0.43), turn + 0.05 * math.sin(t * 0.52)); head.keyframe_insert("rotation_euler", frame=f)
