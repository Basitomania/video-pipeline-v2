// One map that carries through a film: it comes back at each dated moment when land changes hands, picks up where the camera last
// stood, and the land takes its new holder's colour (lib/sides.mjs) as the narrator says so. A date strip shows how far we are.
//
//   outline.json  "moments": [{ "id": "M1", "date": "3 November 1903", "event": "Panama declares independence", "chapter": "C2",
//                   "center": [-78.9, 8.9], "span": 9, "places": [{ "name", "lon", "lat" }], "fact_ids": ["F17"],
//                   "holds": [{ "land": ["Panama"], "side": "Panama" }] }, ...]
//   film.json     "moments": the same list, yours instead of the outline's; [] turns it off. By hand a hold can also be a
//                   { "name": "CANAL ZONE", "strip": { points, miles } } or { "name", "area": [{ lon, lat }, ...] } in place of "land"
//   scenes.json   a map's "moment": { "id": "M1", "say": "words at which the land changes hands" }
//
// "holds" says who has what from that moment on; whoever had it before is worked out from the moments before, never written down
// twice. "land" is a country by today's name, or one of the places on the map: an island is then coloured whole, a town by its dot.
import fs from "node:fs";
import path from "node:path";
import { PLAIN, sideIn, sidesOf } from "./sides.mjs";

export const MOMENTS = { least: 3, most: 6 };   // fewer is no story of its own, more do not fit on the strip
const J = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {});
const key = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const wrap = (d) => ((d + 540) % 360) - 180, part = (x, a, b) => Math.max(a, Math.min(b, x));

// ---------------------------------------------------------------- dates
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
export function dateOf(text) {
  const y = String(text ?? "").match(/\b(1\d{3}|20\d{2})\b/); if (!y) return null;
  const m = MONTHS.findIndex((x) => new RegExp(`\\b${x.slice(0, 3)}(${x.slice(3)})?\\b`, "i").test(text)), d = m < 0 ? null : String(text).replace(y[0], "").match(/\b(\d{1,2})\b/);
  return { y: +y[0], m: m + 1, d: d ? +d[1] : 0 };
}
const order = ({ y, m, d }) => y * 10000 + m * 100 + d;
// As it stands under the strip: the year, or the whole day where two moments share a year.
export function shortDate(text, all) {
  const d = dateOf(text); if (!d) return String(text).toUpperCase();
  if (all.filter((x) => dateOf(x)?.y === d.y).length < 2 || !d.m) return String(d.y);
  return `${d.d ? `${d.d} ` : ""}${MONTHS[d.m - 1].slice(0, 3).toUpperCase()} ${d.y}`;
}

