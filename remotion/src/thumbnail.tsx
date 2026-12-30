import { useLayoutEffect, useRef, useState } from "react";
import { AbsoluteFill, Composition, Img, continueRender, delayRender, registerRoot, staticFile } from "remotion";
import type { Clip } from "./types";
import { GOLD, RED, SIDE } from "./theme";
import { TerrainShot } from "./shots/Terrain";
import { MapShot } from "./shots/Map";

// Thumbnails, rendered as stills by tools/package.mjs. Its own entry point, so changing a design never touches the
// film's shots (segments.mjs fingerprints the code behind each one). Three designs, all made of the film's own pictures:
//   person    someone lifted off their photo, over a map, a 3D scene or a plain dark ground; words beside them. With "pins", the ground
//             is a bright map and those places are circled on it, under the words (tools/lib/thumbmap.mjs draws it and finds the room)
//   scene     a 3D scene, a map or a photo filling the frame; words over its quiet side
//   document  the real page filling the frame, its quoted words marked and big enough to read; words along the bottom
// Words are few and huge: a thumbnail is mostly seen about 170 to 320 pixels wide. The lower right corner stays
// clear, because YouTube puts the length there.
// "Upright" is the one design for a Short (1080x1920), rendered by tools/lib/short-thumb.mjs with --props format "tall", which
// makes the maps draw themselves upright too.
export type Thumb = {
  layout: "person" | "scene" | "document"; lines: string[]; accent: number;   // which line is on the coloured block
  side: "left" | "right";                                                       // where the words go
  cutout?: string; image?: string; page?: string; pageSize?: [number, number]; boxes?: number[][];
  pins?: { x: number; y: number }[]; ring?: number; at?: { left: number; top: number; width: number }; free?: number[];   // the circled places, where the person stands, and the width free beside them, per 20 pixels of height
  map?: Clip | null; color?: "red" | "gold" | "blue" | "green" | "plain"; focusY?: number;
};
const W = 1920, H = 1080;
// The colour of the block, the rule and a plain ground: a side's, else red or gold as before.
const BLOCK: Record<string, { on: string; ink: string; glow: string }> = {
  red: { on: RED, ink: "#fff", glow: "radial-gradient(circle at 62% 40%, #7c2619, #170b08 75%)" }, gold: { on: GOLD, ink: "#15120a", glow: "radial-gradient(circle at 60% 40%, #6b5417, #15110a 75%)" },
  blue: { on: "#1f7fe8", ink: "#fff", glow: "radial-gradient(circle at 62% 40%, #1a4675, #080d15 75%)" }, green: { on: SIDE.green, ink: "#07150f", glow: "radial-gradient(circle at 62% 40%, #1c5a47, #07120e 75%)" },
  plain: { on: "#f1ece2", ink: "#15120a", glow: "radial-gradient(circle at 62% 40%, #4a453b, #100f0d 75%)" },
};
const block = (th: Thumb) => BLOCK[th.color ?? "red"] ?? BLOCK.red;
const FONT = '"Avenir Next Condensed", "HelveticaNeue-CondensedBlack", "Arial Narrow", Impact, sans-serif';

// The circled places of a map picture, brighter inside.
const Circles: React.FC<{ pins: { x: number; y: number }[]; r: number; pic: string; w: number; h: number; on: string; glow?: number }> = ({ pins, r, pic, w, h, on, glow = 1.75 }) => <>
  {pins.map((p, i) => <div key={i} style={{ position: "absolute", left: p.x - r, top: p.y - r, width: 2 * r, height: 2 * r, borderRadius: "50%", overflow: "hidden" }}>
    <Img src={pic} style={{ position: "absolute", left: r - p.x, top: r - p.y, width: w, height: h, maxWidth: "none", filter: `saturate(1.3) brightness(${glow})` }} /></div>)}
  {pins.map((p, i) => <div key={`r${i}`} style={{ position: "absolute", left: p.x - r - 8, top: p.y - r - 8, width: 2 * r + 16, height: 2 * r + 16, boxSizing: "border-box", borderRadius: "50%", border: `17px solid ${on}`, filter: "drop-shadow(0 0 8px #000c)" }} />)}
</>;

