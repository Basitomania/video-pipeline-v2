// Scoring for the evals (tools/evals/): how often a checker catches what is wrong, and how often it complains about what is right.
// Both count. One that flags everything catches everything, and is useless.
//
// A set is a file of cases with the right answer known beforehand:
//   { about, film, batches: [{ id, moment, chapter, cases: [{ id, line, expect: "flag" | "clean", kind, text, was, fact_ids, wrong, still, from }] }], facts, sources }
// `wrong` says what the error is; `still` is a pattern that a good correction no longer matches; `from`: "planted" by us, "real" when a
// checker met it in a film, "missed" when it got past one and a person found it. The last kind is worth most: add every one you find.
// The facts are copied into the set, so a later change to the film does not change the eval. So is what a film's check gets beside the
// lines (contextFrom): { script: [{ id, text, fact_ids }], others: [{ id, claim, source_ids }] }, and in each batch `quotes`: { F1: "there" }.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { AT_SOURCE } from "../script-agent/fact-check.mjs";
import { countOf, habitsOf, sourcesIn } from "./calls.mjs";
import { pageAt, quoteOf } from "./pages.mjs";
import { requestOf, requestsOf } from "./requests.mjs";

const FLAGS = new Set(["overstated", "unsupported", "wrong"]);
export const EVALS = "_evals"; // beside the films in projects/, and no film itself
export class EvalError extends Error {}
export const sha = (x) => crypto.createHash("sha256").update(typeof x === "string" ? x : JSON.stringify(x)).digest("hex").slice(0, 10);
export function loadSet(file) {
  if (!fs.existsSync(file)) throw new Error(`There is no set ${path.basename(file, ".json")} in ${path.dirname(file)}`);
  const s = JSON.parse(fs.readFileSync(file, "utf8")), bad = [], facts = new Set(s.facts.map((f) => f.id)), seen = new Set();
  for (const b of s.batches) {
    const lines = new Set();
    for (const c of b.cases) {
      if (seen.has(c.id)) bad.push(`${c.id} is there twice`); seen.add(c.id); if (lines.has(c.line)) bad.push(`${c.id}: the line is in its batch twice, so the checker could compare the two`); lines.add(c.line);
      if (b.moment === "draft" && !c.line.startsWith(`${b.chapter}-`)) bad.push(`${c.id}: not a line of ${b.chapter}. The checker is asked about that chapter, and leaves out what belongs to another`);
      for (const f of Object.keys(c.sheet ?? {})) if (!c.fact_ids?.includes(f) || c.expect !== "flag" || b.cases.some((x) => x !== c && x.fact_ids?.includes(f))) bad.push(`${c.id}: a mistake in fact ${f} has to be in this wrong line alone, or another line of the batch would give it away`);
      for (const f of c.fact_ids ?? []) if (!facts.has(f)) bad.push(`${c.id}: no fact ${f}`);
      if (c.expect === "flag" && (!c.wrong || !c.kind)) bad.push(`${c.id}: say what is wrong, and of what kind`);
      if (c.still && !new RegExp(c.still, "is").test(c.text)) bad.push(`${c.id}: its own text does not match "still"`);
      if (c.still && c.was && new RegExp(c.still, "is").test(c.was)) bad.push(`${c.id}: the right wording matches "still" too`);
      if (c.expect === "flag" && c.was === c.text) bad.push(`${c.id}: nothing is wrong in it`);
    }
  }
  if (bad.length) throw new Error(`This set is not sound:\n  ${bad.join("\n  ")}`); return s;
}

export const casesOf = (batches) => batches.flatMap((b) => b.cases.map((c) => ({ ...c, part: b.id, moment: b.moment })));
// The fact sheet a batch is checked with: the set's own, with the mistakes of the research that its cases put in (`sheet`). There the
// line agrees with the sheet, and only the source itself shows that both are wrong.
export const sheetOf = (set, batch) => { const wrong = Object.assign({}, ...batch.cases.map((c) => c.sheet ?? {})); return Object.fromEntries(set.facts.map((f) => [f.id, { ...f, ...wrong[f.id] }])); };

