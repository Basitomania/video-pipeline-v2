// What a film says about the present, and whether it was checked against the news lately (projects/<p>/news.json, written by
// tools/script-agent/news.mjs). An answer holds for exactly the words that were read, and for WEEK days.
import fs from "node:fs";
import path from "node:path";

export const WEEK = 7;
export class NewsError extends Error {}
const read = (f, or) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : or);
// Everything a viewer will hear or read beside the pictures: the narration, the Shorts, the titles and the description.
export function wordsOf(project) {
  const P = (f) => path.join(project, f), up = read(P("upload.json"), null);
  return [...read(P("lines.json"), []).map((l) => ({ id: l.id, text: l.text })), ...(read(P("shorts.json"), { shorts: [] }).shorts).flatMap((s) => [{ id: `${s.id} title`, text: s.title }, ...s.lines.map((l) => ({ id: l.id, text: l.text }))]),
    ...(up ? [...(up.titles ?? []).map((t, i) => ({ id: `Title ${i + 1}`, text: t.text })), ...(up.description ? [{ id: "Description", text: [up.description.hook, ...(up.description.body ?? [])].join(" ") }] : [])] : [])];
}
// What a check costs, about, in dollars (an estimate, not yet measured), and how far it may look.
export const LOOKS = { searches: 6, fetches: 4 };
export function newsPrice(words) { const mid = 0.15 + 0.06 * (LOOKS.searches + LOOKS.fetches) + words.reduce((n, w) => n + w.text.length, 0) / 4 * 2 * 4e-6 + 0.1; return { low: mid * 0.6, mid, high: mid * 1.35 }; }
// Your own answer to something the check could not confirm, or took for changed: it is still so, how you know, and where you read
// it. Kept in news-right.json: [{ id, text, now, why, url, at }]. It holds for these words and this finding, so the next check asks anew.
const rightFile = (project) => path.join(project, "news-right.json"), same = (r, i) => r.id === i.id && r.text === i.text && r.now === i.now;
export function sayStill(project, id, { why, url = "", back = false } = {}) {
  const item = newsOf(project)?.items.find((i) => i.id === id && i.status !== "holds"), all = read(rightFile(project), []), rest = all.filter((r) => !item || !same(r, item));
  if (!item || (back && !item.said)) throw new NewsError(back ? "That was already taken back" : "That is not in the news check any more: the words or the check have changed");
  const reason = String(why ?? "").replace(/\s+/g, " ").trim(), link = String(url ?? "").trim();
  if (!back && (reason.length < 3 || reason.length > 300)) throw new NewsError("Say in a few words how you know it is still so");
  if (!back && link && !(URL.canParse(link) && /^https?:$/.test(new URL(link).protocol))) throw new NewsError("The link has to start with https://");
  const f = rightFile(project); fs.writeFileSync(`${f}.tmp`, JSON.stringify(back ? rest : [...rest, { id, text: item.text, now: item.now, why: reason, url: link, at: new Date().toISOString() }], null, 1)); fs.renameSync(`${f}.tmp`, f);
}
// A line that only lost sentences says nothing that was not read: its answer still holds, unless what was found about it is still open.
const sentences = (t) => String(t ?? "").replace(/\s+/g, " ").trim().split(/(?<=[.?!]["”’']?) /);
const shorter = (now, then) => { if (!now || !then) return false; const had = sentences(then); return sentences(now).every((x) => had.includes(x)); };
// { at, days, fresh, summary, items: [...], changed, unclear, edited: ids whose words are not the ones that were read }.
// An item you answered has `said`, and is counted neither as changed nor as unclear.
export function newsOf(project, now = Date.now()) {
  const n = read(path.join(project, "news.json"), null); if (!n) return null;
  const text = Object.fromEntries(wordsOf(project).map((w) => [w.id, w.text])), right = read(rightFile(project), []), open = (i, status) => i.status === status && !i.said, read_ = n.read ?? {};
  const answered = n.items.map((i) => { const r = i.status !== "holds" && right.find((r) => same(r, i)); return r ? { ...i, said: { why: r.why, url: r.url, at: r.at } } : i; });
  const items = answered.filter((i) => text[i.id] === i.text || ((i.status === "holds" || i.said) && shorter(text[i.id], i.text))), pending = new Set(answered.filter((i) => !items.includes(i)).map((i) => i.id));
  const edited = Object.keys(text).filter((id) => read_[id] !== text[id] && !(shorter(text[id], read_[id]) && !pending.has(id))), days = Math.floor((now - new Date(n.at)) / 864e5);
  return { at: n.at, days, fresh: days < WEEK, summary: n.summary, items, changed: items.filter((i) => open(i, "changed")).length, unclear: items.filter((i) => open(i, "unclear")).length, edited };
}
