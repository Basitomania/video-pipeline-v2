// Checks after each stage. Each returns a list of { name, ok, level, detail, step? }:
// level "fail" stops being fine (red on the status page), "warn" is worth a look (amber), "ok" passed.
// The stage tools run their own check at the end; tools/status.mjs --check runs them all again.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { repeats } from "./coverage.mjs";
import { openLines } from "./checked.mjs";
import { quoteNotes, quotesOf } from "./pages.mjs";
import { checkScreen, loadRight, loadScreen } from "./onscreen.mjs";
import { tooBrief } from "./measure.mjs";
import { describe, loadEdits } from "./overrides.mjs";
import { retentionOf } from "./retention.mjs";
import { musicFirst } from "./film.mjs";
import { methodOf } from "./shorts-methods.mjs";
import { sceneSeconds } from "./mix.mjs";
import { sideNotes } from "./sides.mjs";
import { momentNotes } from "./onemap.mjs";
import { targetOf } from "./target.mjs";
import { pageNotes, readOutOn } from "./evidence.mjs";
import { labelNotes } from "./labels.mjs";
import { marksOfFilm } from "./marks.mjs";
import { recentNotes } from "./recent.mjs";
import { varietyOf } from "./variety.mjs";
import { realNotes } from "./real3d.mjs";
import { firstShotNotes, litOf, quietNotes, readingNotes } from "./viewing.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const ok = (name, detail = "") => ({ name, ok: true, level: "ok", detail });
const fail = (name, detail, step) => ({ name, ok: false, level: "fail", detail, step });
const warn = (name, detail, step) => ({ name, ok: true, level: "warn", detail, step });
export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../..");

export const VISUALS = ["archive_photo", "archive_footage", "document", "data_card", "quote_card", "timeline", "map", "city", "board", "scene3d", "title_card", "footage", "org_chart"];
const PICTURE = ["archive_photo", "archive_footage"];

