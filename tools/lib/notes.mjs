// What you saw was wrong while watching: projects/<p>/notes.json, with a picture of each moment in projects/<p>/notes/.
//
//   open    waiting for a fix
//   look    the shot has changed since, or somebody says it is fixed: look again, and say whether it is right now
//   closed  you looked and said so; if the shot changes after that, it asks you to look again
//
// Only you close a note. A note is tied to its shot and to how far into it you were, not to a time of the film, so it stays
// where it belongs when an earlier line gets longer. Written by the Studio and by tools/notes.mjs; read by both.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { filesIn } from "../assemble/segments.mjs";
import { LookError, goodNotes, looksOf, sayLook } from "./looks.mjs";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), sha = (x) => crypto.createHash("sha256").update(x).digest("hex").slice(0, 16);
export class NoteError extends Error {}

const file = (project) => path.join(project, "notes.json");
export const loadNotes = (project) => ({ next: 1, notes: [], done: [], ...(fs.existsSync(file(project)) ? J(file(project)) : {}) });
const save = (project, d) => { fs.writeFileSync(`${file(project)}.tmp`, JSON.stringify(d, null, 1)); fs.renameSync(`${file(project)}.tmp`, file(project)); };

// ---------------------------------------------------------------- the film, or one of its Shorts
// { dir, name, tl, at, scenes }: its folder, its name under remotion/public, and its timeline (null while it is being rebuilt).
export function playing(project, what = "film") {
  if (what !== "film" && !/^S\d+$/.test(what)) throw new NoteError("That is neither the film nor a Short");
  const slug = path.basename(project), name = what === "film" ? slug : `${slug}-${what}`, pub = path.join(ROOT, "remotion", "public", name), f = path.join(pub, "timeline.json");
  let tl = null; try { tl = J(f); } catch { /* not made yet, or being written */ }
  return { dir: what === "film" ? project : path.join(project, "shorts", name), name, pub, tl };
}

const hashes = new Map();
function hashOf(f) { const s = fs.statSync(f), key = `${s.size}-${s.mtimeMs}`, kept = hashes.get(f); if (kept?.key === key) return kept.sum; const sum = sha(fs.readFileSync(f)); hashes.set(f, { key, sum }); return sum; }
// What a shot shows and when: { sum, times }. Times are compared loosely, since a shot that only moved can come out a frame longer.
export function look(film, shot) {
  const c = film.tl?.clips.find((c) => c.id === shot); if (!c) return null;
  const { fps, words, captions } = film.tl, { from, frames, ...rest } = c, times = [frames / fps], timed = /^(at|textAt|until)$/;
  const walk = (v, key) => (Array.isArray(v) ? v.map((x, i) => (typeof x === "number" && (timed.test(key) || (key === "highlight" && i === 4)) ? (times.push(x), "t") : walk(x, key === "highlights" ? "highlight" : key)))
    : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "number" && timed.test(k) ? (times.push(x), "t") : walk(x, k)])) : v);
  const said = (words ?? captions ?? []).filter((q) => { const mid = (q.start + q.end) / 2; return mid >= from / fps && mid < (from + frames) / fps; }).map((q) => q.text).join(" ");
  const files = [...filesIn(c, film.pub)].sort().map((f) => [f, hashOf(path.join(film.pub, f))]);
  return { sum: sha(JSON.stringify([walk(rest, ""), said, files])), times: times.map((t) => +t.toFixed(3)) };
}
export const alike = (a, b) => !!a && !!b && a.sum === b.sum && a.times.length === b.times.length && a.times.every((t, i) => Math.abs(t - b.times[i]) < 0.1);

// ---------------------------------------------------------------- writing them
const words = (t, need = "Say in a few words what is wrong") => { const s = String(t ?? "").replace(/[ \t]+/g, " ").trim(); if (need && s.length < 3) throw new NoteError(need); if (s.length > 1000) throw new NoteError("Keep a note under 1,000 characters"); return s; };
const now = () => new Date().toISOString();

