#!/usr/bin/env node
// Real archive film for footage scenes: public-domain or openly licensed moving images from the Internet Archive
// (Prelinger Archives, newsreels) and Wikimedia Commons, for a person to approve before anything is downloaded.
//
//   search:   node tools/assets/footage.mjs --project projects/<p>
//             -> assets/footage.json (candidates per scene, the pick, sizes and licences)
//   download: node tools/assets/footage.mjs --project projects/<p> --download [--only C2-S28]
//             -> assets/footage/<scene>.src.mp4 (the picked film), a contact sheet to check, and the cut clip
//                assets/footage/<scene>.mp4; assets.json gets { video, credit }, CREDITS.md a line
//
// Which scenes: visual "archive_footage", or any scene with a "footage_query" (words to search) and optionally
// "footage_years": [from, to]. A film reel is long, so the clip is cut from the busiest stretch that has no cut
// in it, after skipping titles and leader; to choose the moment yourself, set "segment": [start, seconds] on
// the scene's entry in footage.json and run --download again. Change a pick with "pick" (index, or null).
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startRun } from "../lib/runlog.mjs";
import { MAX_FILM_MB as MAX_MB, filmWaiting, requireDownloads } from "../lib/approvals.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const UA = "video-pipeline-footage-search/1.0 (archive research for documentary editing)";
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const project = path.resolve(opt("--project") ?? "");
if (!opt("--project")) { console.error("usage: footage.mjs --project projects/<p> [--download [--only <scene>]]"); process.exit(1); }
const log = startRun(project, "assets", { tool: args.includes("--download") ? "footage-download" : "footage" });
const dir = path.join(project, "assets");
const outDir = path.join(dir, "footage");
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const save = (f, d) => fs.writeFileSync(f, typeof d === "string" ? d : JSON.stringify(d, null, 1));
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const CLIP_SECONDS = 20; // longer than any scene, so the shot never runs out

async function get(url, { json = true, timeout = 30000 } = {}) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(timeout) });
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (!r.ok) return null;
      return json ? await r.json() : Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (attempt === 3) { console.warn(`  ${new URL(url).host}: ${e.message}`); return null; }
      await sleep(2000 * attempt);
    }
  }
}

