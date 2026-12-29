#!/usr/bin/env node
// Everything a YouTube upload needs besides the film: three thumbnails and titles to test against each other, a
// description with chapters, sources and credits, tags, and subtitles that match the film.
//
//   node tools/package.mjs --project projects/<p> [--open] [--only A]     (free: nothing is sent anywhere)
//
// The words come from projects/<p>/upload.json, written by the script agent (its "package" stage) and free to edit by
// hand; run this again after an edit. Pictures come from the film itself. Writes out/package/<p>/:
//   index.html        the review page: thumbnails at the sizes people see them, copy buttons, checks, upload steps
//   thumbnail-A.jpg   ... B, C (1920x1080)     description.txt     titles.txt     subtitles.srt
//   sources.txt       every source and credit in full (the description holds what fits in YouTube's 5,000 characters)
// Nothing is uploaded; that is yours to do in YouTube Studio.
import fs from "node:fs";
import path from "node:path";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import { buildPlan, chapterStamps, imageSize } from "./assemble/plan.mjs";
import { startRun } from "./lib/runlog.mjs";
import { ROOT } from "./lib/checks.mjs";
import { PAGE_LOCK, filmOf, saveLock } from "./lib/editor.mjs";
import { mustCredit } from "./lib/film.mjs";
import { sidesOf, thumbColor } from "./lib/sides.mjs";
import { checkWords, LIMITS } from "./lib/package.mjs";
import { drawMap, fitPins, readOutline, standAt } from "./lib/thumbmap.mjs";
import { checkSearch, searchOf } from "./lib/search.mjs";
import { nameForUpload } from "./lib/upload-file.mjs";
import { onStreets } from "./maps/city.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
if (!opt("--project")) { console.error("usage: package.mjs --project projects/<p> [--only A] [--open]"); process.exit(1); }
const project = path.resolve(opt("--project")), slug = path.basename(project), only = opt("--only");
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), P = (...a) => path.join(project, ...a), has = (f) => fs.existsSync(f);
const pub = path.join(ROOT, "remotion", "public", slug), out = path.join(ROOT, "out", "package", slug);
if (!has(P("upload.json"))) { console.error(`No ${path.relative(ROOT, P("upload.json"))} yet. The script agent writes it: run.mjs ... --out ${path.relative(ROOT, project)} --from package (paid, a few cents)`); process.exit(1); }
if (!has(path.join(pub, "timeline.json"))) { console.error(`No cut yet: node tools/assemble/plan.mjs --project ${path.relative(ROOT, project)} --remotion`); process.exit(1); }
const pack = J(P("upload.json")), tl = J(path.join(pub, "timeline.json")), assets = J(P("assets", "assets.json"));
const log = startRun(project, "render", { tool: "package" });
fs.mkdirSync(out, { recursive: true });
const clip = Object.fromEntries(tl.clips.map((c) => [c.id, c]));
const problems = checkWords(pack);

