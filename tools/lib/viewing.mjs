// Will people keep looking? The picture's half of retention.mjs: what the plan of the shots shows, for free, before anything is
// rendered. Three things ten channels in this field have in common and Panama (Dec 2026) did not: it opened on twelve seconds of
// a near black room, spent more than half its time on things to read, and kept one card up for twelve seconds.
//
//   the first shot    a picture, bright enough for a phone, not up too long, and the place named or shown within three seconds
//   reading           pages, cards, timelines and charts: never more than two in a row, and not more than about a third of the film. A
//                     page whose words the narrator is reading out counts for the row but not for the third: it is heard, not read
//   nothing new       a shot may be long, if something comes in every few seconds
//
// The planner is told the same numbers (run.mjs). What is left is advice on the plan's checks; nothing here stops a film.
import { execFileSync } from "node:child_process";

export const FIRST = { most: 8, place: 3, lit: 10 };   // seconds the first shot may stay; seconds until the place is there; percent of the picture that is lit (Panama's opening: 2, every other 3D set: 8 to 100)
export const READ = { inARow: 2, share: 35 };          // screens; percent of the film
export const QUIET = 8;                                // seconds without anything new

const READING = new Set(["document", "data_card", "timeline", "org_chart", "quote_card", "title_card", "board"]);
const MOVES = new Set(["footage", "archive_footage", "video", "scene3d", "city"]);   // these move by themselves
export const isReading = (s) => READING.has(s.visual);
const sec = (n) => `${n.toFixed(n < 10 && n % 1 > 0.04 && n % 1 < 0.96 ? 1 : 0)} s`, WHAT = { document: "a page", data_card: "a card", timeline: "a timeline", org_chart: "a chart", quote_card: "a card", title_card: "a card", board: "a pinboard" };

