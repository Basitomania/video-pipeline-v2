// The plan for the film: when each scene starts and ends (on the words it
// illustrates), its captions, chapter banners, and real assets with timed highlights.
//   import { buildPlan } from "./plan.mjs"           (tools/package.mjs, the upload package)
//   node tools/assemble/plan.mjs --project projects/<p> --remotion
//                                                    writes remotion/public/<slug>/ for Remotion:
//                                                    timeline.json, images, map outlines, mixed audio
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { terrainTiles, MAX_TERRAIN_SPAN, TERRAIN_CREDIT } from "../maps/terrain.mjs";
import { findOsm, buildCity } from "../maps/city.mjs";
import { createBoard, addToBoard, boardPhoto } from "./board.mjs";
import { clipFor } from "../render3d/clips.mjs";
import { locate } from "../assets/locate.mjs";
import { startRun } from "../lib/runlog.mjs";
import { checkPlan } from "../lib/checks.mjs";
import { PAUSE, cardsOf, mustCredit, nameOf } from "../lib/film.mjs";
import { cardTimes, closerLook } from "../lib/viewing.mjs";
import { usePages } from "../lib/evidence.mjs";
import { asSaid, colorMap, fillColor, sideIn, sidesOf, tints } from "../lib/sides.mjs";
import { coverOf, heldAt, islandOf, labelSpot, landOf, momentsOf, onScreen, keyBox, placeColor, roomOf, shortDate, dateOf, visit, within as inside } from "../lib/onemap.mjs";

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
// The audio mixer taken from the explainer-video kit (MIT; see tools/audio/vendor/README.md).
const MIXER = path.join(root, "tools", "audio", "vendor", "mix_master.py");
export const FPS = 30;
const frames = (s) => Math.round(s * FPS);

// opts.chapterCards: "all" | "skip-first" | "opening" | "none" (default); tools/lib/film.mjs says what each is. With cards, the narration clock opens a pause of
// opts.cardSeconds (3) at each chapter: every word after it moves later, and a full-screen chapter card fills the
// pause (the voice track gets the same silence: padVoice). Without, the chapter's first shot carries a banner.
export function buildPlan(project, opts = {}) {
  // ---------------------------------------------------------------- plan
  const { scenes } = JSON.parse(fs.readFileSync(path.join(project, "scenes.json"), "utf8"));
  const linesFile = path.join(project, "lines.json");
  const lineList = fs.existsSync(linesFile) ? JSON.parse(fs.readFileSync(linesFile, "utf8"))
    : [...fs.readFileSync(path.join(project, "script.md"), "utf8").matchAll(/^\*\*(L\d+)\*\*/gm)].map((m) => ({ id: m[1], chapter: null }));
  const cap = JSON.parse(fs.readFileSync(path.join(project, "audio", "captions.json"), "utf8"));
  if (!cap.lines || cap.lines.length !== lineList.length) {
    throw new Error(`captions.json has ${cap.lines?.length ?? "no"} line spans but the script has ${lineList.length} lines. Re-run tools/voice/run.mjs.`);
  }
  // Chapter cards: pauses opened in the narration, each just before a chapter's first words.
  const cardMode = opts.chapterCards ?? "none", CARD = opts.cardSeconds ?? PAUSE, LEAD = 0.5;
  const gaps = [];
  if (cardMode !== "none") {
    const seen = new Set();
    lineList.forEach((l, i) => {
      if (!l.chapter || seen.has(l.chapter)) return;
      seen.add(l.chapter);
      if (cardMode === "skip-first" && seen.size === 1) return;
      if (cardMode === "opening" && seen.size > 1) return;
      gaps.push({ chapter: l.chapter, n: seen.size, title: l.chapter_title ?? l.chapter, at: seen.size === 1 && i === 0 ? 0 : Math.max(0, cap.lines[i].start - LEAD), len: CARD });
    });
    // Each pause is stretched by under a frame so its chapter's first words land on a whole frame. Then a longer line
    // in one chapter moves the next ones by whole frames, and their rendered shots can be reused (segments.mjs).
    let before = 0;
    for (const g of gaps) {
      const first = cap.lines[lineList.findIndex((l) => l.chapter === g.chapter)].start + before + g.len;
      g.len = +(g.len + (Math.ceil(first * FPS - 1e-6) / FPS - first)).toFixed(6);
      before += g.len;
    }
    const shift = (t) => t + gaps.reduce((a, g) => a + (t >= g.at ? g.len : 0), 0);
    for (const arr of [cap.lines, cap.words, cap.cues]) for (const x of arr) { x.start = +shift(x.start).toFixed(3); x.end = +shift(x.end).toFixed(3); }
    cap.duration += gaps.reduce((a, g) => a + g.len, 0);
    // Where each card starts on the new clock.
    gaps.forEach((g, k) => { g.start = +(g.at + gaps.slice(0, k).reduce((a, x) => a + x.len, 0)).toFixed(3); });
  }
  const lineAt = Object.fromEntries(lineList.map((l, i) => [l.id, { ...cap.lines[i], chapter: l.chapter, chapter_title: l.chapter_title }]));
  // After the last word a film holds its last picture and fades out (Documentary.tsx); a Short ends at once, to loop.
  const total = cap.duration + (fs.existsSync(path.join(project, "short.json")) ? 1.2 : 3);
  const normTok = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  
  // When does a scene start? At its phrase inside its line, else at the line.
  function startOf(sc) {
    if (!sc.line_id) {
      const ids = (sc.line_ids ?? []).filter((id) => lineAt[id]);
      return ids.length ? Math.min(...ids.map((id) => lineAt[id].start)) : null;
    }
    const span = lineAt[sc.line_id];
    if (!span) return null;
    const toks = (sc.starts_at ?? "").split(/\s+/).map(normTok).filter(Boolean);
    const ws = cap.words.filter((w) => w.start >= span.start - 0.05 && w.end <= span.end + 0.05);
    // Exact phrase first; then its first two words; then its first distinctive word.
    const findRun = (tks) => (tks.length ? ws.findIndex((_, k) => tks.every((tk, j) => normTok(ws[k + j]?.text ?? "") === tk)) : -1);
    let i = findRun(toks);
    if (i < 0) i = findRun(toks.slice(0, 2));
    if (i < 0) { const key = toks.find((tk) => tk.length > 4); if (key) i = ws.findIndex((w) => normTok(w.text) === key); }
    if (i < 0 && toks.length) console.warn(`  ${sc.id}: "${sc.starts_at}" not heard in ${sc.line_id}; starting at the line`);
    // Change the picture a moment before the words, as an editor would.
    return i >= 0 ? Math.max(span.start, ws[i].start - 0.15) : span.start;
  }
  const timed = [...scenes.map((sc) => ({ sc, start: startOf(sc) })).filter((c) => c.start !== null),
    ...(cardMode === "opening" ? [] : gaps).map((g) => ({ sc: { id: `${g.chapter}-CARD`, visual: "chapter_card" }, start: g.start, card: g }))].sort((a, b) => a.start - b.start || (b.card ? 1 : 0) - (a.card ? 1 : 0));
  // Merge a scene that would flash by (under 1.5s) into the one before it (a chapter card is never merged away).
  const clips = [];
  for (const c of timed) {
    if (clips.length && !c.card && c.start - clips.at(-1).start < 1.5) { console.warn(`  ${c.sc.id} starts ${(c.start - clips.at(-1).start).toFixed(1)}s after ${clips.at(-1).sc.id}; skipped`); continue; }
    clips.push(c);
  }
  if (clips.length) clips[0].start = 0;
  // Cut on whole frames so the joined video stays in step with the audio.
  clips.forEach((c, k) => {
    c.f0 = frames(c.start);
    c.f1 = k + 1 < clips.length ? frames(clips[k + 1].start) : frames(total);
    c.duration = (c.f1 - c.f0) / FPS;
    c.captions = cap.cues.filter((q) => q.end > c.start && q.start < c.start + c.duration)
      .map((q) => ({ start: +(q.start - c.start).toFixed(3), end: +(q.end - c.start).toFixed(3), text: q.text }));
  });
  
  // Chapters: each starts where its first line is spoken; its first clip carries the banner.
  const chapterList = [];
  for (const l of lineList) {
    if (!l.chapter || chapterList.some((c) => c.id === l.chapter)) continue;
    chapterList.push({ id: l.chapter, title: l.chapter_title ?? l.chapter, start: lineAt[l.id].start });
  }
  if (cardMode === "opening" && chapterList[0]) chapterList[0].start = 0; // the music starts with the picture, ahead of the voice
  else chapterList.forEach((ch, n) => {
    const card = clips.find((c) => c.card?.chapter === ch.id);
    if (card) { card.chapterCard = { n: n + 1, title: ch.title }; ch.start = card.start; return; }
    const clip = clips.find((c) => c.start + c.duration > ch.start + 0.01);
    if (clip && n > 0) clip.chapter = { n: n + 1, title: ch.title };
  });
  
  // A highlight is [l, t, r, b] in scan pixels, or { box, say }: then it is marked as the
  // narrator says that phrase (found in the word timings inside the clip).
  const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  // A moment of the narration as seconds into a shot, on a whole frame (see the note on pauses above).
  const inShot = (t, c) => +(Math.max(0, frames(t) - c.f0) / FPS).toFixed(4);
  function timeHighlights(list, c) {
    if (!list) return undefined;
    const words = cap.words.filter((w) => w.start >= c.start && w.start < c.start + c.duration);
    return list.map((h) => {
      if (Array.isArray(h)) return h;
      const toks = h.say.split(/\s+/).map(norm).filter(Boolean);
      const i = words.findIndex((_, k) => toks.every((tk, j) => norm(words[k + j]?.text ?? "") === tk));
      if (i < 0) console.warn(`  warning: "${h.say}" is not spoken in ${c.sc.id}; using default timing`);
      return i < 0 ? h.box : [...h.box, inShot(words[i].start, c)];
    });
  }

  // When a phrase is spoken within a clip, in seconds from the clip's start (null if it is not heard there).
  function timeSay(say, c, quiet = false) {
    const words = cap.words.filter((w) => w.start >= c.start && w.start < c.start + c.duration);
    const toks = String(say).split(/\s+/).map(norm).filter(Boolean);
    const i = words.findIndex((_, k) => toks.every((tk, j) => norm(words[k + j]?.text ?? "") === tk));
    if (i < 0) { if (!quiet) console.warn(`  warning: "${say}" is not spoken in ${c.sc.id}; using default timing`); return null; }
    return inShot(words[i].start, c);
  }

  // Optional real assets per scene: projects/<p>/assets/assets.json -> { SC1: { images, highlights, credit, label } }.
  const assetDir = path.join(project, "assets");
  const assets = fs.existsSync(path.join(assetDir, "assets.json")) ? JSON.parse(fs.readFileSync(path.join(assetDir, "assets.json"), "utf8")) : {};
  return { clips, chapterList, total, cap, assets, assetDir, timeHighlights, timeSay, gaps };
}

