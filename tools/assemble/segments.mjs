// The film in pieces: every shot in timeline.json is rendered to its own silent clip and kept, so a correction
// renders only the shots it touches. tools/assemble/remotion.mjs joins them (one shot, one chapter or the whole
// film) and lays the one mastered sound mix on top, so the volume never steps at a join.
//
// A shot's clip covers the frames [from, from + frames) of the film, which include the dissolve out of the shot
// before it. Its key is a fingerprint of everything those frames can show: the shot and the one before it, the
// captions over them, the content of every file they use, and the code that draws them. Positions are relative to
// the shot, so a shot that only moved (because an earlier line got longer) is reused. An evidence board shot
// carries the whole board as it stands, so changing an early board shot also renews the later ones.
//
// Kept in projects/<p>/cache/segments/<final|draft>/<key>.mp4.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const remotionDir = path.join(root, "remotion"), src = path.join(remotionDir, "src");
const sha = (x) => crypto.createHash("sha256").update(x).digest("hex");

// Same settings as remotion/remotion.config.ts (the renderer API does not read that file). A draft is half size.
export const QUALITY = {
  final: { crf: 20, jpegQuality: 92, scale: 1 },
  draft: { crf: 27, jpegQuality: 80, scale: 0.5 },
};

// ---------------------------------------------------------------- what a shot depends on
// The source files behind one kind of shot: its component and all it imports (types do not draw anything).
const COMPONENT = { map: ["Map", "Terrain"], city: ["City"], scene3d: ["Scene3D"], footage: ["Footage", "Photo"], board: ["Board"], org_chart: ["OrgChart"],
  archive_photo: ["Photo"], archive_footage: ["Photo"], document: ["Document"], chapter_card: ["ChapterCard"] };
export function codeFiles(visual) {
  const seen = new Set();
  const add = (f) => {
    if (seen.has(f) || !fs.existsSync(f)) return;
    seen.add(f);
    if (path.basename(f) === "Shot.tsx") return; // it imports every kind; only this shot's own kind matters
    for (const m of fs.readFileSync(f, "utf8").matchAll(/^import (?!type\b)[^;]*?from "(\.[^"]+)"/gm)) {
      const base = path.resolve(path.dirname(f), m[1]);
      add([`${base}.tsx`, `${base}.ts`].find((x) => fs.existsSync(x)) ?? base);
    }
  };
  for (const f of ["Root.tsx", "Documentary.tsx", "theme.ts"]) add(path.join(src, f));
  for (const c of COMPONENT[visual] ?? ["Cards"]) add(path.join(src, "shots", `${c}.tsx`));
  add(path.join(src, "shots", "Cards.tsx")); // Shot.tsx falls back to a title card
  return [...seen].sort();
}
const codeCache = {};
const codeHash = (visual) => (codeCache[visual] ??= sha(codeFiles(visual).map((f) => path.relative(src, f) + fs.readFileSync(f, "utf8")).join("\0")));

// Every file a clip names, wherever in its spec the name is, by content.
export function filesIn(value, pub, found = new Set()) {
  if (typeof value === "string") { if (value && value.length < 200 && /\.\w{2,5}$/.test(value) && fs.existsSync(path.join(pub, value))) found.add(value); }
  else if (value && typeof value === "object") for (const v of Object.values(value)) filesIn(v, pub, found);
  return found;
}

// timeline.json's shots as segments: { i, id, chapter, from, frames, key, file, cached }.
export function segmentsOf(project, timeline, quality = "final") {
  const slug = path.basename(project), pub = path.join(remotionDir, "public", slug);
  const dir = path.join(project, "cache", "segments", quality);
  const versions = JSON.parse(fs.readFileSync(path.join(remotionDir, "package.json"), "utf8")).dependencies;
  const hashes = {}, fileHash = (f) => (hashes[f] ??= sha(fs.readFileSync(path.join(pub, f))));
  const bare = (c) => { if (!c) return null; const { from, ...rest } = c; return rest; };
  const { fps, width, height, transitionFrames, clips, chapters } = timeline, captions = timeline.words ?? timeline.captions;
  const ms = (x) => Math.round(x * 1000);
  return clips.map((c, i) => {
    const prev = clips[i - 1] ?? null, a = c.from / fps, b = (c.from + c.frames) / fps;
    const cues = captions.filter((q) => q.end > a && q.start < b).map((q) => [ms(q.start - a), ms(q.end - a), q.text]);
    const files = [...filesIn([c, prev], pub)].sort().map((f) => [f, fileHash(f)]);
    const key = sha(JSON.stringify([1, QUALITY[quality], versions, fps, width, height, transitionFrames, bare(c), bare(prev), cues, files,
      codeHash(c.visual), prev && codeHash(prev.visual), i === clips.length - 1])).slice(0, 24);
    const mid = a + (b - a) / 2, ch = (chapters ?? []).filter((x) => x.start <= mid).at(-1);
    const file = path.join(dir, `${key}.mp4`);
    return { i, id: c.id, chapter: ch?.id ?? null, visual: c.visual, from: c.from, frames: c.frames, key, file, cached: fs.existsSync(file), format: timeline.format };
  });
}