export function checkScript(project) {
  const out = [];
  for (const f of ["script.md", "narration.txt", "lines.json", "scenes.json", "facts.json"])
    out.push(fs.existsSync(path.join(project, f)) ? ok(`${f} written`) : fail(`${f} written`, "missing: run the script agent"));
  if (!fs.existsSync(path.join(project, "scenes.json")) || !fs.existsSync(path.join(project, "lines.json"))) return out;
  const lines = J(path.join(project, "lines.json")), scenes = J(path.join(project, "scenes.json")).scenes;
  const lineIds = new Set(lines.map((l) => l.id));
  const badVisual = scenes.filter((s) => !VISUALS.includes(s.visual));
  out.push(badVisual.length ? fail("Every scene has a known visual type", badVisual.map((s) => `${s.id}: ${s.visual}`).join(", ")) : ok("Every scene has a known visual type", `${scenes.length} scenes`));
  const orphan = scenes.filter((s) => !lineIds.has(s.line_id));
  out.push(orphan.length ? fail("Every scene is tied to a narration line", orphan.map((s) => s.id).join(", ")) : ok("Every scene is tied to a narration line"));
  const covered = new Set(scenes.map((s) => s.line_id)), bare = lines.filter((l) => !covered.has(l.id));
  out.push(bare.length > lines.length * 0.5 ? warn("Most lines start a scene", `${bare.length} of ${lines.length} lines start no scene (they ride on the scene before)`) : ok("Most lines start a scene", `${lines.length - bare.length} of ${lines.length}`));
  const unsourced = lines.filter((l) => !(l.fact_ids ?? []).length);
  out.push(unsourced.length ? warn("Every line cites a fact", `${unsourced.length} lines cite none: ${unsourced.slice(0, 6).map((l) => l.id).join(", ")}${unsourced.length > 6 ? "…" : ""}`) : ok("Every line cites a fact"));
  // Whether these very words were held against their source, and by whom not (checked.mjs).
  const { bad, unchecked, source } = openLines(project), ids = (l) => l.map((x) => x.id).join(", "), lineWord = (l, one, more) => `${l.length} ${l.length === 1 ? one : more}`;
  for (const x of bad) out.push({ ...fail("Every line passed the fact-check", `${x.id} is ${x.verdict}: ${x.issue}`), line: x.id });
  out.push(unchecked.length ? warn("Every line was fact-checked as it reads now", `${lineWord(unchecked, "line was", "lines were")} not fact-checked as ${unchecked.length === 1 ? "it reads" : "they read"} now, because they changed after the check: ${ids(unchecked)}`.replace("because they changed", unchecked.length === 1 ? "because it changed" : "because they changed")) : ok("Every line was fact-checked as it reads now"));
  out.push(source.length ? warn("Every line was held against its source", `${lineWord(source, "line passed", "lines passed")} on the quotation in the fact sheet, without the source being opened: ${ids(source)}`) : ok("Every line was held against its source"));
  // Whether the quotations are on the pages they are said to come from. Only for films whose pages were kept.
  if (fs.existsSync(path.join(project, "runs", "pages")) && fs.existsSync(path.join(project, "facts.json"))) {
    const sheet = J(path.join(project, "facts.json")), used = new Set(lines.flatMap((l) => l.fact_ids ?? [])), notes = quoteNotes(project, sheet, used), q = quotesOf(project, sheet), there = [...used].filter((id) => q[id]?.state === "there").length;
    // Many facts, one note for each kind: the Agent page says it fact by fact.
    const few = (l) => `${l.slice(0, 8).join(", ")}${l.length > 8 ? ` and ${l.length - 8} more` : ""}`;
    for (const [state, one, more] of [["not", "is not on the page it is cited from, as it is written in the fact sheet", "are not on the pages they are cited from, as they are written in the fact sheet"], ["shut", "is on a page that would not open for Claude, so nobody has read it there", "are on pages that would not open for Claude, so nobody has read them there"]]) { const l = notes.filter((n) => n.state === state).map((n) => n.fact); if (l.length) out.push(warn("Every quotation is on its page", `The ${l.length === 1 ? "quotation" : "quotations"} of ${few(l)} ${l.length === 1 ? one : more}. The Agent page, under Facts, says which words`)); }
    if (!notes.length) out.push(ok("Every quotation is on its page", `${there} of ${used.size} facts in use found word for word; the rest are not known`));
  }
  // What makes people leave, as far as the words show it. Advice: a film is never held up by it.
  const leaves = retentionOf(project);
  for (const n of leaves) out.push(warn("Keeps people watching", `${n.line ? `${n.line}: ` : ""}${n.text}`));
  if (!leaves.length) out.push(ok("Keeps people watching", "the opening, the people named and the ending"));
  // The same for the pictures, from the words alone until there is a cut; then the cut is looked at (checkPlan).
  if (!fs.existsSync(path.join(ROOT, "remotion", "public", path.basename(project), "timeline.json")) && !fs.existsSync(path.join(project, "short.json"))) { const secs = sceneSeconds(scenes, lines); out.push(...watched(project, scenes.map((s, i) => ({ ...s, seconds: secs[i] + (i ? 0 : musicFirst(project)) })))); }
  // What is written on screen, and your own changes that did not fit the last plan.
  if (fs.existsSync(path.join(project, "facts.json"))) {
    const { notes, unread, bare: alone } = checkScreen(scenes, lines, J(path.join(project, "facts.json")).facts, loadScreen(project), loadRight(project), fs.existsSync(path.join(project, "chapters.json")) ? J(path.join(project, "chapters.json")) : [], J(path.join(project, "facts.json")).sources);
    for (const n of notes) out.push({ ...(n.level === "fail" ? fail : warn)("What is on screen rests on facts", n.text, n.id), ...(n.path ? { path: n.path, item: n.item } : {}) });
    out.push(unread.length ? warn("What is on screen was fact-checked", `${unread.length} ${unread.length === 1 ? "shot shows" : "shots show"} names, dates, numbers or labels that were not checked as they now stand${alone.length ? ` (${alone.length} name no fact of their own)` : ""}: ${unread.slice(0, 6).join(", ")}${unread.length > 6 ? "…" : ""}: see them with node tools/script-agent/onscreen.mjs --project projects/${path.basename(project)} --estimate`) : ok("What is on screen was fact-checked"));
  }
  for (const e of loadEdits(project).unplaced) out.push(warn("Your changes fit the plan", `${describe(e)}: ${e.why}`));
  return out;
}

