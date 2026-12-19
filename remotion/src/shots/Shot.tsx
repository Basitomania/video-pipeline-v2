import { AbsoluteFill, Img, OffthreadVideo, staticFile, useCurrentFrame } from "remotion";
import type { Clip } from "../types";
import { GOLD, HEAVY, INK, MONO, PAPER, ease } from "../theme";
import { TALL } from "../size";
import { TallCredit } from "./Tall";
import { TitleCard, DataCard, QuoteCard, TimelineCard } from "./Cards";
import { PhotoShot, Placeholder } from "./Photo";
import { DocumentShot } from "./Document";
import { MapShot } from "./Map";
import { TerrainShot } from "./Terrain";
import { CityShot } from "./City";
import { BoardShot } from "./Board";
import { FootageShot } from "./Footage";
import { Scene3DShot } from "./Scene3D";
import { ChapterCardShot } from "./ChapterCard";
import { OrgChartShot } from "./OrgChart";

// One shot: the backdrop, the picture for its kind, then its chapter banner and credit.
export const Shot: React.FC<{ clip: Clip; project: string; fps: number }> = ({ clip, project, fps }) => {
  // A Short opens with its picture already there: no fade from black on the frame that has to stop a thumb.
  const t = useCurrentFrame() / fps + (TALL && clip.from === 0 ? 0.65 : 0);
  const D = clip.frames / fps;
  const src = (f: string) => staticFile(`${project}/${f}`);
  const props = { clip, t, D, src };
  let body: React.ReactNode;
  if (clip.visual === "chapter_card" && clip.chapterCard) return <ChapterCardShot n={clip.chapterCard.n} title={clip.chapterCard.title} t={t} D={D} />;
  switch (clip.visual) {
    case "map": body = clip.map?.terrain ? <TerrainShot {...props} /> : clip.map ? <MapShot {...props} /> : <TitleCard {...props} />; break;
    case "city": body = clip.city ? <CityShot spec={clip.city} t={t} D={D} src={src} top={clip.chapter ? 250 : 56} /> : <TitleCard {...props} />; break;
    case "scene3d": body = clip.scene3d ? <Scene3DShot spec={clip.scene3d} t={t} D={D} src={src} top={clip.chapter ? 250 : 56} /> : <TitleCard {...props} />; break;
    case "footage": body = clip.footage ? <FootageShot {...props} /> : <Placeholder {...props} />; break;
    case "org_chart": body = clip.org ? <OrgChartShot org={clip.org} t={t} D={D} top={clip.chapter ? 250 : 90} /> : <TitleCard {...props} />; break;
    case "board": body = clip.board ? <BoardShot board={clip.board} t={t} D={D} src={src} /> : <TitleCard {...props} />; break;
    case "video": body = <OffthreadVideo src={src(clip.video!)} muted />; break;
    case "archive_photo": case "archive_footage": body = clip.images.length ? <PhotoShot {...props} /> : <Placeholder {...props} />; break;
    case "document": body = <DocumentShot {...props} />; break;
    case "quote_card": body = <QuoteCard {...props} />; break;
    case "timeline": body = <TimelineCard {...props} />; break;
    case "data_card": body = <DataCard {...props} />; break;
    default: body = <TitleCard {...props} />;
  }
  // Text cards never sit still: a slow push, over a darkened photo or page when the scene names one.
  const card = ["data_card", "quote_card", "timeline", "title_card"].includes(clip.visual);
  if (card) body = <AbsoluteFill style={{ transform: `scale(${1 + 0.035 * Math.min(1, t / Math.max(D, 1))})` }}>{body}</AbsoluteFill>;
  return (
    <AbsoluteFill>
      <Backdrop t={t} />
      {card && clip.backdrop && <PhotoGround file={src(clip.backdrop.file)} vivid={clip.backdrop.vivid} t={t} D={D} />}
      {body}
      {clip.chapter && <ChapterBanner chapter={clip.chapter} t={t} />}
      {/* A document page carries its source in its own strip. */}
      {clip.credit && !(clip.visual === "document" && clip.images.length) && (TALL ? <TallCredit text={clip.credit} /> : <Credit text={clip.credit} />)}
    </AbsoluteFill>
  );
};

// A photo or page behind a card: full frame, toned down and softened so the card reads, drifting slowly.
// "vivid" keeps the colours, for a picture that is its colours (a flag).
const PhotoGround: React.FC<{ file: string; vivid?: boolean; t: number; D: number }> = ({ file, vivid, t, D }) => {
  const u = Math.min(1, t / Math.max(D, 1));
  return (
    <AbsoluteFill style={{ overflow: "hidden", opacity: ease(0, 0.6, t) }}>
      <Img src={file} style={{ position: "absolute", inset: -40, width: "calc(100% + 80px)", height: "calc(100% + 80px)", objectFit: "cover", objectPosition: "50% 30%",
        filter: vivid ? "saturate(0.9) brightness(0.5) blur(1px)" : "grayscale(0.85) sepia(0.25) brightness(0.36) contrast(1.05) blur(1.5px)", transform: `scale(${1.06 + 0.07 * u}) translateX(${-14 * u}px)` }} />
      <AbsoluteFill style={{ background: "radial-gradient(ellipse 70% 65% at 50% 45%, #0a090866 0%, #0a0908d9 100%)" }} />
    </AbsoluteFill>
  );
};

// Warm charcoal with a vignette and a fine, still grain (the ground the documents and board sit on).
const Backdrop: React.FC<{ t: number }> = () => (
  <AbsoluteFill style={{ background: "radial-gradient(ellipse at 50% 42%, #2a2722 0%, #0a0908 78%)" }}>
    {/* Grain is held still: moving grain makes every frame unique and the file several times larger. */}
    <svg width="100%" height="100%" style={{ position: "absolute", opacity: 0.1 }}>
      <filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch" /></filter>
      <rect width="100%" height="100%" filter="url(#grain)" />
    </svg>
  </AbsoluteFill>
);

export const ChapterBanner: React.FC<{ chapter: { n: number; title: string }; t: number }> = ({ chapter, t }) => {
  const a = ease(0.1, 0.5, t) * (1 - ease(3.0, 3.5, t));
  if (a <= 0) return null;
  return (
    <div style={{ position: "absolute", left: 60 - 30 * (1 - ease(0.1, 0.6, t)), top: 70, opacity: a, background: `${INK}eb`,
      borderLeft: `8px solid ${GOLD}`, padding: "20px 40px 26px 34px" }}>
      <div style={{ fontFamily: MONO, fontWeight: 700, fontSize: 22, letterSpacing: 4, color: GOLD }}>CHAPTER {chapter.n}</div>
      <div style={{ fontFamily: HEAVY, fontWeight: 900, fontSize: 54, color: PAPER, marginTop: 6 }}>{chapter.title}</div>
    </div>
  );
};

const Credit: React.FC<{ text: string }> = ({ text }) => (
  <div style={{ position: "absolute", right: 46, top: 34, maxWidth: 900, padding: "7px 14px", background: "#0b0b0ac0",
    fontFamily: MONO, fontSize: 15, letterSpacing: 1.5, color: "#c9d6d6", textTransform: "uppercase", textAlign: "right" }}>
    {text}
  </div>
);
