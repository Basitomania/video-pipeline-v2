// Loaded into every program the test starts (node --import): replaces fetch, so nothing reaches the internet and
// nothing can be billed. Claude, ElevenLabs and Wikimedia Commons get stand-in answers; the Internet Archive and
// Wikisource find nothing; any other address is an error. Each request is noted in $SELFTEST_DIR/requests.jsonl.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { answer, BLOG, REELS } from "./film.mjs";

const dir = process.env.SELFTEST_DIR, real = globalThis.fetch;
if (!dir) throw new Error("stand-ins.mjs is only for tests/run.mjs");
const note = (x) => fs.appendFileSync(path.join(dir, "requests.jsonl"), JSON.stringify(x) + "\n");
const requestsOf = (service) => fs.readFileSync(path.join(dir, "requests.jsonl"), "utf8").split("\n").filter((l) => l.includes(`"service":"${service}"`)).length;
const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });

// Fields an answer leaves out, from the JSON schema in the request: null if allowed, else the emptiest valid value.
function fill(schema, value, defs) {
  const s = schema.$ref ? defs[schema.$ref.split("/").at(-1)] : schema;
  const options = s.anyOf ?? s.oneOf;
  if (options) return value == null ? (options.some((o) => o.type === "null") ? null : fill(options[0], undefined, defs)) : fill(options.find((o) => o.type !== "null"), value, defs);
  if (Array.isArray(s.type) && value == null && s.type.includes("null")) return null;
  if (s.type === "object") return Object.fromEntries(Object.entries(s.properties ?? {}).map(([k, v]) => [k, fill(v, value?.[k], defs)]));
  if (s.type === "array") return (value ?? []).map((v) => fill(s.items, v, defs));
  return value ?? (s.enum ? s.enum[0] : { string: "", number: 0, integer: 0, boolean: false }[s.type] ?? null);
}

