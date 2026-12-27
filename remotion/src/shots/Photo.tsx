import { AbsoluteFill, Img } from "remotion";
import type { ShotProps } from "./Cards";
import { GOLD, HEAVY, INK, MONO, PAPER, RED, SANS, SIDE, clamp, ease } from "../theme";
import { TALL } from "../size";
import { TallPhoto } from "./Tall";

// One photo, or several cross-fading in turn; each drifts slowly in a dark mount. One that stays up long is cut to a closer look at it
// ("closer", plan.mjs) that keeps its top: a portrait's head is there, and must stay whole.
export const PhotoShot: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  if (TALL) return <TallPhoto clip={clip} t={t} D={D} src={src} />;
  const n = clip.images.length, per = D / n, near = clip.closer && t >= clip.closer.at ? clip.closer.zoom : 1;
  return (
    <AbsoluteFill>
      {clip.images.map((im, i) => {
        const t0 = i * per, local = clamp((t - t0) / per, 0, 1);
        const a = (i === 0 ? 1 : ease(t0 - 0.3, t0 + 0.4, t)) * (i === n - 1 ? 1 : 1 - ease(t0 + per - 0.3, t0 + per + 0.4, t));
        if (a <= 0) return null;
        const [w, h] = im.size ?? [1200, 900];
        const fit = Math.min(1190 / w, 800 / h);
        const fw = w * fit, fh = h * fit;
        return (
          <div key={im.file} style={{ position: "absolute", left: 998 - fw / 2, top: 486 - fh / 2, width: fw, height: fh, opacity: a,
            boxShadow: "0 0 0 14px #0b0a08, 0 20px 60px #000c", overflow: "hidden" }}>
            <Img src={src(im.file)} style={{ width: "100%", height: "100%", objectFit: "cover", filter: "sepia(0.25) contrast(1.05)",
              transformOrigin: near > 1 ? `50% ${h > w ? 0 : 15}%` : undefined, transform: `scale(${(1.02 + 0.07 * local) * near}) translateX(${(i % 2 ? -1 : 1) * 1.5 * local}%)` }} />
          </div>
        );
      })}
      <NameCard text={clip.text} label={clip.label} t={t} color={clip.tints?.[0]} />
    </AbsoluteFill>
  );
};

export const NameCard: React.FC<{ text: string[]; label?: string; t: number; color?: string | null }> = ({ text, label, t, color }) => {
  const [name, sub] = text;
  if (!name) return null;
  const la = ease(0.4, 0.9, t), slide = 40 * (1 - ease(0.4, 0.9, t));
  return (
    <div style={{ position: "absolute", left: 229 - slide, top: 824, opacity: la }}>
      <div style={{ display: "inline-block", background: INK, borderLeft: `8px solid ${SIDE[color ?? ""] ?? GOLD}`, padding: "12px 34px 16px 26px",
        fontFamily: HEAVY, fontWeight: 900, fontSize: 46, color: PAPER }}>{name}</div>
      {[sub, label].filter(Boolean).map((s, j) => (
        <div key={j} style={{ fontFamily: MONO, fontWeight: 700, fontSize: 24, letterSpacing: 3, color: PAPER, textTransform: "uppercase",
          marginTop: j ? 8 : 18, textShadow: "0 2px 10px #000", opacity: ease(0.7, 1.1, t) }}>{s}</div>
      ))}
    </div>
  );
};

// Until the real photo is sourced: a framed plate naming exactly what is needed.
export const Placeholder: React.FC<ShotProps> = ({ clip, t }) => (
  <AbsoluteFill>
    <div style={{ position: "absolute", left: TALL ? 60 : 340, top: TALL ? 330 : 106, width: TALL ? 960 : 1240, height: 760, background: "linear-gradient(135deg, #5b4c38, #2a231b)",
      boxShadow: "0 0 0 16px #1d1a15", opacity: ease(0, 0.5, t), padding: "40px 60px" }}>
      <div style={{ display: "inline-block", background: INK, borderLeft: `6px solid ${RED}`, padding: "8px 20px",
        fontFamily: MONO, fontWeight: 700, fontSize: 22, letterSpacing: 3, color: PAPER }}>ARCHIVE PHOTO TO SOURCE</div>
      <div style={{ fontFamily: SANS, fontSize: 28, lineHeight: 1.35, color: "#f4ebd4bb", marginTop: 40, maxWidth: 1080 }}>{clip.asset}</div>
    </div>
    <NameCard text={clip.text} t={t} />
  </AbsoluteFill>
);
