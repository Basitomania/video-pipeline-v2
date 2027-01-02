// How people watch what is on YouTube. You download two files in YouTube Studio and drop them on the Results page; nothing here
// talks to YouTube.
//
//   the viewing curve   Advanced mode, report "Audience retention": a zip with All.csv, how many are still watching at each 1% of one video
//   the numbers         Advanced mode, Content: a zip with "Table data.csv", one row for each video of the channel
//
//   projects/<p>/results.json   { film: { id, seconds, moved, lines: [{ id, text, start, end }], curve: { at, from, to, points: [[second, percent]] }, numbers: { at, from, to, views, ... } }, S1: ... }
//
// The curve knows nothing about the film, so the lines are kept with it, at the times they have in the video that is up: the film
// can change later, and the curve is still read against the words people heard.
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { ROOT } from "./checks.mjs";
import { playing } from "./notes.mjs";
import { onYouTube } from "./published.mjs";
import { HOOK_SECONDS, retentionOf } from "./retention.mjs";
import { cells } from "./rising.mjs";

export class ResultsError extends Error { constructor(message, status) { super(message); if (status) this.status = status; } }
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f), MOST = 8e6;
const file = (project) => path.join(project, "results.json"), load = (project) => (has(file(project)) ? J(file(project)) : {});
const save = (project, d) => { if (!Object.keys(d).length) return fs.rmSync(file(project), { force: true }); fs.writeFileSync(`${file(project)}.tmp`, JSON.stringify(d)); fs.renameSync(`${file(project)}.tmp`, file(project)); };

// ---------------------------------------------------------------- the files
// The tables in a zip: [{ name, text }]. Only what these downloads use: stored or deflated, and nothing larger than they are.
export function unzip(b) {
  const broken = () => new ResultsError("That zip could not be opened. Download it again"); let end = b.length - 22; while (end >= 0 && b.readUInt32LE(end) !== 0x06054b50) end--; if (end < 0) throw broken();
  const out = []; let at = b.readUInt32LE(end + 16);
  try {
    for (let n = Math.min(b.readUInt16LE(end + 10), 100); n > 0; n--) {
      if (b.readUInt32LE(at) !== 0x02014b50) throw broken();
      const how = b.readUInt16LE(at + 10), size = b.readUInt32LE(at + 20), named = b.readUInt16LE(at + 28), name = b.toString("utf8", at + 46, at + 46 + named), head = b.readUInt32LE(at + 42); at += 46 + named + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
      if (!/\.csv$/i.test(name) || name.startsWith("__MACOSX") || ![0, 8].includes(how)) continue;
      const from = head + 30 + b.readUInt16LE(head + 26) + b.readUInt16LE(head + 28), raw = b.subarray(from, from + size);
      out.push({ name: path.basename(name), text: (how ? zlib.inflateRawSync(raw, { maxOutputLength: MOST }) : raw).toString("utf8") });
    }
  } catch (e) { throw e instanceof ResultsError ? e : broken(); }
  return out;
}

// "12.5", "1,204", "4.1%"; nothing there is null, which is not a zero.
const num = (s) => { const t = String(s ?? "").replace(/[,%\s]/g, ""); return t !== "" && Number.isFinite(+t) ? +t : null; };
// "0:03:12", "3:12" or seconds.
const secs = (s) => (/^\d+(:\d+){1,2}(\.\d+)?$/.test(String(s ?? "").trim()) ? String(s).trim().split(":").reduce((a, x) => a * 60 + +x, 0) : num(s));
// YouTube heads the thumbnail columns "Impressions" in some downloads and "Thumbnail impressions" in others.
const COLUMNS = { id: [/^(content|video|video id)$/i, String], title: [/^video title$/i, String], views: [/^views$/i, num], impressions: [/^(thumbnail )?impressions$/i, num], clicks: [/^(thumbnail |impressions )+click.through rate/i, num], seconds: [/^average view duration/i, secs], percent: [/^average percentage viewed/i, num], hours: [/^watch time/i, num], subscribers: [/^subscribers$/i, num] };

