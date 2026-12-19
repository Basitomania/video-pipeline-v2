// Does the film answer its own question? The fact checks ask whether a line is true; this asks whether the story is whole.
//
//   before writing  the outline: the questions a viewer needs answered, each with a beat and a fact (settleOutline)
//   after writing   a first-time viewer who has seen neither outline nor facts (settleGaps), kept in projects/<p>/story.json
//
// The requests are in tools/script-agent/story.mjs. Here is what the code decides itself, without a model.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const MOST = 5;          // gaps worth acting on; a list without end is no help
export const PER_BEAT = 70;     // words a beat needs to be told and not only named: about half a minute. Panama (Dec 2026) had 55, and read like a list of dates
export const GROW = 0.2;        // how much longer a script may get by closing its gaps
const FOR_GAP = 50;             // words to close one
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), count = (s) => s.split(/\s+/).filter(Boolean).length;

// ---------------------------------------------------------------- the outline
// Chapters with more beats than their words can tell: [{ chapter, beats, room }]. The cold open is left out: it names things on
// purpose, to come back to them.
const roomIn = (c) => Math.max(1, Math.round(c.words / PER_BEAT));
export const tooFull = (chapters) => chapters.slice(1).map((c) => ({ chapter: c.id, beats: c.beats.length, room: roomIn(c) })).filter((c) => c.beats > c.room + 1);
export const rooms = (chapters) => chapters.slice(1).map((c) => ({ chapter: c.id, beats: c.beats.length, most: roomIn(c) + 1 }));

// Puts the check's answers into the outline: a missing beat whose fact is on the sheet, a gap to research where there is none,
// and beats to leave out where a chapter is too full. Returns { outline, notes }.
export function settleOutline(outline, check, factIds) {
  const o = structuredClone(outline), notes = [], known = new Set(factIds), byId = Object.fromEntries(o.chapters.map((c) => [c.id, c]));
  // The check names beats by their number in the plan it read, so those numbers stay with them while others come and go.
  const plan = Object.fromEntries(o.chapters.map((c) => [c.id, c.beats.map((text, i) => ({ n: i + 1, text }))]));
  // A beat that comes in takes room too, so what goes out is counted against both.
  const joins = (q) => q.state !== "covered" || !q.fact_ids.some((id) => known.has(id)), home = (q) => byId[q.chapter] ?? o.chapters.at(-1);
  for (const c of o.chapters.slice(1)) {
    const beats = c.beats.length + check.questions.filter((q) => joins(q) && home(q) === c).length, over = beats > roomIn(c) + 1 ? beats - roomIn(c) : 0; if (!over) continue;
    const out = [...new Set(check.leave_out.filter((x) => x.chapter === c.id).map((x) => x.beat - 1))].filter((i) => Number.isInteger(i) && i >= 0 && i < c.beats.length).slice(0, over);
    for (const i of out) notes.push(`${c.id}: left out to make room: ${c.beats[i]}`);
    plan[c.id] = plan[c.id].filter((b) => !out.includes(b.n - 1));
  }
  o.questions = [];
  for (const q of check.questions) {
    const facts = q.fact_ids.filter((id) => known.has(id)), c = home(q), state = q.state !== "no_fact" && !facts.length ? "no_fact" : q.state;
    o.questions.push({ question: q.question, chapter: c.id });
    if (state === "covered") continue;
    const beat = q.beat.trim() || `Answer: ${q.question}`;
    const later = plan[c.id].findIndex((b) => b.n > q.after); plan[c.id].splice(later < 0 ? plan[c.id].length : later, 0, { n: q.after, text: beat });
    if (state === "no_fact") c.gaps.push(q.gap.trim() || q.question); else c.fact_ids = [...new Set([...c.fact_ids, ...facts])];
    notes.push(`${c.id}: ${state === "no_fact" ? "nothing answers this yet, so it will be researched" : "the facts answer this, but no beat did"}: ${q.question}`);
  }
  for (const c of o.chapters) c.beats = plan[c.id].map((b) => b.text);
  for (const c of tooFull(o.chapters)) notes.push(`${c.chapter} is still crowded: ${c.beats} beats, and words for about ${c.room}. A longer film would tell it better.`);
  return { outline: o, notes };
}

