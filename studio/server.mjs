#!/usr/bin/env node
// The Studio: a control app for the pipeline, on this Mac only.
//
//   npm run studio                  builds the app if its code changed, then opens http://localhost:4600
//   npm run studio -- --port 4700   another port;  --no-open  do not open the browser;  --phone  open to your paired phones at once
//
// It runs the same tools as the command line (actions.mjs lists them) and reads and writes the same project files, so both
// can be used on one project. Nothing paid and no download starts without a quote you approved on screen: the server
// itself checks that, not only the page. It answers only to this Mac, and to phones you paired with it (phone.mjs) while you let it.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFileSync } from "node:child_process";
import { lookUp } from "../tools/lib/national-archives.mjs";
import { ACTIONS, REWRITES, REWRITES_SHORTS, ROOT, Refused, capture, films, ideaFor, ideasNow, mapsMissing, projectDir, setup, tool, voiceOf, waiting } from "./actions.mjs";
import * as jobs from "./jobs.mjs";
import { PAIR_PAGE, PhoneError, phones } from "./phone.mjs";
import { filmWait } from "../tools/lib/archive-film.mjs";
import { EditError, addScene, cutFilm, editLine, editScene, editShort, filmOf as wholeFilm, filmStart, history, marksOf, ownPicture, pageFile, readLine, removeScene, rightNow, save, sayLineRight, sayRight, takeBackLineRight, takeBackRight, undo, visualsFor } from "../tools/lib/edit.mjs";
import { IDEAS, IdeaError, keepWith, loadSettings, loadVideos, mark, saveSettings } from "../tools/lib/ideas.mjs";
import { addRising, dropRising, loadRising } from "../tools/lib/rising.mjs";
import { SearchError, searchNow, setSearch } from "../tools/lib/search.mjs";
import { nameForUpload, nameNow } from "../tools/lib/upload-file.mjs";
import { PERIODS, callsFor, loadTrending, readTrending } from "../tools/lib/trending.mjs";
import { NoteError, addNote, answerNote, corrections, judge3d, keyOf, loadNotes, readNotes, remarks, settle } from "../tools/lib/notes.mjs";
import { forLater, leftOf, toSettle } from "../tools/lib/left.mjs";
import { missing, nextOf, stepsOf } from "../tools/lib/next.mjs";
import { firstFix, roundOf } from "../tools/lib/round.mjs";
import { LookError, bestLook, looksOf, setBest } from "../tools/lib/looks.mjs";
import { NewsError, newsOf, newsPrice, wordsOf, sayStill } from "../tools/lib/news.mjs";
import { openLines, standing } from "../tools/lib/checked.mjs";
import { filmOf, loadStory, markOf as storyMark, storyPrice } from "../tools/lib/story.mjs";
import { loadRight, loadScreen } from "../tools/lib/onscreen.mjs";
import { unread } from "../tools/script-agent/onscreen.mjs";
import { SETS, freshSets } from "../tools/render3d/clips.mjs";
import { answerIdea } from "../tools/lib/target.mjs";
import { agentOf } from "../tools/lib/agent.mjs";
import { PublishError, markUploaded, onYouTube, takeDown, tick, uploadOf, useTitle } from "../tools/lib/published.mjs";
import { ResultsError, dropResults, readExport, resultsOf as watchedOf, takeCurve, takeNumbers } from "../tools/lib/results.mjs";
import { EditorError, answer as answerEditor, locksOf, reportOf, waitsFor, withVideo, workOf } from "../tools/lib/editor.mjs";
import { EVALS, EvalError, KINDS as ERRORS, addMissed, evalsOf, loadSet, resultsOf, traceOf } from "../tools/lib/evals.mjs";
import { requestOf, requestsOf } from "../tools/lib/requests.mjs";
import { readEvents, rowsOf, runsOf } from "../tools/lib/runlog.mjs";
import { postOf, shortsNow, titleOf } from "../tools/lib/shorts-now.mjs";
import { METHODS, countFor } from "../tools/lib/shorts-methods.mjs";
import { lineKey, takesDir, takesOf } from "../tools/lib/takes.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }, PORT = Number(opt("--port") ?? process.env.PORT ?? 4600);
const here = path.join(ROOT, "studio"), dist = path.join(here, "dist"), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f), mtime = (f) => (has(f) ? fs.statSync(f).mtimeMs : 0);

// ---------------------------------------------------------------- the page, built when its code or the shots' code changed
function newest(dir) { let t = 0; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const f = path.join(dir, e.name); t = Math.max(t, e.isDirectory() ? newest(f) : mtime(f)); } return t; }
if (!has(path.join(here, "node_modules"))) { console.error("Install the app first: npm install --prefix studio"); process.exit(1); }
if (mtime(path.join(dist, "index.html")) < Math.max(newest(path.join(here, "web")), newest(path.join(ROOT, "remotion", "src")), mtime(path.join(here, "vite.config.mjs")))) {
  console.log("Building the app..."); execFileSync("npx", ["vite", "build", "--logLevel", "warn"], { cwd: here, stdio: "inherit" });
}

