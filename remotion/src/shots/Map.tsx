import { useEffect, useMemo, useRef, useState } from "react";
import { AbsoluteFill, continueRender, delayRender, staticFile } from "remotion";
import type { ShotProps } from "./Cards";
import type { MapSpec } from "../types";
import { GOLD, MAP, RED, SANS, SIDE, clamp, comes, ease } from "../theme";
import { H as FH, SAFE_TOP, TALL, W as FW, fs } from "../size";
import { nameLifts, nameSides } from "../sides";
import { inFrame, isle, look } from "../dive";
import { travel } from "../onemap";
import { DateStrip, SideKey } from "./DateStrip";

type Lines = { land: number[][][]; lakes: number[][][]; lake_years?: number[]; borders: number[][][]; fills?: number[][][][] };
type World = Lines & { close?: Lines & { half: [number, number]; center?: [number, number] } };   // close: the finer outlines round the place a dive goes to (or of the closer view of the one map), and how far they reach
const W = FW, H = FH;
const cache: Record<string, Promise<World>> = {};

// Shared with tools/assemble/plan.mjs fitSpan: widen to fit every place, and labels up to twofold.
export function fitSpan(m: MapSpec, W = FW, H = FH) {
  const [lon0, lat0] = m.center;
  const cos0 = Math.cos((clamp(lat0, -60, 60) * Math.PI) / 180);
  const wrap0 = (lon: number) => ((lon - lon0 + 540) % 360) - 180;
  const need = (p: { lon: number; lat: number }, k: number) => [k * Math.abs(wrap0(p.lon)), k * Math.abs(p.lat - lat0) * (W / H) / cos0 * 1.15];
  return Math.min(360, Math.max(m.span, ...(m.places ?? []).flatMap((p) => need(p, 2.6)),
    Math.min(m.span * 2, Math.max(0, ...(m.regions ?? []).flatMap((r) => need(r, 2.3))))));
}

// An arrow's path: an arc that bows up the picture.
const arc = (x1: number, y1: number, x2: number, y2: number, p = 1) => {
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2 - Math.hypot(x2 - x1, y2 - y1) * 0.25, pts: number[][] = [];
  for (let k = 0; k <= 40 * p; k++) { const u = k / 40; pts.push([(1 - u) ** 2 * x1 + 2 * (1 - u) * u * mx + u * u * x2, (1 - u) ** 2 * y1 + 2 * (1 - u) * u * my + u * u * y2]); }
  return pts;
};
// Where each name stays through a widescreen shot (sides.ts): the side of its dot, and how far up or down. `tilt`: how flat a tilted camera presses the map from north to south.
export function placeSides(m: MapSpec, tilt = 1) {
  const [lon0, lat0] = m.center, cos0 = Math.cos((clamp(lat0, -60, 60) * Math.PI) / 180), wrap = (lon: number) => ((lon - lon0 + 540) % 360) - 180;
  const spots = (span: number) => (m.places ?? []).map((p) => ({ name: p.name, x: W / 2 + (wrap(p.lon) * W) / span, y: (-(p.lat - lat0) * W * tilt) / (span * cos0) }));
  if (TALL) return (m.places ?? []).map(() => ({ left: null, dy: 0 }));
  const frames = [spots(fitSpan(m) * 1.35), spots(fitSpan(m))];
  const arrows = frames.map((f) => (m.arrows ?? []).flatMap((ar) => { const A = f.find((s) => s.name === ar.from), B = f.find((s) => s.name === ar.to); return A && B ? [arc(A.x, A.y, B.x, B.y)] : []; }));
  const sides = nameSides(frames, W, arrows), lifts = nameLifts(frames, sides.map((s, i) => s ?? frames[1][i].x > W * 0.72), arrows);
  return sides.map((left, i) => ({ left, dy: lifts[i] }));
}

