// Evidence is shown where it stands: on the real page, with its words marked, and not as text typed on paper or on a dark ground.
//
//   the planner        asks for a page wherever something written is quoted, or a number is printed (run.mjs). Each shot of such a plan
//                      says so: { "page_first": true }. A film planned before this (Dec 2026) has none, and stays as it is.
//   update of the cut  a card whose words or figures stand on a page the film already has is shown on that page instead, and a page you
//                      added yourself gets its marks (usePages, from tools/assemble/plan.mjs). Both are kept with your changes, so Undo
//                      brings the card back, and then it stays a card.
//   what is spoken     a quotation the narrator reads out has its page on screen while it is said, whatever stood there before: a person,
//                      a place, a 3D scene. The planner is asked again when a chapter has one without (run.mjs), and what is left is
//                      listed for every film that is not on YouTube yet (unseenIn).
//   checks             a page that is not there yet is listed, with where to look for it (pageNotes). Until then the cut shows its words
//                      set in type, and says on screen that they are.
//
// A figure that was worked out, or put together from several sources, is printed nowhere: that is what a card is for.
import fs from "node:fs";
import path from "node:path";
import { quotesIn } from "./claims.mjs";
import { editScene, history } from "./edit.mjs";
import { locate, ocrPage } from "../assets/locate.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), read = (f, none) => (fs.existsSync(f) ? J(f) : none);
const norm = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const wordsIn = (s) => String(s ?? "").split(/\s+/).filter((w) => norm(w));
const trim = (s) => s.replace(/^[^\p{L}\p{N}$€£]+|[^\p{L}\p{N}]+$/gu, "");   // "($10,000,000)," is "$10,000,000"
export const CARDS = ["quote_card", "data_card"];
export const wantsPage = (visual) => visual === "document" || CARDS.includes(visual);

// ---------------------------------------------------------------- what a card says, as it is printed
// The numbers in a text; "$10 million", "ten million dollars" and "10,000,000" are the same one. Written out they are read to their
// end: "two hundred and fifty thousand" is one number, and neither 200 nor 50,000.
const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" "), TENS = "twenty thirty forty fifty sixty seventy eighty ninety".split(" "), TIMES = { thousand: 1e3, million: 1e6, billion: 1e9 };
export function valuesIn(text) {
  const out = new Set(), w = String(text ?? "").toLowerCase().replace(/(\d),(?=\d{3})/g, "$1").match(/\d+(?:\.\d+)?|[a-z]+/g) ?? [], number = (x) => ONES.includes(x) || TENS.includes(x);
  let sum = 0, part = null, last = 0;   // last: the size of the word before, so that "one two" is two numbers and "twenty-two" is one
  const close = () => { if (part !== null || sum) out.add(+(sum + (part ?? 0)).toFixed(4)); sum = 0; part = null; last = 0; };
  w.forEach((x, k) => {
    const one = ONES.indexOf(x), ten = TENS.indexOf(x);
    if (/^\d/.test(x)) { close(); part = +x; last = 1; }
    else if (one >= 0) { if (part !== null && !(last === 100 || (last === 10 && one > 0 && one < 10))) close(); part = (part ?? 0) + one; last = 1; }
    else if (ten >= 0) { if (part !== null && last !== 100) close(); part = (part ?? 0) + (ten + 2) * 10; last = 10; }
    else if (x === "hundred" && part !== null && part < 100) { part *= 100; last = 100; }
    else if (x in TIMES && part !== null) { sum += part * TIMES[x]; part = null; last = 100; }
    else if (!(x === "and" && last === 100 && number(w[k + 1]))) close();
  });
  close(); return out;
}
// Where a list of words stands in another: its first place, or -1.
const placeOf = (part, whole) => { const a = part.map(norm), b = whole.map(norm); return a.length ? b.findIndex((_, i) => a.every((w, j) => b[i + j] === w)) : -1; };
// The fewest words that name a number: [from, to), or null. "10" does not name the ten of "10 million": two words more on either side
// have to leave it what it is.
function naming(v, words) {
  const has = (a, b) => valuesIn(words.slice(Math.max(0, a), b).join(" ")).has(v);
  for (let n = 1; n <= 6; n++) for (let i = 0; i + n <= words.length; i++) if (has(i, i + n) && has(i - 2, i + n + 2)) return [i, i + n];
  return null;
}
// One thing a card says, { quote } or { value }, in the words a source uses: { words, around }. `around` has a few words more on both
// sides, to find the right place on a page that says "ten" more than once.
const SIDE = 4, LEAST = 3;
// What was left out ("...") or put in ("[the treaty]") by the researcher is not on the page, so no stretch runs over it.
const stretches = (evidence) => String(evidence ?? "").split(/\.\.\.|…|\[[^\]]*\]|\s\/\s/).map(wordsIn).filter((w) => w.length);
export function printed(want, evidence) {
  for (const w of stretches(evidence)) {
    const q = want.quote ? wordsIn(want.quote) : null, i = q ? placeOf(q, w) : -1, at = q ? (i < 0 ? null : [i, i + q.length]) : naming(want.value, w);
    // A number is marked with what it counts: "six miles", and not "six".
    if (at && !q && /[\p{L}\p{N}]$/u.test(w[at[1] - 1]) && /^\p{L}{4,}/u.test(w[at[1]] ?? "")) at[1]++;
    if (at) return { words: trim(w.slice(...at).join(" ")), around: w.slice(Math.max(0, at[0] - SIDE), at[1] + SIDE).join(" ") };
  }
  return null;
}
// What has to be on the page for it to take the card's place: its quotations, or else its figures. Nothing for a card of plain words.
export function saysOf(scene) {
  const text = scene.on_screen_text ?? [], quotes = [...new Set([...text.flatMap(quotesIn), ...(scene.visual === "quote_card" && scene.quote ? [scene.quote] : [])])];
  return quotes.length ? quotes.map((quote) => ({ quote })) : [...new Set(text.flatMap((t) => [...valuesIn(t)]))].filter((n) => n > 2).map((value) => ({ value }));
}
// All of it from one source: { source, marks }, or null when no source has it all. The same figure can be in two facts and mean two
// things (a price that was allowed, and the price that was paid), so a figure goes only to the page of the fact most like the line.
export function printedIn(scene, line, { facts = [], sources = [] }) {
  const want = saysOf(scene); if (!want.length) return null;
  const ids = scene.fact_ids?.length ? scene.fact_ids : line?.fact_ids ?? []; let cited = ids.map((id) => facts.find((f) => f.id === id)).filter(Boolean);
  const told = new Set(wordsIn(line?.text).map(norm).filter((w) => w.length > 3)), like = (f) => { const c = new Set(wordsIn(f.claim).map(norm)); return [...told].filter((w) => c.has(w)).length; };
  if (want.some((w) => w.value)) { const holds = cited.filter((f) => want.some((w) => printed(w, f.evidence))), most = Math.max(...holds.map(like)); cited = holds.filter((f) => like(f) === most || cited.some((g) => g !== f && like(g) === most && g.source_ids?.some((x) => f.source_ids?.includes(x)))); }
  for (const id of new Set(cited.flatMap((f) => f.source_ids ?? []))) {
    const source = sources.find((s) => s.id === id), marks = want.map((w) => { for (const f of cited) if (f.source_ids?.includes(id)) { const p = printed(w, f.evidence); if (p) return { ...w, ...p }; } return null; });
    if (source && marks.every(Boolean)) return { source, marks };
  }
  return null;
}

