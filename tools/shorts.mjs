#!/usr/bin/env node
// Shorts for YouTube Shorts, Reels and TikTok (9:16) from a film's checked facts. Same picture everywhere; when the music
// is from YouTube's Audio Library, Reels and TikTok get their own file with music made here (its licence may not reach them).
//
//   node tools/shorts.mjs --project projects/<p> --list               check the scripts, show lengths and the voice cost
//   node tools/shorts.mjs --project projects/<p> --mock --draft       watch them with the free test voice, half size
//   node tools/shorts.mjs --project projects/<p> --plan [--mock]       only bring the live preview up to date, no video
//   node tools/shorts.mjs --project projects/<p> --voice              record the real voice (paid: see --list), then render
//   node tools/approve.mjs shorts --project projects/<p>              your yes to their words and pictures: the real voice and
//                                                                     the full-size video need it, and an edit cancels it
//   node tools/shorts.mjs --project projects/<p> [--only S1,S2]       render again after an edit (free)
//   node tools/shorts.mjs --project projects/<p> --thumbnails         only make their upright thumbnails (free; see tools/lib/short-thumb.mjs)
//
// The words and scenes are in projects/<p>/shorts.json (see tools/lib/shorts.mjs), from the script agent or by hand.
// Each Short becomes a small project of its own, projects/<p>/shorts/<p>-S1/, rebuilt from that file every time, so
// the voice, plan, kept shots, 3D and checks work as they do for a film. Edit shorts.json, not those folders.
// A line said word for word as in the film costs nothing: its recording is reused.
// Finished ones and the review page go to out/package/<p>/shorts/. Uploading is yours to do.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { ROOT, checkRender } from "./lib/checks.mjs";
import { PAGE_LOCK, saveLock } from "./lib/editor.mjs";
import { mixAudio } from "./assemble/plan.mjs";
import { LENGTH, checkShorts, fullScene, heldOver, pageMarks, secondsOf, wordsOf } from "./lib/shorts.mjs";
import { mapLook, methodOf } from "./lib/shorts-methods.mjs";
import { folderOf, postOf, voiceOf } from "./lib/shorts-now.mjs";
import { mustCredit } from "./lib/film.mjs";
import { sidesOf } from "./lib/sides.mjs";
import { makeThumb } from "./lib/short-thumb.mjs";
import { listOf } from "./lib/onemap.mjs";
import { lineKey } from "./lib/takes.mjs";
import { nameForUpload, nameNow } from "./lib/upload-file.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.project) { console.error("usage: shorts.mjs --project projects/<p> [--only S1] [--list] [--mock | --voice] [--draft] [--no-3d] [--thumbnails] [--open]"); process.exit(1); }
const film = path.resolve(args.project), slug = path.basename(film), rel = (f) => path.relative(ROOT, f);
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f), F = (...a) => path.join(film, ...a);
if (!has(F("shorts.json"))) { console.error(`No ${rel(F("shorts.json"))} yet. The script agent writes it (its "shorts" stage, paid), or write it by hand: see tools/lib/shorts.mjs`); process.exit(1); }
const assets = J(F("assets", "assets.json"));
const { shorts } = J(F("shorts.json")), source = { facts: J(F("facts.json")).facts, scenes: J(F("scenes.json")).scenes, lines: J(F("lines.json")), assets };
const only = typeof args.only === "string" ? args.only.split(",").map((s) => s.trim()) : null, unknown = (only ?? []).filter((id) => !shorts.some((s) => s.id === id));
if (unknown.length) { console.error(`No Short called ${unknown.join(", ")}. There are: ${shorts.map((s) => s.id).join(", ")}`); process.exit(1); }
const todo = shorts.filter((s) => !only || only.includes(s.id));

// ---------------------------------------------------------------- the words
const problems = checkShorts(shorts, source);
for (const s of todo) {
  console.log(`${s.id}  ${s.title}\n     ${wordsOf(s)} words, about ${secondsOf(s).toFixed(0)} s, ${s.scenes.length} pictures`);
  for (const p of problems.filter((p) => p.id === s.id)) console.log(`     ${p.level}: ${p.name}: ${p.detail}`);
}
if (problems.some((p) => p.level === "fail" && todo.some((s) => s.id === p.id))) { console.error("Fix the lines marked fail in shorts.json first."); process.exit(1); }

