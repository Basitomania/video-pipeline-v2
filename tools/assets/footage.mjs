#!/usr/bin/env node
// Real archive film for footage scenes: public-domain or openly licensed moving images from the Internet Archive
// (Prelinger Archives, newsreels) and Wikimedia Commons, for a person to approve before anything is downloaded.
//
//   search:   node tools/assets/footage.mjs --project projects/<p>
//             -> assets/footage.json (candidates per scene, the pick, sizes and licences)
//   download: node tools/assets/footage.mjs --project projects/<p> --download [--only C2-S28]
//             -> assets/footage/<scene>.src.mp4 (the picked film), a contact sheet to check, and the cut clip
//                assets/footage/<scene>.mp4; assets.json gets { video, credit }, CREDITS.md a line
//
// Which scenes: visual "archive_footage", or any scene with a "footage_query" (words to search) and optionally
// "footage_years": [from, to]. A scene the script agent planned around a film it had found ("footage_film") needs no search:
// that film is its pick, and the others found for the subject are its alternatives. Period film (not shot at the event) keeps
// the label that says so. A film reel is long, so the clip is cut from the busiest stretch that has no cut
// in it, after skipping titles and leader; to choose the moment yourself, set "segment": [start, seconds] on
// the scene's entry in footage.json and run --download again. Change a pick with "pick" (index, or null).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startRun } from "../lib/runlog.mjs";
import { MAX_FILM_MB as MAX_MB, filmWaiting, requireDownloads } from "../lib/approvals.mjs";
import { get, net, score, searchFilm, unfit } from "../lib/archive-film.mjs";
import { NOTICE, archivesKey, searchArchives } from "../lib/national-archives.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const project = path.resolve(opt("--project") ?? "");
if (!opt("--project")) { console.error("usage: footage.mjs --project projects/<p> [--download [--only <scene>]]"); process.exit(1); }
const log = startRun(project, "assets", { tool: args.includes("--download") ? "footage-download" : "footage" });
const dir = path.join(project, "assets");
const outDir = path.join(dir, "footage");
fs.mkdirSync(dir, { recursive: true });
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const save = (f, d) => fs.writeFileSync(f, typeof d === "string" ? d : JSON.stringify(d, null, 1));
const CLIP_SECONDS = 20; // longer than any scene, so the shot never runs out

// ---------------------------------------------------------------- search
const scenes = J(path.join(project, "scenes.json")).scenes.filter((s) => s.visual === "archive_footage" || s.footage_query);
// Some archives give their film freely but ask that programs do not fetch it.
const byHand = (id, c) => `its archive does not want programs to fetch this: download it yourself from ${c.at ?? c.page}, save it as ${path.relative(process.cwd(), path.join(outDir, `${id}.src.mp4`))}, then run --download`;
const planned = fs.existsSync(path.join(project, "archive-film.json")) ? J(path.join(project, "archive-film.json")).films : [];
const store = fs.existsSync(path.join(dir, "footage.json")) ? J(path.join(dir, "footage.json")) : {};

if (!args.includes("--download")) {
  if (!scenes.length) { console.log('No footage scenes (visual "archive_footage", or a scene with "footage_query").'); process.exit(0); }
  let asked = false;
  for (const s of scenes) {
    const query = s.footage_query ?? s.asset_query ?? s.asset_needed ?? s.description;
    const years = s.footage_years ?? null;
    if (years && Math.max(...years) < 1895) { console.log(`${s.id}: ${years.join("-")} is before film existed; skipped (the photo stays)`); continue; }
    const it = planned.find((f) => f.id === s.footage_film), as = (f) => ({ ...f.film, label: f.label, shows: f.what });
    const found = it ? [it, ...planned.filter((f) => f !== it && f.subject === it.subject)].map(as) : await searchFilm(query, years);
    // The US National Archives: only the number and the address of a film are kept, so it is for you to look at and to pick.
    if (!it && archivesKey()) { const theirs = await searchArchives(query, { kind: "film", years, fits: (r) => (score(query, { ...r, rank: 0 }) > 0.5 ? score(query, { ...r, rank: 0 }) : 0) }); if (theirs) found.push(...theirs); else net.lost++; asked = true; }
    // Only a film whose rights and date hold is picked unasked. The others are listed, for you to judge.
    const prev = store[s.id], best = found.findIndex((c) => it || (!c.naid && !unfit(c, years)));
    store[s.id] = { query, years, found, pick: prev?.manual ? prev.pick : best < 0 ? null : best, ...(prev?.segment ? { segment: prev.segment } : {}), ...(prev?.manual ? { manual: true } : {}) };
    console.log(`${s.id}: "${query}"${years ? ` ${years.join("-")}` : ""}`);
    found.forEach((c, i) => console.log(c.naid ? `  ${i === store[s.id].pick ? "*" : " "}${i} ${c.title} | ${c.licence} | look at it: ${c.page}` : `  ${i === store[s.id].pick ? "*" : " "}${i} ${c.year ?? "n.d."} ${c.title.slice(0, 70)} | ${c.licence} | ${c.mb ? `${c.mb} MB` : "size not given"}${c.seconds ? `, ${Math.round(c.seconds / 60)} min` : ""} | ${c.page}${(it ? "" : unfit(c, years)) ? `\n      ! ${unfit(c, years)}` : ""}${c.label ? `\n      on screen: ${c.label}` : ""}${c.by_hand && i === store[s.id].pick ? `\n      ${byHand(s.id, c)}` : ""}${c.description ? `\n      ${c.description.slice(0, 140)}` : ""}`));
    if (!found.length) console.log("  (nothing usable found)");
  }
  save(path.join(dir, "footage.json"), store);
  if (asked) console.log(`\n${NOTICE}`);
  if (net.lost) console.warn(`\n${net.lost} search${net.lost > 1 ? "es" : ""} got no answer, so there may be more than this; run it again later.`);
  console.log(`\nWrote assets/footage.json. Nothing downloaded. If the picks are right: node tools/approve.mjs film --project ${opt("--project")}, then run with --download.`);
  process.exit(0);
}

