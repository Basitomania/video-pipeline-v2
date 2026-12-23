// What people are watching on YouTube now: the most watched new videos in News and politics, in Education, and for each search of
// yours, and the latest of the channels you follow. YouTube closed its Trending page in July 2025, and the "most popular" list it
// still gives to programs is made of music, films and games, so this asks its search for the most watched instead. Free.
//
//   projects/_ideas/cache/trending.json   { week: { at, key, groups, missing }, month: ... }, never in Git
//
// YouTube's rules, as in youtube.mjs: its numbers are shown as it gave them, no score is worked out from them, and what it
// returned is deleted after 30 days.
import fs from "node:fs";
import path from "node:path";
import { KEEP_DAYS, ask, channelOf, groups, secondsOf, uploadsOf, youtubeKey } from "./youtube.mjs";

export const PERIODS = { week: 7, month: 30 };
const FRESH = 12 * 36e5, SHOWN = 15;
const CATEGORIES = [["news", "News and politics", "25"], ["education", "Education", "27"]];
const file = (dir) => path.join(dir, "cache", "trending.json"), keyFor = ({ searches, channels }) => JSON.stringify([searches, channels]);
// Each search is asked twice, for 4 to 20 minutes and for longer: that leaves out the Shorts, which would fill the list otherwise.
export const callsFor = (settings) => (CATEGORIES.length + settings.searches.length) * 2;

// In English, as far as YouTube says. When it does not say, a title in another script is not.
export const english = (s) => { const l = s.defaultAudioLanguage ?? s.defaultLanguage; if (l && l !== "zxx" && l !== "und") return /^en\b/i.test(l); const letters = s.title.match(/\p{L}/gu) ?? []; return letters.filter((c) => /\p{Script=Latin}/u.test(c)).length >= letters.length * 0.9; };

const read = (dir) => { try { return JSON.parse(fs.readFileSync(file(dir), "utf8")); } catch { return {}; } };
const write = (dir, d) => { const f = file(dir); if (!Object.keys(d).length) return fs.rmSync(f, { force: true }); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(`${f}.tmp`, JSON.stringify(d, null, 1)); fs.renameSync(`${f}.tmp`, f); };
// Every period that is not too old to keep. The rest is deleted, whichever one you look at.
function kept(dir, now) { const d = read(dir), good = Object.fromEntries(Object.entries(d).filter(([k, x]) => PERIODS[k] && now - new Date(x.at) < KEEP_DAYS * 864e5)); if (Object.keys(good).length !== Object.keys(d).length) write(dir, good); return good; }
// fresh: read within half a day, for the searches and channels as they are now.
export function loadTrending(dir, period, settings, now = Date.now()) { const x = kept(dir, now)[period]; if (!x) return null; const { key, ...rest } = x; return { ...rest, fresh: now - new Date(x.at) < FRESH && key === keyFor(settings) }; }

export async function readTrending(dir, period, settings, { key = youtubeKey(), now = new Date() } = {}) {
  if (!key) throw new Error("No YouTube key. Add YOUTUBE_API_KEY=... to .env");
  const after = new Date(now - PERIODS[period] * 864e5).toISOString().slice(0, 19) + "Z", missing = [];
  const search = async (q) => (await Promise.all(["medium", "long"].map((videoDuration) => ask("search", { part: "id", type: "video", order: "viewCount", maxResults: 50, relevanceLanguage: "en", publishedAfter: after, videoDuration, ...q }, key)))).flatMap((r) => (r.items ?? []).map((i) => i.id?.videoId).filter(Boolean));
  const follow = async (c) => { const who = channelOf(c), ids = who && (await uploadsOf(who, after, key)); if (!ids) missing.push(c); return ids ?? []; };
  const found = await Promise.all([...CATEGORIES.map(async ([id, name, videoCategoryId]) => ({ id, name, ids: await search({ videoCategoryId }) })), ...settings.searches.map(async (q) => ({ id: `q:${q}`, name: q, ids: await search({ q }) })),
    ...(settings.channels.length ? [Promise.all(settings.channels.map(follow)).then((l) => ({ id: "channels", name: "Channels you follow", ids: l.flat() }))] : [])]);
  const all = (await Promise.all(groups([...new Set(found.flatMap((g) => g.ids))], 50).map((g) => ask("videos", { part: "snippet,statistics,contentDetails", id: g.join(",") }, key)))).flatMap((r) => r.items ?? []);
  const num = (x) => (x === undefined || x === null || Number.isNaN(Number(x)) ? null : Number(x));
  const card = (v) => ({ id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, published: v.snippet.publishedAt, views: num(v.statistics?.viewCount), minutes: Math.round(secondsOf(v.contentDetails.duration) / 60), picture: v.snippet.thumbnails?.medium?.url ?? null });
  // A stream that is still running has no length yet. A channel you chose yourself may speak any language.
  const long = all.filter((v) => secondsOf(v.contentDetails?.duration) > 180 && (v.snippet.liveBroadcastContent ?? "none") === "none"), any = new Map(long.map((v) => [v.id, card(v)])), eng = new Set(long.filter((v) => english(v.snippet)).map((v) => v.id));
  const list = found.map((g) => ({ id: g.id, name: g.name, videos: [...new Set(g.ids)].filter((id) => any.has(id) && (g.id === "channels" || eng.has(id))).map((id) => any.get(id)).sort((a, b) => (b.views ?? -1) - (a.views ?? -1)).slice(0, SHOWN) }));
  write(dir, { ...kept(dir, now), [period]: { at: now.toISOString(), key: keyFor(settings), missing, groups: list } });
  return loadTrending(dir, period, settings, +now);
}
