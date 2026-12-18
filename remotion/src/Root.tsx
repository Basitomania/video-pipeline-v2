import { Composition, staticFile } from "remotion";
import { Documentary } from "./Documentary";
import type { Timeline } from "./types";

// One composition for every project: --props='{"project":"<slug>"}' picks remotion/public/<slug>/timeline.json.
export const RemotionRoot = () => (
  <Composition
    id="Documentary"
    component={Documentary}
    fps={30}
    width={1920}
    height={1080}
    durationInFrames={30}
    defaultProps={{ project: "_test-longform", timeline: null as Timeline | null }}
    calculateMetadata={async ({ props }) => {
      const timeline: Timeline = await (await fetch(staticFile(`${props.project}/timeline.json`))).json();
      return { durationInFrames: timeline.durationInFrames, fps: timeline.fps, width: timeline.width, height: timeline.height, props: { ...props, timeline } };
    }}
  />
);
