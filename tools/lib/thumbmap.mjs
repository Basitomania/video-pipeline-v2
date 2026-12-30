// The thumbnail that shows who and where: a person beside a bright map, with one to three places circled on it.
// Works out where the person stands, so that no word touches the face and the cut edge of the photo is below the frame;
// how far the map is enlarged, so that every circle falls in the free space under the words; and draws that map from the
// elevation tiles already on this Mac. Nothing is downloaded: where a fine tile is missing a coarser one is used, and
// where there is none, the coastline of Natural Earth.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { TERRAIN_DIR } from "../maps/terrain.mjs";
import { caspian } from "../../remotion/src/caspian.ts";

export const FRAME = [1920, 1080], TALL = [1080, 1920], BAND = 20, MAX_PINS = 3;
const [W, H] = FRAME, TOP = 66, EDGE = 74, WORDS_END = 556;   // the words end here; the circles begin below
// Where the circles may lie: under the words, clear of the lower right corner, where YouTube puts the length.
const WIDE = { size: FRAME, edge: EDGE, from: WORDS_END, to: (side) => H - (side === "right" ? 130 : 26), most: 900, ring: [60, 34], foot: H };

const raw = (file, pix) => execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "rawvideo", "-pix_fmt", pix, "-"], { maxBuffer: 1 << 29 });

// The outline of a person lifted off a photo: per row, the first and last column that is theirs (null where there is none).
export function outlineOf(alpha, w, h) {
  const rows = [], foot = new Array(w).fill(-1);
  for (let y = 0; y < h; y++) {
    let a = -1, b = -1;
    for (let x = 0; x < w; x++) if (alpha[y * w + x] > 40) { if (a < 0) a = x; b = x; foot[x] = y; }
    rows.push(a < 0 ? null : [a, b]);
  }
  // Where the lower edge is torn (a table, microphones), the frame ends above the tear; never above the lower fifth.
  const ends = foot.filter((y) => y > h * 0.6).sort((a, b) => a - b), base = ends.length ? Math.max(h * 0.8, ends[Math.floor(ends.length * 0.1)]) : h;
  return { w, h, rows, base: Math.round(Math.min(h, base)) };
}
export function readOutline(file, [w, h]) { return outlineOf(execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "alphaextract", "-f", "rawvideo", "-pix_fmt", "gray", "-"], { maxBuffer: 1 << 29 }), w, h); }

// Where they stand, on the side the words are not, and for each band of 20 pixels how much of the width is left for the words.
export function standAt(o, side) {
  const seen = o.rows.slice(0, o.base).filter(Boolean), x0 = Math.min(...seen.map((r) => r[0])), x1 = Math.max(...seen.map((r) => r[1]));
  const k = Math.min((H - TOP) / o.base, 1300 / (x1 - x0 + 1)), top = H - o.base * k, left = side === "left" ? W + 10 - x1 * k : -10 - x0 * k;
  const free = Array.from({ length: Math.ceil(H / BAND) }, (_, i) => {
    let room = W;
    for (let y = i * BAND; y < (i + 1) * BAND; y += 2) { const r = o.rows[Math.round((y - top) / k)]; if (r) room = Math.min(room, side === "left" ? left + r[0] * k : W - (left + r[1] * k)); }
    return Math.max(0, Math.round(room));
  });
  return { at: { left: Math.round(left), top: Math.round(top), width: Math.round(o.w * k) }, free };
}

// Upright, for a Short: the words run across the top, so the person stands under them, large, a shoulder out of the frame if need
// be, with the head whole on their own side. `free` is what is left beside them for the circles.
export const TALL_WORDS_END = 760;
export function standTall(o, stand) {
  const [w, h] = TALL, first = Math.max(0, o.rows.findIndex(Boolean)), head = o.rows.slice(first, first + Math.round((o.base - first) * 0.35)).filter(Boolean), right = stand === "right";
  const x0 = Math.min(...head.map((r) => r[0])), x1 = Math.max(...head.map((r) => r[1])), k = Math.min((h - TALL_WORDS_END - 30) / (o.base - first), (w * 0.62) / (x1 - x0 + 1));
  const all = o.rows.slice(0, o.base).filter(Boolean), a = Math.min(...all.map((r) => r[0])) * k, b = Math.max(...all.map((r) => r[1])) * k;
  // As far out as the head allows; nobody narrow is pushed off the edge they stand at.
  const left = right ? Math.max(w - x1 * k - 20, w + 10 - b) : Math.min(20 - x0 * k, -10 - a), top = h - o.base * k;
  const free = Array.from({ length: Math.ceil(h / BAND) }, (_, i) => {
    let room = w;
    for (let y = i * BAND; y < (i + 1) * BAND; y += 2) { const r = o.rows[Math.round((y - top) / k)]; if (r) room = Math.min(room, right ? left + r[0] * k : w - (left + r[1] * k)); }
    return Math.max(0, Math.round(room));
  });
  return { at: { left: Math.round(left), top: Math.round(top), width: Math.round(o.w * k) }, free };
}

