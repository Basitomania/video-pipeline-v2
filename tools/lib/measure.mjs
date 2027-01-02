// What can be measured in a finished film, frame by frame and line by line, without asking anybody: flashes, pictures that stand
// still, sounds where nothing is said, lines louder or quieter than the rest, and words shown too briefly to read. Free.
//
// Each finding: { kind, must, shot, at, text, fix }. `must`: a fault of the film that no taste excuses; the rest are worth a look.
// Old film flickers by itself, so flashes in it are never counted.
import { spawn, execFileSync } from "node:child_process";
import { TEXT } from "./onscreen.mjs";

const W = 64, H = 36, PX = W * H, RATE = 16000;
// A stream of raw data from ffmpeg, handed on in pieces of `size` bytes.
function raw(args, size, each) {
  return new Promise((ok, no) => {
    const c = spawn("ffmpeg", ["-v", "error", ...args, "pipe:1"], { stdio: ["ignore", "pipe", "pipe"] }); let left = Buffer.alloc(0), n = 0, err = "";
    c.stdout.on("data", (d) => { let b = left.length ? Buffer.concat([left, d]) : d, i = 0; for (; i + size <= b.length; i += size) each(b.subarray(i, i + size), n++); left = Buffer.from(b.subarray(i)); });
    c.stderr.on("data", (d) => { err += d; }); c.on("error", no); c.on("close", (code) => (code === 0 ? ok(n) : no(new Error(`The film could not be read: ${err.trim().split("\n").at(-1)}`))));
  });
}
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[s.length >> 1] : 0; };

// Every frame, very small and in grey.
export async function framesOf(file) { const out = []; await raw(["-i", file, "-an", "-vf", `scale=${W}:${H}:flags=area,format=gray`, "-f", "rawvideo"], PX, (b) => { out.push(Uint8Array.from(b)); }); return out; }

// ---------------------------------------------------------------- the picture
// A flash: a patch brightens or darkens as one and is back within three frames. Movement does not come back, and a page that
// scrolls past brightens in some places while it darkens in others. Tuned on a film with a flashing street (Dec 2026): 38 frames
// there, none once it was mended, and at most one in any other shot.
const JUMP = 10, PART = 0.015, BACK = 3;
export function flashesIn(frames, from, to) {
  const hit = [];
  for (let f = from + 1; f < to - 1; f++) for (let k = 1; k <= BACK && f + k < to; k++) {
    const a = frames[f - 1], b = frames[f], c = frames[f + k]; let up = 0, down = 0;
    for (let i = 0; i < PX; i++) { const p = b[i] - a[i], q = b[i] - c[i]; if (Math.abs(a[i] - c[i]) < Math.abs(p) / 3) { if (p > JUMP && q > JUMP) up++; else if (p < -JUMP && q < -JUMP) down++; } }
    if (Math.max(up, down) > PX * PART && Math.max(up, down) >= 6 * Math.min(up, down)) { hit.push(f); break; }
  }
  return hit;
}
// The longest stretch in which nothing moves, in frames: { from, frames }.
export function stillIn(frames, from, to) {
  let best = { from, frames: 0 }, start = from;
  for (let f = from + 1; f <= to; f++) {
    let d = 255; if (f < to) { d = 0; const a = frames[f - 1], b = frames[f]; for (let i = 0; i < PX; i++) if (a[i] !== b[i]) d++; }
    if (d > 2) { if (f - start > best.frames) best = { from: start, frames: f - start }; start = f; }
  }
  return best;
}

// ---------------------------------------------------------------- the sound
export function soundOf(file) { const b = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "pipe:1"], { maxBuffer: 1 << 30 }), x = new Float32Array(b.length >> 2); for (let i = 0; i < x.length; i++) x[i] = b.readFloatLE(i * 4); return x; }
const TICK = RATE / 100; // 10 ms
const db = (x) => 20 * Math.log10(Math.max(1e-6, x));
// Loudness of every 10 ms, in dB.
export function levels(sound) { const out = []; for (let i = 0; i + TICK <= sound.length; i += TICK) { let s = 0; for (let j = i; j < i + TICK; j++) s += sound[j] * sound[j]; out.push(db(Math.sqrt(s / TICK))); } return out; }
// Scraps of sound with silence on both sides, too short to be a word: [{ from, to }], in seconds.
export function scraps(lv) {
  const runs = []; let cur = null;
  lv.forEach((v, t) => { if (v > -45) { if (!cur || t - cur[1] > 4) runs.push(cur = [t, t]); cur[1] = t; } });
  return runs.flatMap(([a, b], i) => (b - a < 20 && (i ? a - runs[i - 1][1] : 99) >= 25 && (i < runs.length - 1 ? runs[i + 1][0] - b : 99) >= 25 ? [{ from: a / 100, to: (b + 1) / 100 }] : []));
}
// A short word between two pauses is no scrap: the words of the narration, with their times, say so.
export const spoken = (s, words = []) => words.some((w) => Math.min(s.to, w.end) - Math.max(s.from, w.start) >= 0.7 * Math.max(s.to - s.from, w.end - w.start));
// The frames in which a flat map dives to a place. Coasts and islands rush past there, which looks like flashing at this size.
export const diving = (c, fps) => (c.visual === "map" && c.map?.dive ? [Math.floor(c.map.dive.at * fps), Math.ceil((c.map.dive.at + c.map.dive.seconds) * fps)] : null);
// How loud each line is against the usual line, in dB.
export function lineLevels(lv, lines) {
  const loud = lines.map((l) => { const x = lv.slice(Math.round(l.start * 100), Math.round(l.end * 100)).filter((v) => v > -45); return x.length ? 10 * Math.log10(x.reduce((n, v) => n + 10 ** (v / 10), 0) / x.length) : null; }), mid = median(loud.filter((v) => v !== null));
  return lines.map((l, i) => ({ id: l.id, off: loud[i] === null ? 0 : +(loud[i] - mid).toFixed(1) }));
}

