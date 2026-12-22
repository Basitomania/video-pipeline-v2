"""The warship set in Blender: one to three gunboats of about 1900 at anchor off a tropical coast (the bay at Colón, in
1903): white hulls and buff upperworks, raked masts and their rigging, guns, boats in davits, smoke from the funnels and their
own navy's ensign at the stern; behind them a beach with palms, a small port town of wooden houses with a pier, and jungle hills going
back into the haze. Built at the level of the canal set (dig.py), whose jungle it shares (flora.py).

    blender -b --factory-startup --python tools/render3d/warship.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "ships": 1 to 3 (default 2)
  "flag":  "none" (the default: nobody said whose ships) | "american" | "british" | "french" | "russian" | "dutch" (flags.py)
  "view":  "wide" | "bow" | "broadside" | "high" | "horizon" (see VIEWS below)

Blender's own axes: x across, y away from the camera, z up, in metres. The ships lie with the bow towards +x."""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector, Matrix
from common import args, reset, srgb, mat, wood, finish, camera_move, render, cinematic
from kit import Build, copy, hide, plaster, sky, sun, person, harbour_water
from flora import Flora, axis, earth
from flags import RATIO, painted

a, spec = args()
scene = reset()
rnd = random.Random(1903)
fl = Flora(rnd, seed=(11.0, 5.0))
total = max(1, round(a.seconds * a.fps))
clean = spec.get("look") == "clean"

# ---------------------------------------------------------------- materials
white = plaster("hullwhite", srgb("#e3ded2"), 0.08, 0.55)
buff = plaster("buff", srgb("#c79b5a"), 0.1, 0.5)
black = mat("black", srgb("#18191a"), 0.55)
bottom = plaster("bottom", srgb("#5b2a22"), 0.15, 0.7)
deckwood = wood("deck", srgb("#b0905f"), srgb("#7d6444"), (1.0, 40.0, 1.0))
iron = mat("iron", srgb("#2b2c2d"), 0.45, 0.6)
brass = mat("brass", srgb("#b08d4a"), 0.3, 1.0)
canvas = mat("canvas", srgb("#cfc6b0"), 0.9)
glass = mat("glass", srgb("#141a20"), 0.08)
rope = mat("rope", srgb("#2a2620"), 0.8)


class Parts:
    """Boxes, rods and drums gathered into one mesh, as kit.Build does for boxes: a ship of hundreds of parts is one object."""
    def __init__(self, name, mats):
        self.name, self.mats, self.index, self.v, self.f, self.m = name, list(mats.values()), {k: i for i, k in enumerate(mats)}, [], [], []

    def _add(self, verts, faces, m):
        n = len(self.v); self.v += [tuple(p) for p in verts]
        for f in faces: self.f.append([n + i for i in f]); self.m.append(self.index[m])

    def box(self, c, s, m, rot=0.0, pitch=0.0):
        M = Matrix.Translation(c) @ Matrix.Rotation(rot, 4, "Z") @ Matrix.Rotation(pitch, 4, "Y")
        p = [M @ Vector((x * s[0] / 2, y * s[1] / 2, z * s[2] / 2)) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)]
        self._add(p, [(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)], m)

    def rod(self, p, q, r, m, k=6, r2=None):
        """A tapered prism from p to q, closed at both ends."""
        p, q = Vector(p), Vector(q); d = q - p
        if d.length < 1e-6: return
        R = d.to_track_quat("Z", "Y").to_matrix(); r2 = r if r2 is None else r2
        ring = lambda c, rr: [c + R @ Vector((math.cos(i * math.tau / k) * rr, math.sin(i * math.tau / k) * rr, 0)) for i in range(k)]
        faces = [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)] + [tuple(range(k - 1, -1, -1)), tuple(range(k, 2 * k))]
        self._add(ring(p, r) + ring(q, r2), faces, m)

    def drum(self, c, r, h, m, k=24, axis="Z", r2=None):
        c = Vector(c); d = {"X": Vector((1, 0, 0)), "Y": Vector((0, 1, 0)), "Z": Vector((0, 0, 1))}[axis] * h / 2
        self.rod(c - d, c + d, r, m, k, r2)

    def done(self, bevel=0.0, smooth=False):
        me = bpy.data.meshes.new(self.name); me.from_pydata(self.v, [], self.f)
        for mm in self.mats: me.materials.append(mm)
        me.polygons.foreach_set("material_index", self.m)
        if smooth: me.polygons.foreach_set("use_smooth", [True] * len(self.f))
        me.update(); o = bpy.data.objects.new(self.name, me); bpy.context.collection.objects.link(o)
        if bevel: b = o.modifiers.new("bevel", "BEVEL"); b.width = bevel; b.segments = 2; b.limit_method = "ANGLE"
        return o


