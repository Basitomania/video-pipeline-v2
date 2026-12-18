// What a film says about the present, and whether it was checked against the news lately (projects/<p>/news.json, written by
// tools/script-agent/news.mjs). An answer holds for exactly the words that were read, and for WEEK days.
import fs from "node:fs";
import path from "node:path";

export const WEEK = 7;
const read = (f, or) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : or);
// Everything a viewer will hear or read beside the pictures: the narration, the Shorts, the titles and the description.
export function wordsOf(project) {
  const P = (f) => path.join(project, f), up = read(P("upload.json"), null);
  return [...read(P("lines.json"), []).map((l) => ({ id: l.id, text: l.text })), ...(read(P("shorts.json"), { shorts: [] }).shorts).flatMap((s) => [{ id: `${s.id} title`, text: s.title }, ...s.lines.map((l) => ({ id: l.id, text: l.text }))]),
    ...(up ? [...(up.titles ?? []).map((t, i) => ({ id: `Title ${i + 1}`, text: t.text })), ...(up.description ? [{ id: "Description", text: [up.description.hook, ...(up.description.body ?? [])].join(" ") }] : [])] : [])];
}
// { at, days, fresh, summary, items: [...], changed, unclear, edited: ids whose words are not the ones that were read }
export function newsOf(project, now = Date.now()) {
  const n = read(path.join(project, "news.json"), null); if (!n) return null;
  const text = Object.fromEntries(wordsOf(project).map((w) => [w.id, w.text])), items = n.items.filter((i) => text[i.id] === i.text), read_ = n.read ?? {}, edited = Object.keys(text).filter((id) => read_[id] !== text[id]), days = Math.floor((now - new Date(n.at)) / 864e5);
  return { at: n.at, days, fresh: days < WEEK, summary: n.summary, items, changed: items.filter((i) => i.status === "changed").length, unclear: items.filter((i) => i.status === "unclear").length, edited };
}
