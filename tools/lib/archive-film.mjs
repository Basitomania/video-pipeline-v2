// Real archive film: where it is looked for, and what may be called what. Used by the script agent, which looks before it
// plans the shots (tools/script-agent/film.mjs), and by tools/assets/footage.mjs, which fetches what was approved.
//
// What a catalogue says is checked by rule here, whoever reads it:
//   rights   proven (public domain, an open licence, the US National Archives, the Prelinger Archives) or old enough to be
//            free in the United States; an uploader's own word for it is not enough
//   date     the catalogue has to give one, and one that can be true (no sound in 1912)
//   subject  a film is of the event only if it was made that year or the next; any other is period film, and says so on
//            screen, with what it really shows. What it shows has to be in the catalogue's own words.
import fs from "node:fs";
import path from "node:path";
import { MAX_FILM_MB } from "./approvals.mjs";
import { keyOf } from "./keys.mjs";

export const FIRST_FILM = 1895;
// A film whose shots wait to be planned because the archives gave no answer: what about, or null.
export function filmWait(project) {
  const J = (f) => { try { return JSON.parse(fs.readFileSync(path.join(project, f), "utf8")); } catch { return null; } }, f = J("archive-film.json"), open = (f?.none ?? []).filter((n) => n.waiting).map((n) => n.subject);
  return open.length && !f.went_on && !fs.existsSync(path.join(project, "scenes.json")) ? { subjects: open, searches: f.waiting?.length ?? 0 } : null;
}
const UA = "video-pipeline-footage-search/1.0 (archive research for documentary editing)";
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

// null: the address has nothing. After `tries` failures `lost` counts one: the archive could not be asked, which is not the
// same as having nothing. `busy` counts those that may answer later, `after` keeps how many seconds a host asked for,
// and `slow` that one said we ask too much.
// A host that did not accept the key is not asked again, and one that asks for a long pause is left alone at once.
export const net = { lost: 0, busy: 0, tries: 3, after: 0, slow: false, refused: new Set() };
export async function get(url, { json = true, timeout = 30000, headers = {} } = {}) {
  const { host } = new URL(url); if (net.refused.has(host)) return null;
  for (let attempt = 1; ; attempt++) {
    let wait = 2000 * attempt;
    try {
      const r = await fetch(url, { headers: { "User-Agent": UA, ...headers }, signal: AbortSignal.timeout(timeout) });
      if (r.status === 429 || r.status >= 500) { const asked = Number(r.headers.get("retry-after")) || 0; net.after = Math.max(net.after, asked); wait = Math.max(wait, asked * 1000); if (r.status === 429) net.slow = true; }
      if (r.status === 429 || r.status >= 500) throw new Error(`HTTP ${r.status}`);
      if (r.status === 401 || r.status === 403) { net.lost++; if (r.status === 401) net.refused.add(host); console.warn(`  ${host}: refused (HTTP ${r.status})${r.status === 401 ? ". Check its key in .env" : ""}`); return null; }
      if (!r.ok) return null;
      if (!json) return Buffer.from(await r.arrayBuffer());
      const body = await r.json();
      if (body?.error) throw new Error(body.error.info ?? body.error.code ?? String(body.error)); // Commons says "too busy" in a good answer
      return body;
    } catch (e) {
      if (attempt >= net.tries || wait > 30000) { net.lost++; net.busy++; if (!net.quiet) console.warn(`  ${new URL(url).host}: ${e.message}`); return null; }
      await sleep(wait);
    }
  }
}

// ---------------------------------------------------------------- rights
// rank 0: public domain; 0.5: a collection offered for free use; 0.7: free in the US by its age; 1: CC BY or BY-SA (credit
// needed); 2: only the uploader says so; 9: unusable. Up to SURE is good enough to plan with.
export const SURE = 1;
const COLLECTIONS = ["prelinger", "usgovfilms", "FedFlix", "universal_newsreels", "nasa", "state-department"];
const freeByAge = (year, today = new Date().getFullYear()) => !!year && year <= today - 96; // published more than 95 years ago
export function licenceOf(item, today) {
  const url = String(item.licenseurl ?? "").toLowerCase(), rights = String(item.rights ?? "").toLowerCase(), cols = [].concat(item.collection ?? []), year = +item.year || null;
  if (/licenses\/by-nc|licenses\/by-nd/.test(url)) return { licence: "CC non-commercial/no-derivatives", rank: 9 };
  const kept = cols.some((c) => COLLECTIONS.includes(c)), open = /publicdomain|\/zero\//.test(url) || /public domain/.test(rights), by = /licenses\/by(-sa)?\//.test(url);
  if (open && kept) return { licence: "Public domain", rank: 0 };
  // Prelinger Archives films are offered for free reuse (the collection's own terms); say so, don't overclaim.
  if (cols.includes("prelinger")) return { licence: "Prelinger Archives (free reuse; check the item page)", rank: 0.5 };
  if (cols.includes("usgovfilms") && /national archives/i.test([].concat(item.creator ?? []).join(" "))) return { licence: "US National Archives (check the catalogue page)", rank: 0.5 };
  if (freeByAge(year, today)) return { licence: `Public domain in the US by age (${year})`, rank: 0.7 };
  if (by) return { licence: url.includes("by-sa") ? "CC BY-SA" : "CC BY", rank: kept ? 1 : 2 };
  if (open) return { licence: "Public domain, says the uploader", rank: 2 };
  return { licence: "Licence not stated", rank: 9 };
}

