#!/usr/bin/env node
// Fact-checks single lines of a finished script: the ones changed by hand, the checker's own rewrites, and the ones that passed
// without their source being opened (tools/lib/checked.mjs). Nothing else of the film is asked about, so it costs little.
//
//   node tools/script-agent/lines.mjs --project projects/<p> --estimate        which lines need it, and about what it costs
//   node tools/script-agent/lines.mjs --project projects/<p> [--max-usd 2]     check them (paid)
//   ... --only C2-L15,C2-L31                                                 these lines, whether they need it or not
//   ... --right C2-L15 --why "Page 3 of the treaty says it"                   you checked it yourself (free)
//
// No line is changed: what is wrong is listed on Corrections, with words the source allows. The answers are in line-checks.json and
// hold for exactly these words and facts. A line is recorded only when it has passed (tools/voice/run.mjs).
import fs from "node:fs";
import path from "node:path";
import { FLAGS, lineMark, openLines, saveChecks, standing, toCheck } from "../lib/checked.mjs";
import { parseLimit, setLimit } from "../lib/budget.mjs";
import { startRun } from "../lib/runlog.mjs";
import { quotesOf } from "../lib/pages.mjs";
import { PAGES, checkLines, evidenceOf, packet, sourcesOf } from "./fact-check.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }, stop = (m) => { console.error(m); process.exit(1); };
if (!opt("--project")) stop('usage: lines.mjs --project projects/<p> [--estimate] [--only C1-L1,C1-L2] [--max-usd 2]\n       lines.mjs --project projects/<p> --right C1-L1 --why "how you know"');
const project = path.resolve(opt("--project")), P = (f) => path.join(project, f), J = (f) => JSON.parse(fs.readFileSync(P(f), "utf8"));
for (const f of ["lines.json", "facts.json"]) if (!fs.existsSync(P(f))) stop(`No ${f} in ${opt("--project")}: the film's script comes first (tools/script-agent/run.mjs)`);

if (opt("--right")) {
  const { EditError, sayLineRight } = await import("../lib/edit.mjs"), o = openLines(project), id = opt("--right"), of = (l) => l.some((x) => x.id === id), at = of(o.bad) || of(o.unchecked) ? "check" : of(o.source) ? "source" : null;
  if (!at) stop(`${id} is not waiting for a check`);
  try { sayLineRight(project, id, { path: at, why: opt("--why") }); } catch (e) { if (e instanceof EditError) stop(e.message); throw e; }
  console.log(`${id}: taken as right, on your word`); process.exit(0);
}

const lines = J("lines.json"), { facts, sources } = J("facts.json"), now = standing(project), only = opt("--only")?.split(",").map((x) => x.trim()).filter(Boolean);
for (const id of only ?? []) if (!lines.some((l) => l.id === id)) stop(`There is no line ${id}`);
const want = new Set(only ?? toCheck(project).map((x) => x.id)), list = lines.filter((l) => want.has(l.id));
if (!list.length) { console.log("Every line was fact-checked as it now reads."); process.exit(0); }

// A dozen lines at a time: enough to share a source, few enough to open every page.
const MOST = 12, factById = Object.fromEntries(facts.map((f) => [f.id, f])), srcById = Object.fromEntries(sources.map((s) => [s.id, s])), quotes = quotesOf(project, { facts, sources }), parcels = [];
for (const c of Object.values(Object.groupBy(list, (l) => l.chapter ?? l.id.split("-")[0]))) for (let i = 0; i < c.length; i += MOST) parcels.push(c.slice(i, i + MOST));
const asked = parcels.map((p) => packet(p.map((l) => ({ ...l, was: now[l.id]?.was })), (ids) => evidenceOf(ids ?? [], factById, srcById, quotes)));
// The price of a check at the source, from four measured runs of its eval (tools/evals/fact-check.mjs).
const cost = (p) => 0.04 + p.length * 0.02 + PAGES.hand(sourcesOf(p).length) * 0.02, mid = asked.reduce((n, p) => n + cost(p), 0), high = mid * 1.6;
console.log(`${list.length} ${list.length === 1 ? "line" : "lines"} to hold against ${sourcesOf(asked.flat()).length} sources (${list.map((l) => l.id).join(", ")}): about $${(mid * 0.7).toFixed(2)} to $${high.toFixed(2)} (an estimate)`);
if (argv.includes("--estimate")) process.exit(0);
try { setLimit(argv.includes("--max-usd") ? parseLimit(opt("--max-usd")) : high); } catch (e) { stop(e.message); }

const log = startRun(project, "script", { tool: "lines" }), { fmt, ledger } = await import("./lib.mjs"), marks = Object.fromEntries(list.map((l) => [l.id, lineMark(l, facts)])), missed = []; let next = 0, failed = null;
await Promise.all(Array.from({ length: Math.min(3, asked.length) }, async () => { while (next < asked.length && !failed) {
  const n = next++, p = asked[n], home = parcels[n][0].chapter ?? parcels[n][0].id.split("-")[0];
  try {
    const { parsed } = await checkLines(`lines-${home}-${n + 1}`, "hand", `chapter ${home}`, p, cost(p), { script: lines, sheet: { facts, sources } }), by = Object.fromEntries(parsed.lines.map((v) => [v.line_id, v])), at = new Date().toISOString(), got = {};
    for (const { line_id: id } of p) { const v = by[id]; if (!v) { missed.push(id); continue; } got[id] = { mark: marks[id], verdict: v.verdict, issue: v.issue, fix: FLAGS.has(v.verdict) ? v.fix.trim() : "", source: v.verified_at_source, at, ...(v.read_at ? { read_at: v.read_at } : {}), ...(v.also_rests_on.some((x) => factById[x]) ? { also: v.also_rests_on.filter((x) => factById[x]) } : {}) }; }
    saveChecks(project, got); // at once: what is paid for is kept, also when another part fails
  } catch (e) { failed ??= e; }
} }));
if (failed) throw failed;
for (const id of missed) console.warn(`  ${id}: the checker gave no answer; it stays on the list`);
const after = standing(project), mine = list.filter((l) => !missed.includes(l.id)).map((l) => ({ id: l.id, ...after[l.id] }));
for (const x of mine) console.log(`  ${x.state === "bad" ? "WRONG " : x.source || x.verdict === "no_claim" ? "ok    " : "unread"}  ${x.id}: ${x.state === "bad" ? `${x.verdict}, ${x.issue}${x.fix ? `\n          say: ${x.fix}` : ""}` : x.source ? `held against its source${x.read_at ? `, read at ${x.read_at}` : ""}${x.also?.length ? `; it also rests on ${x.also.join(", ")}, which it does not cite` : ""}` : x.verdict === "no_claim" ? "says nothing that could be wrong" : x.issue || "its source could not be read"}`);
log.checks(mine.map((x) => ({ name: `${x.id} holds at its source`, ok: x.state !== "bad", level: x.state === "bad" ? "fail" : x.source || x.verdict === "no_claim" ? "ok" : "warn", detail: x.issue })));
console.log(`\n${mine.filter((x) => x.state === "bad").length} to change, ${mine.filter((x) => x.state === "ok").length} passed. No line was changed. ${fmt(ledger)}`);