// ---------------------------------------------------------------- thumbnails
const sides = sidesOf(project);
const work = path.join(pub, "package"); fs.mkdirSync(work, { recursive: true });
function cutout(id) {
  const photo = assets[id]?.images?.[0] && P("assets", assets[id].images[0]);
  if (!photo || !has(photo)) return null;
  const bin = path.join(ROOT, "tools/assets/cutout"), swift = `${bin}.swift`, name = `${id}.cut.png`;
  if (!has(bin) || fs.statSync(bin).mtimeMs < fs.statSync(swift).mtimeMs) execFileSync("swiftc", ["-O", swift, "-o", bin], { stdio: "inherit" });
  return spawnSync(bin, [photo, path.join(work, name)], { stdio: ["ignore", "ignore", "pipe"] }).status === 0 ? `package/${name}` : null;
}
// A clean picture of a scene: a frame of its Blender clip (no stamp, no captions), or its photo.
function still(id, at = 0.6) {
  const c = clip[id], name = `${id}.still.jpg`;
  if (c?.scene3d?.clip) {
    const f = path.join(pub, c.scene3d.clip), d = +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", (d * at).toFixed(2), "-i", f, "-frames:v", "1", "-q:v", "2", path.join(work, name)]); return `package/${name}`;
  }
  return c?.images?.[0]?.file ?? null;
}
// What the design needs, from the plan's scene ids. A missing picture falls back to a plain ground and is reported.
function design(t) {
  const miss = (what) => problems.push({ level: "warn", name: `Thumbnail ${t.id}`, detail: what });
  const th = { layout: t.layout, lines: t.lines, accent: t.accent ?? t.lines.length - 1, side: t.side ?? "left", color: thumbColor(t.color, [clip[t.ground], clip[t.person], clip[t.page]].filter(Boolean).flatMap((c) => [...(t.ground === c.id ? (c.map?.fills ?? []).flatMap((f) => f.countries ?? []) : []), ...(t.person === c.id ? c.text ?? [] : [])]), sides), focusY: t.focus_y, map: null };
  if (t.ground) {
    if (clip[t.ground]?.map) th.map = clip[t.ground];
    else { th.image = still(t.ground, t.at); if (!th.image) miss(`${t.ground} has no picture for the background`); }
  }
  if (t.layout === "person") { th.cutout = cutout(t.person); if (!th.cutout) miss(`could not lift a person out of ${t.person}'s photo`); }
  if (t.layout === "person" && t.pins?.length && th.cutout) {
    const map = clip[t.ground]?.map, places = t.pins.map((n) => map?.places?.find((p) => p.name === n)).filter(Boolean);
    if (places.length < t.pins.length) miss(map ? `${t.ground} has no place called ${t.pins.filter((n) => !places.some((p) => p.name === n)).join(", ")}` : `${t.ground || "its ground"} is not a map, so nothing can be circled on it`);
    if (places.length) {
      const file = path.join(work, th.cutout.slice(8)), stand = standAt(readOutline(file, imageSize(file)), th.side), view = fitPins(places, stand.free, th.side, map.span), name = `${t.id}.map.png`;
      if (!view.apart) miss(`the circles overlap: ${places.map((p) => p.name).join(", ")} lie too close together, circle fewer`);
      drawMap(view, path.join(work, name)); Object.assign(th, stand, { map: null, image: `package/${name}`, pins: view.pins, ring: view.ring });
    }
  }
  if (t.layout === "document") {
    const c = clip[t.page], im = c?.images?.[0];
    // The film marks a page in the order it is read out; a thumbnail has one point to make: "mark" says which of them (0 is the first).
    if (im) Object.assign(th, { page: im.file, pageSize: im.size ?? imageSize(path.join(pub, im.file)), boxes: (t.mark != null && c.highlights?.[t.mark] ? [c.highlights[t.mark]] : c.highlights ?? []).map((b) => b.slice(0, 4)) }); else miss(`${t.page} has no page`);
  }
  return th;
}
const sh = promisify(execFile);
// Three of these run at once, and now and then one waits for its browser forever: a minute is plenty, then once more.
async function draw(args) {
  const go = () => sh("node", [path.join(ROOT, "remotion/node_modules/@remotion/cli/remotion-cli.js"), ...args], { cwd: path.join(ROOT, "remotion"), maxBuffer: 1 << 26, timeout: 60000, killSignal: "SIGKILL" });
  try { await go(); } catch (e) { if (!e.killed) throw e; console.warn("  a thumbnail got stuck; trying it once more"); await go(); }
}
const todo = pack.thumbnails.filter((t) => !only || t.id === only);
console.log(`Thumbnails: ${todo.map((t) => t.id).join(", ")}`);
await Promise.all(todo.map(async (t) => {
  const t0 = Date.now(), file = path.join(out, `thumbnail-${t.id}.jpg`), props = path.join(work, `${t.id}.json`);
  fs.writeFileSync(props, JSON.stringify({ project: slug, thumb: design(t) }));
  await draw(["still", "src/thumbnail.tsx", "Thumbnail", file, `--props=${props}`, "--image-format=jpeg", "--jpeg-quality=92", "--log=error"]);
  log.step(`thumbnail-${t.id}`, { ms: Date.now() - t0, out: undefined, data: { layout: t.layout, file: path.relative(ROOT, file) } });
}));
fs.rmSync(work, { recursive: true, force: true });

