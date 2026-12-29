#!/usr/bin/env node
// Voice step: narration.txt -> voice.wav + captions.json + captions.srt, using ElevenLabs.
// Output matches what explainer-video's edge-tts step writes, so scenes use it unchanged.
//
// usage (run from video-pipeline/):
//   node tools/voice/run.mjs --list-voices
//   node tools/voice/run.mjs --project projects/<slug> --audition <id>,<id>,<id> [--lines 3]
//   node tools/voice/run.mjs --project projects/<slug> --voice <id> [--out dir]
//
// options:
//   --model eleven_multilingual_v2   ElevenLabs model id
//   --pause 0.5                       seconds of silence between narration lines
//   --chapter-pause 1.4               seconds of silence where a new chapter starts (needs lines.json)
//   --jobs 2                          lines requested from ElevenLabs at once (more can hit its concurrency limit)
//   --no-trim                         keep the silence ElevenLabs leaves at the start and end of each clip
//   --max-pause 0.7                   shorten pauses inside a line to at most this many seconds (0 = leave them)
//   --stability 0.45 --similarity 0.8 --style 0.15 --speed 1.0
//   --max-usd 5                       refuse to start if the lines still to record would cost more than this
//   --again C2-L4,C2-L7               record these lines again in the same words (paid); the recording they had is kept
//   --take C2-L4:1                    go back to an earlier recording of a line (free)
//   --dry-run                         count characters and stop (no API call)
//   --mock                            use macOS `say` instead of the API, to test the plumbing for free
//
// The API key comes from ELEVENLABS_API_KEY or video-pipeline/.env. It is never printed.
// A project's voice is paid for only once its script is approved: node tools/approve.mjs script --project projects/<slug>
// (--mock, --dry-run and --audition do not ask), and only for lines that were fact-checked as they read now (tools/lib/checked.mjs).
// Each line's audio is cached by its text and voice settings, so a re-run only pays for changed lines.
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startRun } from "../lib/runlog.mjs";
import { checkVoice } from "../lib/checks.mjs";
import { requireScript } from "../lib/approvals.mjs";
import { requireChecked } from "../lib/checked.mjs";
import { parseLimit } from "../lib/budget.mjs";
import { keyOf as keyFor, setAside, useTake } from "../lib/takes.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const API = "https://api.elevenlabs.io";
const PRICE_PER_1K = 0.10; // rough, Multilingual v2 API rate reported Sept 2026; plans bill in credits instead

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));

const envFile = path.join(root, ".env");
function env(name) {
  if (process.env[name]) return process.env[name].trim();
  if (!fs.existsSync(envFile)) return undefined;
  const m = fs.readFileSync(envFile, "utf8").match(new RegExp(`^\\s*${name}\\s*=\\s*["']?([^"'\\s#]+)`, "m"));
  return m?.[1];
}
function apiKey() {
  const k = env("ELEVENLABS_API_KEY");
  if (!k) throw new Error(`No ElevenLabs key. Add ELEVENLABS_API_KEY=... to ${envFile} (or export it), then re-run.`);
  return k;
}

