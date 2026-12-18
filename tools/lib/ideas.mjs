// The ideas for films, kept apart from the films in projects/_ideas/:
//   ideas.json          the ideas and the searches that found them
//   settings.json       what to look for on YouTube: searches and channels
//   cache/youtube.json  what YouTube returned, and which idea each video belongs to. Deleted after 30 days, never in Git
//   cache/notes.json    a search that was paid for and stopped before its end; the next one goes on from it
//   cache/searches/     what each finished search wrote down and answered, so an idea can be traced. Deleted after 30 days
import fs from "node:fs";
import path from "node:path";
import { channelOf, KEEP_DAYS } from "./youtube.mjs";

export const IDEAS = "_ideas";
export const LINKS = { direct: "The same dispute, still open", cause: "Helped cause today's situation", parallel: "Only looks alike", none: "No link to the news" };
export const STATUS = ["new", "saved", "dismissed", "made"];
const RANK = { direct: 0, cause: 1, parallel: 2, none: 3 }, STAYS = { months: 0, weeks: 1, days: 2 };
const DEFAULTS = { searches: ["geopolitics explained", "history documentary", "border dispute history", "treaty history explained"], channels: [] };

const read = (f, or) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : or);
const write = (f, x) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(x, null, 1)); fs.renameSync(`${f}.tmp`, f); };
const at = (dir, f) => path.join(dir, f);
export class IdeaError extends Error {}

export const loadIdeas = (dir) => read(at(dir, "ideas.json"), { ideas: [], searches: [] });
export const loadSettings = (dir) => ({ ...DEFAULTS, ...read(at(dir, "settings.json"), {}) });
export function saveSettings(dir, { searches, channels }) {
  const list = (v, what, most) => { if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) throw new IdeaError(`${what}: a list of words`); const l = [...new Set(v.map((x) => x.trim()).filter(Boolean))]; if (l.length > most) throw new IdeaError(`${what}: ${most} at most`); return l; };
  const s = { searches: list(searches, "Searches", 8), channels: list(channels, "Channels", 20) };
  if (s.searches.some((x) => x.length > 100)) throw new IdeaError("A search is 100 characters at most");
  const odd = s.channels.find((c) => !channelOf(c)); if (odd) throw new IdeaError(`“${odd.slice(0, 60)}” is not a channel. Use its @name, or the address of its page`);
  s.channels = s.channels.map((c) => { const w = channelOf(c); return w.handle ?? w.id; });
  write(at(dir, "settings.json"), s); return s;
}

// What YouTube returned, without anything older than it may be kept.
export function loadVideos(dir, now = Date.now()) {
  const f = at(dir, "cache/youtube.json"), d = read(f, { scans: [] }), kept = d.scans.filter((s) => now - new Date(s.at) < KEEP_DAYS * 864e5);
  if (kept.length !== d.scans.length) { if (kept.length) write(f, { scans: kept }); else fs.rmSync(f, { force: true }); }
  return kept;
}
// Only the videos an idea points to are kept at all.
export function saveVideos(dir, youtube, rivals) {
  const want = new Set(Object.values(rivals).flat()); if (!want.size) return;
  write(at(dir, "cache/youtube.json"), { scans: [...loadVideos(dir), { at: youtube.at, videos: youtube.videos.filter((v) => want.has(v.id)), rivals }] });
}
export const loadNotes = (dir, key) => { const n = read(at(dir, "cache/notes.json"), null); return n && n.key === key && Date.now() - new Date(n.at) < 864e5 ? n : null; };
export const saveNotes = (dir, n) => write(at(dir, "cache/notes.json"), n);
// The search is done: its notes and the raw answer stay for a while, without the list of videos.
export function fileNotes(dir, id, { youtube: _, ...notes }, answer, now = Date.now()) {
  const d = at(dir, "cache/searches"); write(path.join(d, `${id}.json`), { ...notes, answer });
  for (const f of fs.readdirSync(d)) if (now - fs.statSync(path.join(d, f)).mtimeMs > KEEP_DAYS * 864e5) fs.rmSync(path.join(d, f));
  fs.rmSync(at(dir, "cache/notes.json"), { force: true });
}