// ---------------------------------------------------------------- licences
// Rank 0: public domain or CC0; 1: CC BY or BY-SA (credit needed; BY-SA has share-alike terms); 9: unusable.
function licenceOf(item) {
  const url = (item.licenseurl ?? "").toLowerCase(), rights = String(item.rights ?? "").toLowerCase();
  if (/publicdomain|\/zero\//.test(url) || /public domain/.test(rights)) return { licence: "Public domain", rank: 0 };
  if (/licenses\/by\/|licenses\/by-sa\//.test(url)) return { licence: url.includes("by-sa") ? "CC BY-SA" : "CC BY", rank: 1 };
  if (/licenses\/by-nc|licenses\/by-nd/.test(url)) return { licence: "CC non-commercial/no-derivatives", rank: 9 };
  const cols = [].concat(item.collection ?? []);
  // Prelinger Archives films are offered for free reuse (the collection's own terms); say so, don't overclaim.
  if (cols.includes("prelinger")) return { licence: "Prelinger Archives (free reuse; check the item page)", rank: 0.5 };
  return { licence: "Licence not stated", rank: 9 };
}

// ---------------------------------------------------------------- relevance
const STOP = new Set(["the", "and", "of", "in", "a", "on", "at", "to", "film", "footage", "video", "newsreel"]);
const words = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
function score(query, c, years) {
  const q = words(query), t = new Set(words(`${c.title} ${c.description ?? ""}`));
  let s = q.filter((w) => t.has(w)).length / Math.max(1, q.length);
  if (years && c.year) s += c.year >= years[0] && c.year <= years[1] ? 0.5 : -0.5;
  return s - c.rank * 0.2;
}

// ---------------------------------------------------------------- sources
// Two searches: every query word, then only the first two (the subject), each tried with an explicit open
// licence or a public-domain collection first; merged, unique.
async function internetArchive(query, years) {
  const w = words(query), yr = years ? ` AND year:[${years[0]} TO ${years[1]}]` : "";
  const open = " AND (licenseurl:*publicdomain* OR licenseurl:*zero* OR collection:prelinger OR collection:universal_newsreels OR collection:usgovfilms)";
  const docs = new Map();
  for (const q of [`(${w.join(" ")}) AND mediatype:movies${yr}${open}`, `(${w.slice(0, 2).join(" ")}) AND mediatype:movies${yr}${open}`, `(${w.join(" ")}) AND mediatype:movies${yr}`]) {
    const s = await get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=year&fl[]=licenseurl&fl[]=rights&fl[]=collection&fl[]=description&rows=12&sort[]=downloads+desc&output=json`);
    for (const d of s?.response?.docs ?? []) if (!docs.has(d.identifier)) docs.set(d.identifier, d);
    await sleep(400);
  }
  const out = [];
  for (const d of docs.values()) {
    const lic = licenceOf(d);
    if (lic.rank >= 9) continue;
    const m = await get(`https://archive.org/metadata/${d.identifier}`);
    await sleep(400);
    // The smallest decent MP4 derivative (h.264), not the multi-gigabyte original.
    const mp4s = (m?.files ?? []).filter((f) => /\.mp4$/i.test(f.name) && f.size).map((f) => ({ ...f, size: +f.size, h: +(f.height ?? 0), len: +(f.length ?? 0) }));
    if (!mp4s.length) continue;
    const pick = mp4s.filter((f) => f.h >= 360).sort((a, b) => a.size - b.size)[0] ?? mp4s.sort((a, b) => b.size - a.size)[0];
    const len = pick.len || +(m.files.find((f) => +f.length)?.length ?? 0);
    // Sound and colour say when a film can have been made: a "1912" film with sound is dated wrongly.
    const year = +d.year || null, sound = /^(sd|sound|yes)$/i.test(String(m.metadata?.sound ?? "")), colour = /^(c|colou?r)$/i.test(String(m.metadata?.color ?? ""));
    const warn = year && ((year < 1927 && sound) || (year < 1935 && colour)) ? `dated ${year} but has ${sound ? "sound" : "colour"}: the date is probably wrong` : "";
    out.push({ source: "Internet Archive", id: d.identifier, title: d.title, year, description: String(d.description ?? "").replace(/<[^>]+>/g, "").slice(0, 300),
      licence: lic.licence, rank: lic.rank + (warn ? 1 : 0), ...(warn ? { warning: warn } : {}), page: `https://archive.org/details/${d.identifier}`,
      url: `https://archive.org/download/${d.identifier}/${encodeURIComponent(pick.name)}`, mb: +(pick.size / 1048576).toFixed(1), seconds: Math.round(len) || null, height: pick.h || null });
  }
  return out;
}

async function commonsVideo(query) {
  const u = "https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=10"
    + `&gsrsearch=${encodeURIComponent(`${words(query).join(" ")} filetype:video`)}&prop=imageinfo&iiprop=url|size|mime|extmetadata`;
  const r = await get(u);
  const out = [];
  for (const p of Object.values(r?.query?.pages ?? {})) {
    const ii = p.imageinfo?.[0], m = ii?.extmetadata ?? {};
    if (!ii) continue;
    const lic = m.LicenseShortName?.value ?? "";
    const rank = /public domain|cc0|no restrictions/i.test(lic) ? 0 : /^cc by(-sa)? /i.test(lic + " ") && !/nc|nd/i.test(lic) ? 1 : 9;
    if (rank >= 9) continue;
    const plain = (k) => String(m[k]?.value ?? "").replace(/<[^>]+>/g, "").trim();
    out.push({ source: "Wikimedia Commons", id: p.title, title: p.title.replace(/^File:/, ""), year: +(plain("DateTimeOriginal").match(/\b(1[89]\d\d|20\d\d)\b/)?.[1] ?? 0) || null,
      description: plain("ImageDescription").slice(0, 300), licence: lic, rank, artist: plain("Artist").slice(0, 80),
      page: ii.descriptionurl, url: ii.url, mb: +(ii.size / 1048576).toFixed(1), seconds: +(m.Duration?.value ?? 0) || null, height: ii.height || null });
  }
  return out;
}

// ---------------------------------------------------------------- search
const scenes = J(path.join(project, "scenes.json")).scenes.filter((s) => s.visual === "archive_footage" || s.footage_query);
const store = fs.existsSync(path.join(dir, "footage.json")) ? J(path.join(dir, "footage.json")) : {};

if (!args.includes("--download")) {
  if (!scenes.length) { console.log('No footage scenes (visual "archive_footage", or a scene with "footage_query").'); process.exit(0); }
  for (const s of scenes) {
    const query = s.footage_query ?? s.asset_query ?? s.asset_needed ?? s.description;
    const years = s.footage_years ?? null;
    if (years && Math.max(...years) < 1895) { console.log(`${s.id}: ${years.join("-")} is before film existed; skipped (the photo stays)`); continue; }
    const found = [...await internetArchive(query, years), ...await commonsVideo(query)]
      .map((c) => ({ ...c, score: +score(query, c, years).toFixed(2) })).sort((a, b) => b.score - a.score).slice(0, 8);
    const prev = store[s.id];
    store[s.id] = { query, years, found, pick: prev?.manual ? prev.pick : found.length ? 0 : null, ...(prev?.segment ? { segment: prev.segment } : {}), ...(prev?.manual ? { manual: true } : {}) };
    console.log(`${s.id}: "${query}"${years ? ` ${years.join("-")}` : ""}`);
    found.forEach((c, i) => console.log(`  ${i === store[s.id].pick ? "*" : " "}${i} ${c.year ?? "n.d."} ${c.title.slice(0, 70)} | ${c.licence} | ${c.mb} MB${c.seconds ? `, ${Math.round(c.seconds / 60)} min` : ""} | ${c.page}${c.warning ? `\n      ! ${c.warning}` : ""}${c.description ? `\n      ${c.description.slice(0, 140)}` : ""}`));
    if (!found.length) console.log("  (nothing usable found)");
  }
  save(path.join(dir, "footage.json"), store);
  console.log(`\nWrote assets/footage.json. Nothing downloaded. If the picks are right: node tools/approve.mjs film --project ${opt("--project")}, then run with --download.`);
  process.exit(0);
}

// ---------------------------------------------------------------- download and cut
const only = opt("--only");
requireDownloads(project, filmWaiting(project, only), "film");
fs.mkdirSync(outDir, { recursive: true });
const assets = fs.existsSync(path.join(dir, "assets.json")) ? J(path.join(dir, "assets.json")) : {};
const ff = (a) => execFileSync("ffmpeg", ["-v", "error", "-y", ...a], { stdio: ["ignore", "pipe", "pipe"] });
const probe = (f) => +execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f]).toString().trim();

