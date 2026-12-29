// Will people stay? What can be measured in the words alone, for free. The fact checks ask whether a line is true and the
// story checks whether the film is whole; a film can pass both and still lose people in the first half minute. Panama
// (Dec 2026) asked its question after a minute of dates, prices and treaty wording, kept its best scene for the second half,
// named eleven people in ten minutes, and announced its own ending by asking the question again.
//
// The writer is told the same numbers (run.mjs, style-guide.md); what slips through goes to the editor who polishes the
// chapter, and what is left after that is listed on Corrections. Nothing here stops a film.
import fs from "node:fs";
import path from "node:path";
import { numbersIn } from "./shorts.mjs";

const PACE = 2.15;                                           // words a second with the pauses in it, measured on finished videos (Panama and its Shorts: 2.08 to 2.21)
export const HOOK_SECONDS = 30;                              // where most of those who leave have left
export const OPENING = { min: 110, max: 160, figures: 4 };   // words in the cold open; figures a listener can take in during the hook
export const LAST_SENTENCE = 14;                             // words
// "These papers don't say" is honest, and no place to stop: whoever hears it last goes away with the film's gap and not its answer.
const LIMIT = /\b((papers?|records?|files?|documents?|sources?|cables?|archives?|letters?|nothing|nobody|no one|none|we)\b[^.?!]{0,40}\b(do not|don['’]t|does not|doesn['’]t|did not|didn['’]t|cannot|can['’]t|never|may never|will never|ever)\b[^.?!]{0,20}\b(say|says|said|tell|tells|show|shows|know|known|knows|explain|explains|prove|proves|record|recorded)|(nobody|no one) knows|(is|are|remains?|stays?) (still )?(unknown|unclear|a mystery))\b/i;
export const hookWords = Math.round(HOOK_SECONDS * PACE);
// People a film can name before they run together: about one for every two minutes.
export const castMost = (minutes) => Math.min(10, Math.max(4, Math.round(minutes / 2) + 2));

