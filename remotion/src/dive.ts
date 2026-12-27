// A dive: the map holds wide, then the camera goes down fast to one exact place and stays there (Map.tsx draws it, plan.mjs times
// it). Pure arithmetic, so that it can be tested without drawing anything.
export type Dive = { at: number; seconds: number; to: [number, number]; span: number; name: string };

const part = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => x * x * x * (x * (6 * x - 15) + 10);   // at rest at both ends, fastest in the middle
export const round = (lon: number) => ((lon + 540) % 360) - 180;     // the short way round the globe

// How far down the camera is: 0 wide, 1 there.
export const depth = (d: Dive, t: number) => smooth(part((t - d.at) / d.seconds));

// Where the camera looks and how many degrees it sees, from the wide view it would have had (`center`, `span`). The scale changes by
// equal factors, not equal steps, or most of the way would be over in the first frames; and the place glides to the middle in a
// straight line on the screen. Once there it still moves in a little: nothing on screen stands quite still.
export function look(d: Dive, center: [number, number], span: number, t: number): { center: [number, number]; span: number; u: number } {
  const u = depth(d, t), end = d.span * (1.12 - 0.12 * smooth(part((t - d.at - d.seconds) / 6))), s = Math.pow(span, 1 - u) * Math.pow(end, u), k = (s / span) * (1 - u);
  return { center: [round(d.to[0] + round(center[0] - d.to[0]) * k), d.to[1] + (center[1] - d.to[1]) * k], span: s, u };
}

// The outline a place stands on, if it is a small one: an island. The ring round the place is made to fit it.
export function isle(land: number[][][], [lon, lat]: [number, number], most: number): number[][] | null {
  const holds = (r: number[][]) => { let yes = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > lat) !== (r[j][1] > lat) && lon < ((r[j][0] - r[i][0]) * (lat - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) yes = !yes; return yes; };
  const wide = (r: number[][]) => { const x = r.map((p) => p[0]), y = r.map((p) => p[1]); return Math.max(Math.max(...x) - Math.min(...x), Math.max(...y) - Math.min(...y)); };
  return land.find((r) => r.length > 2 && r.length < 5000 && wide(r) < most && holds(r)) ?? null;
}

// The part of a line, in pixels, that is in or near the picture, in pieces. On the way down a border thousands of times as long as the
// screen would otherwise be drawn dash by dash outside it, at several seconds a frame.
export function inFrame(pts: number[][], w: number, h: number, pad = 80): number[][][] {
  const out: number[][][] = []; let run: number[][] = [];
  const end = () => { if (run.length > 1) out.push(run); run = []; };
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], dx = pts[i][0] - x0, dy = pts[i][1] - y0; let a = 0, b = 1;
    for (const [p, q] of [[-dx, x0 + pad], [dx, w + pad - x0], [-dy, y0 + pad], [dy, h + pad - y0]]) {
      if (p === 0) { if (q < 0) b = -1; } else if (p < 0) a = Math.max(a, q / p); else b = Math.min(b, q / p);
    }
    if (a >= b) { end(); continue; }
    if (a > 0 || !run.length) { end(); run.push([x0 + a * dx, y0 + a * dy]); }
    run.push([x0 + b * dx, y0 + b * dy]); if (b < 1) end();
  }
  end(); return out;
}
