// What the Studio may run: nothing outside this list, and no argument that is not checked here. An action is free, or
// it costs money or downloads files; then it needs a quote that the person has approved (server.mjs).
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { approve, approveDownloads, cutKey, filmWaiting, mapsWaiting, picturesWaiting, postsWaiting, scriptKey, shortKey, state } from "../tools/lib/approvals.mjs";
import { checkPlan, checkScript } from "../tools/lib/checks.mjs";
import { requireChecked } from "../tools/lib/checked.mjs";
import { IDEAS, briefOf, loadIdeas } from "../tools/lib/ideas.mjs";
import { looksWait } from "../tools/lib/looks.mjs";
import { behind, fileOf } from "../tools/lib/editor.mjs";
import { EVALS } from "../tools/lib/evals.mjs";
import { DEFAULT_METHOD, countFor } from "../tools/lib/shorts-methods.mjs";
import { openNotes } from "../tools/lib/notes.mjs";
import { roundOf } from "../tools/lib/round.mjs";
import { offTarget } from "../tools/lib/target.mjs";

export const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const run = promisify(execFile), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f);
export class Refused extends Error {}
export const projectDir = (slug) => {
  if (!/^[\w][\w-]{0,79}$/.test(slug ?? "")) throw new Refused("That is not a project name");
  return path.join(ROOT, "projects", slug);
};
// The films there are. The folder may also hold a README, or a Git repository of its own; the ideas are kept beside the films.
export const films = () => { const d = path.join(ROOT, "projects"); return has(d) ? fs.readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory() && /^[\w][\w-]{0,79}$/.test(e.name) && ![IDEAS, EVALS].includes(e.name)).map((e) => e.name) : []; };
const rel = (slug) => `projects/${slug}`;
const ids = (v, re, what) => { const list = (Array.isArray(v) ? v : String(v ?? "").split(",")).map((s) => String(s).trim()).filter(Boolean); if (list.some((x) => !re.test(x))) throw new Refused(`That is not a ${what}`); return list; };
const SCENE = /^C\d+-(S\d+[a-z]?|CARD)$/, CHAPTER = /^C\d+$/, SHORT = /^S\d+$/, LINE = /^C\d+-L\d+[a-z]?$/;
export const tool = (f, ...a) => ["node", [path.join(ROOT, "tools", f), ...a]];
export const capture = async ([cmd, a]) => { const r = await run(cmd, a, { cwd: ROOT, maxBuffer: 1 << 26 }).catch((e) => { throw new Refused((e.stderr || e.message).trim().split("\n").slice(-3).join(" ")); }); return r.stdout; };

// ---------------------------------------------------------------- what is set up on this Mac (never the keys themselves)
export function setup() {
  const env = has(path.join(ROOT, ".env")) ? fs.readFileSync(path.join(ROOT, ".env"), "utf8") : "", key = (n) => !!process.env[n] || new RegExp(`^\\s*${n}\\s*=\\s*["']?[^"'\\s#]`, "m").test(env);
  const onPath = (b) => (process.env.PATH ?? "").split(":").some((d) => has(path.join(d, b)));
  return { elevenlabs: key("ELEVENLABS_API_KEY"), claude: key("ANTHROPIC_API_KEY") || has(path.join(process.env.HOME ?? "", ".config", "anthropic")), youtube: key("YOUTUBE_API_KEY"), blender: onPath("blender"), ffmpeg: onPath("ffmpeg"), python: has(path.join(ROOT, ".venv", "bin", "python")) };
}

