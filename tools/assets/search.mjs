#!/usr/bin/env node
// Find real archive material for every photo and document scene, for a person to approve.
//
//   search:   node tools/assets/search.mjs --project projects/<p>
//             -> assets/candidates.json, assets/plan.json (the pick per scene), assets/review.html
//   download: node tools/assets/search.mjs --project projects/<p> --download
//             -> the picked files in assets/, assets/assets.json (for tools/assemble), assets/CREDITS.md
//
// Photos come from Wikimedia Commons (which mirrors the Library of Congress, BnF and others),
// keeping only public-domain and open licences. Documents come from the Internet Archive:
// the item is searched by title, then the quote is located on its page with the full-text
// search, which also gives the line's position for the highlight.
// To change a pick, edit "pick" in plan.json (an index into that scene's candidates, or null to skip;
// add "manual": true to a null pick so a later search does not fill it).
// With NATIONAL_ARCHIVES_API_KEY the catalogue of the US National Archives is searched too (--archives: only that). Of what it has
// only the number and the address are kept (tools/lib/national-archives.mjs); you pick, and save the file yourself.
// Search makes no downloads; --download fetches only the picked files, so run it after approval.
import fs from "node:fs";
import path from "node:path";
import { ocrPage, locate } from "./locate.mjs";
import { startRun } from "../lib/runlog.mjs";
import { otherPick, pictureKey, pictureName, picturesWaiting, printOf, requireDownloads } from "../lib/approvals.mjs";
import { checkAssets } from "../lib/checks.mjs";
import { freshPick } from "../lib/variety.mjs";
import { photosFromLists, yearIn } from "./lists.mjs";
import { NAME as ARCHIVES, NOTICE, archivesKey, searchArchives } from "../lib/national-archives.mjs";

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.project) { console.error("usage: search.mjs --project projects/<p> [--download] [--only C1-S3,...]"); process.exit(1); }
const project = path.resolve(args.project);
const log = startRun(project, "assets", { tool: args.download ? "search-download" : "search" });
const dir = path.join(project, "assets");
fs.mkdirSync(dir, { recursive: true });
const UA = "video-pipeline-asset-search/1.0 (archive research for documentary editing)";
const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
const save = (name, data) => fs.writeFileSync(path.join(dir, name), typeof data === "string" ? data : JSON.stringify(data, null, 2));

