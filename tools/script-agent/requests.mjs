#!/usr/bin/env node
// What each step would ask Claude today, word for word. Nothing is sent and nothing is paid: every step is started on a throwaway
// copy of the film's words, writes its first request down and stops there. For films made before requests were kept, and to see
// what a change to a prompt does before paying for it.
//
//   node tools/script-agent/requests.mjs --project projects/<p>
//
// The result is in projects/<p>/runs/requests/_now/, shown on the Studio's Script agent and Editor pages as "rebuilt". It is made
// from the film's files as they are now, so it is not exactly what was asked when the film was made. A step that asks several
// things in turn (check, then check the rewrites) shows its first; what comes after depends on the answer.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { IDEAS } from "../lib/ideas.mjs";
import { execFile } from "node:child_process";
import { behind, fileOf } from "../lib/editor.mjs";
import { NOW, requestsOf } from "../lib/requests.mjs";

const argv = process.argv.slice(2), i = argv.indexOf("--project"), project = i >= 0 && argv[i + 1] ? path.resolve(argv[i + 1]) : null, here = path.dirname(new URL(import.meta.url).pathname);
if (!project || !fs.existsSync(project)) { console.error("usage: requests.mjs --project projects/<p>"); process.exit(1); }
const P = (...a) => path.join(project, ...a), slug = path.basename(project), root = P("runs", "requests"), next = path.join(root, `.${NOW}`), tmp = fs.mkdtempSync(path.join(os.tmpdir(), "requests-")), run = fs.existsSync(P("run.json")) ? JSON.parse(fs.readFileSync(P("run.json"), "utf8")) : null;
process.on("exit", () => fs.rmSync(tmp, { recursive: true, force: true }));
fs.rmSync(next, { recursive: true, force: true }); fs.mkdirSync(next, { recursive: true });
const start = (file, args) => new Promise((done) => execFile("node", [path.join(here, file), ...args], { env: { ...process.env, SHOW_REQUESTS: next }, timeout: 180000, maxBuffer: 1 << 26 }, (e, out, err) => done(`${out}${err}`)));
// Only the words: no pictures, sound or film, nothing set aside earlier.
const words = (f) => { const b = path.basename(f); return f === project || (!/\.before|^\.|^(runs|cache|shorts|music|notes)$/.test(b) && (fs.statSync(f).isDirectory() || /\.(json|jsonl|md|txt)$/.test(b))); };

// A step can be started once the step before it has left its result.
const NEEDS = { research: [], facts: ["research.md"], outline: ["facts.base.json"], gaps: ["outline.base.json"], write: ["outline.json", "facts.json"], check: ["chapters"], revise: ["chapters"], polish: ["chapters"], story: ["chapters"], film: ["lines.json"], scenes: ["chapters"], continuity: ["scenes.json"], board: ["scenes.json"], target: ["scenes.json"], onscreen: ["scenes.json"], package: ["scenes.json"] };
const jobs = run ? Object.entries(NEEDS).filter(([, l]) => l.every((f) => fs.existsSync(P(f)))).map(([step]) => async () => {
  const copy = path.join(tmp, step, slug); fs.cpSync(project, copy, { recursive: true, filter: words }); const lists = path.join(IDEAS, "cache", "rising.json"), beside = path.join(path.dirname(project), lists); if (fs.existsSync(beside)) fs.cpSync(beside, path.join(tmp, step, lists)); // what people search for stands beside the film
  const C = (...a) => path.join(copy, ...a); let from = ["--from", step];
  if (step === "scenes") { // asked for by name, it would look for film first: here that has been done, and only the shots are missing
    if (!fs.existsSync(C("archive-film.json"))) fs.writeFileSync(C("archive-film.json"), JSON.stringify({ films: [], left_out: [], none: [], subjects: [], skipped: "" }));
    for (const c of fs.readdirSync(C("chapters"))) for (const f of ["scenes.json", "scenes.first.json"]) fs.rmSync(C("chapters", c, f), { force: true }); from = [];
  }
  return [step, await start("run.mjs", ["--topic", run.topic, ...(run.angle ? ["--angle", run.angle] : []), "--minutes", String(run.minutes), "--out", copy, ...from, "--jobs", "99"])];
}) : [];
// The editor looks at the finished file, so it reads the film itself; it writes nothing while it only shows.
for (const what of ["film"]) { const f = fileOf(project, what); if (f && !behind(project, what, f)) jobs.push(async () => ["editor", await start("editor.mjs", ["--project", project, "--what", what])]); }
if (!jobs.length) { console.error("There is nothing to rebuild from yet: the script agent has not run for this film"); process.exit(1); }
const count = jobs.length; let done = 0; const log = {};
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) { const [step, out] = await jobs.shift()(); log[step] = out; console.log(`  ${++done}/${count} ${step}`); } }));
fs.rmSync(path.join(root, NOW), { recursive: true, force: true }); fs.renameSync(next, path.join(root, NOW));
const { now } = requestsOf(project), got = new Set(now.map((r) => r.stage.split("-")[0]));
console.log(`${now.length} requests rebuilt, nothing sent: ${now.map((r) => r.stage).join(", ")}`);
for (const [step, out] of Object.entries(log)) if (/Error|error:/.test(out) && !got.has(step)) console.log(`  ${step}: ${out.split("\n").find((l) => /Error|error:/.test(l))?.trim().slice(0, 200)}`);