export function checkAssets(project) {
  const scenes = fs.existsSync(path.join(project, "scenes.json")) ? J(path.join(project, "scenes.json")).scenes : [];
  const af = path.join(project, "assets", "assets.json");
  if (!fs.existsSync(af)) return [fail("assets.json written", "missing: run tools/assets/search.mjs, then --download after review")];
  const assets = J(af), dir = path.join(project, "assets"), out = [];
  const has = (id) => (assets[id]?.images ?? []).some((f) => fs.existsSync(path.join(dir, f)));
  for (const s of scenes.filter((s) => PICTURE.includes(s.visual) && !has(s.id) && !assets[s.id]?.video))
    out.push(warn("Picture found", "no photo or film: shows a placeholder", s.id));
  for (const [id, a] of Object.entries(assets)) {
    for (const f of [...(a.images ?? []), ...(a.video ? [a.video] : [])])
      if (!fs.existsSync(path.join(dir, f))) out.push(fail("Asset file present", `${f} is listed but missing`, id));
    if ((a.images ?? []).length && !a.credit && !a.post) out.push(warn("Asset has a credit or licence", "no credit recorded", id));
  }
  const wanted = scenes.filter((s) => PICTURE.includes(s.visual)), bare = wanted.filter((s) => !has(s.id) && !assets[s.id]?.video).map((s) => s.id), pictured = wanted.length, found = pictured - bare.length;
  out.push(...onPages(project), ...pictures(project));
  out.unshift(found === pictured ? ok("Every photo scene has a picture", `${found} of ${pictured}`) : { ...warn("Every photo scene has a picture", `${found} of ${pictured}; the rest show a placeholder`), scenes: bare });
  return out;
}

// Whether what is quoted is seen on its real page (evidence.mjs).
function onPages(project) { const l = pageNotes(project); return l.length ? l.map((n) => warn("Evidence is on its real page", n.text, n.id)) : [ok("Evidence is on its real page")]; }

// Whether the pictures stay new, recent events are shown on film, and what is marked is what is said (variety, recent and marks.mjs). Advice.
function pictures(project) {
  return [["Every picture is a new one", varietyOf], ["3D is rebuilt from real evidence", realNotes], ["Recent events are shown on real film", recentNotes], ["What is marked is what is said", marksOfFilm]].flatMap(([name, of]) => { const l = of(project); return l.length ? l.map((n) => warn(name, n.text, n.id)) : [ok(name)]; });
}