// ---------------------------------------------------------------- download and cut
const only = opt("--only");
requireDownloads(project, filmWaiting(project, only), "film");
fs.mkdirSync(outDir, { recursive: true });
const assets = fs.existsSync(path.join(dir, "assets.json")) ? J(path.join(dir, "assets.json")) : {};
const ff = (a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: ["ignore", "pipe", "pipe"] });
const probe = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim();

// The best stretch inside one shot, after skipping titles and leader: detail times motion, weighted to its first
// eight seconds (most scenes use only the start of a clip). Frames are sampled twice a second.
// A cut is a jump in frame difference well above the motion around it (aerial and handheld film moves a lot,
// so a fixed threshold would see cuts everywhere). An intertitle is a dark frame with a bright block of text.
// The longest window that fits is used: 20 s, else 14, 10 or 8 (the shot slows a little if it is short). `used`: the parts of
// this reel other shots play, [[start, seconds]], which are not shown again.
function bestSegment(src, maxDur, used = []) {
  const fps = 2, w = 96, h = 54;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", src, "-vf", `fps=${fps},scale=${w}:${h},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 });
  const n = Math.floor(raw.length / (w * h));
  const diff = [0], light = [], title = [], detail = [];
  for (let i = 0; i < n; i++) {
    const f = raw.subarray(i * w * h, (i + 1) * w * h);
    let sum = 0, dark = 0, bright = 0;
    for (const v of f) { sum += v; if (v < 40) dark++; else if (v > 200) bright++; }
    light.push(sum / f.length);
    // Detail: how much the picture changes across a row (edges, buildings, people); open water or sky has little.
    let e = 0; for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) e += Math.abs(f[y * w + x] - f[y * w + x - 1]);
    detail.push(e / (h * (w - 1)));
    title.push(dark / f.length > 0.4 && bright / f.length > 0.015);
    if (i) { const p = raw.subarray((i - 1) * w * h, i * w * h); let d = 0; for (let k = 0; k < f.length; k++) d += Math.abs(f[k] - p[k]); diff.push(d / f.length); }
  }
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
  const cut = diff.map((d, k) => d > Math.max(18, 3 * median([...diff.slice(Math.max(1, k - 6), k), ...diff.slice(k + 1, k + 7)])));
  const skip = Math.min(Math.round(n * 0.05), Math.round(15 * fps));
  for (const dur of [maxDur, 14, 10, 8].filter((d) => d <= maxDur)) {
    const win = Math.min(n - 2, Math.round(dur * fps));
    let best = { s: -1, i: skip };
    for (let i = skip; i + win < n; i++) {
      let bad = used.some(([at, len]) => i / fps < at + len && i / fps + dur > at), lit = 0, score = 0, wsum = 0;
      for (let k = i; !bad && k < i + win; k++) {
        if ((k > i && cut[k]) || title[k]) { bad = true; break; }   // a cut or a title card inside the window
        lit += light[k];
        const wt = k - i < 8 * fps ? 2 : 1;
        score += wt * detail[k] * Math.min(diff[k], 12); wsum += wt;
      }
      if (bad || lit / win < 25 || lit / win > 235) continue;         // black leader or blown-out frames
      if (score / wsum > best.s) best = { s: score / wsum, i };
    }
    if (best.s >= 0) return [best.i / fps, dur];
  }
  console.warn("  no clean stretch found; cutting after the opening, check the result");
  return [skip / fps, Math.min(maxDur, 8)];
}

// A title card (dark frame with a bright block of text) or black leader in the first three seconds of a clip.
function openingTrouble(clip) {
  const w = 96, h = 54;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-t", "3", "-i", clip, "-vf", `fps=4,scale=${w}:${h},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 26 });
  for (let i = 0; i < Math.floor(raw.length / (w * h)); i++) {
    const f = raw.subarray(i * w * h, (i + 1) * w * h);
    let sum = 0, dark = 0, bright = 0;
    for (const v of f) { sum += v; if (v < 40) dark++; else if (v > 200) bright++; }
    if (dark / f.length > 0.4 && bright / f.length > 0.015) return `a title card at ${(i / 4).toFixed(2)} s`;
    if (sum / f.length < 20) return `black leader at ${(i / 4).toFixed(2)} s`;
  }
  return "";
}