# ---------------------------------------------------------------- the hull
def hull_shape(L, B, D, T):
    """Half-breadth, deck height and the stem and stern overhangs along the ship, u = 0 (stern) to 1 (bow)."""
    def w(u):
        if u > 0.6: return B / 2 * max(0.025, 1 - ((u - 0.6) / 0.4) ** 1.7)
        if u < 0.14: return B / 2 * (0.62 + 0.38 * (u / 0.14) ** 0.6)
        return B / 2
    deck = lambda u: D + 1.5 * max(0, (u - 0.42) / 0.58) ** 2 + 0.5 * max(0, (0.22 - u) / 0.22) ** 2      # the sheer: up to the bow, a little aft
    return w, deck


def hull(L, B, D, T, name="hull"):
    w, deck = hull_shape(L, B, D, T)
    bm = bmesh.new(); rings = []
    n = 72
    for i in range(n + 1):
        u = i / n; x = -L / 2 + u * L; hw, top = w(u), deck(u)
        # (half-breadth factor, z): deck edge with a little tumblehome, topsides, the boot band, the bilge, the keel
        sec = [(0.97, top), (1.0, D * 0.45), (1.0, 0.95), (0.99, -0.45), (0.9, -T * 0.6), (0.62, -T * 0.92), (0.0, -T)]
        pts = []
        for f, z in sec:
            xx = x
            if u > 0.9 and z < 0: xx += (u - 0.9) / 0.1 * 1.6 * min(1, -z / T)                               # the ram below the water
            if u < 0.05 and z > 0: xx -= (0.05 - u) / 0.05 * 2.4 * min(1, z / top)                            # the counter stern overhangs
            pts.append((xx, hw * f, z))
        ring = [bm.verts.new(p) for p in pts] + [bm.verts.new((p[0], -p[1], p[2])) for p in reversed(pts[:-1])]
        rings.append(ring)
    K = len(rings[0]); band = lambda j: 0 if j in (0, 1, K - 3, K - 2) else (1 if j in (2, K - 4) else 2)      # white, boot, bottom
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(K - 1):
            f = bm.faces.new((r0[j], r1[j], r1[j + 1], r0[j + 1])); f.material_index = band(j); f.smooth = True
        f = bm.faces.new((r0[K - 1], r1[K - 1], r1[0], r0[0])); f.material_index = 3                          # the deck
    bm.faces.new(list(reversed(rings[0]))).material_index = 0                                                 # the transom
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for m_ in (white, black, bottom, deckwood): me.materials.append(m_)
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o)
    o.modifiers.new("weld", "WELD"); return o, w, deck


