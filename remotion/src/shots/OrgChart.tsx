import { AbsoluteFill } from "remotion";
import type { OrgSpec } from "../types";
import { GOLD, INK, MONO, PAPER, RED, SANS, SIDE, clamp, ease } from "../theme";
import { H, TALL, W } from "../size";
import { MapStamp } from "./Map";

// Who answered to whom: a tree of typed paper tags on the dark ground, built level by level (each link draws down
// from its parent, then the tag drops in). A dashed red link is a contested or irregular one, with its label on the
// line. A node lights up red when the narrator names it (highlights, timed by plan.mjs). Several roots sit side by side.
const TOP = TALL ? 430 : 300, BOTTOM = TALL ? 1180 : 820, BOX_H = TALL ? 132 : 104;
// In a Short a card is narrow, so a name wraps: the largest size at which it wraps as the browser will wrap it and still
// fits the card with its role under it. Fitting the longest word alone let "Manuel Amador Guerrero" take three lines and
// spill out of the card (Dec 2026). Monospaced capitals are about 0.62 em a letter.
const tallLabel = (label: string, w: number, sub: boolean) => {
  for (let s = 40; s > 16; s--) {
    const per = Math.floor((w - 50) / (s * 0.62)); let lines = 1, run = 0;
    for (const word of label.split(/\s+/)) { if (word.length > per) { lines = 99; break; } run = run ? run + 1 + word.length : word.length; if (run > per) { lines++; run = word.length; } }
    if (lines * s * 1.15 + (sub ? 8 + 24 * 1.25 : 0) <= BOX_H - 14) return s;
  }
  return 16;
};

type Placed = { id: string; label: string; sub: string; x: number; y: number; w: number; level: number; color?: string; parent: string | null; link: string; linkLabel: string };

function layout(org: OrgSpec): Placed[] {
  const nodes = org.nodes;
  const kids = (id: string) => nodes.filter((n) => n.parent === id);
  const leaves = (id: string): number => { const k = kids(id); return k.length ? k.reduce((a, c) => a + leaves(c.id), 0) : 1; };
  const roots = nodes.filter((n) => !n.parent || !nodes.some((m) => m.id === n.parent));
  const depth = (id: string): number => { const k = kids(id); return 1 + (k.length ? Math.max(...k.map((c) => depth(c.id))) : 0); };
  const levels = Math.max(1, ...roots.map((r) => depth(r.id)));
  const totalLeaves = roots.reduce((a, r) => a + leaves(r.id), 0);
  const slot = Math.min(460, (W - (TALL ? 70 : 240)) / totalLeaves);
  const boxW = clamp(slot - (TALL ? 34 : 40), 240, TALL ? 470 : 400);
  const gapY = levels > 1 ? (BOTTOM - TOP - BOX_H) / (levels - 1) : 0;
  const out: Placed[] = [];
  let cursor = W / 2 - (totalLeaves * slot) / 2;
  const place = (n: OrgSpec["nodes"][number], level: number, from: number) => {
    const k = kids(n.id), span = leaves(n.id) * slot;
    let f = from;
    for (const c of k) { place(c, level + 1, f); f += leaves(c.id) * slot; }
    out.push({ id: n.id, label: n.label, sub: n.sub ?? "", x: from + span / 2, y: TOP + level * gapY + (levels === 1 ? (BOTTOM - TOP - BOX_H) / 2 : 0), w: boxW, level, color: n.color,
      parent: n.parent && nodes.some((m) => m.id === n.parent) ? n.parent : null, link: n.link ?? "solid", linkLabel: n.link_label ?? "" });
  };
  for (const r of roots) { place(r, 0, cursor); cursor += leaves(r.id) * slot; }
  return out;
}

// The first fraction d of a polyline, as an SVG path (so solid and dashed links both draw on).
function drawn(pts: number[][], d: number) {
  const segs = pts.slice(1).map((q, k) => Math.hypot(q[0] - pts[k][0], q[1] - pts[k][1]));
  let left = segs.reduce((a, s) => a + s, 0) * d, path = `M${pts[0][0]},${pts[0][1]}`;
  for (let k = 0; k < segs.length && left > 0; k++) {
    const f = Math.min(1, left / segs[k]);
    path += ` L${pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f},${pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f}`;
    left -= segs[k];
  }
  return path;
}