const count = (s) => s.split(/\s+/).filter(Boolean).length;
// "6:40 p.m. In" and "Mr. Hay" are not ends of sentences; a missed one only makes a sentence longer.
const sentences = (t) => t.replace(/\b(Mr|Mrs|Dr|St|No|U\.S|[ap]\.m)\. /g, "$1 ").split(/(?<=[.?!]['"’”]?)\s+/).filter(Boolean);
// "The price?" and "Signing for Panama?" are turns of speech, not the question of the film.
const asks = (s) => /\?['"’”]?$/.test(s) && count(s) >= 6;
const RECAP = /^(so,? (how|who|why|what|where)\b.*\?|in (conclusion|summary)\b|to (sum up|recap)\b|let['’]s recap\b|as we['’]ve seen\b)/i;

// The cold open: [{ line, text }].
export function openingNotes(lines) {
  const out = [], said = []; let n = 0, asked = null;
  for (const l of lines) for (const s of sentences(l.text)) { n += count(s); said.push(...s.split(/\s+/)); if (!asked && asks(s)) asked = { line: l.id, at: n }; }
  if (!lines.length) return out;
  if (!asked) out.push({ line: lines[0].id, text: "The opening never asks the question of the film out loud" });
  else if (asked.at > hookWords + 5) out.push({ line: asked.line, text: `The question of the film is asked after about ${Math.round(asked.at / PACE)} seconds; ask it within ${HOOK_SECONDS}` });
  const figures = [...numbersIn(said.slice(0, hookWords).join(" "))].filter((x) => x > 2);
  if (figures.length > OPENING.figures) out.push({ line: lines[0].id, text: `${figures.length} dates and figures in the first ${HOOK_SECONDS} seconds (${figures.join(", ")}); keep the ones the scene needs, at most ${OPENING.figures}` });
  return out;
}

// The end. `lines` is the whole film: only its last part can sound like an ending.
export function endingNotes(lines) {
  const total = lines.reduce((a, l) => a + count(l.text), 0), out = []; let n = 0;
  for (const l of lines) { if (n > total * 0.6) for (const s of sentences(l.text)) if (RECAP.test(s)) out.push({ line: l.id, text: `“${s}” tells people the film is over; give the answer as the last turn of the story instead` }); n += count(l.text); }
  const last = lines.length ? sentences(lines.at(-1).text).at(-1) : ""; if (count(last) > LAST_SENTENCE) out.push({ line: lines.at(-1).id, text: `The last sentence is ${count(last)} words; end on ${LAST_SENTENCE} or fewer` });
  for (const l of lines.slice(-2)) for (const s of sentences(l.text)) if (LIMIT.test(s)) out.push({ line: l.id, text: `“${s}” leaves the film open at its very end; say it before the answer, and end on what is known` });
  return out;
}

// "Remember that line. It comes back." works once. Every chapter is written on its own, so without a limit a film says it in each of them.
export const SIGNPOSTS = 2;                                  // the most a film may have; one is the usual
const SIGNPOST = /^(?:(?:now|so|and|but|please),? )*(?:remember|don['’]t forget|you['’]ll (?:want|need) to remember|hold (?:on to|onto|that|this|those|these|both)|note (?:that|this|the)|(?:keep|bear)\b.*\bin mind)\b/i;
// The lines that tell people to remember something: [{ line, text }], one for each line.
export const signpostsIn = (lines) => lines.flatMap((l) => { const s = sentences(l.text).find((x) => SIGNPOST.test(x)); return s ? [{ line: l.id, text: s }] : []; });
export function signpostNotes(lines) {
  const all = signpostsIn(lines);
  return all.slice(SIGNPOSTS).map((s, i) => ({ line: s.line, text: `“${s.text}” is time ${SIGNPOSTS + 1 + i} that the film tells people to remember something (also ${all.slice(0, SIGNPOSTS + i).map((x) => x.line).join(", ")}); once is enough, ${SIGNPOSTS} is the most. Cut it: name the detail again where it matters` }));
}

// ---------------------------------------------------------------- the shape of the story
// Three habits of the films in this field that hold people longest (ten channels, Dec 2026): the official version told fairly before it
// is broken, one pattern shown early and met again, and chapters that end on what went wrong. The last is the writer's: nothing measures it.
// An official version or a pattern that no fact records was made up: it leaves the plan. A pattern takes two cases.
export function groundedPlan(plan, ids) {
  const has = new Set(ids), real = (l) => (l ?? []).filter((id) => has.has(id)), said = real(plan.official?.fact_ids), broken = real(plan.official?.broken_by).filter((id) => !said.includes(id));
  const cases = (plan.pattern?.cases ?? []).map((c) => ({ ...c, fact_ids: real(c.fact_ids) })).filter((c) => c.fact_ids.length && plan.chapters.some((x) => x.id === c.chapter));
  return { ...plan, official: plan.official?.account && said.length && broken.length ? { ...plan.official, fact_ids: said, broken_by: broken } : null, pattern: plan.pattern?.what && cases.length > 1 ? { ...plan.pattern, cases } : null };
}
// Is it told in that order? The opening may show what does not fit: that is its question.
export function officialNotes(official, lines) {
  if (!official) return [];
  const cites = (l, ids) => (l.fact_ids ?? []).some((id) => ids.includes(id)), told = lines.findIndex((l) => cites(l, official.fact_ids)), breaks = lines.findIndex((l) => l.chapter !== lines[0]?.chapter && cites(l, official.broken_by));
  if (told < 0) return [{ line: null, text: `The official version is never told (${official.fact_ids.join(", ")}); tell it fairly before the evidence against it` }];
  if (breaks < 0) return lines.some((l) => cites(l, official.broken_by)) ? [] : [{ line: lines[told].id, text: `The official version is told and nothing answers it (${official.broken_by.join(", ")})` }];
  return breaks < told ? [{ line: lines[breaks].id, text: `This breaks the official version before ${lines[told].id} has told it; tell it first` }] : [];
}
export function patternNotes(pattern, lines) {
  if (!pattern) return [];
  const chapters = [...new Set(lines.map((l) => l.chapter))], at = pattern.cases.map((c) => lines.findIndex((l) => l.chapter === c.chapter && (l.fact_ids ?? []).some((id) => c.fact_ids.includes(id)))), first = at.find((i) => i >= 0);
  const lost = pattern.cases.filter((_, i) => at[i] < 0).map((c) => ({ line: null, text: `The pattern is not met again in ${c.chapter} as planned: ${c.what}` }));
  return first != null && first >= lines.length / 2 && chapters.length > 2 ? [{ line: lines[first].id, text: "The pattern of the story is first shown in its second half; show the first case early" }, ...lost] : lost;
}

export function castNotes(cast, minutes) {
  const most = castMost(minutes); if (!cast || cast.length <= most) return [];
  return [{ line: null, text: `The plan names ${cast.length} people; about ${most} is what ${Math.round(minutes)} minutes can carry. The others can be called by what they are` }];
}

// Everything, for a finished script.
export function retentionNotes({ lines, cast = null, official = null, pattern = null }) {
  const first = lines[0]?.chapter, open = lines.filter((l) => l.chapter === first), minutes = lines.reduce((a, l) => a + count(l.text), 0) / PACE / 60;
  return [...openingNotes(open), ...castNotes(cast, minutes), ...signpostNotes(lines), ...officialNotes(official, lines), ...patternNotes(pattern, lines), ...endingNotes(lines)];
}
export function retentionOf(project) {
  const J = (f) => { const p = path.join(project, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null; }, lines = J("lines.json"), { cast = null, official = null, pattern = null } = J("outline.json") ?? {};
  return lines?.length ? retentionNotes({ lines, cast, official, pattern }) : [];
}
export const tellNotes = (notes) => notes.map((n) => `- ${n.line ? `${n.line}: ` : ""}${n.text}.`).join("\n");
