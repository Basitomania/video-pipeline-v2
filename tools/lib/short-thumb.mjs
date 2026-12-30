// The upright thumbnail of a Short (1080x1920), made of a few words and one of the Short's own pictures. Free.
//
// shorts.json, in a Short: "thumbnail": { "lines": ["TWO KEYS", "ONE DOOR"], "accent": 1, "shot": "S1-5" }
//   lines    1 to 3, at most five words in all; accent: which of them (0 is the first) is on the coloured block
//   shot     the picture: its fifth is "S1-5", as in the Short's own folder. A map, a photo, a page, film or a 3D scene
//   person   someone who stands in front, lifted off their photo: the photo's shot ("S1-7"). "stand": left or right, else right
//   pins     1 to 3 places of the shot's own map to circle, named as on that map: the ground is then a bright map of just that part,
//            with an arrow where the shot's map has one between two of them. The film's own thumbnails have the same two (tools/package.mjs)
//   by hand, when the picture does not sit well:  at (0 to 1, the moment of a film clip or 3D scene), zoom, x and y (0 to 100: which
//   part stays of what is cut off), down (0 to 1: where the picture's top edge is), color (red, gold, blue, green, plain)
// It is no part of the Short itself: changing it touches neither your yes, nor the video, nor the editor's check.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { drawStill, liftOff } from "./still.mjs";
import { sidesOf, thumbColor } from "./sides.mjs";
import { MAX_PINS, TALL, drawMap, fitTall, readOutline, standTall } from "./thumbmap.mjs";

const ROOT = path.resolve(import.meta.dirname, "../..");   // not from checks.mjs, which reads shorts.mjs, which reads this
export const THUMB = { lines: 3, words: 5, letters: 16 };
const has = (f) => fs.existsSync(f), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), num = (v, lo, hi) => v === undefined || (typeof v === "number" && v >= lo && v <= hi);
const CARDS = ["title_card", "data_card", "timeline", "org_chart", "quote_card"];   // words, not a picture
export const canShow = (visual) => !!visual && !CARDS.includes(visual);

// What is wrong with one: plain sentences, none if it is fine. A Short without a thumbnail has nothing wrong with it.
export function thumbProblems(s) {
  const t = s.thumbnail, out = []; if (t === undefined) return out;
  const lines = Array.isArray(t?.lines) ? t.lines : [], words = lines.join(" ").split(/\s+/).filter(Boolean).length;
  if (!lines.length || lines.length > THUMB.lines || lines.some((l) => typeof l !== "string" || !l.trim())) out.push(`1 to ${THUMB.lines} lines of words`);
  else if (lines.some((l) => l.length > THUMB.letters)) out.push(`"${lines.find((l) => l.length > THUMB.letters)}" is over ${THUMB.letters} letters: too small to read on a phone`);
  if (words > THUMB.words) out.push(`${words} words; at a glance ${THUMB.words} is the most`);
  if (!Number.isInteger(t?.accent) || t.accent < 0 || t.accent >= Math.max(1, lines.length)) out.push("the coloured line is not one of its lines");
  const n = Number(String(t?.shot ?? "").match(new RegExp(`^${s.id}-(\\d+)$`))?.[1]); if (!(n >= 1 && n <= s.scenes.length)) out.push(`its picture ${t?.shot || "(none)"} is not one of this Short's`);
  const who = Number(String(t?.person ?? "").match(new RegExp(`^${s.id}-(\\d+)$`))?.[1]); if (t?.person !== undefined && !(who >= 1 && who <= s.scenes.length)) out.push(`the person's photo ${t.person || "(none)"} is not one of this Short's`);
  if (t?.stand !== undefined && !["left", "right"].includes(t.stand)) out.push("the person stands left or right");
  if (t?.pins !== undefined && !(Array.isArray(t.pins) && t.pins.length >= 1 && t.pins.length <= MAX_PINS && t.pins.every((p) => typeof p === "string"))) out.push(`1 to ${MAX_PINS} places to circle`);
  if (!num(t?.at, 0, 1) || !num(t?.zoom, 0.5, 4) || !num(t?.x, 0, 100) || !num(t?.y, 0, 100) || !num(t?.down, 0, 0.8)) out.push("at and down go from 0 to 1, zoom from 0.5 to 4, x and y from 0 to 100");
  return out;
}