// ---------------------------------------------------------------- a project's state (tools/status.mjs --json), worked out again only when its files changed
const states = new Map(), good = new Map();
const PREVIEWS = path.join(ROOT, "remotion", "public");
const pause = (ms) => new Promise((ok) => setTimeout(ok, ms));
// A preview update takes its folder apart for a second. Asked in that moment, the last whole answer is given instead.
async function state(slug) {
  const tl = path.join(ROOT, "remotion", "public", slug, "timeline.json"), last = good.get(slug);
  if (jobs.busy(slug) && !has(tl) && last) return last;
  for (let i = 0; ; i++) {
    try { const v = await readState(slug); if (!v.film && last?.film && jobs.busy(slug)) return last; good.set(slug, v); return v; }
    catch (e) { if (i < 4 && jobs.busy(slug)) { await pause(400); continue; } if (last && jobs.busy(slug)) return last; throw e; }
  }
}
function readState(slug) {
  const P = (...a) => path.join(projectDir(slug), ...a), tl = path.join(ROOT, "remotion", "public", slug, "timeline.json"), pack = path.join(ROOT, "out", "package", slug);
  const key = [P("scenes.json"), P("lines.json"), P("facts.json"), P("assets", "assets.json"), P("assets", "plan.json"), P("assets", "footage.json"), P("audio", "captions.json"), P("assets", "render3d", "render3d.json"), P("runs", "events.jsonl"), P("onscreen.json"), P("onscreen-right.json"), P("script-right.json"), P("line-checks.json"), P("chapters.json"), P("upload.json"), P("shorts.json"), P("visual-mix.json"), P("music"), tl, path.join(pack, "index.html"), path.join(pack, "shorts", "index.html"), path.join(ROOT, "tools", "status.mjs"), ...(has(P("shorts")) ? fs.readdirSync(P("shorts")).map((d) => P("shorts", d, "audio", "captions.json")) : [])].map(mtime).join();
  const kept = states.get(slug); if (kept?.key === key) return kept.value;
  const value = new Promise((ok, no) => {
    const c = spawn("node", [path.join(ROOT, "tools/status.mjs"), "--project", `projects/${slug}`, "--json"], { cwd: ROOT, stdio: ["ignore", "ignore", "pipe"] }); let err = "";
    c.stderr.on("data", (d) => { err += d; }); c.on("error", no);
    c.on("close", (code) => (code === 0 ? ok(J(P("runs", "state.json"))) : no(Object.assign(new Error(`The project could not be read: ${err.match(/^\w*Error.*$/m)?.[0] ?? err.trim().split("\n").slice(-3).join(" ")}`), { gone: err.includes("ENOENT") && err.includes(PREVIEWS) }))));
  });
  states.set(slug, { key, value }); value.catch(() => states.delete(slug)); return value;
}
const ideasDir = path.join(ROOT, "projects", IDEAS);
const must = (slug) => { const d = projectDir(slug); if ([IDEAS, EVALS].includes(slug) || !has(d)) throw new Refused(`There is no project ${slug}`); return d; };
const summary = (slug) => {
  const P = (...a) => path.join(projectDir(slug), ...a), run = has(P("run.json")) ? J(P("run.json")) : {}, pack = has(P("upload.json")) ? J(P("upload.json")) : null, st = has(P("runs", "state.json")) ? J(P("runs", "state.json")) : null;
  return { slug, topic: run.topic ?? null, url: has(P("published.json")) ? onYouTube(P()).film?.url ?? null : null, minutes: run.minutes ?? null, title: pack?.title_used ?? pack?.titles?.[0]?.text ?? (has(P("script.json")) ? J(P("script.json")).title_options?.[0] : null) ?? run.topic ?? slug, seconds: st?.film?.seconds ?? null, at: Math.max(mtime(P("scenes.json")), mtime(P("lines.json")), mtime(P("runs", "events.jsonl"))),
    stages: st?.stages?.map((s) => ({ id: s.id, state: s.state })) ?? null, frame: st ? Object.values(st.thumbs)[2] ?? Object.values(st.thumbs)[0] ?? null : null };
};

// ---------------------------------------------------------------- quotes: what a job costs or downloads, good for one start
const quotes = new Map(), same = (x) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex");
// Which project an action may run on: a film that is there, a new one for the script, or the ideas.
function place(project, action) {
  if (!ACTIONS[action]) throw new Refused("The Studio has no such action");
  if ((ACTIONS[action].home ?? null) !== ([IDEAS, EVALS].includes(project) ? project : null)) throw new Refused("That does not go together");
  if (action === "script" || ACTIONS[action].home) projectDir(project); else must(project);
}
async function quote(slug, action, params) {
  if (action === "run-eval" && jobs.outsideRunning(slug, "eval-fact-check").some((j) => j.params.set === params.set)) throw Object.assign(new Refused("This set is being run already, from outside the Studio. Wait until that is done, so that you do not pay twice"), { status: 409 });
  if (!ACTIONS[action]?.quote) return null;
  // Approving a cut means the cut with your last edit in it: wait until the preview has caught up.
  for (let i = 0; action === "render" && i < 120 && jobs.list().some((j) => j.project === slug && j.action === "plan" && ["queued", "running"].includes(j.state)); i++) await pause(250);
  const q = await ACTIONS[action].quote(slug, params); if (!q) return null; // nothing left to pay for
  if (q.usd !== undefined && !Number.isFinite(q.usd)) throw new Refused("The cost could not be worked out, so this was not offered");
  return q;
}
// Said beside the price of a check, and no reason to refuse it: what you still want to change, which it would only see the old version of.
const ON_FILM = new Set(["check-round", "check-screen", "check-lines", "check-edit"]);
async function fixFirst(slug, action, params) {
  if (!ON_FILM.has(action) || params.only) return null; const what = action === "check-edit" && /^S\d+$/.test(params.what ?? "") ? params.what : "film"; if (onYouTube(must(slug))[what]) return null;
  const { list } = wrong(slug, await state(slug)); return firstFix(what === "film" ? toSettle(list) : list, what);
}
const NO_MONEY = "This phone may not spend money. You can allow it on the Mac, in the Studio under “On your phone”", spends = (q) => q?.usd !== undefined;
async function start({ project, action, params = {}, token }, phone) {
  place(project, action);
  const idea = action === "script" ? ideaFor(params) : null, q = await quote(project, action, params);
  if (spends(q) && phone && !phone.paid) throw Object.assign(new Refused(NO_MONEY), { status: 403 });
  if (q) {
    const t = quotes.get(token); quotes.delete(token);
    if (!t || t.until < Date.now() || t.sum !== same([project, action, params, q])) throw Object.assign(new Refused(t ? "This changed since you approved it. Have another look." : "This needs your approval first"), { status: 409 });
  }
  if (action === "script") fs.mkdirSync(projectDir(project), { recursive: true });
  if (q) await ACTIONS[action].approve?.(project, params, q); // written down in the project, where the tool looks for it
  if (idea) { keepWith(projectDir(project), idea); mark(ideasDir, idea.id, "made", project); send("changed", { project: IDEAS }); }
  return jobs.add(project, action, params, q && { usd: q.usd ?? null, mb: q.mb ?? null, about: !!q.about, at: new Date().toISOString() });
}

