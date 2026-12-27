import { AbsoluteFill } from "remotion";
import { INK, SERIF, ease } from "../theme";
import { H, TALL, W } from "../size";

// The few words of a page that matter, lifted out of the marked line until they fill the screen: the marker's yellow comes along, so
// it is plain that they are the page's own words. The page stays behind them, dark and out of focus. plan.mjs sees to it that they
// stand there word for word, and when they come (`at`).
export type Key = { words: string; at: number; box?: number[] | null };

// Set on as few lines as fill the screen best: every way to break up to four words is tried.
export function lay(words: string[], width: number, height: number, most: number) {
  let best = { size: 0, lines: [words] };
  for (let cut = 0; cut < 2 ** (words.length - 1); cut++) {
    const lines = words.reduce<string[][]>((l, w, i) => { if (i && cut & (1 << (i - 1))) l.push([]); l.at(-1)!.push(w); return l; }, [[]]);
    const size = Math.min(most, height / (lines.length * 1.3), ...lines.map((l) => width / (l.join(" ").length * 0.56 + 0.9)));
    if (size > best.size * 1.02) best = { size, lines };
  }
  return best;
}

export const keyed = (k: Key | null | undefined, t: number) => (k ? ease(k.at, k.at + 0.7, t) : 0);

// `from`: where the words are on the screen just then.
export const KeyWords: React.FC<{ k: Key; t: number; from: { x: number; y: number } }> = ({ k, t, from }) => {
  if (t < k.at) return null;
  const { size, lines } = lay(k.words.split(/\s+/), TALL ? 900 : 1560, TALL ? 760 : 600, TALL ? 210 : 270), mid = H * (TALL ? 0.4 : 0.44), step = size * 1.3;
  return (
    <AbsoluteFill>
      <AbsoluteFill style={{ background: "#0a0908", opacity: 0.72 * keyed(k, t) }} />
      {lines.map((l, i) => {
        const p = ease(k.at + i * 0.18, k.at + 0.65 + i * 0.18, t), y = mid + (i - (lines.length - 1) / 2) * step, s = 0.12 + 0.88 * p, drift = 1 + 0.012 * Math.max(0, t - k.at - 0.65);
        return (
          <div key={i} style={{ position: "absolute", left: W / 2 + (from.x - W / 2) * (1 - p), top: from.y + (y - from.y) * p, opacity: ease(k.at + i * 0.18, k.at + 0.2 + i * 0.18, t),
            transform: `translate(-50%, -50%) scale(${s * drift}) rotate(${i % 2 ? 0.5 : -0.7}deg)`, whiteSpace: "nowrap", background: "linear-gradient(180deg, #ffe45c 0%, #ffdc3e 55%, #f9d233 100%)",
            borderRadius: `${size * 0.05}px ${size * 0.1}px ${size * 0.08}px ${size * 0.04}px`, boxShadow: "0 24px 70px #000b", padding: `0 ${size * 0.26}px ${size * 0.05}px`,
            fontFamily: SERIF, fontWeight: 700, fontSize: size, lineHeight: 1.16, letterSpacing: -size * 0.012, color: INK }}>
            {i === 0 ? "“" : ""}{l.join(" ")}{i === lines.length - 1 ? "”" : ""}</div>
        );
      })}
    </AbsoluteFill>
  );
};