# ---------------------------------------------------------------- one ship
def ship(L, B, funnels, name):
    D, T = 3.6, 3.4
    h, w, deck = hull(L, B, D, T, name + "_hull")
    at = lambda x: (x + L / 2) / L                       # x along the ship -> u
    dz = lambda x: deck(min(1, max(0, at(x))))           # deck height at x
    hw = lambda x: w(min(1, max(0, at(x))))
    P = Parts(name, {"white": white, "buff": buff, "black": black, "iron": iron, "brass": brass, "canvas": canvas, "glass": glass, "rope": rope, "deck": deckwood})
    # Portholes along the topsides, and the rubbing strake
    x = -0.36 * L
    while x < 0.36 * L:
        for s in (-1, 1): P.drum((x, s * (hw(x) + 0.01), D * 0.62), 0.17, 0.06, "glass", 12, "Y")
        x += 2.3
    for s in (-1, 1):
        xs_ = [-0.47 * L + i * L / 40 for i in range(39)]
        for x0, x1 in zip(xs_, xs_[1:]):
            P.rod((x0, s * hw(x0) * 1.0, dz(x0) - 0.35), (x1, s * hw(x1) * 1.0, dz(x1) - 0.35), 0.09, "buff", 4)
    # Railings along the deck edges: stanchions and two rails following the sheer
    for s in (-1, 1):
        x = -0.47 * L; prev = None
        while x < 0.44 * L:
            y = s * (hw(x) * 0.96); z = dz(x); P.rod((x, y, z), (x, y, z + 1.0), 0.025, "white", 4)
            if prev:
                for hgt in (0.5, 1.0): P.rod((prev[0], prev[1], prev[2] + hgt), (x, y, z + hgt), 0.022, "white", 4)
            prev = (x, y, z); x += 1.6
    # Deckhouse with portholes and doors, a boat deck over it
    x0, x1 = -0.2 * L, 0.12 * L; wd = 0.56 * B; z0 = D
    P.box(((x0 + x1) / 2, 0, z0 + 1.25), (x1 - x0, wd, 2.5), "white")
    P.box(((x0 + x1) / 2, 0, z0 + 2.58), (x1 - x0 + 1.6, wd + 1.6, 0.16), "deck")
    x = x0 + 1.2
    while x < x1 - 1:
        for s in (-1, 1): P.drum((x, s * (wd / 2 + 0.01), z0 + 1.45), 0.16, 0.05, "glass", 12, "Y")
        x += 1.7
    for s in (-1, 1): P.box((x0 + 3, s * (wd / 2 + 0.02), z0 + 1.0), (1.0, 0.06, 1.9), "black")
    # Bridge: the chart house, an open bridge on stanchions with its rail and wings, a searchlight
    bx = 0.2 * L; bz = dz(bx)
    P.box((bx - 0.5, 0, bz + 1.2), (4.0, 0.5 * B, 2.4), "white")
    for k in range(5): P.box((bx + 1.52, (k - 2) * 0.9, bz + 1.6), (0.05, 0.6, 0.6), "glass")
    P.box((bx, 0, bz + 4.2), (3.2, B * 0.92, 0.18), "deck")
    for s in (-1, 1):
        for xx in (bx - 1.4, bx + 1.4): P.rod((xx, s * B * 0.42, bz + 2.4), (xx, s * B * 0.42, bz + 4.1), 0.07, "white", 6)
        P.rod((bx - 1.5, s * B * 0.46, bz + 5.2), (bx + 1.5, s * B * 0.46, bz + 5.2), 0.03, "white", 4)
        for k in range(6): xx = bx - 1.5 + k * 0.6; P.rod((xx, s * B * 0.46, bz + 4.3), (xx, s * B * 0.46, bz + 5.2), 0.02, "white", 4)
    P.rod((bx + 1.55, -B * 0.46, bz + 5.2), (bx + 1.55, B * 0.46, bz + 5.2), 0.03, "white", 4)
    P.box((bx + 1.55, 0, bz + 4.75), (0.06, B * 0.9, 0.9), "canvas")                                       # the dodger
    P.drum((bx - 0.6, 0, bz + 5.0), 0.45, 0.8, "brass", 20, "X"); P.drum((bx - 0.6, 0, bz + 4.5), 0.12, 0.6, "iron", 10)
    P.box((bx - 0.2, 0, bz + 4.55), (0.6, 0.6, 0.6), "white")                                               # the binnacle stand
    # Funnels: raked, buff with a black top, a steam pipe beside each
    rake = 0.1
    for k in range(funnels):
        fx = (-0.05 if funnels == 1 else (-0.12 + 0.13 * k)) * L; fz = D + 2.5; top = 10.5 if funnels == 1 else 9.5
        lean = Vector((-math.sin(rake), 0, math.cos(rake)))
        P.rod((fx, 0, fz), Vector((fx, 0, fz)) + lean * top, 1.45, "buff", 28, 1.38)
        P.rod(Vector((fx, 0, fz)) + lean * (top - 1.3), Vector((fx, 0, fz)) + lean * (top + 0.05), 1.42, "black", 28, 1.4)
        P.rod(Vector((fx - 1.65, 0, fz)), Vector((fx - 1.65, 0, fz)) + lean * (top + 0.4), 0.16, "buff", 10)
        P.drum((fx, 0, fz + 0.2), 1.75, 0.4, "buff", 28)                                                    # the casing collar
        for s in (-1, 1):                                                                                     # funnel guys
            P.rod(Vector((fx, 0, fz)) + lean * (top - 2.4), (fx + 0.6, s * (wd / 2 + 0.6), fz + 0.1), 0.02, "rope", 3)
            P.rod(Vector((fx, 0, fz)) + lean * (top - 2.4), (fx - 2.4, s * (wd / 2 + 0.6), fz + 0.1), 0.02, "rope", 3)
    # Ventilators with their cowls turned to the wind
    for vx, vy in ((-0.17 * L, 2.6), (-0.17 * L, -2.6), (0.07 * L, 2.4), (0.07 * L, -2.4), (-0.3 * L, 1.8)):
        z = dz(vx) + (2.6 if abs(vx) < 0.2 * L else 0); P.drum((vx, vy, z + 1.0), 0.32, 2.0, "white", 16)
        P.drum((vx + 0.25, vy, z + 2.15), 0.5, 0.75, "white", 16, "X"); P.drum((vx + 0.64, vy, z + 2.15), 0.42, 0.04, "black", 16, "X")
    # Masts: raked poles with a fighting top on the fore, yards, a gaff, and their shrouds and stays
    tops = []
    for mx, hgt, fight in ((0.3 * L, 25.0, True), (-0.3 * L, 22.0, False)):
        base = Vector((mx, 0, dz(mx))); lean = Vector((-math.sin(0.07), 0, math.cos(0.07)))
        P.rod(base, base + lean * hgt * 0.62, 0.34, "buff", 14, 0.28); P.rod(base + lean * hgt * 0.6, base + lean * hgt, 0.18, "buff", 10, 0.09)
        top = base + lean * hgt; tops.append(top)
        if fight: P.drum(base + lean * hgt * 0.52, 1.5, 0.7, "white", 24); P.drum(base + lean * hgt * 0.52 + Vector((0, 0, 0.42)), 1.55, 0.1, "buff", 24)
        y_at = base + lean * hgt * 0.72; P.rod(y_at + Vector((0, -5.2, 0)), y_at + Vector((0, 5.2, 0)), 0.12, "buff", 8, 0.12)
        g0 = base + lean * hgt * 0.45; P.rod(g0, g0 + Vector((-7.5, 0, 2.6)), 0.1, "buff", 8)                # the gaff
        for k in range(4):                                                                                    # shrouds to the deck edge
            sx = mx - 1.2 - k * 0.9
            for s in (-1, 1): P.rod(base + lean * hgt * 0.58, (sx, s * hw(sx) * 0.97, dz(sx) + 0.2), 0.03, "rope", 3)
        for k in range(9):                                                                                    # ratlines
            for s in (-1, 1):
                t = 0.15 + k * 0.08; a_ = base.lerp(base + lean * hgt * 0.58, t); P.rod(a_ + Vector((-1.2, s * (hw(mx) * 0.97 * (1 - t)), 0)), a_ + Vector((-3.9, s * (hw(mx - 3.9) * 0.97 * (1 - t)), 0)), 0.012, "rope", 3)
    P.rod(tops[0], (0.49 * L, 0, dz(0.49 * L) + 0.3), 0.035, "rope", 3)                                      # forestay
    P.rod(tops[1], (-0.49 * L, 0, dz(-0.49 * L) + 0.6), 0.035, "rope", 3)                                    # backstay
    P.rod(tops[0], tops[1], 0.03, "rope", 3)                                                                  # the triatic stay
    for k in range(3): P.rod(tops[0] + Vector((0, 0, -0.6 - k * 0.3)), tops[1] + Vector((0, 0, -0.5 - k * 0.3)), 0.008, "rope", 3)   # the wireless aerial
    # Guns: shielded mounts forward and aft, and one in a sponson each side
    for gx, gy, aim in ((0.38 * L, 0, 0.0), (-0.42 * L, 0, math.pi), (0.04 * L, 1, math.pi / 2), (0.04 * L, -1, -math.pi / 2)):
        y = gy * (hw(gx) - 0.6); z = dz(gx); d = Vector((math.cos(aim), math.sin(aim), 0))
        P.drum((gx, y, z + 0.35), 0.55, 0.7, "iron", 18); P.box(Vector((gx, y, z + 1.15)) + d * 0.1, (1.5, 1.6, 1.3), "white", aim)
        P.rod(Vector((gx, y, z + 1.15)) + d * 0.7, Vector((gx, y, z + 1.2)) + d * 4.0, 0.13, "iron", 12, 0.1)
    # Anchors at the bow and the hawse pipes, a jackstaff, the flagstaff at the stern
    for s in (-1, 1):
        bx_ = 0.43 * L; P.drum((bx_, s * (hw(bx_) + 0.02), D - 0.2), 0.32, 0.1, "black", 12, "Y")
        P.box((bx_ - 0.6, s * (hw(bx_ - 0.6) + 0.12), D - 1.2), (0.5, 0.16, 1.7), "iron"); P.box((bx_ - 0.6, s * (hw(bx_ - 0.6) + 0.12), D - 2.1), (1.4, 0.16, 0.25), "iron")
        P.rod((bx_, s * (hw(bx_) + 0.02), D - 0.3), (bx_ + 3, s * (hw(bx_) + 0.4), -0.5), 0.07, "iron", 6)       # the cable down to the anchor
    P.rod((0.495 * L, 0, dz(0.495 * L)), (0.505 * L, 0, dz(0.495 * L) + 3.0), 0.05, "buff", 6)
    P.rod((-0.5 * L - 1.6, 0, dz(0) + 0.5), (-0.5 * L - 2.2, 0, dz(0) + 7.0), 0.1, "buff", 6)
    # Capstan and bitts on the forecastle, a skylight, coamings
    P.drum((0.42 * L, 0, dz(0.42 * L) + 0.4), 0.45, 0.8, "iron", 18)
    for s in (-1, 1): P.drum((0.4 * L, s * 1.3, dz(0.4 * L) + 0.3), 0.15, 0.6, "iron", 10)
    P.box((-0.25 * L, 0, dz(-0.25 * L) + 0.45), (3.2, 2.0, 0.9), "white"); P.box((-0.25 * L, 0, dz(-0.25 * L) + 0.95), (3.0, 1.8, 0.1), "glass")
    o = P.done(0.02)
    o.parent = h
    # Boats in their davits, one each side abaft the deckhouse
    bh, _, _ = hull(7.5, 1.9, 0.55, 0.45, name + "_boat"); bh.hide_render = True; boats = [bh]
    for s in (-1, 1):
        for bxx in (-0.24 * L, 0.0):
            c = bpy.data.objects.new("boat", bh.data); bpy.context.collection.objects.link(c); c.location = (bxx, s * (wd / 2 + 1.5), D + 3.6); c.parent = h
            dv = Parts("davit", {"iron": iron, "rope": rope})
            for dx in (-3.0, 3.0):
                b0 = Vector((bxx + dx, s * (wd / 2 + 0.3), D + 2.6)); dv.rod(b0, b0 + Vector((0, 0, 2.4)), 0.07, "iron", 6); dv.rod(b0 + Vector((0, 0, 2.4)), b0 + Vector((0, s * 1.3, 2.6)), 0.07, "iron", 6)
                dv.rod(b0 + Vector((0, s * 1.3, 2.6)), b0 + Vector((0, s * 1.2, 1.3)), 0.012, "rope", 3)
            dv.done().parent = h
    return h, dz, hw