// What Claude gave as { lines, accent, picture }, as it is kept, or null without words or a picture. A picture the Short does not
// show gives way to the first that it does. `visualOf` says what a film's shot is, `placesOf` what its map names. Someone who is not
// on a photo in this Short, or a place its map does not name, is left out.
export function coverFrom(s, t, visualOf, placesOf = () => []) {
  const ok = s.scenes.map((c) => canShow(c.visual ?? visualOf(c.from))), named = s.scenes.findIndex((c, i) => ok[i] && (c.from ?? c.picture) === t?.picture), n = named < 0 ? ok.indexOf(true) : named;
  const lines = (t?.lines ?? []).map((l) => l.trim()).filter(Boolean).slice(0, THUMB.lines); if (n < 0 || !lines.length) return null;
  const kindOf = (c) => c.visual ?? visualOf(c.from), who = t.person ? s.scenes.findIndex((c) => (c.from ?? c.picture) === t.person && kindOf(c) === "archive_photo") : -1, c = s.scenes[n];
  const names = kindOf(c) === "map" ? c.map?.places?.map((p) => p.name) ?? placesOf(c.from) ?? [] : [], pins = [...new Set((t.pins ?? []).map((p) => names.find((x) => x.toLowerCase() === String(p).trim().toLowerCase())).filter(Boolean))].slice(0, MAX_PINS);
  return { lines, accent: Math.max(0, Math.min(lines.length - 1, Math.round(t.accent) || 0)), shot: `${s.id}-${n + 1}`, ...(who >= 0 && who !== n ? { person: `${s.id}-${who + 1}`, stand: t.stand === "left" ? "left" : "right" } : {}), ...(pins.length ? { pins } : {}) };
}

const fileOf = (project, id) => path.join(ROOT, "out", "package", path.basename(path.resolve(project)), "shorts", `${id}.thumbnail.jpg`);
const noteOf = (project, id) => path.join(project, "shorts", `${path.basename(path.resolve(project))}-${id}`, "thumbnail.json");
const keyOf = (t) => crypto.createHash("sha256").update(JSON.stringify(Object.entries(t).sort())).digest("hex").slice(0, 16);

// { lines, accent, shot, person, stand, pins, at: when the picture was made or null, old: it shows other words or another picture than are set now }
export function thumbOf(project, s) {
  const f = fileOf(project, s.id), n = noteOf(project, s.id), t = s.thumbnail, at = has(f) ? Math.round(fs.statSync(f).mtimeMs) : null;
  return { lines: t?.lines ?? [], accent: t?.accent ?? 0, shot: t?.shot ?? "", person: t?.person ?? "", stand: t?.stand ?? "right", pins: t?.pins ?? [], at, old: !!t && !!at && (has(n) ? J(n).key : "") !== keyOf(t) };
}

const seconds = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]);
const sizeOf = (f) => execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0", f], { encoding: "utf8" }).trim().split(",").slice(0, 2).map(Number);

// The picture of a shot, from the Short's timeline: { map } or { image, size, boxes }, or {} for a shot that is only words.
// `still(file, at)` keeps one frame of a clip and gives back its name.
export function pictureOf(clip, still, measure) {
  if (clip.map) return { map: clip };
  const film = clip.scene3d?.clip ?? clip.footage?.file; if (film) { const image = still(film); return { image, size: measure(image) }; }
  const im = clip.images?.[0] ?? clip.backdrop; if (!im?.file) return {};
  return { image: im.file, size: im.size ?? measure(im.file), ...(clip.visual === "document" && clip.images?.[0] ? { boxes: (clip.highlights ?? []).map((b) => b.slice(0, 4)) } : {}) };
}