// The film's own map without its names, stamp and credit: drawn a little larger, so the strip that carries them is cut off.
const Ground: React.FC<{ th: Thumb; src: (f: string) => string }> = ({ th, src }) => {
  if (th.map?.map) {
    const m = { ...th.map.map, places: [], regions: [], lines: [], arrows: [], label: "", dive: undefined, one: undefined, fills: (th.map.map.fills ?? []).map((f) => ({ ...f, label: "", at: f.gone ? 1e6 : -2, until: null })) };
    const clip = { ...th.map, map: m, text: [], credit: "", chapter: null } as Clip, P = m.terrain ? TerrainShot : MapShot;
    // Filling the frame, the country sits high, above its words.
    return <AbsoluteFill style={{ transform: th.layout === "scene" ? "translateY(-11%) scale(1.24)" : "scale(1.24)", transformOrigin: "50% 100%", filter: "saturate(1.4) brightness(1.5) contrast(1.06)" }}><P clip={clip} t={30} D={30} src={src} /></AbsoluteFill>;
  }
  // A bright map and its circled places: dimmer behind the words, brighter inside each circle.
  if (th.pins && th.image) {
    const pic = src(th.image), left = th.side === "left";
    return <AbsoluteFill>
      <Img src={pic} style={{ position: "absolute", width: W, height: H, filter: "saturate(1.15) brightness(1.02) contrast(1.05)" }} />
      <AbsoluteFill style={{ background: "linear-gradient(180deg, #00000078 0%, #00000058 40%, transparent 56%)" }} />
      <AbsoluteFill style={{ background: `linear-gradient(${left ? "90deg" : "270deg"}, transparent 45%, #00000060 75%, #00000090)` }} />
      <Circles pins={th.pins} r={th.ring ?? 60} pic={pic} w={W} h={H} on={block(th).on} />
    </AbsoluteFill>;
  }
  if (th.image) return <Img src={src(th.image)} style={{ position: "absolute", width: "100%", height: "100%", objectFit: "cover", objectPosition: `50% ${th.focusY ?? 45}%`,
    filter: th.layout === "scene" ? "contrast(1.12) saturate(1.2) brightness(1.12)" : "brightness(0.5) saturate(0.8) blur(5px)" }} />;
  return <AbsoluteFill style={{ background: block(th).glow }} />;
};

// Each line as large as its space allows, so short lines shout.
const Words: React.FC<{ th: Thumb; width: number; row?: boolean }> = ({ th, width, row }) => {
  const box = useRef<HTMLDivElement>(null), [size, setSize] = useState<number[] | null>(null), [handle] = useState(() => delayRender("words"));
  useLayoutEffect(() => {
    const c = document.createElement("canvas").getContext("2d")!; c.font = `900 200px ${FONT}`;
    if (row) { // one line of words along the bottom
      const total = th.lines.reduce((a, l, i) => a + c.measureText(l).width + (i === th.accent ? 70 : 0) + (i ? 46 : 0), 0);
      setSize(th.lines.map(() => Math.floor(Math.min(290, (200 * width) / total)))); continueRender(handle); return;
    }
    if (th.free) { // beside someone, above the circles: each line takes the width that is free at its own height
      const share = (510 - 14 * (th.lines.length - 1)) / th.lines.length; let top = 46;
      setSize(th.lines.map((l, i) => {
        const room = Math.min(...th.free!.slice(Math.floor(top / 20), Math.ceil((top + share) / 20))) - 74 - 44 - (i === th.accent ? 70 : 0);
        const s = Math.floor(Math.max(60, Math.min(330, share / 0.96, (200 * room) / c.measureText(l.toUpperCase()).width))); top += s * 0.92 + 14 + (i === th.accent ? 12 : 0); return s;
      })); continueRender(handle); return;
    }
    const fit = th.lines.map((l, i) => Math.min(330, (200 * (width - (i === th.accent ? 70 : 0))) / c.measureText(l).width));
    const tall = fit.reduce((a, b) => a + b * 0.98, 0), room = H * 0.82;
    setSize(fit.map((s) => Math.floor(s * Math.min(1, room / tall)))); continueRender(handle);
  }, []);
  return (
    <div ref={box} style={{ position: "absolute", display: "flex", ...(row ? { left: 66, bottom: 62, width, flexDirection: "row", gap: 46, alignItems: "center" }
      : { top: th.free ? 46 : 0, bottom: 0, [th.side]: 74, width, flexDirection: "column", justifyContent: th.free ? "flex-start" : "center", gap: 14, alignItems: th.side === "left" ? "flex-start" : "flex-end" }) }}>
      {size && th.lines.map((l, i) => (
        <div key={i} style={{ fontFamily: FONT, fontWeight: 900, fontSize: size[i], lineHeight: 0.92, letterSpacing: -1, whiteSpace: "nowrap", textTransform: "uppercase",
          ...(i === th.accent ? { background: block(th).on, color: block(th).ink, padding: "10px 34px 2px", transform: "rotate(-1.6deg)", boxShadow: "0 14px 40px #000b" }
            : { color: "#fff", textShadow: "0 5px 0 #0009, 0 0 46px #000, 0 10px 30px #000d" }) }}>{l}</div>
      ))}
    </div>
  );
};

