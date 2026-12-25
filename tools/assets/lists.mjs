// Photos from the lists Wikimedia Commons keeps by subject, for when its search does not answer. A search takes any words; a list
// has to be asked for by its name. So the names are taken out of the search words ("John Hay portrait 1903" -> "John Hay"), Wikipedia
// says which of them it knows and what they are properly called, and Commons' lists of those are read. Nothing is downloaded.
//
// Two people can share a name. So a part of a name that Wikipedia knows is not followed ("Hay" of "John Hay"), nor one that stands
// for several things, and every photo keeps the name of its list (`filed`), for you to see who Commons says it is.
import { AT_ONCE, commonsLists, get, quietly } from "../lib/archive-film.mjs";

const once = (list) => [...new Set(list)], cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), sleep = (s) => new Promise((ok) => setTimeout(ok, s * 1000));
const PAUSE = Number(process.env.ARCHIVE_PAUSE ?? 5), PHOTO = /\.(jpe?g|png|webp|tiff?)$/i, LISTS = 6, FEW = 10;
const fold = (x) => x.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
export const yearIn = (s) => Number((String(s).match(/\b(1[5-9]\d\d|20\d\d)\b/) ?? [])[1]) || null;

// The names a search may hold, longest first: every run of words from one with a capital to another, and all of it without the
// year. One word alone only when it is all capitals ("NATO"): others stand for too much.
export function namesIn(query) {
  const w = query.replace(/\b(1[5-9]\d\d|20\d\d)s?\b/g, " ").split(/[\s,]+/).filter(Boolean), name = (x) => /\p{Lu}/u.test(x), out = w.length > 1 ? [w.join(" ")] : [];
  for (let n = w.length; n > 0; n--) for (let i = 0; i + n <= w.length; i++) if (n > 1 ? name(w[i]) && name(w[i + n - 1]) : /^\p{Lu}{3,}$/u.test(w[i])) out.push(w.slice(i, i + n).join(" "));
  return once(out);
}
const within = (a, b) => a !== b && ` ${b} `.includes(` ${a} `);
// The names worth following: not a part of a longer one that is known.
export const worth = (names, known) => names.filter((n) => known(n) && !names.some((m) => within(n, m) && known(m)));