def ensign(at, parent, flag):
    """The flag on the flagstaff, waving: the ensign of the ship's own navy (flags.py), or nothing when nobody said whose she is."""
    if flag not in RATIO: return None
    h, nx, ny = 2.4, 24, 13; w = h * RATIO[flag]
    bm = bmesh.new(); grid = [[bm.verts.new((i * w / nx, -j * h / ny, 0)) for i in range(nx + 1)] for j in range(ny + 1)]   # flat in x-y: the wave lifts it along its own z
    uv = bm.loops.layers.uv.new("flag")
    for j in range(ny):
        for i in range(nx):
            f = bm.faces.new((grid[j][i], grid[j][i + 1], grid[j + 1][i + 1], grid[j + 1][i])); f.smooth = True
            for l, (a_, b_) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uv].uv = (a_ / nx, 1 - b_ / ny)
    me = bpy.data.meshes.new("ensign"); bm.to_mesh(me); bm.free()
    m = bpy.data.materials.get("bunting")
    if not m:                                                                                                 # one cloth for the whole fleet
        wide, high, rows = painted(flag); img = bpy.data.images.new("flag", wide, high)
        img.pixels = [c for r in reversed(rows) for px in r for c in (px[0] / 255, px[1] / 255, px[2] / 255, 1.0)]; img.pack()
        m = mat("bunting", (1, 1, 1), 0.8); tx = m.node_tree.nodes.new("ShaderNodeTexImage"); tx.image = img
        m.node_tree.links.new(tx.outputs["Color"], m.node_tree.nodes["Principled BSDF"].inputs["Base Color"])
    me.materials.append(m)
    o = bpy.data.objects.new("ensign", me); bpy.context.collection.objects.link(o); o.location = at; o.parent = parent; o.rotation_euler = (math.pi / 2, 0, math.pi)                        # stood up, flying aft
    wv = o.modifiers.new("wave", "WAVE"); wv.use_normal = False; wv.use_x = True; wv.use_y = False; wv.height = 0.18; wv.width = 1.1; wv.narrowness = 0.6; wv.speed = 0.12; wv.start_position_x = 0.0
    wv.falloff_radius = 0; return o


