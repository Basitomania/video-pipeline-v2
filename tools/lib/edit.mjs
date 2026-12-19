// Changes to a project by hand: a line's words, a scene's picture. Each one is checked, saved everywhere the words are
// kept, and noted in projects/<p>/edits.jsonl with what was there before, so it can be undone. Used by the Studio app.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { numbersIn, quotesIn } from "./shorts.mjs";
import { SETS } from "../render3d/clips.mjs";
import { checkScreen, isRight, loadRight, loadScreen, markOf, saveRight } from "./onscreen.mjs";
import { capture, ensurePlan } from "./overrides.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
// Whole or not at all: a half-written scenes.json would lose the film's plan.
export const save = (f, data) => { fs.writeFileSync(`${f}.tmp`, typeof data === "string" ? data : JSON.stringify(data, null, 2)); fs.renameSync(`${f}.tmp`, f); };
const flat = (s) => String(s ?? "").toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
const bare = (s) => flat(s).replace(/'/g, "");
export class EditError extends Error {}

// ---------------------------------------------------------------- what a line may not do
// A number or quotation its facts do not hold, a fact that is not there, a picture waiting for words that are gone.
// The first two can be mistaken (a number worked out from two dates): those have a path, and you can say they are right.
export function checkLine(line, facts, scenes) {
  const out = [], byId = Object.fromEntries(facts.map((f) => [f.id, f])), cited = (line.fact_ids ?? []).map((id) => byId[id]).filter(Boolean);
  const missing = (line.fact_ids ?? []).filter((id) => !byId[id]);
  if (missing.length) out.push({ level: "fail", text: `Cites ${missing.join(", ")}, which is not in the fact sheet` });
  if (cited.length) {
    const ground = cited.map((f) => `${f.claim} ${f.evidence} ${f.when} ${f.note}`).join(" "), known = numbersIn(ground);
    const odd = [...numbersIn(line.text)].filter((n) => n > 2 && !known.has(n));
    if (odd.length) out.push({ level: "warn", path: "numbers", item: odd.join(", "), text: `${odd.join(", ")} ${odd.length > 1 ? "are" : "is"} in none of its facts. Worked out, or wrong?` });
    for (const q of quotesIn(line.text)) if (!bare(ground).includes(bare(q))) out.push({ level: "warn", path: `quote:${q}`, item: `‘${q}’`, text: `‘${q}’ is not word for word in its facts` });
  }
  // The planner tries the whole phrase, then its first long word (plan.mjs startOf); a warning only when both are gone.
  const gone = (say) => !bare(line.text).includes(bare(say)) && !bare(line.text).split(" ").includes(bare(say).split(" ").find((w) => w.length > 4));
  for (const s of scenes.filter((s) => s.line_id === line.id && s.starts_at)) if (gone(s.starts_at)) out.push({ level: "warn", scene: s.id, text: `${s.id} waits for “${s.starts_at}”, which the line no longer says. It will start with the line.` });
  return out;
}
// Changes when the line, the facts it cites or what those facts say change: then what you said no longer holds.
const lineMark = (line, facts) => crypto.createHash("sha256").update(JSON.stringify([line.text, (line.fact_ids ?? []).map((id) => { const f = facts.find((f) => f.id === id); return [id, f?.claim, f?.evidence, f?.when, f?.note]; })])).digest("hex").slice(0, 16);
// The same, without what you said is right; that is listed apart: { notes, right: [{ path, item, why, at }] }.
export function readLine(line, facts, scenes, right = []) {
  const mark = lineMark(line, facts), said = (n) => n.path && right.find((r) => r.line === line.id && r.path === n.path && r.mark === mark), all = checkLine(line, facts, scenes);
  return { notes: all.filter((n) => !said(n)), right: all.flatMap((n) => { const r = said(n); return r ? [{ path: n.path, item: n.item, why: r.why, at: r.at }] : []; }) };
}
function lineOf(project, id) {
  const P = (f) => path.join(project, f), line = J(P("lines.json")).find((l) => l.id === id); if (!line) throw new EditError(`There is no line ${id}`);
  return { line, facts: J(P("facts.json")).facts, right: loadRight(project, "script") };
}
export function sayLineRight(project, id, { path: at, why }) {
  const reason = text(why ?? "", 300, "Why it is right"); if (reason.length < 3) throw new EditError("Say in a few words how you know it is right");
  const { line, facts, right } = lineOf(project, id), n = readLine(line, facts, [], right).notes.find((x) => x.path && x.path === at);
  if (!n) throw new EditError("That note is gone: the line or its facts have changed");
  saveRight(project, [...right.filter((r) => r.line !== id || r.path !== at), { line: id, path: at, text: n.item, mark: lineMark(line, facts), why: reason, at: new Date().toISOString() }], "script");
}
export function takeBackLineRight(project, id, at) {
  const { line, facts, right } = lineOf(project, id); if (!readLine(line, facts, [], right).right.some((r) => r.path === at)) throw new EditError("That was already taken back");
  saveRight(project, right.filter((r) => r.line !== id || r.path !== at), "script");
}

// ---------------------------------------------------------------- one line
// The words live in lines.json (what is recorded), narration.txt, and the script agent's own files, so that
// rebuilding from those ("--from report") keeps the edit.
function writeLine(project, id, next) {
  const P = (...a) => path.join(project, ...a), lines = J(P("lines.json")), line = lines.find((l) => l.id === id);
  const was = line.text; Object.assign(line, next); save(P("lines.json"), lines);
  save(P("narration.txt"), lines.map((l) => l.text).join("\n\n") + "\n");
  const dir = line.chapter ? P("chapters", line.chapter) : null;
  for (const [words, verdicts] of [["polished.json", "polish-check.json"], ["story.json", "story-check.json"]]) if (dir) {
    const f = path.join(dir, words), check = path.join(dir, verdicts);
    if (fs.existsSync(f)) { const d = J(f), l = d.lines?.find((l) => l.id === id); if (l) { Object.assign(l, next); save(f, d); } }
    if (fs.existsSync(check)) { const d = J(check), l = d.lines?.find((l) => l.line_id === id); if (l) { Object.assign(l, { verdict: "supported", issue: "", fix: "" }); save(check, d); } }
  }
  if (fs.existsSync(P("script.json"))) { const d = J(P("script.json")); for (const c of d.chapters ?? []) for (const l of c.lines ?? []) if (l.id === id) Object.assign(l, next); save(P("script.json"), d); }
  if (fs.existsSync(P("script.md")) && next.text) { const s = fs.readFileSync(P("script.md"), "utf8"), a = `**${id}** ${was}`; if (s.includes(a)) save(P("script.md"), s.replace(a, () => `**${id}** ${next.text}`)); }
}
export function editLine(project, id, { text, fact_ids }) {
  const lines = J(path.join(project, "lines.json")), line = lines.find((l) => l.id === id);
  if (!line) throw new EditError(`There is no line ${id}`);
  const next = { text: String(text ?? line.text).replace(/\s+/g, " ").trim(), fact_ids: fact_ids ?? line.fact_ids ?? [] };
  if (!next.text) throw new EditError("A line cannot be empty. To drop it, shorten the line before it instead.");
  if (next.text.length > 1200) throw new EditError("That line is over 1,200 characters. Split it.");
  if (!Array.isArray(next.fact_ids) || next.fact_ids.some((x) => !/^F\d+$/.test(x))) throw new EditError("Facts are named F1, F2, ...");
  const before = { text: line.text, fact_ids: line.fact_ids ?? [] };
  if (JSON.stringify(before) === JSON.stringify(next)) return false;
  ensurePlan(project); writeLine(project, id, next); note(project, { kind: "line", id, before, after: next }); return true;
}

// ---------------------------------------------------------------- one scene
const CARDS = ["data_card", "timeline", "title_card", "quote_card"];
// What a scene can be shown as, given what it has: cards always; the others only with their picture or plan.
export function visualsFor(scene, asset) {
  const has = !!asset?.images?.length;
  return [...new Set([scene.visual, ...(has ? ["archive_photo", "document"] : []), ...(scene.scene3d ? ["scene3d"] : []), ...(scene.map ? ["map"] : []), ...(scene.city ? ["city"] : []), ...(scene.board ? ["board"] : []), ...(scene.org ? ["org_chart"] : []), "scene3d", ...CARDS])];
}
const text = (v, n, what) => { if (typeof v !== "string" || v.length > n) throw new EditError(`${what}: up to ${n} characters`); return v.trim(); };
function clean3d(x) {
  if (!SETS[x?.set]) throw new EditError(`3D set: one of ${Object.keys(SETS).join(", ")}`);
  const set = SETS[x.set], out = { set: x.set };
  if (x.view) { if (!set.views[x.view]) throw new EditError(`${x.set} has no view called ${x.view}`); if (set.needs?.[x.view] && !set.needs[x.view](x)) throw new EditError(`The ${x.view} view does not suit this scene: it would hide the people in it`); out.view = x.view; }
  for (const [k, allowed] of Object.entries(set.options ?? {})) if (x[k] != null) { if (!allowed.includes(x[k])) throw new EditError(`${k}: one of ${allowed.join(", ")}`); out[k] = x[k]; }
  for (const k of ["date", "place", "figure"]) if (x[k]) out[k] = text(x[k], 80, k);
  if (x.lines) out.lines = x.lines.slice(0, 3).map((l) => text(l, 60, "line under the figure")).filter(Boolean);
  if (x.set === "study") { if (x.people != null) out.people = !!x.people; if (x.shot) out.shot = x.shot === "page" ? "page" : "wide"; if (x.paper) out.paper = text(x.paper, 20, "page"); }
  if (["warship", "harbour"].includes(x.set) && x.ships != null) out.ships = Math.min(3, Math.max(1, Math.round(Number(x.ships) || 1)));
  if (x.variant != null) out.variant = Number(x.variant) || 0;
  if (x.look === "clean") out.look = "clean";
  return out;
}
export function editScene(project, id, patch) {
  const sf = path.join(project, "scenes.json"), af = path.join(project, "assets", "assets.json"), doc = J(sf), i = doc.scenes.findIndex((s) => s.id === id);
  if (i < 0) throw new EditError(`There is no scene ${id}`);
  const was = doc.scenes[i], assets = fs.existsSync(af) ? J(af) : {}, ids = new Set(doc.scenes.map((s) => s.id)), s = { ...was };
  const unknown = Object.keys(patch).filter((k) => !["on_screen_text", "starts_at", "backdrop", "scene3d", "visual", "picture"].includes(k));
  if (unknown.length) throw new EditError(`Cannot change ${unknown.join(", ")}`);
  if (patch.on_screen_text) s.on_screen_text = patch.on_screen_text.slice(0, 5).map((t) => text(t, 140, "on-screen text")).filter(Boolean);
  if (patch.starts_at != null) {
    const line = J(path.join(project, "lines.json")).find((l) => l.id === s.line_id), at = text(patch.starts_at, 200, "start");
    if (at && !bare(line?.text).includes(bare(at))) throw new EditError(`“${at}” is not in ${s.line_id}`);
    s.starts_at = at;
  }
  if (patch.scene3d) s.scene3d = clean3d({ ...(was.scene3d?.set === patch.scene3d.set ? was.scene3d : {}), ...patch.scene3d });
  if (s.scene3d?.paper && !assets[s.scene3d.paper]?.images?.length) throw new EditError(`${s.scene3d.paper} has no page to lay on the desk`);
  if (patch.backdrop !== undefined) { if (patch.backdrop) { if (!assets[patch.backdrop]?.images?.length) throw new EditError(`${patch.backdrop} has no picture`); s.backdrop = patch.backdrop; } else delete s.backdrop; }
  let nextAsset;
  if (patch.picture) { // another scene's picture, shown here too
    if (!ids.has(patch.picture) || !assets[patch.picture]?.images?.length) throw new EditError(`${patch.picture} has no picture`);
    const { images, credit, label } = assets[patch.picture]; nextAsset = { images, credit, ...(label ? { label } : {}) };
    if (!["archive_photo", "document"].includes(s.visual)) s.visual = "archive_photo";
  }
  if (patch.visual) {
    if (!visualsFor(s, nextAsset ?? assets[id]).includes(patch.visual)) throw new EditError(`${id} has nothing to show as ${patch.visual}`);
    if (patch.visual === "scene3d" && !s.scene3d) s.scene3d = { set: "study", people: true, view: "wide" };
    s.visual = patch.visual;
  }
  const beforeAsset = assets[id] ?? null;
  if (JSON.stringify(s) === JSON.stringify(was) && !nextAsset) return false;
  ensurePlan(project); doc.scenes[i] = s; save(sf, doc);
  if (nextAsset) { assets[id] = nextAsset; save(af, assets); }
  note(project, { kind: "scene", id, before: { scene: was, ...(nextAsset ? { asset: beforeAsset } : {}) }, after: { scene: s, ...(nextAsset ? { asset: nextAsset } : {}) } });
  return true;
}

// A note about what is on screen that is mistaken: you say the words are right, and why. Nothing on screen changes, so there is
// nothing to render again; once the words, their line or their facts change, the check speaks up again.
export function sayRight(project, id, { path: at, why }) {
  const P = (f) => path.join(project, f), scenes = J(P("scenes.json")).scenes, lines = J(P("lines.json")), s = scenes.find((x) => x.id === id), right = loadRight(project);
  if (!s) throw new EditError(`There is no scene ${id}`);
  const reason = text(why ?? "", 300, "Why it is right"); if (reason.length < 3) throw new EditError("Say in a few words how you know it is right");
  const n = checkScreen(scenes, lines, J(P("facts.json")).facts, loadScreen(project), right).notes.find((x) => x.id === id && x.path === at);
  if (!n) throw new EditError("That note is gone: the shot or its check has changed");
  saveRight(project, [...right, { scene: id, path: at, text: n.item, mark: markOf(s, lines.find((l) => l.id === s.line_id)), why: reason, at: new Date().toISOString() }]);
}
export function takeBackRight(project, id, at) {
  const s = J(path.join(project, "scenes.json")).scenes.find((x) => x.id === id), right = loadRight(project), yes = s && isRight(right, at, markOf(s, J(path.join(project, "lines.json")).find((l) => l.id === s.line_id)));
  if (!yes) throw new EditError("That was already taken back");
  saveRight(project, right.filter((r) => r !== yes));
}
// What you said is right and still stands, by shot: { id: [{ path, item, why, at }] }.
export function rightNow(project) {
  const P = (f) => path.join(project, f), right = loadRight(project); if (!right.length || !fs.existsSync(P("facts.json"))) return {};
  return Object.groupBy(checkScreen(J(P("scenes.json")).scenes, J(P("lines.json")), J(P("facts.json")).facts, loadScreen(project), right).settled, (x) => x.id);
}

// Your own picture for a scene, with where it is from and what allows its use.
export function ownPicture(project, id, bytes, type, { credit, licence }) {
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[type];
  if (!ext) throw new EditError("Use a JPEG, PNG or WebP picture");
  const magic = { jpg: bytes[0] === 0xff && bytes[1] === 0xd8, png: bytes.subarray(1, 4).toString() === "PNG", webp: bytes.subarray(8, 12).toString() === "WEBP" }[ext];
  if (!magic) throw new EditError("That file is not the picture it says it is");
  if (!credit?.trim() || !licence?.trim()) throw new EditError("Say who made it and what allows you to use it");
  const sf = path.join(project, "scenes.json"), af = path.join(project, "assets", "assets.json"), doc = J(sf), i = doc.scenes.findIndex((s) => s.id === id);
  if (i < 0) throw new EditError(`There is no scene ${id}`);
  const dir = path.join(project, "assets"); fs.mkdirSync(dir, { recursive: true });
  let n = 1; while (fs.existsSync(path.join(dir, `${id}.own${n}.${ext}`))) n++;
  const name = `${id}.own${n}.${ext}`; fs.writeFileSync(path.join(dir, name), bytes);
  const assets = fs.existsSync(af) ? J(af) : {}, was = doc.scenes[i], before = assets[id] ?? null, line = `${credit.trim()}. ${licence.trim()}`.slice(0, 300);
  const s = { ...was, visual: was.visual === "document" ? "document" : "archive_photo" };
  assets[id] = { images: [name], credit: line }; ensurePlan(project); doc.scenes[i] = s; save(af, assets); save(sf, doc);
  fs.appendFileSync(path.join(dir, "CREDITS.md"), `- ${id}: ${line} (${name})\n`);
  // A later archive search leaves a hand-chosen picture alone.
  const pf = path.join(dir, "plan.json"), plan = fs.existsSync(pf) ? J(pf) : {}; plan[id] = { pick: null, manual: true, note: `Own picture: ${name}` }; save(pf, plan);
  note(project, { kind: "scene", id, before: { scene: was, asset: before }, after: { scene: s, asset: assets[id] } });
}

// ---------------------------------------------------------------- history
const logFile = (project) => path.join(project, "edits.jsonl");
// Every change is also compared with the plan, so that it goes back on after a new one (overrides.mjs).
const note = (project, e) => { fs.appendFileSync(logFile(project), JSON.stringify({ n: history(project).length + 1, t: new Date().toISOString(), ...e }) + "\n"); capture(project); };
export const history = (project) => (fs.existsSync(logFile(project)) ? fs.readFileSync(logFile(project), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
// Puts back what an edit replaced, unless something has changed it since. The undo is an edit too, so it can be undone.
export function undo(project, n) {
  const e = history(project).find((e) => e.n === n); if (!e) throw new EditError("That edit is not in the history");
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), later = () => new EditError(`${e.id} has been changed again since. Undo the later edit first.`);
  if (e.kind === "line") {
    const l = J(path.join(project, "lines.json")).find((l) => l.id === e.id);
    if (!l || !same({ text: l.text, fact_ids: l.fact_ids ?? [] }, e.after)) throw later();
    writeLine(project, e.id, e.before);
  } else {
    const sf = path.join(project, "scenes.json"), af = path.join(project, "assets", "assets.json"), doc = J(sf), i = doc.scenes.findIndex((s) => s.id === e.id), assets = fs.existsSync(af) ? J(af) : {};
    if (i < 0 || !same(doc.scenes[i], e.after.scene) || ("asset" in e.after && !same(assets[e.id], e.after.asset))) throw later();
    doc.scenes[i] = e.before.scene; save(sf, doc);
    if ("asset" in e.before) { if (e.before.asset) assets[e.id] = e.before.asset; else delete assets[e.id]; save(af, assets); }
  }
  note(project, { kind: e.kind, id: e.id, undoes: n, before: e.after, after: e.before });
  return e;
}
