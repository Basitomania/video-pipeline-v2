// Your own changes to a film's pictures and lines, kept apart from the plan so that planning again does not lose them.
//
//   scenes.plan.json   what the script agent planned (scenes and lines), untouched
//   scenes.json        the plan with your changes: what the film is made from, and what you edit (here or in the Studio)
//   overrides.json     the difference between the two, worked out by capture(); do not edit it, it is written over
//
// Every change remembers the words it was made on. After a new plan it goes onto the picture that starts on those same
// words, whatever its number is now. One that fits nowhere is not forced: it is listed under "unplaced", with the reason,
// and tried again on the next plan (tools/overrides.mjs lists them and drops them).
import fs from "node:fs";
import path from "node:path";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f);
const put = (f, data) => { fs.writeFileSync(`${f}.tmp`, JSON.stringify(data, null, 2)); fs.renameSync(`${f}.tmp`, f); };
const bare = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const short = (s, n = 60) => (String(s).length > n ? `${String(s).slice(0, n)}…` : String(s));
const files = (p) => ({ plan: path.join(p, "scenes.plan.json"), scenes: path.join(p, "scenes.json"), lines: path.join(p, "lines.json"), edits: path.join(p, "overrides.json"), assets: path.join(p, "assets", "assets.json") });
const NONE = () => ({ scenes: [], lines: [], unplaced: [] });

// ---------------------------------------------------------------- the plan
// The chapters' scenes with the 3D sets, film and backdrops the board stage put on them. A film planned while there was a
// pinboard still has its shots in board.json, and keeps them.
export function assemble(chapterScenes, board) {
  const by = (list) => Object.fromEntries((list ?? []).map((x) => [x.scene_id, x]));
  const shots = by(board.shots), backdrops = by(board.backdrops), film = by(board.footage), sets = by(board.reconstructions), photos = by(board.photos), maps = by(board.maps);
  // A page, map or chart that becomes something else leaves nothing of itself behind.
  const noFilm = ({ footage_film, footage_query, footage_years, ...s }) => s, clean = (x) => { const s = noFilm(x); return { ...s, ...(s.map ? { map: null } : {}), ...(s.org ? { org: null } : {}), ...(s.quote ? { quote: "" } : {}), ...(s.key ? { key: null } : {}) }; };
  const refs = (s, x) => ([...new Set([...(s.fact_ids ?? []), ...(x.fact_ids ?? [])])]);
  const withRefs = (s, x) => (refs(s, x).length ? { fact_ids: refs(s, x) } : {});
  return chapterScenes.map((s) => {
    const b = shots[s.id], rc = sets[s.id], f = film[s.id];
    if (b) return { ...s, ...withRefs(s, b), visual: "board", board: { add: b.add, links: b.links, view: b.view }, description: `${s.description} On the evidence board: ${b.why}` };
    if (rc) return { ...(rc.why ? clean(s) : noFilm(s)), ...withRefs(s, rc), visual: "scene3d", scene3d: rc.scene3d, description: `${s.description} Staged as an illustrative 3D reconstruction (${rc.scene3d.set}).` };
    const ph = photos[s.id]; if (ph) return { ...clean(s), ...withRefs(s, ph), visual: "archive_photo", one_label: true, on_screen_text: ph.label ? [ph.label] : [], asset_needed: ph.asset_needed, asset_query: ph.asset_query, description: `A photo: ${ph.asset_needed}. ${ph.why}` };
    const none = { on_screen_text: [], asset_needed: "", asset_query: "" }, m = maps[s.id]; if (m) return { ...clean(s), ...withRefs(s, m), ...none, visual: "map", map: m.map, description: `A map: ${m.map.label || m.map.places.map((p) => p.name).join(", ")}. ${m.why}` };
    // Film over what was a card or a page: a photo of the same thing stands under it, as everywhere.
    if (f?.asset_needed && s.visual !== "archive_photo") return { ...clean(s), visual: "archive_photo", on_screen_text: [], asset_needed: f.asset_needed, asset_query: f.asset_query, footage_film: f.film, footage_query: f.query, footage_years: f.years, description: `Real film: ${f.asset_needed}. ${f.why ?? ""}`.trim() };
    const withFilm = f ? { ...s, ...(f.film ? { footage_film: f.film } : {}), footage_query: f.query, ...(f.years ? { footage_years: f.years } : {}) } : s;
    return backdrops[s.id] ? { ...withFilm, backdrop: backdrops[s.id].backdrop } : withFilm;
  });
}

