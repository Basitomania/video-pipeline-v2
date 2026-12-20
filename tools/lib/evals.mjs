// Scoring for the evals (tools/evals/): how often a checker catches what is wrong, and how often it complains about what is right.
// Both count. One that flags everything catches everything, and is useless.
//
// A set is a file of cases with the right answer known beforehand:
//   { about, film, batches: [{ id, moment, chapter, cases: [{ id, line, expect: "flag" | "clean", kind, text, was, fact_ids, wrong, still, from }] }], facts, sources }
// `wrong` says what the error is; `still` is a pattern that a good correction no longer matches; `from`: "planted" by us, "real" when a
// checker met it in a film, "missed" when it got past one and a person found it. The last kind is worth most: add every one you find.
// The facts are copied into the set, so a later change to the film does not change the eval.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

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

// One answer per case: { id, verdict, flagged, right, fixed, issue, fix }. A line the checker left out counts against it.
export function judge(cases, answers) {
  const by = Object.fromEntries((answers ?? []).map((a) => [a.line_id, a]));
  return cases.map((c) => { const a = by[c.line], flagged = !!a && FLAGS.has(a.verdict), fix = a?.fix ?? ""; return { id: c.id, verdict: a?.verdict ?? "no answer", opened: !!a?.verified_at_source, flagged, right: !!a && flagged === (c.expect === "flag"), fixed: c.expect === "flag" && flagged && c.still ? !!fix && !new RegExp(c.still, "is").test(fix) : null, issue: a?.issue ?? "", fix }; });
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
export const before = (r, all, cases) => { const old = all.filter((x) => x.set === r.set && x.part === r.part && x.at < r.at).sort((a, b) => b.at.localeCompare(a.at))[0]; if (!old) return null; const d = compare(same(old, cases), same(r, cases)); return { at: old.at, instructions: old.instructions, shared: new Set(same(old, cases).flat().map((x) => x.id)).size, ...d }; };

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
      return { name, about: s.about, aside: !!s.aside, film: s.film, broken: "", batches: s.batches.map((b) => ({ id: b.id, moment: b.moment, lines: b.cases.length })), cases: cases.map(({ still, ...c }) => c), // eslint-disable-line no-unused-vars
        runs: mine.map((r) => { const runs = r.runs.map((x) => x.filter((y) => by.has(y.id))); return { id: r.id, at: r.at, part: r.part, model: r.model, instructions: r.instructions, usd: r.usd, times: r.runs.length, score: score(cases, runs), likely: Object.fromEntries(["caught", "alarms", "fixed", "opened"].map((w) => { const t = score(cases, runs)[w]; return [w, range(t.k, t.n)]; })), answers: Object.groupBy(runs.flat(), (x) => x.id), against: before(r, mine, cases) }; }).reverse() };
    }) };
}
export const KINDS = ["number", "date", "person", "place", "outcome", "quote", "attribution", "dispute", "overclaim", "unsupported", "cause", "lost qualifier", "lost attribution", "wrong research"];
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
  fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(`${file}.tmp`, JSON.stringify(set, null, 1)); fs.renameSync(`${file}.tmp`, file); loadSet(file); return { set: path.basename(file, ".json"), id: `${b.id}/${line}` };
}