// The best stretch inside one shot, after skipping titles and leader: detail times motion, weighted to its first
// eight seconds (most scenes use only the start of a clip). Frames are sampled twice a second.
// A cut is a jump in frame difference well above the motion around it (aerial and handheld film moves a lot,
// so a fixed threshold would see cuts everywhere). An intertitle is a dark frame with a bright block of text.
// The longest window that fits is used: 20 s, else 14, 10 or 8 (the shot slows a little if it is short).
function bestSegment(src, maxDur) {
  const fps = 2, w = 96, h = 54;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-i", src, "-vf", `fps=${fps},scale=${w}:${h},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 30 });
  const n = Math.floor(raw.length / (w * h));
  const diff = [0], light = [], title = [], detail = [];
  for (let i = 0; i < n; i++) {
    const f = raw.subarray(i * w * h, (i + 1) * w * h);
    let sum = 0, dark = 0, bright = 0;
    for (const v of f) { sum += v; if (v < 40) dark++; else if (v > 200) bright++; }
    light.push(sum / f.length);
    // Detail: how much the picture changes across a row (edges, buildings, people); open water or sky has little.
    let e = 0; for (let y = 0; y < h; y++) for (let x = 1; x < w; x++) e += Math.abs(f[y * w + x] - f[y * w + x - 1]);
    detail.push(e / (h * (w - 1)));
    title.push(dark / f.length > 0.4 && bright / f.length > 0.015);
    if (i) { const p = raw.subarray((i - 1) * w * h, i * w * h); let d = 0; for (let k = 0; k < f.length; k++) d += Math.abs(f[k] - p[k]); diff.push(d / f.length); }
  }
  const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] ?? 0; };
  const cut = diff.map((d, k) => d > Math.max(18, 3 * median([...diff.slice(Math.max(1, k - 6), k), ...diff.slice(k + 1, k + 7)])));
  const skip = Math.min(Math.round(n * 0.05), Math.round(15 * fps));
  for (const dur of [maxDur, 14, 10, 8].filter((d) => d <= maxDur)) {
    const win = Math.min(n - 2, Math.round(dur * fps));
    let best = { s: -1, i: skip };
    for (let i = skip; i + win < n; i++) {
      let bad = false, lit = 0, score = 0, wsum = 0;
      for (let k = i; k < i + win; k++) {
        if ((k > i && cut[k]) || title[k]) { bad = true; break; }   // a cut or a title card inside the window
        lit += light[k];
        const wt = k - i < 8 * fps ? 2 : 1;
        score += wt * detail[k] * Math.min(diff[k], 12); wsum += wt;
      }
      if (bad || lit / win < 25 || lit / win > 235) continue;         // black leader or blown-out frames
      if (score / wsum > best.s) best = { s: score / wsum, i };
    }
    if (best.s >= 0) return [best.i / fps, dur];
  }
  console.warn("  no clean stretch found; cutting after the opening, check the result");
  return [skip / fps, Math.min(maxDur, 8)];
}

