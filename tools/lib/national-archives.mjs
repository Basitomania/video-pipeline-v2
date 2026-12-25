// The catalogue of the US National Archives: photos and film of the US government, and much that it collected.
// Needs a free key (NATIONAL_ARCHIVES_API_KEY, from Catalog_API@nara.gov); without one it is not searched.
//
// The terms of its API ask that nothing it returns is stored, and its site asks programs to stay away from its pages and files. So:
//   kept      the number of a record, its address, and your pick. Nothing else reaches a file, a log or Claude
//   judged    title, date, description and rights are read while searching, by rule, and then forgotten
//   shown     the Studio asks for them again when you open Downloads (`lookUp`), and keeps them only while the page is open
//   fetched   nothing: you save the file from its page yourself (`by_hand`)
// The script agent does not search it: that keeps the record of every film as its proof.
import { keyOf } from "./keys.mjs";

export const NAME = "US National Archives", OPEN = "No known restrictions";
export const NOTICE = "This product uses the National Archives Catalog API but is not endorsed or certified by the National Archives and Records Administration.";
export const archivesKey = () => keyOf("NATIONAL_ARCHIVES_API_KEY");
const AT = "https://catalog.archives.gov", FIELDS = ["naId", "title", "productionDates", "coverageStartDate", "coverageEndDate", "useRestriction", "scopeAndContentNote", "digitalObjects.objectType", "digitalObjects.objectUrl", "digitalObjects.objectFileSize"].join(",");
const KIND = { photo: { material: "Photographs and other Graphic Materials", file: /image/i }, film: { material: "Moving Images", file: /mp4|audio\/visual|video/i } };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms)), PAUSE = Number(process.env.ARCHIVE_PAUSE ?? 5) * 200;

// null: no answer, which is not the same as nothing there. The key goes as a header, so it is in no address, log or error.
async function ask(params, key) {
  try {
    const r = await fetch(`${AT}/api/v2/records/search?${new URLSearchParams({ ...params, sourceIncludes: FIELDS })}`, { headers: { "x-api-key": key, "content-type": "application/json", "User-Agent": "video-pipeline-asset-search/1.0 (archive research for documentary editing)" }, signal: AbortSignal.timeout(30000) });
    if (!r.ok) { console.warn(`  ${NAME}: no answer (HTTP ${r.status})${r.status === 429 ? ". The key has 10,000 searches a month" : ""}`); return null; }
    const hits = (await r.json())?.body?.hits?.hits; return Array.isArray(hits) ? hits.map((h) => h._source?.record).filter(Boolean) : null;
  } catch (e) { console.warn(`  ${NAME}: no answer (${e.name === "TimeoutError" ? "it took too long" : "the connection failed"})`); return null; }
}
const plain = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), yearOf = (d) => Number(d?.year) || null;
// The years a record gives itself. The search also goes by the years of the series it stands in, which can be decades off.
const yearsOf = (r) => { const all = [...(r.productionDates ?? []), r.coverageStartDate, r.coverageEndDate].map(yearOf).filter(Boolean); return all.length ? [Math.min(...all), Math.max(...all)] : null; };
const read = (r, kind) => { const files = (r.digitalObjects ?? []).filter((o) => KIND[kind].file.test(o.objectType ?? "")), first = files[0]; return { naid: Number(r.naId), title: plain(r.title), description: plain(r.scopeAndContentNote), years: yearsOf(r), free: r.useRestriction?.status === "Unrestricted", files: files.length, url: first?.objectUrl, mb: first?.objectFileSize ? +(first.objectFileSize / 1048576).toFixed(1) : null }; };
export const pageOf = (naid) => `${AT}/id/${naid}`;
// What is kept of a record.
export const slim = (naid, kind) => ({ kind, source: NAME, naid, title: `National Archives Identifier ${naid}`, page: pageOf(naid), url: pageOf(naid), licence: OPEN, by_hand: true });

// `fits(record)` says how well one answers the search, 0 for not at all: { title, description, date }. `years`: the first and the
// last it may be from; a record without a date of its own is left out then. Gives what is kept of the best, or null without an answer.
export async function searchArchives(query, { kind = "photo", years = null, fits, most = 4, key = archivesKey() } = {}) {
  if (!key) return [];
  const words = query.replace(/\b(1[5-9]\d\d|20\d\d)s?\b/g, " ").replace(/[^\p{L}\p{N}\s-]/gu, " ").split(/\s+/).filter((w) => w.length > 1 && !/^(and|or|not|the|of|in|at|photo|photograph|portrait|sir)$/i.test(w)); if (!words.length) return [];
  await sleep(PAUSE);
  const got = await ask({ q: words.join(" "), typeOfMaterials: KIND[kind].material, levelOfDescription: "item", availableOnline: "true", limit: "50", ...(years ? { startDate: String(years[0]), endDate: String(years[1]) } : {}) }, key); if (!got) return null;
  return got.map((r) => read(r, kind)).filter((r) => r.naid && r.free && r.files && (!years || (r.years && r.years[0] >= years[0] && r.years[1] <= years[1])))
    .map((r) => ({ naid: r.naid, score: fits({ title: r.title, description: r.description, date: r.years ? `${r.years[0]}` : "" }) })).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, most).map((r) => slim(r.naid, kind));
}

// What the catalogue says of these records now, for a page that is open: { naid: { title, date, about, thumb, mb } }. Write it nowhere.
export async function lookUp(wanted, key = archivesKey()) {
  const out = {}; if (!key) return out;
  for (let i = 0; i < wanted.length; i += 50) {
    const some = wanted.slice(i, i + 50), got = await ask({ naId: some.map((w) => w.naid).join(","), limit: "50" }, key);
    for (const r of got ?? []) { const w = some.find((x) => x.naid === Number(r.naId)); if (!w) continue; const x = read(r, w.kind);
      out[x.naid] = { title: x.title, date: x.years ? [...new Set(x.years)].join(" to ") : null, about: x.description.slice(0, 300), mb: x.mb, thumb: w.kind === "photo" && /\.(jpe?g|png|gif)$/i.test(x.url ?? "") && x.url.startsWith(`${AT}/`) ? x.url : null }; }
  }
  return out;
}
