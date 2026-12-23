// A QR code for a short address: bytes, the lowest error correction, up to 106 characters. Drawn on a screen, it needs no more.
// Returns rows of true (dark) and false. From the standard, ISO/IEC 18004.
const SIZES = [[19, 7], [34, 10], [55, 15], [80, 20], [108, 26]]; // data and correction bytes of versions 1 to 5, each in one block
const EXP = [], LOG = []; for (let i = 0, x = 1; i < 255; i++) { EXP[i] = x; LOG[x] = i; x = x & 128 ? (x << 1) ^ 0x11d : x << 1; }
const times = (a, b) => (a && b ? EXP[(LOG[a] + LOG[b]) % 255] : 0);
function correction(data, n) {
  let g = [1]; for (let i = 0; i < n; i++) { const next = Array(g.length + 1).fill(0); g.forEach((c, k) => { next[k] ^= c; next[k + 1] ^= times(c, EXP[i]); }); g = next; }
  const r = [...data, ...Array(n).fill(0)]; for (let i = 0; i < data.length; i++) { const c = r[i]; if (c) g.forEach((x, k) => { r[i + k] ^= times(x, c); }); } return r.slice(data.length);
}
const MASKS = [(y, x) => (y + x) % 2, (y) => y % 2, (_, x) => x % 3, (y, x) => (y + x) % 3, (y, x) => (Math.floor(y / 2) + Math.floor(x / 3)) % 2, (y, x) => ((y * x) % 2) + ((y * x) % 3), (y, x) => (((y * x) % 2) + ((y * x) % 3)) % 2, (y, x) => (((y + x) % 2) + ((y * x) % 3)) % 2];

export function qr(text) {
  const bytes = [...Buffer.from(text, "utf8")], v = SIZES.findIndex(([d]) => bytes.length + 2 <= d) + 1; if (!v) throw new Error("That address is too long for a QR code");
  const [room, extra] = SIZES[v - 1], n = 17 + 4 * v;
  let bits = `0100${bytes.length.toString(2).padStart(8, "0")}${bytes.map((b) => b.toString(2).padStart(8, "0")).join("")}`; bits += "0".repeat(Math.min(4, room * 8 - bits.length)); bits += "0".repeat((8 - (bits.length % 8)) % 8);
  const data = bits.match(/.{8}/g).map((b) => parseInt(b, 2)); for (let i = 0; data.length < room; i++) data.push(i % 2 ? 0x11 : 0xec);
  const stream = [...data, ...correction(data, extra)].map((b) => b.toString(2).padStart(8, "0")).join("");
  const m = Array.from({ length: n }, () => Array(n).fill(null)), put = (y, x, d) => { if (y >= 0 && x >= 0 && y < n && x < n) m[y][x] = !!d; };
  for (const [cy, cx] of [[3, 3], [3, n - 4], [n - 4, 3]]) for (let y = -4; y <= 4; y++) for (let x = -4; x <= 4; x++) { const r = Math.max(Math.abs(y), Math.abs(x)); put(cy + y, cx + x, r !== 2 && r !== 4); }
  if (v > 1) for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) put(n - 7 + y, n - 7 + x, Math.max(Math.abs(y), Math.abs(x)) !== 1);
  for (let i = 8; i < n - 8; i++) { put(6, i, i % 2 === 0); put(i, 6, i % 2 === 0); }
  // Where the format goes is kept free first, so that no data lands there.
  const format = (mask, on) => { let f = (1 << 3) | mask, r = f << 10; for (let i = 14; i >= 10; i--) if (r & (1 << i)) r ^= 0x537 << (i - 10); f = ((f << 10) | r) ^ 0x5412; const bit = (i) => on && (f >> i) & 1;
    for (let i = 0; i < 15; i++) { put(i < 6 ? i : i < 8 ? i + 1 : n - 15 + i, 8, bit(i)); put(8, i < 8 ? n - 1 - i : i < 9 ? 7 : 14 - i, bit(i)); } put(n - 8, 8, true); };
  format(0, false); const taken = m.map((r) => r.map((c) => c !== null)); let at = 0;
  for (let x = n - 1, up = true; x > 0; x -= 2, up = !up) { if (x === 6) x--; for (let i = 0; i < n; i++) { const y = up ? n - 1 - i : i; for (const c of [x, x - 1]) if (!taken[y][c]) m[y][c] = stream[at++] === "1"; } }
  const plain = m.map((r) => [...r]);
  // The pattern laid over it that leaves the fewest long runs and solid blocks.
  const cost = (q) => { let s = 0; for (const rows of [q, q[0].map((_, x) => q.map((r) => r[x]))]) for (const r of rows) { const t = r.map((c) => (c ? "1" : "0")).join(""); for (const run of t.match(/0+|1+/g)) if (run.length > 4) s += run.length - 2; s += 40 * ((t.match(/(?=10111010000)/g) ?? []).length + (t.match(/(?=00001011101)/g) ?? []).length); }
    for (let y = 1; y < n; y++) for (let x = 1; x < n; x++) if (q[y][x] === q[y - 1][x] && q[y][x] === q[y][x - 1] && q[y][x] === q[y - 1][x - 1]) s += 3; return s + 10 * Math.floor(Math.abs(q.flat().filter(Boolean).length / (n * n) - 0.5) * 20); };
  let best = null; MASKS.forEach((f, k) => { for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) m[y][x] = taken[y][x] ? plain[y][x] : plain[y][x] !== (f(y, x) === 0); format(k, true); const c = cost(m); if (!best || c < best.c) best = { c, m: m.map((r) => [...r]) }; });
  return best.m;
}