# ---------------------------------------------------------------- sailors
def sailors(parent, dz, hw, L, n):
    """Small figures in white about the decks."""
    whites = mat("whites", srgb("#e6e1d6"), 0.8); skin = mat("skin_s", srgb("#c9ab8e"), 0.6); cap = mat("cap", srgb("#f2efe8"), 0.7)
    stock = person("docker", whites, skin, cap); stock[-1].hide_render = True; stock = stock[:2]
    hide(stock)
    for k in range(n):
        x = rnd.uniform(-0.42, 0.42) * L
        if -0.21 * L < x < 0.13 * L: y = rnd.choice((-1, 1)) * (0.28 * 11 + rnd.uniform(0.4, 1.2))
        else: y = rnd.uniform(-1, 1) * hw(x) * 0.7
        for c in copy(stock, (x, y, dz(x)), rnd.uniform(0, math.tau), rnd.uniform(0.95, 1.05)): c.parent = parent


# ---------------------------------------------------------------- the fleet
n = max(1, min(3, int(spec.get("ships") or 2)))
FLEET = [((0.0, 0.0), 0.36, 72.0, 10.8, 1), ((-165.0, 190.0), 0.22, 96.0, 13.5, 2), ((-360.0, 380.0), 0.3, 80.0, 12.0, 1)][:n]
for k, ((x, y), heading, L, B, funnels) in enumerate(FLEET):
    h, dz, hw = ship(L, B, funnels, f"ship{k}")
    ensign((-0.5 * L - 2.15, 0, dz(0) + 6.8), h, spec.get("flag"))
    sailors(h, dz, hw, L, 14)
    ph = rnd.random() * 6
    for fr in range(1, total + 2, 3):                                                                         # riding at anchor: a slow heave, roll and pitch
        t = (fr - 1) / a.fps
        h.location = (x, y, 0.15 + 0.12 * math.sin(0.9 * t + ph)); h.rotation_euler = (0.012 * math.sin(0.7 * t + ph), 0.006 * math.sin(0.55 * t + ph * 2), heading)
        h.keyframe_insert("location", frame=fr); h.keyframe_insert("rotation_euler", frame=fr)
    M = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(heading, 4, "Z")
    for fi in range(funnels):
        fx = (-0.05 if funnels == 1 else (-0.12 + 0.13 * fi)) * L; top = 10.5 if funnels == 1 else 9.5
        src = M @ Vector((fx - math.sin(0.1) * top, 0, 3.6 + 2.5 + top))
        fl.smoke(lambda fr, src=src: src, 14, 1.4, (0, 0, 0), total, a.fps, drift=(-3.5, 1.2), color="#8f8a84", alpha=0.32, period=8.0)