// The world as a square of side 1 (Web Mercator).
export const world = (lon, lat) => [(lon + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2];

// How far to enlarge the map (pixels for the whole world) and where its corner lies, so that the places fall in the space
// under the words. `span` is how many degrees the film's own map shows: a single place is not enlarged beyond that.
export function fitPins(places, free, side, span, frame = WIDE) {
  const W = frame.size[0], EDGE = frame.edge, low = frame.to(side);
  const pts = places.map((p) => world(p.lon, p.lat)), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]), mid = (a) => (Math.min(...a) + Math.max(...a)) / 2;
  const dx = Math.max(...xs) - Math.min(...xs), dy = Math.max(...ys) - Math.min(...ys), most = W / ((0.6 * span) / 360);
  const room = Math.min(frame.most, ...free.slice(Math.floor(frame.from / BAND), Math.ceil((frame.foot ?? low) / BAND)));   // the narrowest place beside the person, down there
  let ring = frame.ring[0], scale, box;
  for (; ; ring -= 2) {
    box = { x: [EDGE + ring, Math.max(EDGE + ring + 40, room - ring - 26)], y: [frame.from + 18 + ring, low - ring] };
    scale = Math.min(most, dx ? (box.x[1] - box.x[0]) / dx : Infinity, dy ? (box.y[1] - box.y[0]) / dy : Infinity);
    const near = Math.min(Infinity, ...pts.flatMap((p, i) => pts.slice(i + 1).map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) * scale)));
    if (ring <= frame.ring[1] || near >= ring * 2 + 14) { var apart = near >= ring * 2; break; }
  }
  const mx = (box.x[0] + box.x[1]) / 2, cx = side === "left" ? mx : W - mx, cy = (box.y[0] + box.y[1]) / 2;
  const x0 = mid(xs) - cx / scale, y0 = mid(ys) - cy / scale;
  return { x0, y0, scale, ring, apart, pins: pts.map(([x, y]) => ({ x: Math.round((x - x0) * scale), y: Math.round((y - y0) * scale) })) };
}

// The same upright. How far down the circles may go is tried out: beside a head there is more room than beside a shoulder.
export function fitTall(places, free, side, span) {
  const tries = []; for (let low = 1160; low <= 1560; low += 40) tries.push(fitPins(places, free, side, span, { size: TALL, edge: 56, from: TALL_WORDS_END + 20, to: () => low, most: TALL[0] - 30, ring: [92, 36] }));
  return tries.sort((a, b) => b.apart - a.apart || b.ring - a.ring || b.scale - a.scale)[0];
}

const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t), unit = (v) => Math.max(0, Math.min(1, v));
const LAND = [[176, 148, 98], [206, 178, 126]], SEA = [[31, 96, 124], [16, 58, 82]];

// Heights over the frame, from the finest tile there is at each point; NaN where there is none.
function heights({ x0, y0, scale }, dir, [W, H]) {
  const top = Math.max(3, Math.min(10, Math.ceil(Math.log2(scale / 256)))), out = new Float32Array(W * H).fill(NaN), tiles = new Map(), n = 1024;
  const tile = (z, x, y) => { const id = `z${z}/${x}_${y}.png`; if (!tiles.has(id)) { const f = path.join(dir, id); tiles.set(id, fs.existsSync(f) ? raw(f, "rgb24") : null); } return tiles.get(id); };
  const lats = Array.from({ length: H }, (_, j) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * (y0 + (j + 0.5) / scale)))) * 180) / Math.PI);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const X = (((x0 + (i + 0.5) / scale) % 1) + 1) % 1, Y = y0 + (j + 0.5) / scale; if (Y < 0 || Y >= 1) continue;
    for (let z = top; z >= 3; z--) {
      const u = X * 2 ** z, v = Y * 2 ** z, t = tile(z, Math.floor(u), Math.floor(v)); if (!t) continue;
      const a = Math.max(0, Math.min(255, (u % 1) * 256 - 0.5)), b = Math.max(0, Math.min(255, (v % 1) * 256 - 0.5)), ia = Math.min(254, Math.floor(a)), ib = Math.min(254, Math.floor(b)), fa = a - ia, fb = b - ib;
      const at = (p, q) => { const k = (q * 256 + p) * 3; return t[k] * 256 + t[k + 1] + t[k + 2] / 256 - 32768; };
      const m = (at(ia, ib) * (1 - fa) + at(ia + 1, ib) * fa) * (1 - fb) + (at(ia, ib + 1) * (1 - fa) + at(ia + 1, ib + 1) * fa) * fb;
      out[j * W + i] = caspian(m, X * 360 - 180, lats[j]) - 3; break;   // 3 m counts as sea level, as on the film's maps
    }
  }
  return out;
}

