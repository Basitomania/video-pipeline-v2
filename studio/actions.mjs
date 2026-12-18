// What the Studio may run: nothing outside this list, and no argument that is not checked here. An action is free, or
// it costs money or downloads files; then it needs a quote that the person has approved (server.mjs).
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const run = promisify(execFile), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f);
export class Refused extends Error {}
export const projectDir = (slug) => {
  if (!/^[\w][\w-]{0,79}$/.test(slug ?? "")) throw new Refused("That is not a project name");
  return path.join(ROOT, "projects", slug);
};
// The films there are. The folder may also hold a README, or a Git repository of its own.
export const films = () => { const d = path.join(ROOT, "projects"); return has(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && /^[\w][\w-]{0,79}$/.test(e.name)).map((e) => e.name) : []; };
const rel = (slug) => `projects/${slug}`;
const ids = (v, re, what) => { const list = (Array.isArray(v) ? v : String(v ?? "").split(",")).map((s) => String(s).trim()).filter(Boolean); if (list.some((x) => !re.test(x))) throw new Refused(`That is not a ${what}`); return list; };
const SCENE = /^C\d+-(S\d+[a-z]?|CARD)$/, CHAPTER = /^C\d+$/, SHORT = /^S\d+$/;
const tool = (f, ...a) => ["node", [path.join(ROOT, "tools", f), ...a]];
const capture = async ([cmd, a]) => { const r = await run(cmd, a, { cwd: ROOT, maxBuffer: 1 << 26 }).catch((e) => { throw new Refused((e.stderr || e.message).trim().split("\n").slice(-3).join(" ")); }); return r.stdout; };

// ---------------------------------------------------------------- what is set up on this Mac (never the keys themselves)
export function setup() {
  const env = has(path.join(ROOT, ".env")) ? fs.readFileSync(path.join(ROOT, ".env"), "utf8") : "", key = (n) => !!process.env[n] || new RegExp(`^\\s*${n}\\s*=\\s*["']?[^"'\\s#]`, "m").test(env);
  const onPath = (b) => (process.env.PATH ?? "").split(":").some((d) => has(path.join(d, b)));
  return { elevenlabs: key("ELEVENLABS_API_KEY"), claude: key("ANTHROPIC_API_KEY") || has(path.join(process.env.HOME ?? "", ".config", "anthropic")), blender: onPath("blender"), ffmpeg: onPath("ffmpeg"), python: has(path.join(ROOT, ".venv", "bin", "python")) };
}

// The narrator: this project's, else the one used last elsewhere, else the one in .env. With its settings, so kept lines are reused.
export function voiceOf(slug) {
  const cap = (s) => path.join(projectDir(s), "audio", "captions.json");
  const real = (f) => { if (!has(f)) return null; const c = J(f); return c.engine === "elevenlabs" ? { id: c.voice, settings: c.settings } : null; };
  const others = films().filter((s) => s !== slug && has(cap(s))).sort((a, b) => fs.statSync(cap(b)).mtimeMs - fs.statSync(cap(a)).mtimeMs);
  return real(cap(slug)) ?? others.map((s) => real(cap(s))).find(Boolean) ?? { id: null, settings: null };
}
const voiceArgs = (slug) => { const v = voiceOf(slug), s = v.settings; return [...(v.id ? ["--voice", v.id] : []), ...(s ? ["--stability", s.stability, "--similarity", s.similarity_boost, "--style", s.style, "--speed", s.speed ?? 1].map(String) : [])]; };
const needVoice = () => { if (!setup().elevenlabs) throw new Refused("No ElevenLabs key yet. Add ELEVENLABS_API_KEY=... to the .env file in the pipeline folder, then try again."); };

