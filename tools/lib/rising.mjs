// What people search for on YouTube, and which searches grow fastest. YouTube gives programs no such list. Google Trends does show
// it (Explore, set to YouTube Search), but asks programs not to read that page, so you download the list there and it is read here.
//
//   projects/_ideas/cache/rising.json   [{ id, about, rising: { at, rows: [{ q, value }] }, top: { at, rows } }], never in Git
//
// Google's words are kept as it gave them: "Breakout" is a rise of 5,000% or more, and a top search is a number out of 100. The file
// does not say whether it is about YouTube, so the page asks you to look before you download it.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { IdeaError } from "./ideas.mjs";

const MOST = 100, LISTS = 12;
const file = (dir) => path.join(dir, "cache", "rising.json");

export function cells(text) {
  const t = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), first = t.split("\n").find((l) => /[,;\t]/.test(l)) ?? "", sep = first.includes("\t") ? "\t" : first.includes(",") ? "," : ";", rows = [[""]]; let quoted = false;
  for (let i = 0; i < t.length; i++) { const c = t[i], row = rows.at(-1);
    if (c === '"') { if (quoted && t[i + 1] === '"') { row[row.length - 1] += c; i++; } else quoted = !quoted; } else if (!quoted && c === sep) row.push(""); else if (!quoted && c === "\n") rows.push([""]); else row[row.length - 1] += c; }
  return rows.map((r) => r.map((c) => c.trim())).filter((r) => r.some(Boolean));
}

const QUERY = /^((top|rising) )?(quer(y|ies)|search(es)?( terms?)?|topics?)$/i, SCORE = /interest|score/i, RISE = /increase|percent|change|growth/i;
// "+4,500%", "4500" under a heading that says it is a rise, or "Breakout"; else nothing.
const rise = (s, sure) => (/^breakout$/i.test(s ?? "") ? "Breakout" : /^[+-]?[\d.,\s]+%$/.test(s ?? "") || (sure && /^[+-]?\d[\d.,]*$/.test(s ?? "")) ? `${s.startsWith("-") ? "" : "+"}${s.replace(/^\+|\s|%$/g, "")}%` : "");
const score = (s) => (/^(100|\d{1,2})$|^<\s?1$/.test(s ?? "") ? s : "");

// Google has two shapes for this file: one with a TOP and a RISING part, and one with a heading for each column.
export function readList(text, name = "") {
  const rows = cells(String(text)), out = { rising: [], top: [] }, flat = []; let part = null, col = null;
  if (rows.slice(0, 3).some((r) => r.some((c) => /^search volume$/i.test(c)))) throw new IdeaError("That is the “Trending now” list, which is about Google and not YouTube. Use Explore, set to YouTube Search");
  for (const r of rows) {
    if (r.filter(Boolean).length === 1 && /^(top|rising)$/i.test(r[0])) { part = r[0].toLowerCase(); col = null; continue; }
    const at = r.findIndex((c) => QUERY.test(c));
    if (!col && at >= 0 && r.length > 1 && !rise(r[1]) && !score(r[1])) { col = { q: at, rise: r.findIndex((c) => RISE.test(c)), score: r.findIndex((c) => SCORE.test(c)) }; if (/^(top|rising) /i.test(r[at])) part = r[at].split(" ")[0].toLowerCase(); continue; }
    if (!part && !col) continue;
    const q = (r[col?.q ?? 0] ?? "").slice(0, 200), up = col ? rise(r[col.rise], true) : rise(r[1], part === "rising"), n = score(r[col ? col.score : 1]); if (!q || (!up && !n)) continue;
    if (part) out[part].push({ q, value: part === "rising" ? up : n }); else flat.push({ q, up, n });
  }
  // Without parts the file is one list. Its name says which; else a rise in it does.
  if (flat.length) { const which = /rising/i.test(name) ? "rising" : /top/i.test(name) ? "top" : flat.some((x) => x.up) ? "rising" : "top"; out[which].push(...flat.map((x) => ({ q: x.q, value: which === "rising" ? x.up : x.n }))); }
  for (const k of ["rising", "top"]) out[k] = out[k].filter((x, i, l) => x.value && l.findIndex((y) => y.q.toLowerCase() === x.q.toLowerCase()) === i).slice(0, MOST);
  if (!out.rising.length && !out.top.length) throw new IdeaError("There is no list of searches in that file. In Google Trends, press Download CSV above “Rising searches” or “Top searches”, not above the chart");
  return out;
}

export const loadRising = (dir) => { try { return JSON.parse(fs.readFileSync(file(dir), "utf8")); } catch { return []; } };
function save(dir, lists) { const f = file(dir); if (!lists.length) return fs.rmSync(f, { force: true }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(lists, null, 1)); fs.renameSync(`${f}.tmp`, f); }
// A new file takes the place of the last one about the same thing. Google may give rising and top as two files: each replaces its own.
export function addRising(dir, { text, name = "", about = "" }, now = new Date()) {
  if (typeof text !== "string" || typeof name !== "string" || typeof about !== "string") throw new IdeaError("Choose the file you downloaded from Google Trends");
  const got = readList(text, name), what = about.trim().replace(/\s+/g, " ").slice(0, 100), id = crypto.createHash("sha256").update(what.toLowerCase()).digest("hex").slice(0, 10), was = loadRising(dir), at = now.toISOString();
  const next = { ...was.find((l) => l.id === id), id, about: what }; for (const k of ["rising", "top"]) if (got[k].length) next[k] = { at, rows: got[k] };
  save(dir, [next, ...was.filter((l) => l.id !== id)].slice(0, LISTS)); return { id, rising: got.rising.length, top: got.top.length };
}
export function dropRising(dir, id) { const was = loadRising(dir); if (!was.some((l) => l.id === id)) throw new IdeaError("That list is not there any more"); save(dir, was.filter((l) => l.id !== id)); }
