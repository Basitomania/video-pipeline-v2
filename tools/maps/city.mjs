#!/usr/bin/env node
// OpenStreetMap street plans for 3D city shots (remotion/src/shots/City.tsx). A scene with
// visual "city" and a `city` spec ({ lon, lat, radius?, ... }) needs the buildings, coastline, parks and
// streets around its focus point. Raw Overpass exports are kept with the film that asked for them, in
// projects/<p>/streets/ (listed in index.json with the area each covers), because their names and places say what
// a film is about; plan.mjs turns them into a compact city file per shot with buildCity(). tools/maps/osm/ holds
// the one that comes with the engine, which any film may use.
//
// A 3D town ("visual": "scene3d", set "town") says where it is the same way, and is fetched the same way.
//
//   node tools/maps/city.mjs --project projects/<p>            list each city shot and whether its area is here
//   node tools/maps/city.mjs --project projects/<p> --fetch    download the missing areas (ask the user first:
//                                                              downloads need OK per batch)
//
// Data: © OpenStreetMap contributors (ODbL). The shot shows that credit.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const OSM_DIR = path.join(here, "osm");
export const CITY_CREDIT = "Buildings: © OpenStreetMap contributors";
export const CITY_RADIUS = 1200; // metres around the focus point a shot needs
// Where a film keeps its street plans. A Short (projects/<film>/shorts/<short>) shares its film's.
export const streetsDir = (project) => path.join(path.basename(path.dirname(project)) === "shorts" ? path.resolve(project, "../..") : project, "streets");
// The public Overpass servers, tried in turn (the main one is sometimes unreachable).
const SERVERS = ["https://overpass-api.de/api/interpreter", "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter"];

const KY = 110540;
const kxAt = (lat) => 111320 * Math.cos((lat * Math.PI) / 180);
// [south, west, north, east] around a point.
export function areaFor(spec) {
  const r = spec.radius ?? CITY_RADIUS, dlat = r / KY, dlon = r / kxAt(spec.lat);
  return [spec.lat - dlat, spec.lon - dlon, spec.lat + dlat, spec.lon + dlon].map((v) => +v.toFixed(5));
}
const readIndex = (dir) => { const f = path.join(dir, "index.json"); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : []; };
// The cached export that covers a shot's area, if any: the film's own first, then the engine's.
export function findOsm(spec, project) {
  const [s, w, n, e] = areaFor(spec);
  for (const dir of [...(project ? [streetsDir(project)] : []), OSM_DIR]) {
    const hit = readIndex(dir).find((x) => x.bbox[0] <= s && x.bbox[1] <= w && x.bbox[2] >= n && x.bbox[3] >= e && fs.existsSync(path.join(dir, x.file)));
    if (hit) return path.join(dir, hit.file);
  }
  return null;
}

const COAST = 0.03; // degrees, about 3 km
const query = ([s, w, n, e]) => {
  const b = `${s},${w},${n},${e}`, ds = Math.max(COAST, (n - s) / 2), dw = Math.max(COAST, (e - w) / 2);
  const wide = `${s - ds},${w - dw},${n + ds},${e + dw}`; // coastline from further out, so it can be closed: a bay whose mouth is left out is drawn as land
  return `[out:json][timeout:120];
(
  way["building"](${b}); relation["building"](${b});
  way["natural"="coastline"](${wide});
  way["leisure"~"park|garden"](${b}); way["landuse"~"grass|forest"](${b}); way["natural"="wood"](${b});
  way["highway"~"primary|secondary|tertiary|residential|unclassified|pedestrian|living_street"](${b});
);
out body geom;`;
};

export async function fetchOsm(spec, name, project) {
  const bbox = areaFor(spec), dir = streetsDir(project);
  for (const url of SERVERS) {
    try {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", "User-Agent": "video-pipeline/1.0" },
        body: "data=" + encodeURIComponent(query(bbox)), signal: AbortSignal.timeout(180000) });
      const text = await res.text();
      const json = JSON.parse(text); // an error page is HTML, and fails here
      if (!Array.isArray(json.elements)) throw new Error("no elements");
      fs.mkdirSync(dir, { recursive: true });
      const file = `${name}.json`;
      fs.writeFileSync(path.join(dir, file), text);
      fs.writeFileSync(path.join(dir, "index.json"), JSON.stringify([...readIndex(dir).filter((x) => x.file !== file), { file, bbox, fetched: new Date().toISOString().slice(0, 10), server: url }], null, 1));
      return { file, mb: text.length / 1e6, server: url };
    } catch (err) {
      console.warn(`  ${new URL(url).host}: ${err.message.slice(0, 80)}`);
    }
  }
  throw new Error("every Overpass server failed");
}