const Thumbnail: React.FC<{ project: string; thumb: Thumb | null }> = ({ project, thumb: th }) => {
  if (!th) return null;
  const src = (f: string) => staticFile(`${project}/${f}`), left = th.side === "left";
  const shade = (from: string, to: string) => `linear-gradient(${left ? "90deg" : "270deg"}, ${from} 0%, ${to} 62%, transparent 82%)`;
  // The page is enlarged until its marked words can be read in the picture; they sit in the middle, above the title words.
  const [pw, ph] = th.pageSize ?? [1, 1], marks = th.boxes ?? [], first = marks[0];
  const k = first ? Math.min(8000 / pw, Math.max(2100 / pw, 118 / (first[3] - first[1])), (W * 0.62) / (first[2] - first[0])) : 2100 / pw, page = th.page ? { w: pw * k, h: ph * k, k } : null;
  const cx = first ? ((first[0] + first[2]) / 2) * k : pw * k * 0.5, mid = first ? ((first[1] + first[3]) / 2) * k : ph * k * 0.4;
  const row = th.layout === "document" || (th.layout === "scene" && !!th.map);
  return (
    <AbsoluteFill style={{ background: "#0b0a08", overflow: "hidden" }}>
      <Ground th={th} src={src} />
      {page && (
        <div style={{ position: "absolute", left: W * 0.5 - cx, top: H * 0.33 - mid, width: page.w, height: page.h, transform: `perspective(2600px) rotateX(10deg) rotate(-3deg)`,
          transformOrigin: `${cx}px ${mid}px`, boxShadow: "0 40px 120px #000" }}>
          <Img src={src(th.page!)} style={{ width: "100%", height: "100%", filter: "sepia(0.55) contrast(1.3) brightness(0.92)" }} />
          {marks.map((b, i) => <div key={i} style={{ position: "absolute", left: b[0] * k - 14, top: b[1] * k - 5, width: (b[2] - b[0]) * k + 28, height: (b[3] - b[1]) * k + 10, background: "#ffd21fe0", mixBlendMode: "multiply" }} />)}
          <AbsoluteFill style={{ background: "#f2dcae", mixBlendMode: "multiply" }} />
        </div>
      )}
      {!th.pins && <AbsoluteFill style={{ background: row ? "linear-gradient(0deg, #000000f2 0%, #000000c0 24%, transparent 48%)" : shade(th.layout === "scene" ? "#000000d9" : "#000000a8", th.layout === "scene" ? "#0000007a" : "#00000040") }} />}
      {!th.pins && <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 46%, transparent 52%, #000000b0 100%)" }} />}
      {th.cutout && (
        <Img src={src(th.cutout)} style={{ position: "absolute", ...(th.at ? { ...th.at, maxWidth: "none" } : { bottom: -6, [left ? "right" : "left"]: -10, height: H * 0.965, maxWidth: W * 0.64, objectFit: "contain", objectPosition: left ? "100% 100%" : "0% 100%" }),
          filter: `grayscale(0.55) ${th.at ? "contrast(1.1)" : "contrast(1.18) brightness(1.12)"} drop-shadow(0 0 2px #fff6e2) drop-shadow(0 0 3px #fff6e2) drop-shadow(0 0 60px #000)` }} />
      )}
      <Words th={th} width={row ? W * 0.7 : th.layout === "scene" ? W * 0.56 : W * 0.5} row={row} />
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 12, background: block(th).on }} />
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- a Short's, upright
// The picture stands low, under its words, and runs out into a blurred copy of itself, so no edge or empty strip shows. The apps
// cover the top and the bottom of the frame, and a profile page cuts both off: the words stay between. As on a film's, someone can be
// lifted off their photo and stand in front, and a bright map with circled places ("pins") can take the picture's place.
export type Tall = {
  lines: string[]; accent: number; color?: Thumb["color"]; image?: string; size?: [number, number]; boxes?: number[][]; map?: Clip | null;
  cutout?: string; at?: { left: number; top: number; width: number }; pins?: { x: number; y: number }[]; ring?: number; wide?: boolean; arcs?: number[][];   // wide: circles on land rather than islands; arcs: which two of them an arrow joins
  zoom?: number; x?: number; y?: number; down?: number;   // how large, which part of what is cut off stays (0 to 100 across and down), and where its top edge is (0 to 1 of the frame)
};
const TW = 1080, TH = 1920;
const fade = (from: number, to: number, end?: number) => `linear-gradient(180deg, transparent ${from}%, #000 ${to}%${end ? `, #000 ${end}%, transparent 100%` : ""})`;

// An arrow from the edge of one circle to the edge of the other, bent upwards.
const Bow: React.FC<{ a: { x: number; y: number }; b: { x: number; y: number }; gap: number }> = ({ a, b, gap }) => {
  const d = Math.hypot(b.x - a.x, b.y - a.y), m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - d * 0.3 }; if (d < gap * 2 + 60) return null;
  const from = (p: typeof a) => { const l = Math.hypot(m.x - p.x, m.y - p.y); return { x: p.x + ((m.x - p.x) / l) * gap, y: p.y + ((m.y - p.y) / l) * gap }; }, s = from(a), e = from(b), t = Math.atan2(e.y - m.y, e.x - m.x);
  const wing = (turn: number) => `${e.x - 52 * Math.cos(t + turn)},${e.y - 52 * Math.sin(t + turn)}`;
  return <><path d={`M${s.x},${s.y} Q${m.x},${m.y} ${e.x - 26 * Math.cos(t)},${e.y - 26 * Math.sin(t)}`} fill="none" stroke="#fff" strokeWidth={16} strokeLinecap="round" /><polygon points={`${e.x},${e.y} ${wing(0.5)} ${wing(-0.5)}`} fill="#fff" stroke="#fff" strokeWidth={6} strokeLinejoin="round" /></>;
};

