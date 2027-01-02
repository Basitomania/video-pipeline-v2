// A film keeps showing something new: no photo twice, no person's portrait for every line about them, and a last picture that has not
// been seen before. One film (Dec 2026) had the same face on eight shots and the same photo in up to three, and was sent back for it.
//
//   the planner   is told who was met in an earlier chapter (metBefore), and shows a face when it is new; the shots with a face that is
//                 not new are the first to be staged in 3D (facesAgain, run.mjs)
//   the search    does not pick a photo that another shot has already (freshPick, from tools/assets/search.mjs)
//   the checks    say what still comes back (varietyNotes): advice, nothing here stops a film
//
// A page may come back for another of its sentences, and a map or a 3D set has checks of its own (coverage.mjs).
import fs from "node:fs";
import path from "node:path";
import { PHOTOS } from "./labels.mjs";

const J = (f, none) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : none);
export const PERSON = 2;   // photos of one person a film may have; more only show that nothing better was looked for

// ---------------------------------------------------------------- who is meant
// The words a person is known by: the last of the name ("Moreau"), or any of a long one ("Ana Maria Ruiz Soto" is Ana, or Soto).
const TITLES = new Set("the sir lord lady king queen president general admiral colonel captain minister van von bin ibn der del las los".split(" "));
export function keysOf(name) {
  const w = String(name).split(/[^\p{L}'’-]+/u).filter((x) => /^\p{Lu}/u.test(x) && !TITLES.has(x.toLowerCase())); if (!w.length) return String(name).split(/\s+/).filter((x) => /^\p{Lu}/u.test(x));
  return w.length > 2 ? w.filter((x) => x.length > 3) : [w.at(-1)];
}
// Words that stand before a surname without being a first name: how a sentence or a caption starts, and offices.
const BEFORE = new Set("and but then when while after before as so in on at for with by from now later photo photograph portrait picture painting print cartoon newsreel film mr mrs ms dr senator secretary judge justice governor mayor ambassador prime chancellor".split(" "));
// Somebody else may share one of those words: a first name is not theirs before another surname, nor a surname after another first name.
export function names(text, name) {
  const own = new Set(String(name).split(/[^\p{L}'’-]+/u)), last = String(name).split(/[^\p{L}'’-]+/u).filter(Boolean).at(-1), keys = new Set(keysOf(name));
  const w = String(text ?? "").split(/\s+/).map((x) => ({ x: x.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "").replace(/['’]s$/, ""), ends: /[,;:.!?)]$/.test(x) && !/^\p{Lu}\.$/u.test(x) || /['’]s$/.test(x) }));
  const other = (n) => !!n?.x && /^\p{Lu}\p{Ll}/u.test(n.x) && !own.has(n.x) && !TITLES.has(n.x.toLowerCase()) && !BEFORE.has(n.x.toLowerCase());
  // An initial between two names belongs to them: "Mary B. Hale".
  const next = (i, d) => { let j = i + d; if (/^\p{Lu}$/u.test(w[j]?.x ?? "")) j += d; return w[j]; };
  return w.some(({ x, ends }, i) => keys.has(x) && (x === last ? i === 0 || w[i - 1].ends || !other(next(i, -1)) : ends || !other(next(i, 1))));
}
// The people of the outline's cast that the film has named before this chapter: their faces are not new any more.
export const metBefore = (cast, chapters, id, linesOf) => { const before = chapters.slice(0, chapters.findIndex((c) => c.id === id)).flatMap(linesOf).map((l) => l.text).join(" "); return (cast ?? []).filter((p) => names(before, p.name)).map((p) => p.name); };

// The photo shots that show somebody the film has shown already, by what they ask for: the first to become a 3D scene or something else.
export function facesAgain(scenes, cast) {
  const seen = new Set(), out = new Set();
  for (const s of scenes) if (PHOTOS.includes(s.visual)) for (const p of cast ?? []) if (names(`${s.asset_needed ?? ""} ${s.asset_query ?? ""}`, p.name)) { if (seen.has(p.name)) out.add(s.id); seen.add(p.name); }
  return out;
}

// ---------------------------------------------------------------- the search
// Which of the found pictures a shot gets: the first that may be fetched and that no other shot has. Where there is only that one, it
// stays, and the checks say so. `taken`: a set of addresses.
export function freshPick(found, taken) {
  const may = found.map((f, i) => ({ f, i })).filter(({ f }) => !f.by_hand); return (may.find(({ f }) => !taken.has(f.url)) ?? may[0])?.i ?? null;
}

// ---------------------------------------------------------------- the checks
const few = (l) => `${l.slice(0, 6).join(", ")}${l.length > 6 ? ` and ${l.length - 6} more` : ""}`;
// `scenes` in the order of the film; `assets` as in assets.json; `printOf(file)`: the same for two files with the same picture in them.
// Returns [{ id, text }], each at the later shot, which is the one to change.
export function varietyNotes(scenes, assets = {}, cast = [], printOf = (f) => f) {
  const out = [], by = new Map(), last = scenes.at(-1), said = new Set(), wants = Object.fromEntries(scenes.map((s) => [s.id, s]));
  const photo = (s) => PHOTOS.includes(s.visual), film = (s) => !!assets[s.id]?.video || !!s.footage_film;
  for (const s of scenes) if (photo(s) && !film(s)) for (const f of assets[s.id]?.images ?? []) { const k = printOf(f); by.set(k, [...new Set([...(by.get(k) ?? []), s.id])]); }
  for (const ids of by.values()) if (ids.length > 1) {
    const end = ids.at(-1) === last?.id; said.add(ids.at(-1));
    out.push({ id: ids.at(-1), text: end ? `The film ends on a photo it has shown before (${few(ids.slice(0, -1))}); end on a new picture` : `The same photo is in ${few(ids)}; show something else in all but one` });
  }
  // What a photo shows is what was asked for, unless you gave the shot another picture: then it is that shot's, or not known.
  const asked = (s) => { const f = assets[s.id]?.images?.[0]; if (!f) return s; if (f.includes(".own")) return null; return wants[f.replace(/\.[^.]+$/, "")] ?? null; };
  const faces = scenes.map((s) => { const a = photo(s) ? asked(s) : null; return a ? (cast ?? []).filter((p) => names(`${a.asset_needed ?? ""} ${a.asset_query ?? ""}`, p.name)).map((p) => p.name) : []; });
  for (const { name } of cast ?? []) {
    const at = scenes.filter((_, i) => faces[i].includes(name)).map((s) => s.id), pair = scenes.findIndex((s, i) => i && faces[i].includes(name) && faces[i - 1].includes(name));
    if (at.length > PERSON) out.push({ id: at.at(-1), text: `${at.length} shots show ${name} (${few(at)}); ${PERSON} are enough. Show what the words tell: the place, the paper, what was done, or a 3D scene` });
    else if (pair > 0 && !said.has(scenes[pair].id)) out.push({ id: scenes[pair].id, text: `${name} is shown twice in a row (${scenes[pair - 1].id}, ${scenes[pair].id}); show what the words tell in one of them` });
  }
  return out;
}
// For a film as it stands. One that is on YouTube, and a Short, which is made of the film's own pictures, are left alone.
export function varietyOf(project) {
  const P = (...a) => path.join(project, ...a); if (fs.existsSync(P("short.json")) || J(P("published.json"), {}).film?.up) return [];
  const prints = new Map(), sizes = new Map(), file = (f) => P("assets", f), assets = J(P("assets", "assets.json"), {}), size = (f) => { if (!sizes.has(f)) sizes.set(f, fs.existsSync(file(f)) ? fs.statSync(file(f)).size : null); return sizes.get(f); };
  // Two files are the same picture when every byte is; only files of one length are read for it.
  const print = (f) => {
    if (prints.has(f)) return prints.get(f); const n = size(f); let same = f;
    if (n) for (const [g, p] of prints) if (size(g) === n && fs.readFileSync(file(g)).equals(fs.readFileSync(file(f)))) { same = p; break; }
    prints.set(f, same); return same;
  };
  return varietyNotes(J(P("scenes.json"), { scenes: [] }).scenes, assets, J(P("outline.json"), {}).cast ?? [], print);
}
