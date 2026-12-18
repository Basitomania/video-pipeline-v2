#!/usr/bin/env node
// Country shapes for map fills, out of Natural Earth admin-0 countries (public domain, naturalearthdata.com)
// in tools/maps/src/:
//   countries-50m.json  wide views (span over 40 degrees)
//   countries-10m.json  country and city views
// Format: [{ name, long, admin, iso, rings: [ring...] }], a ring being a list of [lon, lat].
// These are TODAY's borders. A period map may fill a country only where a cited fact supports it (plan.mjs drops
// fills on a period map that cite no fact); the script agent is told to fill only states whose borders then
// were about the same as today.
//
// usage: node tools/maps/build-countries.mjs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
for (const [res, step] of [["50m", 0.05], ["10m", 0.008]]) {
  const fc = JSON.parse(fs.readFileSync(path.join(here, "src", `ne_${res}_admin_0_countries.geojson`), "utf8"));
  const out = fc.features.map((f) => {
    const p = f.properties, g = f.geometry, rings = [];
    const polys = g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : [];
    for (const poly of polys) for (const ring of poly) {
      const pts = [];
      for (const [lon, lat] of ring) {
        const last = pts.at(-1);
        if (!last || Math.hypot(lon - last[0], lat - last[1]) >= step) pts.push([+lon.toFixed(3), +lat.toFixed(3)]);
      }
      if (pts.length >= 3) rings.push(pts);
    }
    return { name: p.NAME, long: p.NAME_LONG, admin: p.ADMIN, iso: p.ISO_A3 !== "-99" ? p.ISO_A3 : p.ADM0_A3, rings };
  }).filter((c) => c.rings.length);
  const file = path.join(here, `countries-${res}.json`);
  fs.writeFileSync(file, JSON.stringify(out));
  console.log(`${path.basename(file)}: ${out.length} countries, ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
}