// ---------------------------------------------------------------- reading a project for the script, storyboard and publish pages
function script(slug) {
  const P = (...a) => path.join(must(slug), ...a); if (!has(P("lines.json"))) return null;
  const lines = J(P("lines.json")), { facts, sources } = J(P("facts.json")), scenes = has(P("scenes.json")) ? J(P("scenes.json")).scenes : [], cap = has(P("audio", "captions.json")) ? J(P("audio", "captions.json")) : null, said = Object.fromEntries((cap?.lines ?? []).map((l) => [l.id, l]));
  // What the news check found about a line, as long as the line still says it.
  const news = newsOf(must(slug)), moved = (l) => (news?.items ?? []).filter((i) => i.id === l.id && i.status !== "holds" && !i.said).map((i) => ({ level: i.status === "changed" ? "fail" : "warn", text: i.status === "changed" ? `No longer so: ${i.now}` : `No recent source: ${i.now}`, instead: i.rewrite || undefined, sources: i.sources, news: true }));
  const right = loadRight(must(slug), "script"), known = standing(must(slug)), read = (l) => { const { notes, right: yes } = readLine(l, facts, scenes, right, { now: known[l.id], sources }); return { notes: [...moved(l), ...notes], right: yes }; };
  // Earlier recordings of the words a line has now.
  const takes = (l) => { if (cap?.engine !== "elevenlabs") return []; const key = lineKey(cap, l.text); return takesOf(P("audio"), key).map((t) => ({ ...t, url: `/media/take/${slug}/${key}.${t.n}.mp3` })); };
  return { news, lines: lines.map((l) => ({ ...l, ...read(l), check: known[l.id], takes: takes(l), recorded: said[l.id] ? said[l.id].text.trim() === l.text.trim() : false, at: said[l.id] ? [said[l.id].start, said[l.id].end] : null })), facts, sources, sceneLines: Object.fromEntries(scenes.map((s) => [s.id, s.line_id])), voice: cap ? (cap.engine === "elevenlabs" ? "real" : "test") : null, audio: cap ? `/media/project/${slug}/audio/voice.wav?${Math.round(mtime(P("audio", "voice.wav")))}` : null };
}
// Everything that is not right yet: your notes, what the checks found, and what they leave for you to read.
function wrong(slug, st) {
  const P = (f) => path.join(must(slug), f), notes = withVideo(must(slug), readNotes(must(slug))), lines = script(slug)?.lines ?? [];
  return corrections({ notes, todo: st.todo, lines, news: newsOf(must(slug)), filmed: !!st.video, history: has(P("script.md")) ? remarks(fs.readFileSync(P("script.md"), "utf8")) : [], done: loadNotes(must(slug)).done });
}
function storyNow(dir) { const film = filmOf(dir); if (!film) return null; const s = loadStory(dir); return { at: s?.at ?? null, changed: !!s && s.mark !== storyMark(film.lines), gaps: s?.gaps.length ?? 0, ...storyPrice(film) }; }
// The checks by Claude: when each last ran, what has changed since, and about what it costs to run it now. Free to ask.
function checks(slug) {
  const P = (f) => path.join(must(slug), f), news = newsOf(must(slug)), film = ["scenes.json", "lines.json", "facts.json"].every((f) => has(P(f))) && { project: must(slug), scenes: J(P("scenes.json")).scenes, lines: J(P("lines.json")), chapters: has(P("chapters.json")) ? J(P("chapters.json")) : [] };
  const o = openLines(must(slug));
  return { round: roundOf(must(slug)), lines: has(P("lines.json")) ? { bad: o.bad.length, unchecked: o.unchecked.length, source: o.source.filter((x) => !x.at).length, unread: o.source.filter((x) => x.at).length } : null, screen: film ? { at: loadScreen(must(slug)).at ?? (mtime(P("onscreen.json")) ? new Date(mtime(P("onscreen.json"))).toISOString() : null), left: unread(film), all: unread({ ...film, again: true }) } : null,
    news: has(P("lines.json")) ? { at: news?.at ?? null, fresh: !!news?.fresh, edited: news?.edited.length ?? 0, ...newsPrice(wordsOf(must(slug))) } : null, story: storyNow(must(slug)) };
}
// The picture of a note's moment, made apart from the jobs: it is one frame, and the note should not wait for a render.
let drawing = Promise.resolve();
const picture = (slug, id) => { drawing = drawing.then(() => new Promise((ok) => { const c = spawn("node", [path.join(ROOT, "tools/notes.mjs"), "--project", `projects/${slug}`, "--picture", id], { cwd: ROOT, stdio: "ignore" }); c.on("error", ok); c.on("close", ok); })).then(() => send("changed", { project: slug })); };
function board(slug) {
  const P = (...a) => path.join(must(slug), ...a); if (!has(P("scenes.json"))) return null;
  const cuts = has(P("assets", "footage.json")) ? J(P("assets", "footage.json")) : {}, film = (id, a) => { const src = wholeFilm(must(slug), id, a); return src ? { src, start: filmStart(a, cuts[id]) } : null; };
  const assets = has(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {}, lines = J(P("lines.json")), right = rightNow(must(slug));
  return { scenes: J(P("scenes.json")).scenes.map((s) => ({ ...s, right: right[s.id] ?? [], asset: assets[s.id] ?? null, film: film(s.id, assets[s.id]), marks: marksOf(assets[s.id]?.highlights), visuals: visualsFor(s, assets[s.id]) })), lines: Object.fromEntries(lines.map((l) => [l.id, l.text])),
    pictures: Object.entries(assets).filter(([, a]) => a.images?.length).map(([id, a]) => ({ id, file: a.images[0], credit: a.credit ?? "" })), assetsAt: Math.round(mtime(P("assets", "assets.json"))),
    sets: Object.fromEntries(Object.entries(freshSets()).map(([k, v]) => [k, { views: v.views, options: v.options ?? {}, page: !!v.page, where: !!v.where }])) };
}
// A page and every word on it with its place, read by macOS the first time it is asked for (tools/assets/locate.mjs).
async function page(slug, id) {
  const dir = must(slug), s = J(path.join(dir, "scenes.json")).scenes.find((x) => x.id === id); if (!s) throw new Refused(`There is no shot ${id}`);
  const a = J(path.join(dir, "assets", "assets.json"))[id], f = pageFile(dir, a); await capture(tool("assets/locate.mjs", "--read", f));
  const { width, height, lines } = J(`${f}.ocr.json`); return { file: a.images[0], width, height, lines: lines.map((l) => l.words.map((w) => ({ text: w.text, box: w.box }))), marks: marksOf(a.highlights) };
}
// The 3D shots, each with its clip, beside the one you measure them by.
function looks(slug) {
  const url = (p, f) => `/media/project/${p}/${f}?${Math.round(mtime(path.join(projectDir(p), f)))}`, text = has(path.join(must(slug), "lines.json")) ? Object.fromEntries(J(path.join(projectDir(slug), "lines.json")).map((l) => [l.id, l.text])) : {}, b = bestLook();
  return { best: b && { film: b.film, shot: b.shot, url: url(b.film, b.file) }, shots: looksOf(must(slug)).map(({ file, ...x }) => ({ ...x, says: text[x.line] ?? "", shows: SETS[x.set]?.views[x.view] ?? "", url: file && url(slug, file) })) };
}
const looksLeft = (slug) => { const l = looksOf(must(slug)), n = (s) => l.filter((x) => x.state === s).length; return { all: l.length, look: n("look"), draft: n("draft"), redo: n("redo"), gone: l.filter((x) => x.gone).map((x) => x.id) }; };
// Map data that is missing is asked of two programs, and every page of a film wants to know: asked once, until something changed.
const maps = new Map(); jobs.bus.on("job", (j) => { if (j.endedAt) maps.clear(); });
function mapsNow(slug) {
  const at = ["scenes.json", "events.jsonl"].map((f) => mtime(path.join(projectDir(slug), f === "scenes.json" ? "" : "runs", f))).join(), kept = maps.get(slug); if (kept?.at === at) return kept.value;
  const value = mapsMissing(slug); maps.set(slug, { at, value }); value.catch(() => maps.delete(slug)); return value;
}
const toFetch = async (slug) => { const w = waiting(slug), m = await mapsNow(slug), got = (l) => l.filter((x) => x.pick != null && x.found[x.pick]).length; return got(w.pictures) + got(w.film) + w.posts.length + (m.tiles || m.cities.length ? 1 : 0); };
// A film with every step of the work and what comes next (tools/lib/next.mjs).
async function filmNow(slug) {
  const s = await state(slug), w = wrong(slug, s), locks = locksOf(must(slug)), up = onYouTube(must(slug)), news = newsOf(must(slug)), film_wait = filmWait(must(slug)), looks = looksLeft(slug); w.list = forLater(w.list, up);
  const left = leftOf({ s, wrong: w, lock: locks.film, news, up }), c = up.film ? null : checks(slug), voiceReady = !!voiceOf(slug).id;
  const steps = stepsOf({ s, left, wrong: w, looks, downloads: up.film ? 0 : await toFetch(slug), lines: c?.lines, screen: c?.screen?.left.shots, news, up, film_wait, setup: setup(), narrator: voiceReady, editor: locks.film?.state });
  return { ...summary(slug), ...s, film_wait, wrong: w, locks, left, steps, next: nextOf(steps), online: up, looks, voiceReady };
}
// The next step of each film, for the Films page. One after the other: a film whose files changed is read anew, which takes a second.
async function nexts() {
  const out = {}; for (const slug of films().filter((x) => !x.startsWith("_"))) { try { const { next, online } = await filmNow(slug); out[slug] = next ? { title: next.title, state: next.state } : { title: online.film ? "Nothing left to do" : "", state: "ok" }; } catch { out[slug] = null; } }
  return out;
}
function publish(slug) {
  const P = (...a) => path.join(must(slug), ...a), dir = path.join(ROOT, "out", "package", slug), read = (f) => (has(path.join(dir, f)) ? fs.readFileSync(path.join(dir, f), "utf8") : null), shorts = has(P("shorts.json")) ? J(P("shorts.json")).shorts : [];
  return { upload: { ...uploadOf(must(slug)), file: nameNow(must(slug)) }, search: searchNow(must(slug), ideasDir), editor: Object.fromEntries(["film", "draft", ...shorts.map((s) => s.id)].map((w) => [w, reportOf(must(slug), w)])), news: newsOf(must(slug)), words: has(P("upload.json")) ? J(P("upload.json")) : null, description: read("description.txt"), sources: read("sources.txt"), built: Math.round(mtime(path.join(dir, "index.html"))) || null, thumbnails: ["A", "B", "C"].filter((x) => has(path.join(dir, `thumbnail-${x}.jpg`))), subtitles: has(path.join(dir, "subtitles.srt")),
    shorts: shorts.map((s) => ({ id: s.id, title: s.title, why: s.why, lines: s.lines, post: postOf(must(slug), s), at: Math.round(mtime(path.join(dir, "shorts", `${s.id}.mp4`))) || null, elsewhere: has(path.join(dir, "shorts", `${s.id}.reels-tiktok.mp4`)), preview: has(path.join(ROOT, "remotion", "public", `${slug}-${s.id}`, "timeline.json")) })) };
}

// The Shorts and where each stands. Its small project is brought up to date with shorts.json first (free, a third of a second),
// but only when something it is made from changed, and never while a job is at work on it.
const tidied = new Map();
// What a change to a Short asks for: its preview brought up to date, or only its thumbnail made again.
const afterShort = (slug, id, a, b) => {
  const { thumbnail: was, ...rest } = a, { thumbnail: now, ...since } = b, thumb = JSON.stringify(was) !== JSON.stringify(now) && now ? jobs.add(slug, "thumb-shorts", { shorts: id }) : null;
  return JSON.stringify(rest) !== JSON.stringify(since) ? jobs.add(slug, "plan-shorts", { shorts: id }) : thumb;
};
const waysOf = (slug) => { const f = path.join(must(slug), "lines.json"), n = has(f) ? J(f).length : 0; return Object.entries(METHODS).map(([id, m]) => { const { count, least } = countFor(id, undefined, n); return { id, name: m.name, about: m.about, most: m.most, usual: least < count ? `${least} or ${count}` : String(count) }; }); };
async function shorts(slug) {
  const P = (...a) => path.join(must(slug), ...a), u = has(P("upload.json")) ? J(P("upload.json")) : null, out = { title: titleOf(must(slug)), titles: (u?.titles ?? []).map((t) => t.text), chosen: !!u?.title_used, words: !!u, methods: waysOf(slug) };
  if (!has(P("shorts.json"))) return { ...out, ready: ["facts.json", "scenes.json", "lines.json"].every((f) => has(P(f))), shorts: [] };
  const key = ["shorts.json", "scenes.json", "facts.json", "lines.json", "assets/assets.json", "music/music.json"].map((f) => mtime(P(f))).join();
  if (tidied.get(slug) !== key && !jobs.busy(slug)) { await capture(tool("shorts.mjs", "--project", `projects/${slug}`, "--list")).catch(() => {}); tidied.set(slug, key); } // what it refuses is listed with each Short
  const up = onYouTube(must(slug)); return { ...out, ready: true, shorts: shortsNow(must(slug)).map((s) => ({ ...s, up: up[s.id] ?? null, file: nameNow(must(slug), s.id) })) };
}

// ---------------------------------------------------------------- files: only pictures, sound, film and timelines, from three folders
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".svg": "image/svg+xml", ".woff2": "font/woff2", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".mp4": "video/mp4", ".wav": "audio/wav", ".mp3": "audio/mpeg", ".bin": "application/octet-stream" };
function sendFile(req, res, root, name, cache = "no-cache") {
  const f = path.resolve(root, `.${path.sep}${name}`), type = TYPES[path.extname(f).toLowerCase()];
  const real = has(f) && fs.statSync(f).isFile() ? fs.realpathSync(f) : null;
  if (!real || !type || !f.startsWith(root + path.sep) || !real.startsWith(fs.realpathSync(root) + path.sep) || name.split("/").some((x) => x.startsWith("."))) { res.writeHead(404).end("Not found"); return; }
  const { size, mtime: at } = fs.statSync(real), tag = `"${size.toString(36)}-${at.getTime().toString(36)}"`, head = { "content-type": type, "cache-control": cache, etag: tag, "accept-ranges": "bytes" };
  if (req.headers["if-none-match"] === tag) { res.writeHead(304, head).end(); return; }
  const r = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if (r && (r[1] || r[2])) {
    const a = r[1] ? +r[1] : Math.max(0, size - +r[2]), b = r[1] && r[2] ? Math.min(+r[2], size - 1) : size - 1;
    if (a >= size || a > b) { res.writeHead(416, { "content-range": `bytes */${size}` }).end(); return; }
    res.writeHead(206, { ...head, "content-range": `bytes ${a}-${b}/${size}`, "content-length": b - a + 1 });
    return void fs.createReadStream(real, { start: a, end: b }).on("error", () => res.destroy()).pipe(res);
  }
  res.writeHead(200, { ...head, "content-length": size }); if (req.method === "HEAD") res.end(); else fs.createReadStream(real).on("error", () => res.destroy()).pipe(res);
}