// The bright map with its circles, and where the person before it stands: { image, pins, ring, arcs, at }. `cut` is their cut-out or null.
export function circled(clip, names, cut, stand, file, { color, shapes = [], ...more } = {}) {
  const map = clip.map, all = map?.places ?? [], places = names.map((n) => all.find((p) => p.name.toLowerCase() === n.trim().toLowerCase())), lost = names.filter((_, i) => !places[i]);
  if (!map) throw new Error(`${clip.id} is not a map, so nothing can be circled on it`);
  if (lost.length) throw new Error(`the map of ${clip.id} has no place called ${lost.join(", ")}; it has ${all.map((p) => p.name).join(", ") || "none"}`);
  const at = cut ? standTall(cut, stand) : { free: Array(Math.ceil(TALL[1] / 20)).fill(TALL[0]) }, view = fitTall(places, at.free, stand === "right" ? "left" : "right", map.span);
  if (!view.apart) throw new Error(`${places.map((p) => p.name).join(", ")} lie too close together to circle apart: circle fewer`);
  // The countries lit on the shot's map are lit here too, except in the colour the words stand on.
  drawMap(view, file, { ...more, size: TALL, lit: (map.fills ?? []).map((f, i) => ({ color: f.color, rings: shapes[i] })).filter((l) => l.color !== color) }); const n = (x) => places.findIndex((p) => p.name === x);
  return { pins: view.pins, ring: view.ring, wide: view.scale < 25000, arcs: (map.arrows ?? []).map((a) => [n(a.from), n(a.to)]).filter((a) => a.every((i) => i >= 0)), ...(at.at ? { at: at.at } : {}) };
}

// Makes it, and says so. It needs the Short's timeline (tools/shorts.mjs --plan), not its video.
export async function makeThumb(project, s, { to } = {}) {
  const slug = `${path.basename(path.resolve(project))}-${s.id}`, pub = path.join(ROOT, "remotion", "public", slug), tl = path.join(pub, "timeline.json"), t = s.thumbnail, wrong = thumbProblems(s).filter((p) => !/at a glance|over \d+ letters/.test(p));
  if (!t) throw new Error("no words for a thumbnail yet: write them on the Shorts page, or as \"thumbnail\" in shorts.json");
  if (wrong.length) throw new Error(`its thumbnail: ${wrong.join("; ")}`);
  if (!has(tl)) throw new Error("it has no preview yet, so no picture to make a thumbnail of: hear it with the test voice first");
  const clips = J(tl).clips, clip = clips.find((c) => c.id === t.shot); if (!clip) throw new Error(`${t.shot} is not in its preview: bring that up to date first (--plan)`);
  const work = path.join(pub, "thumb"), file = to ?? fileOf(project, s.id); fs.mkdirSync(work, { recursive: true }); fs.mkdirSync(path.dirname(file), { recursive: true });
  try {
    const still = (f) => { const src = path.join(pub, f); execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", Math.max(0, Math.min(seconds(src) - 0.1, seconds(src) * (t.at ?? 0.6))).toFixed(2), "-i", src, "-frames:v", "1", "-q:v", "2", path.join(work, "still.jpg")]); return "thumb/still.jpg"; };
    const { lines, accent, zoom, x, y, down } = t, tmp = path.join(work, "new.jpg"), stand = t.stand ?? "right", photo = t.person && clips.find((c) => c.id === t.person), more = {}; let cut = null;
    const color = thumbColor(t.color, [...(clip.map?.fills ?? []).flatMap((f) => f.countries ?? []), ...(photo?.text ?? [])], sidesOf(project));   // the side's own colour, as in the film
    if (t.person) {
      const im = photo?.visual === "archive_photo" && !photo.footage && photo.images?.[0]?.file; if (!im) throw new Error(`${t.person} is not a photo, so nobody can be lifted off it`);
      const f = path.join(work, "person.png"); if (!liftOff(path.join(pub, im), f)) throw new Error(`nobody could be lifted off the photo of ${t.person}`);
      cut = readOutline(f, sizeOf(f)); Object.assign(more, { cutout: "thumb/person.png", at: standTall(cut, stand).at });
    }
    if (t.pins) Object.assign(more, circled(clip, t.pins, cut, stand, path.join(work, "map.png"), { color, shapes: clip.map?.world ? J(path.join(pub, clip.map.world)).fills : [] }), { image: "thumb/map.png" });
    await drawStill("Upright", tmp, path.join(work, "props.json"), { project: slug, format: "tall", thumb: { lines, accent, color, zoom, x, y, down, ...(t.pins ? {} : pictureOf(clip, still, (f) => sizeOf(path.join(pub, f)))), ...more } });
    fs.renameSync(tmp, file);   // the one there was stays until the new one is whole
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
  if (!to) fs.writeFileSync(noteOf(project, s.id), JSON.stringify({ key: keyOf(t), at: new Date().toISOString() }));
  return file;
}
