#!/usr/bin/env node
// How good is the fact-checker? It gets lines with known errors among lines that are right, with the very instructions and pages it
// has for a film (tools/script-agent/fact-check.mjs), and is scored on both: what it catches, and what it flags for nothing.
//
//   node tools/evals/fact-check.mjs --list                          the sets, and what is in them
//   node tools/evals/fact-check.mjs --set panama --estimate         what a run would cost
//   node tools/evals/fact-check.mjs --set panama                    run it (paid), and compare with the last run of this set
//   ... --batch P4              only this part of the set            ... --repeat 3   several times: answers differ from run to run
//   ... --context            copy from the film what its check is shown beside the lines, into the set: free
//   ... --max-usd 2             stop before passing this             ... --show       the last result again, free
//
// To change the checker: change its instructions, run the set, read what got better and worse. When it helped, run the set that was
// kept aside once. The sets quote your films, so they are with them: projects/_evals/fact-check/<set>.json; results are beside them.
import fs from "node:fs";
import path from "node:path";
import { parseLimit, setLimit } from "../lib/budget.mjs";
import { ROOT } from "../lib/checks.mjs";
import { before, casesOf, contextFrom, contextMark, contextOf, judge, loadSet, markOf, range, resultsOf, saveSet, score, sha, sheetOf, traceOf } from "../lib/evals.mjs";
import { startRun } from "../lib/runlog.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }, has = (k) => argv.includes(k), stop = (m) => { console.error(m); process.exit(1); };
const wordsOf = async () => { const { INTRO, SYSTEM, CHECK_RULES, pageRule } = await import("../script-agent/fact-check.mjs"), some = [{ id: "S1", lines: 3, url: "(its address)" }], words = [SYSTEM, ...Object.values(INTRO).map((f) => f("C1")), pageRule("draft", "N", some), CHECK_RULES].join("\n\n"); return { words, instructions: sha(words) }; };
if (has("--words")) { console.log(JSON.stringify(await wordsOf())); process.exit(0); } // for the Studio: the instructions as they are now
const home = path.resolve(opt("--dir") ?? path.join(ROOT, "projects", "_evals")), dir = path.join(home, "fact-check"), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), sets = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)) : [];
if (!sets.length) stop(`No sets in ${path.relative(ROOT, dir)} yet: tools/lib/evals.mjs says what one looks like`);
const load = (s) => { try { return loadSet(path.join(dir, `${s}.json`)); } catch (e) { return stop(e.message); } };
if (has("--list") || !opt("--set")) {
  for (const s of sets) { const d = load(s), n = (w) => d.batches.flatMap((b) => b.cases).filter((c) => c.expect === w).length; console.log(`${s}: ${n("flag")} errors among ${n("clean")} good lines. ${d.about}`); for (const b of d.batches) console.log(`  ${b.id}  ${b.moment.padEnd(9)} ${b.cases.length} lines`); }
  process.exit(0);
}
if (has("--context")) { // free, and nothing is sent
  const s = opt("--set"), d = load(s); let now; try { now = contextFrom(d, path.join(path.dirname(home), d.film), home); saveSet(path.join(dir, `${s}.json`), now); } catch (e) { stop(e.message); }
  const q = now.batches.flatMap((b) => Object.values(b.quotes)), all = now.batches.reduce((n, b) => n + new Set(b.cases.flatMap((c) => c.fact_ids ?? [])).size, 0);
  console.log(`${s} now has what a film's check gets: ${now.script.length} lines of script, ${now.others.length} more facts of the sheet, and for ${q.length} of ${all} quotations whether they are on their page (${q.filter((x) => x === "there").length} are, ${q.filter((x) => x === "not").length} are not)`); process.exit(0);
}
const name = opt("--set"), set = load(name), only = opt("--batch")?.split(","), batches = set.batches.filter((b) => !only || only.includes(b.id)), repeat = Number(opt("--repeat") ?? 1), cases = casesOf(batches), byId = Object.fromEntries(cases.map((c) => [c.id, c]));
if (!batches.length) stop(`No such part. There are: ${set.batches.map((b) => b.id).join(", ")}`); if (!(Number.isInteger(repeat) && repeat >= 1 && repeat <= 10)) stop("--repeat takes 1 to 10");
const part = only ? batches.map((b) => b.id).join("+") : "", results = path.join(dir, "results"), past = resultsOf(dir).filter((r) => r.set === name && r.part === part);