export function addNote(project, { what = "film", frame, text }) {
  const say = words(text), film = playing(project, what); if (!film.tl) throw new NoteError("The preview is being updated. Try again in a second.");
  const f = Math.floor(Number(frame)), c = Number.isFinite(f) && f >= 0 && film.tl.clips.find((c) => f >= c.from && f < c.from + c.frames); if (!c) throw new NoteError("There is no shot at that moment");
  const sf = path.join(film.dir, "scenes.json"), scene = fs.existsSync(sf) ? J(sf).scenes.find((s) => s.id === c.id) : null, d = loadNotes(project), at = f / film.tl.fps;
  const heard = film.tl.captions?.find((q) => q.start <= at && q.end > at)?.text ?? "";
  const n = { id: `N${d.next}`, at: now(), text: say, what, shot: c.id, line: scene?.line_id ?? null, into: +((f - c.from) / film.tl.fps).toFixed(3), heard, state: "open", look: look(film, c.id), log: [] };
  d.next++; d.notes.push(n); save(project, d); return n;
}
function change(project, id, fn) { const d = loadNotes(project), n = d.notes.find((n) => n.id === id); if (!n) throw new NoteError(`There is no note ${id}`); fn(n, d); save(project, d); return n; }
// `close` it is right now; `still` it is not (say more if you like); `reopen` a closed one; `fixed` whoever fixed it asks you to look.
export function answerNote(project, id, { do: what, text }) {
  if (!["close", "still", "reopen", "fixed", "edit", "remove"].includes(what)) throw new NoteError("A note can be closed, kept open, changed or removed");
  if (what === "remove") return change(project, id, (n, d) => { d.notes = d.notes.filter((x) => x !== n); fs.rmSync(path.join(project, "notes", `${id}.jpg`), { force: true }); });
  return change(project, id, (n) => {
    if (what === "edit") { n.text = words(text); return; }
    const say = words(text, what === "fixed" ? "Say in a few words what was changed" : ""), film = playing(project, n.what); if (!film.tl) throw new NoteError("The preview is being updated. Try again in a second.");
    n.state = { close: "closed", still: "open", reopen: "open", fixed: "fixed" }[what]; n.look = look(film, n.shot); n.log.push({ at: now(), what, ...(say ? { text: say } : {}) });
  });
}

// ---------------------------------------------------------------- reading them
// Each note with its state now, why, and where its moment is in the film as it stands: { ..., now, why, frame, time, picture }.
export function readNotes(project) {
  const films = {}, good = goodNotes(project);
  return loadNotes(project).notes.map(({ look: was, ...n }) => {
    const film = (films[n.what] ??= playing(project, n.what)), c = film.tl?.clips.find((c) => c.id === n.shot), changed = !!film.tl && !alike(was, look(film, n.shot)) && !(was === null && !c)
      && !(n.state === "closed" && good.has(n.id)); // you closed it by calling the 3D good: its finished clip is the same picture, not news
    const asks = n.state === "fixed" || changed, why = !asks ? null : film.tl && !c ? "gone" : n.state === "fixed" ? "fixed" : n.state === "closed" ? "again" : "changed";
    const frame = c ? c.from + Math.min(c.frames - 1, Math.round(n.into * film.tl.fps)) : null, pic = path.join(project, "notes", `${n.id}.jpg`);
    return { ...n, now: asks ? "look" : n.state, why, visual: c?.visual ?? null, frame, time: frame == null ? null : +(frame / film.tl.fps).toFixed(2), picture: fs.existsSync(pic) ? Math.round(fs.statSync(pic).mtimeMs) : null };
  });
}
// Your verdict on a 3D shot. "Redo" needs a word about what is wrong, which becomes a note like any other (or goes on the one that is open);
// "good" closes that note.
export function judge3d(project, id, { verdict, text, into, expected, by }) {
  const x = looksOf(project).find((x) => x.id === id), was = x?.said?.note, mine = was && readNotes(project).find((n) => n.id === was && n.now !== "closed"); if (!x) throw new LookError(`${id} is not a 3D shot of this film`);
  // What sayLook refuses (nothing drawn yet, changed since you looked) it has to refuse before a note is written.
  if (verdict !== "redo" || x.state === "draft" || (expected && expected !== x.key)) { sayLook(project, id, { verdict, expected, note: was ?? null, by }); if (mine) answerNote(project, was, { do: "close" }); return { note: null }; }
  const say = words(text), film = playing(project), c = film.tl?.clips.find((c) => c.id === id); if (!c) throw new NoteError("The preview is being updated. Try again in a second.");
  let note = was; if (mine) answerNote(project, was, { do: "still", text: say }); else note = addNote(project, { frame: c.from + Math.max(0, Math.min(c.frames - 1, Math.round((Number(into) || c.frames / film.tl.fps / 2) * film.tl.fps))), text: say }).id;
  sayLook(project, id, { verdict, why: say, expected, note, by }); return { note };
}
export const openNotes = (project) => readNotes(project).filter((n) => n.now !== "closed");

