import { AbsoluteFill } from "remotion";
import type { Clip } from "../types";
import { DIM, GOLD, HEAVY, INK, MONO, PAPER, RED, SERIF, SIDE, ease } from "../theme";
import { TALL, fitWord } from "../size";
import { TallTimeline } from "./Tall";

export type ShotProps = { clip: Clip; t: number; D: number; src: (f: string) => string };

// A quote may use double or single marks ("…", “…”, '…', ‘…’).
const isQuote = (s: string) => /^["“'‘]/.test(s.trim()) || /\s[—–]\s/.test(s) && /["“'‘]/.test(s);
const isAttribution = (s: string) => /^[—–-]\s/.test(s.trim());
const isSource = (s: string) => /^source:/i.test(s.trim());
const unquote = (s: string) => s.trim().replace(/^["“'‘]|["”'’]$/g, "");

export const TitleCard: React.FC<ShotProps> = ({ clip, t }) => {
  const a = ease(0.1, 0.7, t);
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: TALL ? 420 : 120 }}>
      <div style={{ opacity: a, transform: `scale(${0.96 + 0.04 * ease(0, 1.2, t)})`, textAlign: "center", maxWidth: TALL ? 940 : 1400 }}>
        <div style={{ fontFamily: HEAVY, fontWeight: 900, fontSize: TALL ? fitWord(clip.text[0] ?? clip.asset, 108, 920) : 108, lineHeight: 1.1, color: PAPER, textWrap: "balance", textShadow: "0 8px 30px #0008" }}>
          {clip.text[0] ?? clip.asset}
        </div>
        <div style={{ height: 6, background: GOLD, width: 420 * ease(0.4, 1.2, t), margin: "40px auto 0" }} />
        {/* A Short's card says who said it under the rule; with one line only, "Bunau-Varilla to Hay" never showed (Dec 2026). */}
        {TALL && clip.text.slice(1).map((s, i) => (
          <div key={i} style={{ fontFamily: MONO, fontWeight: 700, fontSize: 40, letterSpacing: 1, color: PAPER, textTransform: "uppercase", lineHeight: 1.25, marginTop: i ? 14 : 34,
            opacity: ease(0.8 + i * 0.3, 1.3 + i * 0.3, t) }}>{s}</div>
        ))}
      </div>
    </AbsoluteFill>
  );
};

// A card about one side of the story is in its colour (tools/lib/sides.mjs); a line under the figure that names one has it as a bar.
export const tint = (clip: Clip, i: number, usual: string) => SIDE[clip.tints?.[i] ?? ""] ?? usual;
const bar = (clip: Clip, i: number) => (clip.tints?.[i] && clip.tints[i] !== clip.tints[0] ? { borderBottom: `6px solid ${SIDE[clip.tints[i]!]}`, paddingBottom: 6 } : {});
// The lines under the figure: as they are said (plan.mjs), else one after the other.
const comes = (clip: ShotProps["clip"], i: number) => clip.textAt?.[i + 1] ?? 0.6 + i * 0.3;
// A figure ("10 miles wide") stands large; a title, or one that opens with a year, makes room for the lines under it, which are
// what the card is there to say and must be read on a phone.
const heads = (s = "") => (s.length <= 12 || (s.length <= 18 && /^[$£€]?\d/.test(s) && !/^(1[5-9]|20)\d\d\b/.test(s)) ? 150 : 92);
export const DataCard: React.FC<ShotProps> = ({ clip, t }) => (
  <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", paddingBottom: TALL ? 440 : 100 }}>
    <div style={{ fontFamily: HEAVY, fontWeight: 900, fontSize: TALL ? fitWord(clip.text[0], 190, 960) : heads(clip.text[0]), ...(TALL ? { lineHeight: 1.04 } : {}), color: tint(clip, 0, GOLD), opacity: ease(0.1, 0.6, t),
      transform: `translateY(${20 * (1 - ease(0.1, 0.7, t))}px)`, textShadow: "0 8px 30px #0008", textAlign: "center", maxWidth: TALL ? 980 : 1700 }}>
      {clip.text[0]}
    </div>
    {clip.text.slice(1).map((s, i) => (
      <div key={i} style={{ fontFamily: MONO, fontWeight: 700, fontSize: TALL ? 40 : 52, letterSpacing: TALL ? 1 : 0, color: PAPER, textTransform: "uppercase", maxWidth: TALL ? 900 : 1640, textAlign: "center" as const, lineHeight: 1.25,
        marginTop: i ? (TALL ? 14 : 22) : (TALL ? 34 : 46), ...bar(clip, i + 1), opacity: ease(comes(clip, i), comes(clip, i) + 0.5, t) }}>{s}</div>
    ))}
  </AbsoluteFill>
);

