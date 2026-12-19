// The recordings of a line. The one the film uses is in audio/.cache, under the line's words, its voice and the settings.
// When a line is recorded again in the same words, the recording it had goes to audio/.cache/takes/<key>.<n>.mp3, so that
// you can go back to it for free. Nothing here is ever deleted: every take was paid for.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const flat = (s) => String(s).replace(/\s+/g, " ").trim(), KINDS = ["mp3", "json"];
export const keyOf = (engine, voice, settings, text) => crypto.createHash("sha256").update(JSON.stringify([engine, voice, settings, text])).digest("hex").slice(0, 16);
// The key of a line as captions.json says the film was recorded.
export const lineKey = (cap, text) => keyOf(cap.engine === "elevenlabs" ? "el" : "mock", cap.voice, { model_id: cap.model, voice_settings: cap.settings }, flat(text));
export const takesDir = (audio) => path.join(audio, ".cache", "takes");
const now = (audio, key, x) => path.join(audio, ".cache", `${key}.${x}`), old = (audio, key, n, x) => path.join(takesDir(audio), `${key}.${n}.${x}`);

// The earlier recordings of a line, the newest first: [{ n, at }].
export function takesOf(audio, key) {
  const d = takesDir(audio); if (!fs.existsSync(d)) return [];
  return fs.readdirSync(d).map((f) => f.match(/^([0-9a-f]{16})\.(\d+)\.mp3$/)).filter((m) => m?.[1] === key && fs.existsSync(old(audio, key, m[2], "json")))
    .map((m) => ({ n: +m[2], at: fs.statSync(path.join(d, m[0])).mtime.toISOString() })).sort((a, b) => b.n - a.n);
}
// Keeps the recording in use as one more earlier take. Returns its number, or null when there is none yet.
export function setAside(audio, key) {
  if (!KINDS.every((x) => fs.existsSync(now(audio, key, x)))) return null;
  const n = (takesOf(audio, key)[0]?.n ?? 0) + 1; fs.mkdirSync(takesDir(audio), { recursive: true });
  for (const x of KINDS) fs.copyFileSync(now(audio, key, x), old(audio, key, n, x));
  return n;
}
// Puts an earlier take back in use; the one it replaces becomes an earlier take itself.
export function useTake(audio, key, n) {
  if (!takesOf(audio, key).some((t) => t.n === n)) throw new Error("That recording is not there any more");
  setAside(audio, key);
  for (const x of KINDS) { fs.copyFileSync(old(audio, key, n, x), now(audio, key, x)); fs.rmSync(old(audio, key, n, x)); }
}
