import { AbsoluteFill, OffthreadVideo } from "remotion";
import type { ShotProps } from "./Cards";
import { clamp, ease } from "../theme";
import { NameCard } from "./Photo";
import { TALL } from "../size";
import { TallFootage } from "./Tall";

// Archive film (cut by tools/assets/footage.mjs): the whole frame at full height (old 4:3 film is pillarboxed
// rather than cropped and enlarged), in black and white with a little more contrast, a slow push, film grain and
// a vignette, the scene's name card bottom left. A clip shorter than its scene plays
// slower (down to half speed) rather than running out.
export const FootageShot: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  if (TALL) return <TallFootage clip={clip} t={t} D={D} src={src} />;
  const f = clip.footage!;
  const rate = clamp(f.seconds / Math.max(D, 0.1), 0.5, 1);
  const u = clamp(t / Math.max(D, 1), 0, 1);
  return (
    <AbsoluteFill style={{ background: "#0a0908", overflow: "hidden", opacity: ease(0, 0.4, t) }}>
      <AbsoluteFill style={{ transform: `scale(${1.0 + 0.04 * u})` }}>
        <OffthreadVideo src={src(f.file)} muted playbackRate={rate}
          style={{ width: "100%", height: "100%", objectFit: "contain", filter: "grayscale(1) contrast(1.12) brightness(0.96)" }} />
      </AbsoluteFill>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 75% 70% at 50% 45%, transparent 50%, #000000b0 100%)" }} />
      <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.12 }}>
        <filter id="fgrain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#fgrain)" />
      </svg>
      <NameCard text={clip.text} label={clip.label} t={t} />
    </AbsoluteFill>
  );
};