// ---------------------------------------------------------------- where it stands on a page
// The boxes of a mark on a page that was read, or null. Its surroundings are looked for first, then fewer of them, on
// either side: print is misread, and a researcher ends a quotation in words of their own.
export function boxesOn(ocr, { words, around }) {
  const w = wordsIn(around), at = placeOf(wordsIn(words), w), n = wordsIn(words).length;
  const tries = []; for (let a = Math.min(SIDE, at); a >= 0; a--) for (let b = Math.min(SIDE, w.length - at - n); b >= 0; b--) if (a + n + b >= LEAST) tries.push([a, b]);
  for (const [a, b] of tries.sort((x, y) => y[0] + y[1] - x[0] - x[1])) {
    const wide = w.slice(at - a, at + n + b);
    const all = locate(ocr, wide.join(" ")); if (!all) continue; if (wide.length === n) return all;
    // Within those lines only the words themselves are marked.
    const top = Math.min(...all.map((b) => b[1])), low = Math.max(...all.map((b) => b[3])), mid = (l) => l.words.reduce((s, x) => s + (x.box[1] + x.box[3]) / 2, 0) / l.words.length;
    const own = locate({ lines: ocr.lines.filter((l) => l.words.length && mid(l) >= top && mid(l) <= low) }, words); if (own) return own;
  }
  return null;
}
// The words of the line that a mark waits for, when they are said in this shot; else "".
export function saidAs(mark, line, starts_at = "") {
  const all = wordsIn(line), from = Math.max(0, placeOf(wordsIn(starts_at), all)), w = all.slice(from), q = mark.quote ? wordsIn(mark.quote).slice(0, 4) : null, i = q ? placeOf(q, w) : -1;
  const at = q ? (i < 0 ? null : [i, i + q.length]) : naming(mark.value, w); return at ? trim(w.slice(...at).join(" ")) : "";
}
// The page that can take a card's place: { id, marks }, or null. Words this few could stand on any page, so it has to be a page of the
// source they are from; a long stretch is the same words wherever it is printed.
const ANYWHERE = 8;
export function pageFor(scene, line, sheet, scenes, assets, readPage) {
  const p = printedIn(scene, line, sheet); if (!p) return null;
  const from = (s) => new Set([...(s.source_ids ?? []), ...(s.fact_ids ?? []).flatMap((id) => sheet.facts.find((f) => f.id === id)?.source_ids ?? [])]), pages = scenes.filter((s) => s.visual === "document" && s.id !== scene.id && assets[s.id]?.images?.length && !assets[s.id].post);
  const own = pages.filter((s) => from(s).has(p.source.id)), rest = p.marks.every((m) => wordsIn(m.quote).length >= ANYWHERE) ? pages.filter((s) => !own.includes(s)) : [];
  for (const s of [...own, ...rest]) {
    const ocr = readPage(assets[s.id].images[0]), found = ocr && p.marks.map((m) => boxesOn(ocr, m)); if (!found?.every(Boolean)) continue;
    // The first is marked in any case; what comes after it only when it is said, or nobody would know when.
    const marks = found.map((boxes, i) => ({ boxes, say: saidAs(p.marks[i], line?.text, scene.starts_at) })).filter((m, i) => !i || m.say);
    return { id: s.id, marks: marks.length > 1 && !marks[0].say ? [marks.find((m) => m.say)] : marks };
  }
  return null;
}

