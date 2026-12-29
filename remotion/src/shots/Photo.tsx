import { AbsoluteFill, Img } from "remotion";
import type { ShotProps } from "./Cards";
import { INK, MONO, PAPER, RED, SANS, clamp, ease } from "../theme";
import { TALL } from "../size";
import { TallPhoto } from "./Tall";

// One photo, or several cross-fading in turn; each drifts slowly in a dark mount. In one that stays up long the camera moves in
// ("closer", plan.mjs), smoothly: a cut to the same photo reads as the same picture shown twice. It keeps its top: a portrait's head is there, and must stay whole.
export const PhotoShot: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  if (TALL) return <TallPhoto clip={clip} t={t} D={D} src={src} />;
  const n = clip.images.length, per = D / n, [sw, sh] = clip.images[Math.min(n - 1, Math.floor(t / per))]?.size ?? [1200, 900], shrink = Math.min(1190 / sw, 800 / sh), near = clip.closer ? 1 + (clip.closer.zoom - 1) * ease(clip.closer.at, clip.closer.at + 2.6, t) : 1;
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
              transformOrigin: clip.closer ? `50% ${h > w ? 0 : 15}%` : undefined, transform: `scale(${(1.02 + 0.07 * local) * near}) translateX(${(i % 2 ? -1 : 1) * 1.5 * local}%)` }} />
          </div>
        );
      })}
      <NameLine text={clip.text} label={clip.label} t={t} left={998 - (sw * shrink) / 2} top={486 + (sh * shrink) / 2 + 26} />
    </AbsoluteFill>
  );
};

// What a picture shows, when the narration does not say it: one plain line, with no box and no bar. Most photos have none
// (tools/lib/labels.mjs). Under a photo it stands clear of the picture; over film it lies on it.
export const NameLine: React.FC<{ text: string[]; label?: string; t: number; left?: number; top?: number }> = ({ text, label, t, left = 229, top = 858 }) => {
  const line = [...text, label].filter(Boolean).join(" · ");
  return line ? <div style={{ position: "absolute", left, top, maxWidth: 1920 - left - 120, fontFamily: SANS, fontWeight: 600, fontSize: 32, lineHeight: 1.2, color: PAPER, textShadow: "0 1px 3px #000, 0 0 12px #000", opacity: ease(0.4, 0.9, t) }}>{line}</div> : null;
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
    <NameLine text={clip.text} t={t} top={900} />
  </AbsoluteFill>
);