// ---------------------------------------------------------------- one small project for each
const sides = sidesOf(film);
const folder = (s) => folderOf(film, s.id);
// Written only when it changed, so nothing downstream looks out of date for no reason.
const put = (f, data) => { const text = typeof data === "string" ? data : JSON.stringify(data, null, 1); if (has(f) && fs.readFileSync(f, "utf8") === text) return; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
const link = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); if (has(to) && fs.statSync(to).ino === fs.statSync(from).ino) return; fs.rmSync(to, { force: true }); try { fs.linkSync(from, to); } catch { fs.copyFileSync(from, to); } };
const norm = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const heard = (say, text) => { const a = String(say).split(/\s+/).map(norm).filter(Boolean), b = text.split(/\s+/).map(norm).filter(Boolean); return b.some((_, k) => a.every((t, j) => b[k + j] === t)); };

function build(s) {
  const dir = folder(s), P = (...a) => path.join(dir, ...a), text = Object.fromEntries(s.lines.map((l) => [l.id, l.text]));
  // Anything timed to words only the film says (a country filling in, a box lighting up) comes in early on instead.
  const free = (list, line) => list?.map((x) => (x.say && !heard(x.say, text[line] ?? "") ? { ...x, say: "" } : x));
  const scenes = s.scenes.map((c, n) => fullScene(s, c, n, source)).map((c) => ({ ...c,
    ...(c.map?.fills || c.map?.dive || c.map?.moment ? { map: { ...c.map, ...(c.map.fills ? { fills: free(c.map.fills, c.line_id) } : {}), ...(c.map.dive ? { dive: free([c.map.dive], c.line_id)[0] } : {}), ...(c.map.moment ? { moment: free([c.map.moment], c.line_id)[0] } : {}) } } : {}), ...(c.org?.highlights ? { org: { ...c.org, highlights: free(c.org.highlights, c.line_id) } } : {}) }))
    .map((c) => mapLook(s, c));
  put(P("short.json"), { id: s.id, title: s.title, film: slug, ...(s.method ? { method: s.method } : {}) });
  if (sides.length) put(P("film.json"), { sides, ...(scenes.some((c) => c.map?.moment) ? { moments: listOf(film) } : {}) });   // the same colours as in the film, and the same dates on its one map
  put(P("lines.json"), s.lines);
  put(P("scenes.json"), { scenes });
  link(F("facts.json"), P("facts.json"));
  // Pictures: each scene's own under its new name, and any a card, board or desk points to under the film's.
  const mine = {}, use = (id, as = id) => {
    const a = assets[id]; if (!a || mine[as]) return;
    const said = scenes.find((c) => c.id === as), line = heldOver(s.lines, scenes, said);
    mine[as] = { ...a, ...pageMarks(said, a, line, heard), ...(said?.credit && mustCredit(a.credit) ? { credit: said.credit } : {}) };   // a shorter credit of its own fits the upright frame; one that is not shown stays whole
    for (const f of [...(a.images ?? []), ...(a.video ? [a.video] : [])]) if (has(F("assets", f))) link(F("assets", f), P("assets", f));
  };
  scenes.forEach((c) => {
    if (c.picture) use(c.picture, c.id);                                                  // a picture of the Short's own
    else if (c.from && ["archive_photo", "archive_footage", "document", "quote_card"].includes(c.visual)) use(c.from, c.id);
    [c.backdrop, c.scene3d?.paper, ...(c.board?.add ?? []).map((i) => i.from)].filter(Boolean).forEach((id) => use(id));
  });
  put(P("assets", "assets.json"), mine);
  if (has(F("music"))) {
    for (const f of fs.readdirSync(F("music")).filter((f) => /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(f))) link(F("music", f), P("music", f));
    // One track right through, at the film's level; the next Short opens on the next track.
    const m = has(F("music", "music.json")) ? J(F("music", "music.json")) : { cues: [] }, cue = s.music ?? m.cues[shorts.indexOf(s) % Math.max(1, m.cues.length)];
    if (cue) put(P("music", "music.json"), { ...m, cues: [{ ...cue, at: 0 }] });
  }
  // Lines recorded for the film are free to say again.
  if (has(F("audio", ".cache"))) for (const f of fs.readdirSync(F("audio", ".cache")).filter((f) => /\.(mp3|json)$/.test(f))) if (!has(P("audio", ".cache", f))) link(F("audio", ".cache", f), P("audio", ".cache", f));
  return dir;
}

