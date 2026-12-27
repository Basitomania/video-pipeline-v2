#!/usr/bin/env node
// Renders 3D reconstruction scenes in Blender, for the sets that have a Blender script in this folder. Each scene is
// rendered at its length in the current timeline (run plan.mjs first) and saved as
// projects/<p>/assets/render3d/<scene>.mp4; plan.mjs then plays that clip under the shot's stamp and figure
// instead of drawing the set live in the browser. A scene is rendered again only when what Blender draws changes
// (clips.mjs): not for a reworded stamp, nor for a shot that got slightly shorter.
//
//   node tools/render3d/render.mjs --project projects/<p> [--only C1-S1,C2-S15] [--samples 24]
//   node tools/render3d/render.mjs --project projects/<p> --draft      half size, few samples, for reviewing a cut
//
// Drafts are kept apart (assets/render3d/draft/) and play only until the finished clip is rendered.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startRun } from "../lib/runlog.mjs";
import { QUALITY, TAIL, scriptFor, specFor, fingerprint, readManifest, isCurrent } from "./clips.mjs";
import { buildCity } from "../maps/city.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "../..");
const args = process.argv.slice(2), opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
if (!opt("--project")) { console.error("usage: render.mjs --project projects/<p> [--only <scene>,<scene>] [--draft] [--samples 24]"); process.exit(1); }
const project = path.resolve(opt("--project")), slug = path.basename(project), only = opt("--only")?.split(",").map((s) => s.trim());
const quality = args.includes("--draft") ? "draft" : "final", samples = Number(opt("--samples") ?? QUALITY[quality].samples);
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const BLENDER = [process.env.BLENDER, "/opt/homebrew/bin/blender", "/Applications/Blender.app/Contents/MacOS/Blender"].find((b) => b && fs.existsSync(b));
if (!BLENDER) { console.error("Blender is not installed (brew install --cask blender)"); process.exit(1); }
const log = startRun(project, "plan", { tool: quality === "draft" ? "render3d-draft" : "render3d" });

const timeline = J(path.join(root, "remotion", "public", slug, "timeline.json"));
const length = Object.fromEntries(timeline.clips.map((c) => [c.id, c.frames / timeline.fps]));
const assets = J(path.join(project, "assets", "assets.json"));
const outDir = path.join(project, "assets", QUALITY[quality].dir);
fs.mkdirSync(outDir, { recursive: true });

