// The upload, which you do by hand in YouTube Studio: what you have pasted there so far, and what is on YouTube.
//
//   projects/<p>/published.json   { film: { list: { title: { at, sum } }, up: { id, url, day, at, title, file, key, sums } }, S1: { up } }
//
// A tick is for the words or the file as they were when you ticked it: when they change, it says so, before the upload and after
// it. Nothing here talks to YouTube.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./checks.mjs";
import { fileOf, keyOfFile, rendersOf } from "./editor.mjs";
import { playing } from "./notes.mjs";
import { titleOf } from "./shorts-now.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f), sha = (x) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 12);
export class PublishError extends Error {}
const file = (project) => path.join(project, "published.json"), load = (project) => (has(file(project)) ? J(file(project)) : {});
const save = (project, d) => { fs.writeFileSync(`${file(project)}.tmp`, JSON.stringify(d, null, 1)); fs.renameSync(`${file(project)}.tmp`, file(project)); };
const shortsOf = (project) => { const f = path.join(project, "shorts.json"); return has(f) ? J(f).shorts.map((s) => s.id) : []; };
const known = (project, what) => { if (what !== "film" && !shortsOf(project).includes(what)) throw new PublishError("There is no such Short"); return what; };

// ---------------------------------------------------------------- the list, in the order YouTube Studio asks for it
// { id: what it holds now }. A step without words or a file of its own holds nothing (""), one that this film does not need is left out.
function contentOf(project) {
  const P = (...a) => path.join(project, ...a), out = path.join(ROOT, "out", "package", path.basename(project)), u = has(P("upload.json")) ? J(P("upload.json")) : null, read = (f) => (has(path.join(out, f)) ? fs.readFileSync(path.join(out, f), "utf8") : null);
  const film = fileOf(project, "film"), pics = ["A", "B", "C"].map((x) => path.join(out, `thumbnail-${x}.jpg`)).filter(has), text = read("description.txt");
  const all = { file: film && keyOfFile(film), title: u && titleOf(project), description: text, thumbnail: pics.length ? pics.map(keyOfFile) : null, playlist: "", audience: "", ai: "", tags: u?.tags?.length ? u.tags : null, language: "",
    subtitles: read("subtitles.srt"), endscreen: "", checks: "", watch: "", comment: u?.pinned_comment || null, sources: /are in the first comment/.test(text ?? "") ? read("sources.txt") : null };
  return Object.fromEntries(Object.entries(all).filter(([, v]) => v !== null && v !== undefined).map(([id, v]) => [id, sha(v)]));
}
const upOf = (project, what, up = load(project)[what]?.up) => { if (!up) return null; const f = fileOf(project, what), { sums, key, ...rest } = up; return { ...rest, newer: !!f && !!key && keyOfFile(f) !== key }; };
// { up, title, steps: [{ id, state: "open" | "done" | "changed", at }], voice, scenes }
export function uploadOf(project) {
  const { list = {}, up } = load(project).film ?? {}, { tl, dir } = playing(project), cap = path.join(dir, "audio", "captions.json");
  const steps = Object.entries(contentOf(project)).map(([id, sum]) => { const tick = list[id], same = tick?.sum === sum || up?.sums?.[id] === sum; return { id, state: (tick || up?.sums?.[id]) && !same ? "changed" : tick ? "done" : "open", at: tick?.at ?? null }; });
  return { up: upOf(project, "film", up), title: titleOf(project), steps, voice: has(cap) && J(cap).engine === "elevenlabs", scenes: !!tl?.clips.some((c) => c.scene3d || c.city) };
}
// What is on YouTube: { film: { url, day, title, newer }, S1: ... }, only those that are.
export const onYouTube = (project) => { const d = load(project); return Object.fromEntries(Object.keys(d).filter((w) => d[w].up).map((w) => [w, upOf(project, w, d[w].up)])); };

// ---------------------------------------------------------------- what you say about it
// Which title the film has on YouTube. The upload package is made from the titles and not from this pick, so the file keeps its
// time: a package newer than its words is not called out of date for it.
export function useTitle(project, title) {
  const f = path.join(project, "upload.json"), name = String(title ?? "").trim(); if (!has(f)) throw new PublishError("There is no upload package yet"); if (!name || name.length > 100 || /[<>]/.test(name)) throw new PublishError("A title is 1 to 100 characters, without < or >");
  const { atime, mtime } = fs.statSync(f), u = J(f); if (u.title_used === name) return; fs.writeFileSync(`${f}.tmp`, JSON.stringify({ ...u, title_used: name }, null, 2)); fs.utimesSync(`${f}.tmp`, atime, mtime); fs.renameSync(`${f}.tmp`, f);
}
export function tick(project, id, on) {
  const sum = contentOf(project)[id]; if (!sum) throw new PublishError("That is not on the list"); const d = load(project), film = (d.film ??= {});
  film.list = { ...film.list }; if (on) film.list[id] = { at: new Date().toISOString(), sum }; else delete film.list[id]; save(project, d);
}
// A video's id from any of its addresses: the one people watch, the short one, a Short's, or the one in YouTube Studio.
export function videoId(address) {
  let u; try { u = new URL(/^https?:\/\//i.test(address) ? address : `https://${address}`); } catch { return null; }
  const host = u.hostname.toLowerCase().replace(/^(www|m)\./, ""), [a, b] = u.pathname.split("/").filter(Boolean), id = host === "youtu.be" ? a : host === "youtube.com" ? (a === "watch" ? u.searchParams.get("v") : ["shorts", "live"].includes(a) ? b : null) : host === "studio.youtube.com" && a === "video" ? b : null;
  return /^[\w-]{11}$/.test(id ?? "") ? id : null;
}
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };
// `day` can be earlier: then the file is the last one that was rendered by the end of that day, and not a later one.
export function markUploaded(project, what, { url, title, day = today() }) {
  known(project, what); const id = videoId(String(url ?? "").trim()), d = load(project); if (!id) throw new PublishError("Paste the video’s link, like https://youtu.be/… or the address of its page in YouTube Studio");
  const end = /^\d{4}-\d\d-\d\d$/.test(day) ? new Date(`${day}T23:59:59.999`).getTime() : NaN; if (!Number.isFinite(end) || day > today() || day < "2005-04-23") throw new PublishError("That is not a day it can have been uploaded on");
  const other = Object.keys(d).find((w) => w !== what && d[w].up?.id === id); if (other) throw new PublishError(`That link is ${other === "film" ? "the film" : `Short ${other}`} already`);
  const name = String(title ?? "").trim() || (what === "film" ? titleOf(project) : J(path.join(project, "shorts.json")).shorts.find((s) => s.id === what).title); if (name.length > 100 || /[<>]/.test(name)) throw new PublishError("A title is 1 to 100 characters, without < or >");
  if (what === "film" && has(path.join(project, "upload.json"))) useTitle(project, name);
  const f = rendersOf(project, what).find((x) => fs.statSync(x).mtimeMs <= end) ?? null;
  (d[what] ??= {}).up = { id, url: what === "film" ? `https://youtu.be/${id}` : `https://youtube.com/shorts/${id}`, day, at: new Date().toISOString(), title: name, file: f && path.relative(ROOT, f), key: f && keyOfFile(f), ...(what === "film" ? { sums: contentOf(project) } : {}) }; save(project, d);
}
export function takeDown(project, what) { const d = load(project); if (!d[known(project, what)]?.up) throw new PublishError("That is not marked as uploaded"); delete d[what].up; if (!Object.keys(d[what]).length) delete d[what]; save(project, d); }