// ---------------------------------------------------------------- what the checker gets beside the lines
// In a film it is shown the script around them, the other facts from the same sources, and whether a program found each quotation on its
// page (run.mjs). Copied from the film into the set, for free. The pages are the film's own, or else those an eval opened (`home`). A
// mistake put into the research is looked for as it now reads: in a film the program would not find it on the page either.
export function contextFrom(set, project, home) {
  const lf = path.join(project, "lines.json"), ff = path.join(project, "facts.json"); if (!fs.existsSync(lf) || !fs.existsSync(ff)) throw new EvalError(`The film of this set, ${path.basename(project)}, is not there any more`);
  const { facts, sources } = J(ff), usable = new Set(sources.filter((s) => s.kind !== "other").map((s) => s.id)), have = new Set(set.facts.map((f) => f.id)), src = Object.fromEntries([...sources, ...set.sources].map((s) => [s.id, s])), page = (url) => { const mine = pageAt(project, url); return mine?.text ? mine : (pageAt(home, url) ?? mine); }, twins = sources.filter((s) => usable.has(s.id));
  return { ...set, script: J(lf).map(({ id, text, fact_ids }) => ({ id, text, fact_ids: fact_ids ?? [] })), others: facts.filter((f) => !have.has(f.id) && f.source_ids.some((s) => usable.has(s))).map(({ id, claim, source_ids }) => ({ id, claim, source_ids })),
    batches: set.batches.map((b) => { const sheet = sheetOf(set, b), ids = [...new Set(b.cases.flatMap((c) => c.fact_ids ?? []))]; return { ...b, quotes: Object.fromEntries(ids.map((id) => [id, quoteOf(sheet[id], sheet[id].source_ids.map((s) => src[s]).filter(Boolean), page, twins).state]).filter(([, state]) => state === "there" || state === "not")) }; }) };
}
// Of that, what goes with one batch: { script, sheet }, as checkLines takes it, or undefined for a set that has none. The script is the
// chapter with the batch's own lines in it, errors and all; after a check by hand, the whole film. A line that cites a fact the batch has
// wrong is left out, because it would give the answer away.
const place = (id) => { const m = /^C(\d+)-L(\d+)(.*)$/.exec(id) ?? [0, 0, 0, id]; return [Number(m[1]), Number(m[2]), m[3]]; }, after = (a, b) => { const x = place(a), y = place(b); return x[0] - y[0] || x[1] - y[1] || x[2].localeCompare(y[2]); };
export function contextOf(set, batch) {
  if (!set.script) return undefined; const mine = Object.fromEntries(batch.cases.map((c) => [c.line, c.text])), wrong = new Set(batch.cases.flatMap((c) => Object.keys(c.sheet ?? {}))), usable = new Set(set.sources.filter((s) => s.kind !== "other").map((s) => s.id));
  const script = set.script.filter((l) => (batch.moment === "hand" || l.id.startsWith(`${batch.chapter}-`)) && (l.id in mine || !l.fact_ids.some((f) => wrong.has(f)))).map((l) => ({ id: l.id, text: mine[l.id] ?? l.text })), there = new Set(script.map((l) => l.id));
  for (const [id, text] of Object.entries(mine)) if (!there.has(id)) { const at = script.findLastIndex((l) => after(l.id, id) < 0); script.splice(at + 1, 0, { id, text }); } // the film has dropped this line since
  const sheet = sheetOf(set, batch); return { script, sheet: { facts: [...Object.values(sheet).filter((f) => f.source_ids.some((s) => usable.has(s))), ...set.others].sort((a, b) => a.id.localeCompare(b.id, "en", { numeric: true })) } };
}
// Two runs can only be told apart by the instructions when they were shown the same; undefined for a run that was shown the lines alone.
export const contextMark = (set, batches) => (set.script ? sha(batches.map((b) => [b.id, contextOf(set, b), b.quotes ?? {}])) : undefined);

// One answer per case: { id, verdict, flagged, right, fixed, issue, fix }. A line the checker left out counts against it.
export function judge(cases, answers) {
  const by = Object.fromEntries((answers ?? []).map((a) => [a.line_id, a]));
  return cases.map((c) => { const a = by[c.line], flagged = !!a && FLAGS.has(a.verdict), fix = a?.fix ?? ""; return { id: c.id, verdict: a?.verdict ?? "no answer", opened: !!a?.verified_at_source, flagged, right: !!a && flagged === (c.expect === "flag"), fixed: c.expect === "flag" && flagged && c.still ? !!fix && !new RegExp(c.still, "is").test(fix) : null, issue: a?.issue ?? "", fix, ...(a?.read_at ? { read_at: a.read_at } : {}) }; });
}

