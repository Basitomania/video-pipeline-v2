#!/usr/bin/env node
// Elevation tiles for 3D map shots: AWS Open Data "Terrain Tiles" (Terrarium PNG, Web Mercator).
// Stored as tools/maps/terrain/z<z>/<x>_<y>.png. A map shot uses 3D terrain only when every tile
// it needs is already here; otherwise plan.mjs falls back to the flat map.
//
//   node tools/maps/terrain.mjs --project projects/<p>            list the tiles each map shot needs, and what's missing
//   node tools/maps/terrain.mjs --project projects/<p> --fetch    download the missing ones, once approved (node tools/approve.mjs maps --project projects/<p>)
//
// Credit on screen: "Elevation: Mapzen / AWS Terrain Tiles (SRTM, GMTED, ETOPO1)".
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const TERRAIN_DIR = path.join(here, "terrain");
export const TERRAIN_CREDIT = "Elevation: Mapzen / AWS Terrain Tiles (SRTM, GMTED, ETOPO1)";
const URL = (z, x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${x}/${y}.png`;

// Above this span (longitude degrees across the frame) a shot stays flat: relief is invisible at
// continental scale and the tile count climbs.
export const MAX_TERRAIN_SPAN = 40;

const lonToX = (lon, z) => ((lon + 180) / 360) * 2 ** z;
const latToY = (lat, z) => {
  const r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z;
};

// Zoom: about 700 source pixels across the settled frame (the push-in starts 1.35x wider; the
// relief is shaded smoothly, so this is plenty). Extent: the frame plus what the oblique camera
// sees beyond it, more to the north (the camera looks north) than to the south.
export function terrainTiles(center, span) {
  const [lon0, lat0] = center;
  const z = Math.max(3, Math.min(10, Math.round(Math.log2((700 * 360) / (256 * span)))));
  const cx = lonToX(lon0, z), cy = latToY(lat0, z);
  const unit = (span / 360) * 2 ** z; // one frame width, in tiles
  const x0 = Math.floor(cx - unit * 0.8), x1 = Math.floor(cx + unit * 0.8);
  const y0 = Math.max(0, Math.floor(cy - unit * 0.75)), y1 = Math.min(2 ** z - 1, Math.floor(cy + unit * 0.5));
  const tiles = [];
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
    const xx = ((x % 2 ** z) + 2 ** z) % 2 ** z; // wrap across the antimeridian
    const file = path.join(TERRAIN_DIR, `z${z}`, `${xx}_${y}.png`);
    tiles.push({ z, x: xx, y, col: x - x0, row: y - y0, file, exists: fs.existsSync(file) });
  }
  return { z, x0, y0, nx: x1 - x0 + 1, ny: y1 - y0 + 1, tiles };
}

async function fetchTile(t) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const r = await fetch(URL(t.z, t.x, t.y));
    if (r.ok) { fs.mkdirSync(path.dirname(t.file), { recursive: true }); fs.writeFileSync(t.file, Buffer.from(await r.arrayBuffer())); return true; }
    await new Promise((ok) => setTimeout(ok, 1000 * (attempt + 1)));
  }
  return false;
}

// The elevation tiles a film's maps need and this Mac does not have.
export async function missingTiles(scenes) {
  const { fitSpan } = await import("../assemble/plan.mjs"), out = new Map();
  for (const sc of scenes) {
    if (sc.visual !== "map" || !sc.map || fitSpan(sc.map) > MAX_TERRAIN_SPAN) continue;
    if (!sc.map.dive && !sc.map.moment) for (const q of terrainTiles(sc.map.center, fitSpan(sc.map)).tiles) if (!q.exists) out.set(q.file, q);
  }
  return [...out.values()];
}

// In a function, not awaited here: plan.mjs imports this file, so waiting for it at the top level would never end.
async function main() {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
    return acc;
  }, []));
  if (!args.project) { console.error("usage: terrain.mjs --project projects/<p> [--fetch]"); process.exit(1); }
  const { fitSpan } = await import("../assemble/plan.mjs");
  const scenes = JSON.parse(fs.readFileSync(path.join(path.resolve(args.project), "scenes.json"), "utf8")).scenes;
  const missing = new Map();
  for (const sc of scenes) {
    if (sc.visual !== "map" || !sc.map) continue;
    if (sc.map.dive || sc.map.moment) { console.log(`  ${sc.id}: ${sc.map.moment ? "the one map" : "a dive"}, stays flat`); continue; }
    const span = fitSpan(sc.map);
    if (span > MAX_TERRAIN_SPAN) { console.log(`  ${sc.id}: span ${span.toFixed(1)} > ${MAX_TERRAIN_SPAN}, stays flat`); continue; }
    const t = terrainTiles(sc.map.center, span);
    const need = t.tiles.filter((q) => !q.exists);
    need.forEach((q) => missing.set(q.file, q));
    console.log(`  ${sc.id}: z${t.z}, ${t.tiles.length} tiles, ${need.length} missing`);
  }
  console.log(`${missing.size} tiles missing (~${(missing.size * 0.12).toFixed(1)} MB)`);
  if (args.fetch && missing.size) {
    const { requireDownloads, tileKey } = await import("../lib/approvals.mjs");
    try { requireDownloads(path.resolve(args.project), [...missing.values()].map((t) => ({ key: tileKey(t), title: `elevation tile ${t.z}/${t.x}/${t.y}` })), "maps"); } catch (e) { console.error(e.message); process.exit(3); }
    let ok = 0;
    const list = [...missing.values()];
    for (let i = 0; i < list.length; i += 6) ok += (await Promise.all(list.slice(i, i + 6).map(fetchTile))).filter(Boolean).length;
    console.log(`fetched ${ok}/${list.length}`);
  } else if (missing.size) console.log(`If that is fine: node tools/approve.mjs maps --project ${args.project}, then run again with --fetch.`);
}
if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
