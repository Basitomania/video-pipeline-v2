import { AbsoluteFill } from "remotion";
import { DIM, GOLD, PAPER, SANS, SERIF, ease } from "../theme";

// A chapter as its own beat: a black card in a pause the plan opens in the narration (music only).
// "CHAPTER TWO" small and spaced, a short gold rule, then the title in a large serif that settles in.
const WORDS = ["ONE", "TWO", "THREE", "FOUR", "FIVE", "SIX", "SEVEN", "EIGHT", "NINE", "TEN", "ELEVEN", "TWELVE"];

export const ChapterCardShot: React.FC<{ n: number; title: string; t: number; D: number }> = ({ n, title, t, D }) => {
  const kicker = ease(0.25, 0.9, t), rule = ease(0.6, 1.4, t), head = ease(0.75, 1.6, t);
  const drift = ease(0, D, t);
  const size = title.length > 34 ? 72 : title.length > 22 ? 88 : 110;
  return (
    <AbsoluteFill style={{ background: "#070706", alignItems: "center", justifyContent: "center" }}>
      <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 48%, #1d1b18 0%, #070706 62%)" }} />
      <div style={{ textAlign: "center", transform: `scale(${1 + 0.035 * drift})`, maxWidth: 1500, paddingBottom: 40 }}>
        <div style={{ fontFamily: SANS, fontWeight: 500, fontSize: 22, letterSpacing: 14, color: DIM, opacity: kicker, transform: `translateY(${(1 - kicker) * 8}px)` }}>
          CHAPTER {WORDS[n - 1] ?? n}
        </div>
        <div style={{ height: 3, background: GOLD, width: 90 * rule, margin: "30px auto 34px", opacity: rule }} />
        <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: size, lineHeight: 1.08, color: PAPER, textTransform: "uppercase", textWrap: "balance",
          letterSpacing: `${0.14 - 0.06 * head}em`, opacity: head, filter: `blur(${(1 - head) * 6}px)`, textShadow: "0 6px 40px #000" }}>
          {title}
        </div>
      </div>
      <svg width="100%" height="100%" style={{ position: "absolute", inset: 0, opacity: 0.07 }}>
        <filter id="cgrain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" /></filter>
        <rect width="100%" height="100%" filter="url(#cgrain)" />
      </svg>
    </AbsoluteFill>
  );
};