# ---------------------------------------------------------------- the sea
bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0)); sea = bpy.context.object
oc = sea.modifiers.new("ocean", "OCEAN"); oc.geometry_mode = "GENERATE"; oc.size = 6.0; oc.spatial_size = 90; oc.repeat_x = oc.repeat_y = 12
oc.resolution = 14 if a.percent >= 100 else 7
oc.wave_scale = 1.8; oc.choppiness = 1.25; oc.wind_velocity = 9; oc.wave_alignment = 0.35
sea.location = (-200, 150, 0)
water = harbour_water(srgb("#0f4a5a"), total, a.seconds, 0.16)                                      # the swell, with ripples on it
finish(sea, water, smooth=True)
oc.time = 1.0; oc.keyframe_insert("time", frame=1); oc.time = 1.0 + a.seconds; oc.keyframe_insert("time", frame=max(2, total))
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 1500, -0.25)); far = bpy.context.object; far.scale = (9000, 4000, 1)
finish(far, harbour_water(srgb("#145565"), total, a.seconds, 0.1))

# ---------------------------------------------------------------- the coast: beach, town, jungle hills
def shore(x): return 560 + 140 * fl.fbm(x, 0, 0.0016, 3) + 0.00009 * (x - 300) ** 2        # where the land meets the sea (a bay)