// The narrator: this project's, else the one used last elsewhere, else the one in .env. With its settings, so kept lines are reused.
const voiced = (slug) => { const f = path.join(projectDir(slug), "audio", "captions.json"); return has(f) && J(f).engine === "elevenlabs"; };
export function voiceOf(slug) {
  const cap = (s) => path.join(projectDir(s), "audio", "captions.json");
  const real = (f) => { if (!has(f)) return null; const c = J(f); return c.engine === "elevenlabs" ? { id: c.voice, settings: c.settings } : null; };
  const others = films().filter((s) => s !== slug && has(cap(s))).sort((a, b) => fs.statSync(cap(b)).mtimeMs - fs.statSync(cap(a)).mtimeMs);
  return real(cap(slug)) ?? others.map((s) => real(cap(s))).find(Boolean) ?? { id: null, settings: null };
}
const voiceArgs = (slug) => { const v = voiceOf(slug), s = v.settings; return [...(v.id ? ["--voice", v.id] : []), ...(s ? ["--stability", s.stability, "--similarity", s.similarity_boost, "--style", s.style, "--speed", s.speed ?? 1].map(String) : [])]; };
const againArgs = (p) => { if (p.again === undefined) return []; const l = ids(p.again, LINE, "line"); if (l.length !== 1) throw new Refused("One line at a time"); return ["--again", l[0]]; };
const onlyLine = (p) => { const l = ids(p.only, LINE, "line"); return l.length ? ["--only", l.join(",")] : []; };
const needVoice = () => { if (!setup().elevenlabs) throw new Refused("No ElevenLabs key yet. Add ELEVENLABS_API_KEY=... to the .env file in the pipeline folder, then try again."); };

