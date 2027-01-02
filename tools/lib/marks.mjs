// What is marked on a page is what is being said. Three ways it went wrong in one film (Dec 2026): other words of the page were marked
// than the ones read out; a name was marked, and not the claim about it ("does that prove what was said?"); and a page stood there
// whose marked words had nothing to do with the sentence.
//
//   the planner  is told so, and a chapter whose pages mark other words than are read out is planned once more (misreadIn, run.mjs)
//   the checks   say what is left (markNotes)
import fs from "node:fs";
import path from "node:path";
import { quotesSaid, unseenIn } from "./evidence.mjs";

const J = (f, none) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : none);
const norm = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const wordsIn = (s) => String(s ?? "").split(/[\s—–/]+/).filter((w) => norm(w));
// A page that was read by a program has a stray sign at the end of a word here and there ("perpetuityi|").
const alike = (a, b) => a === b || (Math.min(a.length, b.length) > 3 && (a.startsWith(b) || b.startsWith(a)));
const holds = (whole, part) => { const a = wordsIn(part).map(norm), b = wordsIn(whole).map(norm); return a.length > 0 && b.some((_, i) => a.every((w, j) => alike(b[i + j] ?? "", w))); };
const parts = (quote) => String(quote ?? "").split(/…|\.\.\./).map((x) => x.trim()).filter(Boolean);
const marked = (s) => s.visual === "document" && !s.post_url && !!s.quote?.trim();

// The quotations that are read out over a page of theirs on which other words are marked: as unseenIn gives them, with `marked`.
// Where two are read out over one page and it marks the one that is its own, the other is not on that page to be marked.
export function misreadIn(scenes, lines, sheet) {
  const said = quotesSaid(scenes, lines), marks = (scene, quote) => parts(scene.quote).some((p) => holds(p, quote) || holds(quote, p));
  return said.flatMap(({ line, quote, scene }) => {
    if (!scene || !marked(scene) || marks(scene, quote)) return [];
    // Whether a source has them is asked as for a shot without a page.
    const x = unseenIn([{ ...scene, visual: "map" }], [line], sheet).find((x) => x.quote === quote);
    if (x && scene.source_ids?.length && !scene.source_ids.includes(x.source.id) && said.some((o) => o.scene?.id === scene.id && marks(scene, o.quote))) return [];
    return x ? [{ ...x, marked: scene.quote }] : [];
  });
}

// What the narrator says while each shot is up: { scene id: text }.
export function saidOver(scenes, lines) {
  const nth = new Map(lines.map((l, i) => [l.id, i])), words = lines.map((l) => l.text.split(/\s+/).filter(Boolean)), out = {};
  const at = scenes.filter((s) => nth.has(s.line_id)).map((s) => { const i = nth.get(s.line_id), a = wordsIn(s.starts_at).map(norm), b = words[i].map(norm).filter(Boolean); return { s, i, w: Math.max(0, a.length ? b.findIndex((_, k) => a.every((x, j) => b[k + j] === x)) : 0) }; }).sort((a, b) => a.i - b.i || a.w - b.w);
  at.forEach((x, k) => { const end = at[k + 1] ?? { i: lines.length, w: 0 }; let text = []; for (let i = x.i; i < lines.length && (i < end.i || (i === end.i && end.w > 0)); i++) text.push(...words[i].slice(i === x.i ? x.w : 0, i === end.i ? end.w : undefined)); out[x.s.id] = text.join(" "); });
  return out;
}
const SMALL = new Set("the a an of and or in on at to for by with from that this it its is are was were be been has have had not no as but his her their they he she we our which who will would shall should may".split(" "));
const stems = (t) => new Set(wordsIn(t).map(norm).filter((w) => !SMALL.has(w) && (w.length > 2 || /\d/.test(w))).map((w) => w.match(/^\d+/)?.[0] ?? w.slice(0, 5)));   // "the 4th" is "March 4"
const NAME = 6;   // words; a longer stretch says something, however many capitals it has
const onlyName = (p) => { const w = wordsIn(p); return w.length > 1 && w.length <= NAME && w.every((x) => /^[^\p{L}]*\p{Lu}/u.test(x) || SMALL.has(norm(x))); };
// `yours`: the shots whose marks you chose yourself. What they prove in other words is for you to say.
const SIGNED = /\b(sign(s|ed|ing|ature|atures)?|names?|initials?)\b/i;   // then a name is the point
export function markNotes(scenes, lines, sheet, yours = new Set()) {
  const out = misreadIn(scenes, lines, sheet).map((x) => ({ id: x.id, text: `The narrator reads “${x.quote}” while other words are marked on the page; mark those` })), over = saidOver(scenes, lines), done = new Set(out.map((n) => n.id)), read = new Set(quotesSaid(scenes, lines).map((x) => x.scene?.id));
  for (const s of scenes) {
    if (!marked(s) || done.has(s.id) || !over[s.id]) continue; const p = parts(s.quote);
    if (p.every(onlyName) && !read.has(s.id) && !SIGNED.test(over[s.id])) { out.push({ id: s.id, text: `Only a name is marked (“${p.join("”, “")}”); mark the words that say it, as they are spoken` }); continue; }
    if (yours.has(s.id)) continue; const told = stems(over[s.id]), own = [...stems(s.quote)]; if (own.length > 2 && !own.some((w) => told.has(w))) out.push({ id: s.id, text: `None of the words marked on the page (“${wordsIn(s.quote).slice(0, 10).join(" ")}${wordsIn(s.quote).length > 10 ? "…" : ""}”) is said while it is up; mark what is being said, or bring the page in where it is` });
  }
  return out;
}
export function marksOfFilm(project) {
  const P = (...a) => path.join(project, ...a); if (fs.existsSync(P("short.json")) || J(P("published.json"), {}).film?.up || !fs.existsSync(P("facts.json"))) return [];
  const scenes = J(P("scenes.json"), { scenes: [] }).scenes, planned = J(P("scenes.plan.json"), null)?.scenes, was = planned && Object.fromEntries(planned.map((s) => [s.id, s.quote ?? ""]));
  return markNotes(scenes, J(P("lines.json"), []), J(P("facts.json"), {}), new Set(was ? scenes.filter((s) => was[s.id] !== (s.quote ?? "")).map((s) => s.id) : []));
}
