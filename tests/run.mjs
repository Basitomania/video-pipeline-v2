#!/usr/bin/env node
// The one-command test: npm test
//
// Makes a one-minute film from nothing, with the real tools, in a temporary folder: script agent, archive search, voice,
// plan, render, packaging, status page. Claude, ElevenLabs and Wikimedia are replaced by stand-ins (stand-ins.mjs), so
// it is free and works offline, and your projects are not touched. Every kind of shot is drawn once and compared with
// the picture it should be (expected/shots.json).
//
//   npm test                    everything but Blender
//   npm run test:quick          no rendering: seconds, for a change to text, planning or checks
//   npm run test:blender        also renders a small Blender draft
//   npm test -- --update        the pictures changed on purpose: look at out/selftest/shots.jpg, then keep them as expected
//   npm test -- --keep          keep the temporary project, to look around in it
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TOPIC, MIX, HAY } from "./film.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "..");
const flag = (f) => process.argv.includes(`--${f}`), quick = flag("quick");
const known = ["quick", "blender", "update", "keep"], odd = process.argv.slice(2).filter((a) => !known.includes(a.replace(/^--/, "")));
if (odd.length || (quick && (flag("update") || flag("blender")))) { console.error(odd.length ? `unknown option ${odd.join(" ")}; use ${known.map((k) => `--${k}`).join(", ")}` : "--quick draws nothing, so it cannot go with --update or --blender"); process.exit(2); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "selftest-")), slug = path.basename(tmp), project = tmp;
const made = [path.join(root, "remotion", "public", slug), path.join(root, "out", "package", slug)]; // what the tools write outside the project
const shown = path.join(root, "out", "selftest"), expectedFile = path.join(here, "expected", "shots.json");
const P = (...a) => path.join(project, ...a), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), W = (f, x) => fs.writeFileSync(f, JSON.stringify(x, null, 2));
const env = { ...process.env, SELFTEST_DIR: tmp, NODE_OPTIONS: `--import=${pathToFileURL(path.join(here, "stand-ins.mjs"))}`, ANTHROPIC_API_KEY: "test", ELEVENLABS_API_KEY: "test", PYTHONDONTWRITEBYTECODE: "1" };
for (const k of ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "ANTHROPIC_PROFILE"]) delete env[k];