export const OrgChartShot: React.FC<{ org: OrgSpec; t: number; D: number; top: number }> = ({ org, t, D, top }) => {
  const nodes = layout(org);
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]));
  const appear = (level: number) => 0.35 + level * 0.6;          // when a level's tags land
  const lit = (id: string) => { const h = (org.highlights ?? []).find((x) => x.node === id); return h ? ease(h.at, h.at + 0.5, t) : 0; };
  const push = 1 + 0.04 * ease(0, D, t);
  return (
    <AbsoluteFill style={{ background: INK }}>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 52%, #24211d 0%, #151412 55%, #0b0a09 100%)" }} />
      <AbsoluteFill style={{ transform: `scale(${push})`, transformOrigin: "50% 55%" }}>
        <svg width={W} height={H} style={{ position: "absolute", inset: 0 }}>
          {nodes.filter((n) => n.parent).map((n) => {
            const p = byId[n.parent!], d = ease(appear(n.level) - 0.45, appear(n.level), t);
            if (d <= 0) return null;
            // An elbow: down from the parent, across, down to the child; drawn on as one path.
            const x0 = p.x, y0 = p.y + BOX_H, x1 = n.x, y1 = n.y, ym = (y0 + y1) / 2;
            const dashed = n.link === "dashed", color = dashed ? RED : "#cfc6b4";
            return (
              <path key={n.id} d={drawn([[x0, y0], [x0, ym], [x1, ym], [x1, y1]], d)} fill="none" stroke={color} strokeWidth={dashed ? 4 : 3}
                strokeLinejoin="round" strokeDasharray={dashed ? "14 10" : undefined} opacity={0.92} />
            );
          })}
        </svg>
        {nodes.filter((n) => n.parent && n.linkLabel).map((n) => {
          const p = byId[n.parent!], a = ease(appear(n.level) - 0.1, appear(n.level) + 0.4, t);
          const y = (p.y + BOX_H + n.y) / 2;
          return (
            <div key={`l${n.id}`} style={{ position: "absolute", left: n.x, top: y + (n.x === p.x ? 0 : 20), transform: "translate(-50%, -50%)", opacity: a, whiteSpace: "nowrap",
              background: "#0b0b0ae6", border: `1.5px solid ${n.link === "dashed" ? RED : "#cfc6b4"}`, padding: "6px 14px", fontFamily: MONO, fontSize: TALL ? 30 : 17, letterSpacing: TALL ? 1 : 2,
              color: n.link === "dashed" ? "#ffb3a6" : "#e9e2d4", textTransform: "uppercase" }}>{n.linkLabel}</div>
          );
        })}
        {nodes.map((n) => {
          const a = ease(appear(n.level), appear(n.level) + 0.45, t), h = lit(n.id);
          if (a <= 0) return null;
          return (
            <div key={n.id} style={{ position: "absolute", left: n.x - n.w / 2, top: n.y + (1 - a) * -14, width: n.w, height: BOX_H, opacity: a,
              background: PAPER, boxShadow: `0 10px 30px #000000aa, 0 0 0 ${3 + 2 * h}px ${h ? `rgba(255,74,50,${h})` : "#00000000"}, 0 0 ${40 * h}px rgba(255,74,50,${0.45 * h})`,
              display: "flex", flexDirection: "column", justifyContent: "center", alignItems: "center", textAlign: "center", padding: "0 18px",
              transform: `rotate(${((n.x * 7 + n.y * 3) % 5 - 2) * 0.25}deg) scale(${1 + 0.03 * h})` }}>
              <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: n.color ? 14 : 8, background: n.color ? SIDE[n.color] : h ? RED : n.level === 0 ? GOLD : "#8c8273" }} />
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: TALL ? tallLabel(n.label, n.w, !!n.sub) : n.label.length > 22 ? 22 : 26, letterSpacing: TALL ? 0 : 1.5, color: "#1b1915", textTransform: "uppercase", lineHeight: 1.15 }}>{n.label}</div>
              {n.sub && <div style={{ marginTop: 8, fontFamily: SANS, fontWeight: TALL ? 600 : 500, fontSize: TALL ? 24 : 17, letterSpacing: TALL ? 0 : 1.5, color: h ? "#b3261e" : "#5d564b", textTransform: "uppercase" }}>{n.sub}</div>}
            </div>
          );
        })}
      </AbsoluteFill>
      {org.title && <MapStamp label={org.title} text={[]} top={top} t={t} />}
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.06 }}>
        <filter id="ograin"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#ograin)" />
      </svg>
    </AbsoluteFill>
  );
};