// For a film planned before scenes.plan.json existed: the plan again, from the stages it was made of.
function planned(project) {
  const of = path.join(project, "outline.json"), bf = path.join(project, "board.json");
  if (!has(of)) return null;
  const parts = J(of).chapters.map((c) => path.join(project, "chapters", c.id, "scenes.json"));
  return parts.length && parts.every(has) ? assemble(parts.flatMap((f) => J(f).scenes), has(bf) ? J(bf) : {}) : null;
}
export function ensurePlan(project) {
  const F = files(project);
  if (has(F.plan) || !has(F.scenes) || !has(F.lines)) return;
  put(F.plan, { scenes: planned(project) ?? J(F.scenes).scenes, lines: J(F.lines).map(({ id, text, fact_ids }) => ({ id, text, fact_ids })) });
}

// ---------------------------------------------------------------- what you changed
const REFS = (o) => [o?.backdrop, o?.scene3d?.paper, ...(o?.board?.add ?? []).map((i) => i.from)].filter(Boolean);
export const momentOf = (s, text) => ({ line_id: s.line_id, starts_at: s.starts_at, visual: s.visual, words: text[s.line_id] ?? "" });

export const loadEdits = (project) => { const f = files(project).edits; return has(f) ? { ...NONE(), ...J(f) } : NONE(); };
function saveEdits(project, e) {
  const f = files(project).edits;
  if (!e.scenes.length && !e.lines.length && !e.unplaced.length) { if (has(f)) fs.unlinkSync(f); return e; }
  const data = { note: "Your changes to the plan, worked out from scenes.json and lines.json. Edit those, or use the Studio: this file is written over.", ...e };
  if (!has(f) || !same(J(f), data)) put(f, data);
  return e;
}

// Compares scenes.json and lines.json with the plan, and writes the difference down. Run after every edit and before
// anything is planned again; running it twice changes nothing.
export function capture(project) {
  const F = files(project), old = loadEdits(project);
  if (!has(F.plan) || !has(F.scenes) || !has(F.lines)) return old;
  const plan = J(F.plan), now = J(F.scenes).scenes, lines = J(F.lines), assets = has(F.assets) ? J(F.assets) : {};
  const planText = Object.fromEntries(plan.lines.map((l) => [l.id, l.text])), nowText = Object.fromEntries(lines.map((l) => [l.id, l.text]));
  const was = Object.fromEntries(plan.scenes.map((s) => [s.id, s])), here = Object.fromEntries(now.map((s) => [s.id, s]));
  const refs = (o) => { const r = Object.fromEntries(REFS(o).filter((id) => here[id]).map((id) => [id, momentOf(was[id] ?? here[id], was[id] ? planText : nowText)])); return Object.keys(r).length ? { refs: r } : {}; };
  const picture = chosenPictures(project, assets, old), out = [];
  for (const s of now) {
    const w = was[s.id], asset = picture[s.id] ? { asset: picture[s.id] } : {};
    if (!w) { out.push({ id: s.id, add: true, at: momentOf(s, nowText), scene: s, ...refs(s), ...asset }); continue; }
    const set = {}, before = {}, unset = [];
    for (const k of new Set([...Object.keys(w), ...Object.keys(s)])) {
      if (k === "id" || k === "chapter" || same(w[k], s[k])) continue;
      if (k in w) before[k] = w[k];
      if (k in s) set[k] = s[k]; else unset.push(k);
    }
    if (Object.keys(set).length || unset.length || asset.asset) out.push({ id: s.id, at: momentOf(w, planText), set, was: before, ...(unset.length ? { unset } : {}), ...refs(set), ...asset });
  }
  for (const w of plan.scenes) if (!here[w.id]) out.push({ id: w.id, remove: true, at: momentOf(w, planText) });
  const changed = lines.flatMap((l) => { const p = plan.lines.find((x) => x.id === l.id); return p && (p.text !== l.text || !same(p.fact_ids ?? [], l.fact_ids ?? [])) ? [{ id: l.id, was: p.text, was_fact_ids: p.fact_ids ?? [], text: l.text, fact_ids: l.fact_ids ?? [] }] : []; });
  return saveEdits(project, { scenes: out, lines: changed, unplaced: old.unplaced });
}

// Pictures you chose by hand (your own file, or another scene's), as long as the scene still shows them.
function chosenPictures(project, assets, old) {
  const out = {}, log = path.join(project, "edits.jsonl");
  const take = (id, a) => { if (a && assets[id] && same(assets[id], a)) out[id] = a; };
  for (const e of old.scenes) take(e.id, e.asset);
  if (has(log)) for (const e of fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))) {
    if (e.kind !== "scene" || !("asset" in (e.after ?? {}))) continue;
    if (e.undoes) delete out[e.id]; else take(e.id, e.after.asset);
  }
  return out;
}

