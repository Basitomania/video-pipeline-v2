// What you said yes to, in projects/<p>/approvals.json. The paid and final steps look here themselves, so it makes no
// difference whether they are started from the terminal, the Studio or another tool:
//
//   script     the words exactly as they read now          asked for by tools/voice/run.mjs, when there is a line to pay for
//   downloads  each picture, film, post or map tile        asked for by every tool that downloads
//   cut        the film exactly as it is planned now       asked for by tools/assemble/remotion.mjs, for the whole, full-size film
//   3d         each 3D shot, by eye (tools/lib/looks.mjs)   asked for by the same whole, full-size film
//   short      a Short's words and pictures, in its own folder: covers its voice and its render
//
// A yes belongs to a version: the key is worked out from the content, so after any edit it no longer matches and the step
// asks again. Drafts, previews, searches and the free test voice never ask. Give one with tools/approve.mjs or in the Studio.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { platformOf } from "./posts.mjs";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f);
const sha = (x) => crypto.createHash("sha256").update(typeof x === "string" || Buffer.isBuffer(x) ? x : JSON.stringify(x)).digest("hex").slice(0, 24);
const rel = (project) => path.relative(ROOT, path.resolve(project)) || ".";
export class NotApproved extends Error { constructor(m) { super(m); this.name = "NotApproved"; } }

const fileOf = (project) => path.join(project, "approvals.json");
export const loadApprovals = (project) => ({ downloads: {}, log: [], ...(has(fileOf(project)) ? J(fileOf(project)) : {}) });
// One change at a time, also between two programs: a folder that only one of them can make.
export function change(project, fn) {
  const f = fileOf(project), lock = `${f}.lock`, t0 = Date.now();
  for (;;) {
    try { fs.mkdirSync(lock); break; } catch (e) { if (e.code !== "EEXIST") throw e; }
    if (Date.now() - t0 > 5000) break; // left behind by a program that was killed
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
  }
  try { const a = loadApprovals(project); fn(a); a.log = a.log.slice(-200); fs.writeFileSync(`${f}.tmp`, JSON.stringify(a, null, 1)); fs.renameSync(`${f}.tmp`, f); return a; }
  finally { try { fs.rmdirSync(lock); } catch { /* already gone */ } }
}

