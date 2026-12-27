// The web pages Claude opened, as they reached it: projects/<p>/runs/pages/<sum>.json. They stay on this Mac (runs/ is in no Git
// repository). With them a program can look for a quotation itself, for free, instead of taking the researcher's or the checker's
// word for it. It says whether the words are on the page; whether they mean what the line says is the fact-checker's work.
//
// Why: in one check (Dec 2026) three pages were opened and their text was then lost in code the checker had written to read
// them. Eight right lines were left as "source not read", though the pages had come back with the answer.
//
//   { url, title, at, text, cut, error }   cut: it may go on after what we got. error: it did not open (then there is no text)
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// The same page, however its address is written.
export const addressOf = (u) => { try { const x = new URL(u), host = x.hostname.replace(/^www\./, ""); return { host, all: (host + x.pathname).replace(/\/+$/, "").toLowerCase() + x.search }; } catch { return { host: "", all: "" }; } };

// Every page asked for in an answer, whether it opened or not. `tokens`: how much of a page could reach us (lib.mjs WEB_FETCH). A
// token is about four letters; from two and a half on, the page may have been longer than what we have.
export function pagesIn(content, tokens = Infinity) {
  const back = Object.fromEntries((content ?? []).filter((b) => b.tool_use_id && /web_fetch/.test(b.type)).map((b) => [b.tool_use_id, b.content]));
  return (content ?? []).filter((b) => b.type === "server_tool_use" && b.name === "web_fetch" && b.input?.url).map((b) => {
    const r = back[b.id], doc = r?.content, src = doc?.source, text = src?.type === "text" ? String(src.data ?? "") : "";
    return { url: b.input.url, title: doc?.title ?? "", text, cut: text.length >= tokens * 2.5, error: /error/.test(r?.type ?? "") ? r.error_code ?? "error" : "" };
  });
}

const home = (project) => path.join(project, "runs", "pages"), nameOf = (url) => `${crypto.createHash("sha256").update(addressOf(url).all || String(url)).digest("hex").slice(0, 16)}.json`;
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };
// A page that opened once is not lost because it does not open the next time, and the longer copy is the better one.
export function keepPages(project, pages) {
  for (const p of pages) {
    if (!p.text && !p.error) continue; const f = path.join(home(project), nameOf(p.url)), had = read(f); if (had?.text && had.text.length >= p.text.length) continue;
    fs.mkdirSync(home(project), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify({ ...p, at: new Date().toISOString() })); fs.renameSync(`${f}.tmp`, f);
  }
}
export const pageAt = (project, url) => read(path.join(home(project), nameOf(url)));

// ---------------------------------------------------------------- is it there?
const said = new Map(); // a page is searched for many quotations, and tidying its words up is most of the work
const plain = (s) => { const t = String(s ?? ""); if (t.length < 2000) return tidy(t); if (!said.has(t)) { if (said.size > 300) said.clear(); said.set(t, tidy(t)); } return said.get(t); };
const tidy = (s) => String(s ?? "").replace(/\]\([^)\s]*\)/g, "] ").replace(/<[^<>]{1,200}>/g, " ").replace(/(\p{L})[-\u00ad]\n\s*(\p{Ll})/gu, "$1$2").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘'`]/g, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const wordsIn = (s) => plain(s).split(" ").filter(Boolean);
const LEAST = 3; // fewer words than this are found on any page
// The stretches of a fact's evidence that should be on the page word for word: as it stands, without what was left out ("...") or
// put in by the researcher ("[the treaty]"), and one by one where several are set side by side ("this / that"); and if it reads "He wrote "so" (S2). "And so" (S3)", what is between the marks.
const cutUp = (s) => s.split(/\.\.\.|…|\[[^\]]*\]|\s\/\s/).map((x) => x.trim()).filter((x) => wordsIn(x).length >= LEAST);
const quoted = (s) => [...String(s).replace(/[“”]/g, '"').matchAll(/"([^"]+)"/g)].flatMap((m) => cutUp(m[1]));
// "one phrase; another phrase" can be a list of phrases from one page: then each has to be on it, and one of them has to be long enough.
export function onPages(evidence, texts) {
  const hay = texts.map((t) => ` ${plain(t)} `), on = (h, x) => h.includes(` ${plain(x)} `), list = (x) => x.split(";").map((p) => p.trim()).filter((p) => wordsIn(p).length);
  const has = (x) => hay.some((h) => on(h, x) || (list(x).length > 1 && list(x).some((p) => wordsIn(p).length >= LEAST) && list(x).every((p) => on(h, p)))), whole = cutUp(String(evidence ?? "")); if (!whole.length) return { found: null, missing: [] };
  if (whole.every(has)) return { found: true, missing: [] };
  const parts = quoted(evidence), missing = (parts.length ? parts : whole).filter((x) => !has(x)); return { found: !missing.length, missing };
}
// A fact and the pages of its sources: "there" (its quotation is on them, or, `at`, on the page of another source of the sheet: one
// document is often printed in two places), "not" (they were read to the end and it is not), "shut" (none of them opened), or
// "unread" (nobody can say yet). `missing`: the words that were not found.
const ENOUGH = 8; // a shorter quotation can be on another page by chance
export function quoteOf(fact, sources, page, others = []) {
  const mine = sources.map((s) => page(s.url)), open = mine.filter((p) => p?.text), r = onPages(fact.evidence, open.map((p) => p.text));
  if (r.found) return { state: "there", missing: [] };
  const twin = r.found === false && wordsIn(fact.evidence).length >= ENOUGH && others.find((s) => !sources.some((m) => m.url === s.url) && page(s.url)?.text && onPages(fact.evidence, [page(s.url).text]).found);
  if (twin) return { state: "there", missing: [], at: twin.id };
  if (r.found === false && open.length && mine.every((p) => p?.text && !p.cut)) return { state: "not", missing: r.missing };
  return { state: mine.length && mine.every((p) => p?.error && !p.text) ? "shut" : "unread", missing: [] };
}
// { F1: { state, missing, at } } for the whole fact sheet. A film whose pages were not kept says "unread" everywhere.
export function quotesOf(project, { facts = [], sources = [] }) {
  if (!fs.existsSync(home(project))) return Object.fromEntries(facts.map((f) => [f.id, { state: "unread", missing: [] }]));
  const src = Object.fromEntries(sources.map((s) => [s.id, s])), had = new Map(), page = (url) => { if (!had.has(url)) had.set(url, pageAt(project, url)); return had.get(url); }, others = sources.filter((s) => s.kind !== "other");
  return Object.fromEntries(facts.map((f) => [f.id, quoteOf(f, (f.source_ids ?? []).map((id) => src[id]).filter(Boolean), page, others)]));
}
// What to say about the quotations the film rests on: [{ state, fact, text }]. Nothing for a film whose pages were not kept.
export function quoteNotes(project, sheet, used) {
  const q = quotesOf(project, sheet), of = (state) => sheet.facts.filter((f) => used.has(f.id) && q[f.id].state === state), src = Object.fromEntries(sheet.sources.map((s) => [s.id, s]));
  return [...of("not").map((f) => ({ state: "not", fact: f.id, text: `${f.id}: its quotation is not on the page of ${f.source_ids.join(", ")} as it is written here. Not found: “${q[f.id].missing[0].slice(0, 160)}”` })),
    ...of("shut").map((f) => ({ state: "shut", fact: f.id, text: `${f.id} rests only on ${f.source_ids.map((s) => `${s} (${src[s]?.url ?? "no address"})`).join(", ")}, which would not open for Claude. Open it yourself, or find the same words somewhere that opens` }))];
}