// ---------------------------------------------------------------- putting them on a new plan
// A line you reworded, as long as the script still words it the way it was when you did.
const reworded = (edits) => [...edits.lines, ...edits.unplaced.filter((e) => !e.at)];
export function editedLine(edits, line) {
  const e = reworded(edits).find((e) => e.id === line.id && bare(e.was) === bare(line.text));
  return e ? { ...line, text: e.text, fact_ids: e.fact_ids } : line;
}

const SHOWS = { map: "map", city: "city", scene3d: "scene3d", board: "board", org_chart: "org" };
const KIND = { archive_photo: "a photo", archive_footage: "film", document: "a document", data_card: "a data card", quote_card: "a quote card", timeline: "a timeline", title_card: "a title card", map: "a map", city: "a city view", board: "a board shot", scene3d: "a 3D scene", org_chart: "an org chart" };

// The picture that starts on the same spoken words.
export function find(at, scenes, text) {
  const starts = scenes.filter((s) => bare(s.starts_at) === bare(at.starts_at));
  return starts.find((s) => bare(text[s.line_id]) === bare(at.words)) ?? starts.find((s) => s.line_id === at.line_id) ?? (starts.length === 1 ? starts[0] : null);
}
const swapRefs = (o, map) => ({ ...o, ...(o.backdrop ? { backdrop: map(o.backdrop) } : {}), ...(o.scene3d?.paper ? { scene3d: { ...o.scene3d, paper: map(o.scene3d.paper) } } : {}),
  ...(o.board ? { board: { ...o.board, add: o.board.add.map((i) => (i.from ? { ...i, from: map(i.from) } : i)) } } : {}) });

// plan: the new scenes; lines: the new lines, reworded ones included. Returns the scenes with your changes on them, and
// which changes went where. Nothing is written.
export function applyEdits(plan, lines, edits) {
  const text = Object.fromEntries(lines.map((l) => [l.id, l.text])), placed = [], unplaced = [], moved = {};
  const fail = (e, why) => { const { why: _, ...rest } = e; unplaced.push({ ...rest, why }); };
  let scenes = plan.map((s) => ({ ...s }));
  const list = [...edits.scenes, ...edits.unplaced.filter((e) => e.at)], taken = new Set();

  // Where each scene went, for changes that name another scene (a card's backdrop, a photo on the board).
  const goes = (e) => {
    const lost = Object.entries(e.refs ?? {}).filter(([, at]) => !find(at, plan, text) && !edits.scenes.some((a) => a.add && same(a.at, at)));
    return lost.length ? `it uses the picture of ${lost.map(([id, at]) => `${id} (“${short(at.starts_at, 40)}”)`).join(", ")}, which the new plan no longer has` : null;
  };
  const map = (e) => (id) => (e.refs?.[id] ? find(e.refs[id], scenes, text)?.id ?? id : id);

  for (const e of list.filter((e) => !e.add && !e.remove)) {
    const target = find(e.at, plan, text), s = target && scenes.find((x) => x.id === target.id);
    if (!s) { fail(e, `no picture starts on “${short(e.at.starts_at)}” any more`); continue; }
    if (taken.has(s.id)) { fail(e, `${s.id} already carries a newer change of yours`); continue; }
    if (s.visual !== e.at.visual && !e.set.visual) { fail(e, `that moment is now ${KIND[s.visual] ?? s.visual}, not ${KIND[e.at.visual] ?? e.at.visual}`); continue; }
    const lost = goes(e); if (lost) { fail(e, lost); continue; }
    if (e.set.starts_at && !bare(text[e.set.line_id ?? s.line_id]).includes(bare(e.set.starts_at))) { fail(e, `“${short(e.set.starts_at)}” is not said there any more`); continue; }
    const set = { ...e.set }; if (set.line_id) set.line_id = s.line_id;
    const next = { ...s, ...set }; for (const k of e.unset ?? []) delete next[k];
    if (SHOWS[next.visual] && !next[SHOWS[next.visual]]) { fail(e, `there is nothing to show there as ${KIND[next.visual]}`); continue; }
    scenes[scenes.indexOf(s)] = next; taken.add(s.id); moved[e.id] = s.id; placed.push({ e, to: s.id });
  }
  for (const e of list.filter((e) => e.remove)) {
    const at = find(e.at, scenes, text); if (!at) continue; // gone from the plan as well
    // Another change of yours may have moved a picture onto the same words: the one you took out is the one of its kind.
    const s = scenes.find((x) => x.visual === e.at.visual && x.line_id === at.line_id && bare(x.starts_at) === bare(e.at.starts_at)) ?? at;
    if (s.visual !== e.at.visual) { fail(e, `you took ${KIND[e.at.visual] ?? "a picture"} out there; the new plan has ${KIND[s.visual] ?? s.visual}`); continue; }
    scenes = scenes.filter((x) => x !== s); placed.push({ e, to: s.id });
  }
  const order = Object.fromEntries(lines.map((l, i) => [l.id, i]));
  const place = (s) => (order[s.line_id] ?? 1e6) * 1e5 + Math.max(0, bare(text[s.line_id]).indexOf(bare(s.starts_at)));
  for (const e of list.filter((e) => e.add)) {
    const line = lines.find((l) => bare(l.text) === bare(e.at.words)) ?? lines.find((l) => l.id === e.at.line_id && bare(l.text).includes(bare(e.at.starts_at)));
    if (!line) { fail(e, `“${short(e.at.starts_at)}” is not said any more`); continue; }
    const lost = goes(e); if (lost) { fail(e, lost); continue; }
    const s = { ...e.scene, line_id: line.id, ...(line.chapter ? { chapter: line.chapter } : {}) };
    if (scenes.some((x) => place(x) === place(s))) { fail(e, `another picture already starts on “${short(e.at.starts_at)}”`); continue; }
    const before = scenes.findIndex((x) => place(x) > place(s)), k = before < 0 ? scenes.length : before;
    // Its own number if that is free and of this chapter; else the number of the picture before it, with a letter.
    if (scenes.some((x) => x.id === s.id) || !s.id.startsWith(`${s.chapter}-`)) { const base = (scenes[Math.max(0, k - 1)]?.id ?? `${s.chapter}-S0`).replace(/[a-z]$/, ""); s.id = [..."abcdefghijklmnopqrstuvwxyz"].map((x) => base + x).find((id) => !scenes.some((x) => x.id === id)); }
    scenes.splice(k, 0, s); moved[e.id] = s.id; placed.push({ e, to: s.id });
  }
  // Last, when every picture has its place: the other scenes a change points to.
  for (const { e, to } of placed) if (e.refs) scenes = scenes.map((s) => (s.id === to ? swapRefs(s, map(e)) : s));
  for (const e of reworded(edits)) {
    const l = lines.find((l) => l.id === e.id);
    if (!l || bare(l.text) !== bare(e.text)) fail(e, l ? `the script now words this line differently: “${short(l.text, 90)}”` : "that line is not in the script any more");
  }
  return { scenes, placed, unplaced };
}