// ---------------------------------------------------------------- the list, and what is wrong with it
const landsOf = (h) => (h.strip || h.area ? [{ key: key(h.name), name: h.name ?? "", ...(h.strip ? { strip: h.strip } : { area: h.area }) }] : (h.land ?? []).filter((n) => key(n)).map((n) => ({ key: key(n), name: n })));
// Only what can be drawn and rests on a fact: { moments, notes }. `ids`: the facts there are, if that is to be looked at.
export function settle(list, sides, ids = null) {
  const notes = [], out = [], has = ids && new Set(ids), now = {}; if (!list?.length) return { moments: [], notes };
  if (sides.length < 2) return { moments: [], notes: ["The one map needs the sides of the story, or nobody can hold anything"] };
  const drop = (m, why) => { notes.push(`${m.date || m.id || "A moment"} is left off the one map: ${why}`); return false; };
  const dated = list.map((m, i) => ({ ...m, id: m.id || `M${i + 1}`, at: dateOf(m.date) })).filter((m) => m.at || drop(m, "its date has no year")).sort((a, b) => order(a.at) - order(b.at));
  for (const { at: _, ...m } of dated) {
    const fact_ids = (m.fact_ids ?? []).filter((id) => !has || has.has(id)), [lon, lat] = m.center ?? [];
    if (has && !fact_ids.length) { drop(m, "it rests on no fact"); continue; }
    if (!(Math.abs(lon) <= 180 && Math.abs(lat) <= 85 && m.span > 0 && m.span <= 180)) { drop(m, "it does not say where the map looks"); continue; }
    if (out.some((x) => x.id === m.id)) { drop(m, `${m.id} is there twice`); continue; }
    const holds = (m.holds ?? []).flatMap((h) => {
      const side = key(h.side) ? sides.find((s) => key(s.name) === key(h.side)) ?? sideIn(h.side, sides) : null;
      if (key(h.side) && !side) { notes.push(`${m.date}: "${h.side}" is none of the sides, so what it holds is not coloured for it`); return []; }
      return landsOf(h).map((l) => ({ ...l, color: side?.color ?? PLAIN }));
    }).filter((h) => now[h.key] !== h.color);
    if (!holds.length) { drop(m, "no land changes hands"); continue; }
    if (out.length === MOMENTS.most) { drop(m, `there are ${MOMENTS.most} already`); continue; }
    for (const h of holds) now[h.key] = h.color;
    out.push({ ...m, event: String(m.event ?? "").trim(), places: (m.places ?? []).filter((p) => key(p.name) && Math.abs(p.lon) <= 180 && Math.abs(p.lat) <= 85), fact_ids, holds });
  }
  if (out.length < MOMENTS.least) return { moments: [], notes: [...notes, `The one map would come only ${out.length === 1 ? "once" : `${out.length} times`}; it takes ${MOMENTS.least} moments, so ordinary maps are used`] };
  return { moments: out, notes };
}
// The film's own list, with the words of the scenes that show it: those are what is checked on screen, and corrected there.
export const listOf = (project) => J(path.join(project, "film.json")).moments ?? J(path.join(project, "outline.json")).moments ?? [];
export function momentsOf(project, scenes = [], sides = sidesOf(project)) {
  const list = listOf(project), said = Object.fromEntries(scenes.filter((s) => s.visual === "map" && s.map?.moment).map((s) => [s.map.moment.id, s.map.moment]));
  return settle(list, sides).moments.map((m) => ({ ...m, date: dateOf(said[m.id]?.date) ? said[m.id].date : m.date, event: said[m.id]?.event ?? m.event }));
}
// What a scene that shows a moment carries of it, so that everything on screen can be read and checked where it is shown.
export function carried(m, say, sides) {
  const who = (c) => sides.find((s) => s.color === c)?.name ?? "nobody";
  return { id: m.id, say: say ?? "", date: m.date, event: m.event, holds: m.holds.map((h) => `${h.name}: ${who(h.color)}`), fact_ids: m.fact_ids };
}
// A scene as it was planned, with its moment filled in: the view, the year and the words come from the moment, and nothing else is drawn
// that could speak against it. One that asks for a moment there is not stays an ordinary map: { scene, why }.
export function placeMoment(sc, moments, sides, text = "") {
  const want = sc.map?.moment; if (!want) return { scene: sc };
  const m = sc.visual === "map" && moments.find((x) => x.id === want.id), say = ` ${key(text)} `.includes(` ${key(want.say)} `) ? want.say : "";
  if (!m) return { scene: { ...sc, map: { ...sc.map, moment: null } }, why: `there is no moment "${want.id}" for the one map; an ordinary map instead` };
  return { scene: { ...sc, on_screen_text: [], map: { ...sc.map, center: m.center, span: m.span, year: dateOf(m.date).y, label: "", regions: [], fills: [], dive: null, moment: carried(m, say, sides) } } };
}
// Advice for the plan's checks: a moment nobody sees leaves a hole in the strip.
export function momentNotes(project, scenes) {
  const moments = momentsOf(project, scenes), shown = scenes.filter((s) => s.visual === "map" && s.map?.moment), out = []; if (!moments.length) return shown.map((s) => ({ id: s.id, text: "it asks for the one map, and the film has none; an ordinary map is shown" }));
  for (const s of shown) if (!moments.some((m) => m.id === s.map.moment.id)) out.push({ id: s.id, text: `there is no moment ${s.map.moment.id}; an ordinary map is shown` });
  const missing = moments.filter((m) => !shown.some((s) => s.map.moment.id === m.id));
  if (missing.length) out.push({ text: `no map shows ${missing.map((m) => `${m.date} (${m.id})`).join(", ")}, though the strip names ${missing.length === 1 ? "it" : "them"}` });
  return out;
}

// ---------------------------------------------------------------- who has what
// All land the story is about, and its holder after moment k: { key: colour }. k = -1: before it begins, nothing is known.
export const landOf = (moments) => { const out = {}; for (const m of moments) for (const { color, ...l } of m.holds) out[l.key] ??= l; return Object.values(out).sort((a, b) => (a.strip || a.area ? 1 : 0) - (b.strip || b.area ? 1 : 0)); };
export const heldAt = (moments, k) => { const out = {}; moments.slice(0, k + 1).forEach((m) => m.holds.forEach((h) => { out[h.key] = h.color; })); return out; };

