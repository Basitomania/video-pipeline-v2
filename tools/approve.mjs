#!/usr/bin/env node
// Say yes to a step, for exactly the version there is now. The paid and final steps refuse to run without it, and any
// later edit cancels it (tools/lib/approvals.mjs).
//
//   node tools/approve.mjs --project projects/<p>              what is approved, what changed since, what is waiting
//   node tools/approve.mjs script   --project projects/<p>     the words, before the voice is paid for
//   node tools/approve.mjs pictures --project projects/<p>     the picked photos and pages, before they are downloaded
//   node tools/approve.mjs film     --project projects/<p>     the picked archive film
//   node tools/approve.mjs posts    --project projects/<p>     the social posts to capture
//   node tools/approve.mjs maps     --project projects/<p>     elevation tiles and street plans
//   node tools/approve.mjs 3d       --project projects/<p> [--only C1-S1]   the 3D shots, once you have watched their clips
//   node tools/approve.mjs cut      --project projects/<p>     the film as planned, before the full-size render
//   node tools/approve.mjs shorts   --project projects/<p> [--only S1]
//
// It shows what you are approving and waits for you to type yes. --yes skips the question: for a script of your own, or an
// assistant you have told to go ahead with this very thing. --withdraw takes a yes back (script, 3d, cut or downloads).
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { execFileSync } from "node:child_process";
import { ROOT, approve, approveDownloads, cutKey, filmWaiting, loadApprovals, mapsWaiting, picturesWaiting, postsWaiting, scriptKey, shortKey, state, withdraw } from "./lib/approvals.mjs";
import { checkPlan, checkScript } from "./lib/checks.mjs";
import { looksOf, looksWait, sayLook } from "./lib/looks.mjs";
import { offTarget } from "./lib/target.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
const WHAT = ["script", "pictures", "film", "posts", "maps", "3d", "cut", "shorts", "downloads"], what = argv[0]?.startsWith("--") ? null : argv[0];
if (!opt("--project") || (what && !WHAT.includes(what)) || (what === "downloads" && !argv.includes("--withdraw"))) { console.error("usage: approve.mjs [script|pictures|film|posts|maps|3d|cut|shorts] --project projects/<p> [--yes]\n       approve.mjs script|3d|cut|downloads --project projects/<p> --withdraw"); process.exit(1); }
const project = path.resolve(opt("--project")), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), P = (...a) => path.join(project, ...a), has = (f) => fs.existsSync(f);
if (!has(project)) { console.error(`No such project: ${opt("--project")}`); process.exit(1); }
const WAITING = { pictures: picturesWaiting, film: filmWaiting, posts: postsWaiting, maps: mapsWaiting };
const mb = (list) => list.reduce((n, i) => n + (i.mb ?? 0), 0), open = (list) => { const yes = loadApprovals(project).downloads; return list.filter((i) => !yes[i.key]); };

if (argv.includes("--withdraw")) {
  if (!["script", "3d", "cut", "downloads"].includes(what)) { console.error("--withdraw takes script, 3d, cut or downloads"); process.exit(1); }
  withdraw(project, what === "3d" ? "looks" : what); console.log(`Withdrawn: ${what}`); process.exit(0);
}
if (!what) {
  const a = loadApprovals(project), word = { approved: "approved", changed: "changed since you approved it", "not approved": "not approved yet", "nothing yet": "nothing to approve yet" };
  for (const w of ["script", "cut"]) { const s = state(project, w); console.log(`  ${w.padEnd(9)} ${word[s]}${s === "approved" ? `, ${a[w].at.slice(0, 16).replace("T", " ")}` : ""}`); }
  { const n = looksOf(project).length; console.log(`  ${"3d".padEnd(9)} ${looksWait(project) ?? (n ? `all ${n} shots are good` : "no 3D shots")}`); }
  for (const [w, list] of Object.entries(WAITING)) { const all = await list(project), left = open(all); console.log(`  ${w.padEnd(9)} ${!all.length ? "nothing waiting" : `${all.length} waiting to download, ${left.length ? `${left.length} not approved yet` : "all approved"}`}`); }
  process.exit(0);
}