const recorded = (s) => ({ real: "real", test: "mock" })[voiceOf(film, s).voice] ?? null;
// The real voice is the film's own, with its settings, unless --voice names another.
const cap = has(F("audio", "captions.json")) ? J(F("audio", "captions.json")) : null;
// A line is paid for once: said in the film, or recorded for this Short before its other lines were changed.
const filmLines = new Set(source.lines.map((l) => l.text.trim())), kept = (s, l) => cap?.engine === "elevenlabs" && has(path.join(folder(s), "audio", ".cache", `${lineKey(cap, l.text)}.mp3`));
const unsaid = (s) => s.lines.filter((l) => !filmLines.has(l.text.trim()) && !kept(s, l)).reduce((n, l) => n + l.text.length, 0);
const node = (tool, ...a) => spawnSync("node", [path.join(ROOT, "tools", tool), ...a], { cwd: ROOT, stdio: "inherit" }).status === 0;
const PAUSES = ["--pause", "0.28", "--max-pause", "0.45"], testVoice = (s) => node("voice/run.mjs", "--project", folder(s), ...PAUSES, "--mock", "--voice", "mock");
for (const s of todo) build(s);
if (args.list) {
  const pay = todo.filter((s) => recorded(s) !== "real"), chars = pay.reduce((n, s) => n + unsaid(s), 0);
  console.log(pay.length ? `Real voice still to record: ${pay.map((s) => s.id).join(", ")}, ${chars.toLocaleString("en")} characters (about $${(chars * 0.0001).toFixed(2)} at API rates)` : "Every Short has its real voice.");
  process.exit(0);
}

// ---------------------------------------------------------------- only the timelines, for a live preview (Studio): no rendering
// With --mock, a Short that no voice has said yet is said by the free test voice first.
if (args.plan) {
  // A timeline that is newer than all it is made from stays: writing it again would make the finished video look out of date.
  const at = (f) => (has(f) ? fs.statSync(f).mtimeMs : 0), fresh = (s) => { const t = at(path.join(ROOT, "remotion", "public", path.basename(folder(s)), "timeline.json")); return t > 0 && [path.join(ROOT, "tools/assemble/plan.mjs"), ...["lines.json", "scenes.json", "short.json", "assets/assets.json", "assets/render3d/render3d.json", "assets/render3d/draft/render3d.json", "audio/captions.json", "music/music.json"].map((f) => path.join(folder(s), f))].every((f) => at(f) < t); };
  for (const s of todo) if (args.mock && !recorded(s) && !testVoice(s)) { console.error(`${s.id}: the test voice did not work`); process.exitCode = 1; }
    else if (recorded(s) && fresh(s)) console.log(`${s.id}: the preview is up to date`);
    else if (recorded(s)) {
      const f = path.join(ROOT, "remotion", "public", path.basename(folder(s)), "timeline.json"), was = has(f) ? { text: fs.readFileSync(f, "utf8"), at: fs.statSync(f).mtime } : null;
      execFileSync("node", [path.join(ROOT, "tools/assemble/plan.mjs"), "--project", folder(s), "--remotion", "--transition", "5", "--chapter-cards", "none"], { cwd: ROOT, stdio: "inherit" });
      if (was && fs.readFileSync(f, "utf8") === was.text) fs.utimesSync(f, was.at, was.at); // the same again, as after an undo: the finished video still shows it
    }
    else console.log(`${s.id}: no recording of these words yet, so nothing to preview`);
  process.exit(0);
}

// ---------------------------------------------------------------- thumbnails: three at a time, and one that fails does not hold up the others
async function thumbnails(list) {
  let failed = 0;
  for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map((s) => makeThumb(film, s).then((f) => console.log(`  ${rel(f)}`), (e) => { failed++; console.error(`  ${s.id}: ${String(e.stderr || e.message).trim().split("\n").at(-1)}`); })));
  return failed;
}
if (args.thumbnails) {
  const have = todo.filter((s) => s.thumbnail); for (const s of todo.filter((s) => !s.thumbnail)) console.log(`${s.id}: no words for a thumbnail yet`);
  console.log(`\nThumbnails: ${have.map((s) => s.id).join(", ") || "none to make"}`);
  process.exit((await thumbnails(have)) || (only && !have.length) ? 1 : 0);
}

