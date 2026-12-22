// What is really known about each spoken line as it reads now. A verdict belongs to the words it was given for: once they change, by
// your hand or by the checker's own rewrite, nobody has checked them, whatever was said before.
//
//   ok         the fact-checker passed these very words
//   bad        it did not, and they are still there
//   unchecked  nobody read them: `why` is hand (you changed them), checker (its own rewrite) or missed (it left them out)
//   old        made before the agent kept its checks: nothing is known, and nothing is claimed
// and `source`: a page the line rests on was opened and read for it, not only the quotation in the fact sheet.
//
// The script agent's own checks are read from its files (chapters/). Those you ask for afterwards (tools/script-agent/lines.mjs) are in
// line-checks.json, and win. "This is right" (script-right.json) settles a line as well, for exactly the words it was said of.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { NotApproved } from "./approvals.mjs";
import { loadRight } from "./onscreen.mjs";

export const FLAGS = new Set(["overstated", "unsupported", "wrong"]);
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), read = (f) => { try { return J(f); } catch { return null; } };
const same = (a, b) => a.text === b.text && JSON.stringify(a.fact_ids ?? []) === JSON.stringify(b.fact_ids ?? []), within = (a, b) => (a ?? []).every((x) => b.has(x));

// Changes when the line, the facts it cites or what those facts say change.
export const lineMark = (line, facts) => crypto.createHash("sha256").update(JSON.stringify([line.text, (line.fact_ids ?? []).map((id) => { const f = facts.find((f) => f.id === id); return [id, f?.claim, f?.evidence, f?.when, f?.note]; })])).digest("hex").slice(0, 16);

// Does a check of line-checks.json hold for this line? The facts it named itself (`also`) may have been added to the line since.
export const holds = (check, line, facts) => !!check && [line, { ...line, fact_ids: (line.fact_ids ?? []).filter((id) => !check.also?.includes(id)) }].some((l) => lineMark(l, facts) === check.mark);

const file = (project) => path.join(project, "line-checks.json");
export const loadChecks = (project) => read(file(project)) ?? { at: null, lines: {} };
export function saveChecks(project, lines) {
  const d = loadChecks(project), now = new Set((read(path.join(project, "lines.json")) ?? []).map((l) => l.id)); d.at = new Date().toISOString();
  Object.assign(d.lines, lines); for (const id of Object.keys(d.lines)) if (!now.has(id)) delete d.lines[id];
  fs.writeFileSync(`${file(project)}.tmp`, JSON.stringify(d, null, 1)); fs.renameSync(`${file(project)}.tmp`, file(project));
}

// A line you changed keeps the agent's verdict aside, with the words it was given for (tools/lib/edit.mjs): it says nothing about yours.
export const verdictOf = (v) => (v?.verdict === "by_hand" ? v.was ?? null : v ?? null);
export const givenFor = (v) => (v?.verdict === "by_hand" && v.was?.text ? { text: v.was.text, fact_ids: v.was.fact_ids ?? [] } : null);

// One line through the agent's four checks, in the way run.mjs puts the film together: { text, fact_ids, verdict, ... } or null.
const STEPS = [["draft", "check"], ["revised", "recheck"], ["polished", "polish-check"], ["story", "story-check"]];
function trail(id, parts, edits) {
  // Your edits are in the agent's files too: walked back, those hold its own words again.
  const own = (l) => edits.reduceRight((t, e) => (same(t, e.after) ? e.before : t), { text: l.text, fact_ids: l.fact_ids ?? [] });
  let cur = null;
  for (const [words, check] of STEPS) {
    const lines = parts[words]?.lines, verdicts = parts[check]?.lines; if (!lines || !verdicts) continue;
    const raw = lines.find((l) => l.id === id); if (!raw) { cur = null; continue; }
    const held = verdicts.find((v) => v.line_id === id), mine = givenFor(held) ?? own(raw), was = cur, v = held?.verdict === "supported" && !held.issue && !held.fix && !same(mine, raw) ? null : verdictOf(held); // before Dec 2026 a change of yours was put down as "supported"
    const kept = was && was.text === mine.text; cur = { ...mine, verdict: kept ? was.verdict : null, issue: kept ? was.issue : "", fix: kept ? was.fix : "", seen: new Set(was?.seen ?? []), rewrote: kept ? was.rewrote : false };
    if (!v) continue;
    Object.assign(cur, { verdict: v.verdict, issue: v.issue ?? "", fix: v.fix ?? "" }); if (v.verified_at_source) for (const f of mine.fact_ids) cur.seen.add(f);
    if (words === "draft" || !FLAGS.has(v.verdict)) continue; // a draft goes back to the writer
    if (v.fix) cur = { ...cur, text: v.fix, verdict: null, issue: v.issue, fix: "", rewrote: true, seen: new Set() }; else if (words !== "revised") cur = was;
  }
  return cur;
}

