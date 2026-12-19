import { AbsoluteFill, Audio, staticFile, useCurrentFrame } from "remotion";
import { TransitionSeries, linearTiming } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import type { Timeline } from "./types";
import { Shot } from "./shots/Shot";
import { SANS, ease } from "./theme";
import { TALL } from "./size";
import { TallCaptions } from "./shots/Tall";

// Shots play in a TransitionSeries with crossfades. A transition overlaps two shots and would
// shorten the film, pulling every later picture ahead of its words; so each shot except the last
// is lengthened by the overlap, and every shot still starts exactly when its words do.
export const Documentary: React.FC<{ project: string; timeline: Timeline | null }> = ({ project, timeline }) => {
  if (!timeline) return null;
  const T = timeline.transitionFrames;
  const clips = timeline.clips;
  return (
    <AbsoluteFill style={{ backgroundColor: "#091921" }}>
      <TransitionSeries>
        {clips.flatMap((c, i) => {
          const last = i === clips.length - 1;
          const parts = [
            <TransitionSeries.Sequence key={c.id} durationInFrames={c.frames + (last ? 0 : T)}>
              <Shot clip={c} project={project} fps={timeline.fps} />
            </TransitionSeries.Sequence>,
          ];
          if (!last) parts.push(<TransitionSeries.Transition key={`${c.id}-t`} presentation={fade()} timing={linearTiming({ durationInFrames: T })} />);
          return parts;
        })}
      </TransitionSeries>
      <Captions timeline={timeline} />
      <Opening timeline={timeline} />
      <Ending timeline={timeline} />
      <Audio src={staticFile(`${project}/${timeline.audio}`)} />
    </AbsoluteFill>
  );
};

// Without a chapter card, the first shot rises out of black while the music comes up, ahead of the voice.
const Opening: React.FC<{ timeline: Timeline }> = ({ timeline }) => {
  const t = useCurrentFrame() / timeline.fps;
  return timeline.chapterCards !== "opening" || t > 1.5 ? null : <AbsoluteFill style={{ background: "#000", opacity: 1 - ease(0.1, 1.5, t) }} />;
};

// A film closes on black rather than stopping on its last picture. A Short does not: it loops.
const Ending: React.FC<{ timeline: Timeline }> = ({ timeline }) => {
  const t = useCurrentFrame() / timeline.fps, end = timeline.durationInFrames / timeline.fps;
  return TALL || t < end - 1.2 ? null : <AbsoluteFill style={{ background: "#000", opacity: ease(end - 1.2, end - 0.15, t) }} />;
};

// Captions run on the narration's clock across the whole film, so they never jump at a cut.
const Captions: React.FC<{ timeline: Timeline }> = ({ timeline }) => {
  const t = useCurrentFrame() / timeline.fps;
  if (TALL) return <TallCaptions words={timeline.words ?? []} t={t} />;
  const cue = timeline.captions.find((c) => t >= c.start && t < c.end);
  return (
    <AbsoluteFill style={{ pointerEvents: "none" }}>
      <div style={{ position: "absolute", left: 0, right: 0, bottom: 0, height: 210,
        background: "linear-gradient(to bottom, rgba(6,6,6,0) 0%, rgba(6,6,6,0.78) 68%, rgba(6,6,6,0.92) 100%)" }} />
      {cue && (
        <div style={{ position: "absolute", left: 160, right: 160, bottom: 62, textAlign: "center", fontFamily: SANS, fontWeight: 700,
          fontSize: 38, lineHeight: 1.25, color: "#fffbeb", textShadow: "0 2px 10px #000", textWrap: "balance",
          opacity: ease(0, 0.12, t - cue.start) * ease(0, 0.12, cue.end - t) }}>
          {cue.text}
        </div>
      )}
    </AbsoluteFill>
  );
};
