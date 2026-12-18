// Outlines seen from a tilted camera. A large country can reach behind the camera, and a point there projects to the
// wrong side of the picture, so its fill flips over and flashes across the map. Cut each outline off in front of the
// camera before it is projected. Points are [x, y, z] as the camera sees them: it looks along -z, so z < 0 is in front.
export type P3 = [number, number, number];
const cut = (a: P3, b: P3, z: number): P3 => { const f = (z - a[2]) / (b[2] - a[2]); return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, z]; };

// A closed outline: what is left of it at least `near` in front, still closed.
export function clipRing(ring: P3[], near: number): P3[] {
  const z = -near, out: P3[] = [];
  ring.forEach((b, i) => {
    const a = ring[(i + ring.length - 1) % ring.length], ina = a[2] <= z, inb = b[2] <= z;
    if (ina !== inb) out.push(cut(a, b, z));
    if (inb) out.push(b);
  });
  return out.length < 3 ? [] : out;
}
// An open line: the pieces of it that are in front.
export function clipLine(line: P3[], near: number): P3[][] {
  const z = -near, out: P3[][] = []; let run: P3[] = [];
  line.forEach((b, i) => {
    const a = line[i - 1], inb = b[2] <= z;
    if (a && (a[2] <= z) !== inb) run.push(cut(a, b, z));
    if (inb) run.push(b); else if (run.length) { if (run.length > 1) out.push(run); run = []; }
  });
  if (run.length > 1) out.push(run);
  return out;
}