// ---------------------------------------------------------------- where the camera looks
// The room between the date strip and the captions, and the line the map is centred on.
export const roomOf = (W, H) => (H > W ? { top: 620, low: 1240, mid: 0.484 } : { top: 262, low: 872, mid: 0.525 });
const cosOf = (lat) => Math.cos((part(lat, -60, 60) * Math.PI) / 180);
export const onScreen = (v, W, H) => { const c = cosOf(v.center[1]), K = W / (v.span * c), mid = roomOf(W, H).mid * H; return (lon, lat) => [W / 2 + wrap(lon - v.center[0]) * c * K, mid - (lat - v.center[1]) * K]; };
// The view of a moment, moved and then widened until every place on it stands in that room.
export function viewOf(m, places, W, H) {
  const { top, low, mid } = roomOf(W, H), [lon0, lat0] = m.center, c = cosOf(lat0), up = mid * H - top - 40, down = low - mid * H - 30, side = 0.38 * W, x = places.map((p) => wrap(p.lon - lon0)), y = places.map((p) => p.lat - lat0);
  if (!places.length) return { center: m.center, span: m.span };
  const [x0, x1, y0, y1] = [Math.min(...x), Math.max(...x), Math.min(...y), Math.max(...y)], span = Math.min(180, Math.max(m.span, ((x1 - x0) * W) / (2 * side), ((y1 - y0) * W) / (c * (up + down))));
  const px = W / span, py = W / (span * c), dx = part(0, x1 - side / px, x0 + side / px), dy = part(0, y1 - up / py, y0 + down / py);   // no further than it takes
  return { center: [+wrap(lon0 + dx).toFixed(4), +(lat0 + dy).toFixed(4)], span: +span.toFixed(4) };
}
// One map that holds both views, for its outlines; and the closer of the two, if the other is so much wider that its lines would be rough.
export function coverOf(views) {
  const wide = views.reduce((a, b) => (b.span > a.span ? b : a)), near = views.reduce((a, b) => (b.span < a.span ? b : a)), c = cosOf(wide.center[1]);
  const span = Math.max(...views.flatMap((v) => [v.span + 2 * Math.abs(wrap(v.center[0] - wide.center[0])), v.span + (2 * Math.abs(v.center[1] - wide.center[1]) * 16) / 9 / c]));
  return { wide: { center: wide.center, span: Math.min(360, span) }, near: span / near.span > 1.6 ? near : null };
}

// ---------------------------------------------------------------- shapes
export const within = ([x, y], rings) => { let yes = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) yes = !yes; return yes; };
const off = ([x, y], rings) => { let best = Infinity; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [ax, ay] = r[j], dx = r[i][0] - ax, dy = r[i][1] - ay, n = dx * dx + dy * dy, u = n ? part(((x - ax) * dx + (y - ay) * dy) / n, 0, 1) : 0; best = Math.min(best, Math.hypot(x - ax - u * dx, y - ay - u * dy)); } return best; };
// The island a place stands on: the outline round it, if that is a small one.
export const islandOf = (land, p, most = 3) => land.find((r) => { if (r.length < 4 || r.length > 5000) return false; const x = r.map((q) => q[0]), y = r.map((q) => q[1]); return Math.max(...x) - Math.min(...x) < most && Math.max(...y) - Math.min(...y) < most && within([p.lon, p.lat], [r]); }) ?? null;
// Whose a place is: its own if it is one of the lands, else that of the land it stands on. A port just off a rough coast is still on it.
export function placeColor(p, lands, held, near) {
  if (held[key(p.name)]) return held[key(p.name)];
  const at = [p.lon, p.lat], mine = lands.filter((l) => held[l.key] && l.rings.length), on = mine.findLast((l) => within(at, l.rings)) ?? mine.map((l) => ({ l, d: off(at, l.rings) })).filter((x) => x.d < near).sort((a, b) => a.d - b.d)[0]?.l;
  return on ? held[on.key] : null;
}