// ---------------------------------------------------------------- all of it, for one film
const count = (x) => String(x).split(/\s+/).filter(Boolean).length, sec = (n) => `${n.toFixed(1)} s`;
const FILMED = (c) => !!c.footage || ["archive_footage", "footage"].includes(c.visual);
// The number of words in a shot that is up too briefly to read them, else 0. Only the kinds of shot that draw their words count: a
// board, an org chart and a 3D scene carry the planned words along without showing them.
const DRAWS = new Set([...TEXT, "footage"]);
export function tooBrief(c, fps) { const words = DRAWS.has(c.visual) ? (c.text ?? []).reduce((n, t) => n + count(t), 0) : 0; return words >= 8 && words / Math.max(0.5, c.frames / fps - 0.7) > 3.3 ? words : 0; }
// `tl`: the timeline the film was made from. `cap`: audio/captions.json. `voice`: audio/voice.wav, or null.
export async function measure({ file, tl, cap, voice }) {
  const frames = await framesOf(file), out = [], fps = tl.fps, shots = {}, add = (kind, must, shot, f, text, fix) => out.push({ kind, must, shot, at: +(f / fps).toFixed(2), frame: f, text, fix });
  if (Math.abs(frames.length - tl.durationInFrames) > fps / 5) add("length", true, null, 0, `The film has ${frames.length} frames and its plan ${tl.durationInFrames}: they are not the same version`, "Render the film again");
  const shotAt = (t) => tl.clips.findLast((c) => c.from <= t * fps) ?? tl.clips[0];
  for (const c of tl.clips) {
    const from = Math.min(c.from + tl.transitionFrames, c.from + c.frames - 1), to = Math.min(frames.length, c.from + c.frames - 1), seconds = c.frames / fps;
    shots[c.id] = signature(frames, from, to);
    if (to - from < 4) continue;
    if (!FILMED(c)) {
      const dive = diving(c, fps), hit = flashesIn(frames, from, to).filter((f) => !dive || f < c.from + dive[0] || f > c.from + dive[1]);
      if (hit.length > 1) add("flash", true, c.id, hit[0], `The picture flashes: ${hit.length} of its ${to - from} frames jump in brightness and back`, c.visual === "scene3d" ? "Render this 3D scene again; if it still flashes, its set needs mending" : "Render this shot again");
      const still = stillIn(frames, from, to); if (still.frames > fps * 5) add("still", false, c.id, still.from, `Nothing moves for ${sec(still.frames / fps)}`, "Add a slow move, or cut the shot in two");
    }
    const words = tooBrief(c, fps);
    if (words) add("brief", false, c.id, from, `${words} words to read in ${sec(seconds)}`, "Write less on screen, or keep the shot up longer");
  }
  if (voice && cap) {
    const lv = levels(soundOf(voice)), lead = leadOf(tl, cap);
    for (const s of scraps(lv).filter((x) => !spoken(x, cap.words))) { const t = s.from + lead(s.from), c = shotAt(t); add("scrap", true, c.id, Math.round(t * fps), "A short stray sound, with silence on both sides", "Build the recording again (free), or record the line before it again"); }
    for (const l of lineLevels(lv, cap.lines)) if (Math.abs(l.off) >= 4) { const x = cap.lines.find((y) => y.id === l.id), t = x.start + lead(x.start); add("level", false, shotAt(t).id, Math.round(t * fps), `Line ${l.id} is ${Math.abs(l.off)} dB ${l.off > 0 ? "louder" : "quieter"} than the other lines`, "Record this line again"); }
  }
  return { findings: out, shots };
}
// The film can wait before the first word and before a chapter: how much later a moment of the recording is heard in it.
function leadOf(tl, cap) {
  const first = cap.cues?.map((q, i) => [q.start, (tl.captions?.[i]?.start ?? q.start) - q.start]) ?? [];
  return (t) => first.findLast(([s]) => s <= t)?.[1] ?? first[0]?.[1] ?? 0;
}
// What a shot looks like, in a few bytes: three moments of it, 16 x 9. Two renders of one shot are alike when these are.
function signature(frames, from, to) {
  return [0.2, 0.55, 0.9].map((p) => { const f = frames[Math.min(frames.length - 1, Math.round(from + (to - 1 - from) * p))], out = Buffer.alloc(144); if (!f) return out; for (let y = 0; y < 9; y++) for (let x = 0; x < 16; x++) { let n = 0; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) n += f[(y * 4 + j) * W + x * 4 + i]; out[y * 16 + x] = n >> 4; } return out; }).map((b) => b.toString("base64")).join(".");
}
export function sameLook(a, b) {
  if (!a || !b) return false; const [x, y] = [a, b].map((s) => Buffer.concat(s.split(".").map((p) => Buffer.from(p, "base64")))); if (x.length !== y.length) return false;
  for (let k = 0; k < x.length; k += 144) { let n = 0; for (let i = k; i < k + 144; i++) n += Math.abs(x[i] - y[i]); if (n / 144 > 4) return false; } return true;
}
