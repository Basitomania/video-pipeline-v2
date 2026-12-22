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
  return out;
}

export function castNotes(cast, minutes) {
  const most = castMost(minutes); if (!cast || cast.length <= most) return [];
  return [{ line: null, text: `The plan names ${cast.length} people; about ${most} is what ${Math.round(minutes)} minutes can carry. The others can be called by what they are` }];
}

// Everything, for a finished script.
export function retentionNotes({ lines, cast = null }) {
  const first = lines[0]?.chapter, open = lines.filter((l) => l.chapter === first), minutes = lines.reduce((a, l) => a + count(l.text), 0) / PACE / 60;
  return [...openingNotes(open), ...castNotes(cast, minutes), ...endingNotes(lines)];
}
export function retentionOf(project) {
  const J = (f) => { const p = path.join(project, f); return fs.existsSync(p) ? JSON.parse(fs.readFileSync(p, "utf8")) : null; }, lines = J("lines.json");
  return lines?.length ? retentionNotes({ lines, cast: J("outline.json")?.cast ?? null }) : [];
}
export const tellNotes = (notes) => notes.map((n) => `- ${n.line ? `${n.line}: ` : ""}${n.text}.`).join("\n");