// ---------------------------------------------------------------- dates, and film that is not what it was
// Sound and colour say when a film can have been made: a "1912" film with sound is dated wrongly.
export function doubts({ year, sound, color, title = "", id = "" }) {
  const talks = /^(sd|sound|yes)$/i.test(String(sound ?? "")), colour = /^(c|colou?r)$/i.test(String(color ?? ""));
  if (year && ((year < 1927 && talks) || (year < 1935 && colour))) return `dated ${year} but has ${talks ? "sound" : "colour"}: the date is probably wrong`;
  if (/colou?ri[sz]ed|de-?oldify|up-?scaled|\b60 ?fps\b|[\W_]ai[\W_]/i.test(` ${title} ${id} `)) return "coloured or sharpened by software: not the film as it was";
  return "";
}

const STOP = new Set(["the", "and", "of", "in", "a", "on", "at", "to", "film", "footage", "video", "newsreel"]);
export const words = (s) => String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
export function score(query, c, years) {
  const q = words(query), t = new Set(words(`${c.title} ${c.description ?? ""} ${c.shotlist ?? ""}`));
  let s = q.filter((w) => t.has(w)).length / Math.max(1, q.length);
  if (years && c.year) s += c.year >= years[0] && c.year <= years[1] ? 0.5 : -0.5;
  return s - c.rank * 0.2;
}
const plain = (s) => [].concat(s ?? "").join(" ").replace(/<[^>]+>/g, " ").replace(/&[a-z]+;/g, " ").replace(/\s+/g, " ").trim();

// ---------------------------------------------------------------- sources
// Three searches: every query word within the collections whose rights are known, then only the first two (the subject)
// there, then every word anywhere; merged, unique. Only the most likely are opened for their files and shot list.
export async function internetArchive(query, years, { open: most = 10 } = {}) {
  const w = words(query), yr = years ? ` AND year:[${years[0]} TO ${years[1]}]` : "";
  const known = ` AND (licenseurl:*publicdomain* OR licenseurl:*zero* OR ${COLLECTIONS.map((c) => `collection:${c}`).join(" OR ")})`;
  const docs = new Map(), all = `(${w.join(" ")}) AND mediatype:movies${yr}`;
  for (const q of new Set([`${all}${known}`, `(${w.slice(0, 2).join(" ")}) AND mediatype:movies${yr}${known}`, all])) {
    const s = await get(`https://archive.org/advancedsearch.php?q=${encodeURIComponent(q)}&${["identifier", "title", "year", "licenseurl", "rights", "collection", "creator", "description"].map((f) => `fl[]=${f}`).join("&")}&rows=15&sort[]=downloads+desc&output=json`);
    for (const d of s?.response?.docs ?? []) if (!docs.has(d.identifier)) docs.set(d.identifier, d);
    await sleep(400);
  }
  const out = [], likely = [...docs.values()].map((d) => ({ d, lic: licenceOf(d) })).filter((x) => x.lic.rank < 9)
    .sort((a, b) => score(query, { ...b.d, year: +b.d.year, description: plain(b.d.description), rank: b.lic.rank }, years) - score(query, { ...a.d, year: +a.d.year, description: plain(a.d.description), rank: a.lic.rank }, years)).slice(0, most);
  for (const { d, lic } of likely) {
    const m = await get(`https://archive.org/metadata/${d.identifier}`);
    await sleep(400);
    // The smallest decent MP4 derivative (h.264), not the multi-gigabyte original.
    const mp4s = (m?.files ?? []).filter((f) => /\.mp4$/i.test(f.name) && f.size).map((f) => ({ ...f, size: +f.size, h: +(f.height ?? 0), len: +(f.length ?? 0) }));
    if (!mp4s.length) continue;
    const pick = mp4s.filter((f) => f.h >= 360).sort((a, b) => a.size - b.size)[0] ?? mp4s.sort((a, b) => b.size - a.size)[0];
    const len = pick.len || +(m.files.find((f) => +f.length)?.length ?? 0), year = +d.year || null;
    const warn = doubts({ year, sound: m.metadata?.sound, color: m.metadata?.color, title: d.title, id: d.identifier });
    out.push({ source: "Internet Archive", id: d.identifier, title: plain(d.title), year, description: plain(d.description).slice(0, 700), ...(m.metadata?.shotlist ? { shotlist: plain(m.metadata.shotlist).slice(0, 1600) } : {}), ...(d.creator ? { creator: plain(d.creator).slice(0, 80) } : {}),
      licence: lic.licence, rank: lic.rank + (warn ? 1 : 0), ...(warn ? { warning: warn } : {}), page: `https://archive.org/details/${d.identifier}`,
      url: `https://archive.org/download/${d.identifier}/${encodeURIComponent(pick.name)}`, mb: +(pick.size / 1048576).toFixed(1), seconds: Math.round(len) || null, height: pick.h || null });
  }
  return out;
}

