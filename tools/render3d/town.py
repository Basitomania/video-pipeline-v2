"""The town in Blender: a real city seen from the air, built from its OpenStreetMap street plan (the same file the live
city shot uses: tools/maps/city.mjs). Each building is raised from its own footprint: painted plaster with rows of
shuttered windows, the small ones under hipped tile roofs, the large ones flat with a parapet; trees and palms in the
squares and parks, dusty streets, the sea around, sun and fair-weather cloud, the haze of a hot day. A period year caps
the storeys, as the live shot does. With "glow", the square at the focus is lit red (where it happened).

    blender -b --factory-startup --python tools/render3d/town.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json: { "cityfile": "/abs/path/city.json" (render.mjs builds it), "radius": 900, "year": 1903, "glow": true,
             "view": "wide" | "low" | "high" }

Blender's own axes: x east, y north, z up, in metres from the focus point."""
import json, math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, bmesh
from mathutils import Vector
from common import args, reset, srgb, mat, finish, camera_move, render, cinematic
from kit import plaster, sky, sun, harbour_water
from flora import Flora

a, spec = args()
scene = reset()
rnd = random.Random(1903)
fl = Flora(rnd, seed=(4.0, 9.0))
total = max(1, round(a.seconds * a.fps))
city = json.load(open(spec["cityfile"])) if spec.get("cityfile") and os.path.exists(spec["cityfile"]) else {"buildings": [], "land": [], "islands": [], "greens": [], "roads": []}
FLOOR = 3.3
period = (spec.get("year") or 9999) < 1950
MAXH = (5 if period else 60) * FLOOR + 1


def tri_fill(rings, z, name, m):
    """Flat ground from outlines (concave allowed): edges, then Blender's triangle fill."""
    bm = bmesh.new()
    for r in rings:
        if len(r) < 3: continue
        vs = [bm.verts.new((p[0], p[1], z)) for p in r]
        for i in range(len(vs)): bm.edges.new((vs[i], vs[(i + 1) % len(vs)]))
    bmesh.ops.triangle_fill(bm, use_beauty=True, use_dissolve=False, edges=bm.edges[:])
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free(); me.materials.append(m)
    o = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(o); return o


# ---------------------------------------------------------------- materials
def walls_mat(i, color):
    """Plaster with windows: on upright faces, a grid of dark shuttered openings, one row a storey above the ground floor."""
    m = plaster(f"wall{i}", srgb(color), 0.22, 0.88); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    base = b.inputs["Base Color"].links[0].from_socket
    geo = N.new("ShaderNodeNewGeometry"); pos = N.new("ShaderNodeSeparateXYZ"); nor = N.new("ShaderNodeSeparateXYZ"); L.new(geo.outputs["Position"], pos.inputs["Vector"]); L.new(geo.outputs["Normal"], nor.inputs["Vector"])
    def op(kind, x, y=None, v=None):
        n = N.new("ShaderNodeMath"); n.operation = kind
        for k, s in enumerate((x, y)):
            if s is None: continue
            if isinstance(s, (int, float)): n.inputs[k].default_value = s
            else: L.new(s, n.inputs[k])
        return n.outputs[0]
    along = op("ADD", op("MULTIPLY", pos.outputs["X"], op("ABSOLUTE", nor.outputs["Y"])), op("MULTIPLY", pos.outputs["Y"], op("ABSOLUTE", nor.outputs["X"])))
    cols = op("FRACT", op("DIVIDE", along, 2.7)); rows = op("FRACT", op("DIVIDE", pos.outputs["Z"], FLOOR))
    inx = op("MULTIPLY", op("GREATER_THAN", cols, 0.3), op("LESS_THAN", cols, 0.7)); iny = op("MULTIPLY", op("GREATER_THAN", rows, 0.28), op("LESS_THAN", rows, 0.82))
    upright = op("LESS_THAN", op("ABSOLUTE", nor.outputs["Z"]), 0.3); above = op("GREATER_THAN", pos.outputs["Z"], 0.8)
    win = op("MULTIPLY", op("MULTIPLY", inx, iny), op("MULTIPLY", upright, above))
    mix = N.new("ShaderNodeMix"); mix.data_type = "RGBA"; L.new(win, mix.inputs[0]); L.new(base, mix.inputs[6]); mix.inputs[7].default_value = (*srgb(rnd.choice(("#2f3b33", "#3b4a52", "#2c2622", "#465a3f"))), 1)
    L.new(mix.outputs[2], b.inputs["Base Color"])
    band = op("MULTIPLY", op("LESS_THAN", rows, 0.07), upright)                       # a string course at each floor
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.5; bp.inputs["Distance"].default_value = 0.08; L.new(op("ADD", win, band), bp.inputs["Height"])
    old = b.inputs["Normal"].links[0].from_socket if b.inputs["Normal"].links else None
    if old: L.new(old, bp.inputs["Normal"])
    L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