// Land and sea from the coastline alone: which side of the shore each point lies on.
function coast({ x0, y0, scale }, rings, [W, H]) {
  const cross = Array.from({ length: H }, () => []);
  for (const ring of rings) for (const turn of [-1, 0, 1]) {
    const p = ring.map(([lon, lat]) => { const [x, y] = world(lon, Math.max(-85, Math.min(85, lat))); return [(x + turn - x0) * scale, (y - y0) * scale]; });
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [ax, ay] = p[j], [bx, by] = p[i]; if (ay === by) continue;
      for (let y = Math.max(0, Math.ceil(Math.min(ay, by) - 0.5)); y < H && y + 0.5 < Math.max(ay, by); y++) cross[y].push(ax + ((y + 0.5 - ay) * (bx - ax)) / (by - ay));
    }
  }
  const land = new Uint8Array(W * H);
  cross.forEach((c, y) => { c.sort((a, b) => a - b); for (let i = 0; i + 1 < c.length; i += 2) land.fill(1, y * W + Math.max(0, Math.min(W, Math.round(c[i]))), y * W + Math.max(0, Math.min(W, Math.round(c[i + 1])))); });
  return land;
}

const LIT = { gold: [255, 200, 40], red: [226, 62, 44], blue: [62, 128, 214], green: [70, 160, 92] };

// The map as a picture. `lit`: countries to colour, as [{ rings, color }]. Says how much relief there was to draw: where tiles cover
// only part of an upright map it is drawn from the coastline alone, so that no edge of a tile shows.
export function drawMap(view, file, { dir = TERRAIN_DIR, rings = null, size = FRAME, lit = [] } = {}) {
  const [W, H] = size, h = heights(view, dir, size), bare = h.some(Number.isNaN), land = bare ? coast(view, rings ?? JSON.parse(fs.readFileSync(path.join(TERRAIN_DIR, "..", "world-10m.json"), "utf8")).land, size) : null;
  let known = 0; for (let i = 0; i < h.length; i++) if (Number.isNaN(h[i])) h[i] = land[i] ? 40 : -40; else known++;
  if (size === TALL && known && known < h.length * 0.98) { for (let i = 0; i < h.length; i++) h[i] = land[i] ? 40 : -40; known = 0; }
  const wash = lit.filter((l) => LIT[l.color] && l.rings?.length).map((l) => ({ in: coast(view, l.rings, size), c: LIT[l.color] }));
  // A light blur takes out the noise of the tiles.
  const s = new Float32Array(W * H), out = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const l = Math.max(0, x - 1), r = Math.min(W - 1, x + 1), u = Math.max(0, y - 1) * W, d = Math.min(H - 1, y + 1) * W, c = y * W; s[c + x] = (h[c + x] * 4 + h[c + l] + h[c + r] + h[u + x] + h[d + x]) / 8; }
  const metres = 40075016 / view.scale, relief = 0.0038 * Math.sqrt(150 / Math.max(20, metres));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, v = s[i], slope = s[y * W + Math.min(W - 1, x + 1)] - s[y * W + Math.max(0, x - 1)] + s[Math.min(H - 1, y + 1) * W + x] - s[Math.max(0, y - 1) * W + x];
    const c = v > 0 ? mix(...LAND, unit(v / 900)).map((q) => q * Math.max(0.45, Math.min(1.35, 1 + slope * relief))) : mix(...SEA, unit(-v / 90));
    if (v > 0) for (const l of wash) if (l.in[i]) { const g = Math.max(0.6, Math.min(1.2, 1 + slope * relief)); for (let k = 0; k < 3; k++) c[k] = c[k] * 0.2 + l.c[k] * g * 0.8; }
    for (let k = 0; k < 3; k++) out[i * 3 + k] = Math.max(0, Math.min(255, c[k]));
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "image2pipe", "-c:v", "ppm", "-i", "-", file], { input: Buffer.concat([Buffer.from(`P6\n${W} ${H}\n255\n`), out]) });
  return { relief: known / h.length };
}