// Wikimedia rate-limits anonymous clients, so its requests go one at a time with a gap,
// and a 429 waits as long as the server asks (Retry-After) before trying again.
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
let wikiQueue = Promise.resolve();
const PAUSE = Number(process.env.ARCHIVE_PAUSE ?? 5) * 1000;
const politely = (fn) => { const run = wikiQueue.then(fn, fn); wikiQueue = run.then(() => sleep(1200), () => sleep(1200)); return run; };
async function get(url, { json = true, timeout = 20000, queued = false, tries = 5 } = {}) {
  if (/wikimedia\.org/.test(url) && !queued) return politely(() => get(url, { json, timeout, tries, queued: true }));
  for (let attempt = 1; attempt <= tries; attempt++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeout);
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA }, signal: ctl.signal });
      if (r.status === 429 || r.status >= 500) {
        const wait = Math.max(Number(r.headers.get("retry-after") ?? 0) * 1000, PAUSE * attempt);
        if (r.status === 429) get.tooMuch = true;
        throw Object.assign(new Error(`HTTP ${r.status}`), { wait });
      }
      if (!r.ok) return null;
      if (!json) return Buffer.from(await r.arrayBuffer());
      // Wikimedia can say "too busy" inside a normal answer. That is not "nothing found": ask again.
      const body = await r.json();
      if (/busy|maxlag|ratelimit/i.test(body?.error?.code ?? "")) throw Object.assign(new Error(`${new URL(url).hostname} is too busy (${body.error.code}): not searched`), { wait: PAUSE * attempt });
      return body;
    } catch (e) {
      if (attempt === tries) { console.warn(`  ${url.slice(0, 90)}: ${e.message}`); return null; }
      await sleep(e.wait ?? 1500 * attempt);
    } finally { clearTimeout(timer); }
  }
}
const strip = (s) => (s?.value ?? "").replace(/<[^>]+>/g, "").replace(/&(amp|quot|#0?39|nbsp);/g, (_, e) => ({ amp: "&", quot: "\"", nbsp: " " })[e] ?? "'").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- Commons
const LICENCE_RANK = (l) => /public domain|^pd|cc0|no restrictions/i.test(l) ? 0 : /^cc by(?!-nc)(-sa)? /i.test(l + " ") ? 1 : 9;
const INFO = "&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=640&iiextmetadatafilter=LicenseShortName|Artist|Credit|DateTimeOriginal|ImageDescription";
// null: Commons gave no answer, which is not the same as having nothing. After two searches in a row without one it is not asked
// further, since asking a busy archive harder does not help: its lists by subject are read instead (lists.mjs).
let unanswered = 0;
async function commons(query, about = query) {
  if (unanswered >= 2) return null;
  const j = await get(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(query)}${INFO}`, { tries: 3 });
  if (!j) { unanswered++; return null; }
  unanswered = 0; return photosOf(about, Object.values(j.query?.pages ?? {}));
}
// The usable photos among the files Commons gave, best first.
function photosOf(query, pages) {
  return pages.map((p) => {
    const ii = p.imageinfo?.[0] ?? {}, m = ii.extmetadata ?? {};
    return {
      kind: "photo", source: "Wikimedia Commons", title: p.title.replace(/^File:/, ""), page: ii.descriptionurl,
      url: ii.url, thumb: ii.thumburl, width: ii.width, height: ii.height, bytes: ii.size, mime: ii.mime,
      licence: strip(m.LicenseShortName), artist: strip(m.Artist).replace(/^(.{4,}?)\1$/, "$1").slice(0, 80), credit: strip(m.Credit).slice(0, 120),
      date: strip(m.DateTimeOriginal).slice(0, 40), description: strip(m.ImageDescription).slice(0, 200),
      index: p.index ?? 99, ...(p.filed ? { filed: p.filed, named: p.named } : {}),
    };
  }).filter((c) => /image\/(jpeg|png|webp|tiff)/.test(c.mime ?? "") && LICENCE_RANK(c.licence) < 9 && c.width >= 400)
    .map((c) => ({ ...c, score: relevance(query, c) }))
    // Keep only results that share a distinctive word with the query and are not decades too late.
    .filter((c) => c.score > 0 && !tooLate(query, c) && (!c.filed || saysMost(query, c)))
    .sort((a, b) => b.score - a.score || LICENCE_RANK(a.licence) - LICENCE_RANK(b.licence) || a.index - b.index).slice(0, 4);
}
// How well a file matches the query's distinctive words (names, places, things; not "portrait").
// A word in the file's title counts more than one in its description; a capitalised name more again.
const GENERIC = new Set(["portrait", "photograph", "photo", "picture", "image", "the", "and", "with", "from", "official", "early", "1900s", "sir"]);
const fold = (x) => x.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
function relevance(query, c) {
  const title = fold(c.title), desc = fold(c.description);
  let score = 0;
  for (const raw of query.split(/[\s,]+/)) {
    const w = fold(raw);
    const name = /^[A-Z]/.test(raw) ? 1 : 0;
    // Short words count only as names ("Hay", "Rhee"), and only as whole words.
    if ((w.length <= 3 && !(name && w.length === 3)) || GENERIC.has(w) || /^\d+$/.test(w)) continue;
    if (w.length === 3) { if (new RegExp(`\\b${w}\\b`).test(title)) score += 3; else if (new RegExp(`\\b${w}\\b`).test(desc)) score += 1; continue; }
    if (title.includes(w)) score += 2 + name; else if (desc.includes(w)) score += 1;
  }
  if (score && /portrait/i.test(query) && /portrait/.test(`${title} ${desc}`)) score += 1;
  // Prefer a file dated close to the year asked for.
  const qYear = Number((query.match(/\b(1[5-9]\d\d|20\d\d)\b/) ?? [])[1]);
  const cYear = Number((`${c.date} ${c.title}`.match(/\b(1[5-9]\d\d|20\d\d)\b/) ?? [])[1]);
  if (score && qYear && cYear && Math.abs(cYear - qYear) <= 3) score += 2;
  return score;
}
// A list holds everything about its subject, so a photo from one has to say more than half of what was asked for: a picture of a sea
// is not a ship on it. The name of the list counts, and so does the name that led to it; but if another name was asked for as well,
// the photo itself has to give one ("Lincoln Senate" is not any photo of the Senate).
function saysMost(query, c) {
  const all = fold(`${c.title} ${c.description} ${c.filed ?? ""} ${c.named ?? ""}`), w = query.split(/[\s,]+/).map(fold).filter((x) => x.length > 2 && !GENERIC.has(x) && !/^\d+s?$/.test(x));
  const list = fold(`${c.filed ?? ""} ${c.named ?? ""}`), own = fold(`${c.title} ${c.description}`), names = query.split(/[\s,]+/).filter((x) => /\p{Lu}/u.test(x)).map(fold).filter((x) => w.includes(x) && !list.includes(x));
  return w.filter((x) => all.includes(x)).length > w.length / 2 && (!names.length || names.some((x) => own.includes(x)));
}
// A query about 1903 should not get a photo taken in 2021...
function tooLate(query, c) {
  const qYear = Number((query.match(/\b(1[5-9]\d\d|20\d\d)\b/) ?? [])[1]);
  const cYear = Number((`${c.date} ${c.title}`.match(/\b(1[5-9]\d\d|20\d\d)\b/) ?? [])[1]);
  // ...and a query about a 1964 event should not get a 1914 photo (portraits may be a little older).
  const earliest = /portrait/i.test(query) ? qYear - 20 : qYear - 8;
  return Boolean(qYear && cYear && (cYear > qYear + 25 || cYear < earliest));
}

// ---------------------------------------------------------------- Internet Archive
// Fallback when the archive's own text search fails (it errors on some items): read the item's
// text layer (<doc>_djvu.xml, word positions per page) and find the phrase ourselves.
const normWord = (w) => w.toLowerCase().replace(/&[a-z]+;/g, "").replace(/[^\p{L}\p{N}]/gu, "");
async function findInTextLayer(m, docName, phrase) {
  const f = m.files?.find((x) => x.name === `${docName}_djvu.xml`);
  if (!f || Number(f.size) > 25e6) return null;
  const xml = await get(`https://archive.org/download/${m.metadata.identifier}/${encodeURIComponent(f.name)}`, { json: false, timeout: 60000 });
  if (!xml) return null;
  const want = phrase.split(/\s+/).map(normWord).filter(Boolean);
  for (const obj of xml.toString("utf8").split(/<OBJECT /).slice(1)) {
    const width = Number(obj.match(/width="(\d+)"/)?.[1]), height = Number(obj.match(/height="(\d+)"/)?.[1]);
    const pageFile = obj.match(/usemap="([^"]+)\.djvu"/)?.[1];
    const words = [];
    obj.split(/<LINE>/).slice(1).forEach((line, li) => {
      for (const w of line.matchAll(/<WORD coords="(\d+),(\d+),(\d+),(\d+)[^"]*">([^<]*)<\/WORD>/g)) {
        words.push({ n: normWord(w[5]), l: +w[1], b: +w[2], r: +w[3], t: +w[4], line: li });
      }
    });
    const hits = words.map((w) => w.n);
    for (let i = 0; i + want.length <= words.length; i++) {
      if (!want.every((tk, j) => hits[i + j] === tk)) continue;
      const run = words.slice(i, i + want.length);
      const boxes = Object.values(Object.groupBy(run, (w) => w.line))
        .map((ws) => [Math.min(...ws.map((w) => w.l)), Math.min(...ws.map((w) => w.t)), Math.max(...ws.map((w) => w.r)), Math.max(...ws.map((w) => w.b))]);
      return { pageFile, width, height, boxes };
    }
  }
  return null;
}

// The words to search for: punctuation breaks exact-phrase search ("use, occupation"), and nine
// words are plenty to pin a page. A short quote ("in perpetuity") matches many pages of a long volume.
function searchPhrase(quote) {
  const phrase = quote.replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean).slice(0, 9).join(" ");
  if (phrase.split(/\s+/).length < 5) console.warn(`  quote "${phrase}" is under 5 words: the page found may not be the one quoted; give a longer exact quote`);
  return phrase;
}