// What Wikipedia knows of each name: { page: its proper name, list: its list on Commons, vague: it stands for several things }.
async function known(names) {
  const out = new Map();
  for (let i = 0; i < names.length; i += AT_ONCE) {
    const r = await get(`https://en.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageprops&ppprop=wikibase_item|disambiguation&titles=${encodeURIComponent(names.slice(i, i + AT_ONCE).map(cap).join("|"))}`); await sleep(PAUSE / 5);
    if (!r) return null; // without it nobody knows who shares a name
    const goes = Object.fromEntries([...(r?.query?.normalized ?? []), ...(r?.query?.redirects ?? [])].map((x) => [x.from, x.to])), pages = Object.fromEntries(Object.values(r?.query?.pages ?? {}).filter((p) => !("missing" in p)).map((p) => [p.title, p]));
    for (const n of names.slice(i, i + AT_ONCE)) { let t = cap(n); for (let k = 0; k < 3 && goes[t]; k++) t = goes[t]; if (pages[t]) out.set(n, { page: t, item: pages[t].pageprops?.wikibase_item, vague: "disambiguation" in (pages[t].pageprops ?? {}) }); }
  }
  // Wikidata gives the list on Commons where that has another name than the article.
  const items = once([...out.values()].filter((x) => x.item && !x.vague).map((x) => x.item));
  for (let i = 0; i < items.length; i += AT_ONCE) {
    const r = await get(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&props=sitelinks&sitefilter=commonswiki&ids=${encodeURIComponent(items.slice(i, i + AT_ONCE).join("|"))}`); await sleep(PAUSE / 5);
    for (const x of out.values()) { const t = r?.entities?.[x.item]?.sitelinks?.commonswiki?.title; if (t?.startsWith("Category:")) x.list = t.slice(9); }
  }
  return out;
}

// `searches`: the search words. `info`: what to ask of each file. Gives { found, shut }: for each search whose lists were read its
// files, as Commons gives them, with `filed` (the list) and `named` (the words that led there); `shut`: Commons stopped answering,
// and a search that is not in `found` was not looked up.
export const photosFromLists = (searches, info) => quietly(async () => {
  const lists = commonsLists(), names = new Map(once(searches).map((q) => [q, namesIn(q)])), wiki = await known(once([...names.values()].flat())), found = new Map();
  if (!wiki) return { found, shut: true, read: 0 };
  const called = (n) => (wiki.get(n)?.vague ? [] : once([wiki.get(n)?.list, wiki.get(n)?.page, cap(n)].filter(Boolean)));
  const there = await lists.there([...names.values()].flat().flatMap(called)), follow = new Map([...names].map(([q, all]) => [q, worth(all, (n) => wiki.has(n) || called(n).some((x) => there.has(x)))]));
  // Of a subject with many photos Commons keeps those of one year, and the portraits, in lists of their own.
  const closer = (q, n) => { const y = yearIn(q), at = y && [`${y}`, `the ${Math.floor(y / 10)}0s`]; return [...(y ? [`${n} in ${at[0]}`, `${at[0]} in ${n}`, `${at[0]} in the ${n}`, `${n} in ${at[1]}`] : []), `Photographs of ${n}`, `Portraits of ${n}`]; };
  const main = (n) => called(n).filter((x) => there.has(x));
  const more = lists.shut() ? new Set() : await lists.there([...follow].flatMap(([q, all]) => all.flatMap((n) => called(n).flatMap((x) => closer(q, x)))));
  const picked = new Map(); let nth = 0;
  for (const [q, all] of follow) {
    if (lists.shut()) break;
    if (nth && nth % 10 === 0) console.log(`  ${nth} of ${follow.size} searches looked up, ${lists.read.size} lists read`); nth++;
    const got = new Map(), y = yearIn(q), near = (s) => { const at = yearIn(s); return y && at ? (Math.abs(at - y) <= 3 ? 2 : -1) : 0; };
    const mine = all.flatMap((n) => [...called(n).flatMap((x) => closer(q, x)).filter((x) => more.has(x)), ...main(n)].map((list) => ({ list, n }))).slice(0, LISTS);
    // Under a list: those of about that year, and where it holds few photos itself, the first of the others too.
    const below = async (list) => { const { files, under } = await lists.open(list), then = under.filter((u) => near(u) > 0).slice(0, 2); return files.filter((t) => PHOTO.test(t)).length < FEW ? once([...then, ...under]).slice(0, 4) : then; };
    for (const { list, n } of mine) for (const l of [list, ...await below(list)]) for (const t of (await lists.open(l)).files) if (PHOTO.test(t) && !got.has(t)) got.set(t, { filed: l, named: n });
    if (lists.shut()) break;
    // Of a long list, the files whose title says most of what was asked.
    const w = q.split(/[\s,]+/).map(fold).filter((x) => x.length > 2), says = (t) => w.filter((x) => fold(t).includes(x)).length + near(t);
    picked.set(q, [...got].sort(([a], [b]) => says(b) - says(a)).slice(0, AT_ONCE));
  }
  const files = new Map((await lists.batches(once([...picked.values()].flat().map(([t]) => t)), info)).flatMap((r) => Object.values(r.query?.pages ?? {})).map((p) => [p.title, p]));
  // A search counts as looked up only when all its files were asked about.
  for (const [q, all] of picked) if (all.every(([t]) => files.has(t))) found.set(q, all.map(([t, by], i) => ({ ...files.get(t), index: i, ...by })));
  return { found, shut: lists.shut(), read: lists.read.size };
});
