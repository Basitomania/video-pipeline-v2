// The contract with the pipeline: remotion/public/<project>/timeline.json, written by tools/assemble/plan.mjs.
import type { Dive } from "./dive";
import type { OneMap } from "./onemap";
import type { Key } from "./shots/KeyWords";

// In a film that lists its sides (tools/lib/sides.mjs) what is on a map has a colour: the side's, or "plain". Without a list there is none.
export type SideColor = "red" | "blue" | "green" | "gold" | "plain";
export type Place = { name: string; lon: number; lat: number; color?: SideColor; was?: SideColor; kept?: boolean; at?: number };   // on the one map: its colour until the land under it changes hands; it was there on the last visit already; `at`: when it comes in, if it waits for its words
export type MapSpec = {
  center: [number, number]; span: number; places: Place[]; arrows: { from: string; to: string; color?: SideColor; at?: number }[]; label: string;
  year?: number | null; regions?: Place[];
  // Country fills (plan.mjs resolves them; their shapes are in the shot's world file, same order).
  fills?: { label: string; color: SideColor; inside?: boolean; gone?: boolean; turns?: boolean; at: number; until?: number | null; labelAt: [number, number]; countries: string[] }[];
  lines?: { label: string; style: "border" | "treaty" | "front" | "route"; points: { lon: number; lat: number }[]; fact_ids: string[]; color?: SideColor }[];
  dive?: Dive;                       // the camera goes down to one of the places (dive.ts); its closer outlines are in the world file
  one?: OneMap;                      // a visit to the one map that carries through the film (onemap.ts, shots/DateStrip.tsx)
  world: string;
  bright?: boolean;                  // a daylight map: sand and blue, for a Short that opens on it (tools/lib/shorts-methods.mjs)
  // Present when plan.mjs found elevation tiles for the shot: x0/y0 are the top-left tile at zoom z.
  terrain?: { z: number; x0: number; y0: number; nx: number; ny: number; credit: string; tiles: { file: string; col: number; row: number }[] };
};
// A 3D city shot around a focus point (plan.mjs builds `file` from OpenStreetMap; see tools/maps/city.mjs).
export type CitySpec = {
  lon: number; lat: number; radius?: number; // focus point, and metres of street plan around it
  label?: string; glow?: boolean;            // label and red glow at the focus
  date?: string; place?: string;             // top-left stamp, e.g. "3 November 1903" / "Panama City"
  caption?: string; year?: number | null;    // bottom-left note; a year before 1950 caps the storeys
  file: string;
};
// An illustrative 3D reconstruction (remotion/src/shots/Scene3D.tsx). Text on it comes from the narration.
export type Scene3DSpec = {
  set: "study" | "warship" | "chamber" | "commons" | "westminster" | "street" | "harbour" | "dig" | "march" | "town" | "hotel" | "gold" | "station" | (string & {});   // or one of your own (ownSets in tools/render3d/clips.mjs)
  lon?: number; lat?: number; radius?: number; year?: number; glow?: boolean;   // town: where, how far round, the period, the square lit
  look?: "cinematic" | "clean";           // cinematic (default): haze, bloom, film grade, letterbox bars
  date?: string; place?: string;          // top-left stamp
  figure?: string; lines?: string[];      // a large figure lower left, with short lines under it
  say?: (string | null)[]; linesAt?: (number | null)[];   // words that bring each line in as they are spoken; plan.mjs times them
  people?: boolean;                       // study: two figures at the desk
  shot?: "wide" | "page";                 // study: the room, or close on the page
  paper?: string;                         // study: image file of a real page lying on the desk (plan.mjs fills it)
  room?: "study" | "hotel";               // study: the desk in a hotel room (Blender only; drawn live as the study)
  ships?: number;                         // warship, harbour: 1 to 3
  flag?: "none" | "american" | "british" | "french" | "russian" | "dutch"; // warship: whose ships (Blender only; none unless the script says)
  style?: "european" | "colonial";        // street
  crowd?: "none" | "few" | "crowd" | "troops"; time?: "day" | "night"; // street, harbour
  ship?: "steam" | "sail";                // harbour
  state?: "working" | "abandoned"; land?: "jungle" | "dry"; // dig
  view?: string; variant?: number;        // the camera (clips.mjs lists each set's), and another place of the same kind
  clip?: string;                          // a Blender render of the scene (plan.mjs fills it), played instead of the live set
};
// The evidence board as one shot shows it (laid out by tools/assemble/board.mjs). `fresh` marks what this shot adds.
export type BoardItem = { id: string; kind: "tag" | "photo" | "card" | "note"; text: string; image: string | null; x: number; y: number; w: number; h: number; rot: number; fresh: boolean };
export type BoardShot = { size: [number, number]; view: "new" | "all"; items: BoardItem[]; links: { a: string; b: string; fresh: boolean }[] };
export type Clip = {
  id: string; visual: string; from: number; frames: number; text: string[]; textAt?: (number | null)[]; tints?: (SideColor | null)[]; closer?: { at: number; zoom: number }; dark?: boolean; asset: string;
  chapterCard?: { n: number; title: string } | null;
  org?: OrgSpec | null;                                 // visual "org_chart"   // visual "chapter_card": a full-screen chapter title
  images: { file: string; size: [number, number] | null }[]; credit: string; label: string;
  highlights: (number[])[]; chapter: { n: number; title: string } | null; map: MapSpec | null; video: string | null;
  source?: { title: string; publisher: string; url: string } | null;
  quote?: string;
  key?: Key | null;                                     // document: its few words that fill the screen after the marking (KeyWords.tsx)
  city?: CitySpec | null;
  board?: BoardShot | null;
  backdrop?: { file: string; size: [number, number] | null; vivid?: boolean } | null;
  footage?: { file: string; seconds: number; label?: string; modern?: boolean } | null;  // archive film for this scene (tools/assets/footage.mjs); modern: filmed lately, so in colour and filling the frame
  post?: string | null;
  scene3d?: Scene3DSpec | null;  // address of a real social post captured by tools/assets/social.mjs
};
export type Timeline = {
  project: string; fps: number; width: number; height: number; durationInFrames: number; transitionFrames: number;
  audio: string; clips: Clip[]; chapters: { id: string; title: string; start: number }[];
  captions: { start: number; end: number; text: string }[];
  chapterCards?: "opening";                          // no chapter cards: the first shot plays over the opening pause
  format?: "tall"; words?: { text: string; start: number; end: number }[];   // a Short: 9:16, captioned word by word
};

// An org chart: nodes with their parent (none for a root); "dashed" marks a contested or irregular link.
export type OrgSpec = {
  title: string;
  nodes: { id: string; label: string; sub?: string; parent?: string | null; link?: "solid" | "dashed"; link_label?: string; color?: SideColor }[];
  highlights?: { node: string; at: number }[];
};