// Look for a phrase inside one Internet Archive item; returns a page candidate or null.
async function searchInsideItem(identifier, phrase, label, { textLayer = true } = {}) {
  const m = await get(`https://archive.org/metadata/${identifier}`);
  if (!m?.server || m.metadata?.["access-restricted-item"] === "true") return null;
  const zip = m.files?.find((f) => /_jp2\.zip$/.test(f.name))?.name;
  if (!zip) return null;
  // Files are named after the scanned document, which is not always the item id (e.g. JSTOR items).
  const docName = zip.replace(/_jp2\.zip$/, "");
  const inside = async (q) => (await get(`https://${m.server}/fulltext/inside.php?item_id=${identifier}&doc=${docName}&path=${m.dir}&q=${encodeURIComponent(`"${q}"`)}`))?.matches ?? [];
  const toFound = (par) => ({ pageFile: `${docName}_${String(par.page).padStart(4, "0")}`, leaf: par.page, width: par.page_width, height: par.page_height, boxes: (par.boxes ?? []).map((b) => [b.l, b.t, b.r, b.b]) });
  const hit = (await inside(phrase))[0]?.par?.[0];
  let found = hit ? toFound(hit) : null;
  // The text layer can be tens of MB; the second pass, which tries many volumes, skips it.
  if (!found && textLayer) found = await findInTextLayer(m, docName, phrase);
  if (!found) {
    // A word broken across lines ("perpe- / tuity") defeats an exact phrase. Search each half and
    // keep a page where both halves appear; OCR places the highlight after download.
    const w = phrase.split(/\s+/);
    if (w.length >= 6) {
      const half = Math.floor(w.length / 2);
      const [a, b] = await Promise.all([inside(w.slice(0, half).join(" ")), inside(w.slice(half).join(" "))]);
      const pagesB = new Set(b.map((x) => x.par?.[0]?.page));
      const both = a.map((x) => x.par?.[0]).find((par) => par && pagesB.has(par.page));
      if (both) found = { ...toFound(both), boxes: null };
    }
  }
  if (!found) return null;
  const leaf = found.leaf ?? Number(found.pageFile.match(/_(\d+)$/)?.[1]);
  const base = zip.replace(/\.zip$/, "");
  const img = (scale) => `https://${m.server}/BookReader/BookReaderImages.php?zip=${m.dir}/${zip}&file=${base}/${found.pageFile}.jp2&id=${identifier}&scale=${scale}&rotate=0`;
  const year = m.metadata?.year ?? m.metadata?.date?.slice?.(0, 4);
  return {
    kind: "page", source: "Internet Archive", title: `${label ?? m.metadata?.title ?? identifier} (${year ?? "n.d."}), leaf ${leaf}`, page: `https://archive.org/details/${identifier}/page/n${leaf}`,
    url: img(1), thumb: img(6), width: found.width, height: found.height, boxes: found.boxes, say: phrase,
    licence: m.metadata?.["possible-copyright-status"] ?? m.metadata?.rights ?? (Number(year) < 1930 ? "Published before 1930 (public domain in the US)" : "check"),
    year, item: identifier,
  };
}