export function checkVoice(project) {
  const cf = path.join(project, "audio", "captions.json"), wav = path.join(project, "audio", "voice.wav");
  if (!fs.existsSync(cf) || !fs.existsSync(wav)) return [fail("Voice recorded", "audio/voice.wav or captions.json missing: run tools/voice/run.mjs")];
  const cap = J(cf), lines = fs.existsSync(path.join(project, "lines.json")) ? J(path.join(project, "lines.json")) : [];
  const out = [];
  const spoken = new Map(cap.lines.map((l) => [l.id, l]));
  const missing = lines.filter((l) => !spoken.has(l.id));
  out.push(missing.length ? fail("Every line has audio", `${missing.length} lines missing: ${missing.slice(0, 5).map((l) => l.id).join(", ")}`) : ok("Every line has audio", `${cap.lines.length} lines`));
  const changed = lines.filter((l) => spoken.has(l.id) && spoken.get(l.id).text.trim() !== l.text.trim());
  out.push(changed.length ? fail("Audio matches the current script", `${changed.length} lines were edited after recording: re-run the voice step (only those lines are billed)`) : ok("Audio matches the current script"));
  const short = cap.lines.filter((l) => l.end - l.start < 0.4);
  out.push(short.length ? warn("No empty lines", `${short.length} lines under 0.4 s: ${short.map((l) => l.id).join(", ")}`) : ok("No empty lines"));
  const d = probe(wav);
  out.push(Math.abs(d - cap.duration) < 0.5 ? ok("voice.wav length matches captions", `${d.toFixed(1)} s`) : fail("voice.wav length matches captions", `${d.toFixed(1)} s vs ${cap.duration.toFixed(1)} s`));
  if (cap.engine === "mock-say") out.push(warn("Real voice", "this is the free mock voice (macOS say), not ElevenLabs"));
  return out;
}

export function checkPlan(project) {
  const slug = path.basename(project), tf = path.join(ROOT, "remotion", "public", slug, "timeline.json");
  if (!fs.existsSync(tf)) return [fail("Timeline built", "remotion/public/<slug>/timeline.json missing: run tools/assemble/plan.mjs --remotion")];
  const tl = J(tf), out = [], clips = tl.clips;
  const scenes = fs.existsSync(path.join(project, "scenes.json")) ? J(path.join(project, "scenes.json")).scenes : [];
  const planned = new Map(scenes.map((s) => [s.id, s]));
  const gaps = [];
  for (let i = 1; i < clips.length; i++) {
    const end = clips[i - 1].from + clips[i - 1].frames;
    if (clips[i].from > end) gaps.push(`${clips[i - 1].id}→${clips[i].id} ${((clips[i].from - end) / tl.fps).toFixed(2)} s`);
  }
  out.push(gaps.length ? fail("No black gaps between shots", gaps.join(", ")) : ok("No black gaps between shots", `${clips.length} shots`));
  const last = clips.at(-1), tail = (tl.durationInFrames - (last.from + last.frames)) / tl.fps;
  out.push(tail > 0.05 ? fail("Last shot runs to the end", `${tail.toFixed(2)} s of nothing at the end`) : ok("Last shot runs to the end"));
  const dropped = scenes.filter((s) => !clips.some((c) => c.id === s.id));
  out.push(dropped.length ? warn("Every planned scene is on screen", `${dropped.length} dropped (too close to the scene before): ${dropped.map((s) => s.id).join(", ")}`) : ok("Every planned scene is on screen"));
  for (const c of clips) {
    const want = planned.get(c.id)?.visual;
    if (PICTURE.includes(c.visual) && !c.images.length) out.push(warn("Shot has its picture", "placeholder: no photo", c.id));
    if (c.visual === "title_card" && want && want !== "title_card") out.push(warn("Shot kept its planned type", `planned ${want}, fell back to a title card`, c.id));
    const b = c.visual === "scene3d" ? tl.blender?.[c.id] ?? (c.scene3d?.clip ? "final" : "live") : "final";
    const nowhere = c.scene3d?.set === "town" && !(Number.isFinite(c.scene3d.lon) && Number.isFinite(c.scene3d.lat));
    if (nowhere) out.push(warn("3D shot rendered in Blender", "a town that does not say where it is: open the shot in Storyboard and give its place on the map", c.id));
    else if (b !== "final") out.push(warn("3D shot rendered in Blender", `${{ live: "no Blender clip: drawn live, or a plain ground for a set that exists only in Blender", draft: "a half-size draft", old: "the clip is older than the scene" }[b]} (run tools/render3d/render.mjs)`, c.id));
    if (c.visual === "document" && c.highlights?.length && c.highlights[0].length < 5) out.push(warn("What is marked on a page is being said", "the marked words are not spoken while this page is shown", c.id));
    if (c.frames / tl.fps > 25) out.push(warn("No very long shots", `${(c.frames / tl.fps).toFixed(1)} s on one picture`, c.id));
  }
  for (const ids of repeats(clips)) out.push(warn("3D scenes all look different", `${ids.join(" and ")} show the same picture: give one another "view"`, ids.at(-1)));
  for (const n of sideNotes(project, clips)) out.push(warn("Each side keeps its colour", n.text, n.id));
  if (tl.format !== "tall") out.push(...onPages(project), ...pictures(project));
  if (tl.format !== "tall") { const l = labelNotes(scenes); out.push(...(l.length ? l.map((n) => warn("Photos carry few words", n.text, n.id)) : [ok("Photos carry few words")])); }
  if (tl.format !== "tall") for (const n of momentNotes(project, scenes)) out.push(warn("The one map tells its whole story", n.text, n.id));
  // Known from the plan, so not first when the film is rendered: five of the 71 notes on one film were words nobody could read in
  // time (Dec 2026).
  for (const c of clips) { const n = tooBrief(c, tl.fps); if (n) out.push(warn("Words on screen can be read in time", `${n} words in ${(c.frames / tl.fps).toFixed(1)} s: write less, or keep the shot up longer`, c.id)); }
  if (tl.format !== "tall") {
    const a = clips.find((c) => c.visual !== "chapter_card"), src = a && (a.footage?.file ?? a.scene3d?.clip ?? (a.visual === "archive_photo" ? a.images[0]?.file : null)), f = src && path.join(ROOT, "remotion", "public", slug, src);
    out.push(...watched(project, clips.map((c) => ({ ...c, seconds: c.frames / tl.fps })), f && fs.existsSync(f) ? litOf(f) : null));
    const quiet = quietNotes(clips, tl.fps); for (const n of quiet) out.push(warn("Something new every few seconds", n.text, n.id));
    if (!quiet.length) out.push(ok("Something new every few seconds"));
  }
  const mix = path.join(ROOT, "remotion", "public", slug, tl.audio);
  if (!fs.existsSync(mix)) out.push(fail("Audio mix written", "mix.wav missing"));
  else { const d = probe(mix), want = tl.durationInFrames / tl.fps; out.push(Math.abs(d - want) < 0.3 ? ok("Audio mix length matches the picture", `${d.toFixed(1)} s`) : fail("Audio mix length matches the picture", `${d.toFixed(1)} s vs ${want.toFixed(1)} s`)); }
  return out;
}