const TallGround: React.FC<{ th: Tall; src: (f: string) => string }> = ({ th, src }) => {
  if (th.map?.map) {   // as it stands at the end of its shot, with its names, without its title and notes
    const rough = !!th.map.map.terrain, P = rough ? TerrainShot : MapShot, D = th.map.frames / 30, clip = { ...th.map, map: { ...th.map.map, label: "" }, text: [], credit: "", chapter: null } as Clip;
    const z = th.zoom ?? 1, shot = <P clip={clip} t={D - 0.05} D={D} src={src} />, bright = "saturate(1.5) brightness(1.6) contrast(1.1)";
    return <><AbsoluteFill style={{ transform: "scale(1.15)", filter: "blur(30px) saturate(1.4) brightness(1.2)" }}>{shot}</AbsoluteFill>
      <div style={{ position: "absolute", left: (-(z - 1) * TW * (th.x ?? 50)) / 100, top: (th.down ?? 0.12) * TH, width: TW, height: TH, transform: `scale(${z})`, transformOrigin: "0 0", filter: bright, WebkitMaskImage: rough ? fade(11, 20) : fade(0, 9) }}>{shot}</div></>;
  }
  if (th.pins && th.image) {
    const pic = src(th.image), r = th.ring ?? 80;
    return <AbsoluteFill><Img src={pic} style={{ position: "absolute", width: TW, height: TH, filter: "saturate(1.15) brightness(1.02) contrast(1.05)" }} />
      <Circles pins={th.pins} r={r} pic={pic} w={TW} h={TH} on={block(th as unknown as Thumb).on} glow={th.wide ? 1.2 : undefined} />
      <svg width={TW} height={TH} style={{ position: "absolute", filter: "drop-shadow(0 0 8px #000c)" }}>{(th.arcs ?? []).map(([a, b], i) => <Bow key={i} a={th.pins![a]} b={th.pins![b]} gap={r + 24} />)}</svg></AbsoluteFill>;
  }
  if (!th.image || !th.size) return <AbsoluteFill style={{ background: block(th as unknown as Thumb).glow }} />;
  // A picture made for the frame fills it; any other covers the part under the words.
  const [w, h] = th.size, whole = w / h < 0.6, top = (th.down ?? (whole ? 0 : 0.36)) * TH, room = TH - top;
  const k = (whole ? TW / w : Math.max(TW / w, room / h)) * (th.zoom ?? 1), pw = w * k, ph = h * k, left = ((TW - pw) * (th.x ?? 50)) / 100, up = ph > room ? ((ph - room) * (th.y ?? (whole ? 0 : w > h ? 40 : 0))) / 100 : 0;
  return <>
    <Img src={src(th.image)} style={{ position: "absolute", left: -80, top: -80, width: TW + 160, height: TH + 160, maxWidth: "none", objectFit: "cover", filter: "blur(40px) saturate(1.2) brightness(0.7)" }} />
    <div style={{ position: "absolute", left: 0, top, width: TW, height: Math.min(room, ph), overflow: "hidden", WebkitMaskImage: top > 0 ? fade(0, 14, ph < room - 2 ? 84 : undefined) : undefined }}>
      <Img src={src(th.image)} style={{ position: "absolute", left, top: -up, width: pw, height: ph, maxWidth: "none", filter: "saturate(1.25) contrast(1.12) brightness(1.06)" }} />
      {(th.boxes ?? []).map((b, i) => <div key={i} style={{ position: "absolute", left: left + b[0] * k - 8, top: b[1] * k - up - 3, width: (b[2] - b[0]) * k + 16, height: (b[3] - b[1]) * k + 6, background: "#ffd21fe0", mixBlendMode: "multiply" }} />)}
    </div></>;
};