// A title card (dark frame with a bright block of text) or black leader in the first three seconds of a clip.
function openingTrouble(clip) {
  const w = 96, h = 54;
  const raw = execFileSync("ffmpeg", ["-v", "error", "-t", "3", "-i", clip, "-vf", `fps=4,scale=${w}:${h},format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1 << 26 });
  for (let i = 0; i < Math.floor(raw.length / (w * h)); i++) {
    const f = raw.subarray(i * w * h, (i + 1) * w * h);
    let sum = 0, dark = 0, bright = 0;
    for (const v of f) { sum += v; if (v < 40) dark++; else if (v > 200) bright++; }
    if (dark / f.length > 0.4 && bright / f.length > 0.015) return `a title card at ${(i / 4).toFixed(2)} s`;
    if (sum / f.length < 20) return `black leader at ${(i / 4).toFixed(2)} s`;
  }
  return "";
}

const credits = [];
for (const s of scenes) {
  const e = store[s.id];
  if (only && s.id !== only) continue;
  const c = e && e.pick !== null ? e.found[e.pick] : null;
  if (!c) { console.log(`${s.id}: no pick`); continue; }
  if (c.mb > MAX_MB) { console.warn(`${s.id}: ${c.mb} MB is over the ${MAX_MB} MB limit; pick a smaller item`); continue; }
  const src = path.join(outDir, `${s.id}.src.mp4`);
  if (!fs.existsSync(src)) {
    console.log(`${s.id}: downloading ${c.mb} MB from ${c.source}...`);
    const buf = await get(c.url, { json: false, timeout: 600000 });
    if (!buf) { console.warn(`${s.id}: download failed`); continue; }
    fs.writeFileSync(src, buf);
    log.approval({ step: s.id, file: `footage/${s.id}.src.mp4`, kind: "film", source: c.page, licence: c.licence, mb: c.mb });
  }
  const total = probe(src);
  const [start, len] = e.segment ?? bestSegment(src, Math.min(CLIP_SECONDS, total));
  // A contact sheet of the whole film (timestamps in the file name order: one frame every total/30 s) to check the pick.
  const every = Math.max(1, total / 30);
  ff(["-i", src, "-vf", `fps=1/${every.toFixed(3)},scale=320:-2,tile=6x5:padding=3`, "-frames:v", "1", path.join(outDir, `${s.id}.sheet.jpg`)]);
  ff(["-ss", String(start), "-t", String(len), "-i", src, "-an", "-vf", "scale=-2:1080:flags=lanczos,format=yuv420p", "-c:v", "libx264", "-crf", "18", "-preset", "medium", path.join(outDir, `${s.id}.mp4`)]);
  const credit = `${c.title}${c.year ? ` (${c.year})` : ""}. ${c.source}${c.artist ? `, ${c.artist}` : ""}. ${c.licence}`;
  assets[s.id] = { ...(assets[s.id] ?? {}), video: `footage/${s.id}.mp4`, credit };
  e.cut = { start: +start.toFixed(1), seconds: len, sheet: `footage/${s.id}.sheet.jpg`, every_seconds: +every.toFixed(1) };
  credits.push(`- ${s.id}: ${c.title}${c.year ? ` (${c.year})` : ""}. ${c.source}, ${c.licence}${c.artist ? `, ${c.artist}` : ""}. ${c.page}`);
  console.log(`${s.id}: cut ${len} s from ${start.toFixed(1)} s of ${Math.round(total)} s -> assets/footage/${s.id}.mp4 (check ${e.cut.sheet})`);
  log.step(s.id, { out: `assets/footage/${s.id}.mp4`, data: { start, seconds: len, licence: c.licence } });
  // Most scenes use only the first seconds of a clip, so a title card or black leader there would be on screen.
  const bad = openingTrouble(path.join(outDir, `${s.id}.mp4`));
  if (bad) console.warn(`  ${s.id}: WARNING ${bad} in the first 3 s of the clip; move "segment" in footage.json later and run --download again`);
}
save(path.join(dir, "assets.json"), assets);
save(path.join(dir, "footage.json"), store);
if (credits.length) {
  const cf = path.join(dir, "CREDITS.md");
  const old = fs.existsSync(cf) ? fs.readFileSync(cf, "utf8") : "# Image credits (for the video description)\n\n";
  const keep = old.split("\n").filter((l) => !credits.some((c) => l.startsWith(c.split(":")[0] + ":")));
  save(cf, keep.join("\n").replace(/\n*$/, "\n") + credits.join("\n") + "\n");
}
