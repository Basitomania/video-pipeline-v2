import { AbsoluteFill, Img } from "remotion";
import type { ShotProps } from "./Cards";
import { INK, MONO, PAPER, SANS, SERIF, clamp, ease } from "../theme";
import { H, SAFE_TOP, TALL, W, fs } from "../size";
import { KeyWords, keyed } from "./KeyWords";

// The foot of a page goes dark where the subtitles stand, or its own lines show through them and neither can be read.
const Foot = () => (TALL ? null : <AbsoluteFill style={{ background: "linear-gradient(180deg, transparent 74%, #0a0908b8 82%, #0a0908f0 87%, #0a0908f8 100%)" }} />);

const isQuote = (s: string) => /^["“]/.test(s.trim());
const unquote = (s: string) => s.trim().replace(/^["“]|["”]$/g, "");

// A real page as a sheet of paper: tilted away under a soft light on a dark ground, the camera drifting in on
// the quoted lines the whole time, and a yellow highlighter sweeping each one as the narrator reaches it (the
// fifth number of a highlight box, in seconds). The source sits in a small black strip at the top left.

const TILT = "rotateX(11deg) rotateY(-3deg) rotateZ(-1.6deg)";
const GROUND = "radial-gradient(ellipse 80% 70% at 52% 42%, #2a2620 0%, #12110e 60%, #080807 100%)";
type Box = number[];

export const DocumentShot: React.FC<ShotProps> = (props) => {
  const { clip, t, D, src } = props;
  const im = clip.images[0];
  if (!im?.size) return <TypesetPage {...props} />;
  const [iw, ih] = im.size;
  const hl = clip.highlights;
  const box = hl.length ? hl.reduce((m, b) => [Math.min(m[0], b[0]), Math.min(m[1], b[1]), Math.max(m[2], b[2]), Math.max(m[3], b[3])], [1e9, 1e9, -1e9, -1e9]) : [0, ih * 0.3, iw, ih * 0.5];

  // Start with the whole width of the sheet in frame (its edges on the dark ground), already at the quoted
  // lines' height; drift in until they span about two thirds of the frame. The drift never stops.
  // A social post opens on the whole post (who posted it, where and when is the evidence), then pushes in.
  const post = !!clip.post;
  const k0 = TALL ? (post ? Math.min((H * 0.5) / ih, (W * 0.92) / iw) : Math.min((W * 1.25) / iw, (W * 0.92) / (box[2] - box[0]))) : post ? Math.min((H * 0.86) / ih, (W * 0.6) / iw) : (W * 0.74) / iw;
  const k1 = clamp((W * (TALL ? 0.94 : 0.64)) / (box[2] - box[0]), k0 * (TALL ? 1.02 : 1.2), k0 * (post ? 3.2 : 2.6)); // upright, a whole marked line stays in frame
  const u = ease(post ? 0.6 : 0, Math.max(D, 3), t);
  const k = k0 * Math.pow(k1 / k0, u);
  const cxBox = (box[0] + box[2]) / 2, cyBox = (box[1] + box[3]) / 2;
  const fx = post ? iw / 2 + (cxBox - iw / 2) * u : iw / 2 + (cxBox - iw / 2) * (0.35 + 0.65 * u);
  const fy = post ? ih / 2 + (cyBox - ih / 2) * u : cyBox + (ih * 0.03) * (1 - u);
  // The quoted lines sit a little above the middle, clear of the captions.
  // Where the top of the page is in the picture, it starts under the source strip, which else covers its first words (often who is
  // speaking), as long as the quoted lines stay clear of the captions. One distance for the whole shot, so nothing jumps.
  const ox = W / 2 - fx * k, set = (TALL ? H * (post ? 0.42 : 0.4) : post ? H * (0.47 - 0.03 * u) : H * 0.44) - fy * k;
  const top = H * 0.44 - cyBox * k1, room = H * 0.76 - (H * 0.44 + ((box[3] - box[1]) / 2) * k1), under = 52 + (clip.credit ? 34 : 0) + clip.text.filter((s) => !isQuote(s)).length * 50;
  const oy = set + (!TALL && !post && top > -40 && top < under ? clamp(under - top, 0, Math.max(0, room)) : 0);

  // The few words that then fill the screen come out of the place on the page where they stand.
  const key = clip.key, blur = keyed(key, t), at = key?.box ?? box, from = { x: ox + ((at[0] + at[2]) / 2) * k, y: oy + ((at[1] + at[3]) / 2) * k };

  let prev: number | null = null;
  const marks = hl.map((b, i) => {
    const start = b[4] ?? (prev !== null ? prev + 0.8 : Math.min(1.4, D * 0.3) + i * 0.7);
    prev = start;
    return { b, q: ease(start, start + 0.7, t) };
  });

  return (
    <AbsoluteFill style={{ background: GROUND, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, perspective: 1900, opacity: ease(0.05, 0.6, t), ...(blur ? { filter: `blur(${7 * blur}px)` } : {}) }}>
        <div style={{ position: "absolute", inset: 0, transform: TILT, transformOrigin: "50% 45%" }}>
          <div style={{ position: "absolute", left: ox, top: oy, width: iw, height: ih, transform: `scale(${k})`, transformOrigin: "0 0",
            boxShadow: `0 30px 90px #000000e0, 0 6px 18px #00000099${clip.dark ? ", 0 0 0 1.5px #4a4740" : ""}` }}>
            <Img src={src(im.file)} style={{ width: iw, height: ih, display: "block", filter: "sepia(0.18) contrast(1.06) brightness(0.98)" }} />
            {marks.map(({ b, q }, i) => q > 0 && <Highlight key={i} b={b} q={q} seed={i} dark={clip.dark} />)}
            {/* Light falls off across the sheet, top left to bottom right. */}
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(160deg, #fff4dc18 0%, transparent 40%, #0000004d 100%)" }} />
          </div>
        </div>
      </div>
      <AbsoluteFill style={{ background: TALL ? "linear-gradient(180deg, #00000066 0%, transparent 22%, transparent 56%, #000000d9 68%, #000000f2 100%)" : "radial-gradient(ellipse 75% 70% at 50% 44%, transparent 45%, #000000a8 100%)" }} />
      <Foot />
      {key && <KeyWords k={key} t={t} from={from} />}
      <Stamp credit={clip.credit} text={clip.text.filter((s) => !isQuote(s))} t={t} />
    </AbsoluteFill>
  );
};

// A marker stroke: slightly uneven ends and a little lean, drawn left to right.
// On a dark page it lights the ground behind white words instead of darkening the paper around black ones.
const Highlight: React.FC<{ b: Box; q: number; seed: number; dark?: boolean }> = ({ b, q, seed, dark }) => {
  const h = b[3] - b[1];
  return (
    <div style={{ position: "absolute", left: b[0] - h * 0.25, top: b[1] - h * 0.14, height: h * 1.28, width: (b[2] - b[0] + h * 0.5) * q,
      background: dark ? "linear-gradient(180deg, #8a6f00 0%, #967900 50%, #8a6f00 100%)" : "linear-gradient(180deg, #ffe45ccc 0%, #ffdc3ee6 50%, #ffe45ccc 100%)", mixBlendMode: dark ? "screen" : "multiply",
      borderRadius: `${h * 0.18}px ${h * 0.35}px ${h * 0.28}px ${h * 0.15}px`, transform: `skewX(-6deg) rotate(${seed % 2 ? -0.4 : 0.3}deg)`,
      transformOrigin: "0 50%" }} />
  );
};

// Top left: the source in a black strip, and the scene's labels beneath it in black strips of their own
// (they sit over the page, so they need their own ground).
const Stamp: React.FC<{ credit: string; text: string[]; t: number }> = ({ credit, text, t }) => (
  <div style={{ position: "absolute", left: TALL ? 60 : 64, top: TALL ? SAFE_TOP : 52, maxWidth: TALL ? W - 120 : 900, opacity: ease(0.3, 1, t) }}>
    {/* In a Short the whole credit is read on a phone, so it wraps at a size a phone shows; on one line it was cut after "Wikisou". */}
    {credit && (
      <div style={{ display: "inline-block", maxWidth: TALL ? W - 120 : 900, background: "#0b0b0af0", padding: "7px 12px", fontFamily: MONO, fontSize: TALL ? 24 : 15, letterSpacing: TALL ? 0.6 : 1,
        color: "#d9d4c8", textTransform: "uppercase", ...(TALL ? { lineHeight: 1.3 } : { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }) }}>{credit.replace(/&amp;/g, "&")}</div>
    )}
    {text.map((s, i) => (
      <div key={i} style={{ marginTop: i ? 4 : 10, opacity: ease(0.6 + i * 0.3, 1.1 + i * 0.3, t) }}>
        <div style={{ display: "inline-block", background: "#0b0b0af0", padding: i ? "6px 12px" : "8px 14px 8px 12px",
          fontFamily: SANS, fontWeight: i ? 500 : 700, fontSize: fs(i ? 15 : 19), letterSpacing: TALL ? 1 : 2.5, color: i ? "#e6dfd2" : "#fff7ee", textTransform: "uppercase" }}>{s}</div>
      </div>
    ))}
  </div>
);

// No scan yet: the quoted lines typeset on a sheet, labelled as such, shown the same way.
const TypesetPage: React.FC<ShotProps> = ({ clip, t, D }) => {
  // The quoted words: from the on-screen text if given there, else the scene's highlight quote.
  const quotes = clip.text.filter(isQuote).length ? clip.text.filter(isQuote) : clip.quote ? [clip.quote] : [];
  const title = (clip.asset.match(/'([^']+)'/)?.[1] ?? clip.asset.split(/[(,;]/)[0]).trim();
  const u = ease(0, Math.max(D, 3), t);
  return (
    <AbsoluteFill style={{ background: GROUND, overflow: "hidden" }}>
      <div style={{ position: "absolute", inset: 0, perspective: 1900, opacity: ease(0.05, 0.6, t) }}>
        <div style={{ position: "absolute", inset: 0, transform: TILT, transformOrigin: "50% 45%" }}>
          <div style={{ position: "absolute", left: TALL ? 90 : 460, top: TALL ? 300 : 70, width: TALL ? 900 : 1000, minHeight: 1100, background: PAPER, boxShadow: "0 30px 90px #000000e0, 0 6px 18px #00000099",
            transform: `scale(${1 + 0.08 * u})`, transformOrigin: "50% 40%", padding: "80px 96px", boxSizing: "border-box" }}>
            <div style={{ fontFamily: SERIF, fontWeight: 700, fontSize: 26, textAlign: "center", color: INK, textTransform: "uppercase", lineHeight: 1.35 }}>{title}</div>
            {[...Array(4)].map((_, r) => <div key={r} style={{ height: 10, background: "#14242a22", width: `${72 + ((r * 37) % 28)}%`, marginTop: 26 }} />)}
            {quotes.map((q, i) => (
              <div key={i} style={{ fontFamily: SERIF, fontStyle: "italic", fontSize: 40, lineHeight: 1.3, color: INK, margin: "44px 0" }}>
                <span style={{ backgroundImage: "linear-gradient(#ffdc3ed0, #ffdc3ed0)", backgroundRepeat: "no-repeat",
                  backgroundSize: `${ease(0.9 + i * 1.2, 2 + i * 1.2, t) * 100}% 86%`, backgroundPosition: "0 60%", boxDecorationBreak: "clone", WebkitBoxDecorationBreak: "clone" }}>
                  “{unquote(q)}”</span>
              </div>
            ))}
            {[...Array(6)].map((_, r) => <div key={r} style={{ height: 10, background: "#14242a22", width: `${70 + ((r * 53) % 30)}%`, marginTop: 26 }} />)}
            {/* Said plainly on screen: this is the document's text, set in type, not a photograph of it. */}
            <div style={{ fontFamily: MONO, fontSize: 17, letterSpacing: 2, color: "#8a7a60", textAlign: "center", marginTop: 44, textTransform: "uppercase", lineHeight: 1.5 }}>
              Text as published{clip.source?.publisher ? ` by ${clip.source.publisher}` : ""} · typeset
              {clip.source?.url ? <div style={{ letterSpacing: 1, textTransform: "none", marginTop: 4, overflowWrap: "anywhere" }}>{clip.source.url.replace(/^https?:\/\//, "").replace(/\/$/, "")}</div> : null}
            </div>
          </div>
        </div>
      </div>
      <AbsoluteFill style={{ background: TALL ? "linear-gradient(180deg, #00000066 0%, transparent 22%, transparent 56%, #000000d9 68%, #000000f2 100%)" : "radial-gradient(ellipse 75% 70% at 50% 44%, transparent 45%, #000000a8 100%)" }} />
      {clip.key && <KeyWords k={clip.key} t={t} from={{ x: W / 2, y: H * 0.42 }} />}
      <Stamp credit="" text={clip.text.filter((s) => !isQuote(s))} t={t} />
    </AbsoluteFill>
  );
};