// ---------------------------------------------------------------- voice, picture, checks
const out = path.join(ROOT, "out", "package", slug, "shorts"); fs.mkdirSync(out, { recursive: true });
const voiceId = typeof args.voice === "string" ? args.voice : cap?.engine !== "mock-say" ? cap?.voice : undefined;
const bad = [];
// The version for Reels and TikTok: the finished picture, with the voice over the pipeline's own generated music.
const otherFile = (s) => path.join(out, `${s.id}.reels-tiktok.mp4`);
function elsewhere(s, file) {
  const dir = folder(s), cf = path.join(dir, "music", "CREDITS.txt"), to = otherFile(s);
  if (!(has(cf) && /youtube audio library/i.test(fs.readFileSync(cf, "utf8")))) { fs.rmSync(to, { force: true }); return; }
  const tl = J(path.join(ROOT, "remotion", "public", path.basename(dir), "timeline.json")), wav = path.join(dir, "cache", "elsewhere.wav"), tmp = to.replace(/\.mp4$/, ".tmp.mp4");
  fs.mkdirSync(path.dirname(wav), { recursive: true });
  mixAudio(dir, tl.durationInFrames / tl.fps, wav, "docu_drone");
  execFileSync("ffmpeg", ["-v", "error", "-y", "-i", file, "-i", wav, "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", process.platform === "darwin" ? "aac_at" : "aac", "-b:a", "320k", "-shortest", "-movflags", "+faststart", tmp]);
  fs.renameSync(tmp, to); fs.rmSync(wav, { force: true });
  const wrong = checkRender(dir, to).filter((c) => c.level !== "ok");
  console.log(`  ${rel(to)}: ${wrong.length ? wrong.map((c) => `${c.name}: ${c.detail}`).join("; ") : "for Reels and TikTok, all checks passed"}`);
  if (wrong.some((c) => c.level === "fail")) bad.push(s.id);
}
for (const s of todo) {
  const dir = folder(s), state = recorded(s), want = args.voice ? "real" : args.mock ? "mock" : null;
  console.log(`\n${s.id}: ${s.title}`);
  // A real recording of these very words is never replaced by the test voice.
  if (want && want !== state && state !== "real") {
    const set = cap?.settings && want === "real" ? ["--stability", cap.settings.stability, "--similarity", cap.settings.similarity_boost, "--style", cap.settings.style, "--speed", cap.settings.speed].map(String) : [];
    if (!(want === "mock" ? testVoice(s) : node("voice/run.mjs", "--project", dir, ...PAUSES, ...(voiceId ? ["--voice", voiceId] : []), ...set))) { bad.push(s.id); continue; }
  } else if (!state) { console.error("  no recording of these words yet: --mock (free test voice) or --voice (paid; --list shows the cost)"); bad.push(s.id); continue; }
  const file = args.draft ? path.join(ROOT, "out", "preview", slug, `${s.id}.draft.mp4`) : path.join(out, `${s.id}.mp4`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!node("assemble/remotion.mjs", "--project", dir, "--chapter-cards", "none", "--transition", "5", "--out", file, ...(args.draft ? ["--draft"] : []), ...(args["no-3d"] ? ["--no-3d"] : []))) { bad.push(s.id); continue; }
  if (!args.draft) { elsewhere(s, file); nameForUpload(film, s.id); }
}
if (bad.length) { console.error(`\nNot finished: ${bad.join(", ")}`); process.exitCode = 1; }
if (args.draft) process.exit();
// A thumbnail that cannot be made is said, and is no reason to call the video unfinished.
{ const have = todo.filter((s) => s.thumbnail && !bad.includes(s.id)); if (have.length) { console.log(`\nThumbnails: ${have.map((s) => s.id).join(", ")}`); await thumbnails(have); } }