// ---------------------------------------------------------------- live updates
const open = new Set();
const send = (type, data) => { const m = `event: ${type}\ndata: ${JSON.stringify(data)}\n\n`; for (const r of open) r.write(m); };
jobs.bus.on("job", (j) => send("job", j)); jobs.bus.on("log", (l) => send("log", l)); jobs.bus.on("changed", (p) => send("changed", { project: p }));
setInterval(() => { for (const r of open) r.write(": still here\n\n"); }, 20000).unref();
const soon = new Map(); // a change made outside the app (an editor, the command line) shows up too
fs.mkdirSync(path.join(ROOT, "projects"), { recursive: true });
fs.watch(path.join(ROOT, "projects"), { recursive: true }, (_, f) => {
  if (/^[\w-]+\/runs\/outside\/[^/]+\.json$/.test(f ?? "")) { try { jobs.noticed(f.split(path.sep)[0]); } catch { /* the project went away */ } }
  if (!f || f.startsWith(".") || /(^|\/)(cache|\.cache)\/|runs\/(jobs|outside|thumbs|state|render-check)|\.tmp/.test(f)) return;
  const slug = f.split(path.sep)[0]; clearTimeout(soon.get(slug)); soon.set(slug, setTimeout(() => send("changed", { project: slug }), 500));
});