// Down in a dive the names that are still in the picture are placed anew, for the view there. It changes in the middle of the way
// down, where nobody can see it.
function sidesAt(m: MapSpec, u: number) {
  const d = m.dive; if (!d || u <= 0.5) return placeSides(m);
  const near = m.places.filter((p) => Math.abs(p.lon - d.to[0]) < d.span / 2 && Math.abs(p.lat - d.to[1]) < d.span / 2), has = (n: string) => near.some((p) => p.name === n);
  const there = placeSides({ ...m, center: d.to, span: d.span, places: near, regions: [], arrows: m.arrows.filter((a) => has(a.from) && has(a.to)), dive: undefined });
  return m.places.map((p) => there[near.indexOf(p)] ?? { left: null, dy: 0 });
}

function projection(m: MapSpec, t: number, D: number) {
  const wide = fitSpan(m) * (1.35 - 0.35 * ease(0, Math.min(D, 6), t)); // slow push-in to the fitted span
  const { center: [lon0, lat0], span, u } = m.one ? { ...travel(m.one, t, D), u: 0 } : m.dive ? look(m.dive, m.center, wide, t) : { center: m.center, span: wide, u: 0 };
  const cos0 = Math.cos((clamp(lat0, -60, 60) * Math.PI) / 180);
  const K = W / (span * cos0);
  const wrap = (lon: number) => ((lon - lon0 + 540) % 360) - 180;
  const P = (lon: number, lat: number): [number, number] => [W / 2 + wrap(lon) * cos0 * K, H * (m.one?.mid ?? (TALL ? 0.41 : 0.47)) - (lat - lat0) * K];
  return { P, wrap, span, K, cos0, lon0, lat0, u };
}

// Country fills: a translucent wash (the land shows through) with a bright edge, coming in when the narrator
// says the fill's words, and its label at the country's centre. Shared with the terrain map.
export const FILL: Record<string, { fill: string; edge: string; text: string }> = {
  red: { fill: "rgba(255,74,50,0.44)", edge: "#ff7a62", text: "#ffe1da" },
  gold: { fill: "rgba(255,184,28,0.36)", edge: "#ffc93a", text: "#fff1c4" },
  blue: { fill: "rgba(63,157,255,0.42)", edge: "#7dbcff", text: "#dcecff" },
  green: { fill: "rgba(79,214,168,0.36)", edge: "#86ecc8", text: "#d6fbee" },
  plain: { fill: "rgba(217,211,196,0.22)", edge: "#d9d3c4", text: "#f1ece2" },
};
// The colour of a dot, an arrow or a drawn line: its side's, else what it always was.
export const own = (x: { color?: string }, usual: string) => (x.color && SIDE[x.color]) || usual;
// A strip of one side inside the land of another (`inside`) covers it nearly whole: two washes on top of each other are neither colour.
export const solid = (color: string) => `${SIDE[color] ?? RED}d0`;
// One that ends (`until`) loses its colour and its label, and leaves a faint outline of where it was.
type Timed = { at: number; until?: number | null };
type Handed = Timed & { gone?: boolean };   // gone: somebody else has it from then on, so nothing of it stays
const over = (f: Timed, t: number) => (f.until == null ? 0 : ease(f.until, f.until + 1.6, t));
export const fillAlpha = (f: Timed, t: number) => ease(f.at, f.at + 0.9, t) * (1 - over(f, t));
export const edgeAlpha = (f: Handed, t: number) => ease(f.at, f.at + 0.9, t) * (1 - (f.gone ? 1 : 0.65) * over(f, t));
export const FillLabel: React.FC<{ text: string; x: number; y: number; a: number; color: string; size?: number }> = ({ text, x, y, a, color, size = 30 }) => (
  <div style={{ position: "absolute", left: x, top: y, transform: `translate(-50%, -50%) translateY(${(1 - a) * 10}px)`, opacity: a, whiteSpace: "nowrap",
    fontFamily: SANS, fontWeight: 800, fontSize: size, letterSpacing: 7, textTransform: "uppercase", color: (FILL[color] ?? FILL.red).text,
    textShadow: "0 2px 10px #000000ee, 0 0 3px #000" }}>{text}</div>
);