const cut = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim().replace(/^-+\s*/, ""); if (t.length <= n) return t; const c = t.slice(0, n - 1), stop = c.lastIndexOf(" "); return `${c.slice(0, stop > n / 2 ? stop : n - 1)}…`; };
// A model may write an address as "site.org/page", <https://...> or [a link](https://...). Anything else is no address.
export function address(u) {
  let s = String(u ?? "").trim(); s = (s.match(/\]\((\S+)\)/)?.[1] ?? s).replace(/^[<("'`]+|[>"'`.,;]+$/g, "");
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}([/?#]\S*)?$/i.test(s)) s = `https://${s}`;
  try { const x = new URL(s); return ["http:", "https:"].includes(x.protocol) ? x.href : null; } catch { return null; }
}
// For the second call: where the pages are, since notes may name a source without its address.
export const pagesOf = (seen) => [...new Set(seen)].slice(0, 150).join("\n");
const same = (u) => String(u).replace(/^https?:\/\/(www\.)?/, "").replace(/[#?].*$/, "").replace(/\/$/, "").toLowerCase();

/**
 * Makes the model's answer safe to rely on, whatever it said: a link is only as strong as its source, an event without a
 * source is marked, sources that were never seen in the search are marked. Best first: link, then how long the story lasts.
 */
export function settle(found, { seen = [], videos = [], now = new Date() } = {}) {
  const known = new Map(seen.map((u) => [same(u), u])), ids = new Set(videos.map((v) => v.id)); let lost;
  const sources = (l) => (l ?? []).flatMap((s) => { const url = address(s.url); if (!url) { lost.push(cut(s.publisher || s.title, 60) || "unnamed"); return []; } return [{ title: cut(s.title, 160) || url, publisher: cut(s.publisher, 80), url: address(known.get(same(url))) ?? url, date: s.date || "", ...(known.has(same(url)) ? {} : { unseen: true }) }]; });
  const good = (l) => l.filter((s) => !s.unseen);
  return found.map((x, order) => {
    lost = [];
    const current = { what: cut(x.current.what, 500), date: x.current.date, sources: sources(x.current.sources) }, history = { what: cut(x.history.what, 500), when: cut(x.history.when, 60), sources: sources(x.history.sources) }, proof = sources(x.link.sources), notes = [];
    let kind = x.link.kind;
    if (!current.what || kind === "none") kind = "none";
    else if (["direct", "cause"].includes(kind) && !good(proof).length) { kind = "parallel"; notes.push("No source was found that makes this link, so it counts as a likeness only"); }
    if (kind !== "none") {
      if (!good(current.sources).length) notes.push("The news has no source that was opened in this search. Check it yourself");
      const day = /^\d{4}-\d\d(-\d\d)?$/.test(current.date) ? new Date(current.date) : null, old = day && (now - day) / 864e5;
      if (!day || Number.isNaN(+day)) notes.push("No clear date was found for the news"); else if (old > 120) notes.push(`The news is from ${current.date}: is it still a story?`); else if (old < -1) notes.push("The news is dated in the future. Check it");
    }
    if (!good(history.sources).length) notes.push("The history has no source that was opened in this search. Check it yourself");
    if (lost.length) notes.push(`Left out, because no address came with it: ${[...new Set(lost)].join(", ")}`);
    return { order, title: cut(x.title, 100), topic: cut(x.topic, 400), angle: cut(x.angle, 500), why: cut(x.why, 400), current, history, link: { kind, why: cut(x.link.why, 500), quote: kind === "parallel" || kind === "none" ? "" : cut(x.link.quote, 400), sources: proof },
      stays: { for: x.stays.for, why: cut(x.stays.why, 300) }, make: { sources: cut(x.make.sources, 300), pictures: cut(x.make.pictures, 300), maps: cut(x.make.maps, 300) }, risks: (x.risks ?? []).map((r) => cut(r, 300)).filter(Boolean).slice(0, 5), minutes: Math.min(60, Math.max(2, Math.round(x.minutes) || 10)), rivals: [...new Set(x.rivals ?? [])].filter((id) => ids.has(id)).slice(0, 6), notes };
  }).filter((x) => x.topic.length >= 8 && x.title).sort((a, b) => RANK[a.link.kind] - RANK[b.link.kind] || STAYS[a.stays.for] - STAYS[b.stays.for] || a.order - b.order);
}

// Adds what a search found. Read again first: you may have saved or dismissed an idea while it ran.
export function addIdeas(dir, search, list, youtube = null) {
  const d = loadIdeas(dir), last = Math.max(0, ...d.ideas.map((i) => +i.id.slice(1)), d.last ?? 0), rivals = {};
  const made = list.map(({ order: _, rivals: r, ...x }, i) => { const id = `I${last + i + 1}`; if (r.length) rivals[id] = r; return { id, found: search.at, search: search.id, status: "new", ...x }; });
  write(at(dir, "ideas.json"), { last: last + made.length, searches: [...d.searches, { ...search, found: made.map((i) => i.id) }].slice(-50), ideas: [...made, ...d.ideas] });
  if (youtube) saveVideos(dir, youtube, rivals);
  return made;
}
export function mark(dir, id, status, film) {
  const d = loadIdeas(dir), x = d.ideas.find((i) => i.id === id);
  if (!x) throw new IdeaError("That idea is gone"); if (!STATUS.includes(status) || (status === "made" && !film)) throw new IdeaError("An idea can be saved, dismissed or put back");
  x.status = status; if (film) x.film = film; else if (status !== "made") delete x.film;
  write(at(dir, "ideas.json"), d); return x;
}

// What the script agent is told: the angle, and how far the link to the news may go.
export function briefOf(idea) {
  const limit = { parallel: "Show the likeness to today only: never say or suggest that one caused the other.", none: "Do not tie it to the news." }[idea.link.kind] ?? `Today's side of it: ${idea.current.what}`;
  return `${cut(idea.angle, Math.max(120, 590 - Math.min(limit.length, 300)))} ${cut(limit, 300)}`.trim().slice(0, 600);
}
// The film remembers the news it was chosen for, so the news check knows what to look at.
export const keepWith = (film, idea) => write(path.join(film, "idea.json"), { id: idea.id, title: idea.title, current: idea.current, history: idea.history, link: idea.link, stays: idea.stays });