const curveHead = (rows) => rows.findIndex((r) => r.length > 1 && /^video position/i.test(r[0]) && r.some((c) => /absolute audience retention/i.test(c)));
// The right report, with headings and nothing under them: what YouTube gives for a video few people have watched.
const noCurve = (rows) => { const h = curveHead(rows); return h >= 0 && rows.slice(h + 1).every((r) => r.every((c) => !String(c).trim())); };
function curveIn(rows) {
  const h = curveHead(rows); if (h < 0) return null;
  const y = rows[h].findIndex((c) => /absolute audience retention/i.test(c)), share = rows[h][0].includes("%");
  const l = rows.slice(h + 1).map((r) => [share ? num(r[0]) : secs(r[0]), num(r[y])]).filter(([x, v]) => x !== null && v !== null && x >= 0 && v >= 0).sort((a, b) => a[0] - b[0]);
  if (new Set(l.map(([x]) => x)).size < l.length) return null; // one table for several kinds of viewers: each moment is in it more than once
  return l.length >= 10 ? { share, points: l } : null;
}
function numbersIn(rows) {
  const h = rows.findIndex((r) => r.some((c) => COLUMNS.id[0].test(c)) && r.some((c) => COLUMNS.views[0].test(c))); if (h < 0) return null;
  const at = Object.entries(COLUMNS).map(([k, [re, as]]) => [k, rows[h].findIndex((c) => re.test(c)), as]);
  const l = rows.slice(h + 1).map((r) => Object.fromEntries(at.map(([k, i, as]) => [k, i < 0 ? null : as(r[i] ?? "")]))).filter((x) => /^[\w-]{11}$/.test(x.id)); return l.length ? l : null;
}
// What was dropped: { kind: "curve", share, points, title, from, to } or { kind: "numbers", rows, from, to }. The name of the download says
// which days it is about, and for a curve which video.
export function readExport(name, data) {
  const list = data.length > 4 && data.readUInt32LE(0) === 0x04034b50 ? unzip(data) : [{ name, text: data.toString("utf8") }], [, from = null, to = null, title = ""] = String(name).match(/(\d{4}-\d\d-\d\d)_(\d{4}-\d\d-\d\d)[ _]*(.*?)(?: ?\(\d+\))?\.(?:zip|csv)$/i) ?? [];
  const first = (names) => [...list].sort((a, b) => names.test(b.name) - names.test(a.name)).map((f) => cells(f.text));
  for (const rows of first(/^all\.csv$/i)) { const c = curveIn(rows); if (c) return { kind: "curve", ...c, title, from, to }; }
  for (const rows of first(/^table data\.csv$/i)) { const n = numbersIn(rows); if (n) return { kind: "numbers", rows: n, from, to }; }
  if (first(/^all\.csv$/i).some(noCurve)) throw new ResultsError("YouTube has no retention data for this video yet, so the file is empty. That is usual while a video has few views. Download it again later");
  throw new ResultsError("That is neither of the two files. In Advanced mode, choose the report “Audience retention” of one video, or the table under “Content”, and download it as a .csv");
}

