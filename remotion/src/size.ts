import { getInputProps } from "remotion";

// The frame every shot is laid out in: 1920x1080 for a film, 1080x1920 for a Short (timeline.json "format": "tall",
// passed as an input prop so it is known before any shot loads). Shots import W and H from here instead of assuming.
const props = (() => { try { return getInputProps() as { format?: string }; } catch { return {}; } })();
export const TALL = props.format === "tall";
export const W = TALL ? 1080 : 1920, H = TALL ? 1920 : 1080;

// On a phone a Short is about 2.8 times smaller than its pixels, and the apps cover its edges: their header at the top,
// the caption and buttons at the bottom and right. So small type grows, and words stay between SAFE_TOP and SAFE_BOTTOM.
export const SAFE_TOP = 232, SAFE_BOTTOM = 1500;
export const fs = (px: number) => (TALL ? Math.max(27, Math.round(px * 1.75)) : px);

// The largest size at which a text's longest word still fits a width (heavy type is about 0.74 em a letter).
export const fitWord = (text: string, max: number, width: number, em = 0.74) =>
  Math.floor(Math.min(max, width / (Math.max(1, ...String(text ?? "").split(/\s+/).map((w) => w.length)) * em)));