// A place of nobody's has a dark dot in its white ring, so that no colour on the map is an accident.
export const dot = (p: { color?: string }) => (p.color === "plain" ? "#2a2722" : own(p, RED));
// The name of a state that cannot be filled (an empire, say) has its side's colour in the letters.
export const tone = (r: { color?: string }) => (r.color && r.color !== "plain" ? FILL[r.color]?.edge : undefined);

export const STYLE: Record<string, { color: string; width: number; dash: number[] }> = {
  treaty: { color: RED, width: 5, dash: [] as number[] }, border: { color: "#d8d1c2", width: 2.5, dash: [12, 8] },
  front: { color: RED, width: 5, dash: [18, 10] }, route: { color: GOLD, width: 4.5, dash: [] as number[] },
};

export const MapShot: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  const m = clip.map!;
  const [world, setWorld] = useState<World | null>(null);
  const [handle] = useState(() => delayRender(`map ${clip.id}`));
  useEffect(() => {
    const url = src(m.world);
    (cache[url] ??= fetch(url).then((r) => r.json())).then((w) => { setWorld(w); continueRender(handle); });
  }, [m.world]);
  const canvas = useRef<HTMLCanvasElement>(null), hue = m.bright ? MAP.bright : MAP.dark;
  const pr = projection(m, t, D), d = m.dive, one = m.one;
  // Down there the finer outlines take over, as soon as they reach past the picture.
  const near = world?.close, mid = near?.center ?? d?.to, fine = near && mid && pr.span / 2 + Math.abs(pr.wrap(mid[0])) < near.half[0] && pr.span * pr.cos0 * (H / W) * 0.6 + Math.abs(pr.lat0 - mid[1]) < near.half[1];
  const lines = fine ? near : world;
  // The place a dive goes to has a ring round it from then on: always large enough to see, and round the whole island if it is one.
  const small = useMemo(() => (near && d ? isle(near.land, d.to, d.span * 0.5) : null), [world]);
  const reach = small && d ? Math.max(...small.map(([lo, la]) => Math.hypot((lo - d.to[0]) * pr.cos0, la - d.to[1]))) * pr.K : 0;
  const ring = Math.max(TALL ? 44 : 34, reach + 20), found = d ? ease(d.at - 0.25, d.at + 0.45, t) : 0;
  const period = !!m.year && m.year < 1995;
  const a = one?.joined ? 1 : ease(0, 0.5, t), later = one?.from ? one.there * 0.7 : 0;   // what is new on the one map comes once the camera is nearly there

  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx || !world || !lines) return;
    const { P, wrap, span, K, cos0, lon0, lat0 } = pr;
    ctx.clearRect(0, 0, W, H);
    // Corvid's palette: a near-black sea, dark grey land with a paper mottle, quiet labels.
    const sea = ctx.createRadialGradient(W / 2, H / 2, 100, W / 2, H / 2, W * 0.7);
    sea.addColorStop(0, hue.sea[0]); sea.addColorStop(1, hue.sea[1]);
    ctx.fillStyle = sea; ctx.fillRect(0, 0, W, H);
    const step = span > 150 ? 30 : span > 50 ? 10 : span > 15 ? 5 : 1;
    ctx.strokeStyle = hue.grid; ctx.lineWidth = 1;
    for (let g = Math.ceil((lon0 - span) / step) * step; g <= lon0 + span; g += step) { const [x] = P(g, 0); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
    for (let g = -80; g <= 80; g += step) { const [, y] = P(lon0, g); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    // Shapes are traced continuously and repeated a world-width aside if they cross the back of the globe.
    const worldW = 360 * cos0 * K;
    const trace = (pts: number[][], close: boolean) => {
      let lon = lon0 + wrap(pts[0][0]);
      const xy = pts.map(([lo, la], k) => {
        if (k) { let d = lo - pts[k - 1][0]; if (d > 180) d -= 360; if (d < -180) d += 360; lon += d; }
        return [W / 2 + (lon - lon0) * cos0 * K, P(lo, la)[1]];
      });
      const xs = xy.map((q) => q[0]);
      const shifts = [0, ...(Math.min(...xs) < 0 ? [worldW] : []), ...(Math.max(...xs) > W ? [-worldW] : [])];
      for (const sh of shifts) { xy.forEach(([x, y], k) => (k ? ctx.lineTo(x + sh, y) : ctx.moveTo(x + sh, y))); if (close) ctx.closePath(); }
    };
    ctx.beginPath(); for (const r of lines.land) if (r.reduce((n, q) => n + q[1], 0) / r.length > -60) trace(r, true);
    ctx.fillStyle = hue.land; ctx.fill("evenodd");
    ctx.save(); ctx.clip("evenodd"); ctx.globalCompositeOperation = "multiply"; ctx.globalAlpha = m.bright ? 0.35 : 1; ctx.fillStyle = mottle(ctx); ctx.fillRect(0, 0, W, H); ctx.restore();
    ctx.strokeStyle = hue.coast; ctx.lineWidth = m.bright ? 2 : 1.2; ctx.stroke();
    ctx.beginPath(); lines.lakes.forEach((r, i) => { if (!(period && (lines.lake_years?.[i] ?? 0) > m.year!)) trace(r, true); });
    ctx.fillStyle = hue.lake; ctx.fill("evenodd"); ctx.strokeStyle = hue.shore; ctx.lineWidth = 1; ctx.stroke();
    if (!period) {
      ctx.beginPath();
      if (d || one) for (const b of lines.borders) for (const r of inFrame(b.map(([lo, la]) => P(lo, la)), W, H)) r.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      else for (const b of lines.borders) trace(b, false);
      ctx.setLineDash([7, 6]); ctx.strokeStyle = hue.border; ctx.lineWidth = m.bright ? 2 : 1.4; ctx.stroke(); ctx.setLineDash([]);
    }
    (m.fills ?? []).forEach((f, i) => {
      const fa = fillAlpha(f, t), ea = edgeAlpha(f, t), rings = lines.fills?.[i];
      if (ea <= 0 || !rings) return;
      const c = FILL[f.color] ?? FILL.red;
      ctx.beginPath(); for (const r of rings) trace(r, true);
      ctx.globalAlpha = fa; ctx.fillStyle = f.inside ? solid(f.color) : c.fill; ctx.fill("evenodd");
      ctx.lineJoin = "round"; ctx.globalAlpha = ea; ctx.strokeStyle = c.edge; ctx.lineWidth = 2.2; ctx.stroke();
      // Land that changes hands lights up along its border for a moment: the change itself has to be seen.
      const lit = f.turns ? ease(f.at, f.at + 0.35, t) * (1 - ease(f.at + 0.5, f.at + 1.8, t)) : 0;
      if (lit > 0) { ctx.globalAlpha = lit; ctx.strokeStyle = "#fff7ee"; ctx.lineWidth = 2.2 + 3 * lit; ctx.stroke(); }
      ctx.globalAlpha = 1;
    });
    // Sourced lines draw on in turn.
    (m.lines ?? []).forEach((ln, i) => {
      const st = STYLE[ln.style] ?? STYLE.border, p = ease(later + 0.6 + i * 0.9, later + 1.9 + i * 0.9, t);
      if (p <= 0) return;
      const pts = ln.points.map((q) => P(q.lon, q.lat));
      const segs = pts.slice(1).map((q, k) => Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]));
      let left = segs.reduce((n, d) => n + d, 0) * p;
      const path = new Path2D(); path.moveTo(pts[0][0], pts[0][1]);
      for (let k = 0; k < segs.length && left > 0; k++) {
        const f = Math.min(1, left / segs[k]);
        path.lineTo(pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f); left -= segs[k];
      }
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.strokeStyle = "#000000aa"; ctx.lineWidth = st.width + 5; ctx.stroke(path);
      if (!d || pr.u < 0.3) ctx.setLineDash(st.dash); ctx.strokeStyle = own(ln, st.color); ctx.lineWidth = st.width; ctx.stroke(path); ctx.setLineDash([]);
    });
    // Arrows: a lifted arc drawn out over a second, with a head.
    const byName = Object.fromEntries((m.places ?? []).map((p) => [p.name, p]));
    (m.arrows ?? []).forEach((ar, i) => {
      const A = byName[ar.from], B = byName[ar.to];
      const p = comes(ar.at ?? later + 0.8 + i * 0.6, 1.1, t);
      if (!A || !B || p <= 0) return;
      const [x1, y1] = P(A.lon, A.lat), [x2, y2] = P(B.lon, B.lat);
      const pts = arc(x1, y1, x2, y2, p); ctx.globalAlpha = 1 - ease(0.5, 1, pr.u);   // the way there is over once the camera has arrived
      ctx.lineCap = "round"; ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.strokeStyle = "#000000cc"; ctx.lineWidth = 9; ctx.stroke(); ctx.strokeStyle = own(ar, GOLD); ctx.lineWidth = 4.5; ctx.stroke();
      if (p > 0.97 && pts.length > 2) {
        const [ax, ay] = pts[pts.length - 1], [bx, by] = pts[pts.length - 3], ang = Math.atan2(ay - by, ax - bx);
        ctx.fillStyle = own(ar, GOLD); ctx.beginPath(); ctx.moveTo(ax, ay);
        ctx.lineTo(ax - 22 * Math.cos(ang - 0.45), ay - 22 * Math.sin(ang - 0.45)); ctx.lineTo(ax - 22 * Math.cos(ang + 0.45), ay - 22 * Math.sin(ang + 0.45)); ctx.fill();
      }
      ctx.globalAlpha = 1;
    });
    (m.places ?? []).forEach((p, i) => {
      const pa = p.kept ? 1 : comes(p.at ?? later + 0.3 + i * 0.25, 0.4, t), [x, y] = P(p.lon, p.lat);
      if (pa <= 0) return;
      if (d && p.name === d.name) {
        if (found > 0) {
          const beat = ((t - d.at - d.seconds) % 2.6) / 1.6;   // never in a side's colour: on that side's own land it could not be seen
          ctx.lineWidth = 9; ctx.strokeStyle = "#000000aa"; ctx.globalAlpha = found; ctx.beginPath(); ctx.arc(x, y, ring + 70 * (1 - found), 0, Math.PI * 2); ctx.stroke();
          ctx.lineWidth = 4.5; ctx.strokeStyle = "#fff7ee"; ctx.stroke();
          if (beat > 0 && beat < 1) { ctx.globalAlpha = 0.5 * (1 - beat); ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(x, y, ring + 30 * beat, 0, Math.PI * 2); ctx.stroke(); }
        }
        if (reach > 26) { ctx.globalAlpha = 1; return; }   // the island itself is there to see: no dot on top of it
      }
      ctx.globalAlpha = pa; ctx.fillStyle = "#f1ece2"; ctx.beginPath(); ctx.arc(x, y, 10, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = dot(p.was && one?.at != null && t < one.at + 0.3 ? { color: p.was } : p); ctx.beginPath(); ctx.arc(x, y, 6.5, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    });
  });

  const labels = layoutLabels(m, pr, t, later), away = 1 - ease(0, 0.6, pr.u);   // what belongs to the wide view goes with it
  const ty = clip.chapter ? 250 : 90;
  return (
    <AbsoluteFill style={{ opacity: a }}>
      <canvas ref={canvas} width={W} height={H} style={{ position: "absolute", inset: 0 }} />
      {(m.fills ?? []).map((f, i) => {
        const fa = fillAlpha(f, t) * away * (one?.from ? ease(later, later + 0.6, t) : 1);
        if (!f.label || fa <= 0) return null;
        const [x, y] = pr.P(f.labelAt[0], f.labelAt[1]);
        return <FillLabel key={`f${i}`} text={f.label} x={x} y={y} a={fa} color={f.color} size={one?.size} />;
      })}
      {labels.regions.map((r, i) => (
        <div key={`r${i}`} style={{ position: "absolute", left: r.x, top: r.y, transform: "translate(-50%, -80%)", whiteSpace: "nowrap", opacity: r.a * away * (r.water ? 0.7 : 0.82),
          fontFamily: SANS, fontWeight: r.water ? 500 : 600, fontSize: r.water ? r.size * 0.7 : r.size * 0.85, letterSpacing: r.water ? r.size * 0.22 : r.size * 0.42,
          color: r.water ? hue.water : tone(r) ?? "#ece6da", textTransform: "uppercase", textShadow: m.bright ? hue.shadow : "0 1px 8px #000000cc" }}>{r.name}</div>
      ))}
      {labels.places.map((p, i) => (
        <div key={`p${i}`} style={{ position: "absolute", ...placed(p, d && p.name === d.name ? found : 0, ring), opacity: p.a * (d ? clamp((W / 2 + 60 - Math.abs(p.x - W / 2)) / 60, 0, 1) : 1), whiteSpace: "nowrap",
          fontFamily: SANS, fontWeight: TALL ? 700 : 600, letterSpacing: TALL ? 1 : 3, textTransform: "uppercase", color: "#f4efe6", textShadow: hue.shadow }}>{p.name}</div>
      ))}
      {labels.lines.map((l, i) => (
        <Tag key={`l${i}`} text={l.text} x={l.x} y={l.y} bar={l.color} opacity={l.a * away} />
      ))}
      {!one && <MapStamp label={m.label} text={clip.text.slice(0, 2)} top={ty} t={t} bright={m.bright} />}
      <AbsoluteFill style={{ background: `radial-gradient(ellipse at 50% 45%, transparent 45%, ${hue.edge} 100%)`, pointerEvents: "none" }} />
      {one && <><DateStrip one={one} t={t} after={clip.chapter ? 3.2 : 0} /><SideKey one={one} t={t} /></>}
    </AbsoluteFill>
  );
};

