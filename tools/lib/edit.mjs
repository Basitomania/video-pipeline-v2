// Changes to a project by hand: a line's words, a scene's picture. Each one is checked, saved everywhere the words are
// kept, and noted in projects/<p>/edits.jsonl with what was there before, so it can be undone. Used by the Studio app.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { doubts } from "./claims.mjs";
import { lineMark, sayAlso, sayStanding, standing } from "./checked.mjs";
import { LENGTH, checkShorts, fullScene, reanchor } from "./shorts.mjs";
import { thumbProblems } from "./short-thumb.mjs";
import { SETS } from "../render3d/clips.mjs";
import { cardsOf, checkScreen, isRight, loadRight, loadScreen, markFor, saveRight } from "./onscreen.mjs";
import { capture, ensurePlan } from "./overrides.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
// Whole or not at all: a half-written scenes.json would lose the film's plan.
export const save = (f, data) => { fs.writeFileSync(`${f}.tmp`, typeof data === "string" ? data : JSON.stringify(data, null, 2)); fs.renameSync(`${f}.tmp`, f); };
const flat = (s) => String(s ?? "").toLowerCase().replace(/[’‘]/g, "'").replace(/[^\p{L}\p{N}' ]+/gu, " ").replace(/\s+/g, " ").trim();
const bare = (s) => flat(s).replace(/'/g, "");
export class EditError extends Error {}

// ---------------------------------------------------------------- what a line may not do
// A number, date, name or quotation its facts do not hold (claims.mjs), a fact that is not there, words nobody has fact-checked
// (checked.mjs), a picture waiting for words that are gone. What can be mistaken has a path, and you can say it is right.
// `now`: what standing() knows of the line.
export function checkLine(line, facts, scenes, { now = null, sources = [] } = {}) {
  const out = [], byId = Object.fromEntries(facts.map((f) => [f.id, f])), state = sayStanding(now, line), also = sayAlso(now); if (state) out.push(state); if (also) out.push(also);
  const missing = (line.fact_ids ?? []).filter((id) => !byId[id]);
  if (missing.length) out.push({ level: "fail", text: `Cites ${missing.join(", ")}, which is not in the fact sheet` });
  // A question or a turn of the story needs no fact: the fact-checker says so. Words it has not read yet are named above.
  if (!line.fact_ids?.length && !(now && (now.state !== "ok" || now.verdict === "no_claim"))) out.push({ level: "warn", path: "nofact", item: "no fact", text: "Cites no fact. If it states one, add the fact it rests on" });
  for (const d of doubts(line, facts, { sources })) out.push({ level: "warn", ...d });
  // The planner tries the whole phrase, then its first long word (plan.mjs startOf); a warning only when both are gone.
  const gone = (say) => !bare(line.text).includes(bare(say)) && !bare(line.text).split(" ").includes(bare(say).split(" ").find((w) => w.length > 4));
  for (const s of scenes.filter((s) => s.line_id === line.id && s.starts_at)) if (gone(s.starts_at)) out.push({ level: "warn", scene: s.id, text: `${s.id} waits for “${s.starts_at}”, which the line no longer says. It will start with the line.` });
  return out;
}
// The same, without what you said is right; that is listed apart: { notes, right: [{ path, item, why, at }] }.
export function readLine(line, facts, scenes, right = [], known) {
  const mark = lineMark(line, facts), said = (n) => n.path && right.find((r) => r.line === line.id && r.path === n.path && r.mark === mark), all = checkLine(line, facts, scenes, known);
  return { notes: all.filter((n) => !said(n)), right: all.flatMap((n) => { const r = said(n); return r ? [{ path: n.path, item: n.item, why: r.why, at: r.at }] : []; }) };
}
function lineOf(project, id) {
  const P = (f) => path.join(project, f), line = J(P("lines.json")).find((l) => l.id === id); if (!line) throw new EditError(`There is no line ${id}`);
  const { facts, sources } = J(P("facts.json")); return { line, facts, right: loadRight(project, "script"), known: { now: standing(project)[id], sources } };
}
export function sayLineRight(project, id, { path: at, why }) {
  const reason = text(why ?? "", 300, "Why it is right"); if (reason.length < 3) throw new EditError("Say in a few words how you know it is right");
  const { line, facts, right, known } = lineOf(project, id), n = readLine(line, facts, [], right, known).notes.find((x) => x.path && x.path === at);
  if (!n) throw new EditError("That note is gone: the line or its facts have changed");
  saveRight(project, [...right.filter((r) => r.line !== id || r.path !== at), { line: id, path: at, text: n.item, mark: lineMark(line, facts), why: reason, at: new Date().toISOString() }], "script");
}
export function takeBackLineRight(project, id, at) {
  const { line, facts, right, known } = lineOf(project, id); if (!readLine(line, facts, [], right, known).right.some((r) => r.path === at)) throw new EditError("That was already taken back");
  saveRight(project, right.filter((r) => r.line !== id || r.path !== at), "script");
}

// ---------------------------------------------------------------- one line
// The words live in lines.json (what is recorded), narration.txt, and the script agent's own files, so that
// rebuilding from those ("--from report") keeps the edit. The verdict there was given for other words, so it is put aside
// ("by_hand"): your words were never fact-checked, and checked.mjs says so until they are.
function writeLine(project, id, next) {
  const P = (...a) => path.join(project, ...a), lines = J(P("lines.json")), line = lines.find((l) => l.id === id);
  const was = line.text; Object.assign(line, next); save(P("lines.json"), lines);
  save(P("narration.txt"), lines.map((l) => l.text).join("\n\n") + "\n");
  const dir = line.chapter ? P("chapters", line.chapter) : null;
  for (const [words, verdicts] of [["polished.json", "polish-check.json"], ["story.json", "story-check.json"]]) if (dir) {
    const f = path.join(dir, words), check = path.join(dir, verdicts); let given = {}; // the words the verdict was for
    if (fs.existsSync(f)) { const d = J(f), l = d.lines?.find((l) => l.id === id); if (l) { given = { text: l.text, fact_ids: l.fact_ids ?? [] }; Object.assign(l, next); save(f, d); } }
    if (fs.existsSync(check)) { const d = J(check), l = d.lines?.find((l) => l.line_id === id); if (l) { const { was, ...own } = l; Object.assign(l, { verdict: "by_hand", issue: "", fix: "", verified_at_source: false, was: was ?? { ...own, ...given } }); save(check, d); } }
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
  return [...new Set([scene.visual, ...(has ? ["archive_photo", "document"] : []), ...(scene.scene3d ? ["scene3d"] : []), ...(scene.map ? ["map"] : []), ...(scene.city ? ["city"] : []), ...(scene.org ? ["org_chart"] : []), "scene3d", ...CARDS])];
}
const text = (v, n, what) => { if (typeof v !== "string" || v.length > n) throw new EditError(`${what}: up to ${n} characters`); return v.trim(); };
function clean3d(x) {
  if (!SETS[x?.set]) throw new EditError(`3D set: one of ${Object.keys(SETS).join(", ")}`);
  const set = SETS[x.set], out = { set: x.set };
  if (x.view) { if (!set.views[x.view]) throw new EditError(`${x.set} has no view called ${x.view}`); if (set.needs?.[x.view] && !set.needs[x.view](x)) throw new EditError(`The ${x.view} view does not suit this scene: it would hide the people in it`); out.view = x.view; }
  for (const [k, allowed] of Object.entries(set.options ?? {})) if (x[k] != null) { if (!allowed.includes(x[k])) throw new EditError(`${k}: one of ${allowed.join(", ")}`); out[k] = x[k]; }
  for (const k of ["date", "place", "figure"]) if (x[k]) out[k] = text(x[k], 80, k);
  if (x.lines) out.lines = x.lines.slice(0, 3).map((l) => text(l, 60, "line under the figure")).filter(Boolean);
  if (out.lines && Array.isArray(x.say) && x.say.some(Boolean)) out.say = out.lines.map((_, i) => (x.say[i] ? text(x.say[i], 40, "words that bring in a line") : null));   // each line comes in as its words are said
  if (x.set === "study") { if (x.people != null) out.people = !!x.people; if (x.shot) out.shot = x.shot === "page" ? "page" : "wide"; if (x.paper) out.paper = text(x.paper, 20, "page"); }
  if (["warship", "harbour"].includes(x.set) && x.ships != null) out.ships = Math.min(3, Math.max(1, Math.round(Number(x.ships) || 1)));
  if (x.variant != null) out.variant = Number(x.variant) || 0;
  if (set.where) {   // where the town is: without it there is nothing to build
    const n = (k, lo, hi, what) => { const v = Number(x[k]); if (x[k] == null || x[k] === "" || !Number.isFinite(v) || v < lo || v > hi) throw new EditError(what); return v; }, point = "Say where the town is: its latitude and longitude, as a map gives them";
    out.lon = n("lon", -180, 180, point); out.lat = n("lat", -85, 85, point);
    if (x.radius != null) out.radius = n("radius", 300, 3000, "How far round the point: 300 to 3000 metres");
    if (x.year) out.year = n("year", 1, 2100, "The year shown: a number like 1903, or nothing for today");
    if (x.glow != null) out.glow = !!x.glow;
  }
  if (x.look === "clean") out.look = "clean";
  return out;
}
export function editScene(project, id, patch) {
  const sf = path.join(project, "scenes.json"), af = path.join(project, "assets", "assets.json"), doc = J(sf), i = doc.scenes.findIndex((s) => s.id === id);
  if (i < 0) throw new EditError(`There is no scene ${id}`);
  const was = doc.scenes[i], assets = fs.existsSync(af) ? J(af) : {}, ids = new Set(doc.scenes.map((s) => s.id)), s = { ...was };
  const unknown = Object.keys(patch).filter((k) => !["on_screen_text", "starts_at", "backdrop", "scene3d", "visual", "picture", "marks"].includes(k));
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
  if (patch.marks) {
    const a = nextAsset ?? assets[id]; if (s.visual !== "document") throw new EditError("Only a page can have words marked on it");
    const { highlights, quote } = cleanMarks(project, a, patch.marks, J(path.join(project, "lines.json")).find((l) => l.id === s.line_id)?.text);
    const { highlights: was, ...rest } = a; nextAsset = { ...rest, ...(highlights.length ? { highlights } : {}) };
    // What is marked is what the shot quotes: the fact-check reads it, and reads it again when it changes.
    if (JSON.stringify(was ?? []) === JSON.stringify(highlights)) nextAsset = patch.picture ? nextAsset : undefined; else s.quote = quote;
  }
  const beforeAsset = assets[id] ?? null;
  if (JSON.stringify(s) === JSON.stringify(was) && !nextAsset) return false;
  ensurePlan(project); doc.scenes[i] = s; save(sf, doc);
  if (nextAsset) { assets[id] = nextAsset; save(af, assets); }
  note(project, { kind: "scene", id, before: { scene: was, ...(nextAsset ? { asset: beforeAsset } : {}) }, after: { scene: s, ...(nextAsset ? { asset: nextAsset } : {}) } });
  return true;
}

// ---------------------------------------------------------------- the words marked on a page
// assets.json keeps them as a list of boxes: { box, say } opens a mark, drawn when `say` is spoken, and the plain boxes
// after it are its further lines of print. Here a mark is { boxes, say }; one that has no `say` comes up by itself.
export function marksOf(highlights) {
  const out = [];
  for (const h of highlights ?? []) if (!Array.isArray(h)) out.push({ boxes: [h.box.slice(0, 4)], say: h.say ?? "" }); else if (out.at(-1)?.say) out.at(-1).boxes.push(h.slice(0, 4)); else out.push({ boxes: [h.slice(0, 4)], say: "" });
  return out;
}
export const pageFile = (project, asset) => { const f = asset?.images?.[0] && path.join(project, "assets", asset.images[0]); if (!f || !fs.existsSync(f)) throw new EditError("There is no page here to mark"); return f; };
function cleanMarks(project, asset, marks, line) {
  const read = `${pageFile(project, asset)}.ocr.json`; if (!fs.existsSync(read)) throw new EditError("The page has not been read yet. Open it again");
  if (!Array.isArray(marks) || marks.length > 8) throw new EditError("Up to 8 marks on a page");
  const page = J(read), words = page.lines.flatMap((l) => l.words), quotes = [], highlights = [];
  for (const [i, m] of marks.entries()) {
    if (!Array.isArray(m?.boxes) || !m.boxes.length || m.boxes.length > 12 || m.boxes.some((b) => !Array.isArray(b) || b.length !== 4 || b.some((v) => !Number.isFinite(v)) || b[0] < 0 || b[1] < 0 || b[2] > page.width || b[3] > page.height || b[2] <= b[0] || b[3] <= b[1])) throw new EditError(`Mark ${i + 1} is not on the page`);
    const say = text(m.say ?? "", 200, "The words it waits for"), boxes = m.boxes.map((b) => b.map(Math.round));
    if (say && !bare(line).includes(bare(say))) throw new EditError(`“${say}” is not said in this line`);
    if (!say && highlights.length) throw new EditError(`Choose the spoken words that mark ${i + 1} waits for`);
    highlights.push(...(say ? [{ box: boxes[0], say }, ...boxes.slice(1)] : boxes));
    quotes.push(boxes.flatMap((b) => words.filter((w) => { const x = (w.box[0] + w.box[2]) / 2, y = (w.box[1] + w.box[3]) / 2; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; })).map((w) => w.text).join(" "));
  }
  return { highlights, quote: quotes.filter(Boolean).join(" … ").slice(0, 400) };
}

// ---------------------------------------------------------------- a shot more, a shot less
const SHORTEST = 1.5; // seconds: the film leaves out a shot that would only flash by (tools/assemble/plan.mjs)
const place = (lines) => { const at = Object.fromEntries(lines.map((l, i) => [l.id, i])), said = Object.fromEntries(lines.map((l) => [l.id, bare(l.text)])); return (s) => (at[s.line_id] ?? 1e6) * 1e5 + Math.max(0, (said[s.line_id] ?? "").indexOf(bare(s.starts_at))); };
function insert(scenes, lines, s) { const at = place(lines), k = scenes.findIndex((x) => at(x) > at(s)); scenes.splice(k < 0 ? scenes.length : k, 0, s); }
// When each shot starts in the recording, in seconds; null where that is not known (not recorded, or reworded since).
function startsIn(project, lines) {
  const f = path.join(project, "audio", "captions.json"); if (!fs.existsSync(f)) return () => null;
  const cap = J(f), span = Object.fromEntries(cap.lines.map((l) => [l.id, l])), said = Object.fromEntries(lines.map((l) => [l.id, l.text.trim()])), tok = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
  return (s) => {
    const l = span[s.line_id]; if (!l || l.text.trim() !== said[s.line_id]) return null;
    const want = (s.starts_at ?? "").split(/\s+/).map(tok).filter(Boolean), words = cap.words.filter((w) => w.start >= l.start - 0.05 && w.end <= l.end + 0.05);
    const i = want.length ? words.findIndex((_, k) => want.every((t, j) => tok(words[k + j]?.text ?? "") === t)) : -1;
    return i >= 0 ? Math.max(l.start, words[i].start - 0.15) : l.start;
  };
}
function roomFor(project, scenes, lines, s) {
  const at = place(lines), mine = at(s), same = scenes.find((x) => at(x) === mine); if (same) throw new EditError(`${same.id} already starts there`);
  const start = startsIn(project, lines), t = start(s); if (t === null) return;
  const before = scenes.filter((x) => at(x) < mine).at(-1), after = scenes.find((x) => at(x) > mine), a = before && start(before), b = after && start(after), secs = (n) => `${Math.max(0, n).toFixed(1)} s`;
  if (before && a !== null && t - a < SHORTEST) throw new EditError(`That is only ${secs(t - a)} after ${before.id} starts, too short to see. Choose a later word`);
  if (after && b !== null && b - t < SHORTEST) throw new EditError(`${after.id} starts ${secs(b - t)} later, so this would be too short to see. Choose an earlier word`);
}
// What else shows this shot's picture, or hangs on what it pins to the board. Empty when it can go.
function usersOf(project, scenes, id) {
  const pins = new Set(scenes.find((s) => s.id === id)?.board?.add?.map((i) => i.id)), out = [];
  for (const s of scenes) if (s.id !== id) {
    if (s.backdrop === id) out.push(`${s.id} has its picture in the background`);
    if (s.scene3d?.paper === id) out.push(`${s.id} has its page on the desk`);
    if (s.board?.add?.some((i) => i.from === id)) out.push(`${s.id} has its picture on the evidence board`);
    if (s.board?.links?.some((l) => l.some((x) => pins.has(x)))) out.push(`${s.id} ties a string to what it pins on the evidence board`);
  }
  const f = path.join(project, "shorts.json");
  if (fs.existsSync(f)) for (const x of J(f).shorts) if (x.scenes.some((c) => c.from === id || c.backdrop === id || c.scene3d?.paper === id || c.board?.add?.some((i) => i.from === id))) out.push(`Short ${x.id} uses it`);
  return out;
}
const stillUsed = (project, scenes, id) => { const by = usersOf(project, scenes, id); if (by.length) throw new EditError(`${id} cannot go yet: ${by.slice(0, 3).join("; ")}. Change that first`); };

export function removeScene(project, id) {
  const sf = path.join(project, "scenes.json"), doc = J(sf), lines = J(path.join(project, "lines.json")), was = doc.scenes.find((s) => s.id === id); if (!was) throw new EditError(`There is no scene ${id}`);
  const at = place(lines); if (doc.scenes.every((s) => at(s) >= at(was))) throw new EditError("The film has to open on a picture. Change this shot, or where the next one starts");
  stillUsed(project, doc.scenes, id);
  // Its picture stays in the folder: other shots can use it, and an undo finds it.
  ensurePlan(project); save(sf, { ...doc, scenes: doc.scenes.filter((s) => s !== was) });
  note(project, { kind: "scene", id, before: { scene: was }, after: { scene: null } });
}

const NEW = ["archive_photo", "document", "title_card", "data_card", "quote_card", "scene3d"];
// A new shot that starts on words of a line: a picture the film has, words on a card, or a 3D scene. Returns its number.
export function addScene(project, { line_id, starts_at = "", visual, picture, on_screen_text = [] }) {
  const P = (...a) => path.join(project, ...a), doc = J(P("scenes.json")), lines = J(P("lines.json")), line = lines.find((l) => l.id === line_id), assets = fs.existsSync(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {};
  if (!line) throw new EditError(`There is no line ${line_id}`);
  if (!NEW.includes(visual)) throw new EditError("A new shot is a picture, words on a card, or a 3D scene");
  const start = text(starts_at, 200, "start"), words = Array.isArray(on_screen_text) ? on_screen_text.slice(0, 5).map((t) => text(t, 140, "on-screen text")).filter(Boolean) : [], pictured = ["archive_photo", "document"].includes(visual);
  if (start && !bare(line.text).includes(bare(start))) throw new EditError(`“${start}” is not in ${line_id}`);
  if (pictured && !assets[picture]?.images?.length) throw new EditError("Choose a picture for it");
  if (visual.endsWith("_card") && !words.length) throw new EditError("Write what the card says");
  // A number that has never meant another shot: not now, not in the plan, not for a picture that is still here.
  const chapter = line.chapter ?? line_id.split("-")[0], taken = new Set([...doc.scenes, ...(fs.existsSync(P("scenes.plan.json")) ? J(P("scenes.plan.json")).scenes : [])].map((s) => s.id).concat(Object.keys(assets), history(project).map((e) => e.id)));
  const s = { line_id, starts_at: start, visual, description: "Added by hand.", on_screen_text: words, asset_needed: "", asset_query: "", quote: "", map: null, fact_ids: line.fact_ids ?? [], source_ids: [], chapter, ...(visual === "scene3d" ? { scene3d: { set: "study", people: true, view: "wide" } } : {}) };
  roomFor(project, doc.scenes, lines, s);
  const at = place(lines), base = (doc.scenes.filter((x) => x.id.startsWith(`${chapter}-`) && at(x) < at(s)).at(-1) ?? doc.scenes.find((x) => x.id.startsWith(`${chapter}-`)))?.id.replace(/[a-z]$/, "") ?? `${chapter}-S1`;
  const free = (b) => [..."abcdefghijklmnopqrstuvwxyz"].map((x) => b + x).find((x) => !taken.has(x)), top = Math.max(0, ...[...taken].map((x) => +(x.match(new RegExp(`^${chapter}-S(\\d+)`))?.[1] ?? 0)));
  const id = free(base) ?? `${chapter}-S${top + 1}`, scene = { id, ...s };
  ensurePlan(project); insert(doc.scenes, lines, scene); save(P("scenes.json"), doc);
  let asset; if (pictured) { const { images, credit, label } = assets[picture]; asset = { images, credit, ...(label ? { label } : {}) }; assets[id] = asset; save(P("assets", "assets.json"), assets); }
  note(project, { kind: "scene", id, before: { scene: null, ...(asset ? { asset: null } : {}) }, after: { scene, ...(asset ? { asset } : {}) } });
  return id;
}

// ---------------------------------------------------------------- which part of an archive film is shown
const run = promisify(execFile), CLIP_SECONDS = 20; // longer than any shot, as tools/assets/footage.mjs cuts them
export const filmOf = (project, id, asset) => { const f = `footage/${id}.src.mp4`; return asset?.video && fs.existsSync(path.join(project, "assets", f)) ? f : null; };
// Where the part in use starts, in seconds of the whole film: its name says so, else what the search cut.
export const filmStart = (asset, cut) => +(asset?.video?.match(/\.from-([\d.]+)\.mp4$/)?.[1] ?? cut?.segment?.[0] ?? cut?.cut?.start ?? 0);
export async function cutFilm(project, id, { start }) {
  const dir = path.join(project, "assets"), af = path.join(dir, "assets.json"), read = () => { const assets = fs.existsSync(af) ? J(af) : {}, scene = J(path.join(project, "scenes.json")).scenes.find((s) => s.id === id); if (!scene) throw new EditError(`There is no scene ${id}`); const src = filmOf(project, id, assets[id]); if (!src) throw new EditError("The whole film is not here, only the part that is shown"); return { assets, scene, src }; };
  const { src } = read(), from = Number(start); if (!Number.isFinite(from) || from < 0) throw new EditError("Choose a moment of the film");
  const total = +(await run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", path.join(dir, src)])).stdout;
  if (from > total - 2) throw new EditError("That is too close to the end of the film");
  const at = from.toFixed(1), name = `footage/${id}.from-${at}.mp4`, out = path.join(dir, name), seconds = +Math.min(CLIP_SECONDS, total - from).toFixed(1);
  if (!fs.existsSync(out)) { const part = path.join(dir, "footage", `${id}.cutting-${process.pid}.mp4`); try { await run("ffmpeg", ["-v", "error", "-y", "-ss", at, "-t", String(seconds), "-i", path.join(dir, src), "-an", "-vf", "scale=-2:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "medium", part]); fs.renameSync(part, out); } finally { fs.rmSync(part, { force: true }); } }
  const { assets, scene } = read(), was = assets[id]; if (was.video === name) return false; // read again: cutting took a moment
  // The part there was stays in the folder, so that an undo has it. footage.json keeps what the search cut: the start of this
  // one is in its name, and goes back with it.
  const next = { ...was, video: name }; ensurePlan(project); assets[id] = next; save(af, assets);
  note(project, { kind: "scene", id, before: { scene, asset: was }, after: { scene, asset: next } }); return true;
}

// A note about what is on screen that is mistaken: you say the words are right, and why. Nothing on screen changes, so there is
// nothing to render again; once the words, their line or their facts change, the check speaks up again.
const onFilm = (project) => {
  const P = (f) => path.join(project, f), scenes = J(P("scenes.json")).scenes, lines = J(P("lines.json")), chapters = fs.existsSync(P("chapters.json")) ? J(P("chapters.json")) : [], right = loadRight(project);
  return { right, mark: (id) => { const s = [...cardsOf(chapters), ...scenes].find((x) => x.id === id); return s ? markFor(s, lines.find((l) => l.id === s.line_id)) : null; }, look: () => checkScreen(scenes, lines, J(P("facts.json")).facts, loadScreen(project), right, chapters, J(P("facts.json")).sources) };
};
export function sayRight(project, id, { path: at, why }) {
  const { right, mark, look } = onFilm(project); if (mark(id) === null) throw new EditError(`There is no scene ${id}`);
  const reason = text(why ?? "", 300, "Why it is right"); if (reason.length < 3) throw new EditError("Say in a few words how you know it is right");
  const n = look().notes.find((x) => x.id === id && x.path === at);
  if (!n) throw new EditError("That note is gone: the shot or its check has changed");
  saveRight(project, [...right, { scene: id, path: at, text: n.item, mark: mark(id), why: reason, at: new Date().toISOString() }]);
}
export function takeBackRight(project, id, at) {
  const { right, mark } = onFilm(project), m = mark(id), yes = m !== null && isRight(right, at, m);
  if (!yes) throw new EditError("That was already taken back");
  saveRight(project, right.filter((r) => r !== yes));
}
// What you said is right and still stands, by shot: { id: [{ path, item, why, at }] }.
export function rightNow(project) {
  if (!loadRight(project).length || !fs.existsSync(path.join(project, "facts.json"))) return {};
  return Object.groupBy(onFilm(project).look().settled, (x) => x.id);
}

// Your own picture for a scene, with where it is from and what allows its use.
export function ownPicture(project, id, bytes, type, { credit, licence }) {
  const ext = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" }[type];
  if (!ext) throw new EditError("Use a JPEG, PNG, WebP or GIF picture");
  const magic = { jpg: bytes[0] === 0xff && bytes[1] === 0xd8, png: bytes.subarray(1, 4).toString() === "PNG", webp: bytes.subarray(8, 12).toString() === "WEBP", gif: bytes.subarray(0, 4).toString() === "GIF8" }[ext];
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
// ---------------------------------------------------------------- the words of a Short
// { title, caption, hashtags, lines: [{ id, text }], words: [{ n, list }], thumbnail: { lines, accent, shot, person, stand, pins } }, each only when it changes; `n` counts the Short's shots from 0.
// A shot that starts on words that are gone starts at the same place in the new wording. What the Shorts tool would refuse is refused here.
export function editShort(project, id, { title, caption, hashtags, lines = [], words = [], thumbnail }) {
  const P = (...a) => path.join(project, ...a), doc = J(P("shorts.json")), i = doc.shorts.findIndex((s) => s.id === id); if (i < 0) throw new EditError(`There is no Short ${id}`);
  const before = doc.shorts[i], s = structuredClone(before), film = { facts: J(P("facts.json")).facts, scenes: J(P("scenes.json")).scenes, lines: J(P("lines.json")), assets: fs.existsSync(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {} };
  if (title !== undefined) { s.title = text(title, LENGTH.title, "Title"); if (!s.title || /[<>]/.test(s.title)) throw new EditError("A title is 1 to 100 characters, without < or >"); }
  if (caption !== undefined) s.caption = text(caption, LENGTH.caption, "Caption");
  if (hashtags !== undefined) { if (!Array.isArray(hashtags) || hashtags.length > LENGTH.hashtags || hashtags.some((h) => !/^#[\p{L}\p{N}_]{1,60}$/u.test(h))) throw new EditError(`Up to ${LENGTH.hashtags} hashtags, each one word that starts with #`); s.hashtags = hashtags; }
  for (const x of lines) {
    const l = s.lines.find((l) => l.id === x.id), now = String(x.text ?? "").replace(/\s+/g, " ").trim(); if (!l) throw new EditError(`There is no line ${x.id}`);
    if (!now || now.length > 600) throw new EditError(`${x.id}: 1 to 600 characters`);
    for (const c of s.scenes) if (c.line_id === l.id) c.starts_at = reanchor(l.text, now, c.starts_at);
    l.text = now;
  }
  for (const w of words) {
    const c = s.scenes[w.n]; if (!c || !Array.isArray(w.list) || w.list.length > 5) throw new EditError("Up to 5 lines of words on a shot");
    const list = w.list.map((t) => text(t, 140, "On-screen text")).filter(Boolean); if (JSON.stringify(list) !== JSON.stringify(fullScene(before, before.scenes[w.n], w.n, film).on_screen_text ?? [])) c.on_screen_text = list;
  }
  if (thumbnail !== undefined) {
    const list = Array.isArray(thumbnail?.lines) ? thumbnail.lines.map((t) => text(t, 40, "Thumbnail")).filter(Boolean) : [], was = before.thumbnail, same = was?.shot === thumbnail?.shot;
    s.thumbnail = { ...(same ? was : was?.color ? { color: was.color } : {}), lines: list, accent: thumbnail?.accent, shot: thumbnail?.shot };   // where the old picture was placed says nothing about a new one
    // Nobody and no places take theirs away; left unsaid, they stay with the picture they were chosen for.
    for (const k of ["person", "stand", "pins"]) if (thumbnail?.[k] !== undefined) { if (thumbnail[k]?.length) s.thumbnail[k] = thumbnail[k]; else delete s.thumbnail[k]; }
    if (!s.thumbnail.person) delete s.thumbnail.stand;
    const wrong = thumbProblems(s), at = (id) => { const n = Number(id.split("-")[1]) - 1; return fullScene(s, s.scenes[n], n, film); };
    if (!wrong.length && s.thumbnail.person && at(s.thumbnail.person).visual !== "archive_photo") wrong.push("the person comes from a photo");
    if (!wrong.length) { const names = at(s.thumbnail.shot).map?.places?.map((p) => p.name) ?? [], lost = (s.thumbnail.pins ?? []).filter((p) => !names.includes(p)); if (lost.length) wrong.push(`its picture is not a map with ${lost.join(", ")} on it`); }
    if (wrong.length) throw new EditError(`Thumbnail: ${wrong.join(". ")}`);
  }
  if (JSON.stringify(s) === JSON.stringify(before)) return false;
  const fails = (list) => checkShorts(list, film).filter((p) => p.id === id && p.level === "fail").map((p) => `${p.name}: ${p.detail}`), had = new Set(fails(doc.shorts)); doc.shorts[i] = s;
  const worse = fails(doc.shorts).filter((x) => !had.has(x)); if (worse.length) throw new EditError(worse.join(". "));
  save(P("shorts.json"), JSON.stringify(doc, null, 1)); note(project, { kind: "short", id, before, after: s }); return true;
}
// Puts back what an edit replaced, unless something has changed it since. The undo is an edit too, so it can be undone.
export function undo(project, n) {
  const e = history(project).find((e) => e.n === n); if (!e) throw new EditError("That edit is not in the history");
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), later = () => new EditError(`${e.id} has been changed again since. Undo the later edit first.`);
  if (e.kind === "short") {
    const f = path.join(project, "shorts.json"), doc = J(f), i = doc.shorts.findIndex((s) => s.id === e.id); if (i < 0 || !same(doc.shorts[i], e.after)) throw later();
    doc.shorts[i] = e.before; save(f, JSON.stringify(doc, null, 1));
  } else if (e.kind === "line") {
    const l = J(path.join(project, "lines.json")).find((l) => l.id === e.id);
    if (!l || !same({ text: l.text, fact_ids: l.fact_ids ?? [] }, e.after)) throw later();
    writeLine(project, e.id, e.before);
  } else {
    const sf = path.join(project, "scenes.json"), af = path.join(project, "assets", "assets.json"), doc = J(sf), i = doc.scenes.findIndex((s) => s.id === e.id), assets = fs.existsSync(af) ? J(af) : {};
    // A shot that was added has no scene before it, one that was taken out none after it.
    const to = e.before.scene ?? null, lines = J(path.join(project, "lines.json"));
    if (!same(doc.scenes[i] ?? null, e.after.scene ?? null) || ("asset" in e.after && !same(assets[e.id] ?? null, e.after.asset ?? null))) throw later();
    if (!to) { stillUsed(project, doc.scenes, e.id); doc.scenes.splice(i, 1); } else if (i >= 0) doc.scenes[i] = to; else { roomFor(project, doc.scenes, lines, to); insert(doc.scenes, lines, to); }
    save(sf, doc);
    if ("asset" in e.before) { if (e.before.asset) assets[e.id] = e.before.asset; else delete assets[e.id]; save(af, assets); }
  }
  note(project, { kind: e.kind, id: e.id, undoes: n, before: e.after, after: e.before });
  return e;
}