def tiles(i, color):
    """Clay tiles: rows across the slope, each tile a little different."""
    m = plaster(f"tiles{i}", srgb(color), 0.3, 0.8); N, L, b = m.node_tree.nodes, m.node_tree.links, m.node_tree.nodes["Principled BSDF"]
    tc = N.new("ShaderNodeTexCoord"); wv = N.new("ShaderNodeTexWave"); wv.inputs["Scale"].default_value = 3.0; wv.bands_direction = "Z"; L.new(tc.outputs["Object"], wv.inputs["Vector"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.6; bp.inputs["Distance"].default_value = 0.06; L.new(wv.outputs["Fac"], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


WALLS = ["#dcc79c", "#d4b37a", "#b9c9c0", "#e0cfb8", "#d49a78", "#a9bec4", "#e4dac4", "#c2a98a", "#d9b98f", "#9fb5a2"]
wall_m = [walls_mat(i, c) for i, c in enumerate(WALLS)]
roof_m = [tiles(i, c) for i, c in enumerate(("#9a4a2e", "#8a3f28", "#a8583a", "#7d3d2a"))]
flat_m = [plaster("flat0", srgb("#8d8576"), 0.35, 0.9), plaster("flat1", srgb("#7a7366"), 0.35, 0.9), plaster("flat2", srgb("#9a8f7c"), 0.35, 0.9)]
ground = plaster("ground", srgb("#b7a37f"), 0.25, 0.95)
street = plaster("street", srgb("#9c8a6c"), 0.3, 0.95)
lawn = plaster("lawn", srgb("#6f7a45"), 0.3, 0.95)

# ---------------------------------------------------------------- land, sea, streets, squares
tri_fill([city["land"]] + city.get("islands", []), 0.0, "land", ground)
bpy.ops.mesh.primitive_plane_add(size=1, location=(0, 0, -0.6)); sea = bpy.context.object; sea.scale = (40000, 40000, 1)
finish(sea, harbour_water(srgb("#1d5560"), total, a.seconds, 0.1))
# A 40 km sea seen from a kilometre up shadows itself on some frames and not others: the water flashed between dark and lit
# (61 of 177 frames on Panama, Dec 2026). Nothing stands on it to need its shadow.
sea.visible_shadow = False
if city["greens"]: tri_fill([g["ring"] for g in city["greens"]], 0.08, "greens", lawn)
bm = bmesh.new()
for r in city["roads"]:
    pts, w = r["pts"], r.get("w", 6) / 2
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        L_ = math.hypot(x1 - x0, y1 - y0) or 1; nx, ny = -(y1 - y0) / L_ * w, (x1 - x0) / L_ * w
        bm.faces.new([bm.verts.new(p) for p in ((x0 + nx, y0 + ny, 0.05), (x0 - nx, y0 - ny, 0.05), (x1 - nx, y1 - ny, 0.05), (x1 + nx, y1 + ny, 0.05))])
me = bpy.data.meshes.new("streets"); bm.to_mesh(me); bm.free(); me.materials.append(street); o = bpy.data.objects.new("streets", me); bpy.context.collection.objects.link(o)

# ---------------------------------------------------------------- buildings
bm = bmesh.new(); mats = wall_m + roof_m + flat_m; W, R, F = 0, len(wall_m), len(wall_m) + len(roof_m)


def area(o): return 0.5 * sum(o[i][0] * o[(i + 1) % len(o)][1] - o[(i + 1) % len(o)][0] * o[i][1] for i in range(len(o)))


def face(vs, m):
    try: f = bm.faces.new(vs); f.material_index = m; return f
    except ValueError: return None


for k, b in enumerate(city["buildings"]):
    o = [tuple(p) for p in b["o"]]
    if len(o) > 2 and o[0] == o[-1]: o = o[:-1]
    if len(o) < 3: continue
    if area(o) < 0: o = o[::-1]                                                     # counter-clockwise: walls face out
    h = min(MAXH, max(3.5, b.get("h") or ((b.get("l") or 2) * FLOOR + 1))) * rnd.uniform(0.97, 1.03)
    if period: h = min(h, (rnd.choice((2, 2, 3, 3, 3, 4))) * FLOOR + 0.8) if h > 2 * FLOOR else h
    wm = W + rnd.randrange(len(wall_m))
    lo = [bm.verts.new((x, y, 0)) for x, y in o]; hi = [bm.verts.new((x, y, h)) for x, y in o]
    for i in range(len(o)): face((lo[i], lo[(i + 1) % len(o)], hi[(i + 1) % len(o)], hi[i]), wm)
    A = abs(area(o))
    if len(o) == 4 and A < 1400:                                                    # a hipped tile roof
        p = [Vector(v) for v in o]; e0, e1 = p[1] - p[0], p[2] - p[1]
        long_, short_ = (e0, e1) if e0.length >= e1.length else (e1, e0); d = long_.normalized(); c = sum(p, Vector((0, 0))) / 4
        rh = max(0.0, (long_.length - short_.length) / 2); top = h + max(1.4, short_.length * 0.3)
        r0, r1 = bm.verts.new((*(c - d * rh), top)), bm.verts.new((*(c + d * rh), top))
        near = lambda q: r0 if (Vector((r0.co.x, r0.co.y)) - q).length <= (Vector((r1.co.x, r1.co.y)) - q).length else r1
        rm = R + rnd.randrange(len(roof_m))
        for i in range(4):
            a_, b_ = hi[i], hi[(i + 1) % 4]; ra, rb = near(p[i]), near(p[(i + 1) % 4])
            face((a_, b_, rb) if ra is rb else (a_, b_, rb, ra), rm)
    else:                                                                            # flat, with a low parapet
        n_ = len(o); c = Vector((sum(x for x, _ in o) / n_, sum(y for _, y in o) / n_)); fm = F + rnd.randrange(len(flat_m))
        inn = [bm.verts.new((*(c + (Vector(p) - c) * (1 - min(0.08, 0.7 / max(1.0, (Vector(p) - c).length)))), h + 0.7)) for p in o]
        dip = [bm.verts.new((v.co.x, v.co.y, h - 0.1)) for v in inn]
        for i in range(n_):
            j = (i + 1) % n_; face((hi[i], hi[j], inn[j], inn[i]), wm)  # the parapet's top, leaning in
            face((inn[i], inn[j], dip[j], dip[i]), wm)
        face(dip, fm)
bm.normal_update()
me = bpy.data.meshes.new("buildings"); bm.to_mesh(me); bm.free()
for m_ in mats: me.materials.append(m_)
bld = bpy.data.objects.new("buildings", me); bpy.context.collection.objects.link(bld)

# ---------------------------------------------------------------- trees in the squares and parks, palms by the sea walls


def inside(r, x, y):
    c = False
    for i in range(len(r)):
        (x0, y0), (x1, y1) = r[i], r[i - 1]
        if (y0 > y) != (y1 > y) and x < (x1 - x0) * (y - y0) / (y1 - y0 + 1e-9) + x0: c = not c
    return c


spots = []
for g in city["greens"]:
    r = g["ring"]; xs_, ys_ = [p[0] for p in r], [p[1] for p in r]; x0, x1, y0, y1 = min(xs_), max(xs_), min(ys_), max(ys_)
    n = min(160, int((x1 - x0) * (y1 - y0) / 160))
    for _ in range(n * 2):
        x, y = rnd.uniform(x0, x1), rnd.uniform(y0, y1)
        if inside(r, x, y) and rnd.random() < 0.55: spots.append((x, y, rnd.uniform(0.35, 0.6), "tree" if rnd.random() < 0.6 else "palm"))
land = city["land"]
for i in range(0, len(land), 3):                                                     # a few palms along the shore
    x, y = land[i]
    if math.hypot(x, y) < 1800 and rnd.random() < 0.35: spots.append((x + rnd.uniform(-6, 6), y + rnd.uniform(-6, 6), rnd.uniform(0.5, 0.8), "palm"))
fl.stock(light=True); fl.forest(lambda x, y: 0.1, spots, 0.0)

# ---------------------------------------------------------------- the square where it happened
if spec.get("glow"):
    red = mat("glow", srgb("#ff3b2a"), 0.5, **{"Emission Color": (*srgb("#ff3b2a"), 1), "Emission Strength": 0.0}); red.surface_render_method = "BLENDED"
    b_ = red.node_tree.nodes["Principled BSDF"]; b_.inputs["Alpha"].default_value = 0.55
    bpy.ops.mesh.primitive_cylinder_add(radius=42, depth=0.4, vertices=64, location=(0, 0, 0.35)); disc = bpy.context.object; finish(disc, red)
    em = b_.inputs["Emission Strength"]
    for fr, v in ((1, 0.0), (round(0.8 * a.fps), 0.0), (round(2.2 * a.fps), 2.5), (total, 2.5)): em.default_value = v; em.keyframe_insert("default_value", frame=fr)
    bpy.ops.object.light_add(type="POINT", location=(0, 0, 30)); pl = bpy.context.object; pl.data.color = (1.0, 0.3, 0.2); pl.data.shadow_soft_size = 20
    for fr, v in ((1, 0.0), (round(0.8 * a.fps), 0.0), (round(2.2 * a.fps), 2.5e5), (total, 2.5e5)): pl.data.energy = v; pl.data.keyframe_insert("energy", frame=fr)

# ---------------------------------------------------------------- sky, light, camera
sky(scene, srgb("#d3d7d0"), srgb("#3d6f9e"), 1.0); sun((-0.45, 0.55, -0.7), 5.8, (1.0, 0.88, 0.7), 1.3)
fl.ridge(4200, -9000, 9000, 160, 0, "#5c6b55", name="hills1"); fl.ridge(6500, -12000, 12000, 330, 0, "#76837a", name="hills2")   # the hills behind, in the haze
fl.clouds((-6000, 6000), (5000, 9000), (700, 1100), 18, (200, 420))
k = (spec.get("radius") or 1200) / 1200


def orbit(dist, elev, az):
    e, z_ = math.radians(elev), math.radians(az)
    return Vector((dist * math.cos(e) * math.sin(z_), -dist * math.cos(e) * math.cos(z_), dist * math.sin(e)))


F0 = Vector((0, 0, 0))
VIEWS = {   # (from, to) pairs as the live city shot moves: drifting round and in, dropping a little
    "wide": (([orbit(1500 * k, 40, -22), F0], [orbit(1000 * k, 33, -6), F0]), 30, 16),
    "low": (([orbit(900 * k, 20, -40), F0 + Vector((0, 0, 8))], [orbit(650 * k, 15, -18), F0 + Vector((0, 0, 8))]), 32, 11),
    "high": (([orbit(1700 * k, 62, 10), F0], [orbit(1300 * k, 56, 24), F0]), 30, 16),
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
# Nothing is nearer than a few hundred metres: a near clip of 0.1 m left too little depth precision at a kilometre, and on
# one frame the sea, 0.6 m below the land, showed through it.
cam.data.clip_start = 5.0
cine = cinematic(scene, spec, fog=srgb("#c2c5bd"), near=500 * k, far=6000, density=0.6, bloom=0.25, threshold=1.4, saturation=0.9)
render(scene, a, frames, exposure=-0.25 if cine else 0.0, raytracing=False)