// Saves the new plan beside scenes.json and writes overrides.json again. Call it once the pictures have moved
// (lib/pictures.mjs) and scenes.json and lines.json are written.
export function savePlan(project, plan, planLines, result, edits) {
  const F = files(project), mine = (l) => reworded(edits).find((e) => e.id === l.id && e.text === l.text);
  // A line that carries your wording is planned as the agent had it, so the change still counts as yours.
  put(F.plan, { scenes: plan, lines: planLines.map((l) => { const e = mine(l); return { id: l.id, text: e?.was ?? l.text, fact_ids: e?.was_fact_ids ?? l.fact_ids }; }) });
  // Hand-chosen pictures are known by the list just placed; what could not be placed is kept to try again.
  saveEdits(project, { scenes: result.placed.filter((p) => p.e.asset).map((p) => ({ id: p.to, at: p.e.at, set: {}, asset: p.e.asset })), lines: [], unplaced: result.unplaced });
  return capture(project);
}

// What one change is, in a few words.
export function describe(e) {
  if (!e.at) return `${e.id} reworded: “${short(e.text, 80)}”`;
  const where = `${e.id}, on “${short(e.at.starts_at, 40)}”`;
  if (e.add) return `${where}: ${KIND[e.scene.visual] ?? e.scene.visual} you added`;
  if (e.remove) return `${where}: ${KIND[e.at.visual] ?? e.at.visual} you took out`;
  const what = [...Object.keys(e.set ?? {}).filter((k) => k !== "description"), ...(e.unset ?? []).map((k) => `no ${k}`), ...(e.asset ? ["picture"] : [])];
  return `${where}: ${what.map((k) => k.replace(/_/g, " ")).join(", ") || "description"}${e.set?.visual ? ` (now ${KIND[e.set.visual] ?? e.set.visual})` : ""}`;
}
export function dropUnplaced(project, n) {
  const e = loadEdits(project), gone = e.unplaced[n - 1];
  if (!gone) return null;
  saveEdits(project, { ...e, unplaced: e.unplaced.filter((x) => x !== gone) });
  return gone;
}
