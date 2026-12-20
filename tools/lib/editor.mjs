// The editor's check of a finished film (or a Short), and the lock on Publish: projects/<p>/editor.json.
//
// Two parts. Measured, free: flashes, stray sounds and the like (measure.mjs), with what the render's own check found wrong. Seen,
// paid: Claude looks at every shot beside what is said over it (script-agent/editor.mjs). Each finding is one of
//
//   must    a measured fault. Only a new render takes it away
//   should  somebody has to answer it: change the film, or say why it stays as it is
//   could   a suggestion. Nothing waits for it
//
// A check belongs to one file, so a new render has to be checked again; then only the shots that look or sound different are paid
// for. Publish is open when the file that is there now was seen by the editor and no "must" or unanswered "should" is left.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { printOf } from "./approvals.mjs";
import { ROOT, checkRender } from "./checks.mjs";
import { measure, sameLook } from "./measure.mjs";
import { addNote, look, playing, readNotes } from "./notes.mjs";
import { readEvents } from "./runlog.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f), sha = (x) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 12);
const save = (f, d) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(d, null, 1)); fs.renameSync(`${f}.tmp`, f); };
export class EditorError extends Error {}
const WHAT = /^(film|draft|S\d+)$/;
const known = (what) => { if (!WHAT.test(what ?? "")) throw new EditorError("That is neither the film, its draft nor a Short"); return what; };
const tlOf = (what) => (what === "draft" ? "film" : what); // a draft shows the film's own timeline

