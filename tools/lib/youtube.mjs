// Reads what is being watched in your niche: recent videos for a few searches, and the latest of channels you follow.
// Only public numbers, through YouTube's own API (free; 100 searches a day by default). The key is sent as a header, so it
// is in no address and no error message.
//
// YouTube's rules, kept here: what it returns is deleted after 30 days (KEEP_DAYS), it is shown as YouTube gave it, and no
// score of our own is worked out from it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."), API = "https://www.googleapis.com/youtube/v3";
export const KEEP_DAYS = 30;

export function youtubeKey() {
  if (process.env.YOUTUBE_API_KEY) return process.env.YOUTUBE_API_KEY.trim();
  const f = path.join(ROOT, ".env");
  return fs.existsSync(f) ? fs.readFileSync(f, "utf8").match(/^\s*YOUTUBE_API_KEY\s*=\s*["']?([^"'\s#]+)/m)?.[1] : undefined;
}

// "@name", "UC..." or the address of a channel's page -> { handle } or { id }; null if it is none of these.
export function channelOf(text) {
  const t = String(text ?? "").trim().replace(/^(https?:\/\/)?(www\.|m\.)?youtube\.com\//i, "").replace(/^channel\//, "").replace(/[/?#].*$/, "");
  if (/^UC[\w-]{22}$/.test(t)) return { id: t };
  const name = t.match(/^@([\p{L}\p{N}._·-]{3,30})$/u)?.[1];
  return name ? { handle: `@${name}` } : null;
}

// "PT1H2M3S" -> seconds
export const secondsOf = (d) => { const m = String(d ?? "").match(/^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/); return m ? (+m[1] || 0) * 86400 + (+m[2] || 0) * 3600 + (+m[3] || 0) * 60 + (+m[4] || 0) : 0; };

async function ask(what, params, key) {
  let res;
  try { res = await fetch(`${API}/${what}?${new URLSearchParams(params)}`, { headers: { "x-goog-api-key": key }, signal: AbortSignal.timeout(20000) }); }
  catch (e) { throw new Error(`YouTube could not be reached (${e.name === "TimeoutError" ? "no answer in 20 s" : "no connection"})`); }
  if (res.ok) return res.json();
  const e = (await res.json().catch(() => null))?.error, reason = [e?.errors?.[0]?.reason, ...(e?.details ?? []).map((d) => d.reason)].filter(Boolean).join(" ");
  if (/quota|rateLimit/i.test(reason)) throw new Error("YouTube's free searches for today are used up. They come back at midnight, Pacific time");
  if (/API_KEY|keyInvalid|badRequest/i.test(reason) || res.status === 401) throw new Error("YouTube did not accept the key. Check YOUTUBE_API_KEY in .env");
  if (/accessNotConfigured|SERVICE_DISABLED/i.test(reason)) throw new Error("The key's Google project does not have “YouTube Data API v3” switched on");
  throw Object.assign(new Error(`YouTube answered ${res.status}${reason ? ` (${reason})` : ""}`), { status: res.status });
}
const groups = (list, n) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/**
 * { searches: ["..."], channels: ["@name"] } -> { at, videos: [{ id, title, channel, published, views, subscribers, minutes }], missing: ["@gone"] }
 * Shorts (3 minutes or less) and live streams still running are left out.
 */
export async function readYouTube({ searches = [], channels = [], days = 90, key = youtubeKey(), now = new Date() }) {
  if (!key) throw new Error("No YouTube key. Add YOUTUBE_API_KEY=... to .env");
  const after = new Date(now - days * 864e5).toISOString().slice(0, 19) + "Z", ids = new Set(), missing = [];
  for (const q of searches) for (const i of (await ask("search", { part: "id", type: "video", order: "viewCount", maxResults: 15, relevanceLanguage: "en", publishedAfter: after, q }, key)).items ?? []) if (i.id?.videoId) ids.add(i.id.videoId);
  for (const c of channels) {
    const who = channelOf(c), found = who && (await ask("channels", { part: "contentDetails", ...(who.id ? { id: who.id } : { forHandle: who.handle }) }, key)).items?.[0], list = found?.contentDetails?.relatedPlaylists?.uploads;
    if (!list) { missing.push(c); continue; }
    const recent = await ask("playlistItems", { part: "contentDetails", playlistId: list, maxResults: 20 }, key).catch((e) => { if (e.status === 404) return {}; throw e; }); // a channel with no videos
    for (const i of recent.items ?? []) if ((i.contentDetails.videoPublishedAt ?? "") >= after) ids.add(i.contentDetails.videoId);
  }
  const raw = []; for (const g of groups([...ids], 50)) raw.push(...((await ask("videos", { part: "snippet,statistics,contentDetails", id: g.join(",") }, key)).items ?? []));
  const long = raw.filter((v) => secondsOf(v.contentDetails?.duration) > 180), subs = {};
  for (const g of groups([...new Set(long.map((v) => v.snippet.channelId))], 50)) for (const c of (await ask("channels", { part: "statistics", id: g.join(",") }, key)).items ?? []) subs[c.id] = c.statistics?.hiddenSubscriberCount ? null : Number(c.statistics?.subscriberCount);
  const num = (x) => (x === undefined || x === null || Number.isNaN(Number(x)) ? null : Number(x));
  return { at: now.toISOString(), missing, videos: long.map((v) => ({ id: v.id, title: v.snippet.title, channel: v.snippet.channelTitle, published: v.snippet.publishedAt.slice(0, 10), views: num(v.statistics?.viewCount), subscribers: num(subs[v.snippet.channelId]), minutes: Math.round(secondsOf(v.contentDetails.duration) / 60) })) };
}