// Archive search matches titles, not page text, and journals are often split into one item per
// article. So: the items the research cited first, then the document's exact title (with its year),
// then the general words; and look for the quote inside each candidate item.
async function archiveDocument(query, quote, needed, preferItems = []) {
  const title = (needed.match(/['"“‘]([^'"”’]{6,})['"”’]/) ?? query.match(/['"“‘]([^'"”’]{6,})['"”’]/))?.[1];
  const year = (`${needed} ${query}`.match(/\b(1[5-9]\d\d|20[0-2]\d)\b/) ?? [])[1];
  const queries = [
    ...(title ? [`title:("${title}")${year ? ` AND year:${year}` : ""}`, `title:("${title}")`] : []),
    `(${query.replace(/['"“”‘’]/g, "")}) AND mediatype:texts`,
  ];
  const docs = preferItems.map((identifier) => ({ identifier, preferred: true }));
  for (const q of queries) {
    const s = await get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&fl[]=identifier&fl[]=title&fl[]=year&rows=8&output=json`);
    for (const d of s?.response?.docs ?? []) if (!docs.some((x) => x.identifier === d.identifier)) docs.push(d);
    if (docs.length >= 10) break;
  }
  const phrase = searchPhrase(quote);
  const out = [];
  for (const d of docs.slice(0, 10)) {
    const c = await searchInsideItem(d.identifier, phrase, d.title);
    if (c) out.push({ ...c, ...(d.preferred ? { cited: true } : {}) });
    if (out.length >= 2) break;
  }
  return out;
}

// ---------------------------------------------------------------- Wikisource
// Volunteers transcribe documents page by page against the scans (much of the US Statutes at Large,
// treaties, state papers). A search of its Page: namespace finds the exact printed page, and the
// scan's page image comes from the same file. OCR places the highlight after download.
const WS = "https://en.wikisource.org/w/api.php?format=json&action=query";
async function wikisourcePages(quote) {
  const phrase = searchPhrase(quote);
  // A two- or three-word phrase matches pages all over Wikisource ("perpetual control" found a
  // Stevenson poem); only a distinctive phrase can identify the printed page.
  if (phrase.split(/\s+/).length < 5) return [];
  const s = await get(`${WS}&list=search&srnamespace=104&srlimit=4&srsearch=${encodeURIComponent(`"${phrase}"`)}`);
  const out = [];
  for (const r of s?.query?.search ?? []) {
    const m = r.title.match(/^Page:(.+)\/(\d+)$/);
    if (!m) continue;
    const [, file, n] = m;
    const info = await get(`${WS}&titles=${encodeURIComponent(`File:${file}`)}&prop=imageinfo&iiprop=url|size|extmetadata&iiurlwidth=2400&iiurlparam=page${n}-2400px&iiextmetadatafilter=LicenseShortName|DateTimeOriginal`);
    const page = Object.values(info?.query?.pages ?? {})[0];
    const ii = page?.imageinfo?.[0];
    if (!ii?.thumburl) continue;
    out.push({
      kind: "page", source: "Wikisource", title: `${file.replace(/\.(djvu|pdf)$/i, "")}, page ${n}`,
      page: `https://en.wikisource.org/wiki/${encodeURIComponent(r.title.replace(/ /g, "_"))}`,
      url: ii.thumburl, thumb: ii.thumburl.replace(/page(\d+)-2400px/, "page$1-400px").replace(/\/2400px-/, "/400px-"),
      width: ii.thumbwidth, height: ii.thumbheight, boxes: null, say: phrase,
      licence: strip(ii.extmetadata?.LicenseShortName) || "check", year: strip(ii.extmetadata?.DateTimeOriginal).slice(0, 4),
    });
    if (out.length >= 2) break;
  }
  return out;
}