const running = new Set();
// Each program leads its own group, so stopping it also stops whatever it started (Chrome, ffmpeg).
const stop = (c) => { try { process.kill(-c.pid, "SIGKILL"); } catch { /* already gone */ } };
function sh(cmd, args, opts = {}) {
  return new Promise((done, failed) => {
    const c = spawn(cmd, args, { cwd: root, env, stdio: ["ignore", "pipe", "pipe"], detached: true, ...opts }); running.add(c);
    let out = ""; for (const s of [c.stdout, c.stderr]) s.on("data", (d) => { out += d; });
    const timer = setTimeout(() => { out += "\n(stopped: took over 5 minutes)"; stop(c); }, 300000);
    c.on("error", (e) => { clearTimeout(timer); running.delete(c); failed(e); });
    c.on("close", (code) => { clearTimeout(timer); running.delete(c); code === 0 ? done(out) : failed(new Error(`${path.basename(args[0] ?? cmd)} stopped with code ${code}:\n${out.trim().split("\n").slice(-12).join("\n")}`)); });
  });
}
const tool = (file, ...args) => sh("node", [path.join(root, "tools", file), ...args, ...(file.startsWith("script-agent") ? [] : ["--project", project])]);
// Runs something that must be refused, and says whether it was, for the right reason.
const refused = (run, why) => run().then(() => "it ran", (e) => (why.test(e.message) ? true : e.message));
const requests = (service, dir = project) => (fs.existsSync(path.join(dir, "requests.jsonl")) ? fs.readFileSync(path.join(dir, "requests.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []).filter((r) => !service || r.service === service);

const approve = (what) => tool("approve.mjs", what, "--yes");

// ---------------------------------------------------------------- results
const failures = []; let passed = 0;
const is = (what, got, want = true) => {
  if (JSON.stringify(got) === JSON.stringify(want)) { passed++; return true; }
  failures.push(`${what}\n      got      ${JSON.stringify(got)?.slice(0, 400)}\n      expected ${JSON.stringify(want)?.slice(0, 400)}`); return false;
};
async function step(name, fn) {
  const t0 = Date.now(), before = failures.length; let note = "", crashed = false;
  try { note = (await fn()) ?? ""; } catch (e) { crashed = true; failures.push(`${name}: ${e.message}`); }
  const bad = failures.length - before;
  console.log(`${bad ? "FAIL" : " ok "}  ${name.padEnd(34)}${((Date.now() - t0) / 1000).toFixed(1).padStart(6)} s${note ? `  ${note}` : ""}`);
  return !crashed;
}
function cleanUp() {
  for (const c of running) stop(c);
  if (flag("keep")) return;
  for (const d of [...made, tmp, `${tmp}-2`]) if (path.basename(d).startsWith("selftest-")) fs.rmSync(d, { recursive: true, force: true });
}
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { cleanUp(); process.exit(130); });

// ---------------------------------------------------------------- the steps
const tracked = () => { try { return execFileSync("git", ["status", "--porcelain"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch { return null; } };

async function code() {
  const files = (dir, ext) => fs.readdirSync(path.join(root, dir), { recursive: true }).filter((f) => ext.some((e) => f.endsWith(e))).map((f) => path.join(root, dir, f));
  const js = [...files("tools", [".mjs"]), ...files("tests", [".mjs"])], py = files("tools", [".py"]), bare = { env: { ...env, NODE_OPTIONS: "" } };
  const queue = [...js], check = async () => { while (queue.length) await sh("node", ["--check", queue.shift()], bare); };
  await Promise.all([check(), check(), check(), sh("npx", ["tsc", "--noEmit"], { ...bare, cwd: path.join(root, "remotion") }),
    sh("python3", ["-c", "import ast,sys\nfor f in sys.argv[1:]: ast.parse(open(f).read(), f)", ...py])]);
  passed += js.length + py.length + 1;
  return `${js.length + py.length} programs, and the shot types`;
}

async function parts() {
  const [{ redactArgv }, { locate }, { parseMix }, { platformOf, says }, { checkWords }] = await Promise.all(
    ["lib/runlog", "assets/locate", "lib/mix", "lib/posts", "lib/package"].map((m) => import(path.join(root, "tools", `${m}.mjs`))));
  is("a key on the command line stays out of the log", redactArgv(["--key", "abc", "--api-token=x", "--topic", "Suez", "sk-ant-1"]), ["--key", "***", "--api-token=***", "--topic", "Suez", "***"]);
  const L = (y, ...w) => ({ words: w.map((text, i) => ({ text, box: [i * 100, y, i * 100 + 90, y + 20] })) });
  const page = { lines: [L(0, "Panama", "grants", "in", "perpe-"), L(40, "tuity", "the", "Kepublic", "use,"), L(80, "Margin", "occupation", "and", "control")] };
  is("a quote is found across a broken word", locate(page, "grants in perpetuity the"), [[100, 0, 390, 20], [0, 40, 190, 60]]);
  is("a misread letter and a margin note are forgiven", locate(page, "Republic use occupation and")?.length, 2);
  is("words that are not on the page are not found", locate(page, "grants in perpetual"), null);
  const mix = parseMix("corvid,3d=40").shares;
  is("a visual mix adds up to 100", [mix["3d"], Math.round(Object.values(mix).reduce((a, b) => a + b))], [40, 100]);
  let refused = false; try { parseMix("3d=80,maps=40"); } catch { refused = true; } is("a mix over 100% is refused", refused);
  is("post addresses are recognised", ["https://x.com/a/status/12", "https://bsky.app/profile/a.b/post/3k", "https://example.org/a"].map((u) => platformOf(u)?.name ?? null), ["X", "Bluesky", null]);
  is("a post's words must be its own", [says("El Canal es, y seguirá siendo, de Panamá", "es y seguira siendo"), says("El Canal es de Panamá", "es y seguirá")], [true, false]);
  is("a title over YouTube's limit fails", checkWords({ titles: [{ text: "x".repeat(101) }] }).some((p) => p.level === "fail"));
}

function gitClean() {
  let files; try { files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\0").filter(Boolean); } catch { return "not a git folder, skipped"; }
  is("no media would be committed", files.filter((f) => /\.(mp4|mov|wav|mp3|m4a|jpe?g|png|webp|tiff?)$/i.test(f)), []);
  is("no key file would be committed", files.filter((f) => /(^|\/)\.env/.test(f) && !f.endsWith(".env.example")), []);
  const text = files.filter((f) => /\.(mjs|js|tsx?|py|json|md|txt|html|example)$/.test(f) && fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).size < 1e6);
  is("no key is written in a file", text.filter((f) => /sk-ant-[\w-]{20}|xi-[\w]{24}|\bsk_[a-f0-9]{32}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE/.test(fs.readFileSync(path.join(root, f), "utf8"))), []);
}

async function script() {
  const out = await tool("script-agent/run.mjs", "--topic", TOPIC, "--minutes", "2", "--out", project, "--mix", MIX);
  const lines = J(P("lines.json")), text = Object.fromEntries(lines.map((l) => [l.id, l.text])), scenes = J(P("scenes.json")).scenes, by = Object.fromEntries(scenes.map((s) => [s.id, s]));
  is("a line wrong twice takes the fact-checker's words", text["C1-L2"], HAY);
  is("a lost hedge goes back to the checked wording", text["C2-L4"], "According to his critics, the envoy acted without formal consent.");
  is("both are listed to read before recording", fs.readFileSync(P("script.md"), "utf8").match(/which the fact-checker rewrote: (.*)/)?.[1], "C1-L2, C2-L4");
  is("the writer never sees a fact only a blog makes", requests("claude").filter((r) => r.blog).map((r) => r.stage).filter((s) => s !== "facts"), []);
  is("gap research gets its own fact numbers", [J(P("facts.json")).facts.at(-1).id, J(P("facts.json")).facts.at(-1).source_ids], ["F8", ["S3"]]);
  is("a map line that rests on no fact is dropped", [by["C1-S3"].map.lines.length, by["C1-S3"].map.fills.length], [0, 1]);
  is("a scene starting on words not spoken is moved", by["C1-S4"].starts_at, "So who had given");
  is("a board string to nowhere is dropped", by["C1-S4"].board?.links, [["hay", "q"]]);
  is("a 1900 warship is not staged in 1780", [by["C2-S4"].visual, by["C1-S1"].visual, by["C1-S1"].scene3d?.set], ["timeline", "scene3d", "study"]);
  is("a wrong number on a card is corrected", by["C2-S3"].on_screen_text, ["10 miles wide", "The Canal Zone"]);
  const screen = J(P("onscreen.json")), read = Object.values(screen.checked).flatMap((x) => x.items);
  is("what was corrected is read again, and passes", [screen.fixes.length, read.filter((i) => i.verdict !== "supported").length, read.some((i) => i.text === "10 miles wide")], [1, 0, true]);
  is("the checker cannot cite a fact that is not there", read.flatMap((i) => i.fact_ids).filter((f) => f === "F99"), []);
  const { checkScript } = await import(path.join(root, "tools/lib/checks.mjs")), shows = checkScript(project).filter((c) => /on screen/.test(c.name) && c.level !== "ok");
  is("a year on a card that no fact holds is pointed out", shows.map((c) => [c.step, /1913/.test(c.detail)]), [["C2-S4", true]]);
  is("cards get their backdrops", [by["C2-S3"].backdrop, by["C2-S8"].backdrop], ["C1-S2", "C2-S2"]);
  is("film is planned for a photo scene", by["C2-S6"].footage_query, "Panama Canal opening");
  const up = J(P("upload.json"));
  is("a thumbnail of a person needs a photo of one", up.thumbnails[0].layout, "scene");
  is("an extra chapter needs a real line", up.extra_chapters.map((x) => x.line_id), ["C2-L3", "C2-L6"]);
  const asked = requests("claude"), events = fs.readFileSync(P("runs", "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const spent = events.filter((e) => e.type === "cost").reduce((n, e) => n + e.cost_usd, 0);
  is("every request is in the spending log", [events.filter((e) => e.type === "cost").length, Math.round(spent * 1000)], [asked.length, asked.length * 24]); // 1,000 tokens in and out: $0.024
  is("the paused research was finished", fs.readFileSync(P("research.md"), "utf8").trim().endsWith("none"));

  // Rebuilding the outputs must cost nothing, and a scene changed by hand must stay changed.
  const edited = J(P("scenes.json")); edited.scenes[0].description = "changed by hand"; W(P("scenes.json"), edited);
  await tool("script-agent/run.mjs", "--topic", TOPIC, "--minutes", "2", "--out", project, "--from", "report");
  is("a rebuild asks the model nothing", requests("claude").length, asked.length);
  is("a rebuild keeps a scene changed by hand, and nothing else differs", J(P("scenes.json")).scenes, edited.scenes);
  W(P("scenes.json"), { scenes }); await tool("overrides.mjs"); is("a change taken back is forgotten", fs.existsSync(P("overrides.json")), false);
  return `${asked.length} requests answered by the stand-in`;
}

// A second copy of the film: the spending limit, going on after it, and your own changes under a new plan.
async function limits() {
  const dir = `${tmp}-2`, D = (...a) => path.join(dir, ...a), count = (list) => Object.entries(Object.groupBy(list, (r) => r.stage)).map(([k, v]) => `${k} ${v.length}`).filter((x) => !x.startsWith("onscreen")).sort();
  fs.mkdirSync(dir);
  // Each request costs about $0.30 here, so a small limit is reached half-way.
  const agent = (extra, more = {}) => sh("node", [path.join(root, "tools/script-agent/run.mjs"), "--topic", TOPIC, "--minutes", "2", "--out", dir, "--mix", MIX, ...extra], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000", ...more } });
  const limit = /Stopped before [\w-]+: .*the limit is \$/;
  is("a limit too small for the first request sends none", [await refused(() => agent(["--max-usd", "0.5"]), limit), requests("claude", dir).length], [true, 0]);
  is("a run stops at its spending limit", await refused(() => agent(["--max-usd", "4"]), limit));
  const first = requests("claude", dir).length, spent = () => fs.readFileSync(D("runs", "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "cost").reduce((n, e) => n + e.cost_usd, 0);
  is("and not after it", [first > 4, spent() <= 4], [true, true]);
  await agent(["--max-usd", "50"]);
  is("going on pays for nothing twice", count(requests("claude", dir)), count(requests("claude")));
  is("and gives the same film", [J(D("lines.json")), J(D("scenes.json")).scenes], [J(P("lines.json")), J(P("scenes.json")).scenes]);

  // Changes by hand: words on a card, another backdrop, a heading, a picture added and one taken out, a line reworded.
  const s = J(D("scenes.json")), at = (id) => s.scenes.find((x) => x.id === id), lines = J(D("lines.json"));
  at("C2-S3").on_screen_text = ["Ten miles, in my words"]; at("C2-S8").backdrop = "C2-S6"; at("C2-S5").org.title = "My heading";
  s.scenes.splice(s.scenes.findIndex((x) => x.id === "C2-S7"), 1);
  s.scenes.splice(s.scenes.findIndex((x) => x.id === "C2-S4") + 1, 0, { ...at("C2-S4"), id: "C2-S4a", starts_at: "and later 250,000 dollars", visual: "title_card", on_screen_text: ["And every year after"] });
  lines.find((l) => l.id === "C2-L5").text = "The canal opened to ships in the August of 1914.";
  W(D("scenes.json"), s); W(D("lines.json"), lines);
  // Pictures that are already here, each with its own content: two downloads that keep their place in the story, one whose
  // moment goes, and one of your own. And a Short that borrows two of the shots.
  fs.mkdirSync(D("assets")); const downloaded = ["C1-S2", "C2-S2", "C2-S5"];
  for (const id of downloaded) fs.writeFileSync(D("assets", `${id}.jpg`), `picture of ${id}`);
  W(D("assets", "assets.json"), Object.fromEntries(downloaded.map((id) => [id, { images: [`${id}.jpg`], credit: id }]))); W(D("assets", "plan.json"), Object.fromEntries(downloaded.map((id) => [id, { pick: 0 }])));
  fs.writeFileSync(D("assets", "CREDITS.md"), downloaded.map((id) => `- ${id}: picture of ${id}\n`).join(""));
  const { ownPicture } = await import(path.join(root, "tools/lib/edit.mjs")); ownPicture(dir, "C2-S6", Buffer.from([0xff, 0xd8, 1, 2, 3]), "image/jpeg", { credit: "Me", licence: "Mine" });
  W(D("shorts.json"), { shorts: [{ id: "S1", lines: [], scenes: [{ line_id: "S1-L1", from: "C2-S2" }, { line_id: "S1-L1", from: "C2-S5" }] }] });
  const before = requests("claude", dir).length, again = { SELFTEST_REPLAN: "1" };
  is("planning again can be stopped too", await refused(() => agent(["--from", "polish", "--max-usd", "2.2"], again), limit));
  await agent(["--max-usd", "50"], again);
  const late = ["polish", "polish-check", "scenes", "continuity", "board", "package"], only = (list) => count(list.filter((r) => late.includes(r.stage)));
  is("and goes on without starting over", count(requests("claude", dir).slice(before)), only(requests("claude")));
  const now = J(D("scenes.json")).scenes, on = (words) => now.find((x) => x.starts_at === words), kept = J(D("overrides.json"));
  is("your words follow their moment to its new number", [on("a zone ten miles").id, on("a zone ten miles").on_screen_text], ["C2-S4", ["Ten miles, in my words"]]);
  is("so does the picture behind a card", [on("One word had made").id, on("One word had made").backdrop, on("The canal opened to").id], ["C2-S9", "C2-S7", "C2-S7"]);
  is("your picture is added again, and the other is out again", [now.findIndex((x) => x.on_screen_text?.[0] === "And every year after") - now.findIndex((x) => x.starts_at === "The United States would"), !!on("At the end of")], [1, false]);
  is("your line is still yours", J(D("lines.json")).find((l) => l.id === "C2-L5").text, "The canal opened to ships in the August of 1914.");
  is("a change with no place left is kept and explained", kept.unplaced.map((e) => [e.id, /no picture starts on/.test(e.why)]), [["C2-S5", true]]);
  is("nothing else counts as changed by you", [kept.scenes.length, kept.lines.length], [5, 1]);
  const pics = J(D("assets", "assets.json")), content = (id) => pics[id] && fs.readFileSync(D("assets", pics[id].images[0]), "latin1");
  is("each picture goes with its shot, and none lands on another", [Object.keys(pics).sort(), content("C1-S2"), content("C2-S3"), content("C2-S7")], [["C1-S2", "C2-S3", "C2-S7"], "picture of C1-S2", "picture of C2-S2", "\xff\xd8\x01\x02\x03"]);
  is("no file is left under a number that means another shot now", fs.readdirSync(D("assets")).filter((f) => f.endsWith(".jpg")).sort(), ["C1-S2.jpg", "C2-S3.jpg", "C2-S7.own1.jpg"]);
  is("credits and picks go with them", [fs.readFileSync(D("assets", "CREDITS.md"), "utf8").match(/^- [^:]+/gm), J(D("assets", "plan.json"))["C2-S7"].manual], [["- C1-S2", "- C2-S3", "- C2-S7"], true]);
  is("the old pictures are kept whole", fs.readdirSync(D(fs.readdirSync(dir).find((f) => f.startsWith("assets.before-")))).filter((f) => f.endsWith(".jpg")).length, 4);
  is("a Short follows its shots, and says when one is gone", J(D("shorts.json")).shorts[0].scenes.map((c) => c.from), ["C2-S3", "gone:C2-S5"]);

  const asked = requests("claude", dir).length; fs.rmSync(D("board.json")); fs.rmSync(D("continuity.json"));
  await agent(["--from", "report"], again);
  is("a rebuild asks nothing even when a stage is missing", requests("claude", dir).length, asked);
  is("nothing here asked for the internet", requests("BLOCKED", dir), []);
}

async function assets() {
  await tool("assets/search.mjs");
  const found = J(P("assets", "candidates.json"));
  is("a photo that bars commercial use is never offered", Object.values(found).flatMap((c) => c.found).filter((f) => /NC/.test(f.licence)), []);
  is("both photo scenes have a pick", Object.entries(J(P("assets", "plan.json"))).filter(([, p]) => p.pick === 0).map(([id]) => id).sort(), ["C1-S2", "C2-S6"]);
  is("pictures wait for your yes", await refused(() => tool("assets/search.mjs", "--download"), /2 of 2 downloads are not approved yet/));
  is("which has to be typed", await refused(() => tool("approve.mjs", "pictures"), /needs you to type yes/));
  is("until then nothing is downloaded", requests("download").length, 0);
  await approve("pictures");
  await tool("assets/search.mjs", "--download");
  const a = J(P("assets", "assets.json"));
  is("downloads are credited", [a["C1-S2"].credit, /John Hay/.test(fs.readFileSync(P("assets", "CREDITS.md"), "utf8"))], ["Test artist. Public domain, via Wikimedia Commons", true]);
  // A page and a film, as a person would add them.
  fs.copyFileSync(P("page.jpg"), P("assets", "C2-S2.jpg")); fs.mkdirSync(P("assets", "footage"), { recursive: true }); fs.copyFileSync(P("film.mp4"), P("assets", "footage", "C2-S6.mp4"));
  a["C2-S2"] = { images: ["C2-S2.jpg"], credit: "Test page. Public domain", highlights: [{ box: [200, 700, 1000, 750], say: "the use, occupation and" }] };
  a["C2-S6"].video = "footage/C2-S6.mp4"; W(P("assets", "assets.json"), a);
}

async function voice() {
  const args = ["--voice", "test"], lines = J(P("lines.json"));
  is("the voice waits for your yes to the script", [await refused(() => tool("voice/run.mjs", ...args), /script is not approved yet/), requests("elevenlabs").length], [true, 0]);
  await approve("script");
  is("the voice keeps to its limit", [await refused(() => tool("voice/run.mjs", ...args, "--max-usd", "0.01"), /Not started/), requests("elevenlabs").length], [true, 0]);
  await tool("voice/run.mjs", ...args);
  is("every line is recorded once", requests("elevenlabs").length, lines.length);
  const cap = J(P("audio", "captions.json"));
  is("captions hold the script's words", cap.words.map((w) => w.text).join(" "), lines.map((l) => l.text).join(" "));
  is("padding is cut, so each line starts on its first word", cap.lines.map((l) => cap.words.find((w) => w.start >= l.start - 0.01).start - l.start).filter((d) => d > 0.12), []);
  const changed = lines.map((l) => (l.id === "C2-L7" ? { ...l, text: "One word did it." } : l)); W(P("lines.json"), changed);
  is("an edit cancels that yes", [await refused(() => tool("voice/run.mjs", ...args), /script changed since you approved it/), requests("elevenlabs").length], [true, lines.length]);
  await approve("script"); await tool("voice/run.mjs", ...args);
  is("an edited line is the only one paid for again", requests("elevenlabs").slice(lines.length).map((r) => r.chars), ["One word did it.".length]);
  W(P("lines.json"), lines); await tool("voice/run.mjs", ...args);
  is("a line recorded before is free", requests("elevenlabs").length, lines.length + 1);
  return `${cap.duration.toFixed(0)} s of narration`;
}

let timeline;
const readTimeline = () => J(path.join(made[0], "timeline.json"));
const KINDS = { "C1-CARD": "chapter_card", "C1-S1": "scene3d", "C1-S2": "archive_photo", "C1-S3": "map", "C1-S4": "board", "C2-CARD": "chapter_card", "C2-S1": "city", "C2-S2": "document", "C2-S3": "data_card", "C2-S4": "timeline", "C2-S5": "org_chart", "C2-S6": "footage", "C2-S7": "map", "C2-S8": "quote_card" };
async function plan() {
  await tool("assemble/plan.mjs", "--remotion");
  timeline = readTimeline();
  const clip = Object.fromEntries(timeline.clips.map((c) => [c.id, c]));
  is("every shot is there, in its kind", Object.fromEntries(timeline.clips.map((c) => [c.id, c.visual])), KINDS);
  const words = J(P("audio", "captions.json")).words, sec = (c) => c.from / timeline.fps;
  const spoken = (phrase, pause) => { const w = phrase.split(" "), i = words.findIndex((_, k) => w.every((x, j) => words[k + j]?.text === x)); return words[i].start + pause; };
  // Chapter cards open a 3 s pause before each chapter.
  const late = [["C1-S2", "One of them,", 3], ["C2-S3", "a zone ten", 6], ["C2-S8", "One word had", 6]].filter(([id, phrase, pause]) => Math.abs(sec(clip[id]) - spoken(phrase, pause)) > 0.35).map(([id]) => id);
  is("pictures change on the words they show", late, []);
  const { checkPlan } = await import(path.join(root, "tools/lib/checks.mjs"));
  is("the plan's own checks pass", checkPlan(project).filter((c) => c.level === "fail"), []);
  const first = fs.readFileSync(path.join(made[0], "timeline.json"), "utf8");
  await tool("assemble/plan.mjs", "--remotion");
  is("planning twice gives the same film", fs.readFileSync(path.join(made[0], "timeline.json"), "utf8") === first);
  return `${timeline.clips.length} shots, ${(timeline.durationInFrames / timeline.fps).toFixed(0)} s`;
}

// A shot as a small grey picture, late in the shot when everything has appeared: compared in patches, so one
// missing label counts. Two runs of the same code differ by up to 1.4 in a patch; a missing 17-pixel label by 20.
const GW = 160, GH = 90, PATCH = 10, LIMIT = 5;
const packed = (px) => zlib.deflateSync(px, { level: 9 }).toString("base64"), unpacked = (s) => zlib.inflateSync(Buffer.from(s, "base64"));
function changed(a, b) {
  let n = 0;
  for (let y = 0; y < GH; y += PATCH) for (let x = 0; x < GW; x += PATCH) {
    let sum = 0;
    for (let j = y; j < y + PATCH; j++) for (let i = x; i < x + PATCH; i++) sum += Math.abs(a[j * GW + i] - b[j * GW + i]);
    if (sum / PATCH ** 2 > LIMIT) n++;
  }
  return Math.ceil((100 * n) / ((GW * GH) / PATCH ** 2)); // percent of the picture
}
function thumb(film, c, jpg) {
  const at = ((c.from + c.frames * 0.75) / timeline.fps).toFixed(3);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-ss", at, "-i", film, "-frames:v", "1", "-vf", "scale=480:-2", "-q:v", "3", jpg]);
  return execFileSync("ffmpeg", ["-v", "error", "-i", jpg, "-vf", `scale=${GW}:${GH}:flags=area,format=gray`, "-f", "rawvideo", "pipe:1"]);
}
async function render() {
  const film = P("film-out.mp4"), draft = () => tool("assemble/remotion.mjs", "--draft", ...(flag("blender") ? [] : ["--no-3d"]), "--out", film);
  await draft();
  timeline = readTimeline();
  const { checkRender } = await import(path.join(root, "tools/lib/checks.mjs"));
  is("length, loudness and black frames", checkRender(project, film).filter((c) => c.level === "fail"), []);
  if (flag("blender")) is("Blender drew the 3D shot", timeline.blender["C1-S1"], "draft");

  fs.rmSync(shown, { recursive: true, force: true }); fs.mkdirSync(shown, { recursive: true });
  const expected = fs.existsSync(expectedFile) ? J(expectedFile) : {}, now = {}, skipped = [];
  for (const c of timeline.clips) {
    const px = thumb(film, c, path.join(shown, `${c.id}.jpg`)), want = expected[c.id];
    if (c.id === "C2-S7" && !c.map.terrain) { skipped.push("3D terrain (no elevation tiles here)"); if (want) now[c.id] = want; continue; }
    if (c.visual === "scene3d" && flag("blender")) { is("the Blender shot is not blank", Math.max(...px) - Math.min(...px) > 60); if (want) now[c.id] = want; continue; }
    now[c.id] = packed(px);
    if (flag("update")) continue;
    if (!want) { is(`${c.id} (${c.visual}) has an expected picture: npm test -- --update`, false); continue; }
    const share = changed(px, unpacked(want));
    if (share) failures.push(`${c.id} (${c.visual}) looks different: about ${share}% of the picture changed. See out/selftest/${c.id}.jpg; if you meant it: npm test -- --update`); else passed++;
  }
  execFileSync("ffmpeg", ["-v", "error", "-y", ...timeline.clips.flatMap((c) => ["-i", path.join(shown, `${c.id}.jpg`)]), "-filter_complex",
    `${timeline.clips.map((_, i) => `[${i}]`).join("")}concat=n=${timeline.clips.length}:v=1,tile=4x${Math.ceil(timeline.clips.length / 4)}:padding=6`, "-frames:v", "1", path.join(shown, "shots.jpg")]);
  if (flag("update")) { fs.mkdirSync(path.dirname(expectedFile), { recursive: true }); W(expectedFile, now); }
  return [flag("update") ? "expected pictures saved: look at out/selftest/shots.jpg" : `${Object.keys(now).length} pictures compared`, ...skipped.map((s) => `not tested: ${s}`)].join("; ");
}

async function correction() {
  const { state } = await import(path.join(root, "tools/lib/approvals.mjs"));
  is("the full-size film waits for your yes", await refused(() => tool("assemble/remotion.mjs", "--no-3d", "--out", P("final.mp4")), /cut is not approved yet/));
  await approve("cut"); is("an approved cut may be rendered", state(project, "cut"), "approved");
  const list = async () => (await tool("assemble/remotion.mjs", "--draft", "--no-3d", "--list")).split("\n").filter((l) => /^  C\S+ +\w+ +[\d.]+ s$/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
  is("a finished film has nothing left to render", await list(), []);
  const s = J(P("scenes.json")), before = JSON.stringify(s, null, 2); s.scenes.find((x) => x.id === "C2-S3").on_screen_text = ["Ten miles"]; W(P("scenes.json"), s);
  is("a corrected shot renews itself and the next one only", await list(), ["C2-S3", "C2-S4"]);
  is("and cancels the yes to the cut", state(project, "cut"), "changed");
  fs.writeFileSync(P("scenes.json"), before); await tool("assemble/plan.mjs", "--remotion");
  is("put back as it was, the yes holds", state(project, "cut"), "approved");
}

async function pack() {
  await tool("package.mjs");
  const dir = made[1], text = fs.readFileSync(path.join(dir, "description.txt"), "utf8");
  is("three thumbnails", ["A", "B", "C"].filter((t) => fs.existsSync(path.join(dir, `thumbnail-${t}.jpg`))), ["A", "B", "C"]);
  is("the description has chapters, sources and the AI voice note", ["CHAPTERS\n0:00 ", "SOURCES\nTreaty text", "Narrated with an AI voice"].filter((x) => !text.includes(x)), []);
  is("subtitles match the film's captions", (fs.readFileSync(path.join(dir, "subtitles.srt"), "utf8").match(/-->/g) ?? []).length, timeline.captions.length);
}

async function status() {
  const out = await tool("status.mjs");
  is("the status page knows every stage", (out.match(/(Script|Assets|Voice|Plan): done/g) ?? []).length, 4);
  is("the status page is written", fs.existsSync(P("runs", "status.html")));
}

// ---------------------------------------------------------------- run
const t0 = Date.now(), gitBefore = tracked();
let finished = false;
try {
  const ff = (...a) => sh("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", ...a]);
  const ready = Promise.all([ff("testsrc2=s=1200x900:r=1", "-frames:v", "1", P("photo.jpg")), ff("color=c=0xe8dfc8:s=1200x1600:r=1,drawbox=x=200:y=300:w=800:h=20:c=0x333333:t=fill,drawbox=x=200:y=715:w=800:h=20:c=0x333333:t=fill,drawbox=x=200:y=1100:w=600:h=20:c=0x333333:t=fill", "-frames:v", "1", P("page.jpg")),
    ff("testsrc=s=640x480:r=25:d=8", "-pix_fmt", "yuv420p", P("film.mp4"))]);
  const apart = Promise.all([step("Code is valid", code), step("Small parts", parts), step("Git holds no media or keys", gitClean)]);
  await ready;
  if (await step("Script agent", script)) {
    const both = await Promise.all([step("Archive pictures", assets), step("Voice", voice), step("Limit, going on, own changes", limits)]);
    if (both.every(Boolean) && await step("Plan", plan)) {
      await apart; // the render gets the machine to itself
      if (!quick) { const drawn = await step("Render every kind of shot", render); if (drawn) { await step("Fix one shot", correction); await step("Upload package", pack); } }
      await step("Status page", status);
    }
  }
  await apart;
  is("nothing asked for the internet", requests("BLOCKED").map((r) => r.host), []);
  is("no tracked file was changed", flag("update") || tracked() === gitBefore);
  finished = true;
} finally { cleanUp(); if (!finished) console.error("The test itself stopped."); }

console.log(failures.length ? `\n${failures.length} FAILED, ${passed} passed, ${((Date.now() - t0) / 1000).toFixed(0)} s\n\n${failures.map((f) => `  - ${f}`).join("\n")}` : `\nAll ${passed} checks passed in ${((Date.now() - t0) / 1000).toFixed(0)} s. Nothing was billed.`);
if (flag("keep")) console.log(`Kept: ${project}`);
process.exitCode = failures.length ? 1 : 0;