async function api(pathname, { method = "GET", body, query = "" } = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(`${API}${pathname}${query}`, {
      method,
      headers: { "xi-api-key": apiKey(), ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (res.ok) return res.json();
    const text = await res.text();
    if ((res.status === 429 || res.status >= 500) && attempt < 5) {
      const wait = 2 ** attempt * 1000;
      console.log(`  ElevenLabs ${res.status}, retrying in ${wait / 1000}s`);
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    if (res.status === 401) throw new Error(`ElevenLabs refused the request (401): ${text.slice(0, 300)}\nIf it mentions a missing permission, edit the key in ElevenLabs (Developers > API Keys) and allow it; otherwise check ELEVENLABS_API_KEY.`);
    throw new Error(`ElevenLabs ${res.status}: ${text.slice(0, 400)}`);
  }
}

// ---------------------------------------------------------------- list voices
if (args["list-voices"]) {
  const { voices } = await api("/v1/voices");
  console.log("Voices in your ElevenLabs account (add more from the Voice Library with 'Add to my voices'):\n");
  for (const v of voices) {
    const labels = Object.values(v.labels ?? {}).join(", ");
    console.log(`${v.voice_id}  ${v.name.padEnd(28)} ${(v.category ?? "").padEnd(12)} ${labels}`);
  }
  process.exit(0);
}

// ---------------------------------------------------------------- inputs
if (!args.project && !args.text) {
  console.error("usage: run.mjs --project projects/<slug> (--voice <id> | --audition <id>,<id>) | --list-voices");
  process.exit(1);
}
const project = args.project ? path.resolve(args.project) : null;
const textFile = args.text ? path.resolve(args.text) : path.join(project, "narration.txt");
// A long-form project has lines.json (ids and chapters); otherwise one line per paragraph.
const linesJson = !args.text && project && fs.existsSync(path.join(project, "lines.json")) ? JSON.parse(fs.readFileSync(path.join(project, "lines.json"), "utf8")) : null;
let lines = linesJson ? linesJson.map((l) => l.text.replace(/\s+/g, " ").trim())
  : fs.readFileSync(textFile, "utf8").split(/\n\s*\n/).map((s) => s.replace(/\s+/g, " ").trim()).filter(Boolean);
const meta = linesJson ?? lines.map((_, i) => ({ id: `L${i + 1}`, chapter: null }));
const settings = {
  model_id: args.model ?? "eleven_multilingual_v2",
  voice_settings: {
    stability: Number(args.stability ?? 0.45),
    similarity_boost: Number(args.similarity ?? 0.8),
    style: Number(args.style ?? 0.15),
    use_speaker_boost: true,
    speed: Number(args.speed ?? 1.0),
  },
};
const pause = Number(args.pause ?? 0.5);
const chapterPause = Number(args["chapter-pause"] ?? 1.4);
const maxPause = Number(args["max-pause"] ?? 0.7);
const chars = (ls) => ls.reduce((n, l) => n + l.length, 0);
const money = (n) => `~$${((n / 1000) * PRICE_PER_1K).toFixed(2)} at API rates`;

// A line's recording is kept under its words, its voice and the settings.
const keyOf = (voiceId, text) => keyFor(args.mock ? "mock" : "el", voiceId, settings, text);
// Lines to record again although their words have not changed.
const again = new Set(typeof args.again === "string" ? args.again.split(",").map((s) => s.trim()).filter(Boolean) : []);
for (const id of again) if (!meta.some((l) => l.id === id)) { console.error(`--again: there is no line ${id}`); process.exit(1); }
if ("again" in args && !again.size) { console.error("--again needs a line, e.g. --again C2-L4"); process.exit(1); }
function unrecorded(dir, id) { const kept = (t) => ["mp3", "json"].every((x) => fs.existsSync(path.join(dir, ".cache", `${keyOf(id, t)}.${x}`))); return lines.map((text, i) => ({ id: meta[i].id, text })).filter((l) => again.has(l.id) || !kept(l.text)); }
if (args["dry-run"]) {
  // What is still to pay for, given what is kept: --dry-run --json --voice <id>
  if (args.json) {
    const id = args.voice ?? env("ELEVENLABS_VOICE_ID"), todo = unrecorded(path.join(project, "audio"), id), n = chars(todo.map((l) => l.text));
    console.log(JSON.stringify({ voice: id ?? null, lines: lines.length, todo: todo.map((l) => l.id), fresh: todo.map((l) => l.id).filter((x) => !again.has(x)), chars: n, usd: +((n / 1000) * PRICE_PER_1K).toFixed(3) }));
    process.exit(0);
  }
  console.log(`${lines.length} lines, ${chars(lines)} characters (${money(chars(lines))}).`);
  if (args.audition) {
    const n = Number(args.lines ?? 3), ids = String(args.audition).split(",");
    console.log(`Audition of ${ids.length} voices x ${n} lines: ${chars(lines.slice(0, n)) * ids.length} characters.`);
  }
  process.exit(0);
}

// ---------------------------------------------------------------- synthesis
const sh = (cmd, a) => execFileSync(cmd, a, { stdio: ["ignore", "pipe", "pipe"] }).toString().trim();
const duration = (f) => Number(sh("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", f]));

// One line of narration -> { mp3, chars: [{c, start, end}] }, cached on disk.
async function synth(cacheDir, voiceId, text, prev, next, fresh) {
  const key = keyOf(voiceId, text);
  const kept = path.join(cacheDir, `${key}.mp3`), meta = path.join(cacheDir, `${key}.json`);
  if (!fresh && fs.existsSync(kept) && fs.existsSync(meta)) return { mp3: kept, chars: JSON.parse(fs.readFileSync(meta, "utf8")), cached: true };

  // Under another name until it is whole: a request that fails leaves the recording there was.
  const mp3 = path.join(cacheDir, `${key}.new.mp3`);
  let alignment;
  if (args.mock) {
    // Free plumbing test: macOS `say`, with character times spread evenly over the clip.
    const aiff = mp3.replace(/\.mp3$/, ".aiff");
    sh("say", ["-o", aiff, text]);
    sh("ffmpeg", ["-y", "-i", aiff, "-ar", "44100", mp3]);
    fs.unlinkSync(aiff);
    const d = duration(mp3), step = d / text.length;
    alignment = [...text].map((c, i) => ({ c, start: i * step, end: (i + 1) * step }));
  } else {
    const r = await api(`/v1/text-to-speech/${voiceId}/with-timestamps`, {
      method: "POST",
      query: "?output_format=mp3_44100_128",
      body: { text, ...settings, previous_text: prev || undefined, next_text: next || undefined },
    });
    fs.writeFileSync(mp3, Buffer.from(r.audio_base64, "base64"));
    const a = r.alignment;
    alignment = a.characters.map((c, i) => ({ c, start: a.character_start_times_seconds[i], end: a.character_end_times_seconds[i] }));
  }
  setAside(path.dirname(cacheDir), key);
  fs.renameSync(mp3, kept); fs.writeFileSync(meta, JSON.stringify(alignment));
  return { mp3: kept, chars: alignment, cached: false };
}

// Character timings -> word timings (a word is a run of non-space characters).
function wordsOf(chars, offset) {
  const words = [];
  let cur = null;
  for (const { c, start, end } of chars) {
    if (/\s/.test(c)) { if (cur) words.push(cur); cur = null; continue; }
    if (!cur) cur = { text: "", start, end };
    cur.text += c;
    cur.end = end;
  }
  if (cur) words.push(cur);
  return words.map((w) => ({ text: w.text, start: +(w.start + offset).toFixed(3), end: +(w.end + offset).toFixed(3) }));
}

// Same grouping as explainer-video's tts_align.py, but cues never cross a narration line.
function cuesOf(words, maxWords = 7) {
  const cues = [];
  let buf = [];
  const flush = () => {
    if (!buf.length) return;
    cues.push({ start: buf[0].start, end: Math.max(buf.at(-1).end, +(buf[0].start + 0.45).toFixed(3)),
      text: buf.map((w) => w.text).join(" "), words: buf });
    buf = [];
  };
  for (const w of words) {
    buf.push(w);
    if (buf.length >= maxWords || (/[.!?,;:]["”']?$/.test(w.text) && buf.length >= 3)) flush();
  }
  flush();
  return cues;
}

const srtTime = (s) => {
  const ms = Math.max(0, Math.round(s * 1000));
  const p = (n, w = 2) => String(n).padStart(w, "0");
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
};

// ElevenLabs pads each clip with silence; with one clip per line that adds up
// (44s of a 158s narration). Cut each clip to its speech so --pause alone sets the gap.
function speechBounds(wav) {
  const d = duration(wav);
  const log = spawnSync("ffmpeg", ["-i", wav, "-af", "silencedetect=noise=-45dB:d=0.05", "-f", "null", "-"]).stderr.toString();
  const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
  const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  let from = 0, to = d;
  if (starts.length && starts[0] <= 0.02 && ends.length) from = ends[0];
  // Some clips end on a scrap of sound after a long silence (three of 53 lines on Panama, Dec 2026): that is not speech.
  const lastStart = starts.at(-1), scrap = ends.length === starts.length && ends.at(-1) - lastStart >= 0.3 && d - ends.at(-1) <= 0.15;
  if (lastStart !== undefined && (ends.length < starts.length || ends.at(-1) >= d - 0.02 || scrap) && lastStart > from) to = lastStart;
  const lo = Math.max(0, from - 0.04), hi = Math.min(d, to + 0.12);
  // Pauses inside the speech, for --max-pause.
  const inner = starts.map((st, k) => [st, ends[k]]).filter(([a, b]) => b !== undefined && a > lo + 0.02 && b < hi - 0.02);
  return { from: lo, to: hi, inner };
}

// Keep [from, to] of a clip, shortening inner pauses to maxPause. Returns a function
// mapping clip time to new time, so the word timings follow the cut.
function cutClip(wav, out, b, maxPause) {
  const removed = []; // [start, end] in clip time
  if (maxPause > 0) {
    for (const [a, z] of b.inner) {
      if (z - a > maxPause) removed.push([a + maxPause / 2, z - maxPause / 2]);
    }
  }
  const keep = [];
  let cur = b.from;
  for (const [a, z] of removed) { keep.push([cur, a]); cur = z; }
  keep.push([cur, b.to]);
  const filters = keep.map(([a, z], k) => `[0:a]atrim=${a.toFixed(3)}:${z.toFixed(3)},asetpts=PTS-STARTPTS[s${k}]`);
  const graph = `${filters.join(";")};${keep.map((_, k) => `[s${k}]`).join("")}concat=n=${keep.length}:v=0:a=1[out]`;
  sh("ffmpeg", ["-y", "-i", wav, "-filter_complex", graph, "-map", "[out]", "-c:a", "pcm_s16le", out]);
  const whole = keep.reduce((n, [a, z]) => n + z - a, 0); // a word timed into what was cut off ends where the clip does
  return (x) => {
    let y = x - b.from;
    for (const [a, z] of removed) {
      if (x >= z) y -= z - a;
      else if (x > a) y -= x - a;
    }
    return Math.min(whole, Math.max(0, y));
  };
}

async function render(voiceId, lineSet, outDir, { label } = {}) {
  const cacheDir = path.join(outDir, ".cache");
  fs.mkdirSync(cacheDir, { recursive: true });
  const work = fs.mkdtempSync(path.join(cacheDir, "mix-"));
  const lead = 0.1;
  const silence = (d, name) => {
    const f = path.join(work, name);
    sh("ffmpeg", ["-y", "-f", "lavfi", "-i", `anullsrc=r=48000:cl=stereo`, "-t", String(d), f]);
    return f;
  };
  const parts = [silence(lead, "lead.wav")];
  const gap = silence(pause, "gap.wav");
  const chapterGap = silence(chapterPause, "chapter-gap.wav");
  // Request every line first, a few at a time (a long script has hundreds), then assemble in order.
  const synthAll = new Array(lineSet.length);
  let nextLine = 0;
  await Promise.all(Array.from({ length: Number(args.jobs ?? 2) }, async () => {
    while (nextLine < lineSet.length) {
      const i = nextLine++;
      synthAll[i] = await synth(cacheDir, voiceId, lineSet[i], lineSet[i - 1], lineSet[i + 1], again.has(meta[i]?.id));
      process.stdout.write(`  ${label ?? "voice"} ${synthAll.filter(Boolean).length}/${lineSet.length}\r`);
    }
  }));
  process.stdout.write("\n");
  let t = lead, paid = 0;
  const words = [], cues = [], spans = [];
  for (let i = 0; i < lineSet.length; i++) {
    const s = synthAll[i];
    if (!s.cached) paid += lineSet[i].length;
    const wav = path.join(work, `l${i}.wav`);
    sh("ffmpeg", ["-y", "-i", s.mp3, "-ar", "48000", "-ac", "2", wav]);
    let chars = s.chars;
    if (!args["no-trim"]) {
      const b = speechBounds(wav);
      const cut = path.join(work, `l${i}-trim.wav`);
      const map = cutClip(wav, cut, b, maxPause);
      fs.renameSync(cut, wav);
      chars = s.chars.map((ch) => ({ ...ch, start: map(ch.start), end: map(ch.end) }));
    }
    const w = wordsOf(chars, t);
    words.push(...w);
    cues.push(...cuesOf(w));
    parts.push(wav);
    const len = duration(wav);
    spans.push({ index: i, id: meta[i]?.id, chapter: meta[i]?.chapter ?? null, start: +t.toFixed(3), end: +(t + len).toFixed(3), text: lineSet[i] });
    t += len;
    if (i < lineSet.length - 1) {
      const newChapter = meta[i + 1]?.chapter && meta[i + 1].chapter !== meta[i]?.chapter;
      const own = Number(meta[i]?.pause_after) || 0;   // a longer moment after this line, set by hand in lines.json
      parts.push(own ? silence(own, `own${i}.wav`) : newChapter ? chapterGap : gap); t += own || (newChapter ? chapterPause : pause);
    }
  }
  process.stdout.write("\n");
  const list = path.join(work, "list.txt");
  fs.writeFileSync(list, parts.map((p) => `file '${p}'`).join("\n"));
  const joined = path.join(work, "joined.wav");
  sh("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", list, "-c", "copy", joined]);
  // Voice-only loudness; the film mixer brings the final mix to -14 LUFS.
  const out = path.join(outDir, "voice.wav");
  sh("ffmpeg", ["-y", "-i", joined, "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ar", "48000", "-ac", "2", out]);
  fs.rmSync(work, { recursive: true, force: true });
  return { out, words, cues, lines: spans, duration: duration(out), paid };
}

// ---------------------------------------------------------------- audition
if (args.audition) {
  const ids = String(args.audition).split(",").map((s) => s.trim()).filter(Boolean);
  const sample = lines.slice(0, Number(args.lines ?? 3));
  const dir = path.join(args.out ? path.resolve(args.out) : path.join(project ?? path.dirname(textFile), "audio"), "audition");
  fs.mkdirSync(dir, { recursive: true });
  const names = {};
  if (!args.mock) {
    try { for (const v of (await api("/v1/voices")).voices) names[v.voice_id] = v.name; } catch { /* names are cosmetic */ }
  }
  let paid = 0;
  for (const id of ids) {
    const name = (names[id] ?? id).replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    const r = await render(id, sample, path.join(dir, ".work", id), { label: name });
    const mp3 = path.join(dir, `${name}.mp3`);
    sh("ffmpeg", ["-y", "-i", r.out, "-b:a", "160k", mp3]);
    paid += r.paid;
    console.log(`  ${mp3}  (${r.duration.toFixed(1)}s)`);
  }
  console.log(`Audition done: ${args.mock ? "mock, nothing billed" : `${paid} characters billed (${money(paid)})`}. Pick one and re-run with --voice <id>.`);
  process.exit(0);
}

// ---------------------------------------------------------------- full narration
const voiceId = args.voice ?? env("ELEVENLABS_VOICE_ID");
if (!voiceId) throw new Error("Pass --voice <id> (see --list-voices), or run --audition first.");
const outDir = args.out ? path.resolve(args.out) : path.join(project ?? path.dirname(textFile), "audio");
fs.mkdirSync(outDir, { recursive: true });
console.log(`${lines.length} lines, ${chars(lines)} characters, voice ${voiceId}, model ${settings.model_id}${args.mock ? " (mock)" : ""}`);
const log = project ? startRun(project, "voice", { tool: args.mock ? "voice-mock" : "voice" }) : null;
if (args.take) {
  const [, id, n] = String(args.take).match(/^([\w-]+):(\d+)$/) ?? [], i = meta.findIndex((l) => l.id === id);
  if (i < 0) { console.error("--take needs a line and the number of an earlier recording, e.g. --take C2-L4:1"); process.exit(1); }
  // The whole narration is put together again, and that must not pay for anything.
  const todo = unrecorded(outDir, voiceId); if (todo.length) { console.error(`Record ${todo.map((l) => l.id).join(", ")} first: ${todo.length > 1 ? "they have" : "it has"} changed since.`); process.exit(1); }
  useTake(outDir, keyOf(voiceId, lines[i]), +n); console.log(`${id}: back to recording ${n}`);
}
if (!args.mock) {
  const todo = unrecorded(outDir, voiceId), n = chars(todo.map((l) => l.text)), usd = (n / 1000) * PRICE_PER_1K;
  // New words are recorded once somebody has held them against their source. Another reading of the same words asks nothing.
  if (linesJson) requireChecked(project, todo.map((l) => l.id).filter((id) => !again.has(id)));
  if (todo.length && project) requireScript(project);
  if (args["max-usd"] && usd > parseLimit(args["max-usd"])) throw new Error(`Not started: ${todo.length} lines are still to record, ${n} characters, ${money(n)}. The limit is $${args["max-usd"]}.`);
}
const r = await render(voiceId, lines, outDir);

const payload = { engine: args.mock ? "mock-say" : "elevenlabs", voice: voiceId, model: settings.model_id,
  settings: settings.voice_settings, duration: +r.duration.toFixed(3), lines: r.lines, cues: r.cues, words: r.words };
fs.writeFileSync(path.join(outDir, "captions.json"), JSON.stringify(payload, null, 2));
fs.writeFileSync(path.join(outDir, "captions.srt"),
  r.cues.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end)}\n${c.text}\n`).join("\n"));
console.log(`Wrote ${outDir}/voice.wav (${r.duration.toFixed(1)}s), captions.json, captions.srt`);
console.log(args.mock ? "Mock run: nothing billed." : `Billed this run: ${r.paid} characters (${money(r.paid)}); unchanged lines came from cache.`);
if (log) {
  log.step("narration", { out: path.relative(project, path.join(outDir, "voice.wav")), data: { lines: lines.length, seconds: +r.duration.toFixed(1), billed_chars: r.paid, engine: payload.engine } });
  if (!args.mock) log.cost((r.paid / 1000) * PRICE_PER_1K, { step: "narration", source: "elevenlabs", detail: `${r.paid} characters` });
  if (path.resolve(outDir) === path.join(project, "audio")) log.checks(checkVoice(project));
}