// ---------------------------------------------------------------- the review page
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])), v = Date.now();
const done = shorts.filter((s) => has(path.join(out, `${s.id}.mp4`)));
const card = (s) => {
  const f = path.join(out, `${s.id}.mp4`), d = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]), state = recorded(s), text = postOf(film, s);
  fs.writeFileSync(path.join(out, `${s.id}.txt`), `${s.title}\n\n${text}\n`);
  const notes = [...problems.filter((p) => p.id === s.id), ...(state === "mock" ? [{ level: "fail", name: "Voice", detail: "free test voice: record the real one before uploading" }] : state ? [] : [{ level: "fail", name: "Voice", detail: "the script changed after this was recorded: render again" }]),
    ...(d > LENGTH.limit ? [{ level: "fail", name: "Length", detail: `${d.toFixed(0)} s, over YouTube's 180 s for a Short` }] : d < methodOf(s).length.min || d > methodOf(s).length.max ? [{ level: "warn", name: "Length", detail: `${d.toFixed(0)} s; aim for ${methodOf(s).length.min} to ${methodOf(s).length.max}` }] : [])];
  return `<section data-s="${s.id}"><video src="${s.id}.mp4?${v}" controls preload="metadata" playsinline></video><div><h2>${esc(s.id)} <span class="dim">${d.toFixed(0)} s</span></h2><p class="dim">${esc(s.why ?? "")}</p>
${has(path.join(out, `${s.id}.thumbnail.jpg`)) ? `<p><a href="${s.id}.thumbnail.jpg" download><img src="${s.id}.thumbnail.jpg?${v}" alt="Thumbnail" style="width:120px;border-radius:8px;display:block"></a></p>` : ""}${has(otherFile(s)) ? `<p>YouTube: <a href="${s.id}.mp4">${s.id}.mp4</a> · Reels and TikTok: <a href="${s.id}.reels-tiktok.mp4">${s.id}.reels-tiktok.mp4</a></p>` : ""}<p class="dim">Under its title, for the upload: ${esc(s.id)}/${esc(nameNow(film, s.id))}</p><h3>Title <button data-c="t${s.id}">Copy</button></h3><div class="box" id="t${s.id}">${esc(s.title)}</div><h3>Caption <button data-c="c${s.id}">Copy</button></h3><div class="box"><pre id="c${s.id}">${esc(text)}</pre></div>
<h3>Checks</h3><ul>${notes.length ? notes.map((p) => `<li class="${p.level}">${esc(p.name)}: ${esc(p.detail)}</li>`).join("") : '<li class="ok">Ready to upload.</li>'}</ul></div></section>`;
};
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(slug)} · Shorts</title><style>
:root{--bg:#f6f5f2;--card:#fff;--ink:#1d1b18;--dim:#6f6962;--line:#e0dcd4;--warn:#9a5b00;--fail:#b3261e;--ok:#2f7d4f}@media(prefers-color-scheme:dark){:root{--bg:#161514;--card:#201f1d;--ink:#ece9e4;--dim:#a39d95;--line:#37342f;--warn:#f0b75a;--fail:#f2948c;--ok:#7fd39e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:980px;margin:0 auto;padding:28px 22px 70px}h1{font-size:22px;margin:0}h2{font-size:18px;margin:0}h3{font-size:14px;margin:18px 0 6px}p{margin:6px 0}.dim{color:var(--dim);font-weight:400}
section{display:grid;grid-template-columns:270px 1fr;gap:26px;padding:26px 0;border-top:1px solid var(--line);margin-top:22px}section>div{min-width:0}@media(max-width:700px){section{grid-template-columns:1fr}}video{width:270px;aspect-ratio:9/16;border-radius:14px;background:#000}
.box{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;margin:0}button{font:600 12px sans-serif;border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:7px;padding:4px 10px;cursor:pointer;margin-left:6px}li.warn{color:var(--warn)}li.fail{color:var(--fail)}li.ok{color:var(--ok)}ol,ul{padding-left:20px;margin:6px 0}.locked{color:var(--fail);font-weight:600}
</style></head><body><main><h1>${esc(slug)}: Shorts</h1><p class="dim">Same picture and voice everywhere. Where there are two files, the music differs: YouTube Audio Library tracks stay on YouTube.</p>${done.map(card).join("")}
<h2 style="margin-top:34px">Uploading</h2><ol><li>Upload the film first, then one Short every day or two.</li><li>On YouTube, set <b>Related video</b> to the film: links in a Short's description and comments cannot be clicked.</li><li>Add the thumbnail where the upload offers one; not every account has it for Shorts. Otherwise pick a cover frame from the first seconds.</li><li>Answer "AI use" yourself on each platform: the voice is synthetic and the 3D scenes are labelled reconstructions.</li></ol>
</main><script src="../lock.js"></script>${PAGE_LOCK}<script>document.querySelectorAll("section[data-s]").forEach(x=>locked(x.lastElementChild,x.dataset.s));document.querySelectorAll("button[data-c]").forEach(b=>b.onclick=async()=>{const t=document.getElementById(b.dataset.c).innerText;try{await navigator.clipboard.writeText(t)}catch{const a=document.createElement("textarea");a.value=t;document.body.append(a);a.select();document.execCommand("copy");a.remove()}b.textContent="Copied";setTimeout(()=>b.textContent="Copy",1500)})</script></body></html>`);
saveLock(film);
console.log(`\n${rel(path.join(out, "index.html"))}: ${done.length} of ${shorts.length} Shorts`);
if (args.open) spawnSync("open", [path.join(out, "index.html")]);