// ---------------------------------------------------------------- chapters and subtitles, on the film's clock
const cards = tl.clips.filter((c) => c.visual === "chapter_card").length, mode = tl.chapterCards ?? (!cards ? "none" : cards < tl.chapters.length ? "skip-first" : "all");
const warn = console.warn; console.warn = () => {}; // the plan's own warnings belong to the plan step
const { cap } = buildPlan(project, { chapterCards: mode }); console.warn = warn;
const lineStart = Object.fromEntries(J(P("lines.json")).map((l, i) => [l.id, cap.lines[i].start]));
// YouTube shows chapters only from three stamps up, 10 seconds apart or more; a film with fewer gets extra stops.
let stops = tl.chapters.map((c) => ({ title: c.title, start: c.start }));
if (stops.length < 3) stops = [...stops, ...(pack.extra_chapters ?? []).filter((x) => lineStart[x.line_id] != null).map((x) => ({ title: x.title, start: lineStart[x.line_id] }))].sort((a, b) => a.start - b.start);
stops = stops.filter((s, i) => i === 0 || s.start - stops[i - 1].start >= 10);
if (stops.length < 3) problems.push({ level: "warn", name: "Chapters", detail: `only ${stops.length}: YouTube shows chapters from 3 up. Add "extra_chapters" to upload.json` });
const stamps = chapterStamps(stops).trim();
const srt = (s) => { const ms = Math.round(s * 1000), p = (n, l = 2) => String(n).padStart(l, "0"); return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`; };
fs.writeFileSync(path.join(out, "subtitles.srt"), tl.captions.map((c, i) => `${i + 1}\n${srt(c.start)} --> ${srt(Math.min(c.end, tl.captions[i + 1]?.start ?? c.end))}\n${c.text}\n`).join("\n"));

// ---------------------------------------------------------------- the description
const clean = (s) => String(s ?? "").replace(/&amp;/g, "&").replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
const cut = (s, n) => (s.length <= n ? s : `${s.slice(0, n).replace(/[\s,;:.(\[]+\S*$/, "")}…`);
const facts = J(P("facts.json")), factById = Object.fromEntries(facts.facts.map((f) => [f.id, f]));
const citedIds = new Set(J(P("lines.json")).flatMap((l) => l.fact_ids).flatMap((id) => factById[id]?.source_ids ?? []));
const cited = facts.sources.filter((s) => citedIds.has(s.id) && s.kind !== "other");
// One page is one line, however many times the fact sheet lists it.
const sources = cited.filter((s, i) => !s.url || cited.findIndex((o) => o.url === s.url) === i);
// Credits only for pictures the film shows: the files in its timeline, matched to CREDITS.md. A line that names its file
// (C1-S2.own1.jpg) goes with that file; the others go with what was downloaded for the scene. A file no line names keeps
// every line of its scene: a credit too many, never one too few.
const shown = [...new Set(JSON.stringify(tl.clips).match(/C\d+-S\d+[a-z]?\.(?:jpg|png|webp|gif|post|footage|own\d)[\w.]*/g) ?? [])];
const creditLines = has(P("assets", "CREDITS.md")) ? fs.readFileSync(P("assets", "CREDITS.md"), "utf8").split("\n") : [];
const fileOf = (l) => l.match(/\(([\w-]+\.own\d+\.\w+)\)\s*$/)?.[1], named = new Set(creditLines.map(fileOf).filter(Boolean));
const isShown = (id, file) => shown.some((f) => f.startsWith(`${id}.`) && (/\.own\d/.test(f) ? f === file || !named.has(f) : !file));
const credits = creditLines.length ? creditLines.flatMap((l) => {
  const m = l.match(/^- ([\w-]+): (.*)$/); if (!m || !isShown(m[1], fileOf(l))) return [];
  // A picture added by hand ends with its file's name, and may have no address.
  const line = m[2].replace(/\s*\([\w-]+\.own\d+\.\w+\)\s*$/, ""), own = line !== m[2], url = line.match(/https?:\/\/\S+$/)?.[0] ?? ""; return url || own ? [{ own, what: clean(line.replace(url, "").replace(/\.(jpe?g|png|tiff?)\b/i, "")).replace(/[.\s]+$/, "").replace(/^post by/, "Post by"), url }] : [];
}) : [];
const unique = [...new Map(credits.map((c) => [c.url || c.what, c])).values()];
const music = has(P("music", "CREDITS.txt")) ? fs.readFileSync(P("music", "CREDITS.txt"), "utf8").split("\n").map(clean).filter(Boolean) : [];
const maps = [tl.clips.some((c) => c.map) && "Maps: Natural Earth (today's borders)", tl.clips.some((c) => c.map?.terrain) && "Elevation: Mapzen / AWS Terrain Tiles (SRTM, GMTED, ETOPO1)",
  tl.clips.some(onStreets) && "City buildings: © OpenStreetMap contributors (ODbL)"].filter(Boolean);
const made = [tl.clips.some((c) => c.scene3d || c.city) && "The 3D scenes are illustrative reconstructions.", has(P("audio", "captions.json")) && J(P("audio", "captions.json")).engine === "elevenlabs" && "Narrated with an AI voice."].filter(Boolean);
// As full as fits. Step by step: shorter titles; public-domain pictures as one line naming the collections (they need no
// credit; a licence that does, like CC BY, is always spelled out); then the most used sources, with the whole list in
// sources.txt for the first comment.
const needsCredit = (c) => mustCredit(c.what); // the same rule as on screen
const house = (u) => ({ "commons.wikimedia.org": "Wikimedia Commons", "en.wikisource.org": "Wikisource", "archive.org": "Internet Archive", "www.loc.gov": "Library of Congress" }[new URL(u).host] ?? new URL(u).host.replace(/^www\./, ""));
const uses = (s) => { const same = facts.sources.filter((o) => o === s || (s.url && o.url === s.url)).map((o) => o.id); return facts.facts.filter((f) => f.source_ids.some((id) => same.includes(id))).length; };
const block = (head, lines) => (lines.length ? `\n${head}\n${lines.join("\n")}\n` : "");
// A long publisher loses its bracketed details (author, volume) rather than being cut off inside them.
const by = (p) => cut(p.length > 50 ? p.replace(/\s*\([^)]*\)\s*$/, "") : p, 50);
const source = (s, n, publisher = true) => `${cut(clean(s.title), n)}${publisher ? `, ${by(clean(s.publisher))}` : ""}: ${s.url}`;
const picture = (c, n) => cut(c.what, n) + (c.url ? `: ${c.url}` : "");
function describe({ n, pictures, keep = sources.length, publisher = true }) {
  const must = unique.filter(needsCredit), rest = unique.filter((c) => !needsCredit(c));
  const best = [...sources].sort((a, b) => uses(b) - uses(a)).slice(0, keep), listed = sources.filter((s) => best.includes(s));
  return [clean(pack.description.hook), "", pack.description.body.map(clean).join("\n\n"), block("CHAPTERS", stamps.split("\n")),
    block("SOURCES", [...listed.map((s) => source(s, n, publisher)), ...(keep < sources.length ? [`The other ${sources.length - keep} are in the first comment.`] : [])]),
    block("PICTURES", pictures ? unique.map((c) => picture(c, n)) : [...must.map((c) => picture(c, 200)), ...(rest.length ? [`Photos, film and pages in the public domain or free of known restrictions, from ${[...new Set(rest.filter((c) => c.url).map((c) => house(c.url)))].join(", ")}.`] : [])]),
    block("MAPS AND MUSIC", [...maps, ...music]), made.length ? `\n${made.join(" ")}` : "", `\n${pack.hashtags.join(" ")}`].join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}
const steps = [{ n: 200, pictures: true }, { n: 100, pictures: true }, { n: 100, pictures: false }, { n: 60, pictures: false }, ...[200, 100, 80, 65, 50].map((n) => ({ n, pictures: false, publisher: false }))];
for (let keep = sources.length - 1; keep >= 5; keep--) steps.push({ n: 60, pictures: false, keep });
const fit = steps.find((x) => describe(x).length <= LIMITS.description) ?? steps.at(-1), description = describe(fit);
if (description.length > LIMITS.description) problems.push({ level: "fail", name: "Description", detail: `${description.length} characters, over ${LIMITS.description}: shorten its body in upload.json` });
fs.writeFileSync(path.join(out, "description.txt"), description);
// Everything, in full, whatever the description had room for.
const full = `SOURCES\n${sources.map((s) => source(s, 400)).join("\n")}\n\nPICTURES AND FILM\n${unique.map((c) => picture(c, 400)).join("\n")}\n\nMAPS AND MUSIC\n${[...maps, ...music].join("\n")}\n`;
fs.writeFileSync(path.join(out, "sources.txt"), full);
if (fit.keep) problems.push({ level: "warn", name: "Description", detail: `has room for ${fit.keep} of ${sources.length} sources and says the rest are in the first comment: post sources.txt there` });
fs.writeFileSync(path.join(out, "titles.txt"), pack.titles.map((t) => t.text).join("\n") + "\n");

// ---------------------------------------------------------------- checks
const film = filmOf(project);
if (!film) problems.push({ level: "warn", name: "Film", detail: "not rendered yet" });
else if (fs.statSync(film).mtimeMs < fs.statSync(path.join(pub, "timeline.json")).mtimeMs) problems.push({ level: "warn", name: "Film", detail: `${path.basename(film)} is older than the cut these chapters and subtitles belong to: render again` });
for (const t of pack.thumbnails) { const f = path.join(out, `thumbnail-${t.id}.jpg`); if (!has(f)) problems.push({ level: "fail", name: `Thumbnail ${t.id}`, detail: "not made" }); }
const bad = problems.filter((p) => p.level === "fail");
log.checks([...problems.map((p) => ({ name: p.name, ok: p.level !== "fail", level: p.level, detail: p.detail })), ...(problems.length ? [] : [{ name: "Package complete", ok: true, level: "ok", detail: "" }])]);

// Said here and on the page only: the Studio works it out by itself, from the phrase and the words as they are at that moment.
const search = searchOf(project); problems.push(...checkSearch(pack, search?.phrase));
const file = film && nameForUpload(project);

// ---------------------------------------------------------------- the review page
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const len = `${Math.floor(tl.durationInFrames / tl.fps / 60)}:${String(Math.floor(tl.durationInFrames / tl.fps) % 60).padStart(2, "0")}`, v = Date.now();
const card = (t, i, w) => `<figure style="width:${w}px"><div class="th"><img src="thumbnail-${t.id}.jpg?${v}" style="width:${w}px"><span>${len}</span></div>${w > 200 ? `<figcaption>${esc(pack.titles[i % pack.titles.length].text)}</figcaption>` : ""}</figure>`;
fs.writeFileSync(path.join(out, "index.html"), `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(slug)} · upload package</title><style>
:root{--bg:#f6f5f2;--card:#fff;--ink:#1d1b18;--dim:#6f6962;--line:#e0dcd4;--warn:#9a5b00;--fail:#b3261e;--ok:#2f7d4f}@media(prefers-color-scheme:dark){:root{--bg:#161514;--card:#201f1d;--ink:#ece9e4;--dim:#a39d95;--line:#37342f;--warn:#f0b75a;--fail:#f2948c;--ok:#7fd39e}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.5 -apple-system,BlinkMacSystemFont,sans-serif}main{max-width:1180px;margin:0 auto;padding:28px 22px 70px}h1{font-size:22px;margin:0}h2{font-size:17px;margin:36px 0 10px}p{margin:6px 0}.dim{color:var(--dim)}
.row{display:flex;gap:18px;flex-wrap:wrap;align-items:flex-start}figure{margin:0}.th{position:relative;line-height:0}.th img{border-radius:10px;display:block;max-width:100%}.th span{position:absolute;right:6px;bottom:6px;background:#000c;color:#fff;font:600 12px/1 sans-serif;padding:4px 5px;border-radius:4px}figcaption{margin-top:8px;font-weight:600;line-height:1.35}
.box{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:12px 14px}.t{display:flex;justify-content:space-between;gap:14px;align-items:center;padding:9px 0;border-top:1px solid var(--line)}.t:first-child{border-top:0}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:13px/1.5 ui-monospace,Menlo,monospace;margin:0;max-height:440px;overflow:auto}
button{font:600 13px sans-serif;border:1px solid var(--line);background:var(--bg);color:var(--ink);border-radius:7px;padding:6px 12px;cursor:pointer;white-space:nowrap}li.warn{color:var(--warn)}li.fail{color:var(--fail)}li.ok{color:var(--ok)}ol,ul{padding-left:20px;margin:6px 0}.locked{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 18px;color:var(--fail);font-weight:600}
</style></head><body><main><h1>${esc(slug)}: upload package</h1><p class="dim">${film ? esc(path.basename(film)) : "no film yet"}, ${len}. Files are beside this page in out/package/${esc(slug)}/.</p>
<h2>Thumbnails</h2><div class="row">${pack.thumbnails.map((t, i) => `<div>${card(t, i, 360)}<p class="dim" style="max-width:360px"><b>${esc(t.id)}</b> ${esc(t.why ?? "")}</p></div>`).join("")}</div>
<p class="dim" style="margin-top:14px">As small as they get, in a phone's sidebar and in search:</p><div class="row">${pack.thumbnails.map((t, i) => card(t, i, 168)).join("")}</div>
<h2>Titles</h2>${search ? `<p class="dim">Main search phrase: <b>${esc(search.phrase)}</b>${search.why ? `. ${esc(search.why)}` : ""}</p>` : ""}<div class="box">${pack.titles.map((t, i) => `<div class="t"><div><b id="t${i}">${esc(t.text)}</b> <span class="dim">${t.text.length} characters</span><br><span class="dim">${esc(t.why)}</span></div><button data-c="t${i}">Copy</button></div>`).join("")}</div>
<h2>Description <button data-c="d">Copy</button></h2><div class="box"><pre id="d">${esc(description)}</pre></div><p class="dim">${description.length} of ${LIMITS.description} characters. The first two lines show before "more".</p>
<h2>Tags <button data-c="g">Copy</button></h2><div class="box" id="g">${esc(pack.tags.join(", "))}</div>${pack.pinned_comment ? `<h2>Pinned comment <button data-c="c">Copy</button></h2><div class="box" id="c">${esc(pack.pinned_comment)}</div>` : ""}
<h2>Checks</h2><ul>${problems.length ? problems.map((p) => `<li class="${p.level}">${esc(p.name)}: ${esc(p.detail)}</li>`).join("") : '<li class="ok">Everything fits YouTube\'s limits.</li>'}</ul>
<h2>Uploading</h2><ol><li>Upload ${file ? `<b>${esc(path.relative(out, file))}</b>` : "the film"} in YouTube Studio and paste a title, the description and the tags.</li><li>Use "A/B testing" on the title and thumbnail to add all three; YouTube keeps the one with the most watch time.</li><li>Add <b>subtitles.srt</b> as English subtitles, with timing.</li><li>Answer "AI use" yourself. YouTube asks for it when something realistic is altered or made up; the 3D scenes here are stylised, the description says that they are illustrations, and the voice is synthetic.</li><li>Open the video once it is public and check the chapters show.</li></ol>
</main><script src="lock.js"></script>${PAGE_LOCK}<script>locked(document.querySelector("main"),"film");document.querySelectorAll("button[data-c]").forEach(b=>b.onclick=async()=>{const t=document.getElementById(b.dataset.c).innerText;try{await navigator.clipboard.writeText(t)}catch{const a=document.createElement("textarea");a.value=t;document.body.append(a);a.select();document.execCommand("copy");a.remove()}b.textContent="Copied";setTimeout(()=>b.textContent="Copy",1500)})</script></body></html>`);
saveLock(project);
console.log(`${path.relative(ROOT, path.join(out, "index.html"))}: ${pack.thumbnails.length} thumbnails, ${pack.titles.length} titles, description ${description.length} of ${LIMITS.description} characters, ${stops.length} chapters, ${tl.captions.length} subtitles`);
for (const p of problems) console.log(`  ${p.level}: ${p.name}: ${p.detail}`);
if (argv.includes("--open")) spawnSync("open", [path.join(out, "index.html")]);
if (bad.length) process.exitCode = 1;
