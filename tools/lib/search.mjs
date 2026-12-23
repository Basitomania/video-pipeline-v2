// The main search phrase of a film: the 2 to 4 words someone who wants this story types into YouTube. YouTube matches a search
// with the title, the description and what the video says, so the phrase belongs early in one title and in the first lines.
//
//   projects/<p>/upload.json   { search: { phrase, why } }   the script agent's choice
//   projects/<p>/search.json   { phrase, at }                yours, which wins and outlives a new package
//
// YouTube gives programs no list of searches. The ones here are from the files you took from Google Trends (tools/lib/rising.mjs).
import fs from "node:fs";
import path from "node:path";
import { loadRising } from "./rising.mjs";

export class SearchError extends Error {}
export const EARLY = 30, HOOK = 150; // characters: a phone shows about the first 40 of a title, and the first two lines of a description
const read = (f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return null; } };

// Accents, capitals and a possessive make no difference to a search: "Arland's Canal" says "arland canal".
const plain = (s) => String(s ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/['’]s(?![\p{L}\p{N}])/gu, (x) => " ".repeat(x.length)), wordsOf = (s) => [...plain(s).matchAll(/[\p{L}\p{N}]+/gu)];
// Where a text says the phrase, in characters from its start; -1 if it does not.
export function saidAt(text, phrase) {
  const t = wordsOf(text), q = wordsOf(phrase).map((m) => m[0]); if (!q.length) return -1;
  const i = t.findIndex((_, i) => q.every((w, k) => t[i + k]?.[0] === w)); return i < 0 ? -1 : t[i].index;
}

// What the words of a package miss for that phrase: [{ level, name, detail }].
export function checkSearch(pack, phrase) {
  if (!phrase) return []; const out = [], add = (name, detail) => out.push({ level: "warn", name, detail }), at = (pack.titles ?? []).map((t) => saidAt(t.text, phrase));
  if (!at.some((n) => n >= 0)) add("Search title", `no title says “${phrase}”`); else if (!at.some((n) => n >= 0 && n <= EARLY)) add("Search title", `“${phrase}” comes late in its title, where many screens cut it off`);
  if (saidAt(pack.description?.hook, phrase) < 0) add("Description", `its first lines do not say “${phrase}”`);
  return out;
}

export function searchOf(project) {
  const own = read(path.join(project, "search.json")), s = read(path.join(project, "upload.json"))?.search;
  return own?.phrase ? { phrase: own.phrase, why: "", mine: true } : s?.phrase ? { phrase: s.phrase, why: s.why ?? "", mine: false } : null;
}
// Yours. Nothing gives the choice back to the script agent's.
export function setSearch(project, phrase) {
  const f = path.join(project, "search.json"), p = String(phrase ?? "").replace(/\s+/g, " ").trim(); if (!p) return fs.rmSync(f, { force: true });
  if (p.length > 60 || /[<>]/.test(p) || !wordsOf(p).length || wordsOf(p).length > 6) throw new SearchError("A search phrase is 1 to 6 words, as people type them");
  fs.writeFileSync(`${f}.tmp`, JSON.stringify({ phrase: p, at: new Date().toISOString() }, null, 1)); fs.renameSync(`${f}.tmp`, f);
}

// ---------------------------------------------------------------- what people search for about it
const COMMON = new Set("history world country countries story video documentary explained geopolitics years people today with from that this what when where which while does into over their there have been after before about made make most more first could would will were they them then than only still".split(" "));
// The searches in your lists that share a real word with the film: top ones first, then the rising ones.
export function searchesFor(dir, text, most = 40) {
  const about = new Set(wordsOf(text).map((m) => m[0]).filter((w) => w.length > 3 && !COMMON.has(w))), out = new Map();
  for (const l of loadRising(dir)) for (const kind of ["top", "rising"]) for (const r of l[kind]?.rows ?? []) {
    const key = wordsOf(r.q).map((m) => m[0]); if (key.some((w) => about.has(w)) && !out.has(`${kind} ${key.join(" ")}`)) out.set(`${kind} ${key.join(" ")}`, { q: r.q, kind, value: r.value, at: l[kind].at });
  }
  const n = (r) => (r.value === "Breakout" ? 1e9 : parseFloat(String(r.value).replace(/[^\d.]/g, "")) || 0);
  return [...out.values()].sort((a, b) => (a.kind === b.kind ? n(b) - n(a) : a.kind === "top" ? -1 : 1)).slice(0, most);
}
export const saysHow = (r) => (r.kind === "top" ? `a top search, ${r.value} out of 100` : r.value === "Breakout" ? "a rising search, over +5,000%" : `a rising search, ${r.value}`);

// For the Publish page: the phrase, whether your lists know it, and where the words say it.
export function searchNow(project, dir) {
  const pack = read(path.join(project, "upload.json")), run = read(path.join(project, "run.json")), s = searchOf(project); if (!pack) return null;
  const rows = searchesFor(dir, [run?.topic, run?.angle, ...(pack.tags ?? [])].filter(Boolean).join(" ")), same = (r) => s && wordsOf(r.q).map((m) => m[0]).join(" ") === wordsOf(s.phrase).map((m) => m[0]).join(" "), known = rows.find(same);
  return { phrase: s?.phrase ?? null, why: s?.why ?? "", mine: !!s?.mine, seen: known ? saysHow(known) : null, titles: pack.titles.map((t) => (s ? saidAt(t.text, s.phrase) : -1)), hook: !!s && saidAt(pack.description?.hook, s.phrase) >= 0,
    ideas: rows.filter((r) => !same(r)).filter((r, i, l) => l.findIndex((x) => x.q.toLowerCase() === r.q.toLowerCase()) === i).slice(0, 6).map((r) => ({ q: r.q, how: saysHow(r) })) };
}
