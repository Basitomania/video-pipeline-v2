"""The harbour set in Blender: a stone quay with warehouses, cranes and cargo, ships moored alongside and more in the
haze, faceless dockers and passengers, the camera drifting along the quay.

    blender -b --factory-startup --python tools/render3d/harbour.py -- --spec spec.json --out dir --seconds 6 [--still 0.8]
spec.json (all optional):
  "ship":  "steam" (a steamer of about 1880 to 1930) | "sail" (a three-masted ship, about 1600 to 1870)
  "ships": 1 to 3 moored along the quay
  "crowd": "none" | "few" (dockers at work) | "crowd" (people waiting to board or greeting a ship) | "troops" (a column embarking)
  "time":  "day" | "night" (lamps and portholes lit)
  "view":  "wide" | "high" | "water" | "cargo" | "across" | "gangway" (see VIEWS below)
  "variant": 0, 1, 2 ... another port of the same kind: other sheds, ship colours, cargo, light and people
  "land":  "temperate" (a northern port: brick sheds, grey hills) | "jungle" (a tropical port: painted sheds with rust-red
           roofs, jungle hills across the water, a hot sun and fair-weather cloud; flora.py, as at the canal)
"""
import math, os, random, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mathutils import Vector
from common import args, reset, srgb, mat, wood, finish, cyl, capsule, camera_move, render, cinematic
from kit import Build, People, copy, hide, wagon, barrel, cobbles, plaster, glow, harbour_water, sky, sun, lamp_light
from flora import Flora, axis, earth

a, spec = args()
scene = reset()
kind = "sail" if spec.get("ship") == "sail" else "steam"
n_ships = max(1, min(3, int(spec.get("ships") or 1)))
crowd = spec.get("crowd") if spec.get("crowd") in ("none", "few", "crowd", "troops") else "few"
night = spec.get("time") == "night"
variant = max(0, int(spec.get("variant") or 0))
rnd = random.Random(8 + 97 * variant)
jungle = spec.get("land") == "jungle"
# Hull, upperworks, funnel (and the masts): a different company's colours in each port.
LIVERY = [("#23262a", "#d9d3c5", "#a67a2c"), ("#1f3029", "#d3c9b4", "#7a2c22"), ("#c9c2b2", "#d9d3c5", "#b08d3a"), ("#4b2620", "#cfc4ad", "#2a2a2b")][variant % 4]
total = max(1, round(a.seconds * a.fps))

# The quay runs away from the camera (+y): warehouses at x = -11, its edge at x = 4, water beyond, 2.4 m below.
EDGE, SHED, SEA = 4.0, -11.0, -2.4

iron, rust = mat("iron", srgb("#232629"), 0.5, 0.6), mat("rust", srgb("#5d4335"), 0.7, 0.3)
timber, dark_wood, pale_wood = wood("timber", srgb("#80643f"), srgb("#513c25")), mat("dark_wood", srgb("#3a2d20"), 0.75), wood("crate", srgb("#a98b5c"), srgb("#7c6240"))
pane = mat("pane", srgb("#15191c"), 0.15, **{"Specular IOR Level": 0.8})
lit = glow("lit", srgb("#ffab55"), 1.3) if night else pane
rope, canvas = mat("rope", srgb("#9b875f"), 0.95), mat("canvas", srgb("#bdb092"), 0.95)


def line(p, q, r, m):
    """A thin rod between two points: rigging, stays, crane stays."""
    p, q = Vector(p), Vector(q); d = q - p
    bpy.ops.mesh.primitive_cylinder_add(radius=r, depth=d.length, vertices=6, location=(p + q) / 2)
    o = bpy.context.object; o.rotation_mode = "QUATERNION"; o.rotation_quaternion = d.to_track_quat("Z", "Y")
    return finish(o, m)