// A place's name beside its dot; the one a dive goes to grows with it, and stands clear of the ring.
function placed(p: { x: number; y: number; left: boolean }, k: number, ring: number) {
  const size = fs(22) * (1 + 0.9 * k), gap = 20 + (ring + 22) * k;
  if (TALL && k > 0) return { fontSize: size, left: p.x + 20 * (1 - k), top: p.y - size * 0.68 + (ring + size) * k, transform: `translateX(${-50 * k}%)` };   // upright there is no room beside it: under the ring
  return { fontSize: size, top: p.y - size * 0.68, ...(p.left ? { right: W - p.x + gap } : { left: p.x + gap }) };
}

// A faint paper mottle for the land, made once (deterministic, so every frame matches).
let mottleCanvas: HTMLCanvasElement | null = null;
function mottle(ctx: CanvasRenderingContext2D) {
  if (!mottleCanvas) {
    const n = 256, c = document.createElement("canvas"); c.width = c.height = n;
    const g = c.getContext("2d")!, img = g.createImageData(n, n);
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const grid = Array.from({ length: 17 * 17 }, rnd);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const gx = (x / n) * 16, gy = (y / n) * 16, ix = Math.floor(gx), iy = Math.floor(gy), fx = gx - ix, fy = gy - iy;
      const v = (a: number, b: number) => grid[(iy + b) * 17 + ix + a];
      const s = (v(0, 0) * (1 - fx) + v(1, 0) * fx) * (1 - fy) + (v(0, 1) * (1 - fx) + v(1, 1) * fx) * fy;
      const k = Math.round(205 + 50 * s + (rnd() - 0.5) * 14), i = (y * n + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = k; img.data[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    mottleCanvas = c;
  }
  return ctx.createPattern(mottleCanvas, "repeat")!;
}

// Top left, in the style of a date stamp: a short gold rule, the map's title in capitals, the scene's notes beneath.
export const MapStamp: React.FC<{ label: string; text: string[]; top: number; t: number; bright?: boolean }> = ({ label, text: notes, top, t, bright }) => {
  const plain = (s: string) => s.trim().toLowerCase(), text = notes.filter((s) => plain(s) !== plain(label));   // a note that only says the title again is left out
  const big = bright || (TALL && !label);   // on a phone, notes with no title above them are the title
  return !!(label || text.length) && (
  <div style={{ position: "absolute", left: TALL ? 60 : 72, top: TALL ? SAFE_TOP : top - 30, maxWidth: TALL ? 940 : undefined, opacity: ease(0.2, 0.9, t) }}>
    <div style={{ width: 36, height: 3, background: GOLD, marginBottom: 12 }} />
    {label && <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: fs(22), letterSpacing: TALL ? 2 : 3.5, color: "#fff7ee", textTransform: "uppercase", textShadow: bright ? MAP.bright.shadow : "0 1px 8px #000" }}>{label}</div>}
    {text.map((s, i) => (
      <div key={i} style={{ marginTop: i || !label ? 6 : 8, fontFamily: SANS, fontWeight: big ? 700 : 500, fontSize: fs(big ? 20 : 15), letterSpacing: TALL ? 1 : 2.5, color: big ? "#fff7ee" : "#e6dfd2cc", textTransform: "uppercase",
        textShadow: bright ? MAP.bright.shadow : "0 1px 6px #000", opacity: ease(0.6 + i * 0.3, 1 + i * 0.3, t) }}>{s}</div>
    ))}
  </div>
  );
};

