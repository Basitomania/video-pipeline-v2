import { AbsoluteFill, Img, OffthreadVideo } from "remotion";
import type { Clip } from "../types";
import { DIM, GOLD, HEAVY, INK, MONO, PAPER, RED, SANS, SIDE, clamp, ease } from "../theme";
import { H, SAFE_TOP, W, fitWord } from "../size";

// Layouts a Short needs of its own; the other shots only change their measurements (../size.ts).
type Props = { clip: Clip; t: number; D: number; src: (f: string) => string };

// A photo fills the screen. An upright one is simply enlarged; a wide one keeps its whole width, larger than the frame
// and travelling slowly across it, over a soft dark copy of itself.
export const TallPhoto: React.FC<Props> = ({ clip, t, D, src }) => {
  const n = clip.images.length, per = D / n;
  return (
    <AbsoluteFill style={{ background: "#0a0908", overflow: "hidden" }}>
      {clip.images.map((im, i) => {
        const t0 = i * per, u = clamp((t - t0) / Math.max(per, 0.1), 0, 1);
        const a = (i === 0 ? ease(0, 0.35, t) : ease(t0 - 0.3, t0 + 0.4, t)) * (i === n - 1 ? 1 : 1 - ease(t0 + per - 0.3, t0 + per + 0.4, t));
        if (a <= 0) return null;
        const [w, h] = im.size ?? [900, 1200], look = "sepia(0.22) contrast(1.08)";
        if (w / h < 0.95) {
          return <Img key={im.file} src={src(im.file)} style={{ position: "absolute", width: W, height: H, objectFit: "cover", objectPosition: "50% 22%", opacity: a, filter: look,
            transform: `scale(${1.02 + 0.12 * u})`, transformOrigin: "50% 32%" }} />;
        }
        const fh = Math.min(1000, (W * 1.7 * h) / w), fw = (fh * w) / h, room = Math.max(0, fw - W);
        return (
          <AbsoluteFill key={im.file} style={{ opacity: a }}>
            <Img src={src(im.file)} style={{ position: "absolute", inset: -60, width: W + 120, height: H + 120, objectFit: "cover", filter: "sepia(0.3) brightness(0.32) blur(26px)" }} />
            <div style={{ position: "absolute", left: -room * (i % 2 ? 0.85 - 0.7 * u : 0.15 + 0.7 * u), top: H * 0.42 - fh / 2, width: fw, height: fh, overflow: "hidden", boxShadow: "0 30px 90px #000c" }}>
              <Img src={src(im.file)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: look, transform: `scale(${1.02 + 0.05 * u})` }} />
            </div>
          </AbsoluteFill>
        );
      })}
      <Shade />
      <TallName text={clip.text} label={clip.label} t={t} color={clip.tints?.[0]} />
    </AbsoluteFill>
  );
};

// Old film (4:3) at nearly its full width, over a dark blurred copy.
export const TallFootage: React.FC<Props> = ({ clip, t, D, src }) => {
  const f = clip.footage!, rate = clamp(f.seconds / Math.max(D, 0.1), 0.5, 1), u = clamp(t / Math.max(D, 1), 0, 1), look = "grayscale(1) contrast(1.12) brightness(0.98)";
  return (
    <AbsoluteFill style={{ background: "#0a0908", overflow: "hidden", opacity: ease(0, 0.3, t) }}>
      <OffthreadVideo src={src(f.file)} muted playbackRate={rate} style={{ position: "absolute", inset: -60, width: W + 120, height: H + 120, objectFit: "cover", filter: "grayscale(1) brightness(0.3) blur(26px)" }} />
      <OffthreadVideo src={src(f.file)} muted playbackRate={rate} style={{ position: "absolute", left: -W * 0.08, top: H * 0.4 - W * 0.435, width: W * 1.16, height: W * 0.87, objectFit: "cover", filter: look, transform: `scale(${1 + 0.05 * u})` }} />
      <Shade />
      <TallName text={clip.text} label={clip.label} t={t} color={clip.tints?.[0]} />
    </AbsoluteFill>
  );
};

// Dark at the top and behind the captions, so white words read on any picture.
export const Shade: React.FC = () => (
  <AbsoluteFill style={{ background: "linear-gradient(180deg, #000000a6 0%, transparent 20%, transparent 48%, #000000b8 70%, #000000e6 100%)" }} />
);