// ---------------------------------------------------------------- rendering
// The headless Chrome Playwright installed, as in remotion.config.ts.
function chrome() {
  const cache = path.join(os.homedir(), "Library/Caches/ms-playwright");
  const shell = fs.existsSync(cache) ? fs.readdirSync(cache).filter((d) => d.startsWith("chromium_headless_shell-")).sort().at(-1) : null;
  const f = shell && path.join(cache, shell, "chrome-headless-shell-mac-arm64", "chrome-headless-shell");
  return f && fs.existsSync(f) ? f : null;
}

// Shots in a row are rendered together, up to this much film at a time, then split: starting a render costs about
// as much as drawing a second of film. A crash loses at most one such stretch.
const STRETCH = 90;

// Renders the segments that are not kept yet. One bundle and one browser serve them all.
export async function renderSegments(project, segments, { quality = "final", onDone = () => {} } = {}) {
  const todo = [...new Map(segments.filter((s) => !s.cached).map((s) => [s.key, s])).values()];
  if (!todo.length) return 0;
  const require = createRequire(path.join(remotionDir, "package.json"));
  const { bundle } = require("@remotion/bundler");
  const { openBrowser, renderMedia, selectComposition } = require("@remotion/renderer");
  const q = QUALITY[quality], chromiumOptions = { gl: "angle" }, browserExecutable = chrome();
  const serveUrl = await bundle({ entryPoint: path.join(src, "index.ts"), publicDir: path.join(remotionDir, "public"), symlinkPublicDir: true });
  const browser = await openBrowser("chrome", { browserExecutable, chromiumOptions });
  try {
    const inputProps = { project: path.basename(project), ...(segments[0]?.format ? { format: segments[0].format } : {}) };
    const common = { serveUrl, inputProps, puppeteerInstance: browser, browserExecutable, chromiumOptions, logLevel: "error" };
    const composition = await selectComposition({ ...common, id: "Documentary" });
    const stretches = [];
    for (const s of todo) {
      const last = stretches.at(-1), end = last?.at(-1);
      if (end && end.from + end.frames === s.from && s.from + s.frames - last[0].from <= STRETCH * composition.fps) last.push(s);
      else stretches.push([s]);
    }
    let n = 0;
    for (const group of stretches) {
      const t0 = Date.now(), from = group[0].from, frames = group.reduce((a, s) => a + s.frames, 0);
      const dir = path.dirname(group[0].file), tmp = path.join(dir, `stretch.${process.pid}.tmp.mp4`);
      fs.mkdirSync(dir, { recursive: true });
      const cuts = group.slice(1).map((s) => s.from - from); // each shot must open on a keyframe to be split off without re-encoding
      await renderMedia({ ...common, composition, codec: "h264", outputLocation: tmp, frameRange: [from, from + frames - 1], muted: true,
        crf: q.crf, imageFormat: "jpeg", jpegQuality: q.jpegQuality, scale: q.scale, pixelFormat: "yuv420p", overwrite: true,
        ffmpegOverride: ({ args }) => (cuts.length && args.includes("libx264") ? [...args.slice(0, -1), "-force_key_frames", `expr:${cuts.map((c) => `eq(n,${c})`).join("+")}`, args.at(-1)] : args) });
      const pieces = group.map((s) => s.file.replace(/\.mp4$/, `.${process.pid}.tmp.mp4`));
      try {
        if (!cuts.length) fs.renameSync(tmp, pieces[0]);
        else {
          const part = path.join(dir, `part.${process.pid}.%04d.tmp.mp4`);
          execFileSync("ffmpeg", ["-v", "error", "-y", "-i", tmp, "-map", "0:v", "-c", "copy", "-f", "segment", "-segment_frames", cuts.join(","), "-reset_timestamps", "1", part]);
          group.forEach((_, k) => fs.renameSync(part.replace("%04d", String(k).padStart(4, "0")), pieces[k]));
        }
        group.forEach((s, k) => { const got = packets(pieces[k]); if (got !== s.frames) throw new Error(`${s.id}: rendered ${got} frames, expected ${s.frames}`); });
        group.forEach((s, k) => fs.renameSync(pieces[k], s.file)); // only a complete clip ever gets the final name
      } finally { for (const f of [tmp, ...pieces]) fs.rmSync(f, { force: true }); }
      n += group.length;
      onDone(group, Date.now() - t0, n, todo.length);
    }
  } finally {
    await browser.close({ silent: true }).catch(() => {});
    fs.rmSync(serveUrl, { recursive: true, force: true }); // the bundle; its public folder is only a link
  }
  return todo.length;
}

