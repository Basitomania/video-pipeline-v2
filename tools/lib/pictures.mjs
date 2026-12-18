// Everything in a film's assets/ is stored under the number of its shot: C1-S3.jpg, its pick, its credit, its film or 3D
// clip. After a new plan the numbers mean other shots, so before that plan is saved everything moves with the shot it was
// found for. What no shot wants any more is left out, so that a picture is missing (and searched for) rather than wrong.
//
// The new folder is made beside the old one and put in its place at once. The old one is kept whole as
// assets.before-<time>/ (copies share their space on a Mac's disk, so that costs next to nothing).
import fs from "node:fs";
import path from "node:path";
import { find, momentOf } from "./overrides.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const bare = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
const OWNED = /^(C\d+-S\d+[a-z]?)(\..+)$/;
const texts = (lines) => Object.fromEntries(lines.map((l) => [l.id, l.text]));

// ---------------------------------------------------------------- which shot is which
const FILLER = new Set("a an the of in on at by to from and with for c ca circa photo photograph photographic picture image portrait showing".split(" "));
const exactYears = (s) => new Set([...String(s ?? "").matchAll(/(\bc\.?\s*|\bca\.?\s*|\bcirca\s+)?\b(1[5-9]\d\d|20\d\d)\b(?!s)/gi)].filter((m) => !m[1]).map((m) => m[2]));
// How alike two descriptions of a wanted picture are, 0 to 1. Two different exact years are two different pictures.
export function alike(a, b) {
  if (bare(a) === bare(b)) return 1;
  const ya = exactYears(a), yb = exactYears(b); if (ya.size && yb.size && ![...ya].some((y) => yb.has(y))) return 0;
  const words = (s) => new Set(bare(s).split(" ").filter((w) => w && !FILLER.has(w) && !/^\d{4}s?$/.test(w))), p = words(a), q = words(b), both = [...p].filter((w) => q.has(w)).length;
  return both / Math.max(1, p.size + q.size - both);
}
// Old shot -> new shot for what was found in archives: the same words and much the same picture wanted, or the same picture
// wanted elsewhere. A page goes only where the same words on it are quoted.
function matchPictures(old, now, oldText, nowText, fixed) {
  const to = { ...fixed }, taken = new Set(Object.values(fixed)), pairs = [];
  for (const o of old) if (!(o.id in to)) {
    const there = find(momentOf(o, oldText), now, nowText);
    for (const n of now) {
      if (taken.has(n.id)) continue;
      const here = n === there, post = o.post_url || n.post_url, like = alike(o.asset_needed, n.asset_needed), named = !!bare(o.asset_needed);
      const fits = post ? o.post_url === n.post_url : bare(o.quote) !== bare(n.quote) ? false : here ? (named || bare(n.asset_needed) ? like >= 0.5 : true) : named && like >= 0.8;
      if (fits) pairs.push({ o: o.id, n: n.id, score: (here ? 4 : 0) + like + (o.id === n.id ? 0.01 : 0) });
    }
  }
  for (const p of pairs.sort((a, b) => b.score - a.score)) if (!(p.o in to) && !taken.has(p.n)) { to[p.o] = p.n; taken.add(p.n); }
  return to;
}
// The same for Blender clips: the same set at the same words, or the very same scene elsewhere. (Whether the clip is still
// right is for render3d/clips.mjs to say.)
function matchClips(old, now, oldText, nowText) {
  const to = {}, taken = new Set(), drawn = ({ paper, date, place, figure, lines, ...x }) => x, sets = now.filter((n) => n.visual === "scene3d" && n.scene3d);
  const go = (o, n) => { if (n && !taken.has(n.id)) { to[o.id] = n.id; taken.add(n.id); } };
  const mine = old.filter((o) => o.visual === "scene3d" && o.scene3d);
  for (const o of mine) { const n = find(momentOf(o, oldText), now, nowText); if (n?.scene3d?.set === o.scene3d.set && sets.includes(n)) go(o, n); }
  for (const o of mine) if (!to[o.id]) go(o, sets.find((n) => !taken.has(n.id) && same(drawn(n.scene3d), drawn(o.scene3d))));
  return to;
}

// ---------------------------------------------------------------- moving
function walk(dir, at = "") { return fs.readdirSync(path.join(dir, at), { withFileTypes: true }).flatMap((e) => { const f = path.join(at, e.name); return e.isDirectory() ? (e.name.endsWith(".frames") ? [] : walk(dir, f)) : e.isFile() ? [f] : []; }); }
const put = (dir, name, data) => fs.writeFileSync(path.join(dir, name), typeof data === "string" ? data : JSON.stringify(data, null, 1));