// ---------------------------------------------------------------- what the narrator quotes
// Every quotation in the narration, with the shot that is on screen halfway through it: [{ line, quote, scene }]. One word in quotation
// marks is a name or a doubt, and not a quotation.
export function quotesSaid(scenes, lines) {
  const nth = new Map(lines.map((l, i) => [l.id, i])), from = scenes.filter((s) => nth.has(s.line_id)).map((s) => ({ s, line: nth.get(s.line_id), word: Math.max(0, placeOf(wordsIn(s.starts_at), wordsIn(lines[nth.get(s.line_id)].text))) })).sort((a, b) => a.line - b.line || a.word - b.word);
  return lines.flatMap((line, i) => [...new Set(quotesIn(line.text))].flatMap((quote) => {
    const q = wordsIn(quote), at = placeOf(q, wordsIn(line.text)); if (q.length < 2 || at < 0) return [];
    const mid = at + ((q.length - 1) >> 1); return [{ line, quote, scene: from.filter((x) => x.line < i || (x.line === i && x.word <= mid)).at(-1)?.s ?? null }];
  }));
}
const showsIt = (s) => s.visual === "document" || s.visual === "post" || !!s.post_url;
// The pages that are up while their words are read out: they are the proof of a sentence, not one more thing to read (viewing.mjs).
export const readOutOn = (scenes, lines) => new Set(quotesSaid(scenes, lines).filter((x) => x.scene && showsIt(x.scene)).map((x) => x.scene.id));
// The quotations without their page on screen, though a written source has them: [{ id, line, quote, source, mark }], mark as printed() gives it.
export function unseenIn(scenes, lines, { facts = [], sources = [] }) {
  return quotesSaid(scenes, lines).flatMap(({ line, quote, scene }) => {
    if (!scene || showsIt(scene)) return [];
    const cited = [...new Set([...(line.fact_ids ?? []), ...(scene.fact_ids ?? [])])].map((id) => facts.find((f) => f.id === id)).filter((f) => f && printed({ quote }, f.evidence)), source = cited.flatMap((f) => f.source_ids ?? []).map((id) => sources.find((s) => s.id === id)).find((s) => s && WRITTEN.has(s.kind));
    return source ? [{ id: scene.id, line: line.id, quote, source, mark: printed({ quote }, cited.find((f) => f.source_ids?.includes(source.id)).evidence) }] : [];
  });
}