// ---------------------------------------------------------------- the script
// What the writer may use: a fact that only a blog makes is not there (the same rule as in run.mjs).
const citable = (f) => { const ok = new Set(f.sources.filter((s) => s.kind !== "other").map((s) => s.id)); return { ...f, facts: f.facts.filter((x) => x.source_ids.some((id) => ok.has(id))) }; };
// The film as a viewer gets it: { title, chapters: [{ id, title }], lines: [{ id, chapter, text, fact_ids }], ... }.
export function filmOf(project) {
  const P = (f) => path.join(project, f), has = (f) => fs.existsSync(P(f)); if (!has("script.json") || !has("facts.json")) return null;
  const s = J(P("script.json")), chapters = s.chapters.map((c, i) => ({ ...c, id: c.id ?? `C${i + 1}` })), o = has("outline.json") ? J(P("outline.json")) : s;
  const lines = has("lines.json") ? J(P("lines.json")) : chapters.flatMap((c) => c.lines.map((l) => ({ ...l, chapter: c.id })));
  return { title: s.title_options[0], question: s.central_question, answer: s.one_line_answer, questions: o.questions ?? [], chapters: chapters.map(({ id, title }) => ({ id, title })), lines, facts: citable(J(P("facts.json"))) };
}
export const markOf = (lines) => crypto.createHash("sha256").update(JSON.stringify(lines.map((l) => [l.id, l.text]))).digest("hex").slice(0, 16);

// The viewer's questions after the editor has compared them with the facts, kept honest: an answer needs a line that is there,
// a fact one that is on the sheet. Returns { gaps: the ones to act on, aside: the rest and why }.
export function settleGaps(sorted, read, { lines, facts }) {
  const lineIds = new Set(lines.map((l) => l.id)), known = new Set(facts.facts.map((f) => f.id)), gaps = [], aside = [], seen = new Set();
  for (const g of sorted) {
    const asked = read.gaps[g.gap - 1]; if (g.gap !== 0 && (!asked || seen.has(g.gap))) continue; seen.add(g.gap || `own ${seen.size}`);
    const fact_ids = g.fact_ids.filter((id) => known.has(id)), line = lineIds.has(g.line) ? g.line : lineIds.has(asked?.line) ? asked.line : lines.at(-1).id;
    const state = g.state === "answered" && !lineIds.has(g.line) ? "no_fact" : g.state === "have_fact" && !fact_ids.length ? "no_fact" : g.state;
    const x = { what: g.what.trim() || asked?.what || "", why: g.why.trim() || asked?.why || "", kind: asked?.kind ?? "unanswered", line, state, fact_ids, fix: g.fix.trim() };
    if (["answered", "on_purpose"].includes(state) || !g.weakens) aside.push(x); else if (gaps.length < MOST) gaps.push(x); else aside.push({ ...x, more: true });
  }
  return { gaps: gaps.map((g, i) => ({ id: `G${i + 1}`, ...g })), aside };
}

// How many words each chapter may grow to close its gaps: { C2: 120 }. Nothing grows without a gap.
export function roomFor(gaps, lines) {
  const most = Math.max(FOR_GAP * 2, Math.round(lines.reduce((n, l) => n + count(l.text), 0) * GROW)), per = Math.min(FOR_GAP, Math.floor(most / Math.max(1, gaps.length))), home = Object.fromEntries(lines.map((l) => [l.id, l.chapter])), out = {};
  for (const g of gaps) out[home[g.line]] = (out[home[g.line]] ?? 0) + per;
  return out;
}

// A chapter after its gaps were closed: a new or changed line that failed the fact-check takes the checker's words, else goes
// back to what it was, else is left out.
export function mended(before, after, verdicts) {
  const was = Object.fromEntries(before.map((l) => [l.id, l])), v = Object.fromEntries(verdicts.map((x) => [x.line_id, x])), bad = new Set(["overstated", "unsupported", "wrong"]);
  return after.flatMap((l) => {
    const old = was[l.id], x = v[l.id]; if (old?.text === l.text) return [{ ...old, fact_ids: l.fact_ids }];
    if (!x || !bad.has(x.verdict)) return [{ ...l, chapter: before[0].chapter }];
    return x.fix ? [{ ...l, chapter: before[0].chapter, text: x.fix, replaced: { verdict: x.verdict, issue: x.issue, was: l.text } }] : old ? [old] : [];
  });
}

// What a check of a finished script costs, about, in dollars. Measured in Dec 2026: $0.14 for 42 lines and 48 facts, $0.12 for 17 and 27.
export const storyPrice = (film) => { const t = (x) => JSON.stringify(x).length / 4, s = t(film.lines.map((l) => l.text)), mid = (2 * s + t(film.facts)) * 5e-6 + 0.1; return { low: +(mid * 0.6).toFixed(2), mid: +mid.toFixed(2), high: +(mid * 1.6).toFixed(2) }; };

export const loadStory = (project) => { const f = path.join(project, "story.json"); return fs.existsSync(f) ? J(f) : null; };
export const saySo = (g) => `Story, ${g.line}: ${g.what}${g.state === "no_fact" ? " Nothing in the facts answers it yet." : ""}${g.fix ? ` · fix: ${g.fix}` : ""}`;