// before, after: { scenes, lines }, the film as it was and as it will be. `result` is what applyEdits gave back: pictures you
// chose go where your changes went, and their new names are written into it. Returns null when nothing has to move, else
// { moved, dropped, kept }: the shots whose picture moved and that no longer have a place, and the old folder's name.
export function followPictures(project, before, after, result = { placed: [], unplaced: [] }) {
  const dir = path.join(project, "assets"); if (!has(dir)) return null;
  const read = (f) => (has(path.join(dir, f)) ? J(path.join(dir, f)) : null), assets = read("assets.json") ?? {}, picks = read("plan.json"), found = read("candidates.json"), film = read("footage.json");
  const files = walk(dir), clip = (f) => f.startsWith(`render3d${path.sep}`), ownerOf = (f) => path.basename(f).match(OWNED)?.[1];
  const oldText = texts(before.lines), nowText = texts(after.lines), oldIds = new Set(before.scenes.map((s) => s.id)), nowIds = new Set(after.scenes.map((s) => s.id));
  const chosen = result.placed.filter((p) => p.e.asset), waiting = result.unplaced.filter((e) => e.asset);

  // Pictures you chose, then the rest. One whose change found no place waits under another name; nothing else takes it.
  const fixed = {}; for (const { e, to } of chosen) if (same(assets[e.id], e.asset)) fixed[e.id] = to;
  const held = new Set(waiting.filter((e) => same(assets[e.id], e.asset)).map((e) => e.id)), mine = new Set(chosen.map((p) => p.to));
  const to = matchPictures(before.scenes.filter((s) => !held.has(s.id)), after.scenes.filter((s) => !mine.has(s.id)), oldText, nowText, fixed);
  const clips = matchClips(before.scenes, after.scenes, oldText, nowText);
  // Something left from a shot that is in neither plan stays, unless its number is used again.
  const going = (map) => (id) => map[id] ?? (!oldIds.has(id) && !nowIds.has(id) ? id : undefined), go = going(to), goClip = going(clips);

  const owned = new Set([...files.filter((f) => !clip(f)).map(ownerOf), ...[assets, picks, found, film].flatMap((x) => Object.keys(x ?? {}))].filter(Boolean)), ownedClips = new Set(files.filter(clip).map(ownerOf).filter(Boolean));
  if ([...owned].every((id) => go(id) === id) && [...ownedClips].every((id) => goClip(id) === id) && chosen.every((p) => same(assets[p.to], p.e.asset)) && !waiting.some((e) => held.has(e.id))) return null;

  // ---- new names: each file once, with the shot it belongs to; a borrowed picture whose own shot is gone, with the borrower
  const name = new Map(), used = new Set();
  const call = (f, want) => {
    if (name.has(f)) return name.get(f);
    let n = want; for (let k = 2; used.has(n); k++) n = want.replace(OWNED, (_, id, rest) => `${id}.${k}${rest}`);
    if (has(path.join(dir, f))) { name.set(f, n); used.add(n); }
    return n;
  };
  const renamed = (f, id) => { const b = path.basename(f).replace(/^kept-/, ""); return path.join(path.dirname(f), OWNED.test(b) ? b.replace(OWNED, (_, o, rest) => `${id}${rest}`) : `${id}.${b}`); };
  for (const f of files) { const o = ownerOf(f), id = o && (clip(f) ? goClip(o) : go(o)); if (!o && !path.basename(f).startsWith("kept-")) call(f, f); else if (id) call(f, renamed(f, id)); }
  const carry = (a, id) => ({ ...a, ...(a.images ? { images: a.images.map((f) => call(f, renamed(f, id))) } : {}), ...(a.video ? { video: call(a.video, renamed(a.video, id)) } : {}) });
  const next = {};
  for (const { e, to: id } of chosen) next[id] = e.asset = carry(e.asset, id);
  for (const [id, a] of Object.entries(assets)) { const n = go(id); if (n && !next[n]) next[n] = carry(a, n); }
  const keep = (f) => path.join(path.dirname(f), `kept-${path.basename(f).replace(/^kept-/, "")}`);
  for (const e of waiting) e.asset = { ...e.asset, ...(e.asset.images ? { images: e.asset.images.map((f) => call(f, keep(f))) } : {}), ...(e.asset.video ? { video: call(e.asset.video, keep(e.asset.video)) } : {}) };

  // ---- the new folder
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"); let kept = `assets.before-${stamp}`;
  for (let n = 2; has(path.join(project, kept)); n++) kept = `assets.before-${stamp}-${n}`;
  const fresh = path.join(project, `assets.new-${process.pid}`); fs.mkdirSync(fresh);
  for (const [f, n] of name) { fs.mkdirSync(path.dirname(path.join(fresh, n)), { recursive: true }); fs.copyFileSync(path.join(dir, f), path.join(fresh, n), fs.constants.COPYFILE_FICLONE); }
  const rekey = (o, fn = (x) => x) => Object.fromEntries(Object.entries(o).flatMap(([id, x]) => (go(id) ? [[go(id), fn(x)]] : [])));
  put(fresh, "assets.json", next);
  if (picks) put(fresh, "plan.json", { ...rekey(picks), ...Object.fromEntries(chosen.map(({ e, to: id }) => [id, fixed[e.id] && picks[e.id]?.manual ? picks[e.id] : { pick: null, manual: true, note: "Your own choice of picture" }])) });
  if (found) put(fresh, "candidates.json", rekey(found));
  if (film) put(fresh, "footage.json", rekey(film, (x) => (x.cut?.sheet ? { ...x, cut: { ...x.cut, sheet: name.get(x.cut.sheet) ?? x.cut.sheet } } : x)));
  for (const d of ["render3d", "render3d/draft"]) { const m = read(`${d}/render3d.json`); if (m) put(fresh, `${d}/render3d.json`, Object.fromEntries(Object.entries(m).flatMap(([id, x]) => (goClip(id) ? [[goClip(id), { ...x, file: x.file && path.join(path.dirname(x.file), `${goClip(id)}.mp4`) }]] : [])))); }
  if (has(path.join(dir, "CREDITS.md"))) {
    const lines = fs.readFileSync(path.join(dir, "CREDITS.md"), "utf8").split("\n"), idOf = (l) => l.match(/^- (C\d+-S\d+[a-z]?):/)?.[1], out = [], done = new Set();
    const add = (l, id) => { if (!done.has(id + l.slice(l.indexOf(":")))) { done.add(id + l.slice(l.indexOf(":"))); out.push(l.replace(/^- [^:]+:/, `- ${id}:`).replace(/\(([^()\s]+)\)$/, (m, f) => (name.has(f) ? `(${name.get(f)})` : m))); } };
    // Under the number its file now has, since that is how tools/package.mjs finds it.
    for (const l of lines) { const id = idOf(l); if (!id) { out.push(l); continue; } const now = new Set([go(id), ...[...name].filter(([f]) => !clip(f) && ownerOf(f) === id).map(([, n]) => ownerOf(n))].filter(Boolean)); for (const n of now) add(l, n); }
    put(fresh, "CREDITS.md", out.join("\n"));
  }
  fs.rmSync(path.join(fresh, "review.html"), { force: true }); // shows the old numbers; the next search writes it again
  fs.renameSync(dir, path.join(project, kept)); fs.renameSync(fresh, dir);
  const held2 = new Set(Object.keys(assets));
  return { kept, moved: [...held2].filter((id) => go(id) && go(id) !== id).map((id) => [id, go(id)]), dropped: [...held2].filter((id) => !go(id) && !held.has(id)), map: to, moments: Object.fromEntries(before.scenes.flatMap((o) => { const n = find(momentOf(o, oldText), after.scenes, nowText); return n && n.visual === o.visual ? [[o.id, n.id]] : []; })) };
}

