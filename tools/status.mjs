#!/usr/bin/env node
// The status page: one overview of a project's pipeline, from the event log (projects/<p>/runs/events.jsonl,
// written by every step through tools/lib/runlog.mjs), the project's files and the checks in tools/lib/checks.mjs.
//
//   node tools/status.mjs --project projects/<p> [--open] [--recheck]
//
// Writes projects/<p>/runs/status.html:
//   - the five stages (script, assets, voice, plan, render): done, stale, failed or not run, with time and cost
//   - every scene: a frame from the latest render, its planned and final visual, its picture and credit, its line,
//     and any warning, fallback or approval for it
//   - every chapter: how many of its shots are rendered (finished and draft), and the command to watch it
//   - the visual mix: target and actual share of screen time (tools/mix.mjs)
//   - the upload package (tools/package.mjs): thumbnails and titles, and whether it still matches the film
//   - the Shorts (tools/shorts.mjs): voice, length and video of each
//   - what needs you: failed checks, picks waiting for a download, 3D shots drawn live, continuity notes
//   - run history and total spend
// With --json it writes runs/state.json instead, the same facts as data, for the Studio app (studio/).
// Fast checks run every time; the check of the finished video (about 15 s) is cached until the file changes
// (--recheck runs it again).
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { readEvents, rowsOf, runsOf } from "./lib/runlog.mjs";
import { checkScript, checkAssets, checkVoice, checkPlan, checkRender, measureFilm, ROOT } from "./lib/checks.mjs";
import { costOf } from "./script-agent/price.mjs";
import { segmentsOf } from "./assemble/segments.mjs";
import { state as approvalState } from "./lib/approvals.mjs";
import { loadStory, saySo } from "./lib/story.mjs";
import { continuityNotes } from "./lib/agent.mjs";
import { filmOf } from "./lib/editor.mjs";
import { onStreets, streetShots } from "./maps/city.mjs";
import { KINDS, loadMix, fromTimeline, fromScenes } from "./lib/mix.mjs";
import { targetOf } from "./lib/target.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
if (!opt("--project")) { console.error("usage: status.mjs --project projects/<p> [--open] [--recheck]"); process.exit(1); }
const project = path.resolve(opt("--project")), slug = path.basename(project);
const runsDir = path.join(project, "runs"); fs.mkdirSync(runsDir, { recursive: true });
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const P = (...a) => path.join(project, ...a);
const exists = (f) => fs.existsSync(f);
const mtime = (f) => (exists(f) ? fs.statSync(f).mtimeMs : 0);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const dur = (ms) => (ms == null ? "" : ms < 1000 ? `${ms} ms` : ms < 90000 ? `${(ms / 1000).toFixed(1)} s` : ms < 5400000 ? `${(ms / 60000).toFixed(1)} min` : `${(ms / 3600000).toFixed(1)} h`);
const ago = (t) => { const m = (Date.now() - new Date(t).getTime()) / 60000; return m < 1 ? "just now" : m < 60 ? `${Math.round(m)} min ago` : m < 2880 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };
const usd = (n) => (n ? `$${n.toFixed(2)}` : "$0");

// ---------------------------------------------------------------- the log, by run
const events = readEvents(project), runList = runsOf(events);
const latest = (pred) => runList.filter(pred).at(-1);