const COMMONS = "https://commons.wikimedia.org/w/api.php?action=query&format=json", FILE_INFO = "&prop=imageinfo&iiprop=url|size|mime|extmetadata";
export const commonsVideo = async (query) => commonsFilms(await get(`${COMMONS}&generator=search&gsrnamespace=6&gsrlimit=10&gsrsearch=${encodeURIComponent(`${words(query).join(" ")} filetype:video`)}${FILE_INFO}`));
function commonsFilms(r) {
  const out = [];
  for (const p of Object.values(r?.query?.pages ?? {})) {
    const ii = p.imageinfo?.[0], m = ii?.extmetadata ?? {};
    if (!ii || !/^(video|application\/ogg)/.test(ii.mime ?? "video") || (ii.mime === "application/ogg" && !ii.height)) continue; // an ogg without a picture is sound
    const lic = m.LicenseShortName?.value ?? "";
    const rank = /public domain|cc0|no restrictions/i.test(lic) ? 0 : /^cc by(-sa)? /i.test(lic + " ") && !/nc|nd/i.test(lic) ? 1 : 9;
    if (rank >= 9) continue;
    const of = (k) => plain(m[k]?.value), title = p.title.replace(/^File:/, "").replace(/\.\w{3,4}$/, "");
    // The day it was put on the site is not the year of the film.
    const year = +((of("DateTimeOriginal").match(/\b(1[89]\d\d|20\d\d)\b/) ?? title.match(/\b(1[89]\d\d|20\d\d)\b/))?.[1] ?? 0) || null, warn = doubts({ year, title });
    out.push({ source: "Wikimedia Commons", id: p.title, title, year, description: of("ImageDescription").slice(0, 700), licence: lic, rank: rank + (warn ? 1 : 0), ...(warn ? { warning: warn } : {}), artist: of("Artist").slice(0, 80),
      page: ii.descriptionurl, url: ii.url, mb: +(ii.size / 1048576).toFixed(1), seconds: Math.round(ii.duration ?? +(m.Duration?.value ?? 0)) || null, height: ii.height || null });
  }
  return out;
}

// May a program fetch this file? Its host says so in robots.txt, which is asked before anything else of that host. A host that
// will not even show it, or does not answer, is taken to mean no.
const ROBOTS = new Map();
export function allowed(robots, pathname) {
  const rules = []; let mine = false, naming = false;
  for (const line of robots.split(/\r?\n/)) {
    const m = line.replace(/#.*/, "").match(/^\s*([\w-]+)\s*:\s*(.*?)\s*$/); if (!m) continue;
    const k = m[1].toLowerCase();
    if (k === "user-agent") { if (!naming) mine = false; naming = true; if (m[2] === "*") mine = true; continue; }
    naming = false; if (mine && (k === "allow" || k === "disallow") && m[2]) rules.push({ ok: k === "allow", at: m[2] });
  }
  const fits = (at) => new RegExp(`^${at.replace(/[.+?^{}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\$(?!$)/g, "\\$")}`).test(pathname);
  const best = rules.filter((r) => fits(r.at)).sort((a, b) => b.at.length - a.at.length || b.ok - a.ok)[0];
  return best ? best.ok : true;
}
async function mayFetch(url) {
  const { origin, pathname, search } = new URL(url);
  if (!ROBOTS.has(origin)) ROBOTS.set(origin, await fetch(`${origin}/robots.txt`, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }).then(async (r) => (r.ok ? await r.text() : [404, 410].includes(r.status) ? "" : null), () => null));
  const rules = ROBOTS.get(origin); return rules !== null && allowed(rules, pathname + search);
}