const TallName: React.FC<{ text: string[]; label?: string; t: number; color?: string | null }> = ({ text, label, t, color }) => {
  const [name, sub] = text;
  if (!name) return null;
  const a = ease(0.3, 0.75, t);
  return (
    <div style={{ position: "absolute", left: 60 - 40 * (1 - a), bottom: H - 1270, width: 900, opacity: a }}>
      <div style={{ display: "inline-block", background: INK, borderLeft: `10px solid ${SIDE[color ?? ""] ?? GOLD}`, padding: "14px 32px 18px 26px", fontFamily: HEAVY, fontWeight: 900, fontSize: fitWord(name, 56, 820), lineHeight: 1.12, color: PAPER }}>{name}</div>
      {[sub, label].filter(Boolean).map((s, j) => (
        <div key={j} style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 2, color: PAPER, textTransform: "uppercase", marginTop: j ? 8 : 16, textShadow: "0 2px 12px #000, 0 0 4px #000", opacity: ease(0.6, 1, t) }}>{s}</div>
      ))}
    </div>
  );
};

// A timeline that runs down the screen, one date under the next.
export const TallTimeline: React.FC<Props> = ({ clip, t, D }) => {
  const items = clip.text.filter((s) => !/^source:/i.test(s.trim())), y0 = 470, y1 = 1190, x = 150;
  const step = items.length > 1 ? Math.min(330, (y1 - y0) / (items.length - 1)) : 0, top = items.length > 1 ? (y0 + y1) / 2 - (step * (items.length - 1)) / 2 : 780;
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: x - 3, top: top - 90, width: 6, height: (step * (items.length - 1) + 180) * ease(0.1, Math.min(D * 0.7, 3), t), background: `linear-gradient(${DIM}00, ${DIM} 12%, ${DIM} 88%, ${DIM}00)` }} />
      {items.map((s, i) => {
        const at = 0.35 + i * Math.min(1.5, (D - 1.2) / items.length), a = ease(at, at + 0.4, t), k = s.indexOf(":"), [head, rest] = k > 0 ? [s.slice(0, k), s.slice(k + 1).trim()] : [s, ""];
        return (
          <div key={i} style={{ position: "absolute", left: x, top: top + i * step, opacity: a, transform: `translateX(${24 * (1 - a)}px)` }}>
            <div style={{ position: "absolute", left: -21, top: -21, width: 42, height: 42, borderRadius: 21, background: clip.tints ? SIDE[clip.tints[clip.text.indexOf(s)] ?? "plain"] : i === items.length - 1 ? RED : GOLD, boxShadow: "0 0 0 10px #15141299" }} />
            <div style={{ position: "absolute", left: 66, top: -34, width: 780 }}>
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 40, letterSpacing: 2, color: GOLD, textTransform: "uppercase" }}>{head}</div>
              {rest && <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 54, lineHeight: 1.14, color: PAPER, marginTop: 6, textWrap: "balance" }}>{rest}</div>}
            </div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// Captions for watching without sound: two or three words at a time, large, the one being spoken in gold.
type Word = { text: string; start: number; end: number };
export function chunk(words: Word[]): Word[][] {
  const out: Word[][] = [];
  for (const w of words) {
    const last = out.at(-1), said = last?.map((x) => x.text).join(" ") ?? "", prev = last?.at(-1);
    const full = !last || last.length >= 3 || said.length + w.text.length > 17 || /[.!?,;:]["'”’]?$/.test(prev!.text) || w.start - prev!.end > 0.45;
    if (full) out.push([w]); else last.push(w);
  }
  return out;
}
export const TallCaptions: React.FC<{ words: Word[]; t: number }> = ({ words, t }) => {
  const all = chunk(words), i = all.findIndex((c, k) => (k === 0 || t >= c[0].start) && t < (all[k + 1]?.[0].start ?? Infinity) && t < c.at(-1)!.end + 0.5);
  if (i < 0) return null;
  const c = all[i], a = i === 0 ? 1 : ease(c[0].start, c[0].start + 0.1, t), line = c.map((w) => w.text).join(" "), size = Math.min(92, Math.floor(930 / (Math.max(line.length, 8) * 0.56)));
  return (
    <div style={{ position: "absolute", left: 60, right: 60, top: 1318, height: 150, display: "flex", alignItems: "center", justifyContent: "center", gap: size * 0.26, transform: `scale(${0.92 + 0.08 * a})`,
      fontFamily: SANS, fontWeight: 800, fontSize: size, letterSpacing: -0.5, whiteSpace: "nowrap" }}>
      {c.map((w, k) => {
        const on = t >= w.start && t < (c[k + 1]?.start ?? Infinity);
        return <span key={k} style={{ color: on ? GOLD : "#ffffff", WebkitTextStroke: "14px #0b0a08", paintOrder: "stroke fill", textShadow: "0 8px 26px #000" }}>{w.text}</span>;
      })}
    </div>
  );
};

// The source of a picture, small, under the app's header.
export const TallCredit: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ position: "absolute", left: 60, top: SAFE_TOP - 46, maxWidth: 900, fontFamily: MONO, fontSize: 19, letterSpacing: 0.5, color: "#d9d4c8cc", textShadow: "0 1px 6px #000, 0 0 3px #000",
    whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{text.replace(/&amp;/g, "&")}</div>
);