// One frame of the film as it stands, as a picture half the film's size. From the shot's kept clip when it has one, which takes
// a moment; else drawn, which takes about as long as starting a render.
export async function frameOf(project, timeline, frame, out) {
  const find = (q) => segmentsOf(project, timeline, q).find((s) => frame >= s.from && frame < s.from + s.frames), kept = ["final", "draft"].map(find).find((s) => s?.cached), width = Math.round(timeline.width / 2);
  fs.mkdirSync(path.dirname(out), { recursive: true }); const tmp = `${out}.${process.pid}.tmp.jpg`;
  try {
    if (kept) execFileSync("ffmpeg", ["-v", "error", "-y", "-i", kept.file, "-vf", `select=eq(n\\,${frame - kept.from}),scale=${width}:-2`, "-frames:v", "1", "-q:v", "3", tmp]);
    else {
      const require = createRequire(path.join(remotionDir, "package.json")), { bundle } = require("@remotion/bundler"), { renderStill, selectComposition } = require("@remotion/renderer");
      const serveUrl = await bundle({ entryPoint: path.join(src, "index.ts"), publicDir: path.join(remotionDir, "public"), symlinkPublicDir: true });
      try {
        const common = { serveUrl, inputProps: { project: path.basename(project), ...(timeline.format ? { format: timeline.format } : {}) }, browserExecutable: chrome(), chromiumOptions: { gl: "angle" }, logLevel: "error" };
        await renderStill({ ...common, composition: await selectComposition({ ...common, id: "Documentary" }), frame, output: tmp, imageFormat: "jpeg", jpegQuality: 85, scale: 0.5 });
      } finally { fs.rmSync(serveUrl, { recursive: true, force: true }); }
    }
    fs.renameSync(tmp, out); return !!kept;
  } finally { fs.rmSync(tmp, { force: true }); }
}

export const packets = (f) => +execFileSync("ffprobe", ["-v", "error", "-count_packets", "-select_streams", "v:0", "-show_entries", "stream=nb_read_packets", "-of", "csv=p=0", f]).toString().trim().replace(/,$/, "");

// The Mac's AAC encoder keeps the mix's peaks (-1.4 dBFS); ffmpeg's own overshoots them by half a decibel.
const AAC = process.platform === "darwin" ? "aac_at" : "aac";

// Joins segments without re-encoding the picture and cuts the matching stretches out of the film's sound mix.
export function joinSegments(project, timeline, segments, out) {
  const pub = path.join(remotionDir, "public", path.basename(project)), fps = timeline.fps;
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "join-"));
  try {
    const list = path.join(work, "list.txt");
    fs.writeFileSync(list, segments.map((s) => `file '${s.file.replace(/'/g, "'\\''")}'`).join("\n"));
    // Neighbouring shots share one stretch of sound, so nothing is cut where the film is continuous.
    const runs = [];
    for (const s of segments) { const r = runs.at(-1); if (r && r[1] === s.from) r[1] = s.from + s.frames; else runs.push([s.from, s.from + s.frames]); }
    const graph = runs.map(([a, b], k) => `[1:a]atrim=${(a / fps).toFixed(5)}:${(b / fps).toFixed(5)},asetpts=PTS-STARTPTS[a${k}]`).join(";")
      + `;${runs.map((_, k) => `[a${k}]`).join("")}concat=n=${runs.length}:v=0:a=1[a]`;
    const tmp = out.replace(/\.mp4$/i, "") + `.${process.pid}.tmp.mp4`;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", list, "-i", path.join(pub, timeline.audio), "-filter_complex", graph,
      "-map", "0:v", "-map", "[a]", "-c:v", "copy", "-c:a", AAC, "-b:a", "320k", "-movflags", "+faststart", tmp], { stdio: ["ignore", "ignore", "pipe"] });
    const want = segments.reduce((n, s) => n + s.frames, 0), got = packets(tmp);
    if (got !== want) { fs.rmSync(tmp, { force: true }); throw new Error(`joined ${got} frames, expected ${want}`); }
    fs.renameSync(tmp, out); // an earlier video is replaced only by a complete one
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

// Kept clips nothing has used for `days`; everything here can be rendered again.
export function pruneSegments(project, quality, keep, days = 14) {
  const dir = path.join(project, "cache", "segments", quality), used = new Set(keep.map((s) => path.basename(s.file)));
  if (!fs.existsSync(dir)) return 0;
  const old = fs.readdirSync(dir).filter((f) => f.endsWith(".mp4") && !used.has(f) && Date.now() - fs.statSync(path.join(dir, f)).mtimeMs > days * 864e5);
  for (const f of old) fs.rmSync(path.join(dir, f));
  return old.length;
}