// Europeana: the film of European museums, archives and broadcasters, most of it catalogued in the language of its country.
// Needs a free key (EUROPEANA_API_KEY); without one it is not searched. Only film that is free to reuse is asked for, and
// only where the file itself is named: many records lead to a player on somebody's page, which is no use here. Where the
// archive does not want programs to fetch its files, the film is marked `by_hand`: you download it from its page.
const europeanaKey = () => keyOf("EUROPEANA_API_KEY");
const OPEN = [[/publicdomain\/(mark|zero)\//, "Public domain", 0], [/licenses\/by\/([\d.]+)/, "CC BY", 1], [/licenses\/by-sa\/([\d.]+)/, "CC BY-SA", 1]];
export async function europeana(query, years, { key = europeanaKey(), open: most = 10 } = {}) {
  if (!key || !words(query).length) return [];
  const at = "https://api.europeana.eu/record/v2", headers = { "X-Api-Key": key }, list = (x) => [].concat(x ?? []), all = (x) => Object.entries(x ?? {}).sort(([a], [b]) => (b === "en") - (a === "en")).flatMap(([, v]) => list(v));
  const ask = async (...more) => (await get(`${at}/search.json?${new URLSearchParams([["query", words(query).join(" AND ")], ["qf", "TYPE:VIDEO"], ...more, ["reusability", "open"], ["media", "true"], ["rows", "30"], ["profile", "rich"]])}`, { headers }))?.items ?? [];
  // Half of it, the Dutch newsreels, has its date elsewhere than in the year that can be searched by: so once with the years,
  // and once without for what gives none.
  const dated = years ? await ask(["qf", `YEAR:[${years[0]} TO ${years[1]}]`]) : [], rest = (await ask()).filter((i) => !years || !list(i.year).length), items = new Map([...dated, ...rest].map((i) => [i.id, i])), out = [];
  for (const i of items.values()) {
    if (out.length >= most) break;
    const url = list(i.edmIsShownBy)[0] ?? "", right = OPEN.find(([re]) => re.test(list(i.rights)[0] ?? "")); if (!/^https?:/.test(url) || !right) continue;
    await sleep(200);
    const o = (await get(`${at}${i.id}.json`, { headers }))?.object; if (!o) continue;
    const f = (o.aggregations ?? []).flatMap((a) => a.webResources ?? []).find((w) => w.about === url) ?? {}, proxies = o.proxies ?? [];
    let mime = f.ebucoreHasMimeType ?? "", bytes = Number(f.ebucoreFileByteSize) || 0;
    if (mime ? !/^video\//.test(mime) || /mpegurl|dash/i.test(mime) : !/\.(mp4|m4v|mov|webm|ogv|ogg|mpe?g|avi|mkv)$/i.test(new URL(url).pathname)) continue;
    // The years the record gives for the making of it; failing that, for its release. If they disagree, which is the film's and
    // which the print's is not known.
    const when = (...keys) => [...new Set([...keys.includes("year") ? list(i.year) : [], ...proxies.flatMap((p) => keys.flatMap((k) => all(p[k])))].flatMap((x) => [...String(x).matchAll(/(?<!\d)(1[89]\d\d|20\d\d)(?!\d)/g)].map((m) => +m[1])))].sort((a, b) => a - b);
    const made = when("year", "dctermsCreated"), said = made.length ? made : when("dctermsIssued", "dcDate"), unsure = said.length > 1 && said.at(-1) - said[0] > 1, year = unsure ? null : said[0] ?? null;
    if (years && year && (year < years[0] || year > years[1])) continue;
    const by_hand = !(await mayFetch(url));
    if (!by_hand && !bytes) { const h = await fetch(url, { method: "HEAD", headers: { "User-Agent": UA }, signal: AbortSignal.timeout(15000) }).catch(() => null); if (h?.ok) { mime ||= h.headers.get("content-type") ?? ""; bytes = Number(h.headers.get("content-length")) || 0; } if (mime && !/^(video|application)\//.test(mime)) continue; }
    const titles = list(i.title).map(plain), title = titles[0] ?? "", who = plain(list(i.dataProvider)[0]).slice(0, 80), version = list(i.rights)[0].match(right[0])?.[1], warn = unsure ? `the catalogue gives several dates (${said.join(", ")})` : doubts({ year, title });
    const told = [...new Set([...titles.slice(1), ...proxies.flatMap((p) => all(p.dcDescription)), ...list(i.dcDescription)].map(plain))].filter((x) => x && !/^https?:/.test(x)).join(" ");
    out.push({ source: "Europeana", id: i.id, title, year, description: told.slice(0, 1600), creator: who, artist: who,
      licence: `${right[1]}${right[2] && version ? ` ${version}` : ""}`, rank: right[2] + (warn ? 1 : 0), ...(warn ? { warning: warn } : {}), ...(by_hand ? { by_hand } : {}), page: String(i.guid ?? `https://www.europeana.eu/item${i.id}`).split("?")[0], // without what it adds about who asked
      ...(list(i.edmIsShownAt)[0] ? { at: list(i.edmIsShownAt)[0] } : {}), url, mb: bytes ? +(bytes / 1048576).toFixed(1) : null, seconds: Math.round(Number(f.ebucoreDuration ?? f.duration) / 1000) || null, height: Number(f.ebucoreHeight) || null }); // in milliseconds; the documentation calls it "duration"
  }
  return out;
}

// Where film is looked for now, and what would add more.
export const sources = () => ["Internet Archive", "Wikimedia Commons", ...(europeanaKey() ? ["Europeana"] : [])];
const ASK = { "Internet Archive": internetArchive, "Wikimedia Commons": commonsVideo, Europeana: europeana };
// `shut`: the archives that are not asked further in this round: at once when one says that we ask too much, and after two
// searches in a row without an answer. Asking a busy one harder does not help it, or us.
const SHUT = 2;
const ask = async (source, query, years, shut) => { net.slow = false; const was = net.busy, got = await ASK[source](query, years), ok = net.busy === was; shut[source] = ok ? 0 : net.slow ? SHUT : (shut[source] ?? 0) + 1; return { got, ok }; };
// `busy` hears of a search an archive had no time for: { query, source }, to be asked again later. One caller hands the same
// `shut` to all its searches.
export async function searchFilm(query, years, { most = 8, busy = () => {}, shut = {} } = {}) {
  const was = net.busy, all = [];
  for (const source of sources()) {
    if ((shut[source] ?? 0) >= SHUT) { busy({ query, source }); continue; }
    const { got, ok } = await ask(source, query, years, shut); all.push(...got); if (!ok) busy({ query, source });
  }
  await sleep(was === net.busy ? 500 : 1500);
  return rank(query, years, all).slice(0, most);
}
// The searches that got no answer, asked again with longer and longer pauses, about five minutes in all (seconds;
// ARCHIVE_WAITS="10,20" sets others). `waiting`: [{ query, source, years }]; `take` gets what is found. Returns what still
// has no answer. An archive that asks for a pause longer than two minutes is left alone.
export const WAITS = (process.env.ARCHIVE_WAITS ?? "15,30,60,90,105").split(",").map(Number).filter((n) => n >= 0);
const PATIENCE = 120;
export async function askAgain(waiting, take, waits = WAITS) {
  let left = waiting; const tries = net.tries; net.tries = 1; net.quiet = true;
  try {
    for (const wait of waits) {
      if (!left.length || net.after > PATIENCE) break;
      const pause = Math.max(wait, net.after), who = [...new Set(left.map((w) => w.source))].join(" and "); net.after = 0;
      console.log(`  ${who} had no time for ${left.length} search${left.length > 1 ? "es" : ""}; asking again${pause ? ` in ${pause} seconds` : ""}`); await sleep(pause * 1000);
      const still = [], shut = {};
      for (const w of left) {
        if ((shut[w.source] ?? 0) >= SHUT) { still.push(w); continue; }
        const { got, ok } = await ask(w.source, w.query, w.years, shut);
        if (ok) take(w, rank(w.query, w.years, got)); else still.push(w);
        await sleep(1200);
      }
      left = still;
    }
  } finally { net.tries = tries; net.quiet = false; }
  return left;
}
// Commons also files its film in lists by subject ("Videos of ..."), and gives those out when its search has no time. Read when
// a search got no answer: slowly, one request every PAUSE seconds (ARCHIVE_PAUSE), and no further once Commons asks us to stop.
// A list is not a search: film that is filed elsewhere is missed, so what was looked up this way is told apart (`listed`).
// Gives { listed, left }: the searches whose lists were read, or have none, and those that still have no answer at all.
const PAUSE = Number(process.env.ARCHIVE_PAUSE ?? 5), FILM = /\.(webm|og[gv]|mpe?g)$/i, once = (list) => [...new Set(list)], cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// Reads the lists of Commons, for film here and for photos in tools/assets/lists.mjs. `shut()`: it asked us to stop, or no longer answers.
export const AT_ONCE = 50;
export function commonsLists() {
  const read = new Map(); let shut = false;
  const say = async (q) => { for (const wait of shut ? [] : [PAUSE, PAUSE * 12]) { await sleep(Math.max(wait, net.after) * 1000); net.after = 0; const r = await get(COMMONS + q); if (r) return r; if (net.after > PATIENCE) break; } shut = true; return null; };
  const batches = async (names, q) => { const out = []; for (let i = 0; i < names.length && !shut; i += AT_ONCE) out.push(await say(`${q}&titles=${encodeURIComponent(names.slice(i, i + AT_ONCE).join("|"))}`)); return out.flatMap((r) => (r ? [r] : [])); };
  return { say, batches, read, shut: () => shut,
    // Which of these lists exist and hold something.
    there: async (names) => new Set((await batches(once(names).map((n) => `Category:${n}`), "&prop=categoryinfo")).flatMap((r) => Object.values(r.query?.pages ?? {})).filter((p) => p.categoryinfo?.size > 0).map((p) => p.title.slice(9))),
    // What stands in one: files and the lists under it. Asked for once.
    open: async (name) => { if (!read.has(name)) { const r = await say(`&list=categorymembers&cmtype=file|subcat&cmlimit=500&cmtitle=${encodeURIComponent(`Category:${name}`)}`); if (!r) return { files: [], under: [] };
      const all = (r.query?.categorymembers ?? []).map((m) => m.title); read.set(name, { files: all.filter((t) => t.startsWith("File:")), under: all.filter((t) => t.startsWith("Category:")).map((t) => t.slice(9)) }); } return read.get(name); } };
}
// While a list is read every request is made once and quietly: the reader above does the waiting.
export async function quietly(work) { const { tries } = net; net.tries = 1; net.quiet = true; try { return await work(); } finally { net.tries = tries; net.quiet = false; } }
export async function fromLists(waiting, take) {
  const mine = waiting.filter((w) => w.source === "Wikimedia Commons" && !w.query.includes("|")); if (!mine.length || net.slow || net.after > PATIENCE) return { listed: [], left: waiting };
  const { batches, there: exist, open, read, shut } = commonsLists();
  return quietly(async () => {
    console.log("  The search of Wikimedia Commons does not answer; reading its lists by subject instead, which takes a few minutes");
    // The name a thing goes by: Wikipedia sends "Idlewild Airport" on to "John F. Kennedy International Airport", and Commons files by that.
    const asked = once(mine.map((w) => cap(w.query))), wiki = await get(`https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&titles=${encodeURIComponent(asked.slice(0, AT_ONCE).join("|"))}`);
    const goes = Object.fromEntries([...(wiki?.query?.normalized ?? []), ...(wiki?.query?.redirects ?? [])].map((x) => [x.from, x.to])), named = (n) => { for (let i = 0; i < 3 && goes[n]; i++) n = goes[n]; return n; };
    const listsOf = (w) => once([cap(w.query), named(cap(w.query))]).flatMap((n) => [`Videos of ${n}`, `Videos of the ${n}`, n]);
    const there = await exist(mine.flatMap(listsOf));
    // What stands in a list, and in the lists of film under it.
    const filmLists = async (name) => [name, ...(await open(name)).under.filter((t) => /^(videos|films|newsreels)\b/i.test(t)).slice(0, 3)];
    const of = new Map(); for (const w of mine) { const got = new Map(); for (const name of listsOf(w).filter((n) => there.has(n))) for (const l of await filmLists(name)) for (const t of (await open(l)).files) if (FILM.test(t) && !got.has(t)) got.set(t, l);
      // Of a long list, the films whose title names a fitting year first.
      const fits = (t) => (w.years && [...t.matchAll(/\b(1[89]\d\d|20\d\d)\b/g)].some((m) => +m[1] >= w.years[0] && +m[1] <= w.years[1]) ? 0 : 1); of.set(w, [...got].sort(([a], [b]) => fits(a) - fits(b)).slice(0, AT_ONCE)); }
    const films = new Map((await batches(once([...of.values()].flat().map(([t]) => t)), FILE_INFO)).flatMap(commonsFilms).map((c) => [c.id, c]));
    for (const [w, titles] of of) take(w, rank(w.query, w.years, titles.flatMap(([t, l]) => (films.has(t) ? [{ ...films.get(t), filed: l }] : []))));
    console.log(`  ${read.size} list${read.size === 1 ? "" : "s"} read, ${films.size} film${films.size === 1 ? "" : "s"} in ${read.size === 1 ? "it" : "them"}${shut() ? "; Commons asked us to stop before the end" : ""}`);
    return shut() ? { listed: [], left: waiting } : { listed: mine, left: waiting.filter((w) => !mine.includes(w)) };
  });
}
export const rank = (query, years, list) => list.map((c) => ({ ...c, score: +score(query, c, years).toFixed(2) })).sort((a, b) => b.score - a.score);
// Does its record speak of what was looked for? An archive also answers with whatever has the words somewhere out of sight.
// What Commons itself filed under the subject does, in whatever language it is described.
export const near = (c, queries) => !!c.filed || queries.some((q) => { const w = words(q), t = new Set(words(`${c.title} ${c.description ?? ""} ${c.shotlist ?? ""}`)); return w.length > 0 && w.filter((x) => t.has(x)).length / w.length > 0.5; });

// ---------------------------------------------------------------- what may be planned with
const bare = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter(Boolean).join(" ");
const record = (c) => ` ${bare(`${c.title} ${c.description ?? ""} ${c.shotlist ?? ""} ${c.filed ?? ""}`)} `;

// The years a film may be from: its date, and any other its title names.
const yearsOf = (c) => (c.year ? [...new Set([c.year, ...[...c.title.matchAll(/(?<!\d)(1[89]\d\d|20\d\d)(?!\d)/g)].map((m) => +m[1]).filter((y) => Math.abs(y - c.year) > 1)])].sort((a, b) => a - b) : []);

// What is wrong with a film before anybody reads what it shows; "" if nothing is.
export function unfit(c, years) {
  if (c.warning) return c.warning;
  if (c.rank > SURE) return `its rights are not proven (${c.licence.toLowerCase()})`;
  if (!c.year) return "the catalogue gives no date";
  const made = yearsOf(c);
  if (made.at(-1) - made[0] > 5) return `its title says ${made.filter((y) => y !== c.year).join(", ")} and its date ${c.year}`;
  if (years && !made.some((y) => y >= years[0] && y <= years[1])) return `made in ${made.join(" or ")}, outside ${years.join(" to ")}`;
  if (!c.mb && !c.by_hand) return "its size is not known";
  if (c.mb > MAX_FILM_MB && !c.by_hand) return `${Math.round(c.mb)} MB, more than the ${MAX_FILM_MB} that may be fetched`;
  if (c.height && c.height < 240) return "the picture is too small";
  if (c.seconds && c.seconds < 6) return "only a few seconds long";
  return "";
}

// "Period film: canal locks, Gatun, 1912". Said in the catalogue's own words; a name it does not use is left out.
function labelOf(c, r, place, when) {
  const said = bare(r.name).split(" ").filter(Boolean), name = said.length && said.length <= 6 && said.every((w) => record(c).includes(` ${w} `)) ? r.name.trim() : "", twice = (x) => name && ` ${bare(name)} `.includes(` ${bare(x)} `);
  return `Period film${name ? ": " : ", "}${[name, twice(place) ? "" : place, twice(when) ? "" : when].filter(Boolean).join(", ")}`;
}

const EACH = 2;                  // films kept for one subject
const LONG = 120, TIMES = 3;     // a reel this long (seconds) can give this many shots, each from another part
// `subjects`: [{ id, subject, year (of the event, or null), years: [from, to], line_ids, found: [film] }]; `read`: what the
// model made of each film, [{ subject, film (its place in found), shows: event|period|staged|other, quote, place, what }].
// Gives the films that may be used, the ones left out with the reason, and the subjects nothing was found for.
// `was`: the films of an earlier search, which keep their names, since shots go by them. `waiting` of a subject: how many of
// its searches got no answer, so that nobody calls it empty.
export function settleFilm(subjects, read, was = []) {
  const films = [], left_out = [], none = [], named = (p) => /^(?!The\b)\p{Lu}/u.test(p) && p.split(/\s+/).length <= 4; // "Gatun", not "the countryside along the canal"
  for (const s of subjects) {
    const mine = read.filter((r) => r.subject === s.id); let n = 0;
    const no = (c, why) => left_out.push({ subject: s.subject, title: c.title, year: c.year, page: c.page, why });
    for (const r of mine) {
      const c = s.found[r.film]; if (!c) continue;
      const made = yearsOf(c); // more than one: it is from one or the other, so the label gives both, and it is no event
      const quote = bare(r.quote), why = unfit(c, s.years) || (r.shows === "staged" ? "acted for the camera, not the real thing" : r.shows === "other" ? r.what || "it shows something else" : quote.split(" ").length < 2 || !record(c).includes(` ${quote} `) ? "the catalogue does not say it shows this" : "");
      if (why) { if (!films.some((f) => f.film.url === c.url)) no(c, why); continue; }
      const kind = r.shows === "event" && s.year && made.length === 1 && c.year >= s.year && c.year <= s.year + 1 ? "event" : "period", twin = films.find((f) => f.film.url === c.url);
      // One film can serve two subjects: it is kept once, for the lines of both, unless it is the event of only one of them.
      if (twin) { if (twin.kind === kind && kind === "period") { twin.line_ids = [...new Set([...twin.line_ids, ...s.line_ids])]; n++; } continue; }
      if (n >= EACH) { no(c, "two better ones were found"); continue; }
      const place = named(r.place.trim()) && record(c).includes(` ${bare(r.place)} `) ? r.place.trim() : "", when = made.length > 1 ? `${made[0]} to ${made.at(-1)}` : `${c.year}`;
      n++;
      films.push({ id: `A${films.length + 1}`, subject: s.subject, line_ids: [...s.line_ids], kind, year: c.year, place, label: kind === "event" ? `Filmed in ${c.year}` : labelOf(c, r, place, when),
        what: r.what.trim(), quote: r.quote.trim(), query: s.query, years: s.years, shots: (c.seconds ?? 0) >= LONG ? TIMES : 1, film: c });
    }
    if (!n) none.push({ subject: s.subject, why: s.waiting ? `not known yet: ${s.waiting} of its searches got no answer` : s.found.length ? "nothing that was found could be used" : s.listed ? "nothing in the lists of Wikimedia Commons, whose search did not answer, or in the other archives" : "the archives have nothing on it", ...(s.waiting ? { waiting: s.waiting } : {}) });
  }
  const named_ = Object.fromEntries(was.map((f) => [f.film.url, f.id])); let last = Math.max(0, ...was.map((f) => +f.id.slice(1)));
  for (const f of films) f.id = named_[f.film.url] ?? `A${was.length ? ++last : f.id.slice(1)}`;
  return { films, left_out: left_out.filter((x) => !films.some((f) => f.film.page === x.page)), none };
}

// Each film is offered to one chapter, the one that says most about it, so that two chapters planned at once cannot take the
// same one.
export function chapterOf(film, lines) {
  const n = {}; for (const id of film.line_ids) { const c = lines.find((l) => l.id === id)?.chapter; if (c) n[c] = (n[c] ?? 0) + 1; }
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
}
// What a scene carries when it plays a film that was found: the photo stays under it until the film is here.
export const filmFields = (f) => ({ footage_film: f.id, footage_query: f.query, footage_years: f.years });
export const uses = (scenes, id) => scenes.filter((s) => s.footage_film === id).length;
export const spare = (films, scenes) => films.filter((f) => uses(scenes, f.id) < f.shots);

// The target for archive film follows what was found. Less than the target: what cannot be filled goes to the other kinds.
// More: film gets up to twice its share, out of the others, since nothing proves a story like the real thing. A share you
// named yourself (footage=5) is never raised.
export const filmMost = (mix) => ("footage" in (mix.set ?? {}) ? mix.shares.footage : Math.min(50, mix.shares.footage * 2));
export function fitFilm(mix, films, seconds, sceneLen = 7) {
  const can = +(films.reduce((n, f) => n + f.shots, 0) * sceneLen * 100 / Math.max(1, seconds)).toFixed(1), was = mix.shares.footage, now = Math.min(can, filmMost(mix));
  if (now === was || was >= 100) return mix;
  return { ...withFilm(mix, now), ...(now > was ? { own: mix.shares } : {}) };
}
const withFilm = (mix, now) => { const k = (100 - now) / (100 - mix.shares.footage); return { ...mix, shares: Object.fromEntries(Object.entries(mix.shares).map(([n, v]) => [n, n === "footage" ? now : +(v * k).toFixed(1)])) }; };
// A raised share is room, not a duty: once the film is in the plan (`used` percent), what it did not take goes back to the
// other kinds, and film misses its target only below the share it had to begin with (`own`: the shares before).
export function filmPlaced(mix, used) {
  if (!mix?.own) return mix;
  const { own, ...m } = mix; return withFilm({ ...m, shares: own }, +Math.max(own.footage, Math.min(used, mix.shares.footage)).toFixed(1));
}
// Could a camera have been there at all? The last year the story speaks of.
export const lastYear = (texts) => Math.max(0, ...texts.flatMap((t) => [...String(t).matchAll(/\b(1[0-9]{3}|20[0-9]{2})\b/g)].map((m) => +m[1])));