// ---------------------------------------------------------------- Shorts borrow the film's shots by number
const PICTURED = new Set(["archive_photo", "archive_footage", "document"]);
// Puts the new numbers in shorts.json. A shot that is gone is named so that the Shorts check fails on it, instead of showing
// whatever has its number now. Returns the ids of the Shorts that lost one.
export function followShorts(project, before, after) {
  const f = path.join(project, "shorts.json"); if (!has(f)) return [];
  const oldText = texts(before.lines), nowText = texts(after.lines), was = Object.fromEntries(before.scenes.map((s) => [s.id, s])), pictures = matchPictures(before.scenes, after.scenes, oldText, nowText, {});
  const lost = new Set(), doc = J(f);
  const to = (id, short, picture) => {
    const s = was[id]; if (!s) return id; // already marked as gone, or never there
    const there = find(momentOf(s, oldText), after.scenes, nowText), n = picture || PICTURED.has(s.visual) ? pictures[id] : there?.visual === s.visual ? there.id : null;
    if (!n) lost.add(short); return n ?? `gone:${id}`;
  };
  const next = { ...doc, shorts: doc.shorts.map((s) => ({ ...s, scenes: s.scenes.map((c) => ({ ...c, ...(c.from ? { from: to(c.from, s.id) } : {}), ...(c.backdrop ? { backdrop: to(c.backdrop, s.id, true) } : {}),
    ...(c.scene3d?.paper ? { scene3d: { ...c.scene3d, paper: to(c.scene3d.paper, s.id, true) } } : {}), ...(c.board ? { board: { ...c.board, add: c.board.add.map((i) => (i.from ? { ...i, from: to(i.from, s.id, true) } : i)) } } : {}) })) })) };
  if (same(next, doc)) return [];
  fs.copyFileSync(f, path.join(project, `shorts.before-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}.json`));
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(next, null, 1)); fs.renameSync(`${f}.tmp`, f);
  return [...lost];
}