# ---------------------------------------------------------------- quay and water
q = Build("quay", {"top": cobbles(srgb("#938b7d"), srgb("#4b4740"), 0.8, 0.4), "stone": plaster("stone", srgb("#8d8678"), 0.25), "dark": plaster("weed", srgb("#41443a"), 0.3)})
q.box(((EDGE - 60) / 2, 70, -0.5), (60 + EDGE, 220, 1.0), "top")
q.box((EDGE - 0.35, 70, 0.05), (0.9, 220, 0.34), "stone")
for k in range(45): q.box((EDGE + 0.02, -35 + k * 5, -1.5), (0.2, 4.9, 2.6), "stone")
q.box((EDGE + 0.05, 70, -2.6), (0.2, 220, 1.6), "dark")
for y in (6, 30, 54):
    for dy in (0, 0.8): q.box((EDGE + 0.28, y + dy, -1.4), (0.35, 0.35, 3.2), "dark")       # fender piles
q.done(0.03)
bpy.ops.mesh.primitive_plane_add(size=1, location=(EDGE + 700, 600, SEA)); w = bpy.context.object
w.scale = (1400, 2000, 1); bpy.ops.object.transform_apply(location=False, scale=True)
finish(w, harbour_water(srgb("#0c151b" if night else "#1b4a52" if jungle else "#24343a"), total, a.seconds, 0.1 if jungle else 0.12))

# ---------------------------------------------------------------- warehouses
W = Build("sheds", {"brick": plaster("brick", srgb("#d8c9a2" if jungle else "#6b4a38"), 0.22 if jungle else 0.28), "brick2": plaster("brick2", srgb("#c9d1c2" if jungle else "#8b7f6c"), 0.22 if jungle else 0.25), "trim": plaster("trim", srgb("#e9e2cf" if jungle else "#b0a48e"), 0.15), "door": mat("door", srgb("#2f5a4c" if jungle else "#39473f"), 0.7),
                    "roof": plaster("roof", srgb("#8a4630" if jungle else "#4a4c4d"), 0.35 if jungle else 0.3), "pane": pane, "lit": lit, "wood": timber, "iron": iron})
