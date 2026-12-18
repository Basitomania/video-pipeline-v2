#!/usr/bin/env node
// Your own changes to a film's plan, and the ones that did not fit the last new plan.
//
//   node tools/overrides.mjs --project projects/<p>             list them
//   node tools/overrides.mjs --project projects/<p> --drop 2    forget number 2 of the ones that did not fit
//
// Make changes in the Studio, or in scenes.json and lines.json: they are found there, kept in overrides.json, and put back
// after every new plan (tools/lib/overrides.mjs says how).
import fs from "node:fs";
import path from "node:path";
import { capture, describe, dropUnplaced, ensurePlan } from "./lib/overrides.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
if (!opt("--project")) { console.error("usage: overrides.mjs --project projects/<p> [--drop <number>]"); process.exit(1); }
const project = path.resolve(opt("--project"));
if (!fs.existsSync(path.join(project, "scenes.json"))) { console.error(`No scenes.json in ${opt("--project")}: nothing is planned yet`); process.exit(1); }
if (argv.includes("--drop")) {
  const gone = dropUnplaced(project, Number(opt("--drop")));
  if (!gone) { console.error(`There is no number ${opt("--drop")} in the list of changes that did not fit`); process.exit(1); }
  console.log(`Forgotten: ${describe(gone)}`);
}
ensurePlan(project);
const e = capture(project), mine = [...e.scenes, ...e.lines];
console.log(mine.length ? `${mine.length} of your changes are in the film, and go back on after a new plan:` : "The film is as planned: no changes of yours.");
for (const x of mine) console.log(`  ${describe(x)}`);
if (e.unplaced.length) {
  console.log(`\n${e.unplaced.length} did not fit the last plan and are not in the film:`);
  e.unplaced.forEach((x, i) => console.log(`  ${i + 1}. ${describe(x)}\n     ${x.why}`));
  console.log("They are tried again on the next plan. Make the change again by hand, or forget one with --drop <number>.");
}