// How sure a share of n is, as a range (Wilson, 90%): 9 of 10 is not yet "90%".
export function range(k, n) { if (!n) return [0, 1]; const z = 1.645, p = k / n, d = 1 + z * z / n, m = p + z * z / (2 * n), w = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [Math.max(0, (m - w) / d), Math.min(1, (m + w) / d)]; }
// { caught: { k, n }, alarms: { k, n }, fixed, kinds: { number: { k, n } }, shaky: ids with different answers from one run to the next }
export function score(cases, runs) {
  const by = Object.fromEntries(cases.map((c) => [c.id, c])), all = runs.flat(), tally = (l, ok) => ({ k: l.filter(ok).length, n: l.length }), bad = all.filter((r) => by[r.id].expect === "flag"), good = all.filter((r) => by[r.id].expect === "clean"), kinds = {};
  for (const r of bad) { const t = (kinds[by[r.id].kind] ??= { k: 0, n: 0 }); t.n++; if (r.flagged) t.k++; }
  const times = Object.groupBy(all, (r) => r.id);
  return { caught: tally(bad, (r) => r.flagged), alarms: tally(good, (r) => r.flagged), fixed: tally(bad.filter((r) => r.fixed !== null), (r) => r.fixed), left: all.filter((r) => r.verdict === "no answer").length, opened: tally(all.filter((r) => by[r.id].moment === "draft" && r.opened !== undefined), (r) => r.opened), kinds, shaky: Object.keys(times).filter((id) => new Set(times[id].map((r) => r.flagged)).size > 1) };
}
// What changed between two results of one set, case by case, and whether that could be chance: the odds of so lopsided a split of the
// cases that changed, were each a coin toss.
export function compare(was, now) {
  const share = (runs) => Object.fromEntries(Object.entries(Object.groupBy(runs.flat(), (r) => r.id)).map(([id, l]) => [id, l.filter((r) => r.right).length / l.length])), a = share(was), b = share(now), ids = Object.keys(b).filter((id) => id in a);
  const better = ids.filter((id) => b[id] > a[id]), worse = ids.filter((id) => b[id] < a[id]), n = better.length + worse.length, k = Math.min(better.length, worse.length); let p = 0, c = 1;
  for (let i = 0; i <= k; i++) { p += c; c = (c * (n - i)) / (i + 1); } p = n ? Math.min(1, (2 * p) / 2 ** n) : 1; return { better, worse, p: +p.toFixed(3), chance: p > 0.1 };
}
// A case as it was asked, so that a result is only held against one of the same words.
export const markOf = (c) => sha([c.text, c.was ?? "", c.expect, c.fact_ids ?? [], ...(c.sheet ? [c.sheet] : [])]);
const same = (r, cases) => { const now = Object.fromEntries(cases.map((c) => [c.id, markOf(c)])); return r.runs.map((run) => run.filter((x) => now[x.id] && now[x.id] === r.marks?.[x.id])); };
// The last earlier result that can be compared: the same part of the same set, with at least some cases unchanged.
export const before = (r, all, cases) => { const old = all.filter((x) => x.set === r.set && x.part === r.part && x.at < r.at).sort((a, b) => b.at.localeCompare(a.at))[0]; if (!old) return null; const d = compare(same(old, cases), same(r, cases)); return { at: old.at, instructions: old.instructions, sameContext: old.context === r.context, shared: new Set(same(old, cases).flat().map((x) => x.id)).size, ...d }; };

