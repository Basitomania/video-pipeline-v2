import { AbsoluteFill, Img } from "remotion";
import type { BoardItem, BoardShot as Board } from "../types";
import { SANS, clamp, ease } from "../theme";
import { H, TALL, W } from "../size";

// The evidence board (tools/assemble/board.mjs lays it out): polaroids, index cards, sticky notes and red tape
// labels pinned to a dark board, joined by red string. The board is seen at a slight tilt under a spotlight;
// the camera drifts in on the items this shot adds, which drop in one by one before their strings draw on,
// or pulls back to show the whole board.

const HAND = '"Bradley Hand", "Noteworthy", "Marker Felt", cursive';
const PAD = 2400; // board surface beyond the layout, so its edge never shows

type Box = [number, number, number, number];
const bbox = (items: BoardItem[]): Box => items.length
  ? [Math.min(...items.map((i) => i.x - i.w / 2)), Math.min(...items.map((i) => i.y - i.h / 2)), Math.max(...items.map((i) => i.x + i.w / 2)), Math.max(...items.map((i) => i.y + i.h / 2))]
  : [0, 0, W, H];
// The camera for a box: centre and scale so the box (with a margin) fills the frame above the captions.
// TILT_ZOOM is the stage's own zoom (it hides the tilted board's edges), so the fit allows for it.
const TILT_ZOOM = 1.16, CAPTIONS = TALL ? 560 : 150;
const frame = ([x0, y0, x1, y1]: Box, margin: number) => {
  const w = (x1 - x0) * margin, h = (y1 - y0) * margin;
  const s = clamp(Math.min(W / w, (H - CAPTIONS) / h) / TILT_ZOOM, 0.2, 1.3);
  // Aim below the box's middle so it sits in the frame above the caption band.
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 + (CAPTIONS / 2) / (s * TILT_ZOOM), s };
};
const pinOf = (i: BoardItem) => {
  const r = (i.rot * Math.PI) / 180, dy = -i.h / 2 + (i.kind === "tag" ? 14 : 18);
  return [i.x - dy * Math.sin(r), i.y + dy * Math.cos(r)];
};

export const BoardShot: React.FC<{ board: Board; t: number; D: number; src: (f: string) => string }> = ({ board, t, D, src }) => {
  const fresh = board.items.filter((i) => i.fresh);
  // Each new item drops in on its own beat; a new string draws once both its ends are up.
  const at = Object.fromEntries(fresh.map((i, k) => [i.id, 0.5 + k * Math.min(0.55, (D * 0.55) / Math.max(1, fresh.length))]));
  const appear = (i: BoardItem) => (i.fresh ? ease(at[i.id], at[i.id] + 0.45, t) : 1);

  const focus = frame(bbox(fresh.length ? fresh : board.items), 1.25);
  const all = frame(bbox(board.items), 1.12);
  const u = ease(0, D, t);
  const [a, b] = board.view === "all"
    ? [{ ...focus, s: focus.s * 0.92 }, all]
    : [{ ...focus, s: focus.s * 0.86, cx: focus.cx - 60 }, { ...focus, cx: focus.cx + 30 }];
  // Pull back over the shot for "all" (held a moment on the new items first); a slow push for "new".
  const k = board.view === "all" ? ease(D * 0.35, D * 0.95, t) : u;
  const cx = a.cx + (b.cx - a.cx) * k, cy = a.cy + (b.cy - a.cy) * k;
  const s = Math.exp(Math.log(a.s) + (Math.log(b.s) - Math.log(a.s)) * k);
  const [BW, BH] = board.size;

  const byId = Object.fromEntries(board.items.map((i) => [i.id, i]));
  return (
    <AbsoluteFill style={{ background: "#0c0c0b", overflow: "hidden", opacity: ease(0, 0.5, t) }}>
      <div style={{ position: "absolute", inset: 0, perspective: 2200 }}>
        <div style={{ position: "absolute", inset: 0, transform: `rotateX(15deg) rotateZ(-1.2deg) scale(${TILT_ZOOM})`, transformOrigin: "50% 55%" }}>
          <div style={{ position: "absolute", left: 0, top: 0, transformOrigin: "0 0", transform: `translate(${W / 2 - cx * s}px, ${H / 2 - cy * s}px) scale(${s})` }}>
            <Surface w={BW} h={BH} />
            {board.items.map((i) => <Item key={i.id} it={i} a={appear(i)} src={src} />)}
            <svg width={BW + 2 * PAD} height={BH + 2 * PAD} style={{ position: "absolute", left: -PAD, top: -PAD, overflow: "visible" }}>
              {board.links.map((l) => {
                const A = byId[l.a], B = byId[l.b];
                if (!A || !B) return null;
                const [x0, y0] = pinOf(A), [x1, y1] = pinOf(B);
                const len = Math.hypot(x1 - x0, y1 - y0), sag = Math.min(140, len * 0.1);
                const d = `M ${x0 + PAD} ${y0 + PAD} Q ${(x0 + x1) / 2 + PAD} ${(y0 + y1) / 2 + sag + PAD} ${x1 + PAD} ${y1 + PAD}`;
                const p = l.fresh ? ease(Math.max(at[l.a] ?? 0, at[l.b] ?? 0) + 0.4, Math.max(at[l.a] ?? 0, at[l.b] ?? 0) + 1.3, t) : 1;
                const total = len * 1.08 + 10;
                return (
                  <g key={`${l.a}-${l.b}`} opacity={p > 0 ? 1 : 0}>
                    <path d={d} transform="translate(5 12)" stroke="#000" strokeOpacity={0.45} strokeWidth={4} fill="none" strokeDasharray={total} strokeDashoffset={total * (1 - p)} style={{ filter: "blur(3px)" }} />
                    <path d={d} stroke="#b8231a" strokeWidth={3.6} fill="none" strokeLinecap="round" strokeDasharray={total} strokeDashoffset={total * (1 - p)} />
                  </g>
                );
              })}
            </svg>
            {board.items.map((i) => { const [px, py] = pinOf(i); const v = appear(i); return v > 0.6 ? <Pin key={`p${i.id}`} x={px} y={py} /> : null; })}
          </div>
        </div>
      </div>
      {/* A spotlight on the middle of the frame, the edges falling into dark. */}
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 70% 75% at 50% 46%, transparent 35%, #000000b0 100%)" }} />
      <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.1 }}>
        <filter id="bgrain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#bgrain)" />
      </svg>
    </AbsoluteFill>
  );
};

