import { Easing, interpolate } from "remotion";

// Neutral darks (Corvid-style): warm charcoal rather than the earlier teal.
export const INK = "#151412", PAPER = "#f4ebd4", GOLD = "#ffda36", RED = "#ff4a32", DIM = "#b5afa3", SEA = "#17191a";
// One colour for each side of the story, the same in every shot (tools/lib/sides.mjs gives them out). "plain" is nobody's.
export const SIDE: Record<string, string> = { red: RED, blue: "#3f9dff", green: "#4fd6a8", gold: "#ffb81c", plain: "#d9d3c4" };
// The colours of a map: the film's, near black and grey, and daylight, for a Short that has to be seen on a phone in the first second.
export const MAP = {
  dark: { sea: ["#16181a", "#070808"], grid: "#ffffff08", land: "#5b5a56", coast: "#8a867d66", lake: "#101112", shore: "#8a867d55", border: "#c9c3b566", water: "#a9a8a2", edge: "#000000d0", shadow: "0 0 8px #000, 0 1px 3px #000" },
  bright: { sea: ["#2f86a8", "#1d5f7e"], grid: "#ffffff14", land: "#d3bf8f", coast: "#fff6dccc", lake: "#3a8cac", shore: "#fff6dc99", border: "#5d4a2ccc", water: "#dff3fa", edge: "#06263680", shadow: "0 0 10px #1c1408, 0 0 5px #1c1408, 0 2px 4px #1c1408" },
};
export const SANS = '"Helvetica Neue", Arial, sans-serif';
export const HEAVY = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
export const SERIF = 'Georgia, "Times New Roman", serif';
export const MONO = '"SFMono-Regular", Menlo, "Courier New", monospace';

// 0 -> 1 between seconds a and b, eased; the building block of every reveal.
// What comes in at `at` and takes `long` seconds to be there.
export const comes = (at: number, long: number, t: number) => ease(at, at + long, t);
export const ease = (a: number, b: number, t: number) =>
  interpolate(t, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.33, 0, 0.2, 1) });
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