// Where the name of a land goes: inside it, in the part that is in the picture, clear of the towns; close beside it if it is small or
// a strip (`slim`). Else nowhere.
export function labelSpot(rings, name, view, boxes, W, H, slim = false) {
  const P = onScreen(view, W, H), px = rings.map((r) => r.map(([lo, la]) => P(lo, la))), { top, low } = roomOf(W, H), hw = name.length * (H > W ? 18 : 14.5) + 12, hh = H > W ? 28 : 22, all = px.flat(); if (!all.length) return null;
  const free = (x, y) => x - hw > 60 && x + hw < W - 60 && y - hh > top && y + hh < low && !boxes.some((b) => x + hw > b[0] && x - hw < b[2] && y + hh > b[1] && y - hh < b[3]);
  const corners = [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]], spots = [];
  for (let y = top; y <= low; y += 24) for (let x = 60; x <= W - 60; x += 36) if (free(x, y) && within([x, y], px)) spots.push([x, y, corners.filter(([a, b]) => within([x + a * hw, y + b * hh], px)).length]);
  const back = ([x, y]) => { const c = cosOf(view.center[1]), K = W / (view.span * c); return [+(view.center[0] + (x - W / 2) / (c * K)).toFixed(4), +(view.center[1] + (roomOf(W, H).mid * H - y) / K).toFixed(4)]; };
  // The whole of the name, not only its corners: how much of it stands on the land.
  const cover = (x, y, grow = 0) => { let n = 0, all = 0; for (let a = -hw - grow; a <= hw + grow; a += 14) for (const b of [-hh - grow, 0, hh + grow]) { all++; if (within([x + a, y + b], px)) n++; } return n / all; };
  const good = spots.filter((s) => s[2] >= 7);
  if (good.length) { const mx = good.reduce((n, s) => n + s[0], 0) / good.length, my = good.reduce((n, s) => n + s[1], 0) / good.length; const best = good.sort((a, b) => b[2] - a[2] || Math.hypot(a[0] - mx, a[1] - my) - Math.hypot(b[0] - mx, b[1] - my)).slice(0, 200).find(([x, y]) => cover(x, y) > 0.9); if (best) return back(best); }
  const [x0, x1, y0, y1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  if (x1 < 0 || x0 > W || (!slim && (x1 - x0 > W * 0.45 || y1 - y0 > low - top))) return null;
  const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2], beside = [];
  for (let y = top; y <= low; y += 12) for (let x = 60; x <= W - 60; x += 18) if (Math.hypot(x - cx, y - cy) < hw + (x1 - x0 + y1 - y0) / 2 + 80 && free(x, y)) beside.push([x, y, Math.hypot(x - cx, (y - cy) * 1.6)]);
  const spot = beside.sort((a, b) => a[2] - b[2]).find(([x, y]) => cover(x, y, 12) === 0); return spot ? back(spot) : null;
}

// Where the list of whose colour is whose stands: the lower corner with fewer places in it, as { right, box }.
export function keyBox(names, spots, W, H) {
  const tall = H > W, edge = tall ? 64 : 90, low = tall ? H - 680 : H - 250, wide = Math.max(0, ...names.map((n) => n.length)) * (tall ? 21 : 16.5) + (tall ? 84 : 76), high = names.length * (tall ? 55 : 46) + 16;
  const box = (right) => [right ? W - edge - wide : edge, low - high, right ? W - edge : edge + wide, low], crowd = (b) => spots.filter(([x, y]) => x > b[0] - 30 && x < b[2] + 160 && y > b[1] - 30 && y < b[3] + 30).length, right = crowd(box(false)) > crowd(box(true));
  return { right, box: box(right) };
}

// ---------------------------------------------------------------- one visit
// Everything about moment k that does not need the outlines. `prev`: the visit before it in the film ({ k, view }), if any; `seen`:
// this moment has been shown already, so nothing changes any more; `said`: when the narrator says it, in seconds into the shot.
export function visit(moments, k, { prev = null, seen = false, joined = false, seconds, said = null, places, W = 1920, H = 1080 }) {
  const m = moments[k], want = viewOf(m, places, W, H), from = prev?.view ?? null, still = !!from && Math.abs(Math.log(from.span / want.span)) < 0.14 && from.center.every((v, i) => v === want.center[i]);
  const view = still ? { center: want.center, span: from.span * 0.96 } : want;   // it stands there already: it only creeps in a little
  const move = from && !still ? { at: joined ? 0 : 0.25, seconds: +part(seconds * 0.35, 0.8, 2).toFixed(2) } : null, there = move ? move.at + move.seconds : 0;
  const turns = k > 0 && !seen, last = Math.max(0.6, seconds - 1.4), at = turns ? +part(said ?? Math.max(there + 0.4, seconds * 0.45), Math.min(last, Math.max(0.8, there * 0.75)), last).toFixed(4) : null;
  return { view, from, move, there: +there.toFixed(4), at, was: prev && prev.k !== k ? prev.k : null };
}