// Dark felt board, faintly mottled.
const Surface: React.FC<{ w: number; h: number }> = ({ w, h }) => (
  <div style={{ position: "absolute", left: -PAD, top: -PAD, width: w + 2 * PAD, height: h + 2 * PAD,
    background: "radial-gradient(circle at 30% 40%, #33322e 0%, transparent 40%), radial-gradient(circle at 75% 60%, #2f2e2a 0%, transparent 45%), #252421" }}>
    <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.35 }}>
      <filter id="felt"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.02" numOctaves="3" seed="4" /><feColorMatrix values="0 0 0 0 0.1  0 0 0 0 0.1  0 0 0 0 0.09  0 0 0 0.9 0" /></filter>
      <rect width="100%" height="100%" filter="url(#felt)" />
    </svg>
  </div>
);

const Pin: React.FC<{ x: number; y: number }> = ({ x, y }) => (
  <div style={{ position: "absolute", left: x - 11, top: y - 11, width: 22, height: 22, borderRadius: 11,
    background: "radial-gradient(circle at 35% 30%, #ff8a7a 0%, #d0261b 45%, #6d0f0a 100%)", boxShadow: "3px 8px 8px #0009" }} />
);

const Item: React.FC<{ it: BoardItem; a: number; src: (f: string) => string }> = ({ it, a, src }) => {
  if (a <= 0) return null;
  const base: React.CSSProperties = {
    position: "absolute", left: it.x - it.w / 2, top: it.y - it.h / 2, width: it.w, height: it.h, opacity: a,
    transform: `translateY(${-40 * (1 - a)}px) rotate(${it.rot}deg) scale(${1.18 - 0.18 * a})`,
    boxShadow: `0 ${10 + 14 * a}px ${18 + 20 * a}px #000000${a > 0.9 ? "99" : "66"}`,
  };
  const lines = it.text.split("\n");
  switch (it.kind) {
    case "photo":
      return (
        <div style={{ ...base, background: "#f1ede4", padding: "16px 16px 0", boxSizing: "border-box" }}>
          <Img src={src(it.image!)} style={{ width: "100%", height: it.h - 76, objectFit: "cover", objectPosition: "50% 22%", filter: "grayscale(1) contrast(1.08) brightness(0.95)" }} />
          <div style={{ fontFamily: HAND, fontWeight: 700, fontSize: 27, color: "#26221c", textAlign: "center", marginTop: 8, whiteSpace: "nowrap", overflow: "hidden" }}>{it.text}</div>
        </div>
      );
    case "note":
      return (
        <div style={{ ...base, background: "linear-gradient(160deg, #f5d85a 0%, #ecc942 70%, #d9b532 100%)", padding: 26, boxSizing: "border-box",
          fontFamily: HAND, fontWeight: 700, fontSize: 31, lineHeight: 1.25, color: "#2a2317", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          {lines.map((l, k) => <div key={k}>{l}</div>)}
        </div>
      );
    case "tag":
      return (
        <div style={{ ...base, height: "auto", width: "auto", minWidth: 0, left: it.x, transform: `translateX(-50%) ${base.transform}`, background: "linear-gradient(#b52a1f, #9c2218)",
          padding: "14px 30px", fontFamily: SANS, fontWeight: 800, fontSize: 27, letterSpacing: 0.5, color: "#f7ede4", whiteSpace: "nowrap",
          clipPath: "polygon(1% 4%, 99% 0, 100% 96%, 0 100%)" }}>{it.text}</div>
      );
    default:
      return (
        <div style={{ ...base, padding: "34px 28px 20px", boxSizing: "border-box", fontFamily: HAND, fontWeight: 700, fontSize: 29, lineHeight: "37px", color: "#1d2a4d",
          background: "repeating-linear-gradient(#f2eee5 0px, #f2eee5 36px, #a9c0d6 36px, #a9c0d6 37px), #f2eee5", backgroundPosition: "0 32px",
          borderTop: "3px solid #f2eee5" }}>
          <div style={{ position: "absolute", left: 0, right: 0, top: 30, height: 2, background: "#d77b74" }} />
          {lines.map((l, k) => <div key={k}>{l}</div>)}
        </div>
      );
  }
};