// ---------------------------------------------------------------- which file
// The film: the last whole, full-size render the log knows, else the newest one named after the project.
export function filmOf(project) {
  const slug = path.basename(project), dir = path.join(ROOT, "out"), name = new RegExp(`^(\\d+-)?${slug.replace(/[^\w-]/g, "\\$&")}\\.mp4$`);
  const logged = readEvents(project).filter((e) => e.stage === "render" && e.type === "step" && e.out).map((e) => path.join(ROOT, e.out)), loose = has(dir) ? fs.readdirSync(dir).filter((f) => name.test(f)).map((f) => path.join(dir, f)) : [];
  return [...new Set([...logged, ...loose])].filter(has).map((f) => [f, fs.statSync(f).mtimeMs]).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
export function fileOf(project, what = "film") {
  const slug = path.basename(project), f = known(what) === "film" ? filmOf(project) : what === "draft" ? path.join(ROOT, "out", `${slug}.draft.mp4`) : path.join(ROOT, "out", "package", slug, "shorts", `${what}.mp4`);
  return f && has(f) ? f : null;
}
// The timeline moved on after this render: then the file no longer shows the film as it is planned.
export function behind(project, what, file) { const { pub } = playing(project, tlOf(what)), f = path.join(pub, "timeline.json"); return has(f) && fs.statSync(f).mtimeMs > fs.statSync(file).mtimeMs; }

// ---------------------------------------------------------------- the measured part, kept per file
const RULES = 2; // raise it when measure.mjs measures something else: then files are measured again
const scanFile = (project, what) => path.join(project, "runs", "editor", `${what}.json`);
// { key, at, findings, shots: { id: { sum, times, sig } } }, measured once for each file (about 15 s for ten minutes of film).
export async function scan(project, what, file = fileOf(project, what)) {
  if (!file) throw new EditorError("There is no finished file to check yet: render it first");
  const key = printOf(file), f = scanFile(project, file === fileOf(project, what) ? what : "other"), kept = has(f) ? J(f) : null, film = playing(project, tlOf(what)); if (kept?.key === key && kept.rules === RULES) return kept;
  if (!film.tl) throw new EditorError("The preview is being updated. Try again in a moment.");
  const cf = path.join(film.dir, "audio", "captions.json"), wav = path.join(film.dir, "audio", "voice.wav"), { findings, shots } = await measure({ file, tl: film.tl, cap: has(cf) ? J(cf) : null, voice: has(wav) ? wav : null });
  // What the render's own check calls a fault counts as one here. A draft is not held to it.
  const broken = what === "draft" ? [] : checkRender(film.dir, file).filter((c) => c.level === "fail").map((c) => ({ kind: `render ${c.name}`, must: true, shot: null, at: 0, frame: 0, text: `${c.name}: ${c.detail}`, fix: "Render it again" }));
  const d = { key, rules: RULES, at: new Date().toISOString(), findings: [...broken.filter((b) => !(b.kind === "render Length matches the timeline" && findings.some((x) => x.kind === "length"))), ...findings].map((x) => finding("measured", x.must ? "must" : "should", x)), shots: Object.fromEntries(Object.entries(shots).map(([id, sig]) => [id, { ...look(film, id), sig }])) };
  save(f, d); return d;
}
// A finding keeps its name from one check to the next as long as it says the same about the same shot.
export const finding = (by, level, { kind, shot, at, frame, text, fix }) => ({ id: sha([by, kind, shot, by === "eye" ? text : ""]), by, level, kind, shot, at, frame, text, fix });
export const sameShot = (a, b) => !!a && !!b && a.sum === b.sum && sameLook(a.sig, b.sig);

// ---------------------------------------------------------------- what was found, and what you said to it
const file_ = (project) => path.join(project, "editor.json");
export const load = (project) => (has(file_(project)) ? J(file_(project)) : {});
// The check to go on from: the film's and its draft's show the same shots, so the later of the two serves both.
export function lastCheck(project, what) { const d = load(project), list = (what === "film" || what === "draft" ? ["film", "draft"] : [what]).map((w) => d[w]).filter((e) => e?.key); return list.sort((a, b) => b.at.localeCompare(a.at))[0] ?? null; }
// { key, at, file, usd, verdict, opening, ending, shots, findings (the editor's own), said: { id: { why, at, sum } }, notes: { id: "N4" } }
export function keep(project, what, entry) { const d = load(project), was = d[known(what)] ?? {}; d[what] = { ...was, ...entry, said: { ...was.said, ...entry.said }, notes: { ...was.notes, ...entry.notes } }; save(file_(project), d); saveLock(project); return d[what]; }

// Where a film stands: { state, open, why, file, at, verdict, opening, ending, findings: [{ ..., said, note }], must, should }.
//   none  nothing rendered      new  this file was not looked at      open  faults or questions are left      clear  ready
export function reportOf(project, what = "film") {
  const file = fileOf(project, what), e = load(project)[what], sf = scanFile(project, what), m = has(sf) ? J(sf) : null;
  if (!file) return { what, state: "none", open: false, why: what === "draft" ? "There is no draft" : "It is not rendered yet", findings: [], must: 0, should: 0 };
  const key = printOf(file), measured = m?.key === key && m.rules === RULES ? m : null, seen = e?.key === key ? e : null, notes = e?.notes && Object.keys(e.notes).length ? Object.fromEntries(readNotes(project).map((n) => [n.id, n.now])) : {};
  const findings = [...(measured?.findings ?? []), ...(seen?.findings ?? [])].map((x) => { const s = e?.said?.[x.id], holds = s && x.level !== "must" && (!x.shot || s.sum === (measured?.shots[x.shot]?.sum ?? null)), note = e?.notes?.[x.id]; return { ...x, said: holds ? { why: s.why, at: s.at } : null, note: note in notes ? note : null }; })
    .sort((a, b) => ["must", "should", "could"].indexOf(a.level) - ["must", "should", "could"].indexOf(b.level) || a.at - b.at);
  const left = (level) => findings.filter((x) => x.level === level && !x.said).length, must = left("must"), should = left("should"), many = (n, one, more) => `${n} ${n === 1 ? one : more}`;
  const state = !seen || !measured ? "new" : must || should ? "open" : "clear", why = state === "new" ? (seen ? "It has to be measured again, which is free" : e ? "It was rendered again after the editor’s last check" : "The editor has not looked at it yet")
    : state === "open" ? [must && many(must, "fault to fix", "faults to fix"), should && many(should, "point to answer", "points to answer")].filter(Boolean).join(" and ") : "";
  return { what, state, open: state === "clear" && what !== "draft", why, file: path.relative(ROOT, file), at: seen?.at ?? null, usd: seen?.usd ?? null, measured: measured?.at ?? null, before: !seen && !!e, behind: behind(project, what, file), verdict: seen?.verdict ?? "", opening: seen?.opening ?? "", ending: seen?.ending ?? "", findings, must, should };
}
// Your answer to a finding. `stays`: it is right as it is, and why. `back`: take that back. `correct`: make it a note on Corrections.
export function answer(project, what, id, { do: how, why }) {
  const r = reportOf(project, what), x = r.findings.find((f) => f.id === id), d = load(project); if (!x) throw new EditorError("That is not in the editor's report any more");
  const e = (d[what] ??= {}), say = String(why ?? "").replace(/\s+/g, " ").trim();
  if (how === "stays") {
    if (x.level === "must") throw new EditorError("This was measured in the file, so only a new render takes it away");
    if (say.length < 3 || say.length > 300) throw new EditorError("Say in a few words why it stays");
    e.said = { ...e.said, [id]: { why: say, at: new Date().toISOString(), sum: x.shot ? J(scanFile(project, what)).shots[x.shot]?.sum ?? null : null, text: x.text, shot: x.shot } };
  } else if (how === "back") { if (!e.said?.[id]) throw new EditorError("There is nothing to take back"); delete e.said[id]; }
  else if (how === "correct") {
    if (x.note) throw new EditorError(`It is on Corrections already, as ${x.note}`);
    const { tl } = playing(project, tlOf(what)), c = tl?.clips.find((c) => c.id === x.shot), n = addNote(project, { what: tlOf(what), frame: c ? Math.min(c.from + c.frames - 1, Math.max(c.from, x.frame)) : x.frame, text: `${x.text}${/[.!?]$/.test(x.text) ? "" : "."}${x.fix ? ` ${x.fix}${/[.!?]$/.test(x.fix) ? "" : "."}` : ""}`.slice(0, 1000) });
    e.notes = { ...e.notes, [id]: n.id }; save(file_(project), d); saveLock(project); return { note: n.id, shot: n.shot };
  } else throw new EditorError("A finding can stay, be taken back, or become a correction");
  save(file_(project), d); saveLock(project); return { ok: true };
}

// ---------------------------------------------------------------- the lock
const shortsOf = (project) => { const f = path.join(project, "shorts.json"); return has(f) ? J(f).shorts.map((s) => s.id) : []; };
export const locksOf = (project) => Object.fromEntries(["film", ...shortsOf(project)].map((w) => { const { open, why, state } = reportOf(project, w); return [w, { open, why, state }]; }));
// The review pages in out/package/<p>/ are plain files: they read this beside them and hide their copy buttons while it is locked.
export function saveLock(project) { const dir = path.join(ROOT, "out", "package", path.basename(project)); if (has(dir)) fs.writeFileSync(path.join(dir, "lock.js"), `window.LOCK=${JSON.stringify(locksOf(project)).replace(/</g, "\\u003c")};\n`); }
// Which check a file in out/ waits for: null if none.
export function waitsFor(project, rel) {
  const slug = path.basename(project), m = rel.split(path.sep).join("/").match(/^out\/package\/([^/]+)\/(?:shorts\/(S\d+)\.)?/); if (m) return m[1] === slug ? m[2] ?? "film" : null;
  return rel === path.relative(ROOT, filmOf(project) ?? "") ? "film" : null;
}
// In a review page: a line that says why, and no copy buttons, until the check is done. `what` is an expression for the part's name.
export const PAGE_LOCK = `<script>window.locked=(box,what)=>{const l=(window.LOCK||{})[what];if(l&&l.open)return;box.querySelectorAll("button[data-c]").forEach(b=>b.remove());const p=document.createElement("p");p.className="locked";p.textContent="Not ready to publish: "+(l?l.why:"the editor has not looked at it yet")+". See Publish in the Studio.";box.prepend(p)};</script>`;

// ---------------------------------------------------------------- what it did, for the Editor page
const MEASURES = [["render", "The file", "Its length, loudness, peaks and black frames"], ["flash", "Flashes", "Every frame against the ones around it. Old film is left out, because it flickers by itself"], ["still", "Pictures that stand still", "Over 5 seconds without any movement"],
  ["scrap", "Stray sounds", "Sounds of under a fifth of a second with silence on both sides"], ["level", "Uneven lines", "4 dB or more louder or quieter than the usual line"], ["brief", "Words up too briefly", "Over 3.3 words a second, from 8 words up"]];
// { report, measures: [{ id, name, how, found }], shots: [{ id, at, seconds, visual, said, shows, fits, now }], ruled, kept: false for a check made before this was saved }
export function workOf(project, what = "film") {
  const report = reportOf(project, what), e = load(project)[what] ?? {}, { tl } = playing(project, tlOf(what)), seen = report.state !== "new" && report.state !== "none", looked = new Set(e.looked ?? []);
  const said = (c) => (tl.captions ?? []).filter((q) => { const m = (q.start + q.end) / 2; return m >= c.from / tl.fps && m < (c.from + c.frames) / tl.fps; }).map((q) => q.text).join(" ");
  return { report, measures: report.measured ? MEASURES.map(([id, name, how]) => ({ id, name, how, found: report.findings.filter((x) => x.by === "measured" && (id === "render" ? /^(render|length)/.test(x.kind) : x.kind === id)).length })) : [],
    shots: seen && tl ? tl.clips.map((c) => ({ id: c.id, at: +(c.from / tl.fps).toFixed(1), seconds: +(c.frames / tl.fps).toFixed(1), visual: c.visual, said: said(c), shows: e.shows?.[c.id] ?? "", fits: e.fits?.[c.id] ?? null, now: looked.has(c.id) })) : [],
    ruled: seen ? e.ruled ?? [] : [], kept: !!e.ruled };
}
