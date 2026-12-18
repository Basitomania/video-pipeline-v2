#!/usr/bin/env node
// Build the world outlines that map shots draw from, out of Natural Earth (public domain,
// naturalearthdata.com) GeoJSON in tools/maps/src/:
//   world-50m.json  continent and region views (span over 40 degrees)
//   world-10m.json  country and city views (detailed coasts and borders)
// Format: { land: [ring...], lakes: [ring...], lake_years: [year per lake ring], borders: [line...] },
// rings and lines being lists of [lon, lat]. A lake's year is when a reservoir was made (0 for natural
// lakes, 1950 for reservoirs Natural Earth does not date), so period maps can leave it out.
// Borders are modern: period maps hide them and draw only sourced lines.
//
// usage: node tools/maps/build-world.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (f) => JSON.parse(fs.readFileSync(path.join(here, "src", `${f}.geojson`), "utf8"));

// Every ring or line of a feature collection, thinned to points at least `step` degrees apart.
function lines(fc, step, keep = () => true, tag = null) {
  const out = [];
  let current = null;
  const add = (coords) => {
    const pts = [];
    for (const [lon, lat] of coords) {
      const last = pts.at(-1);
      if (!last || Math.hypot(lon - last[0], lat - last[1]) >= step) pts.push([+lon.toFixed(3), +lat.toFixed(3)]);
    }
    if (pts.length >= 2) { out.push(pts); if (tag) tag.push(current); }
  };
  for (const f of fc.features) {
    if (!keep(f.properties ?? {})) continue;
    const p = f.properties ?? {};
    current = p.featurecla === "Reservoir" ? (p.year > 0 ? p.year : 1950) : 0;
    const g = f.geometry;
    if (!g) continue;
    if (g.type === "Polygon") g.coordinates.forEach(add);
    else if (g.type === "MultiPolygon") g.coordinates.forEach((p) => p.forEach(add));
    else if (g.type === "LineString") add(g.coordinates);
    else if (g.type === "MultiLineString") g.coordinates.forEach(add);
  }
  return out;
}

const lakes10 = src("ne_10m_lakes");
const years50 = [], years10 = [];
const builds = {
  "world-50m.json": {
    land: lines(src("ne_50m_land"), 0.05),
    lakes: lines(lakes10, 0.05, (p) => (p.scalerank ?? 9) <= 2, years50),
    lake_years: years50,
    borders: lines(src("ne_50m_admin_0_boundary_lines_land"), 0.05),
  },
  "world-10m.json": {
    land: lines(src("ne_10m_land"), 0.008),
    lakes: lines(lakes10, 0.008, (p) => (p.scalerank ?? 9) <= 6, years10),
    lake_years: years10,
    borders: lines(src("ne_10m_admin_0_boundary_lines_land"), 0.008),
  },
};
for (const [name, w] of Object.entries(builds)) {
  const file = path.join(here, name);
  fs.writeFileSync(file, JSON.stringify({ source: "Natural Earth (public domain)", ...w }));
  const n = (a) => a.reduce((k, r) => k + r.length, 0);
  console.log(`${name}: land ${n(w.land)} pts, lakes ${n(w.lakes)} pts, borders ${n(w.borders)} pts, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
}