// ---------------------------------------------------------------- the first shot
const plain = (s) => ` ${String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;
// Every place the film's maps know.
export const placesOf = (shots) => [...new Set(shots.flatMap((s) => [...(s.map?.places ?? []), ...(s.map?.regions ?? [])].map((p) => p.name).concat((s.map?.fills ?? []).flatMap((f) => f.countries ?? []))))].filter((n) => plain(n).trim().length > 2);
// Does this shot say where we are? A map or a city does; else a place has to be written on it.
export function showsPlace(shot, places) {
  if (["map", "city"].includes(shot.visual) || shot.scene3d?.place?.trim()) return true;
  const said = shot.visual === "scene3d" ? "" : plain([...(shot.on_screen_text ?? shot.text ?? []), shot.label].join(" "));   // a 3D scene does not draw the planned words
  return places.some((p) => said.includes(plain(p)));
}
// `shots`: [{ id, visual, seconds, ... }] in order, chapter cards included. `lit`: percent of the first picture that is lit, or null when it is not there yet.
export function firstShotNotes(shots, { lit = null } = {}) {
  const out = [], a = shots[0]; if (!a) return out; const add = (text) => out.push({ id: a.id, text });
  if (a.visual === "chapter_card") return [{ id: a.id, text: `The film opens on a black chapter card for ${sec(a.seconds)}; start on the first picture (without "chapter_cards" in film.json there are no cards)` }, ...firstShotNotes(shots.slice(1), { lit })];
  if (isReading(a)) add(`The film opens on ${WHAT[a.visual]}: something to read. Open on a face, a place or something happening`);
  const up = a.closer?.at ?? a.seconds; if (up > FIRST.most) add(`The first picture stays up for ${sec(up)}; cut to a second one within ${FIRST.most}`);
  if (lit != null && lit < FIRST.lit) add(`The first picture is nearly black: ${Math.round(lit)}% of it is lit. Most people see it small, on a phone; choose a brighter one`);
  let at = 0, there = false; const places = placesOf(shots); for (const s of shots) { if (at >= FIRST.place) break; there ||= showsPlace(s, places); at += s.seconds; }
  if (!there) add(`Nothing says where we are in the first ${FIRST.place} seconds; write the place on the first picture, or start with a map`);
  return out;
}
// How much of a picture can be seen on a phone, in percent: small and in grey, what is brighter than a dim room. A film is
// looked at in its first three seconds, and the brightest moment counts.
export function litOf(file, film = /\.(mp4|mov|webm|mkv)$/i.test(file)) {
  const n = 64 * 36, b = execFileSync("ffmpeg", ["-v", "error", ...(film ? ["-t", String(FIRST.place)] : []), "-i", file, "-an", "-vf", `${film ? "fps=2," : ""}scale=64:36:flags=area,format=gray`, ...(film ? [] : ["-frames:v", "1"]), "-f", "rawvideo", "-"], { maxBuffer: 1 << 24 });
  let best = null; for (let i = 0; i + n <= b.length; i += n) best = Math.max(best ?? 0, b.subarray(i, i + n).reduce((k, v) => k + (v > 70), 0) * 100 / n);
  return best;
}

// ---------------------------------------------------------------- reading
// Stretches of more than two screens to read. A chapter card is a pause: it neither counts nor ends one.
export function readingRuns(shots, most = READ.inARow) {
  const runs = []; let now = [];
  for (const s of [...shots, null]) { if (s?.visual === "chapter_card") continue; if (s && isReading(s)) { now.push(s); continue; } if (now.length > most) runs.push(now); now = []; }
  return runs;
}
// `target`: the film's own mix, if it has one. A film that is meant to be made of pages may have as many as it asks for.
// `aloud`: the ids of the pages that are read out (readOutOn in evidence.mjs).
export function readingNotes(shots, target = null, aloud = new Set()) {
  const out = readingRuns(shots).map((r) => ({ id: r[0].id, text: `${r.length} screens to read in a row (${r[0].id} to ${r.at(-1).id}, ${sec(r.reduce((n, s) => n + s.seconds, 0))}); put a person, a place or a map after the second` }));
  const all = shots.filter((s) => s.visual !== "chapter_card"), total = all.reduce((n, s) => n + s.seconds, 0), share = total ? (100 * all.filter((s) => isReading(s) && !aloud.has(s.id)).reduce((n, s) => n + s.seconds, 0)) / total : 0;
  const most = Math.max(READ.share, target ? Math.round(target.documents + target.data + target.quotes) + 5 : 0);
  // Words that fill the screen are the end of a page, not a kind of page: on every one of them they are only one more card.
  const pages = all.filter((s) => s.visual === "document"), big = pages.filter((s) => s.key?.words); if (big.length > 1 && big.length * 2 > pages.length) out.push({ id: big.at(-1).id, text: `Key words fill the screen on ${big.length} of ${pages.length} pages; keep them for the half that matters most` });
  if (share > most) out.push({ id: null, text: `${Math.round(share)}% of the film is something to read (pages, cards, timelines, charts)${aloud.size ? ", without the pages that are read out" : ""}; keep it to about ${most}%` });
  return out;
}

// ---------------------------------------------------------------- nothing new
// When something new comes into a shot, in seconds: as the shots draw it (remotion/src/shots). null: it moves by itself.
export function newIn(c, fps) {
  const D = c.frames / fps, text = c.text ?? [], each = (list, from, step) => (list ?? []).map((_, i) => from + i * step), due = (list, from, step) => (list ?? []).map((x, i) => x.at ?? from + i * step), at = [0];
  if (MOVES.has(c.visual) || c.visual === "chapter_card") return null;
  if (["archive_photo", "archive_footage"].includes(c.visual)) at.push(...each(c.images, 0, D / Math.max(1, c.images?.length ?? 1)), ...(text.length ? [0.4] : []), ...(c.closer ? [c.closer.at] : []));
  if (c.visual === "data_card") at.push(...text.map((_, i) => (i ? c.textAt?.[i] ?? 0.6 + (i - 1) * 0.3 : 0.1)));
  if (c.visual === "timeline") { let last = 0; text.filter((s) => !/^source:/i.test(s.trim())).forEach((_, i, l) => { const said = c.textAt?.[i]; last = Math.max(said != null ? Math.max(0.5, said - 0.15) : 0.5 + i * Math.min(1.6, (D - 1.5) / l.length), i ? last + 0.4 : 0); at.push(last); }); }
  if (c.visual === "quote_card") { const n = Math.max(1, text.filter((s) => /["“'‘]/.test(s)).length); at.push(...Array.from({ length: n }, (_, i) => 0.75 + (i * D * 0.5) / n)); }
  if (c.visual === "document") { let prev = null; const n = c.images?.[0]?.size ? c.highlights ?? [] : null; if (n) n.forEach((b, i) => { prev = b[4] ?? (prev !== null ? prev + 0.8 : Math.min(1.4, D * 0.3) + i * 0.7); at.push(prev); }); else at.push(0.9); if (c.key) at.push(c.key.at); }
  if (c.visual === "org_chart") { const up = Object.fromEntries((c.org?.nodes ?? []).map((n) => [n.id, n.parent])), deep = (id, k = 0) => (up[id] && k < 9 ? deep(up[id], k + 1) + 1 : 0); at.push(...Object.keys(up).map((id) => 0.35 + deep(id) * 0.6), ...(c.org?.highlights ?? []).map((h) => h.at)); }
  if (c.visual === "map") at.push(...due(c.map?.places, 0.3, 0.25), ...due(c.map?.arrows, 0.8, 0.6), ...(c.map?.regions ?? []).flatMap((r) => r.at ?? []), ...each(c.map?.lines, 0.6, 0.9), ...(c.map?.one ? [c.map.one.there, ...(c.map.one.at == null ? [] : [c.map.one.at])] : []), ...(c.map?.dive ? [c.map.dive.at, c.map.dive.at + c.map.dive.seconds] : []), ...(c.map?.fills ?? []).flatMap((f) => [f.at, ...(f.until == null ? [] : [f.until])]));
  return [...new Set(at)].filter((t) => t >= 0 && t < D).sort((a, b) => a - b);
}
// The longest stretch of a shot in which nothing new comes in: { from, seconds }, or null for a picture that moves by itself.
export function quietIn(c, fps) {
  const at = newIn(c, fps); if (!at) return null; const D = c.frames / fps; let best = { from: 0, seconds: 0 };
  at.forEach((t, i) => { const gap = (at[i + 1] ?? D) - t; if (gap > best.seconds) best = { from: t, seconds: gap }; });
  return best;
}
const NEXT = { document: "mark the next words as they are said", map: "bring in a place, an arrow or a colour as it is named", data_card: "cut to a picture of what the number is about", timeline: "bring the dates in as they are said", org_chart: "light up the box being talked about" };
export function quietNotes(clips, fps) {
  return clips.flatMap((c) => { const q = quietIn(c, fps); return q && q.seconds > QUIET ? [{ id: c.id, text: `Nothing new for ${sec(q.seconds)}${q.from > 1 ? `, from ${sec(q.from)} into the shot` : ""}: cut it in two, or ${NEXT[c.visual] ?? "go to a second picture"}` }] : []; });
}

// ---------------------------------------------------------------- what the plan does about it
// A photo that stays up long is seen twice: whole, then closer, from the start of a caption near its middle. Not closer than its
// pixels allow (`width`: of the file), and not at all where that would hardly show.
const FRAME = [1190, 800];   // the room a photo has (Photo.tsx)
export function closerLook({ seconds, size, cues }) {
  if (seconds <= QUIET || !size) return null;
  const shown = size[0] * Math.min(FRAME[0] / size[0], FRAME[1] / size[1]), zoom = Math.min(1.32, (2 * size[0]) / shown); if (zoom < 1.2) return null;
  const mid = seconds / 2, near = cues.filter((t) => t > 3 && t < seconds - 3).sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))[0];
  return { at: near != null && Math.abs(near - mid) < 2.5 ? near : +(Math.round(mid * 30) / 30).toFixed(4), zoom: +zoom.toFixed(3) };
}
// The lines under a card's figure come in as they are said: { textAt }, when one of them is; one that is not said follows the one
// above it. `sayAt(word)`: when a word is spoken in the shot, or null. Each stays up long enough to be read.
export function cardTimes(text, seconds, sayAt) {
  const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""), first = new Set(String(text[0] ?? "").split(/\s+/).map(norm));
  const said = text.map((s, i) => { const t = !i ? [] : s.split(/\s+/).filter((w) => (/\d/.test(w) || norm(w).length >= 5) && !first.has(norm(w))).map(sayAt).filter((x) => x != null); return t.length ? Math.min(...t) - 0.15 : null; });
  if (!said.some((t) => t != null)) return {};
  let up = 0.3;   // the usual: the second line at 0.6 s, each next one 0.3 s later (Cards.tsx)
  return { textAt: text.map((s, i) => (i ? (up = +Math.max(up + 0.3, Math.min(said[i] ?? 0, seconds - Math.max(1.5, s.split(/\s+/).length / 3 + 0.7))).toFixed(4)) : null)) };
}