// A compact city file: local metres around the focus point, x east and y north (the renderer turns y into -z).
export function buildCity(osmFile, spec) {
  const lon0 = spec.lon, lat0 = spec.lat, radius = (spec.radius ?? CITY_RADIUS) * 1.6;
  const kx = kxAt(lat0);
  const P = (g) => [Math.round((g.lon - lon0) * kx * 10) / 10, Math.round((g.lat - lat0) * KY * 10) / 10];
  const near = (r) => r.some(([x, y]) => Math.hypot(x, y) < radius);
  const area = (r) => r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0) / 2;
  const ring = (geom) => { const r = geom.map(P); if (r.length > 1 && r[0][0] === r.at(-1)[0] && r[0][1] === r.at(-1)[1]) r.pop(); return r; };
  const ccw = (r) => (area(r) < 0 ? r.slice().reverse() : r);
  const cw = (r) => (area(r) > 0 ? r.slice().reverse() : r);
  const els = JSON.parse(fs.readFileSync(osmFile, "utf8")).elements;

  // Buildings: closed ways, and multipolygon relations (closed outer rings, inner rings as courtyards).
  const height = (t) => {
    const lv = parseFloat(t["building:levels"]), h = parseFloat(t.height);
    return { l: Number.isFinite(lv) ? lv : null, h: Number.isFinite(h) ? h : Number.isFinite(lv) ? lv * 3.4 + 1 : null };
  };
  const buildings = [];
  for (const e of els) {
    const t = e.tags ?? {};
    if (!t.building || t.building === "no") continue;
    const hl = height(t);
    if (e.type === "way" && e.geometry?.length > 3) {
      const r = ring(e.geometry);
      if (r.length >= 3 && near(r) && Math.abs(area(r)) > 6) buildings.push({ ...hl, o: ccw(r) });
    } else if (e.type === "relation") {
      const closed = (m) => m.geometry?.length > 3 && m.geometry[0].lat === m.geometry.at(-1).lat && m.geometry[0].lon === m.geometry.at(-1).lon;
      const outers = (e.members ?? []).filter((m) => m.role === "outer" && closed(m)).map((m) => ccw(ring(m.geometry)));
      const inners = (e.members ?? []).filter((m) => m.role === "inner" && closed(m)).map((m) => cw(ring(m.geometry)));
      outers.forEach((o, i) => { if (near(o)) buildings.push({ ...hl, o, ...(i === 0 && inners.length ? { i: inners } : {}) }); });
    }
  }

  // Coastline: ways joined end to end by node id, then the chains joined nearest-first into one line. Land is
  // on the left of a coastline's direction, so the line is closed by stepping far out to its left.
  const islands = [];
  let chains = [];
  for (const w of els.filter((e) => e.type === "way" && e.tags?.natural === "coastline")) {
    if (w.nodes[0] === w.nodes.at(-1)) { islands.push(ccw(ring(w.geometry))); continue; }
    chains.push({ a: w.nodes[0], b: w.nodes.at(-1), pts: w.geometry.map(P) });
  }
  for (let merged = true; merged;) {
    merged = false;
    for (const c of chains) {
      const n = chains.find((d) => d !== c && d.a === c.b);
      if (n) { c.pts.push(...n.pts.slice(1)); c.b = n.b; chains = chains.filter((d) => d !== n); merged = true; break; }
    }
  }
  let land = [];
  if (chains.length) {
    // Start from the chain whose start is furthest from any other chain's end, then hop to the nearest start.
    const gap = (c) => Math.min(Infinity, ...chains.filter((o) => o !== c).map((o) => Math.hypot(o.pts.at(-1)[0] - c.pts[0][0], o.pts.at(-1)[1] - c.pts[0][1])));
    const first = chains.reduce((best, c) => (gap(c) > gap(best) ? c : best), chains[0]);
    const line = [...first.pts];
    const left = chains.filter((c) => c !== first);
    while (left.length) {
      const e = line.at(-1);
      left.sort((p, q) => Math.hypot(p.pts[0][0] - e[0], p.pts[0][1] - e[1]) - Math.hypot(q.pts[0][0] - e[0], q.pts[0][1] - e[1]));
      line.push(...left.shift().pts);
    }
    const [sx, sy] = line[0], [ex, ey] = line.at(-1);
    const dx = ex - sx, dy = ey - sy, L = Math.hypot(dx, dy) || 1, far = 40000;
    const nx = (-dy / L) * far, ny = (dx / L) * far;
    land = ccw([...line, [ex + nx, ey + ny], [sx + nx, sy + ny]]);
  } else {
    // No coast in the area: all land.
    land = [[-40000, -40000], [40000, -40000], [40000, 40000], [-40000, 40000]];
  }

  // Parks and green areas; street centrelines with a width by class. Bridges and viaducts are left out:
  // they would float over the sea on a flat ground plane (and are usually modern).
  const greens = els.filter((e) => e.type === "way" && e.geometry?.length > 3 && !e.tags?.building &&
    (/park|garden/.test(e.tags?.leisure ?? "") || /grass|forest/.test(e.tags?.landuse ?? "") || e.tags?.natural === "wood"))
    .map((e) => ({ name: e.tags.name ?? null, ring: ccw(ring(e.geometry)) })).filter((g) => near(g.ring) && Math.abs(area(g.ring)) > 20);
  const WIDTH = { primary: 14, secondary: 11, tertiary: 9, residential: 7, unclassified: 7, living_street: 6, pedestrian: 6 };
  const roads = els.filter((e) => e.type === "way" && e.tags?.highway in WIDTH && !e.tags.bridge && e.geometry?.length > 1)
    .map((e) => ({ w: WIDTH[e.tags.highway], pts: e.geometry.map(P) })).filter((r) => near(r.pts));

  return { center: [lon0, lat0], credit: CITY_CREDIT, buildings, land, islands, greens, roads };
}

