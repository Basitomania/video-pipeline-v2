#!/usr/bin/env node
// Cut a project with Remotion in one command: plan (timeline.json, assets, mix), render, join.
//
//   node tools/assemble/remotion.mjs --project projects/<p> [--out out/<p>.mp4]     the whole film
//   node tools/assemble/remotion.mjs --project projects/<p> --chapter C2 --draft    watch one chapter, half size
//   node tools/assemble/remotion.mjs --project projects/<p> --only C2-S14 [--draft] watch one shot (or several)
//   node tools/assemble/remotion.mjs --project projects/<p> --list [--draft]        what would be rendered, and stop
//   node tools/assemble/remotion.mjs --project projects/<p> --studio                scrub the film in the browser
//
// The whole film at full size needs your yes to the cut as it is planned: node tools/approve.mjs cut --project projects/<p>.
// So does every 3D shot in it, by eye (tools/lib/looks.mjs): node tools/approve.mjs 3d --project projects/<p>.
// Drafts, chapters and single shots do not ask. Every shot is rendered once and kept (tools/assemble/segments.mjs): after a correction, only the shots it
// touches are rendered again, for a preview and for the whole film alike. --fresh renders the chosen shots anew.
// Previews go to out/preview/<p>/ with the film's own sound; the whole film is checked when it is done.
// 3D shots without a right Blender clip are rendered first: a draft in under a minute or two each with --draft,
// else the finished clip (2 to 8 minutes each). --no-3d skips that and plays what there is.
// Also: [--transition 10] [--chapter-cards all|skip-first|opening|none] [--bgm auto|none|docu_drone]
import path from "node:path";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { root, chapterStamps } from "./plan.mjs";
import { segmentsOf, renderSegments, joinSegments, pruneSegments } from "./segments.mjs";
import { startRun } from "../lib/runlog.mjs";
import { checkRender } from "../lib/checks.mjs";
import { requireCut } from "../lib/approvals.mjs";
import { requireLooks } from "../lib/looks.mjs";
import { filmOf, rendered, saveLock, scan } from "../lib/editor.mjs";
import { nameForUpload } from "../lib/upload-file.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.project) { console.error("usage: remotion.mjs --project projects/<p> [--chapter C2 | --only C2-S14] [--draft] [--list] [--fresh] [--no-3d] [--out out/x.mp4] [--studio]"); process.exit(1); }
const project = path.resolve(args.project), slug = path.basename(project);
const quality = args.draft ? "draft" : "final";
const names = (v) => (typeof v === "string" ? v.split(",").map((s) => s.trim()).filter(Boolean) : []);
for (const k of ["chapter", "only"]) if (k in args && !names(args[k]).length) { console.error(`--${k} needs a name, e.g. --${k} ${k === "chapter" ? "C2" : "C2-S14"}`); process.exit(1); }
const run = (cmd, a, cwd) => { const r = spawnSync(cmd, a, { cwd, stdio: "inherit" }); if (r.status !== 0) process.exit(r.status ?? 1); };

const plan = () => run("node", [path.join(root, "tools/assemble/plan.mjs"), "--project", project, "--remotion", "--transition", String(args.transition ?? 10),
  ...(args["chapter-cards"] ? ["--chapter-cards", String(args["chapter-cards"])] : []), ...(args.bgm ? ["--bgm", String(args.bgm)] : [])], root);
plan();
if (args.studio) { run("npx", ["remotion", "studio", "src/index.ts", `--props=${JSON.stringify({ project: slug, ...(fs.existsSync(path.join(project, "short.json")) ? { format: "tall" } : {}) })}`], path.join(root, "remotion")); process.exit(0); }

const readTimeline = () => JSON.parse(fs.readFileSync(path.join(root, "remotion", "public", slug, "timeline.json"), "utf8"));
let timeline = readTimeline(), all = segmentsOf(project, timeline, quality);