// The page is built from today's code, but this program is the one that was started: after an update, say so.
const code = () => Math.max(...["studio", "tools/lib"].flatMap((d) => fs.readdirSync(path.join(ROOT, d)).filter((f) => f.endsWith(".mjs")).map((f) => mtime(path.join(ROOT, d, f))))), began = code(); let seen = { at: Date.now(), old: false };
const outdated = () => { if (!seen.old && Date.now() - seen.at > 5000) seen = { at: Date.now(), old: code() > began }; return seen.old; };

// ---------------------------------------------------------------- the API
const body = (req, max = 1e6) => new Promise((ok, no) => { const b = []; let n = 0; req.on("data", (d) => { n += d.length; if (n > max) { no(new Refused(`That is too large (over ${Math.round(max / 1e6)} MB)`)); req.destroy(); } else b.push(d); }); req.on("end", () => ok(Buffer.concat(b))); req.on("error", no); });
const json = async (req, max) => { const t = (await body(req, max)).toString("utf8"); try { return t ? JSON.parse(t) : {}; } catch { throw new Refused("That request could not be read"); } };
// The words can be changed while a render runs (it has its own copy), but not while a tool is writing them.
const editable = (slug) => { must(slug); const j = jobs.busy(slug); if (j && REWRITES.has(j.action)) throw Object.assign(new Refused(`Wait until “${j.label}” is done: it is writing these files`), { status: 409 }); };
// A new recording moves every shot after it, so the preview follows by itself.
// A new 3D clip has to be put in it, and those that worked count even when one of them failed.
jobs.bus.on("job", (j) => { if ((["voice", "take"].includes(j.action) && j.state === "done") || (j.action === "three" && ["done", "failed"].includes(j.state))) setImmediate(() => replan(j.project)); });
const replan = (slug) => (has(path.join(projectDir(slug), "audio", "captions.json")) ? jobs.add(slug, "plan", {}) : null); // a second of work, so the preview keeps up
// What is watched on YouTube now, as it was last read. Only a press or an open page asks YouTube again.
const pulls = {};
function trending(period) { if (!Object.hasOwn(PERIODS, period)) throw new Refused("A week or a month"); const settings = loadSettings(ideasDir), { youtube, claude } = setup(); return { read: loadTrending(ideasDir, period, settings), calls: callsFor(settings), settings, setup: { youtube, claude } }; }
const routes = [
  // Your phones. Only the Mac lets them in and says what they may do.
  ["GET", "/api/phone", (_, req) => (req.phone ? { here: "phone", name: req.phone.name, paid: req.phone.paid } : phone.now())],
  ["POST", "/api/phone", async (_, req) => { const { do: what } = await json(req); if (what === "code") phone.newCode(); else if (["on", "off"].includes(what)) phone.turn(what === "on"); else throw new Refused("On, off or a code"); return { ok: true }; }],
  ["PUT", "/api/phone/:id", async ({ id }, req) => { phone.allow(id, (await json(req)).paid); return { ok: true }; }],
  ["DELETE", "/api/phone/:id", ({ id }) => { phone.remove(id); return { ok: true }; }],
  ["GET", "/api/projects", () => ({ projects: films().map(summary).sort((a, b) => b.at - a.at), setup: setup(), missing: missing(setup()) })],
  ["GET", "/api/next", () => nexts()],
  ["GET", "/api/ideas", () => { const v = loadVideos(ideasDir), rivals = {}; for (const s of v) for (const [id, l] of Object.entries(s.rivals)) rivals[id] = l.map((x) => s.videos.find((y) => y.id === x)).filter(Boolean).map((y) => ({ ...y, read: s.at })); return { ...ideasNow(), rivals, settings: loadSettings(ideasDir), setup: setup(), films: films() }; }],
  ["GET", "/api/trending/:period", ({ period }) => trending(period)],
  ["POST", "/api/trending/:period", async ({ period }) => { trending(period); if (!setup().youtube) throw new Refused("There is no YouTube key yet. Add YOUTUBE_API_KEY=... to the .env file"); // one reading at a time, however many pages ask
    pulls[period] ??= readTrending(ideasDir, period, loadSettings(ideasDir)).catch((e) => { throw new Refused(e.message); }).finally(() => { delete pulls[period]; }); await pulls[period]; return trending(period); }],
  ["GET", "/api/rising", () => ({ lists: loadRising(ideasDir) })],
  ["POST", "/api/rising", async (_, req) => addRising(ideasDir, await json(req))],
  ["DELETE", "/api/rising/:id", ({ id }) => { dropRising(ideasDir, id); return { ok: true }; }],
  ["PUT", "/api/ideas/settings", async (_, req) => saveSettings(ideasDir, await json(req))],
  ["PUT", "/api/ideas/:id", async ({ id }, req) => { const { status } = await json(req); if (!["new", "saved", "dismissed"].includes(status)) throw new Refused("An idea can be saved, dismissed or put back"); mark(ideasDir, id, status); return { ok: true }; }],
  ["GET", "/api/evals", async () => ({ ...evalsOf(path.join(ROOT, "projects", EVALS)), now: JSON.parse(await capture(tool("evals/fact-check.mjs", "--words"))), kinds: ERRORS, films: films().filter((s) => !s.startsWith("_") && ["lines.json", "facts.json"].every((f) => has(path.join(projectDir(s), f)))) })],
  ["GET", "/api/evals/calls/:id", ({ id }) => { const home = path.join(ROOT, "projects", EVALS), dir = path.join(home, "fact-check"), r = resultsOf(dir).find((x) => x.id === id); if (!r) throw new Refused("There is no such run"); return traceOf(home, r, loadSet(path.join(dir, `${r.set}.json`))); }],
  ["GET", "/api/past/:p", ({ p }) => { if (![IDEAS, EVALS].includes(p)) throw new Refused("A film has its own page for this"); const l = runsOf(readEvents(projectDir(p))); return { runs: rowsOf(l), spent: l.reduce((n, r) => n + r.cost, 0) }; }], // what is no film has its past runs too
  ["GET", "/api/evals/lines/:p", ({ p }) => J(path.join(must(p), "lines.json")).map(({ id, text }) => ({ id, text }))],
  ["POST", "/api/evals/missed", async (_, req) => { const { film, line, text, wrong, kind } = await json(req), r = addMissed(path.join(ROOT, "projects", EVALS), must(film), { line, text, wrong, kind }); send("changed", { project: EVALS }); return r; }],
  ["GET", "/api/projects/:p", ({ p }) => { must(p); return filmNow(p); }],
  ["POST", "/api/projects/:p/notes", async ({ p }, req) => { const { what, frame, text } = await json(req), n = addNote(must(p), { what, frame, text }); picture(p, n.id); return { id: n.id, shot: n.shot }; }],
  ["POST", "/api/projects/:p/notes/:id", async ({ p, id }, req) => { const { do: what, text } = await json(req); if (what === "fixed") throw new Refused("Look at it, then close the note"); answerNote(must(p), id, { do: what, text }); if (what === "still") picture(p, id); return { ok: true }; }],
  ["POST", "/api/projects/:p/settle", async ({ p }, req) => { const { text, back } = await json(req), w = wrong(p, await state(p)); if (!(back ? w.settled : w.list).some((x) => x.done && x.text === text)) throw new Refused("That is not on the list any more"); settle(must(p), text, !!back); return { ok: true }; }],
  ["POST", "/api/projects/:p/news/:id/right", async ({ p, id }, req) => { const { why, url, back } = await json(req); sayStill(must(p), id, { why, url, back: !!back }); return { ok: true }; }],
  ["GET", "/api/projects/:p/looks", ({ p }) => looks(p)],
  ["POST", "/api/projects/:p/looks/:id", async ({ p, id }, req) => { const { verdict, text, into, key } = await json(req); if (typeof key !== "string") throw new Refused("Have another look first"); const r = judge3d(must(p), id, { verdict, text, into, expected: key, by: "studio" }); if (r.note) picture(p, r.note); return r; }],
  ["PUT", "/api/best-3d", async (_, req) => { const { film, shot } = await json(req); setBest(must(film), shot); send("changed", { project: film }); return { ok: true }; }],
  ["GET", "/api/projects/:p/checks", ({ p }) => checks(p)],
  ["GET", "/api/projects/:p/script", ({ p }) => script(p)],
  ["GET", "/api/projects/:p/agent", ({ p }) => { const done = new Set(loadNotes(must(p)).done.map((x) => x.key)); return agentOf(must(p), { dealt: (text) => done.has(keyOf(text)) }); }],
  ["POST", "/api/projects/:p/ideas3d/:key", async ({ p, key }, req) => { const { state: to } = await json(req); must(p); try { return { state: answerIdea(must(p), key, to) }; } catch (e) { throw new Refused(e.message); } }],
  ["PUT", "/api/projects/:p/lines/:id", async ({ p, id }, req) => { editable(p); return { changed: editLine(must(p), id, await json(req)) }; }],
  ["POST", "/api/projects/:p/lines/:id/right", async ({ p, id }, req) => { editable(p); const { path: at, why, back } = await json(req); if (back) takeBackLineRight(must(p), id, at); else sayLineRight(must(p), id, { path: at, why }); return { ok: true }; }],
  ["GET", "/api/projects/:p/board", ({ p }) => board(p)],
  ["PUT", "/api/projects/:p/scenes/:id", async ({ p, id }, req) => { editable(p); const changed = editScene(must(p), id, await json(req)); return { changed, job: changed ? replan(p) : null }; }],
  ["POST", "/api/projects/:p/scenes", async ({ p }, req) => { editable(p); const id = addScene(must(p), await json(req)); return { id, job: replan(p) }; }],
  ["DELETE", "/api/projects/:p/scenes/:id", ({ p, id }) => { editable(p); removeScene(must(p), id); return { removed: id, job: replan(p) }; }],
  ["GET", "/api/projects/:p/scenes/:id/page", ({ p, id }) => page(p, id)],
  ["PUT", "/api/projects/:p/scenes/:id/film", async ({ p, id }, req) => { editable(p); const changed = await cutFilm(must(p), id, await json(req)); return { changed, job: changed ? replan(p) : null }; }],
  ["POST", "/api/projects/:p/scenes/:id/right", async ({ p, id }, req) => { editable(p); const { path: at, why, back } = await json(req); if (back) takeBackRight(must(p), id, at); else sayRight(must(p), id, { path: at, why }); return { ok: true }; }],
  ["POST", "/api/projects/:p/scenes/:id/picture", async ({ p, id }, req, url) => { editable(p); ownPicture(must(p), id, await body(req, 40e6), req.headers["content-type"], { credit: url.searchParams.get("credit"), licence: url.searchParams.get("licence") }); return { changed: true, job: replan(p) }; }],
  ["GET", "/api/projects/:p/history", ({ p }) => history(must(p)).reverse().slice(0, 200)],
  ["POST", "/api/projects/:p/undo/:n", ({ p, n }) => { editable(p); const e = undo(must(p), Number(n)); if (e.kind === "scene") replan(p); if (e.kind === "short") afterShort(p, e.id, e.before, e.after); return { ok: true }; }],
  ["GET", "/api/projects/:p/approvals", async ({ p }) => { must(p); return { ...waiting(p), maps: await mapsNow(p) }; }],
  // The words and pictures of the US National Archives, asked for when Downloads is opened. Only their numbers are kept.
  ["GET", "/api/projects/:p/archives", async ({ p }) => { must(p); const w = waiting(p), of = (l, kind) => l.flatMap((x) => x.found.filter((f) => f.naid).map((f) => ({ naid: f.naid, kind }))); return { records: await lookUp([...new Map([...of(w.pictures, "photo"), ...of(w.film, "film")].map((x) => [x.naid, x])).values()]) }; }],
  ["PUT", "/api/projects/:p/picks", async ({ p }, req) => {
    editable(p); const { kind, scene, pick } = await json(req), film = kind === "film", f = path.join(must(p), "assets", film ? "footage.json" : "plan.json"), it = waiting(p)[film ? "film" : "pictures"].find((x) => x.scene === scene);
    if (!it || !(pick === null || it.found[pick])) throw new Refused("That picture is not on the list");
    const d = J(f); d[scene] = { ...d[scene], pick, manual: true }; save(f, d); return { ok: true };
  }],
  ["GET", "/api/projects/:p/publish", ({ p }) => publish(p)],
  ["GET", "/api/projects/:p/shorts", ({ p }) => shorts(p)],
  ["PUT", "/api/projects/:p/shorts/:id", async ({ p, id }, req) => { must(p); const j = jobs.busy(p); if (j && REWRITES_SHORTS.has(j.action)) throw Object.assign(new Refused(`Wait until “${j.label}” is done: it is writing these words`), { status: 409 }); const changed = editShort(must(p), id, await json(req)); const [e] = history(must(p)).slice(-1); return { changed, job: changed ? afterShort(p, id, e.before, e.after) : null }; }],
  ["PUT", "/api/projects/:p/film-title", async ({ p }, req) => { useTitle(must(p), (await json(req)).title); return { ok: true }; }],
  // The upload is done by hand in YouTube Studio: these only write down how far you are, and where the video is.
  ["PUT", "/api/projects/:p/upload/:id", async ({ p, id }, req) => { tick(must(p), id, (await json(req)).done === true); return { ok: true }; }],
  ["POST", "/api/projects/:p/uploaded/:what", async ({ p, what }, req) => { const { url, title, day } = await json(req); markUploaded(must(p), what, { url, title, day }); return { ok: true }; }],
  // How it is watched, from the files you download there. A table of numbers is about all your films, whichever page it is dropped on.
  ["GET", "/api/projects/:p/results", ({ p }) => ({ videos: watchedOf(must(p)) })],
  ["POST", "/api/projects/:p/results", async ({ p }, req) => { const { what, name, data, sure } = await json(req); must(p); if (typeof name !== "string" || typeof data !== "string") throw new Refused("Choose a file you downloaded from YouTube Studio");
    const x = readExport(name, Buffer.from(data, "base64")); return x.kind === "curve" ? { kind: "curve", what: takeCurve(must(p), String(what), x, { sure: sure === true }) } : { kind: "numbers", took: takeNumbers(films().map(projectDir), x) }; }],
  ["DELETE", "/api/projects/:p/results/:what", ({ p, what }) => { dropResults(must(p), what); return { ok: true }; }],
  ["DELETE", "/api/projects/:p/uploaded/:what", ({ p, what }) => { takeDown(must(p), what); return { ok: true }; }],
  ["GET", "/api/projects/:p/editor", ({ p }) => ({ film: workOf(must(p)), others: Object.fromEntries((has(path.join(projectDir(p), "shorts.json")) ? J(path.join(projectDir(p), "shorts.json")).shorts : []).map((s) => [s.id, workOf(must(p), s.id)])) })],
  ["GET", "/api/projects/:p/requests", ({ p }) => requestsOf(must(p))],
  ["GET", "/api/projects/:p/requests/:run/:id", ({ p, run, id }) => { const r = requestOf(must(p), run, id); if (!r) throw new Refused("That request is not kept any more"); return r; }],
  ["POST", "/api/projects/:p/editor/:what/:id", async ({ p, what, id }, req) => { const { do: how, why } = await json(req), r = answerEditor(must(p), what, id, { do: how, why }); if (r.note) picture(p, r.note); return r; }],
  ["PUT", "/api/projects/:p/titles", async ({ p }, req) => {
    editable(p); const { titles } = await json(req), f = path.join(must(p), "upload.json"); if (!has(f)) throw new Refused("There is no upload package yet");
    const d = J(f); if (!Array.isArray(titles) || titles.length !== d.titles.length || titles.some((t) => typeof t !== "string" || !t.trim() || t.length > 100 || /[<>]/.test(t))) throw new Refused("A title is 1 to 100 characters, without < or >");
    d.titles.forEach((t, i) => { if (d.title_used === t.text) d.title_used = titles[i].trim(); t.text = titles[i].trim(); }); save(f, d); return { ok: true };
  }],
  // The phrase is yours to choose, and the first lines of the description are yours to write. The package is built again with new lines.
  ["PUT", "/api/projects/:p/search", async ({ p }, req) => { setSearch(must(p), (await json(req)).phrase); return { ok: true }; }],
  ["PUT", "/api/projects/:p/hook", async ({ p }, req) => {
    editable(p); const text = (await json(req)).text, f = path.join(must(p), "upload.json"); if (!has(f)) throw new Refused("There is no upload package yet"); if (typeof text !== "string" || !text.trim() || text.length > 300 || /[<>]/.test(text)) throw new Refused("The first lines are 1 to 300 characters, without < or >");
    const d = J(f); d.description.hook = text.replace(/\s+/g, " ").trim(); save(f, d); return { ok: true };
  }],
  // The file for YouTube, under the title it has at this moment. Like any file for the upload, it waits for the editor.
  ["POST", "/api/projects/:p/upload-file/:what", ({ p, what }) => { const r = reportOf(must(p), what); if (!r.open) throw Object.assign(new Refused(`Not ready to publish: ${r.why}`), { status: 423 }); const f = nameForUpload(must(p), what); if (!f) throw new Refused("It is not rendered yet"); spawn("open", ["-R", f], { stdio: "ignore" }); return { ok: true }; }],
  ["POST", "/api/quote", async (_, req) => { const { project, action, params = {} } = await json(req); place(project, action); const q = await quote(project, action, params); if (!q) return { free: true }; const first = spends(q) ? await fixFirst(project, action, params) : null; if (spends(q) && req.phone && !req.phone.paid) return { ...q, stop: `${NO_MONEY}.` }; const token = crypto.randomUUID(); quotes.set(token, { sum: same([project, action, params, q]), until: Date.now() + 15 * 60000 }); return { ...q, token, ...(first ? { first } : {}) }; }],
  ["GET", "/api/jobs", () => jobs.list().slice(0, 200)],
  ["POST", "/api/jobs", async (_, req) => start(await json(req), req.phone)],
  ["GET", "/api/jobs/:id/log", ({ id }, _, url) => { const j = jobs.get(id); if (!j) throw new Refused("That job is gone"); return jobs.readLog(j, Number(url.searchParams.get("from") ?? 0)); }],
  ["POST", "/api/jobs/:id/stop", ({ id }) => { const j = jobs.stop(id); if (!j) throw new Refused("That job is gone"); return j; }],
  ["POST", "/api/reveal", async (_, req) => { const { file } = await json(req), f = path.resolve(ROOT, String(file)); if (!f.startsWith(path.join(ROOT, "out") + path.sep) || !has(f)) throw new Refused("That file is not there");
    // The file you would upload stays here until the editor has seen it. A preview or a draft is nobody's upload.
    const at = path.relative(ROOT, f); for (const p of films()) { const w = waitsFor(projectDir(p), at); if (w && !reportOf(projectDir(p), w).open) throw Object.assign(new Refused(`Not ready to publish: ${reportOf(projectDir(p), w).why}`), { status: 423 }); }
    spawn("open", ["-R", f], { stdio: "ignore" }); return { ok: true }; }],
].map(([m, p, fn]) => ({ m, fn, re: new RegExp(`^${p.replace(/:(\w+)/g, "(?<$1>[^/]+)")}$`) }));