// ---------------------------------------------------------------- versions
const isShort = (project) => has(path.join(project, "short.json"));
// Enough of a large file to notice any change to it, without reading a 300 MB recording each time.
export function printOf(f) {
  const { size } = fs.statSync(f), part = 1 << 18; if (size <= part * 4) return sha(fs.readFileSync(f));
  const fd = fs.openSync(f, "r"), h = crypto.createHash("sha256").update(String(size));
  for (let i = 0; i < 16; i++) { const b = Buffer.alloc(part); fs.readSync(fd, b, 0, part, Math.floor(((size - part) * i) / 15)); h.update(b); }
  fs.closeSync(fd); return h.digest("hex").slice(0, 24);
}
export function scriptKey(project) {
  const f = path.join(project, "lines.json"); if (!has(f)) return null;
  return sha(J(f).map((l) => [l.id, l.text.replace(/\s+/g, " ").trim(), l.fact_ids ?? []]));
}
// The film as planned: every shot, word and file in it. Left out: which 3D clips are rendered yet, since the final render
// makes those itself.
export function cutKey(project, { bgm = "auto" } = {}) {
  const slug = path.basename(path.resolve(project)), pub = path.join(ROOT, "remotion", "public", slug), f = path.join(pub, "timeline.json"); if (!has(f)) return null;
  const { blender, ...t } = J(f), files = {};
  const clips = t.clips.map((c) => { const { clip, ...set } = c.scene3d ?? {}; return { ...c, scene3d: c.scene3d ? set : null }; });
  for (const c of clips) for (const name of [...c.images.map((i) => i.file), c.backdrop?.file, c.footage?.file, c.scene3d?.paper].filter(Boolean)) if (!files[name] && has(path.join(pub, name))) files[name] = printOf(path.join(pub, name));
  for (const [dir, want] of [["audio", /^voice\.wav$/], ["music", /^[^.]/]]) { const d = path.join(project, dir); if (has(d)) for (const n of fs.readdirSync(d).filter((n) => want.test(n)).sort()) if (fs.statSync(path.join(d, n)).isFile()) files[`${dir}/${n}`] = printOf(path.join(d, n)); }
  return sha([{ ...t, clips }, files, bgm]);
}
export function shortKey(project) {
  const P = (...a) => path.join(project, ...a); if (!has(P("lines.json")) || !has(P("scenes.json"))) return null;
  return sha([J(P("lines.json")), J(P("scenes.json")), has(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {}]);
}
const KEY = { script: scriptKey, cut: cutKey, short: shortKey };

// ---------------------------------------------------------------- what is waiting to be downloaded: [{ key, scene, title, from, licence, mb, page }]
const scenesOf = (project) => (has(path.join(project, "scenes.json")) ? J(path.join(project, "scenes.json")).scenes : []);
const listFile = (project, name) => { const f = path.join(project, "assets", name); return has(f) ? J(f) : {}; };
export const pictureName = (id, f) => `${id}.${f.kind === "page" ? "jpg" : f.url.split("?")[0].split(".").pop().toLowerCase().replace("jpeg", "jpg")}`;
export const pictureKey = (id, f) => `picture ${id} ${f.url}`;
// Whether the file a scene shows was downloaded for another pick than the one it has now. The download step notes where each file
// came from (`got` in plan.json: { url, print }); for a film from before that, CREDITS.md tells it,
// when it names another of the pictures found for this scene.
export function otherPick(project, id, p, found, assets = listFile(project, "assets.json")) {
  const f = found[p.pick], shown = assets[id]?.images ?? []; if (!f || !shown.length || shown.some((n) => /\.own\d+\./.test(n))) return false;
  if (p.got) return p.got.url !== f.url;
  const cf = path.join(project, "assets", "CREDITS.md"), said = has(cf) ? fs.readFileSync(cf, "utf8").split("\n").filter((l) => l.startsWith(`- ${id}: `)) : [];
  const names = (x) => said.some((l) => l.endsWith(` ${x.page}`)); return !names(f) && found.some(names);
}
// A picked picture is wanted unless it is here already, or the scene shows another you gave it.
export function picturesWaiting(project) {
  const plan = listFile(project, "plan.json"), cand = listFile(project, "candidates.json"), assets = listFile(project, "assets.json"), here = (f) => has(path.join(project, "assets", f)), real = new Set(scenesOf(project).map((s) => s.id));
  return Object.entries(plan).flatMap(([id, p]) => {
    const f = p.pick == null ? null : cand[id]?.found?.[p.pick]; if (!f || f.by_hand || !real.has(id)) return [];
    if (!otherPick(project, id, p, cand[id].found, assets) && (here(pictureName(id, f)) || (assets[id]?.images?.length && assets[id].images.every(here)))) return [];
    return [{ key: pictureKey(id, f), scene: id, title: f.title, from: f.source, licence: f.licence, mb: f.bytes ? +(f.bytes / 1048576).toFixed(1) : null, page: f.page ?? f.url }];
  });
}
export const filmKey = (id, c) => `film ${id} ${c.url}`;
export const MAX_FILM_MB = 400; // larger source files are listed but not downloaded
export function filmWaiting(project, only = null) {
  const store = listFile(project, "footage.json");
  return scenesOf(project).filter((s) => (s.visual === "archive_footage" || s.footage_query) && (!only || s.id === only)).flatMap((s) => {
    const e = store[s.id], c = e?.pick == null ? null : e.found[e.pick]; if (!c || c.by_hand || c.mb > MAX_FILM_MB || has(path.join(project, "assets", "footage", `${s.id}.src.mp4`))) return [];
    return [{ key: filmKey(s.id, c), scene: s.id, title: c.label ? `${c.title} (${c.label})` : c.title, from: c.source, licence: c.licence, mb: c.mb, page: c.page }];
  });
}
export const postKey = (id, url) => `post ${id} ${url}`;
// The scenes that show a social post: one the script planned, or a quotation whose source is a post.
export function postScenes(project, only = null) {
  const ff = path.join(project, "facts.json"), sources = has(ff) ? Object.fromEntries(J(ff).sources.map((s) => [s.id, s])) : {};
  return scenesOf(project).map((s) => {
    const cited = ["quote_card", "document"].includes(s.visual) ? (s.source_ids ?? []).map((id) => sources[id]?.url).find((u) => platformOf(u) && !platformOf(u).refuse) : null;
    return { s, url: s.post_url ?? cited ?? null };
  }).filter((x) => x.url && (!only || x.s.id === only));
}
export function postsWaiting(project, only = null) {
  const assets = listFile(project, "assets.json");
  return postScenes(project, only).filter(({ s, url }) => assets[s.id]?.post !== url && !(s.post_own && has(path.join(project, "assets", `${s.id}.post.png`)))).map(({ s, url }) => ({ key: postKey(s.id, url), scene: s.id, title: url, from: new URL(url).host, licence: "public post, quoted", mb: null, page: url }));
}
export const tileKey = (t) => `tile ${t.z}/${t.x}/${t.y}`;
export const cityKey = (c) => `city ${c.lon},${c.lat},${c.radius ?? ""}`;
export async function mapsWaiting(project) {
  const [{ missingTiles }, { missingCities }] = await Promise.all([import("../maps/terrain.mjs"), import("../maps/city.mjs")]), scenes = scenesOf(project);
  return [...(await missingTiles(scenes)).map((t) => ({ key: tileKey(t), tile: true, title: `elevation tile ${t.z}/${t.x}/${t.y}`, from: "AWS Terrain Tiles", licence: "open data", mb: 0.12 })),
    ...missingCities(scenes, project).map((s) => ({ key: cityKey(s.city), scene: s.id, title: `streets around ${s.city.label || `${s.city.lat}, ${s.city.lon}`}`, from: "OpenStreetMap (Overpass)", licence: "ODbL", mb: 3 }))];
}

// ---------------------------------------------------------------- saying yes, and asking for it
export function state(project, what, opts) {
  const key = KEY[what](project, opts), a = loadApprovals(project)[what];
  return !key ? "nothing yet" : !a ? "not approved" : a.key === key ? "approved" : "changed";
}
// `by`: "terminal" or "studio". `expected`: the version the person was shown; if it is another by now, nothing is approved.
export function approve(project, what, { by = "terminal", expected, ...opts } = {}) {
  const key = KEY[what](project, opts); if (!key) throw new NotApproved(`There is no ${what} to approve yet`);
  if (expected && expected !== key) throw new NotApproved("This changed since you looked at it. Have another look.");
  const at = new Date().toISOString();
  return change(project, (a) => { a[what] = { key, at, by }; a.log.push({ at, what, key, by }); })[what];
}
export function approveDownloads(project, items, { by = "terminal" } = {}) {
  const at = new Date().toISOString();
  change(project, (a) => { for (const i of items) a.downloads[i.key] = { at, by, ...(i.licence ? { licence: i.licence } : {}) }; a.log.push({ at, what: `${items.length} downloads`, by }); });
}
export function withdraw(project, what) { change(project, (a) => { if (what === "downloads") a.downloads = {}; else delete a[what]; a.log.push({ at: new Date().toISOString(), what: `${what} withdrawn` }); }); }

const how = (project, what, extra = "") => `node tools/approve.mjs ${what} --project ${rel(project)}${extra}`;
// A Short is approved from its film, by name.
const ofShort = (project) => { const id = J(path.join(project, "short.json")).id; return how(path.dirname(path.dirname(path.resolve(project))), "shorts", ` --only ${id}`); };
function need(project, what, command, opts) {
  const s = state(project, what, opts); if (s === "approved") return;
  const name = { script: "The script", cut: "This cut", short: "This Short" }[what];
  throw new NotApproved(`${name} ${s === "changed" ? "changed since you approved it" : "is not approved yet"}, so nothing was started.\nLook at it, then: ${command}`);
}
export const requireScript = (project) => (isShort(project) ? need(project, "short", ofShort(project)) : need(project, "script", how(project, "script")));
export const requireCut = (project, opts = {}) => (isShort(project) ? need(project, "short", ofShort(project)) : need(project, "cut", how(project, "cut", opts.flags ? ` ${opts.flags}` : ""), opts));
export function requireDownloads(project, items, what) {
  const yes = loadApprovals(project).downloads, left = items.filter((i) => !yes[i.key]); if (!left.length) return;
  const list = left.slice(0, 12).map((i) => `  ${[i.scene, i.title, i.licence].filter(Boolean).join(" | ")}`).join("\n");
  throw new NotApproved(`${left.length} of ${items.length} downloads ${left.length > 1 ? "are" : "is"} not approved yet, so nothing was downloaded:\n${list}${left.length > 12 ? `\n  and ${left.length - 12} more` : ""}\nLook at them, then: ${how(project, what)}`);
}