// The few words of a page that fill the screen once they have been marked: { "key": { "words": "in perpetuity", "say": "..." } } on a
// document. Only words that stand there: in the quote, or on the page as it was read. They wait until the marker is through, and until
// they are said; and they are left out, with the reason, where that leaves no time to read them.
export const KEY = { words: 4, after: 1.5, stay: 1.5 };   // at most; seconds after the last mark begins (it takes 0.7 to draw); seconds they stay up
const tokens = (s) => String(s ?? "").toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const within = (part, whole) => { const a = tokens(part), b = tokens(whole); return a.length > 0 && b.some((_, i) => a.every((w, j) => b[i + j] === w)); };
export function keyOf(sc, { marks = [], ocr = null, seconds, say }) {
  const want = sc.key, words = String(want?.words ?? "").trim().replace(/^["“'‘]+|["”'’.,;:]+$/g, "").replace(/\s+/g, " ");
  if (!words) return { key: null };
  const none = (why) => ({ key: null, why });
  if (words.split(" ").length > KEY.words) return none(`"${words}" is ${words.split(" ").length} words, and ${KEY.words} is the most that fill a screen`);
  // On the page: first where it is marked, then anywhere.
  const [top, low] = marks.length ? [Math.min(...marks.map((b) => b[1])), Math.max(...marks.map((b) => b[3]))] : [0, Infinity], near = ocr && { lines: ocr.lines.filter((l) => l.words.some((w) => w.box[3] > top && w.box[1] < low)) };
  const found = ocr && (locate(near, words) ?? locate(ocr, words));
  if (!found && !within(words, sc.quote)) return none(`"${words}" is not on the page, nor in the words quoted from it`);
  let last = null; marks.forEach((b, i) => { last = b[4] ?? (last !== null ? last + 0.8 : Math.min(1.4, seconds * 0.3) + i * 0.7); });
  const ready = (last ?? 0.9) + KEY.after, said = say(want.say || words), at = Math.max(ready, said ?? 0), latest = seconds - KEY.stay - 0.6;
  if (ready > latest) return none(`the page is up for ${seconds.toFixed(1)} s and is marked until ${(ready - 0.8).toFixed(1)}, which leaves no time for "${words}"`);
  return { key: { words, at: +Math.min(at, latest).toFixed(4), box: found?.[0] ?? null } };
}
const readPage = (image) => { const f = `${image}.ocr.json`; return image && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null; };

// A post captured in dark mode: a marker that darkens the paper would not show on it (Document.tsx).
export const pageIsDark = (file) => { const px = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", "scale=16:16,format=gray", "-frames:v", "1", "-f", "rawvideo", "-"]); return px.reduce((n, v) => n + v, 0) / px.length < 90; };

// A date on a timeline comes in when its year is said, not before: { textAt: [seconds or null] }, if any year is spoken.
const BARE = 2.5; // seconds a timeline may wait for its first date
export function spokenYears(visual, c, timeSay) {
  if (visual !== "timeline") return {};
  const at = (c.sc.on_screen_text ?? []).map((s) => { const y = s.split(":")[0].match(/\b\d{4}\b/)?.[0]; return y ? timeSay(y, c, true) : null; });
  if (at.every((t) => t === null)) return {};
  // The line may not stay bare while the narrator gets there: the first date is up at once when its year comes late.
  if (at[0] > BARE) at[0] = 0.8;
  return { textAt: at };
}

const TINTED = new Set(["data_card", "timeline", "archive_photo", "archive_footage", "footage"]);   // the shots whose words can show whose they are

// The world outlines a map shot should use: detailed for close-ups, medium for wide views.
export function worldFileFor(map) {
  const pick = ["world-10m.json", "world-50m.json"][map.span > 40 ? 1 : 0];
  return path.join(root, "tools", "maps", pick);
}

// Narration plus one continuous music bed, mastered to -14 LUFS.
// The narration mixed with music, mastered to -14 LUFS. Real tracks in projects/<p>/music/ (see
// tools/assemble/music.py) win; without them, the synthesized drone (tools/audio/vendor/).
// --bgm none gives narration only; --bgm docu_drone (or another synth style) ignores the music folder.
// The voice with the chapter-card pauses opened in it (silence of each gap's length at its point).
export function padVoice(project, gaps, out) {
  const src = path.join(project, "audio", "voice.wav");
  if (!gaps.length) return src;
  const parts = [], silences = [];
  let from = 0;
  gaps.forEach((g, k) => {
    parts.push(`[0:a]atrim=${from.toFixed(3)}:${g.at.toFixed(3)},asetpts=PTS-STARTPTS[v${k}]`);
    silences.push(`aevalsrc=0|0:s=48000:d=${g.len}[s${k}]`);
    from = g.at;
  });
  parts.push(`[0:a]atrim=start=${from.toFixed(3)},asetpts=PTS-STARTPTS[v${gaps.length}]`);
  const order = gaps.map((_, k) => `[v${k}][s${k}]`).join("") + `[v${gaps.length}]`;
  const graph = [...parts, ...silences, `${order}concat=n=${gaps.length * 2 + 1}:v=0:a=1[out]`].join(";");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", src, "-filter_complex", graph, "-map", "[out]", "-ar", "48000", "-ac", "2", out]);
  return out;
}

export function mixAudio(project, total, out, bgm = "auto", chapters = [], voice = path.join(project, "audio", "voice.wav")) {
  const env = { ...process.env, PATH: `${path.join(root, ".venv", "bin")}:${process.env.PATH}` };
  const musicDir = path.join(project, "music");
  const tracks = fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter((f) => /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(f)) : [];
  if (bgm === "auto" && tracks.length) {
    const r = execFileSync("python3", [path.join(root, "tools", "assemble", "music.py"), "--voice", voice,
      "--music-dir", musicDir, "--duration", String(total), "--chapters", JSON.stringify(chapters.map((c) => ({ id: c.id, start: c.start }))),
      "--out", out], { env, stdio: ["ignore", "pipe", "pipe"] });
    const info = JSON.parse(String(r).trim().split("\n").at(-1));
    console.log(`  music: ${info.cues.map((c) => `${c.file} from ${c.t.toFixed(1)}s`).join(", ")}`);
    if (info.credits.length) fs.writeFileSync(path.join(project, "music", "CREDITS.txt"), info.credits.join("\n") + "\n");
    return;
  }
  if (bgm === "auto") bgm = "docu_drone";
  const events = out.replace(/\.wav$/, ".events.json");
  fs.writeFileSync(events, "[]");
  execFileSync("python3", [MIXER, "--duration", String(total), "--bgm", bgm,
    "--events-json", events, "--voice", voice, "--out", out], { env, stdio: ["ignore", "pipe", "pipe"] });
  fs.rmSync(events, { force: true });
}

// The mix takes most of a plan's time and only the sound can change it, so the last one is kept in
// projects/<p>/cache/ and reused while the voice, the pauses, the music and the mixers stay the same.
function keptMix(project, spec, out, make) {
  const h = crypto.createHash("sha256").update(JSON.stringify(spec));
  const musicDir = path.join(project, "music");
  for (const f of [path.join(project, "audio", "voice.wav"), path.join(root, "tools/assemble/music.py"), MIXER, path.join(path.dirname(MIXER), "synth_audio.py"),
    ...(fs.existsSync(musicDir) ? fs.readdirSync(musicDir).filter((f) => f !== "CREDITS.txt").sort().map((f) => path.join(musicDir, f)) : [])])
    if (fs.existsSync(f) && fs.statSync(f).isFile()) h.update(path.basename(f)).update(fs.readFileSync(f));
  const dir = path.join(project, "cache", "mix"), kept = path.join(dir, `${h.digest("hex").slice(0, 24)}.wav`);
  const hit = fs.existsSync(kept);
  if (!hit) {
    make(out);
    fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(out, `${kept}.tmp`); fs.renameSync(`${kept}.tmp`, kept);
  } else fs.copyFileSync(kept, out);
  return hit;
}

// YouTube chapter timestamps (0:00 first; chapters of 10s or more).
export function chapterStamps(chapterList) {
  const stamp = (s) => { const t = Math.max(0, Math.floor(s)); return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`; };
  return chapterList.map((ch, n) => `${stamp(n === 0 ? 0 : ch.start - 0.3)} ${ch.title}`).join("\n") + "\n";
}

// ---------------------------------------------------------------- map geometry per shot
// The span a map shot settles on: the planned span, widened so every place is in frame and
// region labels are too (at most twofold). Mirrors the drawing code; W/H is 16:9.
export function fitSpan(map, W = 1920, H = 1080) {
  const [lon0, lat0] = map.center;
  const cos0 = Math.cos((Math.max(-60, Math.min(60, lat0)) * Math.PI) / 180);
  const wrap0 = (lon) => ((lon - lon0 + 540) % 360) - 180;
  const need = (p, k) => [k * Math.abs(wrap0(p.lon)), k * Math.abs(p.lat - lat0) * (W / H) / cos0 * 1.15];
  return Math.min(360, Math.max(map.span, ...(map.places ?? []).flatMap((p) => need(p, 2.6)),
    Math.min(map.span * 2, Math.max(0, ...(map.regions ?? []).flatMap((r) => need(r, 2.3))))));
}

// Only the outlines a shot can show (at its widest, during the push-in), thinned to about a pixel,
// so a map shot loads kilobytes, not the 9 MB world file.
const worldCache = {};
export function cropWorld(map, W = 1920, H = 1080, reach = 1) {
  const file = worldFileFor(map);
  const world = (worldCache[file] ??= JSON.parse(fs.readFileSync(file, "utf8")));
  const span = fitSpan(map, W, H) * 1.35;
  const [lon0, lat0] = map.center;
  const cos0 = Math.cos((Math.max(-60, Math.min(60, lat0)) * Math.PI) / 180);
  if (span >= 300) return { land: world.land, lakes: world.lakes, lake_years: world.lake_years, borders: world.borders };
  const halfLon = span / 2 * 1.25 * reach, halfLat = (span * cos0) * (H / W) / 2 * 1.6 * reach;
  const tol = span / W * 0.8; // degrees per pixel, a little under
  const wrap = (lon) => ((lon - lon0 + 540) % 360) - 180;
  const keep = (r) => r.some(([lo, la]) => Math.abs(wrap(lo)) <= halfLon && Math.abs(la - lat0) <= halfLat)
    || (Math.min(...r.map((p) => p[1])) <= lat0 + halfLat && Math.max(...r.map((p) => p[1])) >= lat0 - halfLat && r.length > 50 && Math.max(...r.map((p) => wrap(p[0]))) >= -halfLon && Math.min(...r.map((p) => wrap(p[0]))) <= halfLon);
  const thin = (r) => r.filter((p, i) => i === 0 || i === r.length - 1 || Math.hypot(p[0] - r[i - 1][0], p[1] - r[i - 1][1]) >= tol);
  const lakes = [], lake_years = [];
  if (reach > 1) {
    // Fine only where it is looked at: a continent's coast further off is kept rough, or one shot would load megabytes.
    const rough = tol * 40, far = (p) => Math.max(0, Math.abs(wrap(p[0])) - halfLon - 2 * rough, Math.abs(p[1] - lat0) - halfLat - 2 * rough) > 0;
    const cut = (r) => { let last = r[0]; return r.filter((p, i) => { const ok = i === 0 || i === r.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= (far(p) && far(last) ? rough : tol); if (ok) last = p; return ok; }); };
    world.lakes.forEach((r, i) => { if (keep(r)) { lakes.push(cut(r)); lake_years.push(world.lake_years?.[i] ?? 0); } });
    return { land: world.land.filter(keep).map(cut), lakes, lake_years, borders: world.borders.filter(keep).map(cut), half: [halfLon, halfLat] };
  }
  world.lakes.forEach((r, i) => { if (keep(r)) { lakes.push(thin(r)); lake_years.push(world.lake_years?.[i] ?? 0); } });
  return { land: world.land.filter(keep).map(thin), lakes, lake_years, borders: world.borders.filter(keep).map(thin) };
}

// ---------------------------------------------------------------- a dive
// A map's "dive": { place: "one of its places", span: 1.5, say: "words at which it starts" }: wide first, then fast down to that place
// (remotion/src/dive.ts). Left out, with the reason, where it could not be seen: hardly any closer, or no time for it.
export const DIVE = { closest: 0.5, factor: 2.5, before: 1.2, after: 1.2 };   // degrees across at the closest; times closer at least; seconds wide before it, and there after it
export function diveOf(map, seconds, timeSayFn, frame = [1920, 1080]) {
  const want = map.dive, name = (s) => String(s ?? "").toLowerCase().trim(), p = want && (map.places ?? []).find((x) => name(x.name) === name(want.place));
  if (!want) return { dive: null };
  if (!p) return { dive: null, why: `no place called "${want.place}" on the map` };
  const span = Math.max(DIVE.closest, want.span || map.span / 12), times = fitSpan(map, ...frame) / span;
  if (times < DIVE.factor) return { dive: null, why: `it would come only ${times.toFixed(1)} times closer` };
  const long = +Math.min(2, Math.max(1.1, 0.9 + 0.16 * Math.log2(times))).toFixed(2), last = seconds - long - DIVE.after;
  if (last < DIVE.before) return { dive: null, why: `the shot is ${seconds.toFixed(1)} s, and it needs ${(DIVE.before + long + DIVE.after).toFixed(1)}` };
  const said = want.say && timeSayFn ? timeSayFn(want.say) : null;
  return { dive: { at: +Math.min(last, Math.max(DIVE.before, said != null ? said - 0.3 : seconds * 0.35)).toFixed(4), seconds: long, to: [p.lon, p.lat], span, name: p.name } };
}
// The map as it is down there, for its outlines.
export const downThere = (map, dive) => ({ ...map, center: dive.to, span: dive.span * 1.12, places: [], regions: [] });

// ---------------------------------------------------------------- country fills
// A map's "fills": [{ countries: ["Panama"], label, color: "red"|"gold", say: "words that bring it in", fact_ids }]
// become shapes from Natural Earth (tools/maps/build-countries.mjs; today's borders), thinned for the shot.
// Or a strip of land along a route, such as a canal zone, in place of countries: { strip: { points: [{ lon, lat }], miles: 10, without: [{ name, lon, lat, miles }] }, ... },
// as wide in all as `miles`. `ends`: the words at which a fill is over; its colour goes and a faint outline stays.
// `without: [{ name, lon, lat }]` beside `countries` leaves out small islands that were not yet theirs (today's borders have them).
// On a period map a fill needs fact_ids, like a drawn line; without them it is dropped.
const countryCache = {};
// The outline of a strip: each point of its middle line moved half the width to either side, square at both ends.
export function stripRing({ points, miles }) {
  const half = miles * 1.609344 / 2 / 110.574, k = Math.cos((points[0].lat * Math.PI) / 180), p = points.map((q) => [q.lon * k, q.lat]);
  const unit = (a, b) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]; };
  const side = (s) => p.map((q, i) => {
    const a = i ? unit(p[i - 1], q) : null, b = i < p.length - 1 ? unit(q, p[i + 1]) : null, [u, v] = [a ?? b, b ?? a], n = [-(u[1] + v[1]), u[0] + v[0]], len = Math.hypot(...n), bend = Math.max(0.5, len / 2);
    return [+((q[0] + (s * half * n[0]) / len / bend) / k).toFixed(4), +(q[1] + (s * half * n[1]) / len / bend).toFixed(4)];
  });
  return [...side(1), ...side(-1).reverse()];
}
// What is left of it without a round piece about each place in `without` ([{ name, lon, lat, miles }], miles from its middle): a
// bite where the piece reaches the edge, a hole where it does not.
export function stripRings(strip) {
  const k = Math.cos((strip.points[0].lat * Math.PI) / 180), inside = (p, r) => { let yes = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > p[1]) !== (r[j][1] > p[1]) && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) yes = !yes; return yes; };
  let ring = stripRing(strip); const holes = [], round = (p) => p.map((v) => +v.toFixed(4));
  for (const c of strip.without ?? []) {
    const r = (c.miles * 1.609344) / 110.574, at = (a) => [c.lon + (r * Math.cos(a)) / k, c.lat + r * Math.sin(a)], far = (p) => Math.hypot((p[0] - c.lon) * k, p[1] - c.lat) - r, angle = (p) => Math.atan2(p[1] - c.lat, (p[0] - c.lon) * k);
    const fine = ring.flatMap((p, i) => { const q = ring[(i + 1) % ring.length], n = Math.max(1, Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1]) / 0.002)); return Array.from({ length: n }, (_, j) => [p[0] + ((q[0] - p[0]) * j) / n, p[1] + ((q[1] - p[1]) * j) / n]); });
    const start = fine.findIndex((p, i) => far(p) > 0 && far(fine[(i + 1) % fine.length]) <= 0);
    if (start < 0) { if (inside([c.lon, c.lat], ring)) holes.push(Array.from({ length: 48 }, (_, i) => round(at((i / 48) * 2 * Math.PI)))); continue; }
    const turned = [...fine.slice(start + 1), ...fine.slice(0, start + 1)], end = turned.findIndex((p) => far(p) > 0), a = angle(fine[start]), b = angle(turned[end]);
    // Of the two ways round the circle, the one through the strip.
    const way = [1, -1].map((s) => { let d = (b - a) * s; while (d < 0) d += 2 * Math.PI; return Array.from({ length: 33 }, (_, i) => at(a + (s * d * i) / 32)); }).find((w) => inside(w[16], ring)) ?? [];
    ring = [...way, ...turned.slice(end)].map(round);
  }
  return [ring, ...holes];
}
export function mapFills(sc, timeSayFn, sides = [], again = false) {   // again: the same shapes once more, finer: what is wrong with them has been said
  const m = sc.map, list = m.fills ?? [];
  if (!list.length) return { spec: [], rings: [] };
  const file = path.join(root, "tools", "maps", m.span > 40 ? "countries-50m.json" : "countries-10m.json");
  if (!fs.existsSync(file)) { console.warn(`  ${sc.id}: country shapes missing (node tools/maps/build-countries.mjs); no fills`); return { spec: [], rings: [] }; }
  const countries = (countryCache[file] ??= JSON.parse(fs.readFileSync(file, "utf8")));
  const norm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const tol = fitSpan(m) * 1.35 / 1920 * 0.8;
  const thin = (r) => r.filter((p, i) => i === 0 || i === r.length - 1 || Math.hypot(p[0] - r[i - 1][0], p[1] - r[i - 1][1]) >= tol);
  const area = (r) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
  const centroid = (r) => {
    const A = area(r); let x = 0, y = 0;
    r.forEach((p, i) => { const q = r[(i + 1) % r.length], k = p[0] * q[1] - q[0] * p[1]; x += (p[0] + q[0]) * k; y += (p[1] + q[1]) * k; });
    return A ? [+(x / (6 * A)).toFixed(3), +(y / (6 * A)).toFixed(3)] : r[0];
  };
  const period = !!m.year && m.year < 1995, spec = [], rings = [];
  list.forEach((f, i) => {
    const names = f.countries ?? (f.country ? [f.country] : []);
    const label = f.label || names.join(" and ");
    if (period && !(f.fact_ids ?? []).length) { if (!again) console.warn(`  ${sc.id}: fill "${label}" dropped: on a period map a fill needs fact_ids`); return; }
    const found = names.map((n) => countries.find((c) => [c.name, c.long, c.admin, c.iso].some((v) => norm(v) === norm(n))));
    names.forEach((n, k) => { if (!found[k] && !again) console.warn(`  ${sc.id}: fill country "${n}" not in Natural Earth; left out`); });
    const all = f.strip ? stripRings(f.strip) : f.area ? [f.area.map((p) => [p.lon, p.lat])] : found.filter(Boolean).flatMap((c) => c.rings).map(thin).filter((r) => r.length >= 3);
    if (!all.length) return;
    const biggest = all.reduce((a, r) => (Math.abs(area(r)) > Math.abs(area(a)) ? r : a));
    // An island left out: every shape with a corner within about 10 km of it, never the mainland.
    if (f.countries && f.without?.length) all.splice(0, all.length, ...all.filter((r) => r === biggest || !f.without.some((w) => r.some((p) => Math.hypot((p[0] - w.lon) * Math.cos((w.lat * Math.PI) / 180), p[1] - w.lat) < 0.09))));
    const at = f.say && timeSayFn ? timeSayFn(f.say) : null, until = f.ends && timeSayFn ? timeSayFn(f.ends) : null;
    spec.push({ label: f.label === "" ? "" : label, color: sides.length ? fillColor(f, sides) : f.color === "gold" ? "gold" : "red", ...(sides.length && f.strip ? { inside: true } : {}), at: at ?? 0.6 + i * 0.9, ...(until == null ? {} : { until }),
      labelAt: f.label_at ?? centroid(biggest), countries: names });
    rings.push(all);
  });
  return { spec, rings };
}

// ---------------------------------------------------------------- the one map
// A visit to the one map that carries through the film (lib/onemap.mjs): { map, files, view }. What it shows comes from the film's
// moments; of the scene's own map only arrows, drawn lines and further places are added. `files`: its outlines.
export function oneMapShot(sc, moments, sides, { prev = null, seen = false, joined = false, seconds, said = null, frame: [W, H] = [1920, 1080] }) {
  const k = moments.findIndex((m) => m.id === sc.map.moment.id), m = moments[k], name = (s) => String(s).toLowerCase().trim();
  const places = [...m.places, ...(sc.map.places ?? []).filter((p) => !m.places.some((q) => name(q.name) === name(p.name)))];
  const v = visit(moments, k, { prev, seen, joined, seconds, said, places, W, H }), cover = coverOf([v.view, ...(v.from ? [v.from] : [{ ...v.view, span: v.view.span * 1.3 }])]);
  // The land at each scale it is seen in: the whole way there, and finer for the closer end of it. A crop reaches past its span by itself.
  const bare = (x) => ({ center: x.center, span: x.span / 1.25, places: [], regions: [], year: null }), crops = [cropWorld(bare(cover.wide), W, H, 1.02), ...(cover.near ? [cropWorld(bare(cover.near), W, H, 1.6)] : [])], views = [cover.wide, cover.near].filter(Boolean);
  // The same for a country: only what is in or near the picture, and rough where it is far outside, or Russia comes with every village.
  const trim = (rings, x) => {
    const lon = (p) => ((p[0] - x.center[0] + 540) % 360) - 180, w = x.span * 0.8, h = w * H / W * 1.3, tol = x.span / W * 0.8, far = (p) => Math.abs(lon(p)) > w || Math.abs(p[1] - x.center[1]) > h, size = (v) => [Math.min(...v), Math.max(...v)];
    return rings.filter((r) => { const [a, b] = size(r.map(lon)), [c, d] = size(r.map((p) => p[1] - x.center[1])); return a < w && b > -w && c < h && d > -h; })
      .map((r) => { let last = r[0]; return r.filter((p, i) => { const ok = i === 0 || i === r.length - 1 || Math.hypot(p[0] - last[0], p[1] - last[1]) >= (far(p) && far(last) ? tol * 30 : tol); if (ok) last = p; return ok; }); }).filter((r) => r.length > 3);
  };
  const lands = landOf(moments).filter((l) => heldAt(moments, k)[l.key]).map((l) => {
    const rings = views.map((x, i) => {
      const got = mapFills({ id: sc.id, map: { ...bare(x), fills: [{ ...(l.strip ? { strip: l.strip } : l.area ? { area: l.area } : { countries: [l.name] }), label: l.name }] } }, null, [], true).rings[0];
      if (got) return l.strip || l.area ? got : trim(got, x);
      const p = moments.flatMap((q) => q.places).find((q) => name(q.name) === name(l.name)), isle = p && islandOf(crops[i].land, p); return isle ? [isle] : [];
    });
    if (!seen && !prev && !rings.some((r) => r.length) && !moments.some((q) => q.places.some((p) => name(p.name) === name(l.name)))) console.warn(`  the one map: "${l.name}" is no country by today's name and no place on the map, so nobody is seen holding it`);
    return { ...l, rings: rings[cover.near === v.view ? 1 : 0], each: rings, inside: !!(l.strip || l.area) };
  });
  // An island that is listed for itself is cut out of its country, whose shape has it by today's borders.
  for (const l of lands.filter((x) => !x.inside)) {
    const p = moments.flatMap((q) => q.places).find((q) => name(q.name) === name(l.name)), isle = p && l.each.some((r) => r.length === 1 && inside([p.lon, p.lat], r)); if (!isle) continue;
    for (const c of lands) if (c !== l && !c.inside) { c.each = c.each.map((rings) => (rings.length > 1 ? rings.filter((r) => !inside([p.lon, p.lat], [r])) : rings)); c.rings = c.each[cover.near === v.view ? 1 : 0]; }
  }
  const now = heldAt(moments, k), was = v.at == null ? now : heldAt(moments, k - 1), P = onScreen(v.view, W, H), wide = H > W ? 26 : 19;
  const spots = places.map((p) => { const [x, y] = P(p.lon, p.lat), n = p.name.length * wide + 34; return [x - n, y - 26, x + n, y + 26]; }), named = [], ever = new Set(moments.flatMap((x) => x.holds.map((h) => h.color)).concat((sc.map.places ?? []).map((p) => sideIn(p.name, sides)?.color))), listed = sides.filter((s) => ever.has(s.color));
  const corner = keyBox(listed.map((s) => s.name), places.map((p) => P(p.lon, p.lat)), W, H); named.push(corner.box);
  const fills = [], shapes = views.map(() => []), add = (l, f) => { fills.push({ label: "", labelAt: [0, 0], countries: l.strip || l.area ? [] : [l.name], ...(l.inside ? { inside: true } : {}), ...f }); l.each.forEach((r, i) => shapes[i].push(r)); };
  // A zone whose holder has the land around it too is no zone any more: its colour goes, and for that shot a faint outline stays.
  const around = (l, held) => { const p = l.strip ? l.strip.points[l.strip.points.length >> 1] : l.area[0]; return placeColor({ name: "", ...p }, lands.filter((x) => !x.inside), held, 0); }, melts = (l, held) => l.inside && held[l.key] === around(l, held);
  const zones = lands.filter((l) => l.inside && !melts(l, now)).flatMap((l) => l.rings);   // cut out of the land around them, so that its name does not stand on them
  for (const l of lands.filter((x) => x.each.some((r) => r.length))) {
    if (melts(l, now)) { if (was[l.key] && was[l.key] !== now[l.key] && !melts(l, was)) add(l, { color: was[l.key], at: -5, until: v.at }); continue; }
    const own = places.some((p) => name(p.name) === name(l.name)), spot = own ? null : labelSpot(l.inside ? l.rings : [...l.rings, ...zones], l.name, v.view, [...spots, ...named], W, H, l.inside);
    if (spot) { const [x, y] = P(...spot), n = l.name.length * (H > W ? 18 : 14.5) + 20; named.push([x - n, y - 70, x + n, y + 70]); }
    const label = spot ? { label: l.name, labelAt: spot } : {}, turns = was[l.key] !== now[l.key];
    if (turns && was[l.key]) add(l, { color: was[l.key], at: -5, until: v.at, gone: true });
    add(l, { color: now[l.key], at: turns ? v.at : k === 0 && !seen && !prev ? 0.5 : -5, ...(turns ? { turns: true } : {}), ...label });
  }
  const near = v.view.span * 0.02, own = colorMap({ places, arrows: sc.map.arrows ?? [], lines: sc.map.lines ?? [] }, sides);
  const dots = places.map((p, i) => { const a = placeColor(p, lands, now, near) ?? own.places[i].color, b = placeColor(p, lands, was, near) ?? own.places[i].color; return { ...p, color: a, ...(a !== b ? { was: b } : {}), ...(prev?.names?.includes(name(p.name)) ? { kept: true } : {}) }; });
  const holds = (held, of) => new Set([...Object.values(held), ...dots.map(of)]), after = holds(now, (p) => p.color), before = holds(was, (p) => p.was ?? p.color);
  const all = moments.map((x) => x.date), one = { ...v, mid: roomOf(W, H).mid, joined, date: m.date, event: sc.map.moment.event ?? m.event, now: k, size: H > W ? 38 : 30,
    dates: moments.map((x) => ({ short: shortDate(x.date, all), year: String(dateOf(x.date).y), color: x.holds[0].color })),
    right: corner.right, sides: listed.map((s) => ({ name: s.name, color: s.color, on: after.has(s.color), had: before.has(s.color) })) };
  // Today's borders are drawn on none of the visits if the story begins before them: they would come and go with the years.
  const old = dateOf(all[0]).y < 1995, year = old ? Math.min(1994, dateOf(m.date).y) : null, [world, close] = crops.map((c, i) => ({ ...c, fills: shapes[i] }));
  return { map: { center: v.view.center, span: v.view.span, places: dots, arrows: own.arrows, lines: own.lines, regions: [], label: "", year, fills, one }, files: { ...world, ...(close ? { close: { ...close, center: cover.near.center } } : {}) }, visit: { k, view: v.view, names: places.map((p) => name(p.name)) } };
}

// ---------------------------------------------------------------- image sizes (for page-scan highlights)
export function imageSize(file) {
  const b = fs.readFileSync(file);
  if (b[0] === 0x89 && b.toString("ascii", 1, 4) === "PNG") return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") {
    const kind = b.toString("ascii", 12, 16);
    if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
    if (kind === "VP8L") { const v = b.readUInt32LE(21); return [1 + (v & 0x3fff), 1 + ((v >> 14) & 0x3fff)]; }
    return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
  }
  for (let i = 2; i < b.length - 9;) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1], len = b.readUInt16BE(i + 2);
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + len;
  }
  return null;
}

