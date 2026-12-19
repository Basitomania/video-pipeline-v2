// Loaded into every program the test starts (node --import): replaces fetch, so nothing reaches the internet and
// nothing can be billed. Claude, ElevenLabs and Wikimedia Commons get stand-in answers; the Internet Archive and
// Wikisource find nothing; any other address is an error. Each request is noted in $SELFTEST_DIR/requests.jsonl.
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { answer, BLOG } from "./film.mjs";

const dir = process.env.SELFTEST_DIR, real = globalThis.fetch;
if (!dir) throw new Error("stand-ins.mjs is only for tests/run.mjs");
const note = (x) => fs.appendFileSync(path.join(dir, "requests.jsonl"), JSON.stringify(x) + "\n");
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
  note({ service: "claude", stage, blog: prompt.includes(BLOG), pages: prompt.match(/<pages>\s*([\s\S]*?)\s*<\/pages>/)?.[1].split("\n") });
  return stream(b.model, [], text, stop);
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
  const mp3 = execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `sine=f=180:r=44100:d=${d.toFixed(3)}`, "-af", `adelay=${PAD * 1000},apad=pad_dur=${PAD}`, "-b:a", "128k", "-f", "mp3", "pipe:1"]);
  const chars = [...text], at = (i) => +(PAD + (i * d) / chars.length).toFixed(3);
  return json({ audio_base64: mp3.toString("base64"), alignment: { characters: chars, character_start_times_seconds: chars.map((_, i) => at(i)), character_end_times_seconds: chars.map((_, i) => at(i + 1)) } });
}

// Two photos for every search: the best match may not be used commercially, the other is in the public domain.
function commons(url) {
  const q = url.searchParams.get("gsrsearch") ?? "", v = (value) => ({ value });
  note({ service: "commons", query: q });
  const page = (index, name, licence) => ({ index, title: `File:${name}.jpg`, imageinfo: [{ url: `https://upload.wikimedia.org/${encodeURIComponent(name)}.jpg`, thumburl: "", descriptionurl: `https://commons.wikimedia.org/wiki/${encodeURIComponent(name)}`,
    width: 1200, height: 900, size: 50000, mime: "image/jpeg", extmetadata: { LicenseShortName: v(licence), Artist: v("Test artist"), DateTimeOriginal: v("1903") } }] });
  return json({ query: { pages: { 1: page(1, `${q} best`, "CC BY-NC 4.0"), 2: page(2, q, "Public domain") } } });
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
  if (host === "commons.wikimedia.org") return commons(url);
  if (host === "upload.wikimedia.org") { note({ service: "download", file: decodeURIComponent(url.pathname.slice(1)) }); return new Response(fs.readFileSync(path.join(dir, "photo.jpg"))); }
  if (host === "archive.org" || host.endsWith("wikisource.org")) { note({ service: "archive" }); return json({}); }
  note({ service: "BLOCKED", host });
  throw new Error(`the test is offline, and something asked for ${host}`);
};