// Two kinds of picture stand on a street plan: a city shot, and a town built in Blender (tools/render3d/town.py), which looks further
// out and so is fetched wide. [{ id, city, osm }]: where each is, and its plan if that is here.
const placed = (x) => Number.isFinite(x?.lon) && Number.isFinite(x?.lat);
const wide = (x) => ({ lon: x.lon, lat: x.lat, radius: Math.max(x.radius ?? CITY_RADIUS, CITY_RADIUS) });
export const planFor = (scene3d, project) => (scene3d?.set === "town" && placed(scene3d) ? findOsm(wide(scene3d), project) ?? findOsm(scene3d, project) ?? undefined : undefined);
export const streetShots = (scenes, project) => scenes.flatMap((s) => (s.visual === "city" && s.city ? [{ id: s.id, city: s.city, osm: findOsm(s.city, project) }]
  : s.visual === "scene3d" && s.scene3d?.set === "town" && placed(s.scene3d) ? [{ id: s.id, city: { ...wide(s.scene3d), label: s.scene3d.place ?? "" }, osm: planFor(s.scene3d, project) ?? null }] : []));
export const missingCities = (scenes, project) => streetShots(scenes, project).filter((s) => !s.osm);
// Is a street plan on screen in this clip of the timeline? Then its makers are credited.
export const onStreets = (c) => !!c.city || c.scene3d?.set === "town";

// ---------------------------------------------------------------- CLI
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const pi = args.indexOf("--project");
  if (pi < 0) { console.error("usage: city.mjs --project projects/<p> [--fetch]"); process.exit(1); }
  const project = path.resolve(args[pi + 1]);
  const scenes = JSON.parse(fs.readFileSync(path.join(project, "scenes.json"), "utf8")).scenes, shots = streetShots(scenes, project);
  if (!shots.length) { console.log("No city shots (visual \"city\" with a city spec, or a 3D town with its lon and lat)."); process.exit(0); }
  const missing = [];
  for (const s of shots) {
    const have = s.osm;
    console.log(`${s.id}: ${s.city.lon},${s.city.lat} r=${s.city.radius ?? CITY_RADIUS} m  ${have ? `ok (${path.basename(have)})` : "MISSING"}`);
    if (!have) missing.push(s);
  }
  if (!missing.length) { console.log("All city areas are here."); process.exit(0); }
  if (!args.includes("--fetch")) { console.log(`${missing.length} area(s) missing: about 1-5 MB each from the public Overpass API. If that is fine: node tools/approve.mjs maps --project ${args[pi + 1]}, then run with --fetch.`); process.exit(0); }
  // Only a download is logged. The Studio asks for the list whenever the project changes, the log included: logging that too would never end.
  const { startRun } = await import("../lib/runlog.mjs"), log = startRun(project, "assets", { tool: "city" });
  const { cityKey, requireDownloads } = await import("../lib/approvals.mjs");
  requireDownloads(project, missing.map((s) => ({ key: cityKey(s.city), scene: s.id, title: "streets from OpenStreetMap" })), "maps");
  for (const s of missing) {
    if (findOsm(s.city, project)) continue; // an earlier fetch in this run covered it
    const r = await fetchOsm(s.city, s.id.toLowerCase(), project);
    console.log(`${s.id}: ${r.file} (${r.mb.toFixed(1)} MB from ${new URL(r.server).host})`);
    log.approval({ step: s.id, file: r.file, kind: "map data", source: new URL(r.server).host, licence: "ODbL (OpenStreetMap)", mb: +r.mb.toFixed(2) });
  }
}