// ---------------------------------------------------------------- Remotion export
// node tools/assemble/plan.mjs --project projects/<p> --remotion [--transition 10] [--bgm auto|none|docu_drone] [--flat-maps]
//                               [--chapter-cards all|skip-first|opening|none]   else as the film's film.json says (tools/lib/film.mjs)
// Music: tracks in projects/<p>/music/ are used when present (tools/assemble/music.py); else the synthesized drone.
// Map shots get 3D terrain when tools/maps/terrain.mjs has every tile they need; --flat-maps turns that off.
// City shots (visual "city") need their OpenStreetMap area from tools/maps/city.mjs; without it they fall back
// to the scene's map if it has one, else a title card.
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
    if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
    return acc;
  }, []));
  if (!args.project || !args.remotion) { console.error("usage: plan.mjs --project projects/<p> --remotion [--transition 10]"); process.exit(1); }
  const project = path.resolve(args.project);
  const slug = path.basename(project);
  const log = startRun(project, "plan", { tool: "plan" });
  // A Short: 9:16, captions word by word, no chapters (tools/shorts.mjs).
  const tall = fs.existsSync(path.join(project, "short.json")), [W, H] = tall ? [1080, 1920] : [1920, 1080];
  const pub = path.join(root, "remotion", "public", slug);
  // A plan that comes out the same keeps the timeline's date, so a finished render does not look out of date.
  const tlFile = path.join(pub, "timeline.json");
  const before = fs.existsSync(tlFile) ? { text: fs.readFileSync(tlFile, "utf8"), at: fs.statSync(tlFile).mtime } : null;
  fs.rmSync(pub, { recursive: true, force: true });
  fs.mkdirSync(path.join(pub, "maps"), { recursive: true });
  let chapterCards; try { chapterCards = cardsOf(project, args["chapter-cards"]); } catch (e) { console.error(e.message); process.exit(1); }
  for (const { id, page } of usePages(project)) console.log(page ? `  ${id}: shown on its real page, the one of ${page}, and not on a card (Undo brings the card back)` : `  ${id}: its words are marked on the page`);
  const { clips, chapterList, total, cap, assets, assetDir, timeHighlights, timeSay, gaps } = buildPlan(project, { chapterCards });
  // The source behind each scene, for document cards that have no scan (shown as "text as published by").
  const factsFile = path.join(project, "facts.json");
  const sourceById = fs.existsSync(factsFile) ? Object.fromEntries(JSON.parse(fs.readFileSync(factsFile, "utf8")).sources.map((s) => [s.id, s])) : {};
  const T = Number(args.transition ?? 10), sides = sidesOf(project);   // each side of the story in its own colour, if the film lists them
  const moments = momentsOf(project, clips.map((c) => c.sc), sides), visits = [];   // the one map: its dated moments, and where it has been so far
  const out = [], blender = {}; // blender: which Blender clip each 3D shot plays (final, draft, old or live)
  // The pinboard of films made before it was dropped: its shots pin items up in timeline order. Nothing plans one any more.
  const board = createBoard(), photoFor = boardPhoto(assets, assetDir, pub);
  for (const c of clips) {
    if (c.card) {
      out.push({ id: c.sc.id, visual: "chapter_card", planned: "chapter_card", from: c.f0, frames: c.f1 - c.f0, chapterCard: c.chapterCard, chapter: null,
        text: [], asset: "", images: [], credit: "", label: "", backdrop: null, highlights: [], map: null, video: null, footage: null, post: null, scene3d: null,
        city: null, board: null, quote: "", source: null });
      continue;
    }
    const a = assets[c.sc.id] ?? {};
    const images = [];
    for (const f of a.images ?? []) {
      fs.copyFileSync(path.join(assetDir, f), path.join(pub, f));
      images.push({ file: f, size: imageSize(path.join(assetDir, f)) });
    }
    // A card can sit over another scene's photo or page ("backdrop": "<scene id>"), credited like a photo.
    let backdrop = null, backdropCredit = "";
    const bdFile = c.sc.backdrop && assets[c.sc.backdrop]?.images?.[0];
    if (bdFile && fs.existsSync(path.join(assetDir, bdFile))) {
      if (!fs.existsSync(path.join(pub, bdFile))) fs.copyFileSync(path.join(assetDir, bdFile), path.join(pub, bdFile));
      backdrop = { file: bdFile, size: imageSize(path.join(assetDir, bdFile)), ...(assets[c.sc.backdrop].vivid ? { vivid: true } : {}) }; // "vivid" in assets.json: keep its colours
      backdropCredit = assets[c.sc.backdrop].credit ?? "";
    } else if (c.sc.backdrop) console.warn(`  ${c.sc.id}: backdrop ${c.sc.backdrop} has no image; plain card`);
    let map = null, city = null, boardShot = null, visual = c.sc.visual, footage = null;
    // An illustrative 3D reconstruction; "paper": "<scene id>" lays that scene's real page on the study desk.
    let scene3d = null, scene3dCredit = null;
    if (visual === "scene3d") {
      if (!c.sc.scene3d) { console.warn(`  ${c.sc.id}: scene3d with no spec; title card`); visual = "title_card"; }
      else {
        scene3d = { ...c.sc.scene3d };
        if (scene3d.say?.some(Boolean)) scene3d.linesAt = scene3d.say.map((s) => (s ? timeSay(s, c) : null));   // each line under the figure comes in as it is said
        const pf = scene3d.paper && assets[scene3d.paper]?.images?.[0];
        if (pf && fs.existsSync(path.join(assetDir, pf))) { if (!fs.existsSync(path.join(pub, pf))) fs.copyFileSync(path.join(assetDir, pf), path.join(pub, pf)); scene3d.paper = pf; }
        else delete scene3d.paper;
        scene3dCredit = pf ? (assets[c.sc.scene3d.paper]?.credit ?? "") : ""; // a reconstruction has no photo to credit, only a real page on it
        // A Blender render of this scene (tools/render3d/render.mjs) plays instead of the live drawing.
        const { file: clip3d, state } = clipFor(project, c.sc.id, c.sc.scene3d, (c.f1 - c.f0) / FPS, assets);
        if (clip3d) { const name = `${c.sc.id}.render3d.mp4`; fs.copyFileSync(clip3d, path.join(pub, name)); scene3d.clip = name; }
        blender[c.sc.id] = state;
      }
    }
    // A real social post captured by tools/assets/social.mjs plays as a document page (tilted, highlighted).
    if (a.post && a.images?.length && ["quote_card", "document", "data_card"].includes(visual)) visual = "document";
    // Archive film cut by tools/assets/footage.mjs plays in place of the scene's photo.
    if (a.video && fs.existsSync(path.join(assetDir, a.video)) && ["archive_photo", "archive_footage"].includes(visual)) {
      const name = `${c.sc.id}.footage.mp4`;
      fs.copyFileSync(path.join(assetDir, a.video), path.join(pub, name));
      const seconds = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(pub, name)]).toString().trim();
      const tag = a.film_label || (a.modern || mustCredit(a.credit) ? "" : nameOf(a.credit)); // film always says what it is: "Period film: canal locks, Gatun, 1912"
      footage = { file: name, seconds, ...(tag ? { label: tag } : {}), ...(a.modern ? { modern: true } : {}) };   // "modern": filmed lately; in black and white it would pass for old film
      visual = "footage";
    }
    if (visual === "board") {
      if (c.sc.board) boardShot = addToBoard(board, c.sc.board, c.sc.id, photoFor);
      else { console.warn(`  ${c.sc.id}: board scene with no board spec; title card`); visual = "title_card"; }
    }
    // An org chart: nodes with parents (unknown parents become roots), highlights timed to the words that name them.
    let org = null;
    if (visual === "org_chart") {
      const o = c.sc.org, ids = new Set((o?.nodes ?? []).map((n) => n.id));
      if (!o || o.nodes.length < 2) {
        visual = (c.sc.on_screen_text ?? []).length ? "data_card" : "title_card";
        console.warn(`  ${c.sc.id}: org chart with fewer than 2 nodes; ${visual}`);
      } else {
        org = { title: o.title ?? "", nodes: o.nodes.map((n) => { const s = sides.length ? sideIn(n.label, sides) ?? sideIn(n.sub, sides) : null; return { ...n, parent: ids.has(n.parent) ? n.parent : null, ...(s ? { color: s.color } : {}) }; }),
          highlights: (o.highlights ?? []).filter((h) => ids.has(h.node)).map((h, i) => ({ node: h.node, at: (h.say ? timeSay(h.say, c) : null) ?? 1.8 + i * 0.8 })) };
      }
    }
    if (visual === "city") {
      const osm = c.sc.city && findOsm(c.sc.city, project);
      if (osm) {
        fs.mkdirSync(path.join(pub, "city"), { recursive: true });
        fs.writeFileSync(path.join(pub, "city", `${c.sc.id}.json`), JSON.stringify(buildCity(osm, c.sc.city)));
        city = { ...c.sc.city, file: `city/${c.sc.id}.json` };
      } else {
        console.warn(`  ${c.sc.id}: city area missing, ${c.sc.map ? "flat map" : "title card"} (node tools/maps/city.mjs --project ${path.relative(root, project)})`);
        if (c.sc.map) visual = "map";
      }
    }
    const moment = visual === "map" && c.sc.map?.moment && moments.some((m) => m.id === c.sc.map.moment.id);
    if (moment) {
      const shot = oneMapShot(c.sc, moments, sides, { prev: visits.at(-1), seen: visits.some((v) => v.id === c.sc.map.moment.id), joined: visits.at(-1)?.end === c.f0, seconds: (c.f1 - c.f0) / FPS, said: c.sc.map.moment.say ? timeSay(c.sc.map.moment.say, c) : null, frame: [W, H] });
      fs.writeFileSync(path.join(pub, "maps", `${c.sc.id}.json`), JSON.stringify(shot.files));
      map = { ...shot.map, ...(c.sc.map.bright ? { bright: true } : {}), world: `maps/${c.sc.id}.json` }; visits.push({ ...shot.visit, id: c.sc.map.moment.id, end: c.f1 });
    } else if (visual === "map" && c.sc.map) {
      const fills = mapFills(c.sc, (say) => timeSay(say, c), sides), { dive, why } = diveOf(c.sc.map, (c.f1 - c.f0) / FPS, (say) => timeSay(say, c), [W, H]);
      if (why) console.warn(`  ${c.sc.id}: no dive to ${c.sc.map.dive.place || "a place"}: ${why}`);
      const there = dive && downThere(c.sc.map, dive), close = dive && { ...cropWorld(there, W, H, 3), fills: mapFills({ ...c.sc, map: there }, null, sides, true).rings };
      fs.writeFileSync(path.join(pub, "maps", `${c.sc.id}.json`), JSON.stringify({ ...cropWorld(c.sc.map, W, H), fills: fills.rings, ...(close ? { close } : {}) }));
      const { dive: _, moment: __, ...flat } = asSaid(colorMap(c.sc.map, sides), (say) => timeSay(say, c));
      map = { ...flat, ...(dive ? { dive } : {}), world: `maps/${c.sc.id}.json`, fills: fills.spec };
      const span = fitSpan(c.sc.map);
      // Upright, the relief shows about a third of its width: only for a map whose places all fit in that.
      const near = (m) => !(m.fills ?? []).length && (m.places ?? []).length > 0 && m.places.every((p) => Math.abs(p.lon - m.center[0]) < span * 0.13);
      if (!args["flat-maps"] && !dive && span <= MAX_TERRAIN_SPAN && (!tall || near(c.sc.map))) {
        const t = terrainTiles(c.sc.map.center, span);
        const missing = t.tiles.filter((q) => !q.exists).length;
        if (missing) console.warn(`  ${c.sc.id}: ${missing} terrain tiles missing, flat map (node tools/maps/terrain.mjs --project ${path.relative(root, project)})`);
        else {
          for (const q of t.tiles) {
            const rel = `terrain/z${q.z}/${q.x}_${q.y}.png`, dst = path.join(pub, rel);
            if (!fs.existsSync(dst)) { fs.mkdirSync(path.dirname(dst), { recursive: true }); fs.copyFileSync(q.file, dst); }
          }
          map.terrain = { z: t.z, x0: t.x0, y0: t.y0, nx: t.nx, ny: t.ny, credit: TERRAIN_CREDIT,
            tiles: t.tiles.map((q) => ({ file: `terrain/z${q.z}/${q.x}_${q.y}.png`, col: q.col, row: q.row })) };
        }
      }
    } else if (visual === "map") {
      console.warn(`  ${c.sc.id}: map without coordinates; shown as a title card`);
    }
    // An org chart shows no photo, so it carries no photo credit (nor a leftover backdrop).
    const made = org ? "" : scene3dCredit ?? (a.credit || backdropCredit), credit = mustCredit(made) ? made : "";
    // A page whose credit is left out and that has no label of its own says what it is.
    const words = map?.one ? [] : c.sc.on_screen_text ?? [], nameless = visual === "document" && images.length && !credit && !words.some((w) => !/^["“]/.test(w.trim())) && nameOf(made);
    // One photo on screen for long is looked at twice: whole, then closer.
    const closer = visual === "archive_photo" && images.length === 1 && !tall ? closerLook({ seconds: (c.f1 - c.f0) / FPS, size: images[0].size, cues: cap.cues.map((q) => q.start).filter((t) => t > c.start && t < c.start + c.duration).map((t) => +((frames(t) - c.f0) / FPS).toFixed(4)) }) : null;
    const highlights = timeHighlights(a.highlights, c) ?? [], { key, why: noKey } = visual === "document" ? keyOf(c.sc, { marks: images[0]?.size ? highlights : [], ocr: images[0] ? readPage(path.join(assetDir, images[0].file)) : null, seconds: (c.f1 - c.f0) / FPS, say: (w) => timeSay(w, c, true) }) : {};
    if (noKey) console.warn(`  ${c.sc.id}: no key words: ${noKey}`);
    out.push({
      id: c.sc.id, visual, from: c.f0, frames: c.f1 - c.f0, city, board: boardShot,
      text: nameless ? [...words, nameless] : words, ...(a.post && images[0] && pageIsDark(path.join(assetDir, images[0].file)) ? { dark: true } : {}), ...spokenYears(visual, c, timeSay), ...(visual === "data_card" && !tall ? cardTimes(words, (c.f1 - c.f0) / FPS, (w) => timeSay(w, c, true)) : {}), ...(TINTED.has(visual) ? tints(nameless ? [...words, nameless] : words, sides) : {}), ...(closer ? { closer } : {}), asset: c.sc.asset_needed ?? "", images, label: a.label ?? "",
      credit, backdrop: org ? null : backdrop,
      highlights, ...(key ? { key } : {}), chapter: c.chapter ?? null, map, video: null, footage, post: a.post ?? null, scene3d,
      quote: c.sc.quote ?? "", org,
      planned: c.sc.visual,
      source: (() => { const s = sourceById[(c.sc.source_ids ?? [])[0]]; return s ? { title: s.title, publisher: s.publisher, url: s.url } : null; })(),
    });
  }
  for (const o of out) {
    const fellBack = o.planned !== o.visual && !(o.visual === "footage" || o.visual === "video" || (o.visual === "document" && o.post));
    log.step(o.id, { status: fellBack ? "fallback" : "ok", data: { planned: o.planned, visual: o.visual, seconds: +(o.frames / FPS).toFixed(2),
      source: o.footage?.file ?? o.scene3d?.clip ?? o.images[0]?.file ?? o.city?.file ?? o.map?.world ?? null, credit: o.credit || null } });
  }
  const tMix = Date.now();
  const mixed = keptMix(project, { total, gaps, bgm: args.bgm ?? "auto", chapters: chapterList }, path.join(pub, "mix.wav"), (to) => {
    const voice = padVoice(project, gaps, path.join(pub, "voice.padded.wav"));
    mixAudio(project, total, to, args.bgm ?? "auto", chapterList, voice);
    if (gaps.length) fs.rmSync(voice, { force: true });
  });
  log.step("music-mix", { ms: Date.now() - tMix, cached: mixed, out: `remotion/public/${slug}/mix.wav` });
  const timeline = {
    project: slug, fps: FPS, width: W, height: H, ...(tall ? { format: "tall", words: cap.words.map((w) => ({ text: w.text, start: +(frames(w.start) / FPS).toFixed(4), end: +(frames(w.end) / FPS).toFixed(4) })) } : {}), durationInFrames: Math.round(total * FPS), transitionFrames: T,
    audio: "mix.wav", ...(chapterCards === "opening" ? { chapterCards } : {}), clips: out, chapters: chapterList, blender,
    captions: cap.cues.map((q) => ({ start: +(frames(q.start) / FPS).toFixed(4), end: +(frames(q.end) / FPS).toFixed(4), text: q.text })),
  };
  fs.writeFileSync(tlFile, JSON.stringify(timeline, null, 1));
  if (before?.text === fs.readFileSync(tlFile, "utf8")) fs.utimesSync(tlFile, before.at, before.at);
  const mb = (d) => fs.readdirSync(d, { withFileTypes: true }).reduce((n, e) => n + (e.isDirectory() ? mb(path.join(d, e.name)) : fs.statSync(path.join(d, e.name)).size), 0);
  console.log(`${out.length} clips, ${total.toFixed(1)}s, ${chapterList.length} chapters -> remotion/public/${slug}/ (${(mb(pub) / 1e6).toFixed(1)} MB)`);
  console.log(`Preview: cd remotion && npx remotion studio src/index.ts   |   Render: npx remotion render src/index.ts Documentary ../out/${slug}.mp4 --props='{"project":"${slug}"}'`);
  for (const c of log.checks(checkPlan(project)).filter((c) => c.level !== "ok")) console.log(`  check ${c.level}: ${c.step ? c.step + " " : ""}${c.name}: ${c.detail}`);
}
