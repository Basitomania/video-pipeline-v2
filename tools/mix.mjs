#!/usr/bin/env node
// See or set a video's visual mix: what share of screen time goes to 3D, photos, maps, documents and so on.
//
//   node tools/mix.mjs --project projects/<p>                                 target and what the video has now
//   node tools/mix.mjs --project projects/<p> --set corvid                    a preset (corvid, balanced, documents)
//   node tools/mix.mjs --project projects/<p> --set "3d=30, photos=20"        your own; the rest fills in around it
//   node tools/mix.mjs --project projects/<p> --set "corvid, quotes=5"        a preset with changes
//   node tools/mix.mjs --default --set "3d=30"                                for every project without its own
//   node tools/mix.mjs --project projects/<p> --clear                         back to the default (or to none)
//
// Kinds: 3d, photos, maps, documents, data, footage, quotes. Setting a mix changes no pictures by itself:
// the script agent plans towards it, for a new video or when its picture stages run again (the command is printed).
import fs from "node:fs";
import path from "node:path";
import { KINDS, PRESETS, parseMix, saveMix, loadMix, mixFile, mixTable, fromTimeline, fromScenes } from "./lib/mix.mjs";
import { ROOT } from "./lib/checks.mjs";
import { cover, coverLine } from "./lib/coverage.mjs";
import { targetOf } from "./lib/target.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const project = opt("--project") ? path.resolve(opt("--project")) : null, isDefault = argv.includes("--default");
if (!project && !isDefault) {
  console.error(`usage: mix.mjs --project projects/<p> [--set "3d=30, photos=20" | --set corvid | --clear]\n       mix.mjs --default --set ...\nkinds: ${Object.keys(KINDS).join(", ")}\npresets: ${Object.entries(PRESETS).map(([n, s]) => `${n} (${Object.entries(s).map(([k, v]) => `${k} ${v}`).join(", ")})`).join("\n         ")}`);
  process.exit(1);
}
if (project && !fs.existsSync(project)) { console.error(`No such project: ${project}`); process.exit(1); }
const where = isDefault ? null : project;
try {
  if (argv.includes("--set")) { saveMix(where, parseMix(opt("--set") ?? "")); console.log(`Saved ${path.relative(ROOT, mixFile(where))}`); }
  if (argv.includes("--clear")) { fs.rmSync(mixFile(where), { force: true }); console.log(`Removed ${path.relative(ROOT, mixFile(where))}`); }

  const set = loadMix(project ?? ROOT), target = set && project ? { ...set, shares: targetOf(project, set) } : set, J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
  let now = null, source = "";
  if (project) {
    const tl = path.join(ROOT, "remotion", "public", path.basename(project), "timeline.json"), sc = path.join(project, "scenes.json"), ln = path.join(project, "lines.json");
    if (fs.existsSync(tl)) { now = fromTimeline(J(tl)); source = "measured on the current cut"; }
    else if (fs.existsSync(sc) && fs.existsSync(ln)) { const as = path.join(project, "assets", "assets.json"); now = fromScenes(J(sc).scenes, J(ln), fs.existsSync(as) ? J(as) : {}); source = "estimated from the script"; }
  }
  console.log(`\n${project ? path.basename(project) : "Default for every project"}: ${target ? `target ${target.preset ?? "custom"}${target.from === "default" && project ? " (the default)" : ""}` : "no target set; pictures are chosen by the narration alone"}${source ? `; now ${source}` : ""}\n`);
  console.log(`  ${"".padEnd(29)}${"target".padStart(7)}${"now".padStart(7)}`);
  console.log(mixTable(target, now));
  if (project && target && now) {
    const rel = path.relative(ROOT, project), topic = fs.existsSync(path.join(project, "run.json")) ? J(path.join(project, "run.json")) : {};
    const cmd = (from) => `node tools/script-agent/run.mjs --topic ${JSON.stringify(topic.topic ?? "...")} --minutes ${topic.minutes ?? 35} --out ${rel} --from ${from}`;
    console.log(`\nTo re-plan the pictures towards it (paid; your own changes go back on top):\n  all pictures:               ${cmd("scenes")}\n  only 3D and film:           ${cmd("board")}\n  one more try at the target: ${cmd("target")}`);
    if (target.shares["3d"] - now.shares["3d"] > 5) console.log(`\n${coverLine(cover(target.shares["3d"], now.seconds), now.seconds / 60)}\nA set is used only where it fits the moment, so the story decides how much of that it can take.`);
  }
} catch (e) { console.error(e.message); process.exit(1); }