y = -24.0
for k in range(8):
    wd, h, wall = rnd.uniform(13, 17), rnd.uniform(8.5, 12.5), ["brick", "brick2"][k % 2]
    W.box((SHED - 9, y + wd / 2, h / 2), (18, wd - 0.05, h), wall)
    W.box((SHED + 0.06, y + wd / 2, 0.4), (0.2, wd, 0.8), "trim"); W.box((SHED + 0.12, y + wd / 2, h), (0.5, wd + 0.1, 0.35), "trim")
    W.roof(SHED - 18.4, SHED + 0.1, y - 0.1, y + wd + 0.1, h + 0.15, 3.9, "roof", 0.0, wd / 2)   # gable end to the quay
    W.roof(SHED - 0.4, SHED + 0.25, y + 0.2, y + wd - 0.2, h + 0.1, 3.6, wall, 0.0, wd / 2); W.box((SHED + 0.27, y + wd / 2, h + 1.0), (0.1, 1.3, 1.5), "door")
    for s in (0.27, 0.73):                                                                 # loading doors
        W.box((SHED + 0.05, y + wd * s, 1.75), (0.16, 3.0, 3.5), "door"); W.box((SHED + 0.1, y + wd * s, 3.65), (0.24, 3.5, 0.3), "trim")
        for j in range(4): W.box((SHED + 0.15, y + wd * s - 1.1 + j * 0.73, 1.75), (0.05, 0.05, 3.4), "iron")
    for f in range(int((h - 4.6) // 2.9) + 1):
        for j in range(5):
            u, z = y + wd * (j + 0.5) / 5, 5.6 + f * 2.9
            if z + 1.2 > h: continue
            W.box((SHED + 0.03, u, z), (0.08, 1.1, 1.6), "lit" if night and rnd.random() < 0.3 else "pane")
            W.box((SHED + 0.08, u, z + 0.9), (0.2, 1.5, 0.2), "trim"); W.box((SHED + 0.1, u, z - 0.86), (0.24, 1.5, 0.12), "trim")
            W.box((SHED + 0.09, u, z), (0.05, 0.05, 1.6), "iron"); W.box((SHED + 0.09, u, z), (0.05, 1.1, 0.05), "iron")
    W.box((SHED + 1.0, y + wd / 2, h + 2.1), (2.4, 0.22, 0.26), "wood")                      # the hoist beam
    y += wd
W.done(0.02)
if jungle:   # corrugated iron: ribs down the slope, picked out by the low sun
    rm = W.mats[W.index["roof"]]; N, L_, bs = rm.node_tree.nodes, rm.node_tree.links, rm.node_tree.nodes["Principled BSDF"]
    tc = N.new("ShaderNodeTexCoord"); wv = N.new("ShaderNodeTexWave"); wv.bands_direction = "Y"; wv.inputs["Scale"].default_value = 2.2; L_.new(tc.outputs["Object"], wv.inputs["Vector"])
    bp = N.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.55; bp.inputs["Distance"].default_value = 0.05; L_.new(wv.outputs["Fac"], bp.inputs["Height"]); L_.new(bp.outputs["Normal"], bs.inputs["Normal"])


# ---------------------------------------------------------------- ships
def hull(L, B, deck, draught, sheer, side, below, deck_m, stripe=None, bluff=0.0):
    """A hull along y, bow at -y (towards us), z = 0 at the waterline: a fine or bluff bow, the deck rising to both
    ends. Returns the object, and the deck's height and the hull's half width at a given y."""
    rise = lambda u: deck + sheer * (max(0, 1 - u / 0.45) ** 2 + 0.7 * max(0, (u - 0.6) / 0.4) ** 2)
    wide = lambda u: 0.012 if u <= 0 else (u / 0.26) ** (0.62 - 0.17 * bluff) if u < 0.26 else 1 - 0.42 * ((u - 0.86) / 0.14) ** 2 if u > 0.86 else 1.0
    N, n, v, f, m = 72, 10, [], [], []
    for i in range(N + 1):
        u = (i / N) ** 1.7; w_ = wide(u)                                                   # stations close together at the bow, to a sharp stem
        rake, top, b = -max(0, 1 - u / 0.2) * 1.6, rise(u), B / 2 * w_                      # the stem leans out above the water
        half = [(1.0, top, 1), (1.0, top - 0.5, 0.9), (0.99, 0.9, 0.2), (0.97, 0.0, 0), (0.7, -draught, 0)]
        v += [(s * b * k, -L / 2 + u * L + rake * r, z) for s, sec in ((1, half), (-1, half[::-1])) for k, z, r in sec]
    for i in range(N):
        for j in range(n - 1):
            f.append((i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j)); m.append(3 if j in (0, 8) else 0 if j in (1, 2, 6, 7) else 1)
        f.append((i * n + 9, i * n, (i + 1) * n, (i + 1) * n + 9)); m.append(2)
    f += [tuple(range(n)), tuple(reversed(range(N * n, N * n + n)))]; m += [0, 0]
    me = bpy.data.meshes.new("hull"); me.from_pydata(v, [], f)
    for x in (side, below, deck_m, stripe or side): me.materials.append(x)
    me.polygons.foreach_set("material_index", m); me.polygons.foreach_set("use_smooth", [True] * len(f)); me.update(); me.set_sharp_from_angle(angle=math.radians(35))
    o = bpy.data.objects.new("hull", me); bpy.context.collection.objects.link(o)
    return o, lambda yy: rise((yy + L / 2) / L), lambda yy: B / 2 * wide((yy + L / 2) / L)


def ball(at, scale, m):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=18, ring_count=10, location=at); o = bpy.context.object; o.scale = scale
    return finish(o, m, smooth=True)


def steamer(L=84.0, B=11.0):
    black, white, red, buff = mat("hullblack", srgb(LIVERY[0]), 0.45), plaster("white", srgb(LIVERY[1]), 0.12, 0.6), mat("boot", srgb("#6b2f28"), 0.6), mat("funnel", srgb(LIVERY[2]), 0.5)
    deck_m = wood("deck", srgb("#a78a62"), srgb("#7c6444"))
    h, top, half_at = hull(L, B, 4.6, 2.0, 1.9, black, red, deck_m, stripe=white); out = [h]
    b = Build("upper", {"white": white, "pane": lit, "deck": deck_m, "wood": timber, "dark": dark_wood})
    b.box((0, 4, 5.9), (B * 0.82, 27, 2.6), "white"); b.box((0, 4, 7.28), (B * 0.98, 29, 0.18), "deck")                 # saloon house, promenade deck
    b.box((0, 2, 8.5), (B * 0.66, 19, 2.3), "white"); b.box((0, 2, 9.72), (B * 0.86, 21, 0.16), "deck")
    b.box((0, -6.3, 10.9), (B * 0.95, 3.6, 2.2), "white"); b.box((0, -8.12, 11.2), (B * 0.86, 0.06, 0.95), "pane"); b.box((0, -6.3, 12.05), (B * 1.02, 4.2, 0.14), "deck")   # the bridge
    for s in (-1, 1):
        for k in range(12): b.box((s * B * 0.411, -7.8 + k * 2.15, 6.1), (0.06, 0.8, 0.8), "pane")
        for k in range(8): b.box((s * B * 0.331, -5.8 + k * 2.2, 8.6), (0.06, 0.8, 0.8), "pane")
        for z, l, c, x in ((8.35, 29, 4, 0.48), (10.78, 21, 2, 0.42)): b.box((s * B * x, c, z), (0.06, l, 0.06), "dark")
        for k in range(15): b.box((s * B * 0.48, -10.4 + k * 2.05, 7.85), (0.05, 0.05, 1.0), "dark"); b.box((s * B * 0.48, -10.4 + k * 2.05, 6.0), (0.09, 0.09, 2.6), "white")
        for k in range(3): out.append(ball((s * B * 0.4, -1 + k * 5.2, 10.75), (0.75, 2.1, 0.5), white))                 # lifeboats
        for k in range(5, 26): out.append(cyl(0.2, 0.08, (s * (B / 2 + 0.005), -L / 2 + 13 + k * 2.4, 2.9), lit if rnd.random() < 0.6 else pane, verts=16, rot=(0, math.pi / 2, 0)))
    for y_ in (-25, 25): b.box((0, y_, 5.3), (4.6, 6.5, 1.0), "wood")                                                   # hatches
    out.append(b.done(0.02))
    lean = (math.radians(-4), 0, 0)
    out += [cyl(1.55, 10.5, (0, 3.5, 14.6), buff, r2=1.5, rot=lean), cyl(1.58, 1.9, (0, 3.95, 20.8), black, r2=1.54, rot=lean)]
    for y_, hgt in ((-23, 25), (24, 23)):
        z = top(y_); out.append(cyl(0.3, hgt, (0, y_, z + hgt / 2), buff, r2=0.14, verts=20))
        for s in (-1, 1):
            out.append(line((0, y_, z + 2), (s * 3.6, y_ + (-7 if y_ < 0 else 7), z + 10), 0.1, buff)); out.append(line((0, y_, z + hgt * 0.72), (s * B * 0.46, y_ + 2, z), 0.03, iron))
    out += [line((0, -23, top(-23) + 24), (0, 24, top(24) + 22), 0.025, iron), line((0, -23, top(-23) + 24), (0, -L / 2 - 0.6, top(-L / 2)), 0.03, iron)]
    return out, L, B, top, half_at


def sailer(L=46.0, B=10.0):
    tar, ochre, deck_m = wood("tar", srgb("#4a3a2a"), srgb("#2e241a"), (1, 0.3, 14)), mat("ochre", srgb("#b08a4a"), 0.6), wood("deck", srgb("#a78a62"), srgb("#7c6444"))
    cop, spar, sail, black = mat("copper", srgb("#5a4632"), 0.6), wood("spar", srgb("#94764c"), srgb("#6b5233")), mat("sail", srgb("#cfc3a6"), 0.95), mat("rig", srgb("#1f1c19"), 0.9)
    h, top, half_at = hull(L, B, 4.4, 2.0, 2.3, tar, cop, deck_m, stripe=ochre, bluff=1.0); out = [h]
    b = Build("upper", {"wood": timber, "dark": dark_wood, "pane": lit, "ochre": ochre})
    b.box((0, 17.2, 6.6), (B * 0.72, 9.5, 2.6), "dark"); b.box((0, 17.2, 7.95), (B * 0.78, 10, 0.16), "wood")             # the quarterdeck
    b.box((0, -2, 5.1), (3.2, 4.2, 0.9), "wood"); b.box((0, 7.5, 5.1), (2.6, 3, 0.9), "wood")
    for s in (-1, 1):
        for k in range(9): b.box((s * B * 0.5, -9 + k * 2.9, 2.75), (0.1, 0.95, 0.85), "dark"); b.box((s * (B * 0.5 + 0.03), -9 + k * 2.9, 2.75), (0.1, 0.7, 0.6), "pane")   # ports
        for k in range(22): b.box((s * B * 0.36, 12.6 + k * 0.44, 8.45), (0.05, 0.05, 0.9), "ochre")
        b.box((s * B * 0.36, 17.2, 8.92), (0.09, 9.5, 0.09), "ochre")
    out.append(b.done(0.02))
    out += [line((0, -L / 2 + 2, 6.0), (0, -L / 2 - 12, 11.0), 0.24, spar), ball((0, -L / 2 - 12, 11.0), (0.24, 0.24, 0.24), spar)]                                            # bowsprit
    tops = []
    for y_, hgt in ((-13.5, 33), (1.0, 37), (14.5, 28)):
        z = top(y_); mid = z + hgt * 0.42; tops.append((0, y_, z + hgt))
        out += [cyl(0.38, hgt, (0, y_, z + hgt / 2), spar, r2=0.12, verts=20), cyl(0.95, 0.16, (0, y_, mid), dark_wood, verts=20)]
        for lv, half in ((0.34, 8.2), (0.55, 6.6), (0.74, 4.9), (0.89, 3.3)):
            hy, half = z + hgt * lv, half * hgt / 37
            out.append(line((-half, y_ - 0.45, hy), (half, y_ - 0.45, hy), 0.13, spar))
            for j in range(7): out.append(ball((-half * 0.88 + (j + 0.5) * half * 1.76 / 7, y_ - 0.5, hy + 0.24), (half / 7, 0.26, 0.27), sail))   # a furled sail, in soft bundles
        for s in (-1, 1):
            side = s * B * 0.49
            for j in range(5): out.append(line((side, y_ - 0.4 + j * 0.75, z + 0.3), (s * 0.4, y_, mid), 0.028, black))    # shrouds and ratlines
            for j in range(1, 9):
                e = j / 9; x_, z_ = side + (s * 0.4 - side) * e, z + 0.3 + (hgt * 0.42 - 0.3) * e
                out.append(line((x_, y_ - 0.4 + 0.4 * e, z_), (x_, y_ + 2.6 - 2.6 * e, z_), 0.014, black))
            for j in range(2): out.append(line((s * 0.9, y_ + 0.2, mid), (0, y_, z + hgt * (0.74 + 0.15 * j)), 0.022, black))
    for p, t_ in (((0, -L / 2 - 11.5, 10.8), tops[0]), ((0, -L / 2 - 4, 8.2), (0, -13.5, 20)), ((0, -13.5, 22), tops[1]), ((0, 1, 24), tops[2])): out.append(line(p, t_, 0.025, black))
    return out, L, B, top, half_at


ship, L, B, deck_at, half_at = steamer() if kind == "steam" else sailer()
first = L / 2 + (15.0 if kind == "steam" else 17.0)                                        # the first bow stands clear of the camera
for k in range(n_ships): copy(ship, (EDGE + B / 2 + 1.1, first + k * (L + (12 if kind == "sail" else 9)), SEA))
for x, y_, r in (((62, 120, 0.9), (105, 210, 1.3), (38, 260, 0.2)), ((48, 150, 0.3), (120, 170, 1.8)), ((80, 110, 2.2), (60, 240, 0.1), (140, 200, 0.8)), ((95, 140, 1.5),))[variant % 4]: copy(ship, (x, y_, SEA), r)                             # others at anchor, in the haze
hide(ship)

# The far shore, and the mooring lines
if jungle:   # across the basin: a beach, palms, then forest climbing into hills, as at the canal
    fl = Flora(rnd, seed=(3.0 + variant, 7.0))
    edge = lambda x: 470 + 55 * fl.fbm(x, 0, 0.004, 3)

    def ht(x, y):
        d = y - edge(x)
        if d < 0: return SEA - 3 + d * 0.05
        hills = min(1.0, max(0.0, d - 40) / 520); hills = hills * hills * (3 - 2 * hills)
        return SEA + 1.4 * min(1.0, d / 20) + hills * (120 + 90 * fl.fbm(x, y, 0.003, 5)) + (0 if d < 30 else 1.2 * fl.fbm(x, y, 0.02, 3))
    fl.land(ht, [-700 + 15 * i for i in range(201)], axis(6, 120, 2600, 1.04, 400), lambda x, y, z: (y - edge(x) - 22) / 18,
            earth(("#cdb98f", "#c2ab7e", "#b89f72", "#d3c196", "#c9b388"), "#2c3d1c", canopy=("#1b2b14", "#4d6a2b")), "coast")
    fl.ridge(3000, -3000, 4000, 300, SEA, "#5d6b60", name="ridge1")
    spots = []
    for _ in range(7000):
        x = rnd.uniform(-650, 2300); d = 25 + 1400 * rnd.random() ** 1.6; y = edge(x) + d
        if y < 2500: spots.append((x, y, rnd.uniform(1.0, 1.7) * (1.3 if d > 300 else 1), "tree" if rnd.random() < (0.55 if d < 60 else 0.85) else "palm"))
    fl.stock(light=True); fl.forest(ht, spots)
    fl.clouds((-2500, 3500), (2600, 4800), (300, 560), 14, (100, 220))
else:
    shore = Build("shore", {"h": mat("shore", srgb("#5d655f"), 1.0)})
    for k in range(16): shore.roof(k * 60 - 20, k * 60 + 110, 560, 700, SEA, rnd.uniform(22, 62), "h", rnd.uniform(30, 60), 60)
    shore.done()
bow, mid_x = -L / 2, EDGE + B / 2 + 1.1
for y_, at in ((bow - 6, bow + 2.2), (bow + 12, bow + 5.0), (L / 2 + 4, L / 2 - 2)):           # from a bollard to the rail
    p, e = Vector((EDGE - 0.7, first + y_, 0.5)), Vector((mid_x - half_at(at) - 0.05, first + at, SEA + deck_at(at) - 0.2)); prev = p
    for j in range(1, 13):
        c_ = p.lerp(e, j / 12); c_.z -= 0.7 * math.sin(math.pi * j / 12); capsule(0.045, prev, c_, rope); prev = c_
boll = [cyl(0.2, 0.55, (0, 0, 0.42), iron, r2=0.16, verts=24), cyl(0.27, 0.14, (0, 0, 0.74), iron, r2=0.22, verts=24, bevel=0.03)]
for k in range(16): copy(boll, (EDGE - 0.7, -14 + k * 9.0, 0))
hide(boll)


# ---------------------------------------------------------------- cranes, cargo, lamps
def crane():
    b = Build("crane", {"wood": timber, "iron": iron, "rust": rust, "pale": pale_wood, "rope": rope})
    b.box((0, 0, 0.5), (2.6, 2.6, 0.5), "iron"); b.box((0, 0, 2.3), (2.2, 2.6, 2.6), "wood"); b.roof(-1.25, 1.25, -1.45, 1.45, 3.6, 0.8, "rust", 1.24, 0)
    for s in (-1, 1):
        for y_ in (-1, 1): b.box((s * 1.25, y_, 0.35), (0.2, 0.7, 0.7), "iron")
    tip = Vector((8.2, 0, 12.6)); b.box((8.2, 0, 5.3), (1.3, 1.3, 1.1), "pale")                                             # a crate on the hook
    for s in (-1, 1): b.box((8.2 + s * 0.3, 0, 5.3), (0.06, 1.34, 1.14), "rope")
    out = [b.done(0.02)]
    for s in (-0.6, 0.6): out.append(line((0.9, s, 2.0), tip + Vector((0, s * 0.2, 0)), 0.11, rust))
    for k in range(1, 9):
        t_ = k / 9; p = Vector((0.9, 0, 2.0)).lerp(tip, t_); g_ = 0.6 * (1 - t_ * 0.8); out.append(line(p + Vector((0, -g_, 0)), p + Vector((0.5, g_, 0.75)), 0.045, rust))
    return out + [line((-0.8, 0, 4.2), tip, 0.035, iron), line(tip, tip - Vector((0, 0, 6.8)), 0.03, iron)]


cr = crane()
for y_, r in ((34 + variant * 5 % 11, 0.0), (58 + variant * 7 % 9, 0.12), (84, -0.1)): copy(cr, (1.2, y_, 0), r)
hide(cr)
cargo = Build("cargo", {"pale": pale_wood, "wood": timber, "dark": dark_wood})


def crate(x, y_, z, s, r, m):
    cargo.box((x, y_, z + s / 2), (s, s, s), m, r)
    for dz in (0.06, s - 0.06): cargo.box((x, y_, z + dz), (s + 0.05, s + 0.05, 0.1), "dark" if m == "wood" else "wood", r)


for cx, cy in ((-7.2, 3.4 + variant * 3 % 5), (-7.6, 22), (-6.8, 36), (-7.4, 55), (-7.0, 74)):
    for i in range(3):
        for j in range(2):
            s = rnd.uniform(0.95, 1.25); crate(cx + i * 1.4, cy + j * 1.45, 0, s, rnd.uniform(-0.08, 0.08), rnd.choice(["pale", "wood"]))
            if rnd.random() < 0.6: crate(cx + i * 1.4, cy + j * 1.45, s, rnd.uniform(0.75, 0.95), rnd.uniform(-0.2, 0.2), rnd.choice(["pale", "wood"]))
cargo.done(0.015)
brl, cart, wag = barrel(timber, iron), wagon(timber, dark_wood), wagon(timber, dark_wood, canvas)
for cx, cy in ((-2.9, 2.2), (-3.2, 27), (-2.6, 47)):
    if crowd == "troops": break                                                             # the column needs the way clear
    for i in range(3):
        for j in range(3):
            if rnd.random() < 0.85: copy(brl, (cx + i * 0.78 + (j % 2) * 0.3, cy + j * 0.74, 0), rnd.random() * 6)
if crowd != "troops": copy(cart, (-3.6, 13.5, 0), 0.15); copy(wag, (-4.2, 33, 0), math.pi)
hide(brl + cart + wag)
post = [cyl(0.06, 4.0, (0, 0, 2.0), iron, r2=0.045, verts=16), cyl(0.16, 0.5, (0, 0, 0.25), iron, r2=0.08, verts=16),
        cyl(0.11, 0.42, (0, 0, 4.2), glow("gas", srgb("#ffc47a"), 16.0) if night else mat("glass", srgb("#b9b6a8"), 0.2), r2=0.18, verts=6), cyl(0.22, 0.16, (0, 0, 4.48), iron, r2=0.04, verts=6)]
for k in range(8):
    copy(post, (2.2, 6.0 + k * 16, 0))
    if night and k < 5: lamp_light((1.75, 5.8 + k * 16, 4.0), 900)   # beside the lantern: its glass would shade a light inside
    if night and k < 4: lamp_light((SHED + 1.6, 3 + k * 17, 4.6), 520)
hide(post)
# The gangway from the quay up to the deck
gy, dz = first + (2 if kind == "steam" else -3), SEA + (4.6 if kind == "steam" else 4.5)
gw, ln, ang = Build("gangway", {"wood": timber, "dark": dark_wood}), math.hypot(4.6, dz), math.atan2(dz, 4.6)
gw.box((EDGE - 0.2, gy, dz / 2 + 0.12), (1.3, ln, 0.1), "wood", -math.pi / 2, ang)
for s in (-1, 1): gw.box((EDGE - 0.2, gy + s * 0.62, dz / 2 + 1.0), (0.06, ln, 0.06), "dark", -math.pi / 2, ang)
gw.done(0.01)

# ---------------------------------------------------------------- people
P, H = People(9 + variant), math.pi / 2
if crowd in ("few", "crowd"):
    for x, y_, k_, f_ in ((-1.2, 9.5, "docker", -0.5), (0.9, 12.8, "docker", 2.4), (-4.9, 8.0, "man", H), (-5.6, 8.8, "man", -H * 0.8), (-2.0, 20.5, "docker", 2.8), (1.6, 23.5, "docker", 0.2), (-5.0, 26, "man", 0.4),
                          (0.4, 30, "walker", 0), (-1.5, 37, "docker", 2.8), (-3.6, 41, "man", H), (1.0, 48, "docker", 0)):
        P.add(k_, x, y_, f_)
if crowd == "crowd":
    for _ in range(150):                                                                     # a loose crowd, thickest by the gangway
        y_, x = gy + P.r.gauss(-6, 9), P.r.uniform(-4.5, 2.6)
        if y_ >= 7.5: P.add(P.r.choice(["man", "man", "woman", "woman", "walker"]), x, y_, math.atan2(gy - y_, EDGE - x) + H)
if crowd == "troops":
    for row in range(22):
        for k in range(3): P.add("soldier", -2.6 + k * 1.15, 6.5 + row * 1.65, math.pi, 0, 0.03)
    for x, y_, k_ in ((-5.4, 9, "man"), (-5.0, 10, "woman"), (-5.6, 16, "man"), (-5.2, 24, "woman"), (-5.5, 25, "man")): P.add(k_, x, y_, H)

# ---------------------------------------------------------------- light and camera
if night: sky(scene, srgb("#2b3742"), srgb("#0a1017"), 0.6); sun((-0.5, 0.4, -0.7), 0.7, (0.62, 0.74, 1.0), 3)
elif jungle: sky(scene, srgb("#cdd7d6"), srgb("#336aa2"), 1.0); sun((-0.55, 0.5, -0.62), 6.2, (1.0, 0.88, 0.7), 1.5)
else: sky(scene, srgb("#c8bca4"), srgb("#737c81"), 0.85); sun((-0.55, 0.5, -0.55), 5.6, (1.0, 0.84, 0.64), 2.0)
tall = 5.2 if kind == "steam" else 7.2
path = ([Vector((-2.6, -15.0, 5.4)), Vector((4.4, 20, tall))], [Vector((-0.6, -8.5, 4.2)), Vector((5.0, 22, tall - 0.6))])
# Camera views: (from, to) as (camera, aim) pairs, the lens, the f-stop. "wide" is the set's first and default view; the
# planner picks the others so that a long film does not show one framing twice (tools/render3d/clips.mjs lists them).
VIEWS = {
    "wide": (path, 38, 8),
    "high": (([Vector((-8.5, -9, 19)), Vector((6, 38, 1))], [Vector((-6.5, -3, 16.5)), Vector((6.5, 40, 1))]), 42, 8),                      # from a warehouse roof
    "water": (([Vector((20.5, -9, -1.2)), Vector((9.5, 26, 5.5))], [Vector((17.0, -3, -1.1)), Vector((10, 27, 6.5))]), 42, 8),              # on the water, the bow above us
    "cargo": (([Vector((-4.7, -1.2, 1.15)), Vector((4.5, 24, 3.4))], [Vector((-4.1, 0.9, 1.05)), Vector((4.8, 25, 3.4))]), 42, 4.0),       # low, between the crates
    "across": (([Vector((86, 2, 3.2)), Vector((4, 48, 6))], [Vector((74, 14, 3.0)), Vector((4, 52, 6))]), 30, 8),                          # from the far side of the basin
    "gangway": (([Vector((-5.2, gy - 15, 2.0)), Vector((6.5, gy + 2, 3.2))], [Vector((-3.6, gy - 11, 1.9)), Vector((6.8, gy + 2, 3.4))]), 38, 8),   # at the foot of the gangway
}
path, lens, stop = VIEWS.get(spec.get("view"), VIEWS["wide"])
cam, frames = camera_move(scene, path, lens, a.seconds, a.fps, fstop=stop)
if night: cine = cinematic(scene, spec, fog=srgb("#1c2730"), near=20, far=260, density=0.8, bloom=0.5, threshold=1.4, saturation=0.85, lift=(0.0, 0.001, 0.003), gain=(1.03, 1.0, 0.96))
elif jungle: cine = cinematic(scene, spec, fog=srgb("#b2bec2"), near=60, far=2600, density=0.55, bloom=0.2, threshold=1.6, saturation=0.9)
else: cine = cinematic(scene, spec, fog=srgb("#8e8879"), near=24, far=330, density=0.86, bloom=0.2, threshold=1.6, saturation=0.72)
render(scene, a, frames, exposure=(0.75 if night else -0.1) if cine else (0.9 if night else 0.1), raytracing=True)