// ---------------------------------------------------------------- downloads waiting for a yes
export function waiting(slug) {
  const P = (...a) => path.join(projectDir(slug), ...a), assets = has(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {}, scenes = has(P("scenes.json")) ? J(P("scenes.json")).scenes : [], out = { pictures: [], film: [], posts: [] };
  const line = has(P("lines.json")) ? Object.fromEntries(J(P("lines.json")).map((l) => [l.id, l.text])) : {}, sceneLine = Object.fromEntries(scenes.map((s) => [s.id, line[s.line_id] ?? ""]));
  if (has(P("assets", "plan.json")) && has(P("assets", "candidates.json"))) {
    const plan = J(P("assets", "plan.json")), cand = J(P("assets", "candidates.json"));
    for (const [id, c] of Object.entries(cand)) {
      if (assets[id]?.images?.length || assets[id]?.video || plan[id]?.manual && plan[id].pick == null || !scenes.some((s) => s.id === id)) continue;
      out.pictures.push({ scene: id, line: sceneLine[id], wanted: c.asset_needed, pick: plan[id]?.pick ?? null,
        found: (c.found ?? []).map((f) => ({ title: f.title, source: f.source, page: f.page ?? f.url, thumb: f.thumb, licence: f.licence, by: f.artist, date: f.date, mb: f.bytes ? +(f.bytes / 1048576).toFixed(1) : null })) });
    }
  }
  if (has(P("assets", "footage.json"))) for (const [id, e] of Object.entries(J(P("assets", "footage.json")))) {
    if (assets[id]?.video && has(P("assets", assets[id].video))) continue;
    out.film.push({ scene: id, line: sceneLine[id], wanted: e.query, pick: e.pick ?? null, found: (e.found ?? []).map((f) => ({ title: f.title, source: f.source, page: f.page, licence: f.licence, date: f.year, mb: f.mb, seconds: f.seconds })) });
  }
  for (const s of scenes) if (s.post_url && assets[s.id]?.post !== s.post_url) out.posts.push({ scene: s.id, line: sceneLine[s.id], url: s.post_url, quote: s.post_quote ?? "" });
  return out;
}
export async function mapsMissing(slug) {
  if (!has(path.join(projectDir(slug), "scenes.json"))) return { tiles: 0, mb: 0, cities: [] };
  const [t, c] = await Promise.all([capture(tool("maps/terrain.mjs", "--project", rel(slug))), capture(tool("maps/city.mjs", "--project", rel(slug)))]);
  const m = t.match(/(\d+) tiles missing \(~([\d.]+) MB\)/);
  return { tiles: +(m?.[1] ?? 0), mb: +(m?.[2] ?? 0), cities: c.split("\n").filter((l) => /missing|not here|to download|needs/i.test(l) && !/^\s*0\b/.test(l) && !/--fetch/.test(l)).map((l) => l.trim()) };
}
const picked = (list) => list.filter((x) => x.pick != null && x.found[x.pick]).map((x) => ({ scene: x.scene, title: x.found[x.pick].title, from: x.found[x.pick].source, licence: x.found[x.pick].licence, mb: x.found[x.pick].mb }));
const sum = (list) => +list.reduce((n, x) => n + (x.mb ?? 0), 0).toFixed(1);
const lastNumber = (text) => +(text.match(/\$([\d.]+)(?!.*\$[\d.])/s)?.[1] ?? NaN);

// ---------------------------------------------------------------- the actions
// { label(p), args(slug, p) -> [cmd, args], quote?(slug, p) -> { usd | mb, detail, items } }. `stages` a script run can restart from.
export const STAGES = ["facts", "outline", "gaps", "write", "check", "revise", "polish", "scenes", "continuity", "board", "package", "report"];
const shortsOnly = (p) => { const l = ids(p.shorts, SHORT, "Short"); return l.length ? ["--only", l.join(",")] : []; };
const nextFilm = (slug) => { const dir = path.join(ROOT, "out"), n = has(dir) ? Math.max(0, ...fs.readdirSync(dir).map((f) => +(f.match(/^(\d+)-/)?.[1] ?? 0))) : 0; return path.join("out", `${String(n + 1).padStart(2, "0")}-${slug}.mp4`); };
function scriptArgs(slug, p) {
  const prior = has(path.join(projectDir(slug), "run.json")) ? J(path.join(projectDir(slug), "run.json")) : {}, topic = String(p.topic ?? prior.topic ?? "").trim(), angle = String(p.angle ?? prior.angle ?? "").trim(), minutes = Number(p.minutes ?? prior.minutes);
  if (topic.length < 8 || topic.length > 400 || topic.startsWith("--") || angle.startsWith("--") || angle.length > 600) throw new Refused("Describe the topic in a sentence, 8 to 400 characters");
  if (!(minutes >= 2 && minutes <= 60)) throw new Refused("Length: 2 to 60 minutes");
  if (p.from && !STAGES.includes(p.from)) throw new Refused("The script agent has no such stage");
  return ["--topic", topic, ...(angle ? ["--angle", angle] : []), "--minutes", String(minutes), "--out", rel(slug), ...(p.from ? ["--from", p.from] : [])];
}
export const ACTIONS = {
  script: { label: (p) => (p.from ? `Rewrite from “${p.from}”` : "Research and write the script"), args: (s, p) => tool("script-agent/run.mjs", ...scriptArgs(s, p)),
    quote: async (s, p) => { if (p.from === "report") return null; if (!setup().claude) throw new Refused("Claude is not set up yet: run `ant auth login`, or add ANTHROPIC_API_KEY to .env");
      const text = await capture(tool("script-agent/run.mjs", ...scriptArgs(s, p), "--estimate")); return { usd: lastNumber(text), about: true, pays: "Claude", detail: text.trim().split("\n").filter((l) => !/^Estimated/.test(l)).join(" ") + (p.from ? " Starting part-way costs less than this." : "") }; } },
  "find-pictures": { label: () => "Find archive pictures", args: (s) => tool("assets/search.mjs", "--project", rel(s)) },
  "get-pictures": { label: () => "Download pictures", args: (s) => tool("assets/search.mjs", "--project", rel(s), "--download"),
    quote: (s) => { const items = picked(waiting(s).pictures); if (!items.length) throw new Refused("No picked pictures are waiting"); return { mb: sum(items), items, detail: "From Wikimedia Commons, the Internet Archive and Wikisource" }; } },
  "find-film": { label: () => "Find archive film", args: (s) => tool("assets/footage.mjs", "--project", rel(s)) },
  "get-film": { label: () => "Download film", args: (s) => tool("assets/footage.mjs", "--project", rel(s), "--download"),
    quote: (s) => { const items = picked(waiting(s).film); if (!items.length) throw new Refused("No picked film is waiting"); return { mb: sum(items), items, detail: "From the Internet Archive and Wikimedia Commons" }; } },
  "get-posts": { label: () => "Capture social posts", args: (s) => tool("assets/social.mjs", "--project", rel(s), "--capture"),
    quote: (s) => { const items = waiting(s).posts.map((x) => ({ scene: x.scene, title: x.url, from: new URL(x.url).host })); if (!items.length) throw new Refused("No posts are waiting"); return { mb: 0, items, detail: "Opens each post in a hidden browser and takes a picture of it" }; } },
  "get-maps": { label: () => "Download map data", args: (s) => ["sh", ["-c", 'node tools/maps/terrain.mjs --project "$1" --fetch && node tools/maps/city.mjs --project "$1" --fetch', "maps", rel(s)]],
    quote: async (s) => { const m = await mapsMissing(s); if (!m.tiles && !m.cities.length) throw new Refused("No map data is missing"); return { mb: m.mb, items: [...(m.tiles ? [{ title: `${m.tiles} elevation tiles`, from: "AWS Terrain Tiles", mb: m.mb }] : []), ...m.cities.map((c) => ({ title: c, from: "OpenStreetMap" }))], detail: "Elevation for 3D maps, and streets for city shots" }; } },
  voice: { label: () => "Record the narration", args: (s) => { needVoice(); return tool("voice/run.mjs", "--project", rel(s), ...voiceArgs(s)); },
    quote: async (s) => { needVoice(); const q = JSON.parse(await capture(tool("voice/run.mjs", "--project", rel(s), "--dry-run", "--json", ...voiceArgs(s)))); if (!q.voice) throw new Refused("No narrator chosen yet. Add ELEVENLABS_VOICE_ID=... to .env");
      return q.chars ? { usd: q.usd, pays: "ElevenLabs", detail: `${q.todo.length} of ${q.lines} lines, ${q.chars.toLocaleString("en")} characters. The other lines are already recorded.`, items: q.todo.map((id) => ({ title: id })) } : null; } },
  "test-voice": { label: () => "Try it with the free test voice", args: (s) => { if (has(path.join(projectDir(s), "audio", "captions.json")) && J(path.join(projectDir(s), "audio", "captions.json")).engine === "elevenlabs") throw new Refused("This film already has its real voice, and the test voice would replace it"); return tool("voice/run.mjs", "--project", rel(s), "--mock", "--voice", "mock"); } },
  plan: { label: () => "Update the preview", args: (s) => tool("assemble/plan.mjs", "--project", rel(s), "--remotion") },
  three: { label: (p) => `Render 3D${p.scenes ? `: ${p.scenes}` : ""}`, args: (s, p) => { const l = ids(p.scenes, SCENE, "scene"); return tool("render3d/render.mjs", "--project", rel(s), ...(l.length ? ["--only", l.join(",")] : []), ...(p.draft ? ["--draft"] : [])); } },
  render: { label: (p) => `${p.draft ? "Draft" : "Render"} ${p.only ? p.only : p.chapter ? `chapter ${p.chapter}` : "the whole film"}`,
    args: (s, p) => { const ch = ids(p.chapter, CHAPTER, "chapter"), only = ids(p.only, SCENE, "shot"); return tool("assemble/remotion.mjs", "--project", rel(s), ...(ch.length ? ["--chapter", ch.join(",")] : []), ...(only.length ? ["--only", only.join(",")] : []), ...(p.draft ? ["--draft"] : []), ...(!ch.length && !only.length && !p.draft ? ["--out", nextFilm(s)] : [])); } },
  package: { label: () => "Build the upload package", args: (s) => tool("package.mjs", "--project", rel(s)) },
  "write-shorts": { label: () => "Write Shorts", args: (s, p) => tool("script-agent/shorts.mjs", "--project", rel(s), "--count", String(shortCount(p))),
    quote: async (s, p) => { if (!setup().claude) throw new Refused("Claude is not set up yet: run `ant auth login`, or add ANTHROPIC_API_KEY to .env"); const t = await capture(tool("script-agent/shorts.mjs", "--project", rel(s), "--count", String(shortCount(p)), "--estimate")); return { usd: lastNumber(t), about: true, pays: "Claude", detail: "Writes them from this film's facts, then checks every line. Shorts you have now are kept as a copy." }; } },
  "voice-shorts": { label: (p) => `Record ${p.shorts || "the Shorts"}`, args: (s, p) => { needVoice(); return tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--voice"); },
    quote: async (s, p) => { needVoice(); const t = await capture(tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--list")), m = t.match(/still to record: (.*), ([\d,]+) characters \(about \$([\d.]+)/); return m ? { usd: Math.max(0.01, +m[3]), pays: "ElevenLabs", detail: `${m[1]}: ${m[2]} characters. The finished videos are rendered right after.` } : null; } },
  "plan-shorts": { label: () => "Update the Shorts preview", args: (s) => tool("shorts.mjs", "--project", rel(s), "--plan") },
  "render-shorts": { label: (p) => `Render ${p.shorts || "the Shorts"}`, args: (s, p) => tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p)) },
};
const shortCount = (p) => { const n = Number(p.count ?? 3); if (!(n >= 1 && n <= 5)) throw new Refused("1 to 5 Shorts"); return n; };
// These write the script or its pictures, so editing by hand waits until they are done.
export const REWRITES = new Set(["script", "get-pictures", "get-film", "get-posts", "find-pictures", "find-film"]);
