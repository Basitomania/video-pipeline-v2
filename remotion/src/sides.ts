// Which side of its dot a place's name goes on. Two places close together would print their names over each other, so the
// western one's goes to its left. Judged once for the whole shot, from where the places are when it starts and when it has
// settled (`frames`), so that a name never changes sides as the camera moves in.
// true: left, false: right, null: nothing is near it, and the edge of the picture decides, as for any other name.
export type Spot = { name: string; x: number; y: number };
type Box = { x0: number; x1: number; y0: number; y1: number };
const LETTER = 19, HIGH = 44, LIFT = 36;
const box = (s: Spot, left: boolean, dy = 0): Box => { const w = 20 + s.name.length * LETTER; return { x0: left ? s.x - w : s.x - 10, x1: left ? s.x + 10 : s.x + w, y0: s.y + dy - HIGH / 2, y1: s.y + dy + HIGH / 2 }; };
const shared = (a: Box, b: Box) => Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0)) * Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
// How much of the arrows runs through the letters of a name (they start a little way from the dot, where an arrow may end).
// It weighs far less than a name printed over another name, which is worse to read.
const through = (s: Spot, left: boolean, dy: number, arrows: number[][][]) => {
  const w = 20 + s.name.length * LETTER, x0 = left ? s.x - w : s.x + 16, x1 = left ? s.x - 16 : s.x + w, y0 = s.y + dy - 18, y1 = s.y + dy + 18;
  return arrows.reduce((n, pts) => n + pts.slice(1).reduce((m, [x, y], k) => { const mx = (x + pts[k][0]) / 2, my = (y + pts[k][1]) / 2; return mx > x0 && mx < x1 && my > y0 && my < y1 ? m + Math.hypot(x - pts[k][0], y - pts[k][1]) * 4 : m; }, 0), 0);
};
// `arrows`: the arrows as they run in each frame. A name also leaves the side an arrow comes in on, if the other is free.
export function nameSides(frames: Spot[][], W: number, arrows: number[][][][] = []): (boolean | null)[] {
  const last = frames[frames.length - 1] ?? [], sides = last.map((s) => s.x > W * 0.72), before = [...sides], all = last.map((_, i) => i);
  const over = (i: number, left: boolean) => frames.reduce((n, f, k) => n + all.reduce((m, j) => (j === i ? m : m + shared(box(f[i], left), box(f[j], sides[j]))), through(f[i], left, 0, arrows[k] ?? [])), 0);
  const cost = (i: number, left: boolean) => over(i, left) + frames.reduce((n, f) => { const b = box(f[i], left); return n + (Math.max(0, 40 - b.x0) + Math.max(0, b.x1 - (W - 40))) * 1e3; }, 0);
  const crowded = all.map((i) => over(i, sides[i]) > 0), west = [...all].sort((a, b) => last[a].x - last[b].x);
  for (let pass = 0, moved = crowded.some(Boolean); moved && pass < 4; pass++) { moved = false; for (const i of west) if (over(i, sides[i]) > 0 && cost(i, !sides[i]) < cost(i, sides[i])) { sides[i] = !sides[i]; moved = true; } }
  return all.map((i) => (crowded[i] || sides[i] !== before[i] ? sides[i] : null));
}
// A name that an arrow still runs through, because both its sides are taken, goes a line up, or else a line down: how far, for each place.
export function nameLifts(frames: Spot[][], sides: boolean[], arrows: number[][][][]): number[] {
  const lifts = sides.map(() => 0), all = sides.map((_, i) => i);
  const cost = (i: number, dy: number) => frames.reduce((n, f, k) => n + all.reduce((m, j) => (j === i ? m : m + shared(box(f[i], sides[i], dy), box(f[j], sides[j], lifts[j]))), through(f[i], sides[i], dy, arrows[k] ?? [])), 0);
  for (const i of all) if (frames.some((f, k) => through(f[i], sides[i], 0, arrows[k] ?? []) > 0)) lifts[i] = [0, -LIFT, LIFT].reduce((a, b) => (cost(i, b) < cost(i, a) ? b : a));
  return lifts;
}