// A quote typed on paper; the highlighter sweeps across it line by line.
const Highlight: React.FC<{ p: number; children: React.ReactNode }> = ({ p, children }) => (
  <span style={{ backgroundImage: `linear-gradient(${GOLD}8c, ${GOLD}8c)`, backgroundRepeat: "no-repeat", backgroundSize: `${p * 100}% 88%`,
    backgroundPosition: "0 60%", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone", padding: "0 4px" }}>{children}</span>
);

export const QuoteCard: React.FC<ShotProps> = ({ clip, t, D }) => {
  const quotes = clip.text.filter((s) => !isAttribution(s) && isQuote(s));
  const others = clip.text.filter((s) => !isAttribution(s) && !isQuote(s));
  // With one quote, other lines say who said it ("Donald Trump, Jan 20, 2025"); with several
  // quotes, a closing line is the punchline ("Promised twice. Divided anyway.").
  // No quotation at all (a source and its finding): the finding is shown without quote marks,
  // credited to the source, because a paraphrase must never look like a quotation.
  const paraphrase = quotes.length === 0 && others.length > 0;
  if (paraphrase) quotes.push(others.length > 1 ? others.slice(1).join(". ") : others[0]);
  const attrib = paraphrase ? (others.length > 1 ? [others[0]] : []) : [...clip.text.filter(isAttribution), ...(quotes.length === 1 ? others : [])];
  const punch = !paraphrase && quotes.length >= 2 ? others : [];
  const span = punch.length ? D * 0.62 : D;
  const many = quotes.length > 1;
  return (
    <AbsoluteFill style={{ alignItems: "center", justifyContent: "center", gap: 36, paddingBottom: TALL ? 440 : punch.length ? 220 : 120 }}>
      {quotes.map((q, i) => {
        const [body, by] = q.split(/\s[—–]\s/);
        const appear = 0.15 + i * (span / Math.max(quotes.length, 1)) * 0.5;
        const a = ease(appear, appear + 0.5, t) * (punch.length ? 1 - 0.55 * ease(span, span + 0.6, t) : 1);
        return (
          <div key={i} style={{ opacity: a, transform: `translateY(${30 * (1 - ease(appear, appear + 0.6, t))}px) rotate(${i % 2 ? 0.7 : -0.7}deg)`,
            width: TALL ? 920 : 1260, background: PAPER, boxShadow: "0 18px 40px #0009", padding: TALL ? "48px 52px" : many ? "40px 64px" : "64px 72px" }}>
            <div style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: many ? 46 : 58, lineHeight: 1.32, color: INK, textWrap: "pretty" }}>
              <Highlight p={ease(appear + 0.6, appear + 2.2, t)}>{paraphrase ? body : `“${unquote(body)}”`}</Highlight>
            </div>
            {(by || attrib[i] || (quotes.length === 1 && attrib.length > 0)) && (
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: TALL ? 30 : 24, color: "#5d5140", letterSpacing: TALL ? 0 : 1, marginTop: 24 }}>
                — {(by ?? (quotes.length === 1 ? attrib.join(", ") : attrib[i])).replace(/^[—–-]\s*/, "")}
              </div>
            )}
          </div>
        );
      })}
      {punch.map((p, i) => (
        <div key={i} style={{ position: "absolute", bottom: (TALL ? 660 : 250) + (punch.length - 1 - i) * 90, fontFamily: HEAVY, fontWeight: 900, fontSize: 72, color: GOLD,
          opacity: ease(span, span + 0.5, t), textShadow: "0 6px 24px #000a" }}>{p}</div>
      ))}
    </AbsoluteFill>
  );
};

export const TimelineCard: React.FC<ShotProps> = ({ clip, t, D, src }) => {
  if (TALL) return <TallTimeline clip={clip} t={t} D={D} src={src} />;
  const items = clip.text.filter((s) => !isSource(s));
  const source = clip.text.find(isSource);
  const x0 = 270, x1 = 1650, y = 500;
  // Evenly, unless a date's year is spoken (plan.mjs): then it comes with the word, and those after it follow.
  const comes: number[] = [];
  items.forEach((s, i) => { const said = clip.textAt?.[clip.text.indexOf(s)]; comes.push(Math.max(said != null ? Math.max(0.5, said - 0.15) : 0.5 + i * Math.min(1.6, (D - 1.5) / items.length), i ? comes[i - 1] + 0.4 : 0)); });
  return (
    <AbsoluteFill>
      <div style={{ position: "absolute", left: x0, top: y - 2, height: 4, background: DIM, width: (x1 - x0) * ease(0.1, 0.9, t) }} />
      {items.map((s, i) => {
        const x = items.length === 1 ? 960 : x0 + (x1 - x0) * (0.12 + (0.76 * i) / (items.length - 1));
        const appear = comes[i];
        const a = ease(appear, appear + 0.4, t);
        const k = s.indexOf(":");
        const [head, rest] = k > 0 ? [s.slice(0, k), s.slice(k + 1).trim()] : [s, ""];
        const up = i % 2 === 0;
        return (
          <div key={i} style={{ opacity: a }}>
            <div style={{ position: "absolute", left: x - 16, top: y - 16, width: 32, height: 32, borderRadius: 16,
              background: clip.tints ? tint(clip, clip.text.indexOf(s), SIDE.plain) : i === items.length - 1 ? RED : GOLD, transform: `scale(${0.6 + 0.4 * ease(appear, appear + 0.3, t)})` }} />
            <div style={{ position: "absolute", left: x - 300, width: 600, textAlign: "center", ...(up ? { bottom: 1080 - y + 50 } : { top: y + 50 }),
              display: "flex", flexDirection: up ? "column-reverse" : "column", gap: 12 }}>
              <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 30, letterSpacing: 3, color: GOLD, textTransform: "uppercase" }}>{head}</div>
              {rest && <div style={{ fontFamily: '"Helvetica Neue", Arial, sans-serif', fontWeight: 700, fontSize: 46, color: PAPER, textWrap: "balance" }}>{rest}</div>}
            </div>
          </div>
        );
      })}
      {source && <div style={{ position: "absolute", bottom: 230, width: "100%", textAlign: "center", fontFamily: MONO, fontSize: 20,
        letterSpacing: 2, color: DIM, textTransform: "uppercase", opacity: ease(1, 1.5, t) }}>{source}</div>}
    </AbsoluteFill>
  );
};