// ---------------------------------------------------------------- what is being approved
const problems = (list) => { const bad = list.filter((c) => c.level !== "ok"); if (bad.length) console.log(`\nWorth a look first:`); for (const c of bad.slice(0, 15)) console.log(`  ${c.level === "fail" ? "FAIL" : "warn"}  ${c.step ? `${c.step} ` : ""}${c.name}: ${c.detail}`); if (bad.length > 15) console.log(`  and ${bad.length - 15} more (node tools/status.mjs --project ${opt("--project")})`); };
const need = (f, say) => { if (!has(f)) { console.error(say); process.exit(1); } };
let yes;
if (what === "script") {
  need(P("lines.json"), "There is no script yet: tools/script-agent/run.mjs");
  const lines = J(P("lines.json")), words = lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0), key = scriptKey(project);
  const flagged = has(P("script.md")) ? fs.readFileSync(P("script.md"), "utf8").match(/which the fact-checker rewrote: (.*)/)?.[1] : null;
  console.log(`The script: ${lines.length} lines, ${words} words, about ${(words / 140).toFixed(1)} minutes.\nRead it: ${path.relative(process.cwd(), P("script.md"))}${flagged ? `\nRewritten by the fact-checker, so read these with care: ${flagged}` : ""}`);
  const off = offTarget(project)?.rows; if (off) console.log(`\nThe pictures planned for it are off your target for screen time:\n${off.map((r) => `  ${r.name}: ${r.now}%, target ${r.target}%. ${r.why || "No reason was given."}`).join("\n")}\nTo plan them again first (paid): node tools/mix.mjs --project ${opt("--project")} says how. The words are not touched by that.`);
  problems(checkScript(project)); yes = () => approve(project, "script", { expected: key });
} else if (what === "3d") {
  const only = opt("--only")?.split(",").map((x) => x.trim()), all = looksOf(project).filter((x) => !only || only.includes(x.id)), see = all.filter((x) => ["look", "redo"].includes(x.state)), blank = all.filter((x) => x.state === "draft");
  if (only?.some((id) => !all.some((x) => x.id === id))) { console.error(`Not a 3D shot of this film: ${only.filter((id) => !all.some((x) => x.id === id)).join(", ")}`); process.exit(1); }
  if (blank.length) console.log(`Not among these, for want of a clip as they are now: ${blank.map((x) => `${x.id}${x.lost ? ` (${x.lost.toLowerCase()})` : ""}`).join(", ")}\nDraft them: node tools/render3d/render.mjs --project ${opt("--project")} --draft --only ${blank.map((x) => x.id).join(",")}`);
  if (!see.length) { console.log(blank.length ? "Nothing to look at yet." : all.length ? "All of these are good already." : "There are no 3D shots."); process.exit(blank.length ? 1 : 0); }
  for (const x of see) console.log(`  ${x.id.padEnd(9)} ${`${x.set}, ${x.view}`.padEnd(20)} ${path.relative(process.cwd(), P(x.file))}${x.state === "redo" ? `\n            you said: ${x.said.why}` : ""}`);
  console.log("Watch each one. Yes means every shot above is good.");
  yes = () => see.forEach((x) => sayLook(project, x.id, { verdict: "good", expected: x.key, note: x.said?.note ?? null }));
} else if (what === "cut") {
  const pass = ["--transition", "--chapter-cards", "--bgm"].flatMap((k) => (opt(k) ? [k, opt(k)] : []));
  execFileSync("node", [path.join(ROOT, "tools/assemble/plan.mjs"), "--project", project, "--remotion", ...pass], { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] });
  const slug = path.basename(project), tl = J(path.join(ROOT, "remotion", "public", slug, "timeline.json")), s = tl.durationInFrames / tl.fps, bgm = opt("--bgm") ?? "auto", key = cutKey(project, { bgm });
  console.log(`The cut: ${tl.clips.length} shots, ${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}, ${tl.chapters.length} chapters.\nWatch it: npm run studio, or node tools/assemble/remotion.mjs --project ${opt("--project")} --draft`);
  problems([...checkScript(project), ...checkPlan(project).filter((c) => c.name !== "3D shot rendered in Blender")]); yes = () => approve(project, "cut", { expected: key, bgm });
} else if (what === "shorts") {
  need(P("shorts.json"), "There are no Shorts yet: tools/script-agent/shorts.mjs");
  const slug = path.basename(project), only = opt("--only") ? ["--only", opt("--only")] : [];
  execFileSync("node", [path.join(ROOT, "tools/shorts.mjs"), "--project", project, ...only, "--list"], { cwd: ROOT, stdio: "inherit" });
  const ids = J(P("shorts.json")).shorts.map((s) => s.id).filter((id) => !opt("--only") || opt("--only").split(",").map((x) => x.trim()).includes(id)), dirs = ids.map((id) => P("shorts", `${slug}-${id}`)), keys = dirs.map(shortKey);
  for (const [i, d] of dirs.entries()) { console.log(`\n${ids[i]}`); for (const l of J(path.join(d, "lines.json"))) console.log(`  ${l.text}`); }
  yes = () => dirs.forEach((d, i) => approve(d, "short", { expected: keys[i] }));
} else {
  const all = await WAITING[what](project), left = open(all);
  if (!left.length) { console.log(all.length ? "All of these are approved already." : "Nothing is waiting to be downloaded."); process.exit(0); }
  const tiles = left.filter((i) => i.tile);
  for (const i of left.filter((i) => !i.tile)) console.log(`  ${i.scene ?? ""}  ${i.title}\n        ${[i.from, i.licence, i.mb != null && `${i.mb} MB`].filter(Boolean).join(", ")}${i.page && i.page !== i.title ? `\n        ${i.page}` : ""}`);
  if (tiles.length) console.log(`  ${tiles.length} elevation tiles from ${tiles[0].from}, about ${mb(tiles).toFixed(1)} MB`);
  console.log(`\n${left.length} downloads, about ${mb(left).toFixed(1)} MB.${what === "pictures" ? ` See them: ${path.relative(process.cwd(), P("assets", "review.html"))}` : ""}`);
  yes = () => approveDownloads(project, left);
}

// ---------------------------------------------------------------- the question
if (!argv.includes("--yes")) {
  if (!process.stdin.isTTY) { console.error("\nNot approved: this needs you to type yes in a terminal (or --yes, if you have already decided)."); process.exit(2); }
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout }), a = await rl.question("\nApprove this? Type yes: "); rl.close();
  if (!/^\s*yes\s*$/i.test(a)) { console.log("Not approved. Nothing changed."); process.exit(2); }
}
try { yes(); } catch (e) { console.error(e.message); process.exit(3); }
console.log("Approved. Any change to it cancels this.");