// A preview update takes its folder apart for a second. Something read from it in that moment is asked for again.
const whole = async (method, ask) => { for (let i = 0; ; i++) try { return await ask(); } catch (e) { if (i > 7 || method !== "GET" || !(e?.gone || (e?.code === "ENOENT" && String(e.path).startsWith(PREVIEWS)))) throw e; await pause(300); } };
const LOCAL = new Set([`localhost:${PORT}`, `127.0.0.1:${PORT}`]);
// What only the Mac may do: let phones in, and open a folder in Finder.
const ON_MAC = (method, name) => (name.startsWith("/api/phone") && method !== "GET") || name === "/api/reveal" || /^\/api\/projects\/[^/]+\/upload-file\//.test(name);
const handle = (outside) => async (req, res) => {
  const say = (status, x) => { if (!res.headersSent) res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store", ...(outdated() ? { "x-studio-outdated": "1" } : {}) }); res.end(JSON.stringify(x ?? null)); };
  try {
    res.setHeader("x-content-type-options", "nosniff"); res.setHeader("referrer-policy", "no-referrer"); res.setHeader("x-frame-options", "SAMEORIGIN");
    // Another website open in this browser must not be able to reach the Studio, by name or by address.
    const ours = (host) => (outside ? phone.knows(host) : LOCAL.has(host));
    if (!ours(req.headers.host)) return say(403, { error: "The Studio only answers on this Mac" });
    const url = new URL(req.url, `http://${req.headers.host}`), name = decodeURIComponent(url.pathname);
    if (req.method !== "GET" && req.method !== "HEAD" && (req.headers["x-studio"] !== "1" || (req.headers.origin && !ours(req.headers.origin.replace(/^http:\/\//, ""))))) return say(403, { error: "That request did not come from the Studio" });
    // From outside, nothing but the page to pair on until the phone shows its key.
    if (outside) {
      if (name === "/pair" && req.method === "GET") { res.writeHead(200, { "content-type": TYPES[".html"], "cache-control": "no-store" }); return void res.end(PAIR_PAGE); }
      if (name === "/pair" && req.method === "POST") { const key = phone.pair((await json(req, 1000))?.code, req.headers.cookie, req.headers["user-agent"]); res.setHeader("set-cookie", key); return say(200, { ok: true }); }
      req.phone = phone.who(req.headers.cookie);
      if (!req.phone) { if (/^\/(api|media|assets)\//.test(name)) return say(401, { error: "This phone is not paired with the Studio" }); return void res.writeHead(302, { location: "/pair", "cache-control": "no-store" }).end(); }
      if (ON_MAC(req.method, name)) return say(403, { error: "That can only be done on the Mac" });
    }
    if (name === "/api/events") { res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" }); res.write("retry: 1500\n\n"); res.phone = req.phone?.id; open.add(res); req.on("close", () => open.delete(res)); return; }
    if (name.startsWith("/api/")) {
      for (const r of routes) { const m = r.m === req.method && name.match(r.re); if (m) return say(200, await whole(req.method, () => r.fn(m.groups ?? {}, req, url))); }
      return say(404, { error: "Not found" });
    }
    if (req.method !== "GET" && req.method !== "HEAD") return say(405, { error: "Not allowed" });
    const media = name.match(/^\/media\/(project|out|public)\/(.+)$/);
    if (media) { const root = { out: path.join(ROOT, "out"), public: path.join(ROOT, "remotion", "public"), project: path.join(ROOT, "projects") }[media[1]]; if (media[1] === "project" && /\.json$/.test(media[2])) return say(404, { error: "Not found" }); return sendFile(req, res, root, media[2]); }
    const take = name.match(/^\/media\/take\/([\w-]+)\/([0-9a-f]{16}\.\d+\.mp3)$/);
    if (take) return sendFile(req, res, takesDir(path.join(must(take[1]), "audio")), take[2]);
    if (name.startsWith("/media/")) return say(404, { error: "Not found" });
    if (name.startsWith("/assets/")) return sendFile(req, res, dist, name.slice(1), "public, max-age=31536000, immutable");
    return sendFile(req, res, dist, name === "/player.html" ? "player.html" : "index.html");
  } catch (e) {
    if (e instanceof Refused || e instanceof EditError || e instanceof IdeaError || e instanceof NoteError || e instanceof NewsError || e instanceof LookError || e instanceof EditorError || e instanceof PublishError || e instanceof SearchError || e instanceof ResultsError || e instanceof EvalError || e instanceof PhoneError || e?.name === "NotApproved") return say(e.status ?? 400, { error: e.message });
    console.error(e); say(500, { error: e.message ?? "Something went wrong" });
  }
};
// $STUDIO_PHONE_AT and $STUDIO_PHONES are for the tests: another door, and another list of phones.
const phone = phones({ file: process.env.STUDIO_PHONES ?? path.join(here, ".phones.json"), port: PORT, at: process.env.STUDIO_PHONE_AT, handler: handle(true), changed: () => send("phone", {}), gone: (id) => { for (const r of open) if (r.phone === id) r.end(); } });
const server = http.createServer(handle(false));
jobs.restore();
server.on("error", (e) => { console.error(e.code === "EADDRINUSE" ? `Port ${PORT} is taken. The Studio may already be open at http://localhost:${PORT}; or use --port.` : e.message); process.exit(1); });
server.listen(PORT, "127.0.0.1", () => { console.log(`Studio: http://localhost:${PORT}   (Ctrl-C closes it; a running job carries on)`); if (argv.includes("--phone")) { phone.turn(true); const { name, number } = phone.now().ways; console.log(`On your phone: ${(name ?? number)?.url ?? "no network found"}   (pair a phone first, in the Studio under “On your phone”)`); } if (!argv.includes("--no-open") && process.platform === "darwin") spawn("open", [`http://localhost:${PORT}`], { stdio: "ignore" }); });