// ---------------------------------------------------------------- files
const scenes = exists(P("scenes.json")) ? J(P("scenes.json")).scenes : [];
const lines = exists(P("lines.json")) ? J(P("lines.json")) : [];
const lineById = new Map(lines.map((l) => [l.id, l]));
const assets = exists(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {};
const tlFile = path.join(ROOT, "remotion", "public", slug, "timeline.json");
const tl = exists(tlFile) ? J(tlFile) : null;
const captions = exists(P("audio", "captions.json")) ? J(P("audio", "captions.json")) : null;

// The latest render: the last one the render step logged, else the newest out/*<slug>*.mp4.
const outDir = path.join(ROOT, "out");
const video = filmOf(project);

// ---------------------------------------------------------------- checks
const renderCache = path.join(runsDir, "render-check.json");
let renderChecks = [];
if (video) {
  const key = `${path.basename(video)}@${mtime(video)}`; // not the plan: an edit does not change a finished file
  const cached = exists(renderCache) ? J(renderCache) : null;
  if (cached?.key === key && !argv.includes("--recheck")) renderChecks = checkRender(project, video, cached.measured);
  else { console.log(`Checking ${path.relative(ROOT, video)} (length, loudness, black frames)...`); const measured = measureFilm(video); renderChecks = checkRender(project, video, measured); fs.writeFileSync(renderCache, JSON.stringify({ key, measured })); }
}
const checks = { script: checkScript(project), assets: checkAssets(project), voice: checkVoice(project), plan: tl ? checkPlan(project) : [], render: renderChecks };

// ---------------------------------------------------------------- the five stages
const STAGES = [
  { id: "script", name: "Script", out: P("scenes.json"), how: "node tools/script-agent/run.mjs --topic … --out projects/" + slug },
  { id: "assets", name: "Assets", out: P("assets", "assets.json"), how: `node tools/assets/search.mjs --project projects/${slug}` },
  { id: "voice", name: "Voice", out: P("audio", "voice.wav"), how: `node tools/voice/run.mjs --project projects/${slug} --voice <id>` },
  { id: "plan", name: "Plan", out: tlFile, how: `node tools/assemble/plan.mjs --project projects/${slug} --remotion` },
  { id: "render", name: "Render", out: video, how: `node tools/assemble/remotion.mjs --project projects/${slug}` },
];
const planInputs = [P("scenes.json"), P("assets", "assets.json"), P("audio", "captions.json"), P("assets", "render3d", "render3d.json"),
  ...(exists(P("music")) ? fs.readdirSync(P("music")).map((f) => P("music", f)) : [])];
const staleWhy = {
  script: () => null,
  assets: () => { const c = checks.assets.find((c) => c.name === "Every photo scene has a picture"); return c?.level === "warn" ? c.detail : null; },
  voice: () => checks.voice.find((c) => c.name === "Audio matches the current script" && !c.ok)?.detail ?? null,
  // An unchanged timeline keeps its old date (plan.mjs), so the last good plan run counts too.
  plan: () => { const at = Math.max(mtime(tlFile), ...runList.filter((r) => r.tool === "plan" && r.status === "ok").map((r) => new Date(r.t).getTime()));
    const newer = planInputs.filter((f) => mtime(f) > at); return newer.length ? `changed since: ${newer.map((f) => path.relative(project, f)).join(", ")}` : null; },
  render: () => (video && mtime(tlFile) > mtime(video) ? "the timeline changed after this render" : null),
};
// Script spend before the event log existed comes from the script agent's own ledger (run.json).
const ledgerCost = exists(P("run.json")) ? (J(P("run.json")).ledger ?? []).reduce((a, r) => a + costOf(r), 0) : 0;
// Side tools log under the stage they feed (Blender under plan; film, posts and city maps under assets), but each
// gets its own card so its time, cost and failures are not hidden inside that stage. The five main cards only
// look at the main tools' runs.
const SIDE = [
  { id: "render3d", name: "Blender 3D", parent: "Plan", tools: ["render3d", "render3d-draft"], how: `node tools/render3d/render.mjs --project projects/${slug}`,
    needed: () => (tl?.clips ?? []).filter((c) => c.visual === "scene3d").length, files: () => [P("assets", "render3d", "render3d.json")] },
  { id: "footage", name: "Archive film", parent: "Assets", tools: ["footage", "footage-download"], how: `node tools/assets/footage.mjs --project projects/${slug}`,
    needed: () => (exists(P("assets", "footage.json")) ? Object.keys(J(P("assets", "footage.json"))).length : 0),
    files: () => (exists(P("assets", "footage")) ? fs.readdirSync(P("assets", "footage")).filter((f) => /^[^.]+\.mp4$/.test(f)).map((f) => P("assets", "footage", f)) : []) },
  { id: "social", name: "Social posts", parent: "Assets", tools: ["social"], how: `node tools/assets/social.mjs --project projects/${slug} --capture`,
    needed: () => scenes.filter((s) => s.post_url).length,
    files: () => (exists(P("assets")) ? fs.readdirSync(P("assets")).filter((f) => f.endsWith(".post.png")).map((f) => P("assets", f)) : []) },
  { id: "city", name: "City maps", parent: "Assets", tools: ["city"], how: `node tools/maps/city.mjs --project projects/${slug}`,
    needed: () => (tl?.clips ?? []).filter(onStreets).length || streetShots(scenes, project).length,
    files: () => ((tl?.clips ?? []).some(onStreets) ? [tlFile] : []) },
  { id: "news", name: "News check", parent: "Script", tools: ["news"], how: `node tools/script-agent/news.mjs --project projects/${slug}`, needed: () => 0, files: () => [] },
  { id: "film-again", name: "Film search again", parent: "Script", tools: ["film-again"], how: `node tools/script-agent/run.mjs --topic … --out projects/${slug} --film-again`, needed: () => 0, files: () => [] },
  { id: "editor", name: "Editor's check", parent: "Render", tools: ["editor"], how: `node tools/script-agent/editor.mjs --project projects/${slug}`, needed: () => 0, files: () => [] },
];
const sideTool = new Set(SIDE.flatMap((x) => x.tools));
const isMain = (r) => !sideTool.has(r.tool) && !["preview", "draft", "package", "social-list"].includes(r.tool); // a preview says nothing about the film itself
const spentBy = (stage) => runList.filter((r) => r.stage === stage && isMain(r)).reduce((a, r) => a + r.cost, 0);
const stageInfo = STAGES.map((s) => {
  const last = latest((r) => r.stage === s.id && isMain(r) && r.end);
  const c = checks[s.id], fails = c.filter((x) => x.level === "fail").length, warns = c.filter((x) => x.level === "warn").length;
  const has = s.out && exists(s.out), stale = has ? staleWhy[s.id]() : null;
  let state = !has ? "not run" : last?.status === "failed" ? "failed" : fails ? "check failed" : stale ? "stale" : "done";
  let spent = spentBy(s.id);
  if (s.id === "script" && !runList.some((r) => r.stage === "script" && r.cost)) spent += ledgerCost;
  if (s.id === "voice" && !runList.some((r) => r.stage === "voice") && captions?.engine === "elevenlabs")
    spent = null; // recorded before the log: cost unknown
  return { ...s, last, fails, warns, stale, state, spent, when: last?.t ?? (has ? new Date(mtime(s.out)).toISOString() : null), logged: !!last };
});
const sideInfo = SIDE.map((x) => {
  const mine = runList.filter((r) => x.tools.includes(r.tool)), last = mine.filter((r) => r.end).at(-1);
  const steps = (last?.events ?? []).filter((e) => e.type === "step");
  const count = (f) => steps.filter(f).length;
  const needed = x.needed(), files = x.files().filter(exists);
  // Outputs on disk but no logged run: it ran before the log existed.
  const state = !mine.length ? (files.length ? "before log" : needed ? "not run" : "unused") : last?.status === "failed" || !last ? "failed" : "done";
  const filesAt = files.length ? new Date(Math.max(...files.map(mtime))).toISOString() : null;
  return { ...x, last, needed, state, filesAt, spent: mine.reduce((a, r) => a + r.cost, 0), runs: mine.length,
    made: count((e) => e.status === "ok" && !e.cached), cached: count((e) => e.cached), failedSteps: count((e) => e.status === "failed"),
    warns: last?.end?.warnings ?? 0 };
}).filter((x) => x.state !== "unused");
const totalSpent = stageInfo.reduce((a, s) => a + (s.spent ?? 0), 0) + sideInfo.reduce((a, x) => a + x.spent, 0);
// What the total covers: the log only exists from its first event; before that only the script agent kept a record.
const logStart = runList[0]?.t ?? null;
const ledgerUsed = ledgerCost > 0 && !runList.some((r) => r.stage === "script" && r.cost);
const loggedSpent = runList.reduce((a, r) => a + r.cost, 0);
const notCounted = [...(stageInfo.some((s) => s.spent === null) ? ["voice from before the log"] : [])];
const day = (t) => new Date(t).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

// ---------------------------------------------------------------- per scene
// Warnings and steps come from the latest run of each tool, so a fixed problem disappears after a re-run.
const latestByTool = new Map(); for (const r of runList) latestByTool.set(r.tool, r);
const perScene = new Map();
// A change of yours that found no place names the shot it was made on, by its old number: that is another shot now. It is told
// on Corrections (checks.script), where you can say it is dealt with, and never on a shot.
const homeless = (msg) => /^your change did not fit the new plan/i.test(msg ?? "");
const note = (id, n) => { if (!id) return; if (!perScene.has(id)) perScene.set(id, []); perScene.get(id).push(n); };
for (const r of latestByTool.values()) for (const e of r.events) {
  if ((e.type === "warn" || e.type === "error") && !homeless(e.msg)) note(e.step, { level: e.type === "error" ? "fail" : "warn", text: e.msg, tool: r.tool });
  if (e.type === "step" && e.status === "fallback") note(e.step, { level: "warn", text: `planned ${e.data.planned}, shown as ${e.data.visual}`, tool: r.tool });
  if (e.type === "step" && r.tool === "render3d" && e.status === "failed") note(e.step, { level: "warn", text: `Blender did not finish it: ${e.msg}`, tool: r.tool });
  else if (e.type === "step" && r.tool === "render3d") note(e.step, { level: "info", text: e.cached ? "Blender clip (cached)" : `Blender render ${dur(e.ms)} (${e.data?.s_per_frame} s/frame)`, tool: r.tool });
}
for (const e of events.filter((e) => e.type === "approval")) note(e.step, { level: "info", text: `downloaded ${e.file} (${e.mb} MB, ${e.licence}) ${ago(e.t)}`, tool: e.tool });
for (const [stage, list] of Object.entries(checks)) for (const c of list) if (c.step && c.level !== "ok") note(c.step, { level: c.level, text: `${c.name}: ${c.detail}`, tool: `${stage} check`, ...(c.path ? { path: c.path, item: c.item, says: c.detail } : {}) });

// A frame from the middle of each shot in the latest render (cached per render).
const thumbs = {};
if (video && tl) {
  const key = String(Math.round(mtime(video))), tdir = path.join(runsDir, "thumbs", `${key}-480`);
  if (!exists(tdir)) {
    fs.rmSync(path.join(runsDir, "thumbs"), { recursive: true, force: true }); fs.mkdirSync(tdir, { recursive: true });
    console.log(`Grabbing ${tl.clips.length} frames from ${path.basename(video)}...`);
  }
  for (const c of tl.clips) {
    const f = path.join(tdir, `${c.id}.jpg`);
    if (!exists(f)) spawnSync("ffmpeg", ["-v", "error", "-y", "-ss", ((c.from + c.frames / 2) / tl.fps).toFixed(2), "-i", video, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "5", f]);
    if (exists(f)) thumbs[c.id] = path.relative(runsDir, f);
  }
}
const clipById = new Map((tl?.clips ?? []).map((c) => [c.id, c]));
const sceneRows = scenes.map((s) => {
  const c = clipById.get(s.id), a = assets[s.id] ?? {}, line = lineById.get(s.line_id);
  const source = c?.footage?.file ? `film: ${a.video ?? c.footage.file}` : c?.scene3d?.clip ? `Blender: render3d/${s.id}.mp4` : c?.scene3d ? "3D drawn live"
    : c?.images?.length ? c.images.map((i) => i.file).join(", ") : c?.city ? "OpenStreetMap city" : c?.map ? (c.map.terrain ? "3D terrain map" : "flat map")
    : c?.board ? "evidence board" : c?.backdrop ? `card over ${c.backdrop.file}` : ["data_card", "quote_card", "timeline", "title_card"].includes(c?.visual ?? s.visual) ? "card" : "—";
  const notes = perScene.get(s.id) ?? [];
  const level = !c ? "fail" : notes.some((n) => n.level === "fail") ? "fail" : notes.some((n) => n.level === "warn") ? "warn" : "ok";
  return { s, c, a, line, source, notes, level };
});

// ---------------------------------------------------------------- what needs you
// `step`: the next bit of work, which the Overview leads to. The rest is something to put right (tools/lib/notes.mjs gathers it);
// `done`: only you can say it is dealt with, so the Studio lets you tick it off; `act`: what answers it.
// `say`: the same without commands, for what the Studio's list of steps (tools/lib/next.mjs) has no step for.
const todo = [];
for (const [stage, list] of Object.entries(checks)) for (const c of list) if (c.level === "fail") todo.push({ level: "fail", text: `${stage}: ${c.step ? c.step + " " : ""}${c.name}: ${c.detail}`, ...(c.step ? { scene: c.step } : c.line ? { line: c.line } : stage !== "script" || /^missing/.test(c.detail) ? { step: true, ...(/missing/.test(c.detail) ? {} : { say: `${c.name}: ${c.detail}` }) } : {}), ...(c.path ? { path: c.path, item: c.item, says: c.detail } : {}) });
for (const c of checks.assets) if (c.level === "warn" && ["Evidence is on its real page", "Every picture is a new one", "Recent events are shown on real film", "What is marked is what is said"].includes(c.name)) todo.push({ level: "warn", done: true, scene: c.step, text: `${c.step}: ${c.detail}` });
for (const c of checks.script) if (c.level === "warn" && ["What is on screen was fact-checked", "Your changes fit the plan", "Keeps people watching", "The first shot holds people", "Not too much to read", "Every line was fact-checked as it reads now", "Every line was held against its source", "Every quotation is on its page"].includes(c.name)) todo.push({ level: "warn", done: true, ...(c.step ? { scene: c.step } : {}), ...(c.name === "What is on screen was fact-checked" ? { act: "check-screen" } : /^Every line was/.test(c.name) ? { act: "check-lines" } : {}), text: `${c.name === "Your changes fit the plan" ? "A change of yours did not fit the new plan: " : ""}${c.detail}` });
for (const [what, name] of [["script", "The script"], ["cut", "The cut"]]) if (approvalState(project, what) === "changed") todo.push({ level: "info", step: true, text: `${name} changed since you approved it: node tools/approve.mjs ${what} --project projects/${slug}` });
if (exists(P("assets", "plan.json"))) {
  const plan = J(P("assets", "plan.json")), cand = exists(P("assets", "candidates.json")) ? J(P("assets", "candidates.json")) : {};
  const waiting = Object.entries(plan).filter(([id, p]) => p.pick != null && cand[id]?.found?.[p.pick] && !(assets[id]?.images ?? []).length && !assets[id]?.video); // film took its place
  if (waiting.length) todo.push({ level: "warn", step: true, text: `${waiting.length} picked pictures not downloaded yet (${waiting.map(([id]) => id).join(", ")}): review assets/review.html, then search.mjs --download` });
}
if (exists(P("assets", "footage.json"))) {
  const waiting = Object.entries(J(P("assets", "footage.json"))).filter(([id, e]) => e.pick != null && !exists(P("assets", "footage", `${id}.mp4`)));
  if (waiting.length) todo.push({ level: "warn", step: true, text: `${waiting.length} film picks not downloaded yet (${waiting.map(([id]) => id).join(", ")}): footage.mjs --download after approval` });
}
const live3d = (tl?.clips ?? []).filter((c) => c.visual === "scene3d" && (tl.blender?.[c.id] ?? (c.scene3d?.clip ? "final" : "live")) !== "final");
if (live3d.length) todo.push({ level: "warn", step: true, text: `${live3d.length} 3D shots without a finished Blender clip (${live3d.map((c) => `${c.id}: ${tl.blender?.[c.id] ?? "live"}`).join(", ")}): node tools/render3d/render.mjs --project projects/${slug}` });
const SIDE_ACT = { render3d: "three", footage: "find-film", social: "get-posts" };
for (const x of sideInfo) {
  const again = SIDE_ACT[x.id] ? { act: SIDE_ACT[x.id] } : {}, why = x.last?.events.find((e) => e.type === "error")?.msg.split("\n")[0].slice(0, 160);
  if (x.state === "failed") todo.push({ level: "fail", step: true, ...again, say: `${x.name}: the last run did not finish${why ? `. ${why}` : ""}`, text: `${x.name} failed on its last run${x.last?.events.find((e) => e.type === "error") ? `: ${x.last.events.find((e) => e.type === "error").msg.split("\n")[0].slice(0, 160)}` : ""}. Re-run: ${x.how}` });
  else if (x.failedSteps) todo.push({ level: "fail", step: true, ...again, say: `${x.name}: ${x.failedSteps} ${x.failedSteps === 1 ? "shot" : "shots"} failed on the last run`, text: `${x.name}: ${x.failedSteps} scene(s) failed on the last run. Re-run: ${x.how}` });
}
for (const s of stageInfo) if (s.state === "stale") todo.push({ level: "warn", step: true, text: `${s.name} is stale: ${s.stale}. Re-run: ${s.how}` });
const story = loadStory(project);
for (const g of story?.gaps ?? []) todo.push({ level: "warn", done: true, text: saySo(g) });
if (exists(P("continuity.json"))) {
  for (const n of continuityNotes(J(P("continuity.json")))) todo.push({ ...n, done: true });
}
const rewritten = exists(P("script.md")) ? (fs.readFileSync(P("script.md"), "utf8").match(/^> (?!Later note)/gm) ?? []).length : 0;
if (rewritten) todo.push({ level: "info", done: true, read: true, text: `${rewritten} fact-checker notes in script.md to read before recording` });

// ---------------------------------------------------------------- chapters and the visual mix
const kept = tl ? { final: segmentsOf(project, tl, "final"), draft: segmentsOf(project, tl, "draft") } : null;
const chapterRows = (tl?.chapters ?? []).map((ch) => {
  const mine = kept.final.filter((s) => s.chapter === ch.id), ids = new Set(mine.map((s) => s.id));
  const rows = sceneRows.filter((r) => ids.has(r.s.id)), preview = path.join(outDir, "preview", slug, `${ch.id}.draft.mp4`);
  return { ...ch, seconds: mine.reduce((n, s) => n + s.frames, 0) / tl.fps, shots: mine.length, final: mine.filter((s) => s.cached).length,
    draft: kept.draft.filter((s) => s.chapter === ch.id && s.cached).length, look: rows.filter((r) => r.level !== "ok").map((r) => r.s.id),
    unfinished3d: mine.filter((s) => (tl.blender?.[s.id] ?? "final") !== "final").map((s) => s.id), preview: exists(preview) ? path.relative(runsDir, preview) : null };
});
let mix = null, mixError = "";
try { mix = loadMix(project); if (mix) mix = { ...mix, shares: targetOf(project, mix) }; } catch (e) { mixError = e.message; todo.push({ level: "fail", text: `Visual mix: ${e.message}` }); }
const mixNow = tl ? fromTimeline(tl) : scenes.length ? fromScenes(scenes, lines, assets) : null;

// ---------------------------------------------------------------- posts to approve, and the upload package
const postsWaiting = scenes.filter((s) => s.post_url && assets[s.id]?.post !== s.post_url);
if (postsWaiting.length) todo.push({ level: "warn", step: true, text: `${postsWaiting.length} social post${postsWaiting.length > 1 ? "s" : ""} to approve (${postsWaiting.map((s) => s.id).join(", ")}): see them with node tools/assets/social.mjs --project projects/${slug}, then add --capture` });
const packFile = P("upload.json"), packDir = path.join(outDir, "package", slug), packPage = path.join(packDir, "index.html");
const pack = exists(packFile) ? J(packFile) : null, packStale = exists(packPage) && mtime(packPage) < Math.max(mtime(tlFile), mtime(packFile));
if (video && pack && !exists(packPage)) todo.push({ level: "info", step: true, text: `The upload package is written but not built: node tools/package.mjs --project projects/${slug}` });
if (packStale) todo.push({ level: "warn", step: true, text: `The upload package is older than the cut or its words, so chapters and subtitles may be off: node tools/package.mjs --project projects/${slug}` });

// ---------------------------------------------------------------- Shorts (tools/shorts.mjs)
const shortsFile = P("shorts.json"), shortsDir = path.join(packDir, "shorts"), shortsPage = path.join(shortsDir, "index.html");
const shorts = (exists(shortsFile) ? J(shortsFile).shorts : []).map((s) => {
  const cf = P("shorts", `${slug}-${s.id}`, "audio", "captions.json"), cap = exists(cf) ? J(cf) : null, file = path.join(shortsDir, `${s.id}.mp4`);
  const said = cap && cap.lines.length === s.lines.length && s.lines.every((l, i) => cap.lines[i].text.trim() === l.text.replace(/\s+/g, " ").trim());
  return { ...s, voice: !cap ? "none" : !said ? "old" : cap.engine === "mock-say" ? "test" : "real", seconds: cap?.duration, file: exists(file) ? file : null, stale: exists(file) && cap && mtime(file) < mtime(cf) };
});
const unvoiced = shorts.filter((s) => s.voice !== "real");
if (unvoiced.length) todo.push({ level: "info", step: true, text: `${unvoiced.map((s) => s.id).join(", ")}: no real voice yet. Cost and lengths: node tools/shorts.mjs --project projects/${slug} --list` });

// ---------------------------------------------------------------- the same, as data
if (argv.includes("--json")) {
  const pick = (o, keys) => Object.fromEntries(keys.map((k) => [k, o[k]])), last = (r) => (r ? { t: r.t, ms: r.ms, status: r.status, error: r.events.find((e) => e.type === "error")?.msg ?? null } : null);
  // Why a stage's own tool did not finish, for as long as it has not been run again. Other tools log under the same stage, and say nothing
  // about it. A script that was recorded or rendered since is not waiting for anything.
  const OWN = { script: ["script-agent"], assets: ["search", "search-download"], voice: ["voice"], plan: ["plan"], render: ["remotion"] };
  const broke = (id) => { const r = latest((r) => OWN[id].includes(r.tool) && r.end); return r?.status !== "failed" || (id === "script" && runList.some((x) => ["voice", "remotion"].includes(x.tool) && x.status === "ok" && x.t > r.t)) ? null : { t: r.t, error: last(r).error }; };
  const state = {
    slug, at: new Date().toISOString(), todo, checks,
    stages: stageInfo.map((s) => ({ ...pick(s, ["id", "name", "state", "stale", "when", "fails", "warns", "spent", "logged"]), last: last(s.last), broke: broke(s.id) })),
    side: sideInfo.map((x) => ({ ...pick(x, ["id", "name", "parent", "state", "needed", "spent", "made", "failedSteps"]), last: last(x.last) })),
    voice: captions ? (captions.engine === "elevenlabs" ? "real" : "test") : null,
    spent: { total: totalSpent, since: logStart, notCounted },
    film: tl ? { seconds: tl.durationInFrames / tl.fps, fps: tl.fps, frames: tl.durationInFrames, chapters: chapterRows } : null,
    video: video ? { file: path.relative(ROOT, video), at: new Date(mtime(video)).toISOString(), mb: +(fs.statSync(video).size / 1e6).toFixed(1), old: !!(tl && mtime(tlFile) > mtime(video)) } : null,
    shots: (kept?.final ?? []).map((s, i) => ({ id: s.id, visual: s.visual, chapter: s.chapter, from: s.from, frames: s.frames, rendered: s.cached, draft: kept.draft[i].cached, three: tl.blender?.[s.id] ?? null })),
    scenes: sceneRows.map((r) => ({ id: r.s.id, level: r.level, source: r.source, notes: r.notes, onScreen: !!r.c })), thumbs,
    mix: { target: mix?.shares ?? null, preset: mix?.preset ?? null, now: mixNow?.shares ?? null, kinds: Object.fromEntries(Object.entries(KINDS).map(([k, v]) => [k, v.name])) },
    pack: { written: !!pack, built: exists(packPage), stale: packStale }, shorts: shorts.map((s) => ({ ...pick(s, ["id", "title", "voice", "seconds", "stale"]), file: s.file ? path.relative(ROOT, s.file) : null })),
    runs: rowsOf(runList),
  };
  const f = path.join(runsDir, "state.json"); fs.writeFileSync(`${f}.tmp`, JSON.stringify(state)); fs.renameSync(`${f}.tmp`, f);
  process.exit(0);
}

// ---------------------------------------------------------------- page
const STATE = { done: ["ok", "Done"], "before log": ["ok", "Done, not logged"], stale: ["warn", "Stale"], failed: ["fail", "Failed"], "check failed": ["fail", "Check failed"], "not run": ["idle", "Not run"] };
const badge = (level, text) => `<span class="b ${level}">${esc(text)}</span>`;
const checkList = (list) => list.length ? `<ul class="checks">${list.map((c) => `<li class="${c.level}">${c.level === "ok" ? "✓" : c.level === "warn" ? "!" : "✗"} ${c.step ? `<b>${esc(c.step)}</b> ` : ""}${esc(c.name)}${c.detail ? ` <span class="dim">${esc(c.detail)}</span>` : ""}</li>`).join("")}</ul>` : `<p class="dim">No checks yet.</p>`;
const counts = sceneRows.reduce((a, r) => ((a[r.level] = (a[r.level] ?? 0) + 1), a), {});
const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(slug)} · pipeline status</title>
<style>
:root{--bg:#f6f5f2;--card:#fff;--ink:#1d1b18;--dim:#77716a;--line:#e4e0d9;--ok:#2f7d4f;--okb:#e3f1e8;--warn:#9a5b00;--warnb:#fbefd9;--fail:#b3261e;--failb:#fbe3e1;--idle:#6b6b6b;--idleb:#ececec;--info:#355c8a;--infob:#e3ecf7}
@media (prefers-color-scheme:dark){:root{--bg:#161514;--card:#201f1d;--ink:#ece9e4;--dim:#9a948c;--line:#34312d;--okb:#1d3326;--ok:#7fd39e;--warnb:#3a2c12;--warn:#f0b75a;--failb:#3d1b18;--fail:#f2948c;--idleb:#2c2b29;--idle:#aaa;--infob:#1c2a3b;--info:#93b6e0}}
*{box-sizing:border-box}body{margin:0;font:14px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:1280px;margin:0 auto;padding:28px 24px 60px}h1{font-size:22px;font-weight:600;margin:0}h2{font-size:16px;font-weight:600;margin:32px 0 10px}
.dim{color:var(--dim)}.sub{color:var(--dim);margin:4px 0 0}code{font:12px ui-monospace,Menlo,monospace;background:var(--idleb);padding:1px 5px;border-radius:4px}
.stages{display:grid;grid-template-columns:repeat(5,1fr);gap:10px;margin-top:20px}.st{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:14px;position:relative}
.side{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:10px}.side>.st:not(:last-child):after{content:none}
.st h3{margin:0 0 6px;font-size:14px;font-weight:600}.st .n{color:var(--dim);font-size:12px}.st p{margin:6px 0 0;font-size:12px}.st:not(:last-child):after{content:"→";position:absolute;right:-9px;top:16px;color:var(--dim);font-size:12px}
.b{display:inline-block;padding:1px 8px;border-radius:99px;font-size:12px;font-weight:500}.b.ok{background:var(--okb);color:var(--ok)}.b.warn{background:var(--warnb);color:var(--warn)}.b.fail{background:var(--failb);color:var(--fail)}.b.idle{background:var(--idleb);color:var(--idle)}.b.info{background:var(--infob);color:var(--info)}
.totals{display:flex;gap:28px;margin-top:16px;flex-wrap:wrap}.totals div b{display:block;font-size:20px;font-weight:600}.totals div{color:var(--dim);font-size:12px}
.todo{list-style:none;padding:0;margin:0;background:var(--card);border:1px solid var(--line);border-radius:10px}.todo li{padding:9px 14px;border-top:1px solid var(--line)}.todo li:first-child{border-top:0}
ul.checks{list-style:none;padding:0;margin:6px 0 0;font-size:12px}ul.checks li{padding:1px 0}ul.checks li.fail{color:var(--fail)}ul.checks li.warn{color:var(--warn)}ul.checks li.ok{color:var(--dim)}
details{margin-top:8px}summary{cursor:pointer;color:var(--dim);font-size:12px}
table{width:100%;border-collapse:collapse;background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden}th,td{text-align:left;padding:8px 10px;border-top:1px solid var(--line);vertical-align:top;font-size:13px}th{font-size:12px;color:var(--dim);font-weight:500;border-top:0;background:var(--card);position:sticky;top:0}
td img{width:160px;border-radius:4px;display:block}tr.fail td:first-child{box-shadow:inset 3px 0 var(--fail)}tr.warn td:first-child{box-shadow:inset 3px 0 var(--warn)}
.notes{margin:0;padding-left:16px;font-size:12px}.notes .warn{color:var(--warn)}.notes .fail{color:var(--fail)}.notes .info{color:var(--dim)}
.filters{margin:0 0 10px;display:flex;gap:8px}.filters button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:99px;padding:3px 12px;font-size:12px;cursor:pointer}.filters button.on{border-color:var(--ink)}
.pk{display:flex;gap:14px;flex-wrap:wrap}.pk figure{margin:0;width:260px}.pk img{width:260px;border-radius:8px;display:block}.pk figcaption{font-size:13px;margin-top:6px}.mix td{padding:5px 10px;vertical-align:middle}.mix .bar{position:relative;height:10px;background:var(--idleb);border-radius:3px;min-width:220px}.mix .bar i{position:absolute;left:0;top:0;bottom:0;background:var(--info);border-radius:3px}.mix .bar u{position:absolute;top:-3px;bottom:-3px;width:2px;background:var(--ink)}.num{text-align:right;white-space:nowrap}
.line{max-width:320px}.src{max-width:230px;word-break:break-word}
</style></head><body><main>
<h1>${esc(slug)}</h1>
<p class="sub">Pipeline status · built ${new Date().toLocaleString()} · <code>node tools/status.mjs --project projects/${esc(slug)}</code></p>
<div class="totals">
  <div><b>${tl ? mmss(tl.durationInFrames / tl.fps) : "—"}</b>video length</div>
  <div><b>${scenes.length}</b>scenes</div>
  <div><b>${usd(totalSpent)}</b>spent: ${usd(loggedSpent)} ${logStart ? `logged since ${esc(day(logStart))}` : "logged"}${ledgerUsed ? ` + ${usd(ledgerCost)} script from run.json` : ""}${notCounted.length ? `<br>not counted: ${esc(notCounted.join(", "))}` : ""}</div>
  <div><b>${runList.length}</b>logged runs</div>
  <div><b>${video ? esc(path.basename(video)) : "—"}</b>latest render${video ? `, ${ago(new Date(mtime(video)).toISOString())}` : ""}</div>
</div>
<div class="stages">${stageInfo.map((s) => `<div class="st"><h3>${esc(s.name)}</h3>${badge(...STATE[s.state])}
  <p>${s.when ? `${s.logged ? "ran" : "files from"} ${ago(s.when)}${s.last?.ms != null ? ` · ${dur(s.last.ms)}` : ""}` : "<span class=dim>never</span>"}</p>
  <p class="n">${s.spent === null ? "cost not logged" : `spent ${usd(s.spent)}`}${s.fails ? ` · <span style="color:var(--fail)">${s.fails} failed</span>` : ""}${s.warns ? ` · <span style="color:var(--warn)">${s.warns} to look at</span>` : ""}</p>
  ${s.stale ? `<p style="color:var(--warn)">${esc(s.stale)}</p>` : ""}
  <details><summary>checks</summary>${checkList(checks[s.id])}</details>
  <details><summary>re-run</summary><p><code>${esc(s.how)}</code></p></details></div>`).join("")}</div>
${sideInfo.length ? `<div class="side">${sideInfo.map((x) => `<div class="st"><h3>${esc(x.name)} <span class="dim" style="font-weight:400">· feeds ${esc(x.parent)}</span></h3>${badge(...STATE[x.state])}
  <p>${x.last ? `ran ${ago(x.last.t)}${x.last.ms != null ? ` · ${dur(x.last.ms)}` : ""}` : x.filesAt ? `files from ${ago(x.filesAt)} · ran before the log` : `<span class=dim>never · ${x.needed} scene(s) need it</span>`}</p>
  ${x.last ? `<p class="n">${[x.made && `${x.made} made`, x.cached && `${x.cached} cached`, x.failedSteps && `<span style="color:var(--fail)">${x.failedSteps} failed</span>`].filter(Boolean).join(" · ") || "no scenes"}${x.warns ? ` · <span style="color:var(--warn)">${x.warns} warnings</span>` : ""}</p>
  <p class="n">spent ${usd(x.spent)} · ${x.runs} run${x.runs === 1 ? "" : "s"}</p>` : ""}
  <details><summary>re-run</summary><p><code>${esc(x.how)}</code></p></details></div>`).join("")}</div>` : ""}

<h2>Needs you (${todo.length})</h2>
${todo.length ? `<ul class="todo">${todo.map((t) => `<li>${badge(t.level, t.level === "fail" ? "Fix" : t.level === "warn" ? "Check" : "Note")} ${esc(t.text)}</li>`).join("")}</ul>` : `<p class="dim">Nothing. Every check passed.</p>`}

${chapterRows.length ? `<h2>Chapters (${chapterRows.length})</h2>
<table><thead><tr><th>Chapter</th><th>Starts</th><th>Length</th><th>Rendered shots</th><th>Draft shots</th><th>To look at</th><th>Watch it</th></tr></thead><tbody>
${chapterRows.map((c) => `<tr><td><b>${esc(c.id)}</b> ${esc(c.title)}</td><td>${mmss(c.start)}</td><td>${mmss(c.seconds)}</td>
<td>${badge(c.final === c.shots ? "ok" : "idle", `${c.final} of ${c.shots}`)}${c.unfinished3d.length ? `<br><span class="dim">no finished 3D: ${esc(c.unfinished3d.join(", "))}</span>` : ""}</td><td>${c.draft} of ${c.shots}</td>
<td>${c.look.length ? esc(c.look.join(", ")) : '<span class="dim">nothing</span>'}</td>
<td><code>node tools/assemble/remotion.mjs --project projects/${esc(slug)} --chapter ${esc(c.id)} --draft</code>${c.preview ? `<br><a href="${esc(c.preview)}">last draft</a>` : ""}</td></tr>`).join("")}</tbody></table>
<p class="dim">A shot counts as rendered while nothing it shows has changed. After a correction only the missing ones are rendered. One shot: <code>--only ${esc(scenes[0]?.id ?? "C1-S1")}</code>.</p>` : ""}

${mixNow ? `<h2>Visual mix</h2>
<table class="mix"><thead><tr><th>Kind</th><th class="num">Target</th><th class="num">Now</th><th>Share of screen time${mix ? " (line: target)" : ""}</th></tr></thead><tbody>
${Object.entries(KINDS).map(([k, v]) => { const n = mixNow.shares[k], t = mix?.shares[k]; return `<tr><td>${esc(v.name)}</td><td class="num">${t == null ? '<span class="dim">–</span>' : `${Math.round(t)}%`}</td><td class="num">${Math.round(n)}%</td>
<td><div class="bar"><i style="width:${Math.min(100, n * 1.6).toFixed(1)}%"></i>${t == null ? "" : `<u style="left:${Math.min(99.5, t * 1.6).toFixed(1)}%"></u>`}</div></td></tr>`; }).join("")}</tbody></table>
<p class="dim">${mix ? `Target: ${esc(mix.preset ?? "your own")}${mix.from === "default" ? " (the default for every project)" : ""}.` : mixError ? esc(mixError) : "No target set, so pictures are chosen by the narration alone."} Set one: <code>node tools/mix.mjs --project projects/${esc(slug)} --set "3d=30, photos=20"</code></p>` : ""}

<h2>Upload package</h2>
${exists(packPage) ? `<div class="pk">${pack.thumbnails.map((t, i) => `<figure><img src="${esc(path.relative(runsDir, path.join(packDir, `thumbnail-${t.id}.jpg`)))}?${Math.round(mtime(packPage))}"><figcaption>${esc(pack.titles[i]?.text ?? "")}</figcaption></figure>`).join("")}</div>
<p><a href="${esc(path.relative(runsDir, packPage))}">Open the package</a> ${packStale ? badge("warn", "Out of date") : badge("ok", "Matches the cut")} <span class="dim">description, chapters, subtitles, tags and sources, ready to paste</span></p>`
    : `<p class="dim">${pack ? "Written, not built yet" : "Not written yet (the script agent's package stage writes it)"}: <code>node tools/package.mjs --project projects/${esc(slug)}</code></p>`}

<h2>Shorts${shorts.length ? ` (${shorts.length})` : ""}</h2>
${shorts.length ? `<table><thead><tr><th>Short</th><th>Length</th><th>Voice</th><th>Video</th></tr></thead><tbody>${shorts.map((s) => `<tr><td><b>${esc(s.id)}</b> ${esc(s.title)}</td><td>${s.seconds ? `${Math.round(s.seconds)} s` : "–"}</td>
<td>${badge(s.voice === "real" ? "ok" : s.voice === "old" ? "warn" : "idle", { real: "Recorded", old: "Script changed since", test: "Test voice", none: "Not recorded" }[s.voice])}</td><td>${s.file ? `<a href="${esc(path.relative(runsDir, s.file))}">watch</a>${s.stale ? ` ${badge("warn", "Older than its voice")}` : ""}` : '<span class="dim">not rendered</span>'}</td></tr>`).join("")}</tbody></table>${exists(shortsPage) ? `<p><a href="${esc(path.relative(runsDir, shortsPage))}">Open the Shorts page</a> <span class="dim">titles and captions, ready to paste</span></p>` : ""}`
    : `<p class="dim">None written yet: <code>node tools/script-agent/shorts.mjs --project projects/${esc(slug)} --estimate</code></p>`}

<h2>Scenes (${scenes.length}: ${counts.ok ?? 0} fine, ${counts.warn ?? 0} to look at, ${counts.fail ?? 0} broken)</h2>
<div class="filters"><button class="on" data-f="all">All</button><button data-f="warn">To look at</button><button data-f="fail">Broken</button></div>
<table id="scenes"><thead><tr><th>Scene</th><th>Frame${video ? ` (${esc(path.basename(video))})` : ""}</th><th>Visual</th><th>Picture and credit</th><th>Narration</th><th>Notes</th></tr></thead><tbody>
${sceneRows.map(({ s, c, a, line, source, notes, level }) => `<tr class="${level}" data-l="${level}">
<td><b>${esc(s.id)}</b><br><span class="dim">${c ? `${mmss(c.from / tl.fps)} · ${(c.frames / tl.fps).toFixed(1)} s` : "not on screen"}</span></td>
<td>${thumbs[s.id] ? `<img loading="lazy" src="${esc(thumbs[s.id])}">` : '<span class="dim">no frame</span>'}</td>
<td>${c && c.visual !== s.visual ? `<span class="dim">${esc(s.visual)} →</span><br>${esc(c.visual)}` : esc(s.visual)}</td>
<td class="src">${esc(source)}${(c?.credit || a.credit) ? `<br><span class="dim">${esc(c?.credit || a.credit)}${c && !c.credit ? " (not on screen)" : ""}</span>` : ""}</td>
<td class="line"><span class="dim">${esc(s.line_id)}</span> ${esc((line?.text ?? "").slice(0, 140))}${(line?.text ?? "").length > 140 ? "…" : ""}</td>
<td>${notes.length ? `<ul class="notes">${notes.map((n) => `<li class="${n.level}">${esc(n.text)} <span class="dim">(${esc(n.tool)})</span></li>`).join("")}</ul>` : ""}</td></tr>`).join("")}
</tbody></table>

<h2>Run history</h2>
${runList.length ? `<table><thead><tr><th>When</th><th>Stage</th><th>Tool</th><th>Result</th><th>Time</th><th>Cost</th><th>Warnings</th><th>Checks failed</th></tr></thead><tbody>
${runList.slice().reverse().slice(0, 60).map((r) => `<tr><td>${esc(new Date(r.t).toLocaleString())}</td><td>${esc(r.stage)}</td><td>${esc(r.tool)}</td>
<td>${badge(r.status === "ok" ? "ok" : r.status === "failed" ? "fail" : "idle", r.status)}${r.events.find((e) => e.type === "error") ? `<br><span class="dim">${esc(r.events.find((e) => e.type === "error").msg.split("\n")[0].slice(0, 160))}</span>` : ""}</td>
<td>${dur(r.ms)}</td><td>${usd(r.cost)}</td><td>${r.end?.warnings ?? ""}</td><td>${r.end?.failed_checks || ""}</td></tr>`).join("")}</tbody></table>` : `<p class="dim">No runs logged yet: the log starts with the next run of any step. Stage states above come from the project's files.</p>`}
${logStart ? `<p class="dim">The log starts ${esc(day(logStart))}. Work from before then is counted only where the tool kept its own record${ledgerUsed ? ` (script agent: ${usd(ledgerCost)} from run.json)` : ""}${notCounted.length ? `; ${esc(notCounted.join(", "))} is not counted, so check the provider's usage page for it` : ""}.</p>` : ledgerCost ? `<p class="dim">Script spend before the log: ${usd(ledgerCost)} (from run.json).</p>` : ""}
</main><script>
document.querySelectorAll(".filters button").forEach((b) => b.onclick = () => {
  document.querySelectorAll(".filters button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll("#scenes tbody tr").forEach((tr) => tr.style.display = b.dataset.f === "all" || tr.dataset.l === b.dataset.f || (b.dataset.f === "warn" && tr.dataset.l === "fail") ? "" : "none");
});
</script></body></html>`;
const outFile = path.join(runsDir, "status.html");
fs.writeFileSync(outFile, html);
const line = stageInfo.map((s) => `${s.name}: ${STATE[s.state][1].toLowerCase()}`).join(" → ");
const sideLine = sideInfo.map((x) => `${x.name}: ${STATE[x.state][1].toLowerCase()}`).join(", ");
console.log(`${line}${sideLine ? `\nSide steps: ${sideLine}` : ""}\n${todo.length} item(s) need you · spent ${usd(totalSpent)} (${usd(loggedSpent)} logged${logStart ? ` since ${day(logStart)}` : ""}${ledgerUsed ? ` + ${usd(ledgerCost)} script from run.json` : ""})${notCounted.length ? ` · not counted: ${notCounted.join(", ")}` : ""} · ${path.relative(ROOT, outFile)}`);
if (argv.includes("--open")) spawnSync("open", [outFile]);