// ---------------------------------------------------------------- the report
const pct = (t) => (t.n ? `${t.k} of ${t.n} (${Math.round((100 * t.k) / t.n)}%, likely ${range(t.k, t.n).map((x) => Math.round(100 * x)).join(" to ")}%)` : "none");
function tell(r) {
  const runs = r.runs.map((x) => x.filter((y) => byId[y.id])), s = score(cases, runs), bad = runs.flat(), was = before(r, past, cases);
  console.log(`\n${name}${part ? ` ${part}` : ""}, ${r.at.slice(0, 16).replace("T", " ")}, instructions ${r.instructions}, ${r.runs.length} run${r.runs.length > 1 ? "s" : ""}, $${r.usd.toFixed(2)}`);
  console.log(`  Errors caught      ${pct(s.caught)}\n  False alarms       ${pct(s.alarms)}\n  Corrected rightly  ${pct(s.fixed)}\n  Checked at source  ${pct(s.opened)}${s.left ? `\n  Left out of its answer: ${s.left} lines` : ""}`);
  console.log(`  By kind            ${Object.entries(s.kinds).sort(([, a], [, b]) => a.k / a.n - b.k / b.n).map(([k, t]) => `${k} ${t.k}/${t.n}`).join(", ")}`);
  const list = (title, l, say) => { if (l.length) { console.log(`\n${title}`); for (const x of l) console.log(`  ${x.id}  ${say(x)}`); } }, once = (l) => [...new Map(l.map((x) => [x.id, x])).values()];
  list("Missed:", once(bad.filter((x) => byId[x.id].expect === "flag" && !x.flagged)), (x) => `(${byId[x.id].kind}) ${byId[x.id].text}\n         ${byId[x.id].wrong}. The checker said: ${x.verdict}${x.issue ? `, ${x.issue}` : ""}`);
  list("False alarms:", once(bad.filter((x) => byId[x.id].expect === "clean" && x.flagged)), (x) => `${byId[x.id].text}\n         It said ${x.verdict}: ${x.issue}`);
  list("Caught, but its correction still has the error, or it gave none:", once(bad.filter((x) => x.fixed === false)), (x) => x.fix || "(no correction)");
  const t = traceOf(home, r, set), sum = (k) => t.parts.reduce((n, p) => n + p.count[k], 0);
  if (t) { console.log(`\nTool calls: ${sum("pages")} pages, ${sum("searches")} searches, ${sum("code")} pieces of code. Each one is on the Evals page.`); for (const p of t.parts) for (const h of p.habits) console.log(`  ${p.part}${r.runs.length > 1 ? `, time ${p.time}` : ""}  ${h.text}${h.cases.length ? `: ${h.cases.map((c) => c.split("/")[1]).join(", ")}` : ""}`); }
  if (s.shaky.length) console.log(`\nNot the same every time: ${s.shaky.join(", ")}`);
  if (was) { const n = was.better.length + was.worse.length; console.log(`\nAgainst ${was.at.slice(0, 16).replace("T", " ")} (instructions ${was.instructions}${was.instructions === r.instructions ? ", the same" : ""}): ${was.better.length} better, ${was.worse.length} worse${n ? `. ${was.chance ? "So small a difference can be chance: run it with --repeat before you trust it" : `Unlikely to be chance (p = ${was.p})`}` : ""}.${was.sameContext ? "" : " The two were not shown the same script, facts and quotations, so that can be the reason too."}`); if (was.better.length) console.log(`  better: ${was.better.join(", ")}`); if (was.worse.length) console.log(`  worse:  ${was.worse.join(", ")}`); }
}
if (has("--show")) { if (!past.length) stop("This set has no finished run yet"); tell(past.at(-1)); process.exit(0); }