const aloudIn = (project) => { const f = (n) => path.join(project, n); return fs.existsSync(f("scenes.json")) && fs.existsSync(f("lines.json")) ? readOutOn(J(f("scenes.json")).scenes, J(f("lines.json"))) : new Set(); };
// The first shot, and how much there is to read (viewing.mjs). Advice, like what the words show.
function watched(project, shots, lit = null) {
  const out = [], first = firstShotNotes(shots, { lit }), read = readingNotes(shots, targetOf(project), aloudIn(project));
  out.push(...(first.length ? first.map((n) => warn("The first shot holds people", n.text, n.id)) : [ok("The first shot holds people")]));
  out.push(...(read.length ? read.map((n) => warn("Not too much to read", n.text, n.id ?? undefined)) : [ok("Not too much to read")]));
  return out;
}

// What can only be known by playing the whole file: loudness and black frames. About 20 s for a 7-minute film, and the answer
// changes only with the file, so tools/status.mjs keeps it.
export function measureFilm(file) {
  const out = [];
  const ebur = run("ffmpeg", ["-nostats", "-i", file, "-vn", "-af", "ebur128=peak=true", "-f", "null", "-"]);
  const I = +(ebur.match(/I:\s+(-?[\d.]+) LUFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0] ?? NaN);
  const peak = +(ebur.match(/Peak:\s+(-?[\d.]+) dBFS/g)?.at(-1)?.match(/-?[\d.]+/)?.[0] ?? NaN);
  out.push(Math.abs(I + 14) <= 1 ? ok("Loudness about -14 LUFS (YouTube)", `${I} LUFS`) : fail("Loudness about -14 LUFS (YouTube)", `${I} LUFS`));
  out.push(peak <= -1 ? ok("Peaks under -1 dBFS", `${peak} dBFS`) : warn("Peaks under -1 dBFS", `${peak} dBFS: may clip after YouTube's encoding`));
  const blacks = blackSpots(file);
  out.push(blacks.length ? fail("No black frames", blacks.map(([a, b]) => `${a.toFixed(1)}–${b.toFixed(1)} s`).join(", ")) : ok("No black frames"));
  return out;
}

