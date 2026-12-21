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
import { execFileSync } from "node:child_process";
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
const BLENDER = ["/opt/homebrew/bin/blender", "/Applications/Blender.app/Contents/MacOS/Blender"].find((b) => fs.existsSync(b));
if (!BLENDER) { console.error("Blender is not installed (brew install --cask blender)"); process.exit(1); }
const log = startRun(project, "plan", { tool: quality === "draft" ? "render3d-draft" : "render3d" });

const timeline = J(path.join(root, "remotion", "public", slug, "timeline.json"));
const length = Object.fromEntries(timeline.clips.map((c) => [c.id, c.frames / timeline.fps]));
const assets = J(path.join(project, "assets", "assets.json"));
const outDir = path.join(project, "assets", QUALITY[quality].dir);
fs.mkdirSync(outDir, { recursive: true });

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
  const cityfile = spec.set === "town" && spec.osm ? path.join(work, "city.json") : null;
  if (spec.set === "town" && !spec.osm) { console.warn(`${s.id}: no street plan for this area (node tools/maps/city.mjs --project ${path.relative(root, project)})`); continue; }
  if (cityfile) fs.writeFileSync(cityfile, JSON.stringify(buildCity(spec.osm, spec)));
  const specFile = path.join(work, "spec.json"); fs.writeFileSync(specFile, JSON.stringify(cityfile ? { ...spec, cityfile } : spec));
  const t0 = Date.now();
  console.log(`${s.id}: rendering ${dur} s of the ${spec.set} set in Blender${quality === "draft" ? " (draft)" : ""}...`);
  execFileSync(BLENDER, ["-b", "--factory-startup", "--python", scriptFor(spec.set), "--", "--spec", specFile, "--out", work, "--seconds", String(dur), "--fps", String(timeline.fps),
    "--samples", String(samples), "--percent", String(QUALITY[quality].percent)], { stdio: ["ignore", "ignore", "pipe"], maxBuffer: 1 << 26 });
  // Always full size on disk, so a shot looks the same size whichever clip it plays.
  execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(timeline.fps), "-i", path.join(work, "frame_%04d.png"), "-vf", spec.tall ? "scale=1080:1920" : "scale=1920:1080", "-c:v", "libx264",
    "-crf", quality === "draft" ? "22" : "16", "-pix_fmt", "yuv420p", `${file}.tmp.mp4`]);
  fs.renameSync(`${file}.tmp.mp4`, file);
  fs.rmSync(work, { recursive: true, force: true });
  const manifest = readManifest(project, quality);
  manifest[s.id] = { hash: fingerprint(spec, quality, samples), set: spec.set, file: `${QUALITY[quality].dir}/${s.id}.mp4`, seconds: dur };
  fs.writeFileSync(path.join(outDir, "render3d.json"), JSON.stringify(manifest, null, 1));
  const ms = Date.now() - t0;
  console.log(`${s.id}: done in ${Math.round(ms / 1000)} s -> ${rel}`);
  log.step(s.id, { ms, cached: false, out: rel, data: { set: spec.set, quality, seconds: dur, s_per_frame: +(ms / 1000 / (dur * timeline.fps)).toFixed(2) } });
}
