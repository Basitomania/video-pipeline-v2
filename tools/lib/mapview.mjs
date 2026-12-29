// A map about a country's claim to a place shows both: the whole country, and the place. The planner names the country ("whole"), and
// the view is widened here, by the country's real outline, since a planner guesses a span. It is only ever widened, and only while a
// chapter is planned: what is saved is an ordinary centre and span, so nothing changes in a film that is there.
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../.."), WIDE = 16 / 9;
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[^a-z0-9]+/g, " ").trim();
let shapes = null;
const countries = () => (shapes ??= JSON.parse(fs.readFileSync(path.join(ROOT, "tools", "maps", "countries-50m.json"), "utf8")));
const wrap = (lon, about) => about + ((((lon - about + 180) % 360) + 360) % 360) - 180;
const area = (r) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2);
const NEAR = 3;   // degrees of sea between a country's islands
// The box around a country, [west, south, east, north]: its mainland and the large islands near it, and not what lies an ocean away.
export function boxOf(name) {
  const c = countries().find((x) => [x.name, x.long, x.admin, x.iso].some((v) => norm(v) === norm(name))); if (!c) return null;
  const rings = c.rings.map((r) => ({ r, a: area(r) })).sort((a, b) => b.a - a.a), about = rings[0].r[0][0], join = (a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  const box = (r) => r.map((p) => [wrap(p[0], about), p[1], wrap(p[0], about), p[1]]).reduce(join); let all = box(rings[0].r), left = rings.slice(1).filter((x) => x.a >= rings[0].a * 0.02).map((x) => box(x.r));
  const close = (b) => Math.max(b[0] - all[2], all[0] - b[2], b[1] - all[3], all[1] - b[3]) <= NEAR;
  for (let b; (b = left.find(close)); left = left.filter((x) => x !== b)) all = join(all, b);   // one island leads to the next
  return all;
}
const EDGE = 1.12;   // room around it, so that a border does not lie on the edge of the picture
// How many degrees across a view has to be to hold a box: as the drawing code counts it (fitSpan in tools/assemble/plan.mjs).
const across = ([w, s, e, n]) => Math.max(e - w, ((n - s) * WIDE) / Math.cos((Math.max(-60, Math.min(60, (s + n) / 2)) * Math.PI) / 180) * 1.15) * EDGE;
// { map, why }: the map with the whole country and its places in view, and `why` where that cannot be.
export function wholeView(map) {
  const { whole, ...rest } = map; if (!whole?.trim()) return { map: rest };
  const box = boxOf(whole); if (!box) return { map: rest, why: `no country called "${whole}"` };
  const mid = (box[0] + box[2]) / 2, all = (map.places ?? []).reduce((b, p) => { const x = wrap(p.lon, mid); return [Math.min(b[0], x), Math.min(b[1], p.lat), Math.max(b[2], x), Math.max(b[3], p.lat)]; }, box), span = across(all);
  if (span > 200) return { map: rest, why: `${whole} and its places do not fit in one view` };
  const lon0 = wrap(map.center[0], mid), half = map.span / 2 / EDGE, high = (half / WIDE) * Math.cos((Math.max(-60, Math.min(60, map.center[1])) * Math.PI) / 180) / 1.15;
  if (lon0 - half <= all[0] && lon0 + half >= all[2] && map.center[1] - high <= all[1] && map.center[1] + high >= all[3]) return { map: rest };   // it does already
  return { map: { ...rest, center: [+wrap((all[0] + all[2]) / 2, 0).toFixed(3), +((all[1] + all[3]) / 2).toFixed(3)], span: +Math.max(span, map.span).toFixed(1) } };
}