const failed = [];
for (const s of J(path.join(project, "scenes.json")).scenes) {
  if (s.visual !== "scene3d" || !s.scene3d || (only && !only.includes(s.id))) continue;
  if (!fs.existsSync(scriptFor(s.scene3d.set))) { console.warn(`${s.id}: no Blender script for the ${s.scene3d.set} set yet; drawn live`); continue; }
  if (!length[s.id]) { console.warn(`${s.id}: not in the timeline; run plan.mjs first`); continue; }
  const spec = specFor(project, s.scene3d, assets), rel = `assets/${QUALITY[quality].dir}/${s.id}.mp4`;
  if (isCurrent(project, s.id, spec, length[s.id], quality, samples)) {
    console.log(`${s.id}: up to date`); log.step(s.id, { cached: true, out: rel, data: { set: spec.set, quality } }); continue;
  }
  const dur = +(length[s.id] + TAIL).toFixed(2), file = path.join(outDir, `${s.id}.mp4`), work = path.join(outDir, `${s.id}.frames`);
  fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work);
  // A town gets its city file next to its spec; the spec itself (and so the fingerprint) only names the street plan.
  if (spec.set === "town" && !(Number.isFinite(spec.lon) && Number.isFinite(spec.lat))) { fail(s.id, "this town does not say where it is: give it a longitude and latitude (Storyboard, or lon and lat in scene3d)", work); continue; }
  const cityfile = spec.set === "town" && spec.osm ? path.join(work, "city.json") : null;
  if (spec.set === "town" && !spec.osm) { fail(s.id, `no street plan for this area yet (node tools/maps/city.mjs --project ${path.relative(root, project)})`, work); continue; }
  if (cityfile) fs.writeFileSync(cityfile, JSON.stringify(buildCity(spec.osm, spec)));
  const specFile = path.join(work, "spec.json"); fs.writeFileSync(specFile, JSON.stringify(cityfile ? { ...spec, cityfile } : spec));
  const t0 = Date.now();
  console.log(`${s.id}: rendering ${dur} s of the ${spec.set} set in Blender${quality === "draft" ? " (draft)" : ""}...`);
  try {
    blender(["-b", "--factory-startup", "--python-exit-code", "1", ...helpers(spec.set), "--python", scriptFor(spec.set), "--", "--spec", specFile, "--out", work, "--seconds", String(dur), "--fps", String(timeline.fps),
      "--samples", String(samples), "--percent", String(QUALITY[quality].percent)], work, dur * timeline.fps);
    // Always full size on disk, so a shot looks the same size whichever clip it plays.
    execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(timeline.fps), "-i", path.join(work, "frame_%04d.png"), "-vf", spec.tall ? "scale=1080:1920" : "scale=1920:1080", "-c:v", "libx264",
      "-crf", quality === "draft" ? "22" : "16", "-pix_fmt", "yuv420p", `${file}.tmp.mp4`], { stdio: ["ignore", "ignore", "pipe"] });
  } catch (e) { fs.rmSync(`${file}.tmp.mp4`, { force: true }); fail(s.id, e.message, work, Date.now() - t0); continue; }
  fs.renameSync(`${file}.tmp.mp4`, file);
  fs.rmSync(work, { recursive: true, force: true });
  const manifest = readManifest(project, quality);
  manifest[s.id] = { hash: fingerprint(spec, quality, samples), set: spec.set, file: `${QUALITY[quality].dir}/${s.id}.mp4`, seconds: dur };
  fs.writeFileSync(path.join(outDir, "render3d.json"), JSON.stringify(manifest, null, 1));
  const ms = Date.now() - t0;
  console.log(`${s.id}: done in ${Math.round(ms / 1000)} s -> ${rel}`);
  log.step(s.id, { ms, cached: false, out: rel, data: { set: spec.set, quality, seconds: dur, s_per_frame: +(ms / 1000 / (dur * timeline.fps)).toFixed(2) } });
}
if (failed.length) { console.error(`${failed.length} 3D ${failed.length === 1 ? "scene was" : "scenes were"} not rendered: ${failed.join(", ")}. What was there before is kept.`); process.exit(1); }

// One scene that fails does not stop the others, but it is never taken for done: its old clip and its record stay as they were.
function fail(id, why, work, ms) { console.error(`${id}: ${why}`); log.step(id, { status: "failed", ms, cached: false, msg: why.slice(0, 500), data: { quality } }); failed.push(id); fs.rmSync(work, { recursive: true, force: true }); }
// A set of your own stands outside this folder (ownSets in clips.mjs), so it is told where common.py and the others are.
function helpers(set) { return path.dirname(scriptFor(set)) === here ? [] : ["--python-expr", `import sys; sys.path.insert(0, ${JSON.stringify(here)})`]; }
// Blender ends with "all well" even when a set's script stopped halfway, unless it is told not to; and it can be killed, or run out of
// memory, with some frames done. So it has to end well and every frame has to be there.
function blender(args, work, frames) {
  const r = spawnSync(BLENDER, args, { stdio: ["ignore", "ignore", "pipe"], maxBuffer: 1 << 26, encoding: "utf8" }), said = (r.stderr ?? "").split("\n").map((l) => l.trim()).filter(Boolean);
  const why = said.findLast((l) => /^\w*(Error|Exception|Interrupt)\b/.test(l)) ?? said.at(-1) ?? "";
  if (r.error || r.status !== 0) throw new Error(`Blender stopped (${r.signal ?? r.error?.code ?? `code ${r.status}`})${why ? `: ${why}` : ""}`);
  const nth = fs.readdirSync(work).filter((f) => /^frame_\d+\.png$/.test(f) && fs.statSync(path.join(work, f)).size > 0).map((f) => +f.match(/\d+/)[0]).sort((a, b) => a - b);
  // Python and JavaScript round a half differently, so one frame either way is right.
  if (!nth.length || nth.length < Math.floor(frames) || nth.at(-1) !== nth.length) throw new Error(`Blender drew ${nth.length} of ${Math.round(frames)} pictures${why ? `: ${why}` : ""}`);
}
