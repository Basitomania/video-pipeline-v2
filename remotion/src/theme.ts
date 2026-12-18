import { Easing, interpolate } from "remotion";

// Neutral darks (Corvid-style): warm charcoal rather than the earlier teal.
export const INK = "#151412", PAPER = "#f4ebd4", GOLD = "#ffda36", RED = "#ff4a32", DIM = "#b5afa3", SEA = "#17191a";
export const SANS = '"Helvetica Neue", Arial, sans-serif';
export const HEAVY = '"Arial Black", "Helvetica Neue", Arial, sans-serif';
export const SERIF = 'Georgia, "Times New Roman", serif';
export const MONO = '"SFMono-Regular", Menlo, "Courier New", monospace';

// 0 -> 1 between seconds a and b, eased; the building block of every reveal.
export const ease = (a: number, b: number, t: number) =>
  interpolate(t, [a, b], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp", easing: Easing.bezier(0.33, 0, 0.2, 1) });
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