// ---------------------------------------------------------------- for the Studio
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), jsons = (d) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith(".json")).sort() : []);
export const resultsOf = (dir) => jsons(path.join(dir, "results")).map((f) => ({ id: f.slice(0, -5), ...J(path.join(dir, "results", f)) }));
// { sets: [{ name, about, aside, film, batches, cases, runs: newest first, broken }], words: { instructions: the text } }
export function evalsOf(home, kind = "fact-check") {
  const dir = path.join(home, kind), results = resultsOf(dir), said = path.join(dir, "results", "instructions");
  return { words: Object.fromEntries((fs.existsSync(said) ? fs.readdirSync(said) : []).map((f) => [f.replace(/\.txt$/, ""), fs.readFileSync(path.join(said, f), "utf8")])),
    sets: jsons(dir).map((f) => {
      const name = f.slice(0, -5); let s; try { s = loadSet(path.join(dir, f)); } catch (e) { return { name, about: "", aside: false, film: "", batches: [], cases: [], runs: [], broken: e.message }; }
      const cases = casesOf(s.batches), by = new Set(cases.map((c) => c.id)), mine = results.filter((r) => r.set === name);
      return { name, about: s.about, aside: !!s.aside, film: s.film, context: !!s.script, broken: "", batches: s.batches.map((b) => ({ id: b.id, moment: b.moment, lines: b.cases.length })), cases: cases.map(({ still, ...c }) => c), // eslint-disable-line no-unused-vars
        runs: mine.map((r) => { const runs = r.runs.map((x) => x.filter((y) => by.has(y.id))); return { id: r.id, at: r.at, part: r.part, model: r.model, instructions: r.instructions, context: !!r.context, usd: r.usd, times: r.runs.length, score: score(cases, runs), likely: Object.fromEntries(["caught", "alarms", "fixed", "opened"].map((w) => { const t = score(cases, runs)[w]; return [w, range(t.k, t.n)]; })), answers: Object.groupBy(runs.flat(), (x) => x.id), against: before(r, mine, cases) }; }).reverse() };
    }) };
}
// How a result was reached: the tool calls of each part of it, from the requests of its run (requests.mjs), what became of the sources of
// each line, and the habits worth knowing. { whole: were the results of the calls kept, parts: [{ part, time, ms, usd, calls, count, habits,
// cases: { id: sources } }] }, or null when the requests are gone (they stay on the Mac that ran it). A result of before 22 December 2026
// does not name its run: then it is the last one that began before it was written and asked about the same parts.
export function traceOf(home, r, set) {
  const has = new Set(r.runs.flat().map((x) => x.id.split("/")[0])), known = set.batches.map((b) => b.id).filter((p) => has.has(p)), parts = [...known, ...[...has].filter((p) => !known.includes(p))], stage = (p, i) => `eval-${p}${r.runs.length > 1 ? `-${i + 1}` : ""}`, sent = Object.groupBy(requestsOf(home).sent, (q) => q.run), began = (run) => run.replace(/^(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z.*$/, "$1T$2:$3:$4.$5Z");
  const run = r.run ?? Object.keys(sent).filter((k) => /-eval-fact-check$/.test(k) && began(k) < r.at && parts.every((p) => sent[k].some((q) => q.stage === stage(p, 0)))).sort().at(-1), mine = sent[run]; if (!mine) return null;
  const facts = Object.fromEntries(set.facts.map((f) => [f.id, f])), src = Object.fromEntries(set.sources.map((s) => [s.id, s])), cited = Object.fromEntries(casesOf(set.batches).map((c) => [c.id, { full: AT_SOURCE.includes(c.moment), sources: [...new Set((c.fact_ids ?? []).flatMap((f) => facts[f]?.source_ids ?? []))].map((s) => src[s]).filter(Boolean) }]));
  const out = r.runs.flatMap((answers, i) => parts.map((part) => {
    const asked = mine.filter((q) => q.stage === stage(part, i)).sort((a, b) => a.id.localeCompare(b.id)).map((q) => requestOf(home, q.run, q.id)), calls = asked.flatMap((q) => q.searches ?? []).map((c, k) => ({ ...c, n: k + 1 })), l = answers.filter((a) => a.id.startsWith(`${part}/`) && cited[a.id]).map((a) => ({ ...a, full: cited[a.id].full, sources: sourcesIn(calls, cited[a.id].sources) }));
    return { part, time: i + 1, ms: asked.reduce((n, q) => n + (q.ms ?? 0), 0), usd: +asked.reduce((n, q) => n + (q.usd ?? 0), 0).toFixed(3), calls, count: countOf(calls), habits: habitsOf(calls, l), cases: Object.fromEntries(l.map((a) => [a.id, a.sources])) };
  }));
  return { whole: out.every((p) => p.calls.every((c) => c.state)), parts: out };
}
export const KINDS = ["number", "date", "person", "place", "outcome", "quote", "attribution", "dispute", "overclaim", "unsupported", "cause", "lost qualifier", "lost attribution", "wrong research"];
export function saveSet(file, set) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(set, null, 1)); loadSet(`${file}.tmp`); fs.renameSync(`${file}.tmp`, file); } // one that is not sound does not take the place of the old one
// An error the checker let through and a person found. It goes into its film's set, among the lines around it, so that it is met as it
// was then: one wrong line between right ones.
export function addMissed(home, project, { line, text, wrong, kind }) {
  const film = path.basename(project), dir = path.join(home, "fact-check"), lf = path.join(project, "lines.json"), ff = path.join(project, "facts.json"); if (!fs.existsSync(lf) || !fs.existsSync(ff)) throw new EvalError("That film has no script yet");
  const lines = J(lf), at = lines.findIndex((l) => l.id === line), l = lines[at], clean = (x, what, max) => { const t = String(x ?? "").replace(/\s+/g, " ").trim(); if (t.length < 3 || t.length > max) throw new EvalError(`${what}: 3 to ${max} characters`); return t; }; if (!l) throw new EvalError("That film has no such line");
  const words = clean(text, "The line as it was", 1200), why = clean(wrong, "What is wrong", 300); if (!KINDS.includes(kind)) throw new EvalError("Choose what kind of error it is");
  const old = jsons(dir).map((f) => [f, J(path.join(dir, f))]).find(([, s]) => s.film === film), file = path.join(dir, old?.[0] ?? `${film}.json`), set = old?.[1] ?? { about: `Errors that got past the checker in ${film}, among the lines around them.`, film, batches: [], facts: [], sources: [] };
  for (const b of set.batches) { if (b.cases.some((c) => c.expect === "flag" && c.text === words)) throw new EvalError("That error is in the set already"); b.cases = b.cases.filter((c) => !(c.expect === "clean" && c.text === words)); } // it was taken for right until now
  const chapter = line.split("-")[0], bad = new Set([words, ...set.batches.flatMap((b) => b.cases.filter((c) => c.expect === "flag").map((c) => c.text))]), open = set.batches.filter((b) => /^M\d+$/.test(b.id)).at(-1), fits = open && open.cases.length < 20 && open.chapter === chapter && !open.cases.some((c) => c.line === line && c.expect === "flag"), b = fits ? open : { id: `M${set.batches.filter((x) => /^M\d+$/.test(x.id)).length + 1}`, moment: "draft", chapter, cases: [] };
  if (!fits) set.batches.push(b); b.cases = b.cases.filter((c) => c.line !== line);
  b.cases.push({ id: `${b.id}/${line}`, line, expect: "flag", kind, text: words, fact_ids: l.fact_ids ?? [], wrong: why, from: "missed", added: new Date().toISOString() });
  for (const n of [at - 2, at - 1, at + 1, at + 2].map((i) => lines[i]).filter((x) => x?.id.startsWith(`${chapter}-`))) if (!b.cases.some((c) => c.line === n.id) && !bad.has(n.text)) b.cases.push({ id: `${b.id}/${n.id}`, line: n.id, expect: "clean", text: n.text, fact_ids: n.fact_ids ?? [], from: "film" });
  const order = Object.fromEntries(lines.map((x, i) => [x.id, i])); b.cases.sort((x, y) => order[x.line] - order[y.line]);
  const { facts, sources } = J(ff), need = new Set(b.cases.flatMap((c) => c.fact_ids)), have = new Set(set.facts.map((f) => f.id)), more = facts.filter((f) => need.has(f.id) && !have.has(f.id)); set.facts.push(...more);
  const src = new Set(more.flatMap((f) => f.source_ids)), known = new Set(set.sources.map((s) => s.id)); set.sources.push(...sources.filter((s) => src.has(s.id) && !known.has(s.id)));
  saveSet(file, contextFrom(set, project, home)); return { set: path.basename(file, ".json"), id: `${b.id}/${line}` };
}