// ---------------------------------------------------------------- what a check says, once you have dealt with it
// Kept by its exact words, so other words ask again: [{ key, text, at }].
export const keyOf = (text) => sha(text);
export function settle(project, text, back = false) {
  const d = loadNotes(project), key = keyOf(text), was = d.done.some((x) => x.key === key);
  if (back !== was) throw new NoteError(back ? "That was already taken back" : "That was already dealt with");
  d.done = back ? d.done.filter((x) => x.key !== key) : [...d.done, { key, text, at: now() }]; save(project, d);
}

// ---------------------------------------------------------------- everything that is not right yet, in one list
// From your notes, the status tool's list, the lines' own notes and the news check. `steps` of the work itself (record, render,
// download) are left out: the Overview leads through those. So is what a line says itself, and a line's note that many share. `done`: you can tick it off, because only you can say it is dealt with.
export function corrections({ notes = [], todo = [], lines = [], news = null, filmed = false, history = [], done = [] }) {
  const out = [], ticked = new Map(done.map((x) => [x.key, x])), settled = [], add = (x) => { const t = x.done && ticked.get(keyOf(x.text)); if (t) settled.push({ ...x, at: t.at }); else out.push(x); };
  for (const n of notes) if (n.now !== "closed") out.push({ kind: "note", id: n.id, level: "fail", text: n.text, note: n });
  for (const t of todo) if (!t.step && !t.line) add({ kind: t.path ? "screen" : "check", id: t.path ? `${t.scene}:${t.path}` : keyOf(t.text), level: t.level, text: t.says ?? t.text, ...(t.scene ? { scene: t.scene } : {}), ...(t.path ? { path: t.path } : {}), ...(t.act ? { act: t.act } : {}), ...(t.read ? { read: history } : {}), done: !!t.done });
  for (const l of lines) l.notes.forEach((n, i) => n.group || out.push({ kind: "line", id: `${l.id}:${n.path ?? i}`, level: n.level, text: n.text, line: l.id, ...(n.path ? { path: n.path } : {}), ...(n.news ? { news: true } : {}) }));
  if (filmed && !news?.fresh) add({ kind: "check", id: "news", level: "warn", act: "check-news", done: true, text: news ? `The news was last checked on ${news.at.slice(0, 10)}, over a week ago` : "What the film says about today has not been checked against the news" });
  else if (filmed && news.edited?.length) add({ kind: "check", id: "news", level: "warn", act: "check-news", done: true, text: `${news.edited.length} ${news.edited.length === 1 ? "line or title" : "lines and titles"} changed since the news check` });
  return { list: out, settled, closed: notes.filter((n) => n.now === "closed") };
}

// The fact-checker's remarks beside the script's lines: [{ line, text }].
export function remarks(markdown) {
  const out = []; let line = null;
  for (const l of markdown.split("\n")) { const m = l.match(/^\*\*(C\d+-L\d+\w*)\*\*/); if (m) line = m[1]; else if (line && /^> (?!Later note)/.test(l)) out.push({ line, text: l.slice(2) }); }
  return out;
}
