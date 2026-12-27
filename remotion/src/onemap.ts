// The one map that carries through a film (tools/lib/onemap.mjs decides what is on it): how the camera gets from where it last stood
// to where it is wanted now. Pure arithmetic, so that it can be tested without drawing anything.
import type { SideColor } from "./types";

export type View = { center: [number, number]; span: number };
export type OneMap = {
  view: View; from: View | null;      // where it ends; where it stood last time
  move: { at: number; seconds: number } | null; there: number; mid: number;   // the way there, none if it stands there already; when it is over; the height the map is centred on, as a part of the frame
  at: number | null;                                  // when the land changes hands; null: it has already, or it is the first moment
  joined: boolean;                                    // it follows straight on another visit
  date: string; event: string; now: number; was: number | null; dates: { short: string; year: string; color: SideColor }[];
  sides: { name: string; color: SideColor; on: boolean; had: boolean }[];   // on: it holds something from now on; had: until now
  right: boolean;                                     // the list of them stands in the right corner, not the left
  size: number;                                       // of the names of the lands
};

const part = (x: number) => Math.max(0, Math.min(1, x));
const round = (lon: number) => ((lon + 540) % 360) - 180;   // the short way round the globe
const smooth = (x: number) => x * x * x * (x * (6 * x - 15) + 10);
const DRIFT = 0.05;   // how much further in it creeps once it is there: nothing on screen stands quite still

// The shot ends exactly on its view, so the next visit can begin there. Coming closer, the new place glides to the middle; going
// wider, the old one glides away from it: the same way run backwards.
export function travel(o: Pick<OneMap, "view" | "from" | "move">, t: number, D: number): View {
  const { center: to, span: end } = o.view, from = o.from, move = o.move;
  if (!from) return { center: to, span: end * (1 + 0.3 * (1 - smooth(part(t / Math.min(D, 7))))) };
  if (!move) return { center: to, span: from.span + (end - from.span) * part(t / D) };
  const u = smooth(part((t - move.at) / move.seconds)), done = move.at + move.seconds, near = end * (1 + DRIFT * (1 - part((t - done) / Math.max(0.1, D - done))));
  const span = Math.pow(from.span, 1 - u) * Math.pow(near, u), k = near <= from.span ? 1 - (span / from.span) * (1 - u) : (span / near) * u;
  return { center: [round(from.center[0] + round(to[0] - from.center[0]) * k), from.center[1] + (to[1] - from.center[1]) * k], span };
}