// { "C2-L15": { state, why, verdict, issue, fix, source, at, was } } for every line of the film. `was`: the words that were checked.
export function standing(project) {
  const P = (...a) => path.join(project, ...a), lines = read(P("lines.json")) ?? [], facts = read(P("facts.json"))?.facts ?? [], checks = loadChecks(project).lines, homes = {}, out = {};
  const edits = fs.existsSync(P("edits.jsonl")) ? fs.readFileSync(P("edits.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === "line") : [];
  const home = (c) => (homes[c] ??= Object.fromEntries(STEPS.flat().map((f) => [f, read(P("chapters", c, `${f}.json`))])));
  for (const l of lines) {
    const c = checks[l.id]; if (holds(c, l, facts)) { out[l.id] = { state: FLAGS.has(c.verdict) ? "bad" : "ok", why: "", verdict: c.verdict, issue: c.issue, fix: c.fix, source: c.source, at: c.at, read_at: c.read_at ?? "", also: (c.also ?? []).filter((id) => !l.fact_ids?.includes(id) && facts.some((f) => f.id === id)) }; continue; }
    const mine = edits.filter((e) => e.id === l.id), parts = home(l.chapter ?? l.id.split("-")[0]), t = trail(l.id, parts, mine), give = (state, why, more = {}) => { out[l.id] = { state, why, verdict: null, issue: "", fix: "", source: false, at: null, ...more }; };
    const base = mine.reduceRight((x, e) => (same(x, e.after) ? e.before : x), { text: l.text, fact_ids: l.fact_ids ?? [] }), hand = !same(base, l);
    if (!parts.check && !c) give(hand ? "unchecked" : "old", hand ? "hand" : "");
    else if (hand || !t || t.text !== l.text) give("unchecked", "hand", t && !FLAGS.has(t.verdict) && t.verdict && t.text !== l.text ? { was: t.text } : {});
    else if (!t.verdict) give("unchecked", t.rewrote ? "checker" : "missed", { issue: t.rewrote ? t.issue : "" });
    else give(FLAGS.has(t.verdict) ? "bad" : "ok", "", { verdict: t.verdict, issue: t.issue, fix: t.fix, source: !!l.fact_ids?.length && within(l.fact_ids, t.seen) });
  }
  return out;
}

const WHY = { hand: "You changed this line after the fact-check, so nobody has checked these words", checker: "These are the fact-checker’s own words in place of a wrong line. Nobody has checked them since", missed: "The fact-checker gave no answer for this line" };
export const needsSource = (s, line) => s.state === "ok" && !s.source && s.verdict !== "no_claim" && !!line.fact_ids?.length;
// What there is to say about a line for that: null, or a note as checkLine gives them. `group`: many lines share it, so Corrections
// names them together. It can be answered with "This is right", which is you having checked it.
export function sayStanding(s, line) {
  if (!s) return null;
  if (s.state === "bad") return { level: "fail", path: "check", item: `called ${s.verdict}`, text: `The fact-checker calls this ${s.verdict}${s.issue ? `: ${s.issue}` : ""}`, ...(s.fix ? { instead: s.fix } : {}) };
  if (s.state === "unchecked") return { level: "warn", path: "check", item: "not fact-checked", text: WHY[s.why], group: true };
  // `at`: it was asked for by name (lines.mjs) and could not be read even then. Asking again would cost the same and end the same.
  if (needsSource(s, line)) return { level: "warn", path: "source", item: "source not opened", ...(s.at ? { text: `The fact-checker could not read its source, so open it yourself${s.issue ? `: ${s.issue}` : ""}` } : { text: `Passed on the quotation in the fact sheet: its source was not opened for it${s.issue ? `. ${s.issue}` : ""}`, group: true }) };
  return null;
}

// A fact the checker says the line rests on as well. Adding it to the line keeps the check.
export const sayAlso = (s) => (s?.also?.length ? { level: "warn", path: "also", item: s.also.join(", "), text: `It also rests on ${s.also.join(" and ")}, which it does not cite. Add ${s.also.length > 1 ? "them" : "it"} to the line’s facts: no word changes, and the check stays` } : null);

// What is worth paying a check for: words nobody read, and lines whose source nobody tried to open.
export const toCheck = (project) => { const o = openLines(project); return [...o.unchecked, ...o.source.filter((x) => !x.at)]; };
// The lines that still need it, without those you answered for: { bad, unchecked, source }, each a list of { id, line, ...standing }.
export function openLines(project) {
  const lines = read(path.join(project, "lines.json")) ?? [], facts = read(path.join(project, "facts.json"))?.facts ?? [], right = loadRight(project, "script"), now = standing(project), out = { bad: [], unchecked: [], source: [] };
  for (const line of lines) {
    const s = now[line.id], n = sayStanding(s, line); if (!n || right.some((r) => r.line === line.id && r.path === n.path && r.mark === lineMark(line, facts))) continue;
    out[n.path === "source" ? "source" : s.state].push({ id: line.id, line, ...s });
  }
  return out;
}

const many = (n) => `${n} line${n === 1 ? "" : "s"}`;
// Before a line is recorded, somebody has held these very words against their source. Throws with what to do about it.
export function requireChecked(project, ids) {
  const o = openLines(project), of = (l) => l.filter((x) => ids.includes(x.id)).map((x) => x.id), bad = of(o.bad), unchecked = of(o.unchecked), source = of(o.source); if (!bad.length && !unchecked.length && !source.length) return;
  const rel = `projects/${path.basename(project)}`, say = [bad.length && `${many(bad.length)} the fact-checker calls wrong: ${bad.join(", ")}`, unchecked.length && `${many(unchecked.length)} nobody has fact-checked as they now read: ${unchecked.join(", ")}`, source.length && `${many(source.length)} passed without the source being opened: ${source.join(", ")}`].filter(Boolean);
  throw new NotApproved(`Not recorded yet. ${say.join(". ")}.\nCheck them: node tools/script-agent/lines.mjs --project ${rel} --estimate, or Corrections in the Studio. A line you have checked yourself: add --right C1-L1 --why "how you know".`);
}