// The finished file against the plan: its length, and what was measured in it.
export function checkRender(project, file, measured = file && fs.existsSync(file) ? measureFilm(file) : []) {
  const slug = path.basename(project), tf = path.join(ROOT, "remotion", "public", slug, "timeline.json");
  if (!file || !fs.existsSync(file)) return [fail("Video rendered", "no rendered file found")];
  const out = [], name = path.basename(file);
  if (fs.existsSync(tf)) {
    const tl = J(tf), want = tl.durationInFrames / tl.fps, d = probe(file);
    out.push(Math.abs(d - want) < 0.2 ? ok("Length matches the timeline", `${d.toFixed(1)} s`) : fail("Length matches the timeline", `${name}: ${d.toFixed(1)} s vs ${want.toFixed(1)} s planned (render is older than the plan?)`));
    if (fs.statSync(file).mtimeMs < fs.statSync(tf).mtimeMs) out.push(warn("Render is newer than the plan", "the timeline changed after this render"));
  }
  if (fs.existsSync(path.join(project, "short.json"))) {
    const size = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "csv=p=0:s=x", file]).toString().trim(), d = probe(file);
    out.push(size === "1080x1920" ? ok("Upright, full size", size) : fail("Upright, full size", `${size}, not 1080x1920`));
    const aim = methodOf(J(path.join(project, "short.json"))).length;
    out.push(d > 180 ? fail("Short enough for YouTube Shorts", `${d.toFixed(0)} s, over 180`) : d < aim.min || d > aim.max + 5 ? warn(`${aim.min} to ${aim.max} seconds`, `${d.toFixed(0)} s`) : ok(`${aim.min} to ${aim.max} seconds`, `${d.toFixed(0)} s`));
  }
  out.push(...measured);
  const chapters = file.replace(/\.mp4$/i, ".chapters.txt");
  if (fs.existsSync(tf) && J(tf).chapters.length > 1) out.push(fs.existsSync(chapters) ? ok("YouTube chapter list written") : warn("YouTube chapter list written", `no ${path.basename(chapters)} (written by tools/assemble/remotion.mjs)`));
  return out;
}

// Stretches of black, in seconds. The opening half second and the fade a film closes on (Documentary.tsx) are meant; a long
// black end is not.
export function blackSpots(file) {
  const end = probe(file), bd = run("ffmpeg", ["-nostats", "-i", file, "-an", "-vf", "scale=320:-2,blackdetect=d=0.5:pix_th=0.06", "-f", "null", "-"]);
  return [...bd.matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)].map((m) => [+m[1], +m[2]]).filter(([a, b]) => a > 0.5 && !(b > end - 0.2 && a > end - 1.3));
}

function probe(f) { return +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim(); }
// ffmpeg writes its filter reports (loudness, black frames) to stderr.
function run(cmd, a) { const r = spawnSync(cmd, a, { encoding: "utf8", maxBuffer: 1 << 28 }); return (r.stderr ?? "") + (r.stdout ?? ""); }