// ---------------------------------------------------------------- the cut
// Puts cards on their page, and marks pages that came without marks. Returns what it did: [{ id, page }], page null for a page marked.
export function usePages(project, { readPage } = {}) {
  const P = (...a) => path.join(project, ...a), scenes = () => J(P("scenes.json")).scenes, todo = read(P("scenes.json"), { scenes: [] }).scenes.filter((s) => s.page_first && !s.post_url && wantsPage(s.visual)), done = [];
  if (!todo.length || fs.existsSync(P("short.json")) || !fs.existsSync(P("facts.json"))) return done;
  const sheet = J(P("facts.json")), lines = Object.fromEntries(J(P("lines.json")).map((l) => [l.id, l])), assets = () => read(P("assets", "assets.json"), {}), known = new Map();
  const page = (file) => { if (!known.has(file)) { let ocr = null; try { ocr = readPage ? readPage(file) : fs.existsSync(P("assets", file)) ? ocrPage(P("assets", file)) : null; } catch (e) { console.warn(`  ${file} could not be read: ${e.message.split("\n")[0]}`); } known.set(file, ocr); } return known.get(file); };
  // A shot you changed yourself, or brought back as a card, stays as it is.
  const yours = history(project).filter((e) => e.kind === "scene").flatMap((e) => [e.before?.scene, e.after?.scene]).filter(Boolean), touched = (s) => yours.some((y) => y.id === s.id && y.line_id === s.line_id && y.starts_at === s.starts_at);
  for (const s of todo) {
    const a = assets(), mine = a[s.id];
    if (s.visual === "document") {
      if (!mine?.images?.length || mine.post || mine.highlights?.length || !s.quote?.trim()) continue;
      const ocr = page(mine.images[0]), boxes = ocr && locate(ocr, s.quote.replace(/^["“'‘]|["”'’]$/g, "")); if (!boxes) continue;
      editScene(project, s.id, { marks: [{ boxes, say: saidAs({ quote: s.quote }, lines[s.line_id]?.text, s.starts_at) }] }); done.push({ id: s.id, page: null }); continue;
    }
    if (touched(s)) continue;
    const now = scenes(), to = pageFor(s, lines[s.line_id], sheet, now, a, page); if (!to) continue;
    // The page says its own name, as it does where it is shown first.
    editScene(project, s.id, { picture: to.id, visual: "document", marks: to.marks, on_screen_text: (now.find((x) => x.id === to.id).on_screen_text ?? []).filter((t) => !quotesIn(t).length).slice(0, 1) }); done.push({ id: s.id, page: to.id });
  }
  return done;
}

// ---------------------------------------------------------------- what is still to be found
const WRITTEN = new Set(["primary_document", "government", "scholarly", "journalism", "reference"]);
const where = (s) => (s ? `${s.title}${s.scan_url || s.url ? `: ${s.scan_url || s.url}` : ""}` : "");
// [{ id, text }]: pages that are not there, and quotations on a card whose source is something written.
export function pageNotes(project) {
  const P = (...a) => path.join(project, ...a), scenes = read(P("scenes.json"), { scenes: [] }).scenes, assets = read(P("assets", "assets.json"), {}), sheet = read(P("facts.json"), { facts: [], sources: [] }), lines = Object.fromEntries(read(P("lines.json"), []).map((l) => [l.id, l]));
  const notes = scenes.flatMap((s) => {
    if (s.visual === "document" && !assets[s.id]?.images?.length) {
      const ids = [...(s.source_ids ?? []), ...(s.fact_ids ?? []).flatMap((id) => sheet.facts.find((f) => f.id === id)?.source_ids ?? [])], src = [...new Set(ids)].map((id) => sheet.sources.find((x) => x.id === id)).filter(Boolean), look = where(src.find((x) => x.scan_url) ?? src[0]);
      return [{ id: s.id, text: `No page for ${s.asset_needed || "this document"} yet, so its words are set in type. ${look ? `Look in ${look}. ` : ""}Add the page on Downloads, or show something else` }];
    }
    if (!s.page_first || s.visual !== "quote_card" || s.post_url) return [];
    const p = printedIn(s, lines[s.line_id], sheet); if (!p || !WRITTEN.has(p.source.kind)) return [];
    return [{ id: s.id, text: `“${p.marks[0].words}” is on a card, and it is printed in ${where(p.source)}. Add that page to the shot, or keep the card` }];
  });
  // A film that is on YouTube, and a Short, which has no room for a second picture, stay as they are.
  if (fs.existsSync(P("short.json")) || read(P("published.json"), {}).film?.up) return notes;
  // A page the film has already may hold the words too. Only pages that were read before are looked at: a check reads nothing itself.
  const holds = (mark) => scenes.find((s) => { const f = s.visual === "document" && assets[s.id]?.images?.[0], ocr = f && read(P("assets", `${f}.ocr.json`), null); return ocr && boxesOn(ocr, mark); });
  for (const { id, quote, source, mark } of unseenIn(scenes, Object.values(lines), sheet)) {
    if (notes.some((n) => n.id === id)) continue;
    const has = holds(mark), short = wordsIn(quote).length > 12 ? `${wordsIn(quote).slice(0, 12).join(" ")}…` : quote;
    notes.push({ id, text: `The narrator quotes “${short}” and its page is not on screen. ${has ? `The page in ${has.id} has these words: start a new shot at the quotation and show it there` : `Look in ${where(source)}, and show that page from the quotation on`}` });
  }
  return notes;
}