// ---------------------------------------------------------------- the words, at the times they have in the video
// The voice has its own times. The film adds pauses to them, so each line moves as far as the first words heard in it did.
export function linesOf({ tl, cap }) {
  const a = cap?.cues ?? [], b = tl?.captions ?? []; if (!a.length || a.length !== b.length || a.some((x, i) => x.text !== b[i].text)) return null;
  return cap.lines.map((l) => { const i = a.findIndex((q) => (q.start + q.end) / 2 >= l.start), by = i < 0 ? 0 : b[i].start - a[i].start; return { id: l.id, text: l.text, start: +(l.start + by).toFixed(2), end: +(l.end + by).toFixed(2) }; });
}
const lengthOf = (f) => { try { return +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf8" }) || null; } catch { return null; } };
// The film that is up, as well as it can still be known: its own file's length, and whether the plan has moved on since.
function filmed(project, what, up) {
  const { tl, dir } = playing(project, what), cf = path.join(dir, "audio", "captions.json"), lines = linesOf({ tl, cap: has(cf) ? J(cf) : null }); if (!lines) throw new ResultsError("The preview does not fit the voice, so nobody can say which line is heard when. Update the preview and add the file again");
  const plan = tl.durationInFrames / tl.fps, f = up.file && path.join(ROOT, up.file), real = f && has(f) ? lengthOf(f) : null; return { seconds: +(real ?? plan).toFixed(2), moved: real === null || Math.abs(real - plan) > 0.5, lines };
}

// ---------------------------------------------------------------- keeping them
const bare = (s) => String(s ?? "").normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ""), same = (a, b) => { const [x, y] = [bare(a), bare(b)].sort((p, q) => p.length - q.length); return !!x && (x === y || (x.length >= 12 && y.startsWith(x))); };
const mine = (project, d, what, up) => (d[what]?.id === up.id ? d[what] : { id: up.id }); // uploaded again is another video, which starts anew
// The name of the file wins over the page it was dropped on. When it names none of this film's videos, you have to be sure.
export function takeCurve(project, what, x, { sure = false } = {}, now = new Date()) {
  const ups = onYouTube(project), named = x.title ? Object.keys(ups).find((w) => same(ups[w].title, x.title)) : null, to = named ?? what, up = ups[to]; if (!up) throw new ResultsError("That is not marked as uploaded yet");
  if (x.title && !named && !sure) throw new ResultsError(`That file is about “${x.title}”, and this is “${up.title}”.`, 409);
  const d = load(project), f = filmed(project, to, up), wide = x.share ? (x.points.at(-1)[0] - x.points[0][0]) / (x.points.length - 1) : 0;
  // A row is about the stretch from its own percent to the next one: the middle of it is the moment it says most about.
  const points = x.points.map(([p, v]) => [+(x.share ? ((p + wide / 2) / 100) * f.seconds : p).toFixed(2), v]).filter(([s]) => s <= f.seconds + 1);
  d[to] = { ...mine(project, d, to, up), ...f, curve: { at: now.toISOString(), from: x.from, to: x.to, points } }; save(project, d); return to;
}
// One table is about every video of the channel: each film takes its own rows. Returns [{ project, what }].
export function takeNumbers(projects, x, now = new Date()) {
  const took = [];
  for (const project of projects) {
    const ups = onYouTube(project), d = load(project); let any = false;
    for (const [what, up] of Object.entries(ups)) { const row = x.rows.find((r) => r.id === up.id); if (!row) continue; const { id, title, ...n } = row; d[what] = { ...mine(project, d, what, up), numbers: { at: now.toISOString(), from: x.from, to: x.to, ...n } }; took.push({ project: path.basename(project), what }); any = true; }
    if (any) save(project, d);
  }
  if (!took.length) throw new ResultsError("None of your uploaded videos is in that table. It has to be the one under “Content”, and each video has to be marked as uploaded here"); return took;
}
export function dropResults(project, what) { const d = load(project); if (!d[what]) throw new ResultsError("There is nothing to remove"); delete d[what]; save(project, d); }

// ---------------------------------------------------------------- reading them
const middle = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
export function watching(points, t) {
  const i = points.findIndex(([s]) => s >= t); if (i < 0) return points.at(-1)[1]; if (i === 0) return points[0][1];
  const [a, b] = [points[i - 1], points[i]]; return a[1] + ((b[1] - a[1]) * (t - a[0])) / (b[0] - a[0] || 1);
}
// Every line with how many were watching when it began and ended, and the lines that stand out. A film loses people all the time, and
// fewer the longer it runs, so a line is held against the lines as far before it as after it (up to three pairs), which follows that
// slope. The first and the last line, where every video loses people, are left out. Never for less than two viewers.
export function reading({ points, lines, seconds, views = null }) {
  const r1 = (x) => +x.toFixed(1), hook = Math.min(HOOK_SECONDS, seconds < 180 ? 5 : HOOK_SECONDS), all = lines.map((l) => ({ ...l, from: watching(points, l.start), to: watching(points, l.end) })), lost = (l) => l.from - l.to;
  const pace = (l) => lost(l) / Math.max(0.1, l.end - l.start), least = Math.max(1, views ? 200 / views : 0), some = (l) => Math.max(0, pace(l)), around = (i) => middle([1, 2, 3].filter((d) => all[i - d] && all[i + d]).map((d) => Math.sqrt(some(all[i - d]) * some(all[i + d])))), extra = new Map(all.map((l, i) => [l, i && i < all.length - 1 ? lost(l) - around(i) * (l.end - l.start) : 0])), over = (l) => extra.get(l);
  const tell = (l) => ({ id: l.id, by: r1(Math.abs(lost(l))) });
  return { hook, marks: [{ name: "hook", t: hook }, { name: "half", t: r1(seconds / 2) }, { name: "end", t: all.at(-1)?.start ?? seconds }].map((m) => ({ ...m, watching: r1(watching(points, m.t)) })), one: views ? r1(100 / views) : null,
    lines: all.map((l) => ({ ...l, from: r1(l.from), to: r1(l.to) })), left: all.filter((l) => over(l) >= least).sort((a, b) => over(b) - over(a)).slice(0, 5).map(tell), back: all.filter((l) => -lost(l) >= least).sort((a, b) => lost(a) - lost(b)).slice(0, 3).map(tell) };
}
// For the page: every video that is up, in the order film, S1, S2, with what is known about it.
export function resultsOf(project) {
  const ups = onYouTube(project), d = load(project), now = has(path.join(project, "lines.json")) ? Object.fromEntries(J(path.join(project, "lines.json")).map((l) => [l.id, l.text])) : {};
  return Object.entries(ups).sort(([a], [b]) => (b === "film") - (a === "film") || a.localeCompare(b, "en", { numeric: true })).map(([what, up]) => {
    const x = d[what]?.id === up.id ? d[what] : null, c = x?.curve, r = c && reading({ points: c.points, lines: x.lines, seconds: x.seconds, views: x.numbers?.views }), known = {};
    // What the engine said about a line before the film was made, as long as the line still says it.
    if (r && what === "film") for (const n of retentionOf(project)) if (n.line && x.lines.some((l) => l.id === n.line && l.text === now[n.line])) (known[n.line] ??= []).push(n.text);
    return { what, id: up.id, url: up.url, title: up.title, day: up.day, numbers: x?.numbers ?? null, curve: c ? { ...c, seconds: x.seconds, moved: x.moved, ...r, known } : null };
  });
}