// ---------------------------------------------------------------- search
const { scenes } = J(path.join(project, "scenes.json"));
const lines = fs.existsSync(path.join(project, "lines.json")) ? Object.fromEntries(J(path.join(project, "lines.json")).map((l) => [l.id, l.text])) : {};
const only = args.only ? new Set(String(args.only).split(",")) : null;
// Where research found each document: a scan location it recorded, or an archive.org item it cited.
const factSources = fs.existsSync(path.join(project, "facts.json")) ? Object.fromEntries(J(path.join(project, "facts.json")).sources.map((x) => [x.id, x])) : {};
const sceneQuoteAll = Object.fromEntries(J(path.join(project, "scenes.json")).scenes.map((x) => [x.id, (x.quote ?? "").replace(/^["“'‘]|["”'’]$/g, "")]));
// A short highlight quote ("perpetual control") cannot pin a page; lengthen it with the words
// around it in the cited fact's evidence, which is the document's own wording.
const factsAll = fs.existsSync(path.join(project, "facts.json")) ? J(path.join(project, "facts.json")).facts : [];
function fullQuote(s) {
  const q = (s.quote ?? "").trim().replace(/^["“'‘]|["”'’]$/g, "");
  if (q.split(/\s+/).length >= 6) return q;
  const key = q.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ");
  for (const f of factsAll.filter((x) => (s.source_ids ?? []).some((id) => x.source_ids.includes(id)) || x.evidence)) {
    // Only within one unbroken stretch of the evidence: words either side of an ellipsis are not adjacent on the page.
    const ev = (f.evidence.replace(/[“”"]/g, "").split(/…|\.\.\.|\[[^\]]*\]/).find((seg) => seg.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").includes(key)) ?? "");
    const words = ev.trim().split(/\s+/);
    const flat = words.map((w) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, ""));
    const k = key.split(" ");
    const at = flat.findIndex((_, i) => k.every((t, j) => flat[i + j] === t));
    if (at >= 0) return words.slice(Math.max(0, at - 2), Math.max(at + k.length, at - 2 + 9)).join(" ");
  }
  return q;
}
const citedItems = (s) => [...new Set((s.source_ids ?? []).flatMap((id) => [factSources[id]?.scan_url, factSources[id]?.url])
  .map((u) => u?.match(/archive\.org\/(?:details|stream)\/([^/?#]+)/)?.[1]).filter(Boolean))];
const wanted = scenes.filter((s) => ["archive_photo", "archive_footage", "document"].includes(s.visual) && (s.asset_query || s.asset_needed) && (!only || only.has(s.id)));

if (!args.download) {
  if (!args.archives) console.log(`Searching archives for ${wanted.length} scenes...`);
  const prev = fs.existsSync(path.join(dir, "candidates.json")) ? J(path.join(dir, "candidates.json")) : {};
  const candidates = { ...prev };
  // Re-search only scenes not found before (unless --fresh), so a re-run after a hiccup is cheap.
  const todo = args.archives ? [] : args.fresh ? wanted : wanted.filter((s) => !prev[s.id]?.found?.some((f) => !f.naid));
  if (!args.archives && todo.length < wanted.length) console.log(`  ${wanted.length - todo.length} scenes already have candidates; searching ${todo.length}`);
  let next = 0; const asleep = []; // the searches Commons gave no answer to
  await Promise.all(Array.from({ length: 3 }, async () => {
    while (next < todo.length) {
      const s = todo[next++];
      const query = s.asset_query || s.asset_needed.split(/[.;(]/)[0];
      // The year may be only in the description of what is needed; without one a photo from any time would do.
      const about = yearIn(query) ? query : `${query} ${yearIn(s.asset_needed) ?? ""}`.trim();
      let found = [], waiting = false;
      // A document without a located page stays a typeset card: Commons hits for "a page of X" are rarely the page.
      if (s.visual === "document" && s.quote) {
        const longer = fullQuote(s);
        if (longer !== s.quote) console.log(`  ${s.id}: quote lengthened from the evidence: "${s.quote}" -> "${longer}"`);
        s.quote = longer;
        // The cited item first (for a US law, the Statutes at Large volume for its year), then
        // Wikisource's page scans, then an archive-wide search.
        const lawYear = Number((`${s.asset_needed} ${s.asset_query}`.match(/\b(18[7-9]\d|19[0-4]\d)\b/) ?? [])[1]);
        const statutes = lawYear && /\b(act|statute|law|resolution)\b/i.test(`${s.asset_needed} ${s.asset_query}`) ? [`us_stat_${Math.floor((lawYear - 1789) / 2) + 1 - 25}`] : [];
        const cited = [...statutes, ...citedItems(s)];
        found = cited.length ? (await archiveDocument(query, s.quote, s.asset_needed ?? "", cited)).filter((c) => c.cited) : [];
        if (found.length < 2) found.push(...await wikisourcePages(s.quote));
        if (!found.length) found = await archiveDocument(query, s.quote, s.asset_needed ?? "");
        found = found.map((c) => ({ ...c, quote: s.quote }));
      } else if (s.visual === "document") found = [];
      else found = await commons(query, about);
      // Second try with fewer words if nothing came back.
      if (found && !found.length && s.visual !== "document" && query.split(/\s+/).length > 3) found = await commons(query.split(/\s+/).slice(0, 3).join(" "));
      if (!found) { found = (prev[s.id]?.found ?? []).filter((f) => !f.filed); waiting = true; asleep.push({ id: s.id, query: about }); }
      candidates[s.id] = { visual: s.visual, query, asset_needed: s.asset_needed, quote: s.quote ?? "", line: lines[s.line_id] ?? "", found, ...(waiting ? { waiting } : {}) };
      console.log(`  ${s.id.padEnd(8)} ${waiting ? "no answer" : `${String(found.length).padStart(2)} found`}  ${query}`);
    }
  }));
  // No answer from the search: the lists by subject, unless Commons said that we ask too much. What they do not settle still waits.
  if (asleep.length && !get.tooMuch) {
    const n = new Set(asleep.map((x) => x.query)).size;
    console.log(`Wikimedia Commons had no time for ${n} photo search${n === 1 ? "" : "es"}; reading its lists by subject instead, which takes a few minutes`);
    const { found, shut, read } = await photosFromLists(asleep.map((x) => x.query), INFO);
    for (const { id, query } of asleep) if (found.has(query)) {
      const got = photosOf(query, found.get(query)), { waiting, ...c } = candidates[id];
      candidates[id] = { ...c, listed: true, found: got.length ? got : c.found };
      console.log(`  ${id.padEnd(8)} ${String(got.length).padStart(2)} found  ${query}${got.length ? `  (list: ${[...new Set(got.map((f) => f.filed))].join("; ")})` : "  (in the lists)"}`);
    }
    console.log(`  ${read} list${read === 1 ? "" : "s"} read${shut ? "; Commons stopped answering before the end" : ""}`);
  }
  const still = asleep.filter((x) => candidates[x.id].waiting).map((x) => x.id);
  if (still.length) console.log(`Not searched, since Commons gave no answer (this is not "nothing found"; run the search again later): ${still.join(", ")}`);
  // Second pass for documents still without a page. Historical papers are usually reprinted inside
  // larger volumes (a state-papers compilation, the Statutes at Large), not catalogued under their own
  // titles. So search inside: the volumes that already gave pages for this project, pre-1930 books on
  // the video's subject, and, for a US law, the Statutes at Large volume for its year.
  const missing = todo.filter((s) => s.visual === "document" && s.quote && !candidates[s.id]?.found?.length);
  if (missing.length) {
    let pool = new Set(Object.values(candidates).flatMap((c) => c.found).map((f) => f.item).filter(Boolean));
    const topic = (fs.existsSync(path.join(project, "run.json")) ? J(path.join(project, "run.json")).topic : "") ?? "";
    // The topic's distinctive names ("Panama Canal Zone"), not words every topic shares.
    const GENERIC_NAMES = new Set(["United", "States", "America", "American", "British", "Britain", "Treaty", "Agreement", "Convention", "Act", "The", "How", "Why", "What"]);
    // Hyphenated names ("Hay-Bunau-Varilla") are dropped whole, not split into stray words.
    const names = topic.split(/\s+/).filter((w) => !w.includes("-")).map((w) => w.replace(/[^\p{L}\p{N}]/gu, ""))
      .filter((w) => w.length > 2 && /^\p{Lu}/u.test(w) && !GENERIC_NAMES.has(w));
    let subject = "";
    // Books titled with the topic's last three names and with its first two of those ("Panama Canal
    // Zone", "Panama Canal"), most-read first.
    const tail = names.slice(-3);
    // Official compilations first (state papers, correspondence, messages, treaties): that is where
    // governments reprinted the documents. Then the most-read books on the subject.
    const COMPILATION = "title:(correspondence OR papers OR documents OR diplomatic OR messages OR treaties OR treaty OR report OR hearings)";
    for (const words of [tail, tail.slice(0, 2)]) {
      if (words.length < 2) continue;
      subject = words.join(" ");
      for (const extra of [` AND ${COMPILATION}`, ""]) {
        const r = await get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(`title:(${subject})${extra} AND mediatype:texts AND date:[1800-01-01 TO 1930-12-31]`)}&fl[]=identifier&rows=20&sort[]=downloads+desc&output=json`);
        for (const d of r?.response?.docs ?? []) pool.add(d.identifier);
      }
    }
    console.log(`Second pass for ${missing.length} documents in ${pool.size} volumes${subject ? ` (subject: ${subject})` : ""}...`);
    for (const s of missing) {
      const items = [...pool];
      // A US law: Statutes at Large volume = Congress number - 25 for 1873-1950 (1902 -> 57th Congress -> vol. 32).
      const year = Number((`${s.asset_needed} ${s.asset_query}`.match(/\b(18[7-9]\d|19[0-4]\d)\b/) ?? [])[1]);
      if (year && /\b(act|statute|law|resolution)\b/i.test(`${s.asset_needed} ${s.asset_query}`)) items.unshift(`us_stat_${Math.floor((year - 1789) / 2) + 1 - 25}`);
      // The full phrase, then 6-word windows of it that still hold the spoken words: a long phrase
      // often crosses a line break or a hyphenated word that exact search cannot see past.
      const phrase = searchPhrase(s.quote);
      const pw = phrase.split(" ");
      const spoken = (sceneQuoteAll[s.id] ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
      const windows = [phrase, ...pw.map((_, i) => pw.slice(i, i + 6)).filter((w) => w.length === 6 && spoken.every((t) => w.map((x) => x.toLowerCase()).includes(t))).map((w) => w.join(" "))];
      const found = [];
      for (const id of items) {
        let c = null;
        for (const variant of [...new Set(windows)]) { c = await searchInsideItem(id, variant, undefined, { textLayer: false }); if (c) break; }
        if (c) { found.push({ ...c, quote: s.quote, via: "second pass" }); pool.delete(id); pool = new Set([id, ...pool]); }
        if (found.length >= 1) break; // one good page is enough here; this pass tries many volumes
      }
      candidates[s.id] = { ...(candidates[s.id] ?? { visual: s.visual, query: s.asset_query, asset_needed: s.asset_needed, line: lines[s.line_id] ?? "" }), quote: s.quote, found };
      console.log(`  ${s.id.padEnd(8)} ${String(found.length).padStart(2)} found  ${found.map((f) => f.title.slice(0, 60)).join(" | ")}`);
    }
  }
  // The US National Archives, after what anybody may fetch. Asked once for a photo, unless --fresh or --archives.
  const theirs = archivesKey() ? wanted.filter((s) => s.visual !== "document" && (args.fresh || args.archives || !candidates[s.id]?.archives)) : [], answers = new Map();
  if (theirs.length) console.log(`Searching the ${ARCHIVES} for ${theirs.length} photo${theirs.length === 1 ? "" : "s"}...`);
  for (const s of theirs) {
    const query = s.asset_query || s.asset_needed.split(/[.;(]/)[0], y = yearIn(query) ?? yearIn(s.asset_needed), about = yearIn(query) || !y ? query : `${query} ${y}`;
    if (!answers.has(about)) answers.set(about, await searchArchives(query, { years: y ? [y - 8, y + 8] : null, fits: (r) => (saysMost(about, r) && !tooLate(about, r) ? relevance(about, r) : 0) }));
    const got = answers.get(about); if (!got) { if ([...answers.values()].slice(-2).filter((x) => x === null).length === 2) { console.log(`  It does not answer; the rest waits for another search`); break; } continue; }
    const c = candidates[s.id] ?? { visual: s.visual, query, asset_needed: s.asset_needed, quote: "", line: lines[s.line_id] ?? "", found: [] };
    candidates[s.id] = { ...c, archives: true, found: [...c.found.filter((f) => !f.naid), ...got] };
    if (got.length) console.log(`  ${s.id.padEnd(8)} ${String(got.length).padStart(2)} found  ${query}  (${got.map((f) => f.naid).join(", ")})`);
  }
  if (theirs.length) console.log(`  ${NOTICE}`);
  const plan = fs.existsSync(path.join(dir, "plan.json")) ? J(path.join(dir, "plan.json")) : {};
  // A pick is a place in the list, so it follows its picture to its new place; one that was not found again stays on the list.
  for (const [id, c] of Object.entries(candidates)) { const was = plan[id]?.pick == null ? null : prev[id]?.found?.[plan[id].pick]; if (!was || c.found[plan[id].pick]?.url === was.url) continue; const at = c.found.findIndex((f) => f.url === was.url); if (at < 0) c.found.push(was); plan[id] = { ...plan[id], pick: at < 0 ? c.found.length - 1 : at }; }
  save("candidates.json", candidates);
  // New scenes get the top candidate; a scene that had nothing before gets one now. Picks you set are kept. What you have to
  // look at and save yourself is never picked for you, and a photo that another shot has already only if there is no other (lib/variety.mjs).
  const taken = new Set(Object.entries(plan).filter(([id]) => candidates[id]?.visual !== "document").map(([id, p]) => candidates[id]?.found[p.pick]?.url).filter(Boolean));
  const top = (c) => { const i = freshPick(c.found, c.visual === "document" ? new Set() : taken); if (i !== null && c.visual !== "document") taken.add(c.found[i].url); return i; };
  for (const [id, c] of Object.entries(candidates)) if (!(id in plan) || (plan[id].pick === null && c.found.length && !plan[id].manual)) plan[id] = { pick: top(c) };
  save("plan.json", plan);

  // Contact sheet: what is said, what was found, which one is picked.
  const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch]));
  const rows = Object.entries(candidates).map(([id, c]) => `
<section><h2>${esc(id)} <small>${esc(c.visual)}</small></h2>
<p class="line">“${esc(c.line)}”</p><p class="need">Needed: ${esc(c.asset_needed)}${c.quote ? `<br>Highlight: “${esc(c.quote)}”` : ""}</p>
<div class="row">${c.found.length ? c.found.map((f, i) => `<figure class="${plan[id]?.pick === i ? "pick" : ""}"><a href="${esc(f.page)}" target="_blank">${f.thumb ? `<img src="${esc(f.thumb)}" loading="lazy">` : "Open its page"}</a>
<figcaption><b>${i}${plan[id]?.pick === i ? " · PICKED" : ""}</b> ${esc(f.title)}<br>${esc(f.licence)}${f.width ? ` · ${f.width}×${f.height}` : ""}${f.bytes ? ` · ${(f.bytes / 1048576).toFixed(1)} MB` : ""}<br>${esc(f.artist || f.credit || f.source)} ${esc(f.date ?? f.year ?? "")}${f.filed ? `<br>In the list: ${esc(f.filed)}` : ""}</figcaption></figure>`).join("") : `<p class=none>${c.waiting ? "Not searched yet: Wikimedia Commons gave no answer. Run the search again later." : `Nothing suitable found${c.listed ? " in the lists of Wikimedia Commons (its search did not answer)" : ""}: stays a placeholder unless you add a file by hand.`}</p>`}</div></section>`).join("");
  save("review.html", `<!doctype html><meta charset="utf-8"><title>Asset review</title><style>
body{font:14px system-ui;background:#111;color:#ddd;margin:24px}h2{margin:28px 0 4px;color:#ffda36}small{color:#888;font-weight:400}.line{font-style:italic;color:#fff}.need{color:#aaa}
.row{display:flex;gap:12px;flex-wrap:wrap}figure{margin:0;width:220px;background:#1c1c1c;padding:6px;border:3px solid transparent}figure.pick{border-color:#ffda36}
img{width:220px;height:200px;object-fit:contain;background:#000}figcaption{font-size:12px;line-height:1.4;margin-top:4px}.none{color:#f77}</style>
<h1>Asset review</h1><p>Yellow = picked. To change a pick, edit assets/plan.json ("pick": index, or null). Then download.</p>${rows}`);
  const picked = Object.entries(plan).filter(([id, p]) => p.pick !== null && candidates[id]?.found[p.pick] && !candidates[id].found[p.pick].by_hand);
  const bytes = picked.reduce((n, [id, p]) => n + (candidates[id].found[p.pick].bytes ?? 600000), 0);
  console.log(`\n${picked.length} of ${Object.keys(candidates).length} scenes have a pick, about ${(bytes / 1048576).toFixed(0)} MB to download.`);
  console.log(`Review: ${path.join(dir, "review.html")}\nThen: node tools/approve.mjs pictures --project ${args.project}\nand:  node tools/assets/search.mjs --project ${args.project} --download`);
  process.exit(0);
}

// ---------------------------------------------------------------- download (after approval)
// Width and height of a JPEG, from its frame header.
function jpegSize(buf) {
  for (let i = 2; i < buf.length - 9;) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1], len = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + len;
  }
  return null;
}
const candidates = J(path.join(dir, "candidates.json"));
const plan = J(path.join(dir, "plan.json"));
const sceneQuote = Object.fromEntries(scenes.map((x) => [x.id, (x.quote ?? "").replace(/^["“'‘]|["”'’]$/g, "")]));
const assets = fs.existsSync(path.join(dir, "assets.json")) ? J(path.join(dir, "assets.json")) : {};
const got = {}, credits = [], waiting = picturesWaiting(project), wantedNow = new Set(waiting.map((w) => w.key));
requireDownloads(project, waiting, "pictures");
for (const [id, p] of Object.entries(plan)) {
  const f = p.pick == null ? null : candidates[id]?.found[p.pick];
  if (!f) continue;
  // A picture you save yourself goes by the shot's number, whatever kind of file it is.
  const saved = f.by_hand ? ["jpg", "jpeg", "png", "webp", "gif"].map((x) => `${id}.${x}`).find((n) => fs.existsSync(path.join(dir, n))) : null;
  if (f.by_hand && !saved) { if (!assets[id]?.images?.length) console.log(`  ${id}: ${f.source} asks programs not to fetch its files. Save the picture from ${f.page} as ${path.relative(process.cwd(), path.join(dir, `${id}.jpg`))}, or add it on the Studio's Downloads page`); continue; }
  // Picked anew since the last download: the old file and its credit stay together until the new picture is here.
  const name = saved ?? pictureName(id, f), file = path.join(dir, name), other = otherPick(project, id, p, candidates[id].found, assets), now = () => ({ url: f.url, print: printOf(file) });
  if (other && f.by_hand && assets[id].images.includes(name) && (!p.got || p.got.print === printOf(file))) { console.log(`  ${id}: ${name} is still the earlier picture. Save the one from ${f.page} over it, or add it on the Studio's Downloads page`); continue; }
  if (!fs.existsSync(file) || (other && !f.by_hand)) {
    if (!wantedNow.has(pictureKey(id, f))) continue; // the scene is gone, or shows a picture you gave it
    const buf = await get(f.url, { json: false, timeout: 120000 });
    if (!buf) { console.warn(`  ${id}: download failed`); continue; }
    fs.writeFileSync(file, buf);
    if (other) for (const n of assets[id].images) if (n !== name && !Object.entries(assets).some(([k, a]) => k !== id && a.images?.includes(n))) fs.rmSync(path.join(dir, n), { force: true }); // unless another scene shows it too
    console.log(`  ${id}: ${name} (${(buf.length / 1048576).toFixed(1)} MB)`);
    log.approval({ step: id, file: name, kind: f.kind ?? "photo", source: f.page ?? f.url, licence: f.licence, mb: +(buf.length / 1048576).toFixed(2) });
  }
  got[id] = now();
  // Place the highlight from what is printed on the downloaded page (OCR), which also works for
  // pages found by Wikisource or by split-phrase search. The archive's own boxes are the fallback.
  let boxes = f.boxes ?? [];
  let placed = false;
  if (f.kind === "page" && (f.quote || f.say)) {
    try {
      const got = locate(ocrPage(path.join(dir, name)), f.quote || f.say);
      if (got) { boxes = got; placed = true; }
      else console.warn(`  ${id}: quote not found on the page by OCR${boxes.length ? "; using the archive's position" : "; no highlight"}`);
    } catch (e) { console.warn(`  ${id}: OCR failed (${e.message.split("\n")[0]})`); }
  }
  if (!placed && f.kind === "page" && boxes.length && f.width) {
    const size = jpegSize(fs.readFileSync(path.join(dir, name)));
    if (size && Math.abs(size.width - f.width) > 2) {
      const k = size.width / f.width;
      boxes = boxes.map((b) => b.map((v) => Math.round(v * k)));
    }
  }
  const credit = f.kind === "page" || f.naid ? `${f.title}. ${f.source}, ${f.licence}` : `${f.artist ? `${f.artist}. ` : ""}${f.licence}, via Wikimedia Commons`;
  assets[id] = {
    images: [name], credit,
    // The first box is marked when the narrator reaches the quote's opening words; later lines follow.
    // The first box is marked when the narrator reaches the words he actually speaks (the scene's own
    // quote); the longer quote was only for finding the page. Later lines follow.
    ...(f.kind === "page" && boxes.length ? { highlights: boxes.map((b, i) => (i === 0 ? { box: b, say: (sceneQuote[id] || f.say).replace(/[^\p{L}\p{N}\s'-]/gu, " ").split(/\s+/).filter(Boolean).slice(0, 4).join(" ") } : b)) } : {}),
  };
  credits.push(`- ${id}: ${f.title}. ${f.kind === "page" || f.naid ? f.source : "Wikimedia Commons"}, ${f.licence}${f.artist ? `, ${f.artist}` : ""}. ${f.page}`);
}
save("assets.json", assets);
{ const latest = J(path.join(dir, "plan.json")); for (const [id, g] of Object.entries(got)) if (latest[id]) latest[id].got = g; save("plan.json", latest); }
// Keep credit lines for scenes this run did not pick (photos added by hand, film from footage.mjs).
const picked = new Set(credits.map((c) => c.split(":")[0]));
const kept = fs.existsSync(path.join(dir, "CREDITS.md"))
  ? fs.readFileSync(path.join(dir, "CREDITS.md"), "utf8").split("\n").filter((l) => /^- [^:]+:/.test(l) && !picked.has(l.split(":")[0]))
  : [];
save("CREDITS.md", `# Image credits (for the video description)\n\n${[...credits, ...kept].join("\n")}\n`);
console.log(`Wrote assets.json (${Object.keys(assets).length} scenes) and CREDITS.md`);
log.checks(checkAssets(project));