// ---------------------------------------------------------------- downloads waiting for a yes
export function waiting(slug) {
  const P = (...a) => path.join(projectDir(slug), ...a), assets = has(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {}, scenes = has(P("scenes.json")) ? J(P("scenes.json")).scenes : [], out = { pictures: [], film: [], posts: [] };
  const line = has(P("lines.json")) ? Object.fromEntries(J(P("lines.json")).map((l) => [l.id, l.text])) : {}, sceneLine = Object.fromEntries(scenes.map((s) => [s.id, line[s.line_id] ?? ""]));
  if (has(P("assets", "plan.json")) && has(P("assets", "candidates.json"))) {
    const plan = J(P("assets", "plan.json")), cand = J(P("assets", "candidates.json"));
    const again = new Set(picturesWaiting(projectDir(slug)).map((w) => w.scene)); // has a picture, but you picked another since
    for (const [id, c] of Object.entries(cand)) {
      if (assets[id]?.images?.length && !again.has(id) || assets[id]?.video || plan[id]?.manual && plan[id].pick == null || !scenes.some((s) => s.id === id)) continue;
      out.pictures.push({ scene: id, line: sceneLine[id], wanted: c.asset_needed, pick: plan[id]?.pick ?? null, ...(c.waiting ? { waiting: true } : {}), ...(c.listed ? { listed: true } : {}),
        found: (c.found ?? []).map((f) => ({ title: f.title, source: f.source, page: f.page ?? f.url, thumb: f.thumb, licence: f.licence, by: f.artist, date: f.date, ...(f.filed ? { filed: f.filed } : {}), ...(f.by_hand ? { by_hand: true } : {}), ...(f.naid ? { naid: f.naid } : {}), mb: f.bytes ? +(f.bytes / 1048576).toFixed(1) : null })) });
    }
  }
  if (has(P("assets", "footage.json"))) for (const [id, e] of Object.entries(J(P("assets", "footage.json")))) {
    if (assets[id]?.video && has(P("assets", assets[id].video))) continue;
    out.film.push({ scene: id, line: sceneLine[id], wanted: e.query, pick: e.pick ?? null, found: (e.found ?? []).map((f) => ({ title: f.title, source: f.source, page: f.page, licence: f.licence, date: f.year, mb: f.mb, seconds: f.seconds, ...(f.by_hand ? { by_hand: true } : {}), ...(f.naid ? { naid: f.naid } : {}) })) });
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
const sum = (list) => +list.reduce((n, x) => n + (x.mb ?? 0), 0).toFixed(1);
const lastNumber = (text) => +(text.match(/\$([\d.]+)(?!.*\$[\d.])/s)?.[1] ?? NaN);

// ---------------------------------------------------------------- the actions
// { label(p), args(slug, p) -> [cmd, args], quote?(slug, p) -> { usd | mb, detail, items }, approve?(slug, p, quote), home? }.
// `home`: it works on the ideas (projects/_ideas) or the evals (projects/_evals), not on a film; nothing else may run there.
// Your yes to the quote is written to the project's approvals.json by `approve`: the tool itself looks for it there, so the
// terminal and the Studio ask for the same thing. `stages` a script run can restart from.
const get = (what, list, detail) => ({
  quote: async (s) => { const items = await list(projectDir(s)); if (!items.length) throw new Refused(`No ${what} waiting`); return { mb: sum(items), items, detail }; },
  approve: (s, p, q) => approveDownloads(projectDir(s), q.items, { by: "studio" }) });
const shortDirs = (slug, p) => { const l = ids(p.shorts, SHORT, "Short"), f = path.join(projectDir(slug), "shorts.json"); return (has(f) ? J(f).shorts : []).filter((x) => !l.length || l.includes(x.id)).map((x) => ({ id: x.id, title: x.title, dir: path.join(projectDir(slug), "shorts", `${slug}-${x.id}`) })); };
// A finished file that already shows all there is. Making it again is free, but it is a new file: the lock on Publish goes by the file.
const again = (what, many) => ({ heading: `Render ${many ? "them" : "it"} again?`, yes: "Render again", detail: `Nothing has changed since ${what} ${many ? "were" : "was"} rendered, so you would get the same ${many ? "videos" : "video"} again. Publish may lock until the editor has looked at the new ${many ? "files" : "file"}.` });
const done = (project, what) => { const f = fileOf(project, what); return !!f && !behind(project, what, f); };
const shortVersions = (slug, p) => shortDirs(slug, p).map((x) => shortKey(x.dir));
const approveShorts = (slug, p, q) => shortDirs(slug, p).forEach((x, i) => approve(x.dir, "short", { by: "studio", expected: q.version[i] }));
export const STAGES = ["facts", "outline", "gaps", "write", "check", "revise", "polish", "story", "film", "scenes", "continuity", "board", "target", "onscreen", "package", "report"];
const shortsOnly = (p) => { const l = ids(p.shorts, SHORT, "Short"); return l.length ? ["--only", l.join(",")] : []; };
const nextFilm = (slug) => { const dir = path.join(ROOT, "out"), n = has(dir) ? Math.max(0, ...fs.readdirSync(dir).map((f) => +(f.match(/^(\d+)-/)?.[1] ?? 0))) : 0; return path.join("out", `${String(n + 1).padStart(2, "0")}-${slug}.mp4`); };
function scriptArgs(slug, p) {
  const prior = has(path.join(projectDir(slug), "run.json")) ? J(path.join(projectDir(slug), "run.json")) : {}, topic = String(p.topic ?? prior.topic ?? "").trim(), angle = String(p.angle ?? prior.angle ?? "").trim(), minutes = Number(p.minutes ?? prior.minutes);
  if (topic.length < 8 || topic.length > 400 || topic.startsWith("--") || angle.startsWith("--") || angle.length > 600) throw new Refused("Describe the topic in a sentence, 8 to 400 characters");
  if (!(minutes >= 2 && minutes <= 60)) throw new Refused("Length: 2 to 60 minutes");
  if (p.from && !STAGES.includes(p.from)) throw new Refused("The script agent has no such stage");
  if (p.go_on === true && p.from !== "scenes") throw new Refused("Going on without an answer starts at the shot plan");
  return ["--topic", topic, ...(angle ? ["--angle", angle] : []), "--minutes", String(minutes), "--out", rel(slug), ...(p.from ? ["--from", p.from] : []), ...(p.go_on === true ? ["--go-on"] : [])];
}
const evalArgs = (p) => { const n = Number(p.repeat ?? 1); if (!/^[\w-]{1,80}$/.test(p.set ?? "") || p.set.startsWith("-")) throw new Refused("That is not a set"); if (!(Number.isInteger(n) && n >= 1 && n <= 5)) throw new Refused("1 to 5 times"); return ["--set", p.set, "--repeat", String(n)]; };
const editArgs = (slug, p) => { const what = p.what ?? "film"; if (what !== "film" && what !== "draft" && !shortDirs(slug, { shorts: what }).length) throw new Refused("There is no such Short"); return ["--what", what, ...(p.again === true ? ["--again"] : [])]; };
const needClaude = () => { if (!setup().claude) throw new Refused("Claude is not set up yet: run `ant auth login`, or add ANTHROPIC_API_KEY to .env"); };
function ideaArgs(p) {
  const topic = String(p.topic ?? "").trim(), about = String(p.about ?? "").trim(), count = Number(p.count ?? (topic ? 3 : 6));
  if (topic && about) throw new Refused("A history topic or a subject, not both");
  for (const t of [topic, about]) if (t && (t.length < 3 || t.length > 300 || t.startsWith("--"))) throw new Refused("Describe it in 3 to 300 characters");
  if (!(Number.isInteger(count) && count >= 1 && count <= 8)) throw new Refused("1 to 8 ideas");
  return [...(topic ? ["--topic", topic] : about ? ["--about", about] : []), "--count", String(count), ...(p.youtube === false ? ["--no-youtube"] : [])];
}
// The idea a film starts from, if it starts from one.
export function ideaFor(p) { if (p.idea === undefined) return null; const x = /^I\d+$/.test(p.idea) && loadIdeas(path.join(ROOT, "projects", IDEAS)).ideas.find((i) => i.id === p.idea); if (!x) throw new Refused("That idea is gone"); return x; }
export const ideasNow = () => { const d = loadIdeas(path.join(ROOT, "projects", IDEAS)); return { ideas: d.ideas.map((i) => ({ ...i, brief: briefOf(i) })), searches: d.searches }; };
export const ACTIONS = {
  "find-ideas": { home: IDEAS, label: (p) => (p.topic ? `Find the news for “${p.topic}”` : p.about ? `Find ideas about “${p.about}”` : "Find ideas"), args: (s, p) => tool("script-agent/ideas.mjs", ...ideaArgs(p)),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("script-agent/ideas.mjs", ...ideaArgs(p), "--estimate"));
      return { usd: lastNumber(t), about: true, pays: "Claude", detail: `${p.topic ? "Looks for current events that make this history worth telling now, and says so if there are none." : `Reads the news${/YouTube/.test(t) ? " and what is being watched on YouTube (free)" : ""} and looks for the history behind it.`} Every link between the two is graded on a source. It stops before a request that would pass this amount.` }; } },
  "run-eval": { home: EVALS, label: (p) => `Run the ${p.set} eval${p.repeat > 1 ? ` ${p.repeat} times` : ""}`, args: (s, p) => tool("evals/fact-check.mjs", ...evalArgs(p)),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("evals/fact-check.mjs", ...evalArgs(p), "--estimate")); return { usd: lastNumber(t), about: true, pays: "Claude", detail: `${t.split(":")[0]}. The fact-checker gets them as it would for a film, without being told which are wrong. No film is touched. It stops before a request that would pass this amount, and a run that stops half-way is not kept.` }; } },
  "check-news": { label: () => "Check what it says about today", args: (s) => tool("script-agent/news.mjs", "--project", rel(s)),
    quote: async (s) => { needClaude(); const t = await capture(tool("script-agent/news.mjs", "--project", rel(s), "--estimate")); return { usd: lastNumber(t), about: true, pays: "Claude", detail: "Finds every line, title and Short that speaks of the present and looks it up in recent news. Nothing is changed: what moved is shown beside its line." }; } },
  "check-edit": { label: (p) => `Have the editor check ${p.what === "draft" ? "the draft" : p.what && p.what !== "film" ? p.what : "the film"}`, args: (s, p) => tool("script-agent/editor.mjs", "--project", rel(s), ...editArgs(s, p)),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("script-agent/editor.mjs", "--project", rel(s), ...editArgs(s, p), "--estimate")), m = t.match(/(\d+) of (\d+) shots to look at/); if (!m) return null;
      return { usd: lastNumber(t), about: true, pays: "Claude", detail: `Looks at ${m[1] === m[2] ? `all ${m[2]} shots` : `the ${m[1]} of ${m[2]} shots that changed since the last check`} beside what is said over them, then at the whole. Nothing is changed: what it finds is listed here for you to answer. It cannot hear, so listen to the voice and music yourself. It stops before a request that would pass this amount.` }; } },
  "measure-edit": { label: () => "Run the free checks", args: (s, p) => tool("script-agent/editor.mjs", "--project", rel(s), ...editArgs(s, p), "--measure") },
  "show-requests": { label: () => "Rebuild the requests", args: (s) => tool("script-agent/requests.mjs", "--project", rel(s)) },
  "check-story": { label: () => "Check the story", args: (s) => tool("script-agent/story.mjs", "--project", rel(s)),
    quote: async (s) => { needClaude(); const t = await capture(tool("script-agent/story.mjs", "--project", rel(s), "--estimate")); return { usd: lastNumber(t), about: true, pays: "Claude", detail: "Claude reads the script as somebody who sees the film for the first time, then compares what they missed with your facts. No line is changed: what is missing is listed on Corrections." }; } },
  // The film searches that got no answer, asked again. Only what they bring is read, so it mostly costs nothing.
  "ask-archives": { label: () => "Ask the archives again", args: (s) => tool("script-agent/run.mjs", ...scriptArgs(s, {}), "--film-again"),
    quote: async (s) => { needClaude(); const f = path.join(projectDir(s), "archive-film.json"); if (!has(f) || !(J(f).lost || J(f).listed?.length)) throw new Refused("Every search has its answer"); return { usd: lastNumber(await capture(tool("script-agent/run.mjs", ...scriptArgs(s, {}), "--film-again", "--estimate"))), about: true, pays: "Claude", detail: "Searching is free. Claude reads only what is new, about $0.10; nothing new costs nothing. It can take a few minutes, because it waits for a busy archive." }; } },
  script: { label: (p) => (p.go_on === true ? "Plan the shots without an answer" : p.from ? `Rewrite from “${p.from}”` : "Research and write the script"), args: (s, p) => tool("script-agent/run.mjs", ...scriptArgs(s, p)),
    quote: async (s, p) => { if (p.from === "report") return null; needClaude();
      const text = await capture(tool("script-agent/run.mjs", ...scriptArgs(s, p), "--estimate")); return { usd: lastNumber(text), about: true, pays: "Claude", detail: text.trim().split("\n").filter((l) => !/^Estimated/.test(l) && !(p.from && STAGES.indexOf(p.from) >= STAGES.indexOf("film") && /-minute video:/.test(l))).join(" ") + (!p.from ? "" : `${STAGES.indexOf(p.from) < STAGES.indexOf("film") ? " Starting part-way costs less than this." : " The words stay as they are."} Your own changes go back on top.`) + " It stops before a request that would pass this amount." }; } },
  "check-screen": { label: (p) => (p.again === true ? "Fact-check everything on screen again" : "Fact-check what is on screen"), args: (s, p) => tool("script-agent/onscreen.mjs", "--project", rel(s), ...(p.again === true ? ["--again"] : [])),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("script-agent/onscreen.mjs", "--project", rel(s), ...(p.again === true ? ["--again"] : []), "--estimate")), usd = lastNumber(t); if (!Number.isFinite(usd)) throw new Refused("Everything on screen has been checked as it now stands"); return { usd, about: true, pays: "Claude", detail: `${t.split(" to read")[0]}: names, dates, numbers, labels and borders, read against the facts. Nothing is changed.` }; } },
  "check-lines": { label: (p) => (p.only ? `Fact-check ${p.only}` : "Fact-check the lines nobody has checked"), args: (s, p) => tool("script-agent/lines.mjs", "--project", rel(s), ...onlyLine(p)),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("script-agent/lines.mjs", "--project", rel(s), ...onlyLine(p), "--estimate")), m = t.match(/^(\d+) lines? to hold against (\d+) sources?/), usd = lastNumber(t); if (!m || !Number.isFinite(usd)) throw new Refused("Every line was fact-checked as it now reads"); return { usd, about: true, pays: "Claude", detail: `Opens the sources of ${m[1] === "1" ? "this line" : `these ${m[1]} lines`} and compares the words. No line is changed: what is wrong is listed here, with words the source allows. It stops before a request that would pass this amount.` }; } },
  // Only what was priced is run: a render that ends in between may not add the editor to it.
  "check-round": { label: () => "Check everything that changed", args: (s) => { const { needs, late } = roundOf(projectDir(s)); if (!needs.length) throw new Refused(late ? "Everything else is checked. The editor has to wait for a render: the film changed since the last one" : "Everything was checked as it now stands"); return tool("script-agent/round.mjs", "--project", rel(s), "--checks", needs.join(",")); },
    quote: async (s) => { needClaude(); const [cmd, a] = ACTIONS["check-round"].args(s), list = JSON.parse(await capture([cmd, [...a, "--estimate", "--json"]])), usd = +list.reduce((n, x) => n + x.usd, 0).toFixed(2); if (!usd) return null;
      return { usd, about: true, pays: "Claude", detail: `Only what is needed now, one after the other. Nothing in the film is changed: what is found is listed on Corrections and Publish.${roundOf(projectDir(s)).late ? " The editor is not part of it, because the film changed since its last render. Render first, and one round checks it all." : ""}`, items: list.map((x) => ({ title: `${x.name}${x.what ? `, ${x.what}` : ""}`, usd: x.usd })) }; } },
  "find-pictures": { label: () => "Find archive pictures", args: (s) => tool("assets/search.mjs", "--project", rel(s)) },
  "get-pictures": { label: () => "Download pictures", args: (s) => tool("assets/search.mjs", "--project", rel(s), "--download"),
    ...get("picked pictures are", picturesWaiting, "From Wikimedia Commons, the Internet Archive and Wikisource") },
  "find-film": { label: () => "Find archive film", args: (s) => tool("assets/footage.mjs", "--project", rel(s)) },
  "get-film": { label: () => "Download film", args: (s) => tool("assets/footage.mjs", "--project", rel(s), "--download"),
    ...get("picked film is", filmWaiting, "From the Internet Archive and Wikimedia Commons") },
  "get-posts": { label: () => "Capture social posts", args: (s) => tool("assets/social.mjs", "--project", rel(s), "--capture"),
    ...get("posts are", postsWaiting, "Opens each post in a hidden browser and takes a picture of it") },
  "get-maps": { label: () => "Download map data", args: (s) => ["sh", ["-c", 'node tools/maps/terrain.mjs --project "$1" --fetch && node tools/maps/city.mjs --project "$1" --fetch', "maps", rel(s)]],
    quote: async (s) => { const m = await mapsMissing(s); if (!m.tiles && !m.cities.length) throw new Refused("No map data is missing"); return { mb: m.mb, items: [...(m.tiles ? [{ title: `${m.tiles} elevation tiles`, from: "AWS Terrain Tiles", mb: m.mb }] : []), ...m.cities.map((c) => ({ title: c, from: "OpenStreetMap" }))], detail: "Elevation for 3D maps, and streets for city shots" }; },
    approve: async (s) => approveDownloads(projectDir(s), await mapsWaiting(projectDir(s)), { by: "studio" }) },
  voice: { label: (p) => (p.again ? `Record ${p.again} again` : "Record the narration"), args: (s, p) => { needVoice(); return tool("voice/run.mjs", "--project", rel(s), ...voiceArgs(s), ...againArgs(p)); },
    quote: async (s, p) => { needVoice(); const q = JSON.parse(await capture(tool("voice/run.mjs", "--project", rel(s), "--dry-run", "--json", ...voiceArgs(s), ...againArgs(p)))); if (!q.voice) throw new Refused("No narrator chosen yet. Add ELEVENLABS_VOICE_ID=... to .env");
      try { requireChecked(projectDir(s), q.fresh); } catch (e) { if (e.name !== "NotApproved") throw e; throw new Refused(`${e.message.split("\n")[0]} Fact-check them first: Corrections, Check now.`); }
      return q.chars ? { usd: q.usd, pays: "ElevenLabs", detail: p.again ? `${p.again} in the same words, for another reading. The recording it has now is kept, and you can go back to it for free.${q.todo.length > 1 ? ` Lines that changed since they were recorded are recorded too: ${q.todo.filter((id) => id !== p.again).join(", ")}.` : ""} This approves the script as it reads now.` : `${q.todo.length} of ${q.lines} lines, ${q.chars.toLocaleString("en")} characters. The other lines are already recorded. This approves the script as it reads now.`, items: q.todo.map((id) => ({ title: id })), version: scriptKey(projectDir(s)),
        // Shown once, before the film has a voice: after that the pictures are found and the question is late.
        ...(!p.again && !voiced(s) && offTarget(projectDir(s)) ? { off: offTarget(projectDir(s)).rows } : {}) } : null; },
    approve: (s, p, q) => approve(projectDir(s), "script", { by: "studio", expected: q.version }) },
  take: { label: (p) => `Use the earlier recording of ${p.line}`, args: (s, p) => { const [l] = ids(p.line, LINE, "line"), n = Number(p.n); if (!l || !Number.isInteger(n) || n < 1) throw new Refused("Choose a recording"); return tool("voice/run.mjs", "--project", rel(s), ...voiceArgs(s), "--take", `${l}:${n}`); } },
  "test-voice": { label: () => "Try it with the free test voice", args: (s) => { if (has(path.join(projectDir(s), "audio", "captions.json")) && J(path.join(projectDir(s), "audio", "captions.json")).engine === "elevenlabs") throw new Refused("This film already has its real voice, and the test voice would replace it"); return tool("voice/run.mjs", "--project", rel(s), "--mock", "--voice", "mock"); } },
  plan: { label: () => "Update the preview", args: (s) => tool("assemble/plan.mjs", "--project", rel(s), "--remotion") },
  three: { label: (p) => `${p.draft ? "Draft the 3D" : "Render 3D"}${p.scenes ? `: ${p.scenes}` : ""}`, args: (s, p) => { const l = ids(p.scenes, SCENE, "scene"); return tool("render3d/render.mjs", "--project", rel(s), ...(l.length ? ["--only", l.join(",")] : []), ...(p.draft ? ["--draft"] : [])); } },
  render: { label: (p) => `${p.draft ? "Draft" : "Render"} ${p.only ? p.only : p.chapter ? `chapter ${p.chapter}` : "the whole film"}`,
    args: (s, p) => { const ch = ids(p.chapter, CHAPTER, "chapter"), only = ids(p.only, SCENE, "shot"); return tool("assemble/remotion.mjs", "--project", rel(s), ...(ch.length ? ["--chapter", ch.join(",")] : []), ...(only.length ? ["--only", only.join(",")] : []), ...(p.draft ? ["--draft"] : []), ...(!ch.length && !only.length && !p.draft ? ["--out", nextFilm(s)] : [])); },
    // Only the whole film at full size asks: it is the one you will upload.
    quote: (s, p) => { const d = projectDir(s); if (p.draft || ids(p.chapter, CHAPTER, "chapter").length || ids(p.only, SCENE, "shot").length) return null;
      const wait = looksWait(d); if (wait) throw new Refused(`${wait}. Look at them on the 3D page first.`);
      const is = state(d, "cut"); if (is === "approved") return done(d, "film") ? again(path.basename(fileOf(d, "film"))) : null; if (is === "nothing yet") throw new Refused("Update the preview first, so there is something to approve");
      const look = [...checkScript(d), ...checkPlan(d).filter((c) => c.name !== "3D shot rendered in Blender")].filter((c) => c.level !== "ok"), notes = openNotes(d).filter((n) => n.what === "film");
      return { heading: "Approve this cut?", yes: "Approve and render", version: cutKey(d), detail: `${is === "changed" ? "It changed since you last approved it. " : ""}The film is rendered exactly as the preview shows it now; any change after this asks again.${notes.length ? ` You have ${notes.length} open note${notes.length > 1 ? "s" : ""} on it.` : ""}${look.length || notes.length ? " Worth a look first:" : " Every check passed."}`, items: [...notes.map((n) => ({ scene: n.shot, title: `Your note: ${n.text}` })), ...look.slice(0, 30).map((c) => ({ ...(c.step ? { scene: c.step } : {}), title: `${c.name}: ${c.detail.replace(/(: see them with)? \(?(run )?(node )?tools\/.*$/s, "")}` }))] }; },
    approve: (s, p, q) => approve(projectDir(s), "cut", { by: "studio", expected: q.version }) },
  package: { label: () => "Build the upload package", args: (s) => tool("package.mjs", "--project", rel(s)) },
  "write-shorts": { label: () => "Write Shorts", args: (s, p) => tool("script-agent/shorts.mjs", "--project", rel(s), ...howShorts(p)),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("script-agent/shorts.mjs", "--project", rel(s), ...howShorts(p), "--estimate")); return { usd: lastNumber(t), about: true, pays: "Claude", detail: "Writes them from this film's facts, then checks every line. Shorts you have now are kept as a copy." }; } },
  "story-shorts": { label: (p) => `Improve the story of ${p.shorts || "the Shorts"}`, args: (s, p) => tool("script-agent/shorts.mjs", "--project", rel(s), "--story", ...shortsOnly(p)),
    quote: async (s, p) => { needClaude(); const t = await capture(tool("script-agent/shorts.mjs", "--project", rel(s), "--story", ...shortsOnly(p), "--estimate")); return { usd: lastNumber(t), about: true, pays: "Claude", detail: "This can rewrite lines. A line that changes has to be recorded again (paid), and the Short approved and rendered again. A first-time viewer says what it leaves open; an editor answers that from this film's facts in the same length, and what changes is checked against the facts. The Shorts you have now are kept as a copy." }; } },
  "voice-shorts": { label: (p) => `Record ${p.shorts || "the Shorts"}`, args: (s, p) => { needVoice(); return tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--voice"); },
    quote: async (s, p) => { needVoice(); const t = await capture(tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--list")), m = t.match(/still to record: (.*), ([\d,]+) characters \(about \$([\d.]+)/); if (!m) return null; const shown = { items: shortDirs(s, p).filter((x) => m[1].split(", ").includes(x.id)).map((x) => ({ scene: x.id, title: x.title })), version: shortVersions(s, p) }, then = "The finished videos are rendered right after. This approves their words and pictures as they are now.";
      return m[2] === "0" ? { ...shown, heading: shown.items.length > 1 ? "Approve these Shorts?" : "Approve this Short?", yes: "Approve and record", detail: `Every line was recorded before, so the real voice costs nothing. ${then}` } : { ...shown, usd: Math.max(0.01, +m[3]), pays: "ElevenLabs", detail: `${m[2]} characters. ${then}` }; },
    approve: approveShorts },
  "plan-shorts": { label: (p) => `Update the preview of ${p.shorts || "the Shorts"}`, args: (s, p) => tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--plan") },
  "thumb-shorts": { label: (p) => `Make the thumbnail${p.shorts ? ` of ${p.shorts}` : "s of the Shorts"}`, args: (s, p) => tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--thumbnails") },
  "try-shorts": { label: (p) => `Say ${p.shorts || "the Shorts"} with the test voice`, args: (s, p) => tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--plan", "--mock") },
  "render-shorts": { label: (p) => `Render ${p.shorts || "the Shorts"}`, args: (s, p) => tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p)),
    quote: async (s, p) => { await capture(tool("shorts.mjs", "--project", rel(s), ...shortsOnly(p), "--list")); const list = shortDirs(s, p); if (list.every((x) => state(x.dir, "short") === "approved")) return list.length && list.every((x) => done(projectDir(s), x.id)) ? again(list.length > 1 ? "these Shorts" : list[0].id, list.length > 1) : null;
      return { heading: list.length > 1 ? "Approve these Shorts?" : "Approve this Short?", yes: "Approve and render", version: shortVersions(s, p), detail: "Rendered exactly as they are now; any change after this asks again.", items: [...list.map((x) => ({ scene: x.id, title: x.title })), ...openNotes(projectDir(s)).filter((n) => list.some((x) => x.id === n.what)).map((n) => ({ scene: n.shot, title: `Your note: ${n.text}` }))] }; },
    approve: approveShorts },
};
// How Shorts are written, and how many; no number: as many as the method finds right for the film.
const howShorts = (p) => { const method = String(p.method ?? DEFAULT_METHOD); try { countFor(method, p.count, 100); } catch (e) { throw new Refused(e.message); } return ["--method", method, ...(p.count == null ? [] : ["--count", String(Number(p.count))])]; };
// These write the script or its pictures, so editing by hand waits until they are done.
export const REWRITES_SHORTS = new Set(["write-shorts", "story-shorts"]);
export const REWRITES = new Set(["script", "ask-archives", "get-pictures", "get-film", "get-posts", "find-pictures", "find-film"]);
