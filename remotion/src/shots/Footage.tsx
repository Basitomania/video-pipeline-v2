import { AbsoluteFill, OffthreadVideo } from "remotion";
import type { ShotProps } from "./Cards";
import { MONO, PAPER, clamp, ease } from "../theme";
import { NameLine } from "./Photo";
import { SAFE_TOP, TALL } from "../size";
import { TallFootage } from "./Tall";

// Archive film (cut by tools/assets/footage.mjs): the whole frame at full height (old 4:3 film is pillarboxed
// rather than cropped and enlarged), in black and white with a little more contrast, a slow push, film grain and
// a vignette, the scene's own line, if it has one, bottom left. A clip shorter than its scene plays
// slower (down to half speed) rather than running out. What kind of film it is ("Period film, Panama, 1906") stands in a tag
// of its own, so that nobody takes it for the event. Film of today ("modern": true on its entry in assets.json) is in colour, without grain, and fills the frame.
const Tag: React.FC<{ text: string; t: number; top: number; left: number }> = ({ text, t, top, left }) => (
  <div style={{ position: "absolute", left, top, fontFamily: MONO, fontWeight: 700,
    fontSize: 24, letterSpacing: 2.5, color: PAPER, textTransform: "uppercase", textShadow: "0 1px 3px #000, 0 0 12px #000", opacity: ease(0.3, 0.7, t) }}>{text}</div>
);
export const FootageShot: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  const f = clip.footage!;
  if (TALL) return <><TallFootage clip={clip} t={t} D={D} src={src} />{f.label && <Tag text={f.label} t={t} top={SAFE_TOP - 50} left={60} />}</>;
  const rate = clamp(f.seconds / Math.max(D, 0.1), 0.5, 1);
  const u = clamp(t / Math.max(D, 1), 0, 1);
  return (
    <AbsoluteFill style={{ background: "#0a0908", overflow: "hidden", opacity: ease(0, 0.4, t) }}>
      <AbsoluteFill style={{ transform: `scale(${1.0 + 0.04 * u})` }}>
        <OffthreadVideo src={src(f.file)} muted playbackRate={rate}
          style={{ width: "100%", height: "100%", objectFit: f.modern ? "cover" : "contain", filter: f.modern ? undefined : "grayscale(1) contrast(1.12) brightness(0.96)" }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 75% 70% at 50% 45%, transparent 50%, #000000b0 100%)" }} />
      {!f.modern && <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.12 }}>
        <filter id="fgrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#fgrain)" />
      </svg>}
      <NameLine text={clip.text} label={clip.label} t={t} />
      {f.label && <Tag text={f.label} t={t} top={clip.chapter ? 250 : 56} left={229} />}
    </AbsoluteFill>
  );
};