def height(x, y):
    d = y - shore(x)
    if d < 0: return -3 + d * 0.05
    beach = min(1.0, d / 28); hills = max(0.0, d - 70) / 420
    hills = hills * hills * (3 - 2 * hills) if hills < 1 else 1.0
    return 1.6 * beach + hills * (95 + 85 * fl.fbm(x, y, 0.0024, 5)) + 3 * fl.n3(x, y, 0.03) * min(1, d / 60) + (0 if d < 40 else 1.2 * fl.fbm(x, y, 0.02, 3))


xs = [-2600 + 20 * i for i in range(261)]
ys = axis(8, 160, 2600, 1.04, 380)
sand = earth(("#cdb98f", "#c2ab7e", "#b89f72", "#d3c196", "#c9b388"), "#2c3d1c", canopy=("#1b2b14", "#4d6a2b"))
fl.land(height, xs, ys, lambda x, y, z: min(1.0, max(0.0, (y - shore(x) - 30) / 25)), sand, "coast")
fl.ridge(3300, -5000, 5000, 260, 0, "#4c5a4d", name="ridge1"); fl.ridge(4600, -7000, 7000, 420, 0, "#66726a", name="ridge2")

TOWN = (180.0, 900.0)                                                                                          # where Colón stands, along the shore


def in_town(x, y): return TOWN[0] < x < TOWN[1] and y < shore(x) + 230
spots = []
for _ in range(5200):                                                                                          # the forest, thickest near and up the hills
    x = rnd.uniform(-2500, 2500); d = 40 + 1900 * rnd.random() ** 1.5; y = shore(x) + d
    if in_town(x, y) or y > 2550: continue
    spots.append((x, y, rnd.uniform(0.9, 1.5) * (1.4 if d > 400 else 1.0), "tree" if rnd.random() < 0.8 else "palm"))
for _ in range(700):                                                                                           # palms along the beach
    x = rnd.uniform(-2400, 2400); y = shore(x) + rnd.uniform(14, 60)
    if not in_town(x, y) or rnd.random() < 0.25: spots.append((x, y, rnd.uniform(0.9, 1.3), "palm"))
for _ in range(9000):                                                                                          # and dense along the shore and up the first slopes
    x = rnd.uniform(-2500, 2500); d = 30 + 520 * rnd.random() ** 1.2; y = shore(x) + d
    if not in_town(x, y): spots.append((x, y, rnd.uniform(1.1, 1.8), "tree" if rnd.random() < 0.85 else "palm"))
fl.stock(light=True); fl.forest(height, spots)