// ---------------------------------------------------------------- which shots
const wantCh = names(args.chapter), wantShots = names(args.only), preview = wantCh.length > 0 || wantShots.length > 0;
const unknown = [...wantCh.filter((c) => !all.some((s) => s.chapter === c)), ...wantShots.filter((id) => !all.some((s) => s.id === id))];
if (unknown.length) {
  console.error(`Not in this film: ${unknown.join(", ")}. Chapters: ${[...new Set(all.map((s) => s.chapter).filter(Boolean))].join(", ") || "none"}; shots are named like ${all[1]?.id ?? all[0].id}.`);
  process.exit(1);
}
const choose = () => (preview ? all.filter((s) => wantCh.includes(s.chapter) || wantShots.includes(s.id)) : all);
let chosen = choose();
if (!preview && !args.draft && !args.list) {
  const flags = ["transition", "chapter-cards", "bgm"].flatMap((k) => (typeof args[k] === "string" ? [`--${k} ${args[k]}`] : [])).join(" ");
  // The 3D first: what has to be redone there changes the cut. Without Blender there is nothing to judge, so --no-3d does not ask.
  if (!args["no-3d"] && !fs.existsSync(path.join(project, "short.json"))) try { requireLooks(project); } catch (e) { if (e.name !== "NotApproved") throw e; console.error(`\n${e.message}`); process.exit(3); }
  try { requireCut(project, { bgm: args.bgm ?? "auto", flags }); } catch (e) { console.error(`\n${e.message}\nOr watch it first: the same command with --draft`); process.exit(3); }
}
// A draft is happy with a draft clip; a finished film wants finished ones.
const need3d = args["no-3d"] ? [] : chosen.filter((s) => s.visual === "scene3d" && !(args.draft ? ["final", "draft"] : ["final"]).includes(timeline.blender?.[s.id] ?? "final")).map((s) => s.id);
if (need3d.length && args.list) console.log(`3D to render in Blender first: ${need3d.join(", ")}`);
else if (need3d.length) {
  console.log(`Rendering ${need3d.length} 3D clip${need3d.length > 1 ? "s" : ""} in Blender first${args.draft ? " (drafts)" : " (2 to 8 minutes each; --no-3d skips this)"}: ${need3d.join(", ")}`);
  const r = spawnSync("node", [path.join(root, "tools/render3d/render.mjs"), "--project", project, "--only", need3d.join(","), ...(args.draft ? ["--draft"] : [])], { cwd: root, stdio: "inherit" });
  // A draft goes on without them. A finished film does not: it would take an hour to find a dark ground where a scene should be.
  if (r.status !== 0 && !args.draft) { console.error("\nThe film was not rendered: a 3D scene is missing (see above). Put it right, or render without it: the same command with --no-3d"); process.exit(1); }
  if (r.status !== 0) console.warn("  Blender did not finish; those shots play what there is (see above)");
  plan(); timeline = readTimeline(); all = segmentsOf(project, timeline, quality); chosen = choose();
}
if (args.fresh) for (const s of chosen) s.cached = false;
const stale = chosen.filter((s) => !s.cached), secs = (list) => list.reduce((n, s) => n + s.frames, 0) / timeline.fps;
console.log(`${chosen.length} shots (${secs(chosen).toFixed(0)} s of film): ${chosen.length - stale.length} kept, ${stale.length} to render (${secs(stale).toFixed(0)} s)${args.draft ? ", draft" : ""}`);
if (args.list) { for (const s of stale) console.log(`  ${s.id.padEnd(9)} ${s.visual.padEnd(14)} ${(s.frames / timeline.fps).toFixed(1)} s`); process.exit(0); }

const tag = [...wantCh, ...wantShots].join("+").slice(0, 60);
const out = path.resolve(args.out ?? (preview ? path.join(root, "out", "preview", slug, `${tag}${args.draft ? ".draft" : ""}.mp4`)
  : path.join(root, "out", `${slug}${args.draft ? ".draft" : ""}.mp4`)));

// ---------------------------------------------------------------- render, join, check
const t0 = Date.now();
const log = startRun(project, "render", { tool: preview ? "preview" : args.draft ? "draft" : "remotion" });
await renderSegments(project, chosen, { quality, onDone: (group, ms, n, of) => {
  console.log(`  ${n}/${of} ${group[0].id}${group.length > 1 ? ` to ${group.at(-1).id}` : ` (${group[0].visual})`}: ${secs(group).toFixed(1)} s of film in ${(ms / 1000).toFixed(1)} s`);
  // A stretch is timed as one; each shot gets its share by length.
  for (const s of group) log.step(s.id, { ms: Math.round(ms * s.frames / timeline.fps / secs(group)), cached: false, data: { quality, seconds: +(s.frames / timeline.fps).toFixed(2) } });
} });
joinSegments(project, timeline, chosen, out);
const took = Date.now() - t0;
console.log(`${preview ? "Preview" : "Rendered"} ${out} in ${took < 90000 ? `${(took / 1000).toFixed(0)} s` : `${(took / 60000).toFixed(1)} min`}`);
// "out" marks a whole, full-size film (the status page follows the latest one); a preview or draft is logged as that.
log.step(preview ? "preview" : "video", { ms: took, [preview || args.draft ? "preview" : "out"]: path.relative(root, out),
  data: { quality, chapters: wantCh, shots: wantShots, rendered: stale.length, kept: chosen.length - stale.length, mb: +(fs.statSync(out).size / 1e6).toFixed(1) } });

if (!preview && !args.draft) {
  if (timeline.chapters.length > 1) fs.writeFileSync(out.replace(/\.mp4$/i, ".chapters.txt"), chapterStamps(timeline.chapters));
  console.log("Checking the finished file (length, loudness, black frames)...");
  for (const c of log.checks(checkRender(project, out))) console.log(`  ${c.ok ? (c.level === "warn" ? "warn" : " ok ") : "FAIL"}  ${c.name}${c.detail ? `: ${c.detail}` : ""}`);
}
if (!preview && !args.draft) rendered(project, out, timeline); // what is in it, so a later fix can say that it is not
// A new file is a file the editor has not seen: Publish is locked again. What can be measured in it is measured now (free).
if (!preview && !args.draft && !fs.existsSync(path.join(project, "short.json")) && filmOf(project) === out) {
  console.log("Measuring it (flashes, stray sounds)...");
  try { const { findings } = await scan(project, "film", out); for (const x of findings) console.log(`  ${x.level === "must" ? "FAIL" : "look"}  ${x.shot ?? "film"}: ${x.text}`); } catch (e) { console.warn(`  It could not be measured: ${e.message}`); }
  saveLock(project);
  if (fs.existsSync(path.join(project, "upload.json"))) try { nameForUpload(project); } catch (e) { console.warn(`  It could not be given its title as a name: ${e.message}`); } // else the folder for the upload keeps the film from before
}
for (const q of ["final", "draft"]) pruneSegments(project, q, q === quality ? all : []);