const Upright: React.FC<{ project: string; thumb: Tall | null }> = ({ project, thumb: th }) => {
  const [size, setSize] = useState<number[] | null>(null), [handle] = useState(() => delayRender("words")), on = block((th ?? {}) as unknown as Thumb);
  useLayoutEffect(() => {
    const c = document.createElement("canvas").getContext("2d")!, lines = th?.lines ?? [], most = lines.length > 2 ? 215 : 270; c.font = `900 200px ${FONT}`;
    const fit = lines.map((l, i) => Math.min(most, (200 * (TW - 120 - (i === th!.accent ? 70 : 0))) / c.measureText(l.toUpperCase()).width));
    // Above a person or circles the words end where those begin (TALL_WORDS_END in tools/lib/thumbmap.mjs).
    const high = fit.reduce((a, b) => a + b * 0.92, 0), room = 760 - 300 - 16 * (lines.length - 1) - 16 - 24;
    setSize(fit.map((s) => Math.floor(th?.cutout || th?.pins ? s * Math.min(1, room / high) : s))); continueRender(handle);
  }, []); // eslint-disable-line
  if (!th) return null;
  return (
    <AbsoluteFill style={{ background: "#0b0a08", overflow: "hidden" }}>
      <TallGround th={th} src={(f) => staticFile(`${project}/${f}`)} />
      <AbsoluteFill style={{ background: `linear-gradient(180deg, #000000c0 0%, #00000080 ${th.pins ? 28 : 34}%, transparent ${th.pins ? 41 : 54}%, transparent 78%, #000000a0 100%)` }} />
      {th.cutout && th.at && <Img src={staticFile(`${project}/${th.cutout}`)} style={{ position: "absolute", ...th.at, maxWidth: "none", filter: "grayscale(0.55) contrast(1.1) drop-shadow(0 0 2px #fff6e2) drop-shadow(0 0 3px #fff6e2) drop-shadow(0 0 60px #000)" }} />}
      <div style={{ position: "absolute", left: 60, right: 60, top: 300, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 16 }}>
        {size && th.lines.map((l, i) => <div key={i} style={{ fontFamily: FONT, fontWeight: 900, fontSize: size[i], lineHeight: 0.92, letterSpacing: -1, whiteSpace: "nowrap", textTransform: "uppercase",
          ...(i === th.accent ? { background: on.on, color: on.ink, padding: "12px 34px 4px", transform: "rotate(-1.6deg)", boxShadow: "0 14px 40px #000b" } : { color: "#fff", textShadow: "0 5px 0 #0009, 0 0 46px #000, 0 10px 30px #000d" }) }}>{l}</div>)}
      </div>
    </AbsoluteFill>
  );
};

registerRoot(() => <>
  <Composition id="Thumbnail" component={Thumbnail} width={W} height={H} fps={30} durationInFrames={1} defaultProps={{ project: "", thumb: null as Thumb | null }} />
  <Composition id="Upright" component={Upright} width={TW} height={TH} fps={30} durationInFrames={1} defaultProps={{ project: "", thumb: null as Tall | null }} />
</>);
