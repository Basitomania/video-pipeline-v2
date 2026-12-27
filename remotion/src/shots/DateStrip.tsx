import { AbsoluteFill } from "remotion";
import type { OneMap } from "../onemap";
import { HEAVY, MONO, PAPER, SANS, SIDE, clamp, ease } from "../theme";
import { H, SAFE_TOP, TALL, W } from "../size";

// What stands over the one map that carries through a film: the date and what happens on it, and below them every date of the story
// as a dot in the colour of whoever gains land then. The line runs on from the date shown last to this one.
const X0 = TALL ? 70 : 96, X1 = W - X0, Y = TALL ? SAFE_TOP + 236 : 176;
const at = (i: number, n: number) => X0 + ((X1 - X0) * i) / Math.max(1, n - 1);

export const DateStrip: React.FC<{ one: OneMap; t: number; after?: number }> = ({ one, t, after = 0 }) => {
  const { dates, now, was } = one, n = dates.length, a = after ? ease(after, after + 0.5, t) : one.joined ? 1 : ease(0.1, 0.6, t);
  const goes = ease(after + 0.35, after + 1.35, t), head = (was ?? 0) + (now - (was ?? 0)) * goes, says = was == null ? 1 : ease(after + 0.25, after + 0.7, t);
  return (
    <AbsoluteFill style={{ opacity: a }}>
      <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: TALL ? Y + 190 : 270, background: "linear-gradient(180deg, #080808f2 0%, #080808b4 62%, transparent 100%)" }} />
      <div style={{ position: "absolute", left: X0 - 6, right: X0 - 6, top: TALL ? SAFE_TOP : 44, display: "flex", flexDirection: TALL ? "column" : "row", alignItems: "baseline", gap: TALL ? 10 : 34, opacity: says, transform: `translateY(${(1 - says) * 12}px)` }}>
        <div style={{ fontFamily: HEAVY, fontWeight: 900, fontSize: TALL ? 66 : 58, color: PAPER, letterSpacing: -1, whiteSpace: "nowrap" }}>{one.date}</div>
        <div style={{ fontFamily: SANS, fontWeight: 600, fontSize: TALL ? 40 : 34, lineHeight: 1.15, color: "#e6dfd2" }}>{one.event}</div>
      </div>
      <div style={{ position: "absolute", left: X0, width: X1 - X0, top: Y - 2, height: 4, background: "#ffffff30" }} />
      <div style={{ position: "absolute", left: X0, width: at(head, n) - X0, top: Y - 3, height: 6, background: "#f1ece2" }} />
      {dates.map((d, i) => {
        const past = i <= head + 0.02, k = clamp(1 - Math.abs(head - i) * 2.5, 0, 1), r = 11 + 8 * k;
        const text = !TALL ? d.short : i && dates[i - 1].year === d.year ? "" : d.year;
        return (
          <div key={i}>
            <div style={{ position: "absolute", left: at(i, n) - r, top: Y - r, width: 2 * r, height: 2 * r, borderRadius: r, boxSizing: "border-box",
              background: past ? SIDE[d.color] : "#15140f", border: past ? (k > 0 ? `${4 * k}px solid #fff7ee` : "none") : "3px solid #ffffff50" }} />
            <div style={{ position: "absolute", top: Y + 26, whiteSpace: "nowrap", ...(i === 0 ? { left: X0 - 11 } : i === n - 1 ? { right: X0 - 11 } : { left: at(i, n), transform: "translateX(-50%)" }),
              fontFamily: MONO, fontWeight: 700, fontSize: TALL ? 28 : 24, letterSpacing: TALL ? 1 : 2, color: past ? "#f1ece2" : "#ffffff66" }}>{text}</div>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

// Whose colour is whose, in the lower corner with less in it (keyBox in tools/lib/onemap.mjs). A side that holds nothing (any more) is faint.
export const SideKey: React.FC<{ one: OneMap; t: number }> = ({ one, t }) => {
  const turned = one.at == null ? 1 : ease(one.at, one.at + 0.9, t), a = one.joined ? 1 : ease(0.4, 1, t), low = TALL ? H - 680 : H - 250;
  return (
    <div style={{ position: "absolute", ...(one.right ? { right: X0 - 6 } : { left: X0 - 6 }), bottom: H - low, display: "flex", flexDirection: "column", gap: 12, opacity: a, background: "#0b0b0aa6", borderRadius: 6, padding: "14px 20px 14px 16px" }}>
      {one.sides.map((s) => {
        const on = (s.had ? 1 : 0) + ((s.on ? 1 : 0) - (s.had ? 1 : 0)) * turned;
        return (
          <div key={s.name} style={{ display: "flex", alignItems: "center", gap: 14, opacity: 0.35 + 0.65 * on }}>
            <div style={{ width: TALL ? 32 : 26, height: TALL ? 32 : 26, background: SIDE[s.color], borderRadius: 4 }} />
            <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: TALL ? 36 : 28, color: "#f4efe6", textShadow: "0 1px 6px #000" }}>{s.name}</div>
          </div>
        );
      })}
    </div>
  );
};