const credits = [];
const named = (c) => (c.year && !c.title.includes(c.year) ? `${c.title} (${c.year})` : c.title);
// The other shots that play this very reel.
const others = (s, c) => scenes.map((x) => x.id).filter((id) => id !== s.id && store[id]?.pick != null && store[id].found[store[id].pick]?.url === c.url);
for (const s of scenes) {
  const e = store[s.id];
  if (only && s.id !== only) continue;
  const c = e && e.pick !== null ? e.found[e.pick] : null;
  if (!c) { console.log(`${s.id}: no pick`); continue; }
  if (c.mb > MAX_MB && !c.by_hand) { console.warn(`${s.id}: ${c.mb} MB is over the ${MAX_MB} MB limit; pick a smaller item`); continue; }
  const src = path.join(outDir, `${s.id}.src.mp4`);
  if (!fs.existsSync(src)) {
    // The same reel for another shot is here already.
    const twin = others(s, c).map((o) => path.join(outDir, `${o}.src.mp4`)).find((f) => fs.existsSync(f));
    if (twin) fs.copyFileSync(twin, src);
    else if (c.by_hand) { console.log(`${s.id}: ${byHand(s.id, c)}`); continue; }
    else {
      console.log(`${s.id}: downloading ${c.mb} MB from ${c.source}...`);
      const buf = await get(c.url, { json: false, timeout: 600000 });
      if (!buf) { console.warn(`${s.id}: download failed`); continue; }
      fs.writeFileSync(src, buf);
    }
    log.approval({ step: s.id, file: `footage/${s.id}.src.mp4`, kind: "film", source: c.page, licence: c.licence, mb: c.mb });
  }
  const total = probe(src);
  const [start, len] = e.segment ?? bestSegment(src, Math.min(CLIP_SECONDS, total), others(s, c).map((o) => store[o]).filter((o) => o.cut).map((o) => [o.cut.start, o.cut.seconds]));
  // A contact sheet of the whole film (timestamps in the file name order: one frame every total/30 s) to check the pick.
  const every = Math.max(1, total / 30);
  ff(["-i", src, "-vf", `fps=1/${every.toFixed(3)},scale=320:-2,tile=6x5:padding=3`, "-frames:v", "1", path.join(outDir, `${s.id}.sheet.jpg`)]);
  ff(["-ss", String(start), "-t", String(len), "-i", src, "-an", "-vf", "scale=-2:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "medium", path.join(outDir, `${s.id}.mp4`)]);
  const credit = `${named(c)}. ${c.source}${c.artist ? `, ${c.artist}` : ""}. ${c.licence}`;
  const { film_label: _, ...had } = assets[s.id] ?? {};
  assets[s.id] = { ...had, video: `footage/${s.id}.mp4`, credit, ...(c.label ? { film_label: c.label } : {}) };
  e.cut = { start: +start.toFixed(1), seconds: len, sheet: `footage/${s.id}.sheet.jpg`, every_seconds: +every.toFixed(1) };
  credits.push(`- ${s.id}: ${named(c)}. ${c.source}, ${c.licence}${c.artist ? `, ${c.artist}` : ""}. ${c.page}`);
  console.log(`${s.id}: cut ${len} s from ${start.toFixed(1)} s of ${Math.round(total)} s -> assets/footage/${s.id}.mp4 (check ${e.cut.sheet})`);
  log.step(s.id, { out: `assets/footage/${s.id}.mp4`, data: { start, seconds: len, licence: c.licence } });
  // Most scenes use only the first seconds of a clip, so a title card or black leader there would be on screen.
  const bad = openingTrouble(path.join(outDir, `${s.id}.mp4`));
  if (bad) console.warn(`  ${s.id}: WARNING ${bad} in the first 3 s of the clip; move "segment" in footage.json later and run --download again`);
}
save(path.join(dir, "assets.json"), assets);
save(path.join(dir, "footage.json"), store);
if (credits.length) {
  const cf = path.join(dir, "CREDITS.md");
  const old = fs.existsSync(cf) ? fs.readFileSync(cf, "utf8") : "# Image credits (for the video description)\n\n";
  // Credits go by the number in a picture's file name. The photo this film plays in place of keeps its line while another shot
  // still shows it; a line for a film this shot played before goes.
  const shownStill = (id) => Object.keys(assets).some((o) => o !== id && !assets[o].video && assets[id]?.images?.length && assets[o].images?.[0] === assets[id].images[0]);
  const keep = old.split("\n").filter((l) => { const id = credits.map((c) => c.slice(2).split(":")[0]).find((x) => l.startsWith(`- ${x}:`)); return !id || (shownStill(id) && !store[id].found.some((c) => l.endsWith(c.page))); });
  save(cf, keep.join("\n").replace(/\n*$/, "\n") + credits.join("\n") + "\n");
}