// A label beside a drawn line: small capitals on a dark strip, with the line's colour as a bar.
export const Tag: React.FC<{ text: string; x: number; y: number; bar: string; opacity: number }> = ({ text, x, y, bar, opacity }) => (
  <div style={{ position: "absolute", left: x, top: y - fs(17) - 1, opacity, background: "#0b0b0ad9", borderLeft: `3px solid ${bar}`, padding: "8px 14px 8px 12px",
    fontFamily: SANS, fontWeight: 600, fontSize: fs(17), letterSpacing: TALL ? 1 : 2.5, color: "#f1ece2", textTransform: "uppercase", whiteSpace: "nowrap" }}>{text}</div>
);

export function partNames(m: MapSpec, k: number, places: { left: boolean }[]) {
  const list = m.places ?? [];
  list.forEach((p, i) => list.forEach((q, j) => { if (j > i && Math.abs(p.lat - q.lat) * k < 46 && Math.abs(p.lon - q.lon) * k < 300) { const w = p.lon <= q.lon ? i : j; places[w].left = true; places[w === i ? j : i].left = false; } }));
}

// Where every label goes: region names kept in frame and off town names and each other;
// line tags at the spot beside their line with the most room.
function layoutLabels(m: MapSpec, pr: ReturnType<typeof projection>, t: number, later = 0) {
  const { P, span } = pr;
  const size = TALL ? 38 : clamp(Math.round(W / (span * 1.1)), 20, 40), big = TALL ? 1.35 : 1, floor = TALL ? H - 680 : H - 200, roof = TALL ? 420 : 0;
  const charW = (n: number, s: number) => n * s * 0.95;
  const sides = sidesAt(m, pr.u), places = (m.places ?? []).map((p, i) => { const [x, y] = P(p.lon, p.lat); return { name: p.name, x, y: y + sides[i].dy, left: sides[i].left ?? x > W * (TALL ? 0.55 : 0.72), a: p.kept ? 1 : comes(p.at ?? later + 0.3 + i * 0.25, 0.4, t) }; });
  // Two towns close together on a small upright map: the western one's name goes to its left.
  // Judged once, at the shot's widest, so a name never changes sides as the camera moves in.
  if (TALL) partNames(m, W / (fitSpan(m) * 1.35), places);
  const placeBoxes = places.map((p) => ({ x0: p.left ? p.x - 30 - p.name.length * 19 * big : p.x - 15, x1: p.left ? p.x + 15 : p.x + 30 + p.name.length * 19 * big, y0: p.y - 28, y1: p.y + 22 }));
  const regions: { name: string; color?: string; x: number; y: number; size: number; water: boolean; a: number; half: number }[] = [];
  (m.regions ?? []).forEach((r, i) => {
    const water = /\b(sea|ocean|gulf|bay|strait|channel)\b/i.test(r.name);
    const half = charW(r.name.length, water ? size * 0.8 : size * 1.3) / 2 + 30;
    const [x, y] = P(r.lon, r.lat);
    const lx = clamp(x, half, W - half);
    let ly = clamp(y, Math.max(size + 60, roof), floor);
    const hits = (yy: number) => regions.some((b) => Math.abs(b.x - lx) < b.half + half - 40 && Math.abs(b.y - yy) < size * 1.3)
      || placeBoxes.some((b) => lx + half > b.x0 && lx - half < b.x1 && yy > b.y0 - size * 0.4 && yy - size < b.y1);
    for (const dy of [0, 1.6, -1.6, 3.2, -3.2, 4.8].map((k) => k * size)) { if (!hits(ly + dy) || dy === 4.8 * size) { ly += dy; break; } }
    regions.push({ name: r.name, color: r.color, x: lx, y: ly, size, water, a: comes(r.at ?? 0.2 + i * 0.2, 0.7, t), half });
  });
  const others = [...regions.map((b) => ({ x0: b.x - b.half, x1: b.x + b.half, y0: b.y - b.size, y1: b.y + 10 })), ...placeBoxes];
  const lines = (m.lines ?? []).flatMap((ln, i) => {
    if (!ln.label) return [];
    const p = ease(later + 0.6 + i * 0.9, later + 1.9 + i * 0.9, t);
    if (p < 0.6) return [];
    const pts = ln.points.map((q) => P(q.lon, q.lat));
    const tw = charW(ln.label.length, fs(17)) * (TALL ? 0.8 : 1) + 60, th = TALL ? 60 : 44;
    const spots: number[][] = [];
    for (let k = 0; k + 1 < pts.length; k++) {
      const [x1, y1] = pts[k], [x2, y2] = pts[k + 1], len = Math.hypot(x2 - x1, y2 - y1) || 1, nx = -(y2 - y1) / len, ny = (x2 - x1) / len;
      for (const f of [0.5, 0.3, 0.7]) for (const off of [55, 100]) for (const side of [1, -1])
        spots.push([x1 + (x2 - x1) * f + nx * off * side - (side * nx < 0 ? tw : 0), y1 + (y2 - y1) * f + ny * off * side]);
    }
    const gap = ([x, y]: number[]) => {
      const b = { x0: x, x1: x + tw, y0: y - th / 2, y1: y + th / 2 };
      if (b.x0 < 40 || b.x1 > W - 40 || b.y0 < Math.max(110, roof) || b.y1 > floor) return -1e6;
      return Math.min(1e6, ...others.map((o) => Math.max(o.x0 - b.x1, b.x0 - o.x1, o.y0 - b.y1, b.y0 - o.y1)));
    };
    const best = spots.reduce((b, q) => (gap(q) > gap(b) ? q : b), spots[0]);
    return [{ text: ln.label, x: best[0], y: best[1], color: own(ln, (STYLE[ln.style] ?? STYLE.border).color), a: ease(0.6, 1, p) }];
  });
  return { regions, places, lines };
}
