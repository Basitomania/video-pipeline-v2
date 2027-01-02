#!/usr/bin/env node
// Every paid check a film needs as it now stands, one after the other (which: tools/lib/round.mjs):
//
//   node tools/script-agent/round.mjs --project projects/<p> --estimate        what is needed, and about what it costs
//   node tools/script-agent/round.mjs --project projects/<p>                   run them (paid); changes nothing in the film
//   ... --checks screen,editor                                                 none but these, as far as they are needed
//
// Each check keeps its own limit on what it may spend. If one does not finish, the next ones are not started; what was checked is kept,
// so the same command goes on from there.
import path from "node:path";
import { execFile, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { CHECKS, roundOf } from "../lib/round.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }, stop = (m) => { console.error(m); process.exit(1); };
if (!opt("--project")) stop("usage: round.mjs --project projects/<p> [--checks lines,screen,news,editor] [--estimate [--json]]");
const only = argv.includes("--checks") ? String(opt("--checks")).split(",") : CHECKS; if (only.some((c) => !CHECKS.includes(c))) stop(`--checks takes ${CHECKS.join(", ")}`);
const project = path.resolve(opt("--project")), { needs, late } = roundOf(project), todo = needs.filter((c) => only.includes(c));
const FILE = { lines: "lines", screen: "onscreen", news: "news", editor: "editor" }, NAME = { lines: "The words, at their source", screen: "What is written on screen", news: "What the film says about today", editor: "The editor, on the finished film" };
const args = (c) => [fileURLToPath(new URL(`./${FILE[c]}.mjs`, import.meta.url)), "--project", project];
const LATE = "The editor has to wait: the film changed since its last render.";

if (argv.includes("--estimate")) {
  const list = await Promise.all(todo.map(async (c) => {
    const t = (await promisify(execFile)("node", [...args(c), "--estimate"], { maxBuffer: 1 << 26 }).catch((e) => stop((e.stderr || e.message).trim()))).stdout;
    return { id: c, name: NAME[c], what: t.match(/\d+ of \d+ shots|\d+ shots|\d+ lines? (?=to hold)|\d+ lines and titles/)?.[0].trim().replace(/^1 shots$/, "1 shot") ?? "", usd: +(t.match(/\$([\d.]+)(?!.*\$[\d.])/s)?.[1] ?? 0) };
  }));
  if (argv.includes("--json")) console.log(JSON.stringify(list));
  else { for (const x of list) console.log(`  ${x.name}${x.what ? `, ${x.what}` : ""}: up to about $${x.usd.toFixed(2)}`); console.log(list.length ? `${list.length} to run: up to about $${list.reduce((n, x) => n + x.usd, 0).toFixed(2)} (an estimate)` : "Everything was checked as it now stands."); if (late) console.log(LATE); }
  process.exit(0);
}
if (!todo.length) console.log("Everything was checked as it now stands.");
for (const [i, c] of todo.entries()) {
  console.log(`\n${NAME[c]} (${i + 1} of ${todo.length})\n`);
  const code = await new Promise((ok) => spawn("node", args(c), { stdio: "inherit" }).on("close", (n) => ok(n ?? 1)).on("error", () => ok(1)));
  if (code) stop(`\n${NAME[c]}: this check did not finish${i + 1 < todo.length ? `, so ${todo.length - i - 1} more ${todo.length - i - 1 > 1 ? "were" : "was"} not started` : ""}. What was checked is kept.`);
}
if (late) console.log(`\n${LATE}`);