function claude(body) {
  const b = JSON.parse(body), system = typeof b.system === "string" ? b.system : (b.system ?? []).map((x) => x.text).join("\n");
  const prompt = typeof b.messages[0].content === "string" ? b.messages[0].content : b.messages[0].content.map((x) => x.text ?? "").join("\n");
  const { stage, reply } = answer(system, prompt), words = prompt.match(/match this JSON schema[^\n]*\n(\{.*\})$/s), schema = b.output_config?.format?.schema ?? (words ? JSON.parse(words[1]) : undefined);
  // The API refuses a form with too many kinds of field; the same form asked for in words is answered, the first time badly.
  if (process.env.SELFTEST_BIG === stage && !words) return json({ type: "error", error: { type: "invalid_request_error", message: "The compiled grammar is too large, which would cause performance issues." } }, 400);
  // An answer may come with search results, as { text, found: [addresses] }.
  const found = reply.found ?? []; if (reply.found) { note({ service: "claude", stage, prompt }); return stream(b.model, [{ type: "web_search_tool_result", tool_use_id: "srvtoolu_test", content: found.map((url) => ({ type: "web_search_result", url, title: "Found", encrypted_content: "", page_age: null })) }], reply.text); }
  let text = typeof reply === "string" ? reply : JSON.stringify(schema ? fill(schema, reply, schema.$defs ?? schema.definitions) : reply);
  if (words) text = b.messages.length > 1 ? `Here it is:\n\`\`\`json\n${text}\n\`\`\`` : '{"scenes": [{"id": 1}]}';
  // A long search can be paused by the server: the first research answer stops half-way, and the agent must resume it.
  let stop = "end_turn";
  if (stage === "research") { const half = Math.floor(text.length / 2), resumed = b.messages.length > 1; text = resumed ? text.slice(half) : text.slice(0, half); if (!resumed) stop = "pause_turn"; }
  const pictures = Array.isArray(b.messages[0].content) ? b.messages[0].content.filter((x) => x.type === "image").length : 0;
  note({ service: "claude", stage, ...(pictures ? { pictures, shots: [...prompt.matchAll(/^\{"shot":"([^"]+)"/gm)].map((m) => m[1]) } : {}), blog: prompt.includes(BLOG), pages: prompt.match(/<pages>\s*([\s\S]*?)\s*<\/pages>/)?.[1].split("\n") });
  // A fact-check opens the page of every source it was given, as the real one is told to; "shut" in an address cannot be read.
  // It comes as a PDF, which no program here can search; with $SELFTEST_PAGES as text that holds the quotations of the prompt.
  const proof = [...prompt.matchAll(/"evidence":\s*("(?:[^"\\]|\\.)*")/g)].map((m) => JSON.parse(m[1])).join("\n\n");
  const urls = system.includes("You are the fact-checker") && (b.tools ?? []).some((t) => t.name === "web_fetch") ? [...new Set([...prompt.matchAll(/"url":\s*"([^"]+)"/g)].map((m) => m[1]))] : [];
  return stream(b.model, urls.flatMap((url, i) => [{ type: "server_tool_use", id: `srvtoolu_open${i}`, name: "web_fetch", input: { url } }, { type: "web_fetch_tool_result", tool_use_id: `srvtoolu_open${i}`, content: url.includes("shut") ? { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" } : { type: "web_fetch_result", url, content: { type: "document", source: process.env.SELFTEST_PAGES ? { type: "text", media_type: "text/plain", data: `The page.\n\n${proof}` } : { type: "base64", media_type: "application/pdf", data: "JVBERi0=" }, title: "Page" }, retrieved_at: null } }]), text, stop);
}
function stream(model, first, text, stop = "end_turn") {
  const index = first.length, events = [
    { type: "message_start", message: { id: "msg_test", type: "message", role: "assistant", model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 0 } } },
    ...first.flatMap((content_block, i) => [{ type: "content_block_start", index: i, content_block }, { type: "content_block_stop", index: i }]),
    { type: "content_block_start", index, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index, delta: { type: "text_delta", text } },
    { type: "content_block_stop", index },
    { type: "message_delta", delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: Number(process.env.SELFTEST_TOKENS ?? 1000) } },
    { type: "message_stop" }];
  return new Response(events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream" } });
}

// A hum as long as the words would take, with 0.3 s of silence on both sides like the real voice.
function speech(body) {
  const { text } = JSON.parse(body), PAD = 0.3, d = text.length / 14;
  note({ service: "elevenlabs", chars: text.length });
  // One line ends as some real ones do: nearly a second of silence, then a scrap of sound.
  const scrap = /^So who had given/.test(text) ? `,apad=pad_dur=0.6[a];sine=f=300:r=44100:d=0.06[b];[a][b]concat=n=2:v=0:a=1` : "";
  const mp3 = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `sine=f=180:r=44100:d=${d.toFixed(3)}`, "-filter_complex", `[0:a]adelay=${PAD * 1000},apad=pad_dur=${PAD}${scrap}`, "-b:a", "128k", "-f", "mp3", "pipe:1"]);
  const chars = [...text], at = (i) => +(PAD + (i * d) / chars.length).toFixed(3);
  return json({ audio_base64: mp3.toString("base64"), alignment: { characters: chars, character_start_times_seconds: chars.map((_, i) => at(i)), character_end_times_seconds: chars.map((_, i) => at(i + 1)) } });
}

// With $SELFTEST_PHOTO the photo search of Commons refuses ("much": because we ask too much), and its lists give these; "stop" ends
// them at the second request. Wikipedia knows the names: two men are called Paul Reed, and Thomas Grey stands for several.
const PHOTO_LISTS = { "John Hay": ["John Hay, 1903", "John Hay, statue, 2015", "John Hay, closed"], "Paul Reed": ["Paul Reed, engineer"], "Thomas Grey": ["Thomas Grey"], "Culebra Cut": ["Culebra Cut"], "Culebra Cut in 1912": ["Steam shovel at work"], "Gatun Locks": ["Category:Building of Gatun Locks"], "Building of Gatun Locks": ["Gatun Locks, 1912"] };
const WIKI = { "John Hay": "Q1", "Paul Reed (engineer)": "Q2", "Paul Reed": "Q3", "Thomas Grey": "", "Gaillard Cut": "Q4" };
function photoLists(p) {
  note({ service: "photo-lists", list: p.get("cmtitle")?.slice(9) });
  if (process.env.SELFTEST_PHOTO === "stop" && requestsOf("photo-lists") > 1) return new Response("", { status: 429, headers: { "retry-after": "600" } });
  const titles = (p.get("titles") ?? "").split("|"), v = (value) => ({ value });
  if (p.get("prop") === "categoryinfo") return json({ query: { pages: Object.fromEntries(titles.map((title, i) => [i, { title, ...(PHOTO_LISTS[title.slice(9)] ? { categoryinfo: { size: 1 } } : { missing: "" }) }])) } });
  if (p.get("list")) return json({ query: { categorymembers: PHOTO_LISTS[p.get("cmtitle").slice(9)].map((t) => ({ title: t.startsWith("Category:") ? t : `File:${t}.jpg` })) } });
  return json({ query: { pages: Object.fromEntries(titles.map((title, i) => [i, { title, imageinfo: [{ url: `https://upload.wikimedia.org/${i}.jpg`, descriptionurl: `https://commons.wikimedia.org/wiki/${i}`, width: 1200, height: 900, size: 50000, mime: "image/jpeg", extmetadata: { LicenseShortName: v(/closed/.test(title) ? "CC BY-NC 4.0" : "Public domain"), DateTimeOriginal: v("") } }] }])) } });
}
function wiki(p) {
  const goes = { "Sir Paul Reed": "Paul Reed (engineer)", "Culebra Cut": "Gaillard Cut" }, asked = p.get("titles").split("|"), to = asked.map((t) => goes[t] ?? t);
  return json({ query: { redirects: asked.filter((t) => goes[t]).map((t) => ({ from: t, to: goes[t] })), pages: Object.fromEntries(to.map((title, i) => [i, title in WIKI ? { title, pageprops: WIKI[title] ? { wikibase_item: WIKI[title] } : { disambiguation: "" } } : { title, missing: "" }])) } });
}

// Two photos for every search: the best match may not be used commercially, the other is in the public domain.
function commons(url) {
  const q = url.searchParams.get("gsrsearch") ?? "", v = (value) => ({ value });
  if (process.env.SELFTEST_PHOTO) { if (!q) return photoLists(url.searchParams); note({ service: "commons", query: q }); return process.env.SELFTEST_PHOTO === "much" ? new Response("", { status: 429 }) : json({ error: { code: "cirrussearch-too-busy-error", info: "Search is currently too busy." } }); }
  // Its lists by subject, asked for when the search refuses. Only "lists" gives them out; "lists-stop" does until the second request.
  if (!url.searchParams.has("gsrsearch")) { const p = url.searchParams, titles = (p.get("titles") ?? "").split("|"), film = process.env.SELFTEST_FILM ?? ""; note({ service: "commons-lists", list: p.get("cmtitle")?.slice(9) });
    if (film === "lists-stop" && requestsOf("commons-lists") > 1) return new Response("You are making too many requests to the API.", { status: 429, headers: { "retry-after": "600" } });
    if (!film.startsWith("lists")) return json({ error: { code: "too-busy", info: "Search is currently too busy." } });
    if (p.get("prop") === "categoryinfo") return json({ query: { pages: Object.fromEntries(titles.map((title, i) => [i, { title, ...(/^Category:(Videos of the )?Panama Canal$/.test(title) ? { categoryinfo: { size: 3 } } : { missing: "" }) }])) } });
    if (p.get("list")) return json({ query: { categorymembers: (p.get("cmtitle") === "Category:Panama Canal" ? ["Category:Videos of the Panama Canal", "File:Canal.jpg"] : ["File:Scavo del canale, 1913.webm", "File:Canal spoken.ogg"]).map((title) => ({ title })) } });
    return json({ query: { pages: Object.fromEntries(titles.map((title, i) => [i, { title, imageinfo: [{ url: `https://upload.wikimedia.org/${i}`, descriptionurl: `https://commons.wikimedia.org/wiki/${i}`, mime: /ogg$/.test(title) ? "application/ogg" : "video/webm", size: 20971520, height: /ogg$/.test(title) ? 0 : 480, duration: 40, extmetadata: { LicenseShortName: v("Public domain") } }] }])) } }); }
  note({ service: "commons", query: q });
  if (/filetype:video/.test(q) && process.env.SELFTEST_FILM === "slow") return new Response("", { status: 429, headers: { "retry-after": "600" } });
  if (/filetype:video/.test(q)) return json(process.env.SELFTEST_FILM === "late" && requestsOf("commons") > 3 ? { query: { pages: { 1: { title: "File:Canal at work, 1912.webm", imageinfo: [{ url: "https://upload.wikimedia.org/late.webm", descriptionurl: "https://commons.wikimedia.org/wiki/late", mime: "video/webm", size: 20971520, height: 480, duration: 40, extmetadata: { LicenseShortName: v("Public domain"), DateTimeOriginal: v("1912"), ImageDescription: v("Panama Canal, before its opening") } }] } } } } : process.env.SELFTEST_FILM ? { error: { code: "too-busy", info: "Search is currently too busy." } } : {}); // as Commons says it, in a good answer
  const page = (index, name, licence) => ({ index, title: `File:${name}.jpg`, imageinfo: [{ url: `https://upload.wikimedia.org/${encodeURIComponent(name)}.jpg`, thumburl: "", descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(name)}`,
    width: 1200, height: 900, size: 50000, mime: "image/jpeg", extmetadata: { LicenseShortName: v(licence), Artist: v("Test artist"), DateTimeOriginal: v("1903") } }] });
  return json({ query: { pages: { 1: page(1, `${q} best`, "CC BY-NC 4.0"), 2: page(2, q, "Public domain") } } });
}

// With $SELFTEST_FILM the Internet Archive has these reels, whatever is searched for.
function reels(url) {
  if (url.pathname.startsWith("/download/")) { note({ service: "download", file: url.pathname }); return new Response(fs.readFileSync(path.join(dir, "reel.mp4"))); }
  note({ service: "archive" }); const id = url.pathname.match(/^\/metadata\/(.+)/)?.[1];
  if (id) { const r = REELS.find((x) => x.identifier === id); return json({ metadata: { sound: r.sound, shotlist: r.shotlist }, files: [{ name: `${id}.mp4`, size: String(20 * 1048576), height: "480", length: String(r.length) }] }); }
  return json(url.pathname === "/advancedsearch.php" ? { response: { docs: process.env.SELFTEST_FILM === "hold" ? [] : REELS } } : {});
}

// The US National Archives: a photo and a film that fit, and what must be left out: rights unsure, another time, no date, another
// subject. "Zebra" stands in every title and description, so that a test can see whether any of it was kept.
const RECORDS = [[1, "John Hay, zebra", 1903], [2, "John Hay, zebra two", 1903, "Restricted - Possibly"], [3, "John Hay, zebra three", 1949], [4, "John Hay, zebra four", null], [5, "A harbor, zebra", 1903]];
function usArchives(url, init) {
  const p = url.searchParams, film = p.get("typeOfMaterials") === "Moving Images", ids = p.get("naId")?.split(",").map(Number); note({ service: "us-archives", path: url.pathname, query: p.get("q"), ids, keyInAddress: url.href.includes("test-key"), key: new Headers(init.headers).get("x-api-key") === "test-key" });
  return json({ body: { hits: { hits: RECORDS.map(([naId, title, year, status = "Unrestricted"]) => ({ _source: { record: { naId: ids ? naId : naId + (film ? 10 : 0), title, scopeAndContentNote: "Zebra note", useRestriction: { status }, ...(year ? { productionDates: [{ year }] } : {}), digitalObjects: [{ objectType: film ? "Audio/Visual File (MP4)" : "Image (JPG)", objectUrl: `https://catalog.archives.gov/zebra/${naId}.jpg`, objectFileSize: 2097152 }] } } })) } } });
}

// Europeana, as its records really come: one with everything; one without its size, which its host gives; one whose date is only
// in the record, at an archive that wants no programs; and three that are no use: several dates, a page, a closed licence.
function europeana(url, init) {
  const key = new Headers(init.headers).get("x-api-key"); note({ service: "europeana", path: url.pathname, q: url.searchParams.getAll("qf"), query: url.searchParams.get("query"), keyInAddress: /test-key|wskey/.test(url.href) });
  if (key !== "test-key") return json({ success: false, error: "Invalid API key" }, 401);
  const file = (id) => `https://${id === "hand" ? "closed" : "film"}.example.org/files/${id}.mp4`;
  const item = (id, title, year, rights = "http://creativecommons.org/publicdomain/mark/1.0/") => ({ id: `/1/${id}`, guid: `https://www.europeana.eu/item/1/${id}?utm_source=api`, title: [title], ...(year ? { year } : {}), rights: [rights], dataProvider: ["Test Filmarchief"], edmIsShownBy: [file(id)], edmIsShownAt: [`https://closed.example.org/media/${id}`] });
  const dated = [item("good", "Opening van het kanaal", ["1914"], "https://creativecommons.org/licenses/by-sa/3.0/"), item("dates", "Het kanaal", ["1914", "1998"]), item("page", "Een speler", ["1914"]), item("nc", "Niet vrij", ["1914"], "http://creativecommons.org/licenses/by-nc/4.0/"), item("nosize", "Zonder maat", ["1914"])];
  if (url.pathname.endsWith("search.json")) return json({ success: true, items: url.searchParams.getAll("qf").some((q) => q.startsWith("YEAR")) ? dated : [...dated, item("hand", "Weeknummer 14-33"), item("late", "Weeknummer 75-34")] });
  const id = url.pathname.split("/").at(-1).replace(".json", ""), made = { hand: "#1914-08-15", late: "#1975-01-01" }[id];
  return json({ success: true, object: { proxies: [{ europeanaProxy: true, ...(made ? { dctermsCreated: { def: [made] } } : {}) }, { dcDescription: { nl: ["Schepen varen door de sluizen"], en: ["Ships pass through the locks"] } }],
    aggregations: [{ webResources: [{ about: file(id), ebucoreHeight: 480, ...(["nosize", "hand"].includes(id) ? {} : { ebucoreHasMimeType: id === "page" ? "text/html" : "video/mp4", ebucoreFileByteSize: 20971520, ebucoreDuration: "90000" }) }] }] } });
}
function filmHost(url, init) {
  note({ service: "film-host", host: url.hostname, path: url.pathname, method: init.method ?? "GET" });
  if (url.pathname === "/robots.txt") return new Response(url.hostname.startsWith("closed") ? "User-agent: *\nDisallow: /files/\n" : "User-agent: BadBot\nDisallow: /\n\nUser-agent: *\nDisallow: /admin/\n");
  return new Response(null, { headers: { "content-type": "video/mp4", "content-length": "31457280" } });
}

// YouTube: one search finds a film, a Short and a film that is also in the channel's list. The key must not be in the address.
function youtube(url, init) {
  const what = url.pathname.split("/").at(-1), q = url.searchParams; note({ service: "youtube", what, keyInAddress: /test-key|key=/.test(url.href) });
  if (new Headers(init.headers).get("x-goog-api-key") !== "test-key") return json({ error: { code: 400, message: "API key not valid", errors: [{ reason: "badRequest" }], details: [{ reason: "API_KEY_INVALID" }] } }, 400);
  const video = (id, duration) => ({ id, snippet: { title: `Video ${id}`, channelId: "UCtest", channelTitle: "Test channel", publishedAt: new Date(Date.now() - 864e6).toISOString() }, statistics: { viewCount: "123456" }, contentDetails: { duration } });
  if (what === "search") return json({ items: ["long1", "short1", "both1"].map((videoId) => ({ id: { videoId } })) });
  if (what === "playlistItems") return json({ items: [["both1", 5], ["old1", 400]].map(([videoId, d]) => ({ contentDetails: { videoId, videoPublishedAt: new Date(Date.now() - d * 864e5).toISOString() } })) });
  if (what === "videos") return json({ items: q.get("id").split(",").map((id) => video(id, id === "short1" ? "PT58S" : "PT21M5S")) });
  if (q.get("forHandle") === "@gone") return json({});
  return json({ items: [{ id: "UCtest", contentDetails: { relatedPlaylists: { uploads: "UUtest" } }, statistics: { subscriberCount: "1000" } }] });
}

globalThis.fetch = async (input, init = {}) => {
  const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url), host = url.hostname;
  if (["localhost", "127.0.0.1", "::1", "[::1]"].includes(host) || ["data:", "file:", "blob:"].includes(url.protocol)) return real(input, init);
  if (host === "api.anthropic.com" && url.pathname === "/v1/messages") return claude(init.body);
  if (host === "api.elevenlabs.io" && url.pathname.endsWith("/with-timestamps")) return speech(init.body);
  if (host === "www.googleapis.com" && url.pathname.startsWith("/youtube/v3/")) return youtube(url, init);
  if (host === "catalog.archives.gov") return usArchives(url, init);
  if (host === "api.europeana.eu") return europeana(url, init);
  if (["film.example.org", "closed.example.org"].includes(host)) return filmHost(url, init);
  if (host === "commons.wikimedia.org") return commons(url);
  if (host === "en.wikipedia.org" && process.env.SELFTEST_PHOTO) return wiki(url.searchParams);
  if (host === "www.wikidata.org") return json({ entities: { Q4: { sitelinks: { commonswiki: { title: "Category:Culebra Cut" } } } } });
  if (host === "en.wikipedia.org" && url.searchParams.has("redirects")) return json({ query: { redirects: [{ from: "Digging ships", to: "Panama Canal" }], pages: {} } });
  if (host === "upload.wikimedia.org") { note({ service: "download", file: decodeURIComponent(url.pathname.slice(1)) }); return new Response(fs.readFileSync(path.join(dir, "photo.jpg"))); }
  if (host === "archive.org" && process.env.SELFTEST_FILM) return reels(url);
  if (host === "archive.org" || host.endsWith("wikisource.org")) { note({ service: "archive" }); return json({}); }
  note({ service: "BLOCKED", host });
  throw new Error(`the test is offline, and something asked for ${host}`);
};