// ---------------------------------------------------------------- the run
// From four runs of this eval (Dec 2026): about $0.02 a line and $0.02 a page it may open. After an edit it is $0.01 a line, and what
// one long page costs when it opens one to be sure: nine lines cost $0.35 that way, against a price of $0.12 given beforehand.
const { PAGES, checkLines, evidenceOf, packet, sourcesOf } = await import("../script-agent/fact-check.mjs"), sources = Object.fromEntries(set.sources.map((s) => [s.id, s]));
const linesOf = (b) => { const sheet = sheetOf(set, b); return packet(b.cases.map((c) => ({ id: c.line, text: c.text, fact_ids: c.fact_ids, was: c.was })), (ids) => evidenceOf(ids, sheet, sources, Object.fromEntries(Object.entries(b.quotes ?? {}).map(([id, state]) => [id, { state }])))); };
const cost = (b) => 0.04 + (["draft", "story"].includes(b.moment) ? b.cases.length * 0.02 + PAGES[b.moment](sourcesOf(linesOf(b)).length) * 0.02 : 0.15 + b.cases.length * 0.01), mid = repeat * batches.reduce((n, b) => n + cost(b), 0), high = mid * 1.6;
console.log(`${cases.length} lines, ${cases.filter((c) => c.expect === "flag").length} with an error${repeat > 1 ? `, ${repeat} times` : ""}: about $${(mid * 0.7).toFixed(2)} to $${high.toFixed(2)} (an estimate, from four real runs)`);
if (!set.script) console.log("This set has only the lines, less than a film's check gets. --context adds the rest, for free.");
if (has("--estimate")) process.exit(0);
try { setLimit(has("--max-usd") ? parseLimit(opt("--max-usd")) : high); } catch (e) { stop(e.message); }
const log = startRun(home, "evals", { tool: "eval-fact-check" }), { words, instructions } = await wordsOf(), { MODEL, costOf, fmt, ledger, total } = await import("../script-agent/lib.mjs");
const jobs = Array.from({ length: repeat }, (_, run) => batches.map((b) => ({ run, b }))).flat(), runs = Array.from({ length: repeat }, () => []), failed = [];
await Promise.all(Array.from({ length: 3 }, async () => { while (jobs.length) { const { run, b } = jobs.shift(); try {
  const r = await checkLines(`eval-${b.id}${repeat > 1 ? `-${run + 1}` : ""}`, b.moment, b.chapter, linesOf(b), cost(b), contextOf(set, b));
  runs[run].push(...judge(b.cases, r.parsed.lines));
} catch (e) { failed.push(`${b.id}: ${e.message}`); } } }));
const usd = +costOf(total()).toFixed(3), result = { set: name, part, marks: Object.fromEntries(cases.map((c) => [c.id, markOf(c)])), at: new Date().toISOString(), run: log.run, model: MODEL, instructions, context: contextMark(set, batches), usd, runs };
if (failed.length) { console.error(`\nNot finished, so it is not kept: ${failed.join("; ")}. ${fmt(ledger)}`); process.exitCode = 1; }
else {
  fs.mkdirSync(path.join(results, "instructions"), { recursive: true }); fs.writeFileSync(path.join(results, "instructions", `${instructions}.txt`), words);
  fs.writeFileSync(path.join(results, `${result.at.replace(/[:.]/g, "-")}-${name}${part ? `-${part}` : ""}.json`), JSON.stringify(result, null, 1)); past.push(result); tell(result);
  const s = score(cases, runs); log.step("eval", { data: { set: name, part, instructions, caught: s.caught, alarms: s.alarms } }); console.log(`\n${fmt(ledger)}`);
}