walls = [plaster(f"wall{i}", srgb(c), 0.2, 0.85) for i, c in enumerate(("#ddd5c3", "#e4d7b4", "#cdbfa5", "#d9c8a8", "#b9a88b", "#e8e0cf"))]
roofs = [plaster(f"roof{i}", srgb(c), 0.25, 0.6) for i, c in enumerate(("#7a3b2a", "#5a5650", "#8a4a32", "#6b6158"))]
B_ = Build("town", {**{f"w{i}": m_ for i, m_ in enumerate(walls)}, **{f"r{i}": m_ for i, m_ in enumerate(roofs)}, "dark": mat("darkwin", srgb("#2a2622"), 0.6), "pile": wood("pile", srgb("#5a4a38"), srgb("#3a2f24"))})
for _ in range(150):
    x = rnd.uniform(*TOWN); y = shore(x) + rnd.uniform(25, 210); z = height(x, y)
    w_, d_, h_ = rnd.uniform(7, 14), rnd.uniform(8, 16), rnd.choice((5.5, 6.5, 8.5, 9.5)); rot = rnd.uniform(-0.08, 0.08)
    wk = f"w{rnd.randrange(len(walls))}"; B_.box((x, y, z + h_ / 2 - 0.5), (w_, d_, h_ + 1), wk, rot)
    B_.roof(x - w_ / 2 - 0.4, x + w_ / 2 + 0.4, y - d_ / 2 - 0.4, y + d_ / 2 + 0.4, z + h_ + 0.5, rnd.uniform(1.6, 2.6), f"r{rnd.randrange(len(roofs))}", 0.8 * rnd.random(), d_ / 2)
    for k in range(int(w_ // 2.4)):
        for fz in ((1.6, 4.8) if h_ > 7 else (1.6,)): B_.box((x - w_ / 2 + 1.3 + k * 2.4, y - d_ / 2 - 0.05, z + fz + 0.6), (0.9, 0.1, 1.6), "dark", rot)
    if h_ > 7 and rnd.random() < 0.6: B_.box((x, y - d_ / 2 - 1.0, z + 3.6), (w_, 2.0, 0.15), wk, rot)     # a balcony
church = (520.0, shore(520) + 120); cz = height(*church)
B_.box((church[0], church[1], cz + 7), (14, 26, 14), "w5"); B_.box((church[0], church[1] - 15, cz + 14), (6, 6, 28), "w5"); B_.roof(church[0] - 3.4, church[0] + 3.4, church[1] - 18.4, church[1] - 11.6, cz + 28, 5, "r1", 3.4, 3.4)
B_.roof(church[0] - 7.5, church[0] + 7.5, church[1] - 13.5, church[1] + 13.5, cz + 14, 4, "r0", 0, 7.5)
px = 420.0; py0 = shore(px) - 5                                                                                # the pier, out into the bay
B_.box((px, py0 - 90, 2.4), (8, 180, 0.4), "pile")
for k in range(30):
    for s in (-1, 1): B_.box((px + s * 3.6, py0 - 6 * k, -1), (0.45, 0.45, 7), "pile")
B_.box((px, py0 - 170, 4.8), (10, 14, 4.6), "w0"); B_.roof(px - 5.6, px + 5.6, py0 - 177.5, py0 - 162.5, 7.1, 2, "r1", 0, 7.5)
B_.done(0.05)

# ---------------------------------------------------------------- sky, clouds, light
sky(scene, srgb("#c9d6da"), srgb("#2f63a0"), 1.0)
sun((-0.45, 0.62, -0.6), 5.6, (1.0, 0.88, 0.72), 1.2)
fl.clouds((-4500, 4000), (3600, 6200), (380, 700), 16, (120, 260))                                        # cumulus building over the hills

# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the set's first and default view; the
# planner picks the others so that a long film does not show one framing twice (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (([Vector((74, -88, 13)), Vector((-30, 60, 10))], [Vector((50, -80, 11.5)), Vector((-40, 64, 10))]), 34, 11),
    "bow": (([Vector((72, -16, 4.5)), Vector((0, 4, 9))], [Vector((62, -12, 4.0)), Vector((-4, 4, 9))]), 34, 11),        # low on the water, the bow coming at us
    "broadside": (([Vector((38, -74, 9)), Vector((16, 6, 8))], [Vector((-26, -70, 9)), Vector((-12, 6, 8))]), 30, 11),    # gliding along her side
    "high": (([Vector((150, -170, 92)), Vector((-60, 110, 0))], [Vector((110, -150, 80)), Vector((-70, 120, 0))]), 34, 11),   # looking down on the fleet
    "horizon": (([Vector((-40, -260, 5)), Vector((-170, 420, 24))], [Vector((-75, -250, 5)), Vector((-180, 420, 24))]), 44, 11),   # dark shapes far out
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
cine = cinematic(scene, spec, fog=srgb("#aebdc6"), near=160, far=5200, density=0.48, bloom=0.2, threshold=1.6, saturation=0.9,
                 lift=(0.0, 0.002, 0.004), gain=(1.02, 1.0, 0.96))
render(scene, a, frames, exposure=0.15 if cine else 0.3, raytracing=True)
