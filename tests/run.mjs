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
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { TOPIC, MIX, HAY, MEND } from "./film.mjs";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, "..");
const flag = (f) => process.argv.includes(`--${f}`), quick = flag("quick");
const known = ["quick", "blender", "update", "keep"], odd = process.argv.slice(2).filter((a) => !known.includes(a.replace(/^--/, "")));
if (odd.length || (quick && (flag("update") || flag("blender")))) { console.error(odd.length ? `unknown option ${odd.join(" ")}; use ${known.map((k) => `--${k}`).join(", ")}` : "--quick draws nothing, so it cannot go with --update or --blender"); process.exit(2); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "selftest-")), slug = path.basename(tmp), project = tmp;
const made = [path.join(root, "remotion", "public", slug), path.join(root, "out", "package", slug)]; // what the tools write outside the project
const shown = path.join(root, "out", "selftest"), expectedFile = path.join(here, "expected", "shots.json");
const P = (...a) => path.join(project, ...a), J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), W = (f, x) => fs.writeFileSync(f, JSON.stringify(x, null, 2));
process.env.OWN_SETS = path.join(tmp, "own-sets"); // 3D sets of your own (projects/_sets) are not part of the test
const env = { ...process.env, SELFTEST_DIR: tmp, NODE_OPTIONS: `--import=${pathToFileURL(path.join(here, "stand-ins.mjs"))}`, ANTHROPIC_API_KEY: "test", ELEVENLABS_API_KEY: "test", EUROPEANA_API_KEY: "", NATIONAL_ARCHIVES_API_KEY: "", ARCHIVE_WAITS: "0,0", ARCHIVE_PAUSE: "0", PYTHONDONTWRITEBYTECODE: "1" };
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
  for (const d of [...made, tmp, `${tmp}-2`, `${tmp}-3`, `${tmp}-4`, `${tmp}-5`, `${tmp}-5b`, `${tmp}-5c`, `${tmp}-shots`, `${tmp}-sides`, path.join(root, "remotion", "public", `${slug}-sides`)]) if (path.basename(d).startsWith("selftest-")) fs.rmSync(d, { recursive: true, force: true });
}
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, () => { cleanUp(); process.exit(130); });

// ---------------------------------------------------------------- the steps
const tracked = () => { try { return execFileSync("git", ["status", "--porcelain"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch { return null; } };

async function code() {
  // A part of the Studio declared inside another is made anew on every redraw, and what was typed into it is lost.
  const web = path.join(root, "studio/web/src"), inner = fs.readdirSync(web, { recursive: true }).filter((f) => f.endsWith(".tsx")).flatMap((f) => { const s = fs.readFileSync(path.join(web, f), "utf8"); return [...s.matchAll(/^[ \t]+.*?\b([A-Z]\w*) = \(\{/gm)].map((m) => m[1]).filter((x) => new RegExp(`<${x}[\\s/>]`).test(s)).map((x) => `${f}: ${x}`); });
  is("no part of the Studio is declared inside another", inner, []);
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
  // The plan held to the target: ten shots of ten words each, so each is a tenth of the film.
  const { settle, mixOf, misses, readOut } = await import(path.join(root, "tools/lib/target.mjs")), { assemble } = await import(path.join(root, "tools/lib/overrides.mjs"));
  const tenLines = Array.from({ length: 10 }, (_, i) => ({ id: `L${i}`, text: i === 0 ? "They gave it the use, occupation and control of land." : "One two three four five six seven eight nine ten" }));
  const ten = tenLines.map((l, i) => ({ id: `S${i}`, line_id: l.id, starts_at: "", visual: i < 6 ? "document" : i < 8 ? "archive_photo" : "map", quote: i === 0 ? "the use, occupation and control" : "", ...(i === 9 ? { backdrop: "S1" } : {}) }));
  const aim = { "3d": 20, photos: 20, maps: 20, documents: 30, data: 0, footage: 10, quotes: 0 }, to3d = (id) => ({ scene_id: id, to: "3d", why: "w", scene3d: { set: "study", view: "wide" } });
  const held = settle(["S0", "S1", "S8", "S2", "S2", "S3", "S4", "S99"].map(to3d), { scenes: ten, lines: tenLines, target: aim });
  is("shots move only from what there is too much of, and stop at the target", [held.kept.map((c) => [c.scene_id, c.from]), held.dropped.length], [[["S2", "documents"], ["S3", "documents"]], 6]);
  is("and each refusal says why", held.dropped.map((d) => d.why.split(" ").slice(0, 4).join(" ")), ["the narrator reads that", "another shot uses its", "it would fall under", "it was changed already", "the target for 3d", "there is no such"]);
  is("film needs a photo, and a set's own objection counts", [settle([{ scene_id: "S2", to: "footage" }], { scenes: ten, lines: tenLines, target: aim }).kept.length, settle([to3d("S2")], { scenes: ten, lines: tenLines, target: aim, fits: () => "shown already" }).dropped[0].why], [0, "shown already"]);
  is("four words in a row of a quotation count as reading it out", [readOut("use, occupation and control", "The use occupation and control of it"), readOut("use, occupation and control", "The use and control")], [true, false]);
  is("film may take the place of a page when a photo stands behind it", settle([{ scene_id: "S2", to: "footage", asset_needed: "The canal" }], { scenes: ten, lines: tenLines, target: aim }).kept.length, 1);
  // The pinboard is dropped: nobody can ask for one, and what an older film has is still counted, and still drawn.
  const { PRESETS, resolveMix, measure } = await import(path.join(root, "tools/lib/mix.mjs")), add_ = (m) => Math.round(Object.values(m).reduce((a, b) => a + b)); let gone = ""; try { parseMix("board=5"); } catch (e) { gone = e.message; }
  is("a pinboard can no longer be asked for", [/no longer used/.test(gone), Object.values(PRESETS).every((p) => !("board" in p) && add_(p) === 100)], [true, true]);
  { const { fromScenes } = await import(path.join(root, "tools/lib/mix.mjs")), l = [{ id: "L1", text: "one two three four" }], sc = [{ id: "A", line_id: "L1", starts_at: "", visual: "archive_photo" }, { id: "B", line_id: "L1", starts_at: "three", visual: "archive_photo" }], at = (a) => { const m = fromScenes(sc, l, a).shares; return [m.photos, m.footage]; };
    is("a shot planned as a photo that has film counts as film", [at(), at({ A: { video: "a.mp4" }, B: { images: ["b.jpg"] } })], [[100, 0], [50, 50]]); }
  is("a target saved with one gives its share to the others", [(({ shares }) => ["board" in shares, shares["3d"], add_(shares)])(resolveMix({ preset: null, set: { board: 10, "3d": 40 } }))], [[false, 40, 100]]);
  { const { savedTarget } = await import(path.join(root, "tools/lib/mix.mjs")), was = { "3d": 27, photos: 18, maps: 18, documents: 15, data: 10, footage: 8, quotes: 4 }, now = (asked) => { const t = savedTarget({ asked, target: was }); return [t.documents, t.quotes, add_(t)]; };
    is("what is quoted is shown on its page, so the documents have the share of the quote cards", [PRESETS.balanced.documents, PRESETS.balanced.quotes], [19, 0]);
    is("so it is for a film planned before, unless you set either share yourself", [now({ preset: "balanced", set: {} }), now({ preset: null, set: { "3d": 27 } }), now({ preset: "balanced", set: { quotes: 4 } }), now({ preset: "documents", set: {} }), now(undefined)], [[19, 0, 100], [19, 0, 100], [15, 4, 100], [15, 4, 100], [15, 4, 100]]); }
  is("an older film keeps its pinboard, counted with the cards", [assemble([{ id: "A", visual: "title_card", description: "d" }], { shots: [{ scene_id: "A", add: [], links: [], view: "new", why: "w" }] })[0].visual, measure([{ visual: "board", seconds: 5 }, { visual: "map", seconds: 5 }]).shares.data], ["board", 50]);
  // One chapter: six pages of ten where three are wanted.
  const { tooMany, nearer } = await import(path.join(root, "tools/lib/target.mjs")), as_ = (n, more = {}) => ten.map((s, i) => ({ ...s, visual: i < n ? "document" : i < 8 ? "archive_photo" : "map", ...more }));
  is("a chapter with far too much of one kind is noticed", [tooMany(as_(6), tenLines, aim).map((g) => [g.kind, g.shots]), tooMany(as_(3), tenLines, aim)], [[["pages", 3]], []]);
  is("its second plan is kept only if it is nearer, loses no film or read-out page, and is not just fewer shots", [nearer(as_(6), as_(3), tenLines, aim), nearer(as_(6), as_(7), tenLines, aim), nearer(as_(6).map((s, i) => (i === 7 ? { ...s, footage_film: "A1" } : s)), as_(3), tenLines, aim), nearer(as_(6), as_(3).map((s, i) => (i ? s : { ...s, visual: "archive_photo" })), tenLines, aim), nearer(as_(6), as_(3).filter((_, i) => i % 2), tenLines, aim)], [true, false, false, false, false]);
  const { calmer } = await import(path.join(root, "tools/lib/target.mjs")), in_ = (s) => ten.map((x, i) => ({ ...x, visual: s[i] === "d" ? "document" : s[i] === "m" ? "map" : "archive_photo" }));
  is("or if it breaks up a long row of things to read, about as near to the target", [calmer(in_("dddpppppmm"), in_("dpdpdpppmm"), tenLines, aim), calmer(in_("dpdpdpppmm"), in_("dddpppppmm"), tenLines, aim), calmer(in_("dddpppppmm"), in_("dppppppppp"), tenLines, aim)], [true, false, false]);
  is("what still misses is listed, with its reason or without", misses(aim, mixOf(ten, tenLines), [{ kind: "3d", why: "No set." }]).map((m) => [m.kind, m.now, m.why]), [["3d", 0, "No set."], ["documents", 60, ""], ["footage", 0, ""]]);
  const was = [{ id: "A", visual: "map", map: { label: "X" }, description: "d" }, { id: "B", visual: "document", quote: "q", on_screen_text: ["q"], description: "d" }], as = assemble(was, { reconstructions: [{ scene_id: "A", scene3d: { set: "street" }, why: "w" }], photos: [{ scene_id: "B", asset_needed: "Him", asset_query: "him 1903", label: "Him", fact_ids: ["F1"], why: "w" }] });
  is("a shot that becomes another kind leaves nothing behind", as.map((s) => [s.visual, s.map ?? null, s.quote ?? "", s.on_screen_text ?? []]), [["scene3d", null, "", []], ["archive_photo", null, "", ["Him"]]]);
  // The dig: one cutting at work and years later. The same view of each is two pictures; the same view twice is not.
  const { assignViews, looks, lookOf } = await import(path.join(root, "tools/lib/coverage.mjs")), { SETS, ownSets, scriptFor, yearsFor } = await import(path.join(root, "tools/render3d/clips.mjs"));
  const dug = (scene_id, at, state, view, place = "Here") => ({ scene_id, at, scene3d: { set: "dig", state, land: "jungle", view, place } }), digs = assignViews([dug("a", 0, "working", "wide"), dug("b", 8, "abandoned", "wide"), dug("c", 60, "working", "wide"), dug("d", 120, "working", "rim", "There")]).map((x) => x.scene3d);
  is("the same cutting can be shown at work, then left", [digs[0].view, digs[1].view, digs[1].variant ?? 0, lookOf(digs[0]) === lookOf(digs[1])], ["wide", "wide", 0, false]);
  is("but not twice in one state, and another place is another cutting", [digs[2].view !== "wide", digs[3].variant], [true, 1]);
  is("a ruin may be later than the work", [yearsFor("dig", { state: "working" })[1] < 1920, yearsFor("dig", { state: "abandoned" })[1] > 1920], [true, true]);
  // A flag says whose ships they are; a town says where it is.
  const { whereSpec } = await import(path.join(root, "tools/render3d/clips.mjs")), { onStreets, streetShots } = await import(path.join(root, "tools/maps/city.mjs"));
  const flags = JSON.parse(execFileSync("python3", ["-B", "-c", "import sys, json; sys.path.insert(0, sys.argv[1]); from flags import RATIO, colour, painted\nprint(json.dumps({f: [painted(f, 26)[:2]] + [colour(f, u, v) for u, v in ((0.05, 0.02), (0.95, 0.02), (0.5, 0.5), (0.05, 0.98), (0.95, 0.98))] for f in RATIO}))", path.join(root, "tools/render3d")], { encoding: "utf8" })), [r, w, b] = ["#a8282e", "#e7e2d6", "#2a3558"];
  is("a ship flies no flag unless told, and every flag on the list can be painted", [SETS.warship.options.flag[0], SETS.warship.options.flag.slice(1).sort()], ["none", Object.keys(flags).sort()]);
  is("each flag has its colours where they belong", Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, v.slice(1)])), { american: [b, r, r, r, r], british: [w, w, r, w, w], french: [b, r, w, b, r], russian: [b, b, b, b, b], dutch: [r, r, w, b, b] });
  is("the Russian navy's flag is not flown after 1917", [yearsFor("warship", { flag: "russian" }), yearsFor("warship", { flag: "none" })], [[1875, 1917], [1875, 1925]]);
  is("a town is staged only where somebody said it is", [whereSpec({ lon: 10.5, lat: 45.5, radius: 90000, year: 1850, glow: true }), whereSpec({ lon: 0, lat: 0 }), whereSpec({ lon: 10, lat: 99 }), whereSpec({})], [{ lon: 10.5, lat: 45.5, radius: 2500, year: 1850, glow: true }, null, null, null]);
  const town = (id, x = {}) => ({ id, visual: "scene3d", scene3d: { set: "town", ...x } });
  is("the streets of a town are asked for like a city shot's", streetShots([town("A", { lon: -150.5, lat: -45.5, radius: 600, place: "Nowhere" }), town("B"), { id: "C", visual: "city", city: { lon: -150.5, lat: -45.5, radius: 600 } }, { ...town("D", { lon: 1, lat: 1 }), visual: "map" }]).map((s) => [s.id, s.city.radius, s.city.label ?? "", s.osm]), [["A", 1200, "Nowhere", null], ["C", 600, "", null]]);
  // A film's street plans are its own: another film does not see them, its Shorts do, and one whose file is gone is missing.
  { const { findOsm, streetsDir } = await import(path.join(root, "tools/maps/city.mjs")), at = fs.mkdtempSync(path.join(os.tmpdir(), "streets-")), film = path.join(at, "a"), spec = { lon: -150.5, lat: -45.5, radius: 600 };
    fs.mkdirSync(streetsDir(film), { recursive: true }); fs.writeFileSync(path.join(film, "streets", "index.json"), JSON.stringify([{ file: "c1-s1.json", bbox: [-46, -151, -45, -150] }])); const gone = findOsm(spec, film); fs.writeFileSync(path.join(film, "streets", "c1-s1.json"), "{}");
    is("a film's street plans are kept with the film", [gone, ...[film, path.join(film, "shorts", "a-S1"), path.join(at, "b"), undefined].map((p) => findOsm(spec, p))], [null, path.join(film, "streets", "c1-s1.json"), path.join(film, "streets", "c1-s1.json"), null, null]);
    is("the engine's own serves every film", path.basename(findOsm({ lon: -79.53475, lat: 8.95246, radius: 900 }, path.join(at, "b")) ?? ""), "casco-viejo.json"); fs.rmSync(at, { recursive: true }); }
  is("whoever drew the streets is credited for both", [town("A"), { city: {} }, { scene3d: { set: "street" } }, {}].map(onStreets), [true, true, false, false]);
  is("two towns are two pictures, the same town is not", assignViews([[0, 10, 45], [60, 20, 45], [120, 10, 45]].map(([at, lon, lat], i) => ({ scene_id: `${i}`, at, scene3d: { set: "town", view: "wide", lon, lat } }))).map((x) => x.scene3d.view), ["wide", "wide", "low"]);
  is("every set has its script, and each view of the list its camera", [...Object.entries(SETS), ...Object.entries(ownSets(path.join(root, "projects/_sets"), SETS))].flatMap(([k, v]) => { const own = fs.readFileSync(v.script ?? path.join(root, "tools/render3d", `${k}.py`), "utf8"), base = v.script && own.match(/"(\w+)\.py"/)?.[1], py = own + (base && SETS[base] ? fs.readFileSync(path.join(root, "tools/render3d", `${base}.py`), "utf8") : ""); return Object.keys(v.views).filter((x) => !new RegExp(`"${x}"\\s*:|"${x}"`).test(py)).map((x) => `${k} ${x}`); }), []);
  { const dir = path.join(tmp, "some-sets"), said = [], warn = console.warn; fs.mkdirSync(dir); fs.writeFileSync(path.join(dir, "yard.py"), "from common import args\n"); const good = { what: "A yard", only: true, views: { gate: "the gate" } };
    W(path.join(dir, "sets.json"), { yard: good, study: good, "../x": good, bare: { what: "No views" }, lost: good }); console.warn = (t) => said.push(t); const got = ownSets(dir, SETS); fs.writeFileSync(path.join(dir, "sets.json"), "{"); const broken = ownSets(dir, SETS); console.warn = warn;
    is("a set of your own is known with its script, and one that cannot be used says why", [got, said.slice(0, 4).map((t) => t.match(/engine has|small letters|needs|no lost\.py/)?.[0]), broken, /cannot be read/.test(said[4]), ownSets(path.join(tmp, "nowhere"))], [{ yard: { ...good, script: path.join(dir, "yard.py") } }, ["engine has", "small letters", "needs", "no lost.py"], {}, true, {}]);
    fs.rmSync(path.join(dir, "sets.json")); const fresh = await sh("node", ["--input-type=module", "-e", `import fs from "node:fs"; const m = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/render3d/clips.mjs")).href)}), f = ${JSON.stringify(path.join(dir, "sets.json"))}, there = () => "yard" in m.freshSets(), out = [there()]; fs.writeFileSync(f, ${JSON.stringify(JSON.stringify({ yard: good }))}); out.push(there()); fs.rmSync(f); out.push(there(), "study" in m.SETS); console.log(JSON.stringify(out));`], { env: { ...process.env, OWN_SETS: dir } });
    { // 3D rests on something real and is new to the film.
      const films = path.join(tmp, "real-films"), mine = path.join(films, "new"), film = (n, ...shots) => { fs.mkdirSync(path.join(films, n), { recursive: true }); W(path.join(films, n, "scenes.json"), { scenes: shots.map(([set, view], i) => ({ id: `C1-S${i + 1}`, visual: "scene3d", scene3d: { set, view } })) }); };
      film("old", ["chamber", "wide"], ["westminster", "clock"]); film("_trial", ["chamber", "high"]); film("new", ["chamber", "wide"], ["chamber", "high"], ["gold", "push"]);
      const R = await import(path.join(root, "tools/lib/real3d.mjs")), got = R.offered(mine), all = R.offered(mine, { stock: true }), { coverLine, cover } = await import(path.join(root, "tools/lib/coverage.mjs"));
      is("only a set that says what it was rebuilt from is offered, without the views another film has shown", [Object.keys(got).sort(), "wide" in got.chamber.views, "high" in got.chamber.views, "gold" in all, "wide" in all.chamber.views], [["chamber", "commons"], false, true, true, true]);
      is("an empty reason is none", [R.backed({ from: [" "] }), R.backed({}), R.backed({ from: ["a photograph"] })], [false, false, true]);
      is("a scene keeps to the views that are left", assignViews([{ scene_id: "a", at: 0, scene3d: { set: "chamber", view: "wide" } }], undefined, got)[0].scene3d.view === "wide", false);
      is("the checks name what rests on nothing and what was seen before", R.realNotes(mine).map((x) => [x.id, /was already in old/.test(x.text), /Nothing says/.test(x.text)]), [["C1-S1", true, false], ["C1-S3", false, true]]);
      const c = cover(25, 1200, { sets: {} }); is("with nothing to offer, no 3D is planned and it is said why", [c.staged, c.looks, /rebuilt from real photos or film/.test(coverLine(c, 20))], [0, 0, true]);
    }
    is("a set made while the Studio runs is there at once, and gone with its entry", JSON.parse(fresh), [false, true, false, true]);
    is("the engine's own sets stay where they are", [scriptFor("study"), scriptFor("nothing")], ["study", "nothing"].map((k) => path.join(root, "tools/render3d", `${k}.py`))); }
  is("post addresses are recognised", ["https://x.com/a/status/12", "https://bsky.app/profile/a.b/post/3k", "https://example.org/a"].map((u) => platformOf(u)?.name ?? null), ["X", "Bluesky", null]);
  is("a post's words must be its own", [says("El Canal es, y seguirá siendo, de Panamá", "es y seguira siendo"), says("El Canal es de Panamá", "es y seguirá")], [true, false]);
  const { pinnedBefore, shown, markOf } = await import(path.join(root, "tools/lib/onscreen.mjs")), { around } = await import(path.join(root, "tools/script-agent/onscreen.mjs"));
  const pin = (id, add, links) => ({ id, visual: "board", board: { add, links } }), boards = [pin("A", [{ id: "hay", kind: "photo", text: "John\nHay" }], []), { id: "B", visual: "title_card" }, pin("C", [{ id: "ship", kind: "note", text: "A ship" }], [["hay", "ship"]])];
  is("a string to something pinned earlier is named", [shown(boards[2], pinnedBefore(boards).C).at(-1).text, pinnedBefore(boards).A], ["John Hay — A ship", {}]);
  is("and is no reason to pay for reading the shot again", markOf(boards[2], null), markOf(boards[2], null, pinnedBefore(boards).C));
  const posted = path.join(tmp, "page"); fs.mkdirSync(path.join(posted, "assets"), { recursive: true }); W(path.join(posted, "assets", "x.png.ocr.json"), { lines: ["Comunicado", "El Canal es y", "seguirá siendo de Panamá", "y su administración"].map((text) => ({ text })) });
  const quoted = (image) => around(posted, { id: "P" }, { path: "post_quote", text: "el Canal es y seguirá siendo" }, { P: { images: [image] } });
  is("the checker reads the post itself", [/El Canal es y seguirá siendo de Panamá/.test(quoted("x.png").page_reads), quoted("gone.png")], [true, {}]);
  { fs.mkdirSync(path.join(posted, "assets"), { recursive: true }); const rows = Array.from({ length: 40 }, (_, n) => ({ text: n === 14 ? "The bridge is" : n === 15 ? "ours alone, he wrote" : n === 33 ? "Send the ferry back" : `row ${n}` })); fs.writeFileSync(path.join(posted, "assets", "two.jpg.ocr.json"), JSON.stringify({ lines: rows }));
    const r = around(posted, { id: "T" }, { path: "quote", text: "the bridge is ours alone … send the ferry back" }, { T: { images: ["two.jpg"] } }).page_reads; is("and for two passages on one page, the words around both", [/The bridge is ours alone/.test(r), /Send the ferry back/.test(r), /row 0\b/.test(r)], [true, true, false]); }
  const filled = (countries) => Object.keys(around(posted, { id: "M", map: { fills: [{ countries }] } }, { path: "map.fills.0.label", text: "" }, {})); is("and is told when countries are drawn as one", [filled(["Colombia", "Panama"]), filled(["Panama"])], [["also"], []]);
  // How the Studio reads a tool's output.
  { const { readLine, readLog, readPrompt, soughtIn, toneOf } = await import(path.join(root, "studio/web/src/lib/lines.ts")), tones = (o) => Object.fromEntries(Object.keys(o).map((l) => [l, toneOf(l)]));
    const good = { "   ok   No black frames": "ok", "Rendered out/a.mp4 in 23 s": "ok", "The film is ready to publish. It is clear.": "ok", "All 12 checks passed": "ok" }, look = { "  warn  60 to 90 seconds: 91 s": "warn", "  check warn: S1-5 A page is shown": "warn", "  look  C2-S27: 12 words to read": "warn", "  S1 warn: a line is not said": "warn", "The film is not ready to publish. Fix the date first.": "warn", "Nearly ready. One thing must be fixed.": "warn", "Publish stays locked: 1 point to answer.": "warn" };
    const wrong = { "  WRONG  C1-S6: the map is wrong": "fail", "  check fail: C1-S2 has no picture": "fail", "12 clips made, 2 failed": "fail", "C1-S2: download failed": "fail", "every Overpass server failed": "fail", "TypeError: x is not a function": "fail", "Stopped before the check: $0.81 is spent": "fail", "ElevenLabs refused the request (401): no": "fail" };
    const quiet = { "12 clips made, 0 failed": null, "None of the checks failed": null, "No checks failed": null, "  [facts] web_search: why the company failed: 1889": null, "    S1-L2: Why did a man from the failed company care so much?": null, "    S1-L3: Why sign what the neighbour had just refused? (left)": null, "The king issued a warning to the north.": null, "The film is ready to publish once the date is right.": null, "Look at the map.": null, "  maybe  0:23 S3-5 The same page twice": null, "  [facts] done in 19s, 12k in / 2k out": null };
    is("a line of a log has the colour of what it says, not of a word in it", tones({ ...good, ...look, ...wrong, ...quiet }), { ...good, ...look, ...wrong, ...quiet });
    const rows = readLog(["Looking for the news", "  [ideas] code_execution: ", "  [ideas] code_execution: ", "  [ideas] code_execution: ", "  [ideas] web_search: a river", "  [ideas] done in 19s, 12k in / 2k out", "", "1 ideas added.", "Checking the file...", "   ok   No black frames"]);
    is("a log's steps are told from what is under them, and the same call in a row is one line", rows.map((r) => `${r.kind}${r.times > 1 ? ` ${r.times}` : ""}`), ["step", "call 3", "call", "finished", "blank", "text", "step", "finding"]); is("searching a log folds nothing", readLog(["  [a] code_execution: ", "  [a] code_execution: "], false).length, 2);
    is("no line of a log is lost or changed", rows.flatMap((r) => Array(r.times).fill(r.raw)).length, 10); is("the step a run stopped in is seen, and a plain sentence is not a step", readLog(["Checking every line against the facts", "", "Nothing new was found", "See them on the Ideas page."]).map((r) => r.kind), ["step", "blank", "text", "text"]); is("a title with a colon in it is one title", readLog(["I7  The Old Frontier: Two Lines on a Map", "    now: a dam"]).map((r) => r.kind), ["step", "label"]); is("a finding is its word and what it says", [readLine("  FIX     0:23 The date is wrong")].map((r) => [r.lead, r.rest, r.indent])[0], ["FIX", "0:23 The date is wrong", 2]);
    const asked = ["You check facts. Be strict: errors cost trust.", "", "Verdicts:", "- wrong: it contradicts the facts", "- a point with no word", "1. Go through them.", "## Sources", "| S1 | A letter |", "|---|---|", '{"shot":"S1-1"}', "S1-L2: The king signed."].join("\n"), read = readPrompt(asked);
    is("instructions are told apart: headings, points with their word, data and sentences", read.map((b) => [b.kind, b.lead]), [["para", ""], ["head", ""], ["item", "wrong:"], ["item", ""], ["item", ""], ["head", ""], ["data", ""], ["data", ""], ["para", "S1-L2:"]]);
    is("and not a word of them is lost", (asked.match(/\w+/g) ?? []).join(" "), read.flatMap((b) => `${b.mark} ${b.lead} ${b.text}`.match(/\w+/g) ?? []).join(" "));
    is("the words a piece of code looked for are known, and not its addresses or field names", soughtIn(`t = pages["S7"]["source"]; get("S9", "https://a.org/x"); find("S7", r"four hundred men|the governor"); find("S7", r"recogni[sz]"); {"url": u}; [w for w in ["6:40", "junta"]]`), ["four hundred men", "the governor", "6:40", "junta"]); }
  // A country that reaches behind the camera is cut off in front of it, never turned inside out.
  const { clipLine, clipRing } = await import(path.join(root, "remotion/src/near.ts")), square = [[0, 0, -10], [4, 0, -10], [4, 0, 10], [0, 0, 10]], front = square.map(([x, y]) => [x, y, -5]);
  is("a map outline is cut off in front of the camera", [clipRing(square, 1), clipRing(front, 1), clipRing(square.map(([x, y]) => [x, y, 5]), 1)], [[[0, 0, -1], [0, 0, -10], [4, 0, -10], [4, 0, -1]], front, []]);
  is("and a line keeps the pieces in front", clipLine([[0, 0, -5], [0, 0, 3], [2, 0, -5], [3, 0, -5]], 1).map((r) => r.map((p) => p[2])), [[-5, -1], [-1, -5, -5]]);
  // Two places close together: their names go to opposite sides, and stay there.
  const { nameSides } = await import(path.join(root, "remotion/src/sides.ts")), spot = (name, x, y) => ({ name, x, y }), pair = [spot("East Island", 900, 400), spot("West Island", 860, 404), spot("Far Town", 400, 800)];
  is("the names of two close places go to opposite sides of their dots", nameSides([pair], 1920), [false, true, null]);
  is("in whatever order they are listed", nameSides([[pair[1], pair[0], pair[2]]], 1920), [true, false, null]);
  is("names that do not touch are left alone", nameSides([[spot("A Town", 300, 300), spot("B Town", 300, 500)]], 1920), [null, null]);
  is("one that would only meet another as the camera moves in is moved from the start", nameSides([[spot("Harbour", 900, 400), spot("Fort", 1200, 400)], [spot("Harbour", 900, 400), spot("Fort", 1000, 400)]], 1920), [true, false]);
  is("no name is pushed out of the picture to make room", nameSides([[spot("Long Name Bay", 100, 400), spot("Cape", 140, 400)]], 1920)[0], false);
  // An arrow that comes in from the right: the name goes left of its dot; if a neighbour's name is there, it goes a line up. It never touches the arrow.
  const { nameLifts } = await import(path.join(root, "remotion/src/sides.ts")), port = [spot("Port", 900, 400)], comes = [[[1300, 520], [1200, 440], [1100, 405], [1000, 395], [900, 400]]], near = [spot("Port", 900, 400), spot("Fort", 860, 400)];
  is("a name leaves the side an arrow comes in on", nameSides([port], 1920, [comes]), [true]);
  is("one an arrow does not touch is left alone", nameSides([port], 1920, [[[[500, 520], [900, 400]]]]), [null]);
  is("with a neighbour on its other side it goes a line up instead", [nameSides([near], 1920, [comes]), nameLifts([near], [false, true], [comes])], [[false, true], [-36, 0]]);
  is("and where no arrow runs, no name is moved up or down", nameLifts([near], [false, true], [[]]), [0, 0]);
  const { caspian } = await import(path.join(root, "remotion/src/caspian.ts"));
  is("the Caspian is one even depth, its low shore is land, and other heights are left alone", [[-28.6, 51, 39], [-850, 51, 38], [-20, 52.6, 36.7], [900, 52, 36.4], [-20, 60, 39], [-28.6, 35.5, 31.5]].map((a) => caspian(...a)), [-100, -100, 6, 900, -20, -28.6]);
  // A strip of land on a map: as wide as it says, wherever it bends, and gone when the words say so.
  const { stripRing, mapFills } = await import(path.join(root, "tools/assemble/plan.mjs")), straight = stripRing({ points: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }], miles: 10 }), bent = stripRing({ points: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }, { lon: 1, lat: 1 }], miles: 10 });
  is("a strip ten miles wide is ten miles wide", [straight.length, Math.round((straight[0][1] - straight[3][1]) * 110.574 / 1.609344)], [4, 10]);
  is("also round a corner", [Math.abs(bent[1][0] - 1), Math.abs(bent[1][1])].map((d) => Math.round(d * 110.574 / 1.609344)), [5, 5]);
  const { stripRings } = await import(path.join(root, "tools/assemble/plan.mjs")), cut = (lat, miles) => stripRings({ points: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }], miles: 10, without: [{ name: "Town", lon: 0.5, lat, miles }] }), area = (r) => Math.abs(r.reduce((n, p, i) => { const q = r[(i + 1) % r.length]; return n + p[0] * q[1] - q[0] * p[1]; }, 0) / 2), whole = area(straight), disc = Math.PI * (2 * 1.609344 / 110.574) ** 2;
  is("a town inside it is a hole, one at its edge a bite, one outside nothing", [cut(0, 2).length, cut(5 * 1.609344 / 110.574, 2).length, cut(0.5, 2).length], [2, 1, 1]);
  is("and as much is gone as the town takes", [Math.round(100 * area(cut(0, 2)[1]) / disc), Math.round(100 * (whole - area(cut(5 * 1.609344 / 110.574, 2)[0])) / disc), Math.round(100 * area(cut(0.5, 2)[0]) / whole)].map((x, i) => Math.abs(x - [100, 50, 100][i]) <= 2), [true, true, true]);
  const colour = (without) => mapFills({ id: "M", map: { center: [-79.5, 8.5], span: 6, fills: [{ countries: ["Panama"], label: "PANAMA", fact_ids: ["F1"], without }] } }, null).rings[0], every = colour(), main = every.reduce((a, r) => (r.length > a.length ? r : a));
  is("an island left out of a country's colour is not filled; the mainland always is", [{ lon: -79.57, lat: 8.8 }, { lon: 0, lat: 0 }, { lon: main[0][0], lat: main[0][1] }].map((w) => colour([{ name: "Isle", ...w }])).map((r) => [every.length - r.length, r.includes(main) || r.some((x) => x.length === main.length)]), [[1, true], [0, true], [0, true]]);
  const zone = mapFills({ id: "M", map: { center: [0, 0], span: 3, fills: [{ strip: { points: [{ lon: 0, lat: 0 }, { lon: 1, lat: 0 }], miles: 10 }, label: "ZONE", say: "", ends: "It ended", fact_ids: ["F1"] }, { countries: ["Panama"], label: "PANAMA", say: "Panama", fact_ids: [] }] } }, (w) => ({ "It ended": 6, Panama: 2 })[w] ?? null);
  is("it ends with its words; a country without any stays", zone.spec.map((f) => [f.at, f.until ?? null]), [[0.6, 6], [2, null]]);
  await sidesAndDives();
  await oneMap();
  // What the editor measures. Frames are 64 x 36 in grey.
  const { flashesIn, stillIn, scraps, lineLevels, tooBrief } = await import(path.join(root, "tools/lib/measure.mjs")), gray = (fn) => Uint8Array.from({ length: 64 * 36 }, (_, i) => fn(i % 64, i >> 6)), reel = (fn) => Array.from({ length: 30 }, (_, f) => gray((x, y) => fn(f, x, y)));
  is("a lamp that flashes is found, also for three frames", [flashesIn(reel((f, x) => (f === 10 && x < 9 ? 90 : 40)), 0, 30), flashesIn(reel((f, x) => (f >= 10 && f < 13 && x < 9 ? 90 : 40)), 0, 30).includes(10)], [[10], true]);
  is("a cut, a fade and a page that scrolls are not flashes", [(f) => (f < 10 ? 40 : 90), (f) => 40 + f * 4, (f, x, y) => ((y + f) % 4 < 2 ? 40 : 200)].map((fn) => flashesIn(reel(fn), 0, 30).length), [0, 0, 0]);
  is("a picture that stands still is found", [stillIn(reel((f) => (f < 5 ? f * 9 : 60)), 0, 30).frames, stillIn(reel((f, x) => (x + f) % 50), 0, 30).frames], [25, 1]);
  const loud = (...parts) => parts.flatMap(([n, v]) => Array(n).fill(v)), talk = loud([100, -20], [60, -90], [5, -22], [50, -90], [100, -20], [10, -90], [5, -20], [10, -90], [100, -20]);
  is("a scrap between silences is found, a short word in a sentence is not", scraps(talk), [{ from: 1.6, to: 1.65 }]);
  const { spoken, diving } = await import(path.join(root, "tools/lib/measure.mjs")), words = [{ text: "words,", start: 0.8, end: 1.3 }, { text: "it", start: 1.6, end: 1.78 }];
  is("a short word between two pauses is no stray sound, a click beside it is", [spoken({ from: 1.61, to: 1.8 }, words), spoken({ from: 1.45, to: 1.5 }, words), spoken({ from: 1.6, to: 1.65 }), spoken({ from: 1, to: 1.05 }, words)], [true, false, false, false]);
  is("a flat map that dives rushes past its coasts, and nothing else is let off", [diving({ visual: "map", map: { dive: { at: 2, seconds: 1.5 } } }, 30), diving({ visual: "map", map: {} }, 30), diving({ visual: "city" }, 30)], [[60, 105], null, null]);
  is("twelve words in four seconds are too many, in five not, and a board does not show its planned words", [["data_card", 120], ["data_card", 150], ["board", 120]].map(([visual, frames]) => tooBrief({ visual, frames, text: ["One two three four five six", "seven eight nine ten eleven twelve"] }, 30)), [12, 0, 0]);
  is("a line much louder than the rest is measured", lineLevels(loud([100, -20], [100, -21], [100, -12]), [0, 1, 2].map((i) => ({ id: `L${i}`, start: i, end: i + 1 }))).map((x) => x.off), [0, -1, 8]);
  // Your own screenshot of a post is used as it is: nothing is fetched, so there is nothing to approve.
  const { postsWaiting } = await import(path.join(root, "tools/lib/approvals.mjs")), { pageIsDark } = await import(path.join(root, "tools/assemble/plan.mjs")), shot = (more) => { W(path.join(posted, "scenes.json"), { scenes: [{ id: "P", visual: "quote_card", post_url: "https://x.com/a/status/12", ...more }] }); return postsWaiting(posted).length; };
  for (const [n, c] of [["P.post.png", "black"], ["light.png", "white"]]) execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=${c}:s=64x64`, "-frames:v", "1", path.join(posted, "assets", n)]);
  is("your own screenshot of a post needs no approval", [shot({}), shot({ post_own: true })], [1, 0]);
  is("a post in dark mode is known", ["P.post.png", "light.png"].map((n) => pageIsDark(path.join(posted, "assets", n))), [true, false]);
  { const { reanchor } = await import(path.join(root, "tools/lib/shorts.mjs")), was = "It began on May 3. Three days later, its army came home.";
    is("a picture keeps its place when its line is reworded", [reanchor(was, "It began on May 3. By May 6, its army came home.", "Three days later, its"), reanchor(was, "It began on May 3. By May 6, its army came home.", "its army came"), reanchor(was, "Its army came home after it began.", "")], ["By May 6, its", "its army came", ""]); }
  const { heldOver, pageMarks } = await import(path.join(root, "tools/lib/shorts.mjs")), film = { highlights: [{ box: [1, 2, 3, 4], say: "ten miles" }] }, hears = (say, line) => line.includes(say);
    const said = [["L1", "He warned them."], ["L2", "It would end in riots."], ["L3", "Then he left."]].map(([id, text]) => ({ id, text })), on = (...ids) => ids.map((line_id) => ({ line_id })), over = (sc, k) => heldOver(said, sc, sc[k]);
    is("a page that stays up over the next line can be marked for its words too", [over(on("L1", "L3"), 0), over(on("L1", "L2"), 0), over(on("L1", "L1", "L2"), 0), over(on("L1", "L2"), 1)], ["He warned them. It would end in riots.", "He warned them.", "He warned them.", "It would end in riots. Then he left."]);
  is("a Short marks a page for its own words", [pageMarks({}, film, "ten miles wide", hears), pageMarks({}, film, "something else", hears), pageMarks({ marks: [{ box: [5, 6, 7, 8], say: "else" }] }, film, "something else", hears), pageMarks({}, {}, "", hears)], [film, { highlights: [[1, 2, 3, 4]] }, { highlights: [{ box: [5, 6, 7, 8], say: "else" }] }, {}]);
  const { filled: fillIn } = await import(path.join(root, "tools/script-agent/lib.mjs")), { ChapterScenes } = await import(path.join(root, "tools/script-agent/schemas.mjs")), { z } = await import("zod"), shape = z.toJSONSchema(ChapterScenes);
  const blank = fillIn(shape, { scenes: [{ id: "C1-S1", line_id: "C1-L1", starts_at: "On", visual: "title_card" }] }); is("a field left out empty is filled in, and a missing choice is not", [ChapterScenes.safeParse(blank).success, fillIn(shape, { scenes: [{ id: "C1-S1" }] }).scenes[0].visual], [true, undefined]);
  // How a line came to say what it says: stopped and put right twice, polished back to where it was, left out, changed by hand.
  const { agentOf } = await import(path.join(root, "tools/lib/agent.mjs")), told = path.join(tmp, "told"), T = (f, x) => { fs.mkdirSync(path.dirname(path.join(told, f)), { recursive: true }); W(path.join(told, f), x); }, li = (o) => ({ lines: Object.entries(o).map(([id, text]) => ({ id, text, fact_ids: ["F1"] })) }), ve = (o) => ({ lines: Object.entries(o).map(([line_id, [verdict, fix = ""]]) => ({ line_id, verdict, fix, issue: verdict === "supported" ? "" : "why not", verified_at_source: true })), summary: "" });
  T("facts.json", { sources: [], facts: [{ id: "F1", claim: "a", source_ids: [], confidence: "high" }, { id: "F2", claim: "b", source_ids: [], confidence: "low" }], open_questions: [] }); T("facts.base.json", { sources: [], facts: [{ id: "F1", claim: "a" }], open_questions: [] }); T("outline.json", { central_question: "Why?", one_line_answer: "So.", chapters: [{ id: "C1", title: "One", purpose: "", beats: ["x"], words: 9, ends_with: "", gaps: [], fact_ids: [] }], plants: [] });
  T("chapters/C1/draft.json", li({ "C1-L1": "one", "C1-L2": "two", "C1-L3": "three" })); T("chapters/C1/check.json", ve({ "C1-L1": ["unsupported", "x"], "C1-L2": ["supported"], "C1-L3": ["supported"] })); T("chapters/C1/revised.json", li({ "C1-L1": "one again", "C1-L2": "two" })); T("chapters/C1/recheck.json", ve({ "C1-L1": ["overstated", "one, checked"] }));
  T("chapters/C1/polished.json", li({ "C1-L1": "one by hand", "C1-L2": "two, shiny" })); T("chapters/C1/polish-check.json", ve({ "C1-L1": ["supported"], "C1-L2": ["wrong"] })); T("lines.json", [{ id: "C1-L2", chapter: "C1", text: "two", fact_ids: ["F1"] }, { id: "C1-L1", chapter: "C1", text: "one by hand", fact_ids: ["F2"] }]);
  fs.writeFileSync(path.join(told, "edits.jsonl"), JSON.stringify({ n: 1, t: "2026-01-01T00:00:00Z", kind: "line", id: "C1-L1", before: { text: "one, polished" }, after: { text: "one by hand" } }) + "\n");
  const how = agentOf(told), way = (id) => how.lines.find((l) => l.id === id).events.map((e) => (e.kind === "text" ? `${e.step}: ${e.text}` : `${e.step} ${e.kind}`));
  is("a line's journey is told as it went, and a hand edit is not the agent's", way("C1-L1"), ["draft: one", "check stopped", "check: one again", "check stopped", "check: one, checked", "polish: one, polished", "you: one by hand"]);
  is("a polish that failed its check goes back", way("C1-L2"), ["draft: two", "check passed", "polish: two, shiny", "polish stopped", "polish: two"]);
  is("lines come in the order they are spoken, and one left out says where", [how.lines.map((l) => l.id), how.cut.map((c) => [c.id, c.step])], [["C1-L2", "C1-L1"], [["C1-L3", "check"]]]);
  is("a fact says where it came from and what rests on it", how.facts.map((f) => [f.from, f.used]), [["research", ["C1-L2"]], ["you", ["C1-L1"]]]);
  T("continuity.json", { plants: [{ what: "A hint", status: "planted_only", fix: "" }], other_issues: [] }); const step = (x, id) => x.steps.find((s) => s.id === id), hint = (d) => agentOf(told, { dealt: () => d });
  is("what you dealt with no longer asks for you", [step(hint(false), "continuity").look, step(hint(true), "continuity").look], [true, false]); T("scenes.json", { scenes: [{ id: "C1-S1" }] }); T("onscreen.json", { checked: { "C1-S1": { items: [{ path: "a", text: "1989", verdict: "unsupported" }, { path: "b", text: "1990", verdict: "unsupported" }] } }, fixes: [] }); T("onscreen-right.json", [{ scene: "C1-S1", path: "a", text: "1989", why: "It is printed there" }]); is("what you said is right on screen is not counted as a doubt", agentOf(told).screen.verdicts, [{ verdict: "yours", n: 1 }, { verdict: "unsupported", n: 1 }]);
  is("a step the film never had is not called unfinished", [step(how, "gaps").state, step(how, "story").state], ["skipped", "todo"]); is("a film that is not started has no steps", agentOf(path.join(tmp, "nowhere")), null);
  // The story checks: what the code decides about a model's answer.
  const { roomFor, settleOutline, tooFull } = await import(path.join(root, "tools/lib/story.mjs")), ch = (id, words, beats) => ({ id, words, beats, fact_ids: [], gaps: [] });
  const crowded = { chapters: [ch("C1", 100, ["a", "b", "c", "d", "e"]), ch("C2", 280, ["1", "2", "3", "4", "5", "6"])] }, q = (question, state, after, more) => ({ question, state, chapter: "C2", fact_ids: [], beat: question, after, gap: "", ...more });
  is("a chapter with more beats than words is noticed, not the cold open", tooFull(crowded.chapters), [{ chapter: "C2", beats: 6, room: 4 }]);
  const set = settleOutline(crowded, { leave_out: [2, 5, 6].map((beat) => ({ chapter: "C2", beat })), questions: [q("who", "no_beat", 1, { fact_ids: ["F1"] }), q("why", "covered", 3, { fact_ids: ["F99"] }), q("told", "covered", 1, { fact_ids: ["F1"] })] }, ["F1"]).outline.chapters[1];
  is("beats go and come in their places, and the new ones count", [set.beats, set.fact_ids, set.gaps], [["1", "who", "3", "why", "4"], ["F1"], ["why"]]);
  const thousand = [{ id: "L1", chapter: "C1", text: "w ".repeat(500) }, { id: "L2", chapter: "C2", text: "w ".repeat(500) }]; is("a script grows only where something is missing, within bounds", [roomFor([{ line: "L2" }], thousand), roomFor([1, 2, 3, 4, 5].map(() => ({ line: "L1" })), thousand)], [{ C2: 50 }, { C1: 200 }]);
  const { titleNotes } = await import(path.join(root, "tools/lib/package.mjs"));
  is("a topic before a colon is pointed out, a time of day is not", titleNotes(["Arland Canal: the secret papers", "Nobody Signed It at 6:40"]).map((n) => n.i), [0]);
  is("so are titles of which none holds a contradiction", [titleNotes(["How Arland Got a Canal", "Who Owns Arland?"]).map((n) => n.i), titleNotes(["How Arland Got a Canal", "Why Didn't Arland Sign?"])], [[null], []]);
  is("a title over YouTube's limit fails", checkWords({ titles: [{ text: "x".repeat(101) }] }).some((p) => p.level === "fail"));
  {
  // What keeps people watching, measured in the words.
  const keep = await import(path.join(root, "tools/lib/retention.mjs")), say = (id, text, chapter = "C1") => ({ id, chapter, text }), pad = (n) => `${"word ".repeat(n - 1)}word.`, kinds = (list) => list.map((n) => n.line);
  is("an opening that asks early passes; a late question, none, and a pile of figures do not", [
    keep.openingNotes([say("a", "On the night of March 4, 1890, two men reached Bex by boat. A stranger met them."), say("b", "So how did a stranger get to sign for Arland?")]), kinds(keep.openingNotes([say("a", pad(90)), say("b", "Who had given him the power to sign?")])),
    kinds(keep.openingNotes([say("a", "Two men sign. The price? Ten million.")])), kinds(keep.openingNotes([say("a", "March 4, 1890, 5:20 p.m. The price is $30,000,000, then $700,000 a year."), say("b", "Who had given him the power to sign?")]))], [[], ["b"], ["a"], ["a"]]);
  is("an ending that asks again or runs long is noticed, the question in the opening is not", [kinds(keep.endingNotes([say("a", "So how did he get to sign it?"), say("b", pad(60)), say("c", "So how did a stranger sell the bridge? He asked."), say("d", pad(20))])), keep.endingNotes([say("a", "So how did he get to sign it?"), say("b", pad(10)), say("c", "Forever lasted seventy-six years.")])], [["c", "d"], []]);
  { const three = [say("a", "He said no. Remember that idea."), say("b", "It was “remote”. Hold on to both words."), say("c", "They remember it well. “Remember me,” he wrote."), say("d", "Now, remember that line. It comes back.")];
    is("people are told to remember something twice at the most, and a third time is named", [keep.signpostsIn(three).map((s) => s.line), keep.signpostNotes(three.slice(0, 3)), keep.retentionNotes({ lines: three }).filter((n) => /remember that line/.test(n.text)).map((n) => [n.line, /also a, b/.test(n.text)])], [["a", "b", "d"], [], [["d", true]]]); }
  { const plan = { chapters: [{ id: "C1" }, { id: "C2" }, { id: "C3" }], official: { account: "The bridge was sold", said_by: "the governor", fact_ids: ["F1", "F99"], broken_by: ["F2"] }, pattern: { what: "He promises, then leaves.", cases: [{ chapter: "C1", what: "Bex", fact_ids: ["F3"] }, { chapter: "C3", what: "Arl", fact_ids: ["F4"] }] } }, ids = ["F1", "F2", "F3", "F4"], g = keep.groundedPlan(plan, ids);
    is("an official version and a pattern stay in the plan only with facts, and a pattern only with two cases", [g.official.fact_ids, g.pattern.cases.length, keep.groundedPlan({ ...plan, official: { ...plan.official, fact_ids: ["F99"] } }, ids).official, keep.groundedPlan(plan, ["F1", "F2", "F3"]).pattern, keep.groundedPlan({ chapters: [] }, ids).official], [["F1"], 2, null, null, null]);
    const l = (id, chapter, ...fact_ids) => ({ id, chapter, text: "He left.", fact_ids }), told = (...x) => keep.officialNotes(g.official, x).map((n) => n.line);
    is("the official version comes before what breaks it, except in the opening", [told(l("a", "C1", "F2"), l("b", "C2", "F1"), l("c", "C3", "F2")), told(l("a", "C1"), l("b", "C2", "F2"), l("c", "C3", "F1")), told(l("a", "C1", "F2")), told(l("a", "C1", "F1"), l("b", "C2")), keep.officialNotes(null, [l("a", "C1")])], [[], ["b"], [null], ["a"], []]);
    const met = (...x) => keep.patternNotes(g.pattern, x).map((n) => n.line); is("a pattern is shown early and met again where the plan says", [met(l("a", "C1", "F3"), l("b", "C2"), l("c", "C3", "F4")), met(l("a", "C1", "F3"), l("b", "C2"), l("c", "C3")), met(l("a", "C1"), l("b", "C2"), l("c", "C3", "F4"))], [[], [null], ["c", null]]); }
  is("a plan with too many names is noticed, one without a cast is not", [keep.castNotes(Array(9).fill({}), 10).length, keep.castNotes(Array(7).fill({}), 10).length, keep.castNotes(undefined, 10).length], [1, 0, 0]);
  // The main search phrase: where the words say it, and which real searches are about the film.
  const named = await import(path.join(root, "tools/lib/upload-file.mjs")), se = await import(path.join(root, "tools/lib/search.mjs")), says = (titles, hook) => se.checkSearch({ titles: titles.map((text) => ({ text })), description: { hook } }, "Arland canal").map((x) => x.name);
  is("a phrase is found with its accents, capitals and possessives, and only as a whole", ["The Árland Canal", "How Arland's Canal was sold", "Arland’s canals", "The canal of Arland", "Arland canalside", ""].map((x) => se.saidAt(x, "arland canal")), [4, 4, -1, -1, -1, -1]);
  is("a phrase no title says early, or the first lines leave out, is noticed", [says(["The Arland Canal Nobody Signed", "b"], "Who owns the Arland canal?"), says(["How a stranger came to sign away the Arland canal"], "The Arland canal."), says(["b"], "A strip of land."), se.checkSearch({ titles: [] }, null)], [[], ["Search title"], ["Search title", "Description"], []]);
  const seen = path.join(tmp, "searches"), film = path.join(seen, "film"); fs.mkdirSync(path.join(seen, "cache"), { recursive: true }); fs.mkdirSync(film);
  W(path.join(seen, "cache", "rising.json"), [{ id: "1", about: "arland", top: { at: "2026-01-01", rows: [{ q: "arland history", value: "40" }, { q: "arland canal", value: "100" }, { q: "world history", value: "90" }] }, rising: { at: "2026-01-01", rows: [{ q: "arland canal", value: "+50%" }, { q: "arland war", value: "Breakout" }] } }]);
  is("only searches about the film are used, the biggest first", se.searchesFor(seen, "The history of the Arland treaty").map((r) => `${r.q}: ${se.saysHow(r)}`), ["arland canal: a top search, 100 out of 100", "arland history: a top search, 40 out of 100", "arland war: a rising search, over +5,000%", "arland canal: a rising search, +50%"]);
  W(path.join(film, "upload.json"), { search: { phrase: "arland treaty", why: "w" }, titles: [{ text: "Arland Canal: Sold" }], tags: ["Arland"], description: { hook: "x", body: [] } });
  const own = (x) => { try { se.setSearch(film, x); return ""; } catch (e) { return e instanceof se.SearchError ? "refused" : String(e); } }, look = () => { const n = se.searchNow(film, seen); return [n.phrase, n.mine, n.seen, n.titles, n.hook, n.ideas.map((i) => i.q)]; };
  is("the script agent's phrase counts until you choose one, and comes back when you take yours away", [look(), own("Arland  canal"), look(), own("a < b"), own("one two three four five six seven"), own(""), look()[0]], [["arland treaty", false, null, [-1], false, ["arland canal", "arland history", "arland war"]], "", ["Arland canal", true, "a top search, 100 out of 100", [0], false, ["arland history", "arland war"]], "refused", "refused", "", "arland treaty"]);
  is("a title makes a file name that every system takes", ["Who Sold It? The Canal: A Story", "A/B: \"Yes\" ...", "  ", "é".repeat(150)].map((x) => named.uploadName(x, "film")).map((x) => (x.length > 90 ? Buffer.byteLength(x) <= 200 : x)), ["Who Sold It The Canal - A Story", "A B - 'Yes'", "film", true]);
  // The Studio on a phone: who gets in, and by what address.
  { const { phones, addressesOf, PhoneError } = await import(path.join(root, "studio/phone.mjs")), { qr } = await import(path.join(root, "studio/qr.mjs")), v4 = (address, internal = false) => ({ family: "IPv4", address, internal }), v6 = (address) => ({ family: "IPv6", address, internal: false });
    is("only the Mac's own network and Tailscale are opened, not a VPN, a virtual machine or the open internet", addressesOf({ lo0: [v4("127.0.0.1", true)], en0: [v4("192.168.1.9"), v6("fe80::1")], en7: [v4("8.8.4.4")], bridge100: [v4("192.168.64.1")], utun3: [v4("10.0.5.4")], utun4: [v4("100.64.0.1")], utun5: [v4("100.90.1.2"), v6("fd7a:115c:a1e0::5")] }), [{ address: "192.168.1.9", tail: false }, { address: "100.90.1.2", tail: true }]);
    const print = (t) => crypto.createHash("sha256").update(qr(t).map((r) => r.map(Number).join("")).join("\n")).digest("hex").slice(0, 12); is("the QR codes are the ones a camera has read back", ["http://a.b:1", "http://my-mac.local:4600/pair#ABCD2345"].map(print), ["5175fbf7faad", "5f6964fc6960"]);
    const list = path.join(tmp, "phones.json"), p = phones({ file: list, port: 0, at: "127.0.0.1:0", handler: () => {} }), no = (fn) => { try { return fn() ?? "done"; } catch (e) { return e instanceof PhoneError ? e.status : String(e); } }, code = () => p.now().code?.value, key = (c) => c.split(";")[0];
    is("while it is off nobody gets in and no code is made", [p.now().on, no(() => p.newCode()), no(() => p.pair("ABCD2345")), p.knows("127.0.0.1:0")], [false, 400, 403, false]);
    p.turn(true); p.newCode(); const first = code(), cookie = p.pair(`${first.slice(0, 4).toLowerCase()} ${first.slice(4)}`, "", "Mozilla/5.0 (iPhone; x)"), mine = key(cookie);
    is("the code lets one phone in, which may not spend money", [p.who(mine)?.name, p.who(mine)?.paid, /HttpOnly; SameSite=Lax/.test(cookie), no(() => p.pair(first))], ["iPhone", false, true, 403]);
    is("its key is not written down, and another key opens nothing", [fs.readFileSync(list, "utf8").includes(mine.split("=")[1]), p.who("studio_phone=x"), p.who("")], [false, null, null]); is("the list is for you alone to read", fs.statSync(list).mode & 0o77, 0);
    p.newCode(); const right = code(), tries = [1, 2, 3, 4, 5].map(() => no(() => p.pair("WRONG234"))); is("five wrong codes, and the right one is worth nothing either", [tries, code(), no(() => p.pair(right))], [[403, 403, 403, 403, 403], undefined, 403]);
    const { id } = p.now().phones[0]; p.allow(id, true); is("you allow it to spend, and pairing it again keeps that and adds no second phone", [p.who(mine).paid, (() => { p.newCode(); const again = key(p.pair(code(), mine, "iPhone")); return [p.who(again).paid, p.who(mine), p.now().phones.length]; })()], [true, [true, null, 1]]);
    p.remove(id); is("a phone taken off the list is out", [p.now().phones.length, no(() => p.allow(id, true))], [0, 400]); p.newCode(); const last = key(p.pair(code(), "", "")); p.turn(false); is("and turned off, all of them are", [p.who(last), p.now().phones.length], [null, 1]); }
  const pack = (lines, tags = []) => checkWords({ titles: ["The Treaty No Arlander Signed", "b", "c"].map((text) => ({ text })), tags, thumbnails: ["A", "B", "C"].map((id, i) => ({ id, layout: "scene", lines: i ? ["Yes"] : lines })) }).map((p) => p.name);
  is("thumbnail words that repeat their title or read slowly are noticed; a long name is not", [pack(["15 days old"]), pack(["No treaty"]), pack(["'In perpetuity'"]), pack(["Afghanistan"], ["Afghanistan"])], [[], ["Thumbnail A"], ["Thumbnail A"], []]);
  { const { outlineOf, standAt, fitPins, drawMap } = await import(path.join(root, "tools/lib/thumbmap.mjs"));
    // A head and shoulders, 100 by 100: the lower left of the photo is torn off from row 90.
    const a = new Uint8Array(1e4); for (let y = 0; y < 100; y++) for (let x = y < 40 ? 40 : 10; x < (y < 40 ? 60 : 90); x++) if (y < 90 || x > 50) a[y * 100 + x] = 255;
    const o = outlineOf(a, 100, 100), l = standAt(o, "left"), r = standAt(o, "right");
    is("the torn edge of a cut-out ends below the frame, the head within it", [o.base, Math.round(l.at.top + (o.base / 100) * l.at.width), l.at.top], [89, 1080, 66]);
    is("beside a head there is more room for words than beside the shoulders, on either side", [l.free[0], l.free[10] > l.free[45] + 300, l.free.slice(4).join() === r.free.slice(4).join()], [1920, true, true]);
    const spots = [{ name: "a", lon: 10.1, lat: 5 }, { name: "b", lon: 10.4, lat: 5.3 }, { name: "c", lon: 10.2, lat: 5.6 }], within = (side, places, f = l.free) => { const v = fitPins(places, f, side, 4); return [v.apart, v.pins.every((p) => { const x = side === "left" ? p.x : 1920 - p.x; return x >= 74 && x + v.ring < Math.min(...f.slice(28)) && p.y - v.ring > 556 && p.y + v.ring <= 1068; })]; };
    is("the circles lie under the words, clear of the person and of each other", [within("left", spots), within("right", spots), within("left", spots.slice(0, 1))], [[true, true], [true, true], [true, true]]);
    is("two places on one spot are not circled apart", fitPins([spots[0], { ...spots[0], lon: 10.101 }], l.free, "left", 4).apart, false);
    // No tiles there: a square island from its coastline, with the place circled in its middle.
    const v = fitPins([{ lon: 10, lat: 5 }], l.free, "left", 4), f = path.join(tmp, "pins.png"), got = drawMap(v, f, { dir: tmp, rings: [[[9.8, 4.8], [10.2, 4.8], [10.2, 5.2], [9.8, 5.2]]] }), px = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 27 }), red = (x, y) => px[(y * 1920 + x) * 3];
    is("without elevation tiles the coastline is drawn, the place where it belongs", [got.relief, red(v.pins[0].x, v.pins[0].y) > 150, red(1900, 20) < 60], [0, true, true]); }
  is("circled places need a person beside a map, three at the most", [{ layout: "scene", ground: "x", pins: ["a"] }, { layout: "person", ground: "x", pins: ["a", "b", "c", "d"] }, { layout: "person", ground: "x", pins: ["a"] }].map((t) => checkWords({ titles: [1, 2, 3].map((i) => ({ text: `not ${i}` })), thumbnails: [{ id: "A", lines: ["Yes"], ...t }] }).filter((p) => p.name === "Thumbnail A").length), [1, 1, 0]);
  }
}

function gitClean() {
  let files; try { files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, stdio: ["ignore", "pipe", "ignore"] }).toString().split("\0").filter(Boolean); } catch { return "not a git folder, skipped"; }
  is("no media would be committed", files.filter((f) => /\.(mp4|mov|wav|mp3|m4a|jpe?g|png|webp|tiff?)$/i.test(f)), []);
  is("no key file would be committed", files.filter((f) => /(^|\/)\.env/.test(f) && !f.endsWith(".env.example")), []);
  const text = files.filter((f) => /\.(mjs|js|tsx?|py|json|md|txt|html|example)$/.test(f) && fs.existsSync(path.join(root, f)) && fs.statSync(path.join(root, f)).size < 1e6);
  is("no key is written in a file", text.filter((f) => /sk-ant-[\w-]{20}|xi-[\w]{24}|\bsk_[a-f0-9]{32}|AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE/.test(fs.readFileSync(path.join(root, f), "utf8"))), []);
}

async function script() {
  const out = await tool("script-agent/run.mjs", "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", project, "--mix", MIX);
  const lines = J(P("lines.json")), text = Object.fromEntries(lines.map((l) => [l.id, l.text])), scenes = J(P("scenes.json")).scenes, by = Object.fromEntries(scenes.map((s) => [s.id, s]));
  is("a line wrong twice takes the fact-checker's words", text["C1-L2"], HAY);
  is("a lost hedge goes back to the checked wording", text["C2-L4"], "According to his critics, the envoy acted without formal consent.");
  is("both are listed to read before recording", fs.readFileSync(P("script.md"), "utf8").match(/which the fact-checker rewrote: (.*)/)?.[1], "C1-L2, C2-L4");
  is("a line whose page was cut off is kept, and said to be unconfirmed", [/Not confirmed at their source.*\n((?:  - .*\n)+)/.exec(fs.readFileSync(P("script.md"), "utf8"))?.[1], "C2-L3" in text], ["  - C2-L3: The page stopped before the passage\n", true]);
  is("the writer never sees a fact only a blog makes", requests("claude").filter((r) => r.blog).map((r) => r.stage).filter((s) => s !== "facts"), []);
  is("gap research gets its own fact numbers", [J(P("facts.json")).facts.at(-1).id, J(P("facts.json")).facts.at(-1).source_ids], ["F8", ["S3"]]);
  is("a map line that rests on no fact is dropped", [by["C1-S3"].map.lines.length, by["C1-S3"].map.fills.length], [0, 1]);
  is("moments that make no story of their own are left out, and a scene that asks for one stays an ordinary map", [J(P("outline.json")).moments, by["C2-S7"].map.moment, by["C2-S7"].map.label], [[], null, "THE CANAL"]);
  is("a scene starting on words not spoken is moved", by["C1-S4"].starts_at, "So who had given");
  is("no film is planned with a pinboard", [by["C1-S4"].visual, "shots" in J(P("board.json"))], ["title_card", false]);
  is("a 1900 warship is not staged in 1780", [by["C2-S4"].visual, by["C1-S1"].visual, by["C1-S1"].scene3d?.set], ["timeline", "scene3d", "study"]);
  is("a wrong number on a card is corrected", by["C2-S3"].on_screen_text, ["10 miles wide", "The Canal Zone"]);
  const screen = J(P("onscreen.json")), read = Object.values(screen.checked).flatMap((x) => x.items);
  is("what was corrected is read again, and passes", [screen.fixes.length, read.filter((i) => i.verdict !== "supported").length, read.some((i) => i.text === "10 miles wide")], [1, 0, true]);
  is("the checker cannot cite a fact that is not there", read.flatMap((i) => i.fact_ids).filter((f) => f === "F99"), []);
  const { checkScript } = await import(path.join(root, "tools/lib/checks.mjs")), shows = checkScript(project).filter((c) => /on screen/.test(c.name) && c.level !== "ok");
  is("a year on a card that no fact holds is pointed out", shows.map((c) => [c.step, /1913/.test(c.detail)]), [["C2-S4", true]]);
  // You can say a note is mistaken; that holds for those words only.
  const { sayRight, takeBackRight, rightNow } = await import(path.join(root, "tools/lib/edit.mjs")), spot = shows[0], left = () => checkScript(project).filter((c) => c.path).length, no = (fn) => { try { fn(); return false; } catch (e) { return e.name !== "TypeError"; } };
  is("a note needs a reason to be called mistaken", [no(() => sayRight(project, "C2-S4", { path: spot.path, why: " " })), no(() => sayRight(project, "C2-S4", { path: "quote", why: "Because" })), left()], [true, true, 1]);
  sayRight(project, "C2-S4", { path: spot.path, why: "It is in the treaty" }); is("then the note goes, and the reason is kept", [left(), rightNow(project)["C2-S4"]?.[0].why], [0, "It is in the treaty"]);
  const asWas = fs.readFileSync(P("scenes.json"), "utf8"), other = JSON.parse(asWas), card = other.scenes.find((s) => s.id === "C2-S4"); card.on_screen_text = card.on_screen_text.map((t) => t.replace("1913", "1914 or 1931")); W(P("scenes.json"), other);
  is("other words are checked afresh", left() > 0); fs.writeFileSync(P("scenes.json"), asWas);
  takeBackRight(project, "C2-S4", spot.path); is("it can be taken back", [left(), fs.existsSync(P("onscreen-right.json"))], [1, false]);
  // The same for a spoken line: a number worked out from its facts, or a quotation they do not hold.
  const { sayLineRight, takeBackLineRight, readLine } = await import(path.join(root, "tools/lib/edit.mjs")), { loadRight } = await import(path.join(root, "tools/lib/onscreen.mjs")), linesWere = fs.readFileSync(P("lines.json"), "utf8"), factsWere = fs.readFileSync(P("facts.json"), "utf8");
  const L = JSON.parse(linesWere).find((l) => l.fact_ids?.length), put = (add) => W(P("lines.json"), JSON.parse(linesWere).map((l) => (l.id === L.id ? { ...l, text: `${L.text} ${add}` } : l))), look = () => { const { notes, right } = readLine(J(P("lines.json")).find((l) => l.id === L.id), J(P("facts.json")).facts, [], loadRight(project, "script")); return [notes.filter((n) => n.path).map((n) => n.path), right.map((r) => `${r.item}: ${r.why}`)]; };
  put("That was 77 days. ‘A zebra crossed the road’ he said."); const both = ["numbers", "quote:A zebra crossed the road"]; is("a worked-out number and a strange quotation are pointed out", look(), [both, []]);
  is("a line's note needs a reason, a real note and a real line", [no(() => sayLineRight(project, L.id, { path: "numbers", why: " " })), no(() => sayLineRight(project, L.id, { path: "nowhere", why: "Because" })), no(() => sayLineRight(project, L.id, { why: "Because" })), no(() => sayLineRight(project, "C9-L9", { path: "numbers", why: "Because" })), look()[0].length], [true, true, true, true, 2]);
  sayLineRight(project, L.id, { path: "numbers", why: "Counted" }); is("saying one is right leaves the other", look(), [[both[1]], ["77: Counted"]]); is("it cannot be said twice", no(() => sayLineRight(project, L.id, { path: "numbers", why: "Counted" })));
  put("That was 78 days."); is("other words in a line are checked afresh", look(), [["numbers"], []]);
  put("That was 77 days. ‘A zebra crossed the road’ he said."); const F = JSON.parse(factsWere); F.facts.find((f) => f.id === L.fact_ids[0]).claim += " Corrected."; W(P("facts.json"), F); is("and so is a line whose fact changed", look()[0], both); fs.writeFileSync(P("facts.json"), factsWere);
  takeBackLineRight(project, L.id, "numbers"); is("a line's answer can be taken back, once", [look(), fs.existsSync(P("script-right.json")), no(() => takeBackLineRight(project, L.id, "numbers"))], [[both, []], false, true]); fs.writeFileSync(P("lines.json"), linesWere);
  is("cards get their backdrops", [by["C2-S3"].backdrop, by["C2-S8"].backdrop], ["C1-S2", "C2-S2"]);
  is("a photo keeps one line, and says who it is", [by["C1-S2"].on_screen_text, by["C2-S2"].on_screen_text], [["John Hay"], ["Article II"]]);
  is("what is quoted or counted asks for its real page first", J(P("scenes.json")).scenes.filter((s) => s.page_first).map((s) => s.id), ["C2-S2", "C2-S3", "C2-S8"]);
  is("where the archives have no film, the photo stays and none is planned", [by["C2-S6"].visual, by["C2-S6"].footage_query, J(P("archive-film.json")).films], ["archive_photo", undefined, []]);
  const aim = J(P("target.json")), { ideasOf, answerIdea } = await import(path.join(root, "tools/lib/target.mjs"));
  is("changes that would hurt the film are refused", [aim.changes.length, aim.dropped.map((d) => d.scene_id)], [0, ["C9-S9", "C2-S2", "C1-S2"]]);
  is("what still misses the target is said", aim.left.length > 0 && aim.left.every((l) => "why" in l), true);
  const idea = ideasOf(project), key = idea[0]?.key; is("a 3D idea belongs to a real shot and rests on real facts", idea.map((i) => [i.title, i.shot, i.fact_ids, i.state]), [["A lock filling with water", "C2-S6", ["F6"], "open"]]);
  answerIdea(project, key, "wanted"); W(P("target.json"), { ...aim, ideas: [] }); is("one you want outlives the plan it came from", ideasOf(project).map((i) => [i.title, i.state]), [["A lock filling with water", "wanted"]]);
  is("and is on the list of what to build", (await tool("render3d/wanted.mjs")).includes("A lock filling with water"));
  W(P("target.json"), aim); answerIdea(project, key, "no"); is("one you do not want stays away", ideasOf(project)[0].state, "no"); answerIdea(project, key, "open"); is("and an answer can be taken back", [fs.existsSync(P("ideas3d.json")), ideasOf(project)[0].state], [false, "open"]);
  const up = J(P("upload.json"));
  is("the package has a search phrase", [up.search.phrase, J(P("upload.json")).titles.length], ["canal treaty", 3]);
  is("a thumbnail of a person needs a photo of one", up.thumbnails[0].layout, "scene");
  is("nothing is circled where the map does not show it", up.thumbnails.map((t) => t.pins), [[], [], []]);
  is("an extra chapter needs a real line", up.extra_chapters.map((x) => x.line_id), ["C2-L3", "C2-L6"]);
  const asked = requests("claude"), events = fs.readFileSync(P("runs", "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const spent = events.filter((e) => e.type === "cost").reduce((n, e) => n + e.cost_usd, 0);
  is("every request is in the spending log", [events.filter((e) => e.type === "cost").length, Math.round(spent * 1000)], [asked.length, asked.length * 24]); // 1,000 tokens in and out: $0.024
  { const { agentOf } = await import(path.join(root, "tools/lib/agent.mjs")), a = agentOf(project); is("every step of the agent can be seen afterwards", a.steps.filter((s) => s.state !== "done").map((s) => s.id), []);
    is("and every line's journey ends on the words of the film", a.lines.map((l) => [l.id, l.events.findLast((e) => e.kind === "text")?.text]), J(P("lines.json")).map((l) => [l.id, l.text])); }
  is("the paused research was finished", fs.readFileSync(P("research.md"), "utf8").trim().endsWith("none"));

  // Rebuilding the outputs must cost nothing, and a scene changed by hand must stay changed.
  const edited = J(P("scenes.json")); edited.scenes[0].description = "changed by hand"; W(P("scenes.json"), edited);
  await tool("script-agent/run.mjs", "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", project, "--from", "report");
  is("a rebuild asks the model nothing", requests("claude").length, asked.length);
  is("a wrong chapter title is corrected everywhere, and stays so", [J(P("outline.json")).chapters[1].title, J(P("chapters.json"))[1].title, J(P("lines.json")).at(-1).chapter_title, J(P("onscreen.json")).checked["C2-CARD"].mark], Array(4).fill("Ten Miles Wide"));
  is("a rebuild keeps a scene changed by hand, and nothing else differs", J(P("scenes.json")).scenes, edited.scenes);
  W(P("scenes.json"), { scenes }); await tool("overrides.mjs"); is("a change taken back is forgotten", fs.existsSync(P("overrides.json")), false);
  return `${asked.length} requests answered by the stand-in`;
}

// What is known about each line as it reads now: a verdict is for the words it was given for, and a source counts only if it was opened.
async function linesChecked() {
  const { openLines, standing, toCheck } = await import(path.join(root, "tools/lib/checked.mjs")), { editLine, undo, history } = await import(path.join(root, "tools/lib/edit.mjs")), { checkScript } = await import(path.join(root, "tools/lib/checks.mjs"));
  const open = () => Object.fromEntries(Object.entries(openLines(project)).map(([k, l]) => [k, l.map((x) => x.id)])), one = (id) => { const s = standing(project)[id]; return [s.state, s.why, s.source]; }, lines = (...a) => tool("script-agent/lines.mjs", "--project", project, ...a), asked = () => requests("claude").filter((r) => r.stage === "lines").length;
  is("the checker's own rewrite counts as unchecked, and a page it could not read is not taken for read", open(), { bad: [], unchecked: ["C1-L2"], source: ["C1-L1", "C1-L3", "C2-L3"] });
  const warns = () => checkScript(project).filter((c) => /^Every line (was|passed)/.test(c.name) && c.level !== "ok").map((c) => [c.level, c.name]); is("the checks say so", warns(), [["warn", "Every line was fact-checked as it reads now"], ["warn", "Every line was held against its source"]]);
  is("nothing is recorded before that", await refused(() => tool("voice/run.mjs", "--voice", "test"), /Not recorded yet\. 1 line nobody .*: C1-L2\. 3 lines passed without/), true);
  is("the price is said first, and costs nothing", [/^4 lines to hold against 1 sources \(C1-L1, C1-L2, C1-L3, C2-L3\): about \$/.test(await lines("--estimate")), asked()], [true, 0]);

  // Your own words: unchecked, kept by a rebuild, and never put down as supported.
  const was = J(P("lines.json")), verdict = () => J(P("chapters", "C2", "polish-check.json")).lines.find((v) => v.line_id === "C2-L4"), before = verdict();
  editLine(project, "C2-L4", { text: "Critics said that he acted without formal consent." });
  is("words you changed are not called supported", [verdict().verdict, verdict().was, one("C2-L4"), toCheck(project).map((x) => x.id)], ["by_hand", { ...before, text: "The envoy acted without formal consent.", fact_ids: ["F5"] }, ["unchecked", "hand", false], ["C1-L2", "C2-L4", "C1-L1", "C1-L3", "C2-L3"]]);
  await tool("script-agent/run.mjs", "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", project, "--from", "report"); is("a rebuild keeps them", [J(P("lines.json")).find((l) => l.id === "C2-L4").text, one("C2-L4")[1]], ["Critics said that he acted without formal consent.", "hand"]);
  undo(project, history(project).at(-1).n); is("undone, the line has its own verdict again", [J(P("lines.json")).find((l) => l.id === "C2-L4").text, one("C2-L4")], [was.find((l) => l.id === "C2-L4").text, ["ok", "", true]]);

  // Checking them. C2-L6 passed, and is asked about by name: the stand-in finds something this time.
  await lines(); is("they are checked in one request a chapter, and are settled", [asked(), open()], [2, { bad: [], unchecked: [], source: [] }]);
  is("then nothing is asked again", [/Every line was fact-checked/.test(await lines("--estimate")), warns()], [true, []]);
  await lines("--only", "C2-L6"); const c = standing(project)["C2-L6"]; is("a line can be asked about by name, and its words are not changed", [c.state, c.verdict, c.fix, J(P("lines.json")).find((l) => l.id === "C2-L6").text], ["bad", "overstated", "At the end of 1999, the canal itself passed to Panama.", was.find((l) => l.id === "C2-L6").text]);
  is("a wrong line is not recorded", await refused(() => tool("voice/run.mjs", "--voice", "test"), /1 line the fact-checker calls wrong: C2-L6/), true);
  is("a line you answer for needs a reason, and has to be waiting for one", [await refused(() => lines("--right", "C2-L6"), /how you know/), await refused(() => lines("--right", "C2-L5", "--why", "Because"), /not waiting/)], [true, true]);
  await lines("--right", "C2-L6", "--why", "The handover record says so"); is("then it may be", open().bad, []);
  editLine(project, "C2-L6", { text: "At the end of 1999, the whole canal passed to Panama." }); is("your answer was for those words only", open().unchecked, ["C2-L6"]);
  undo(project, history(project).at(-1).n); is("and stands again with them", open(), { bad: [], unchecked: [], source: [] });

  const { heldToPages, openedIn } = await import(path.join(root, "tools/script-agent/fact-check.mjs")), use = (id, url) => ({ type: "server_tool_use", id, name: "web_fetch", input: { url } }), cite = (line_id, url) => ({ line_id, cited: [{ sources: [{ url }] }] }), says = (line_id) => ({ line_id, verdict: "supported", issue: "", fix: "", verified_at_source: true });
  const got = openedIn([use("a", "https://www.a.org/x/"), use("b", "https://b.org/y"), { type: "web_fetch_tool_result", tool_use_id: "b", content: { type: "web_fetch_tool_result_error", error_code: "unavailable" } }]); is("a page that did not open does not count as opened", got, ["https://www.a.org/x/"]);
  is("nor does the checker's word for it", heldToPages({ lines: ["1", "2", "3"].map(says) }, [cite("1", "http://a.org/x"), cite("2", "https://b.org/y"), cite("3", "https://c.org/")], got).lines.map((v) => v.verified_at_source), [true, false, false]);

  const { keepPages, onPages, pageAt, pagesIn, quoteNotes, quotesOf } = await import(path.join(root, "tools/lib/pages.mjs"));
  // The checker loses a page it opened. As a PDF nothing can be said about it; as text, a program finds the quotation itself.
  await lines("--only", "C2-L5"); is("a page nobody could read leaves the line on the list", [one("C2-L5"), open().source], [["ok", "", false], ["C2-L5"]]);
  env.SELFTEST_PAGES = "1"; try { await lines("--only", "C2-L5"); } finally { delete env.SELFTEST_PAGES; } is("a page that came back settles it, whatever the checker lost", [one("C2-L5"), open().source], [["ok", "", true], []]);
  is("the film keeps the page, and says its quotation is on it", [fs.readdirSync(P("runs", "pages")).length, (() => { const q = quotesOf(project, J(P("facts.json"))), mine = J(P("lines.json")).find((l) => l.id === "C2-L5").fact_ids; return mine.map((id) => q[id].state); })()], [1, ["there"]]);
  is("facts whose words are not on that page are named in one note", checkScript(project).filter((c) => c.name === "Every quotation is on its page").map((c) => [c.level, /not on the page/.test(c.detail)]), [["warn", true]]); fs.rmSync(P("runs", "pages"), { recursive: true });
  is("a film without pages says nothing about them", checkScript(project).filter((c) => c.name === "Every quotation is on its page"), []);

  // The pages that were opened are kept, and a program looks for the quotations on them.
  const back = (id, content) => ({ type: "web_fetch_tool_result", tool_use_id: id, content }), doc = (data) => ({ type: "web_fetch_result", url: "", content: { type: "document", title: "T", source: { type: "text", media_type: "text/plain", data } } });
  const page = "ARTICLE 1.\nThe two Govern-\nments agree that Arland shall pay 1,200 crowns [each year](https://x.org/a) for ever.\n\nDone at Bex, the fifth day of May, 1890. Señora Ruiz signed.";
  is("a quotation is found on its page, whatever its marks, breaks and links", ["The two Governments agree that Arland shall pay 1,200 crowns each year", "“shall pay 1,200 crowns … Done at Bex, the fifth day of May”", 'Article 1 says "Arland shall pay 1,200 crowns [a year] each year for ever" (S1). "Senora Ruiz signed" (S1).'].map((x) => onPages(x, [page]).found), [true, true, true]);
  is("one changed word, number or date is not", ["Arland shall pay 1,300 crowns each year", "Arland may pay 1,200 crowns each year", "the sixth day of May, 1890"].map((x) => onPages(x, [page]).found), [false, false, false]);
  is("a list of phrases is found one by one, and each has to be there", ["Done at Bex, the fifth day of May; Señora Ruiz; for ever", "Done at Bex, the fifth day of May; Señor Ruiz", "Señora Ruiz; for ever; at Bex"].map((x) => onPages(x, [page]).found), [true, false, false]);
  is("quotations set side by side are looked for one by one, and the one that is missing is named", ["Done at Bex, the fifth day of May / Arland shall pay 1,200 crowns", "Done at Bex, the fifth day of May / Arland shall pay 9 crowns"].map((x) => { const r = onPages(x, [page]); return [r.found, r.missing]; }), [[true, []], [false, ["Arland shall pay 9 crowns"]]]);
  is("what is missing is named, and two words prove nothing", [onPages('"Done at Bex, the fifth day of May" and "in the presence of the king"', [page]).missing, onPages("Ruiz signed", [page]).found], [["in the presence of the king"], null]);
  const got2 = pagesIn([use("a", "https://a.org/1"), back("a", doc(page)), use("b", "https://b.org/shut"), back("b", { type: "web_fetch_tool_result_error", error_code: "url_not_allowed" }), use("c", "https://c.org/long"), back("c", doc("word ".repeat(100))), use("d", "https://d.org/pdf"), back("d", { type: "web_fetch_result", content: { type: "document", source: { type: "base64", media_type: "application/pdf", data: "JVBE" } } })], 100), kept = path.join(tmp, "pages");
  is("a page that did not open, was cut or is a PDF is known for it", got2.map((p) => [!!p.text, p.cut, p.error]), [[true, false, ""], [false, false, "url_not_allowed"], [true, true, ""], [false, false, ""]].map((x, i) => (i ? x : [true, page.length >= 250, ""])));
  keepPages(kept, got2.map((p) => ({ ...p, cut: p.url.includes("long") }))); keepPages(kept, [{ url: "http://www.a.org/1/", title: "", text: "", cut: false, error: "unavailable" }]); is("a page once read is not lost when it does not open again", [pageAt(kept, "https://a.org/1").text === page, pageAt(kept, "https://b.org/shut").error, pageAt(kept, "https://d.org/pdf")], [true, "url_not_allowed", null]);
  const paper = { sources: [["S1", "https://a.org/1"], ["S2", "https://b.org/shut"], ["S3", "https://c.org/long"], ["S4", "https://d.org/pdf"]].map(([id, url]) => ({ id, url, title: id, kind: "government" })), facts: [["F1", "Arland shall pay 1,200 crowns", ["S1"]], ["F2", "Arland shall pay 9 crowns", ["S1"]], ["F3", "The king was seen that night", ["S2"]], ["F4", "The king was seen that night", ["S3"]], ["F5", "The king was seen that night", ["S1", "S4"]], ["F6", "agree that Arland shall pay 1,200 crowns each year for ever", ["S2"]]].map(([id, evidence, source_ids]) => ({ id, claim: "", evidence, source_ids })) };
  const state = quotesOf(kept, paper); is("each fact says what is known of its quotation", Object.values(state).map((x) => x.state), ["there", "not", "shut", "unread", "unread", "there"]); is("the same words in another source of the sheet will do, and it is named", state.F6.at, "S1");
  is("what is wrong is told for the facts in use, and nothing for a film without pages", [quoteNotes(kept, paper, new Set(["F1", "F2", "F3"])).map((n) => n.fact), quoteNotes(path.join(tmp, "nowhere"), paper, new Set(["F2"]))], [["F2", "F3"], []]);

  // A line whose page came back is held against it, also when the checker lost the text on the way.
  const fact = (id, evidence, url, more = {}) => ({ id, evidence, sources: [{ id: "S1", url }], ...more }), line_ = (line_id, ...cited) => ({ line_id, cited }), v = (line_id, more = {}) => ({ line_id, verdict: "supported", issue: "I could not read it", fix: "", verified_at_source: false, read_at: "", also_rests_on: [], ...more }), held = (l, p, pages = [got2[0]]) => { const x = heldToPages({ lines: [p] }, [l], ["https://a.org/1", "https://e.org/copy"], pages).lines[0]; return [x.verified_at_source, x.found_by ?? "", x.read_at]; };
  is("its quotation is on the page: that settles it", held(line_("1", fact("F1", "Arland shall pay 1,200 crowns", "https://a.org/1")), v("1")), [true, "program", ""]);
  is("not when one of its facts is not there, or it needs one more", [held(line_("1", fact("F1", "Arland shall pay 1,200 crowns", "https://a.org/1"), fact("F2", "Arland shall pay 9 crowns", "https://a.org/1")), v("1")), held(line_("1", fact("F1", "Arland shall pay 1,200 crowns", "https://a.org/1")), v("1", { also_rests_on: ["F7"] })), held(line_("1", fact("F1", "Arland shall pay 1,200 crowns", "https://a.org/1")), v("1", { verdict: "wrong" }))].map((x) => x[0]), [false, false, false]);
  is("a line proved at another address says where, if that was opened", [held(line_("1", fact("F3", "x", "https://b.org/shut")), v("1", { verified_at_source: true, read_at: "https://e.org/copy" })), held(line_("1", fact("F3", "x", "https://b.org/shut")), v("1", { verified_at_source: true, read_at: "https://never.org/" }))], [[true, "", "https://e.org/copy"], [false, "", ""]]);

  // What the checker is told beside the lines.
  const { aroundOf, evidenceOf, pageRule: rule } = await import(path.join(root, "tools/script-agent/fact-check.mjs")), script = ["L1", "L2", "L3"].map((id) => ({ id, text: `Words of ${id}` })), near = aroundOf([line_("L2", fact("F1", "x", "https://a.org/1"))], { script, sheet: { facts: [{ id: "F1", claim: "Mine", source_ids: ["S1"] }, { id: "F2", claim: "Next to it", source_ids: ["S1"] }, { id: "F3", claim: "Elsewhere", source_ids: ["S9"] }] } });
  is("it hears the film up to its lines, and sees the other facts of their sources", [/L1: Words/.test(near), /L3/.test(near), /F2: Next to it/.test(near), /F1:|F3:/.test(near), aroundOf([line_("L2")])], [true, false, true, false, ""]);
  is("it knows which quotations a program found", evidenceOf(["F1", "F2", "F3"], Object.fromEntries(paper.facts.map((f) => [f.id, f])), {}, state).map((f) => f.quote_on_page), [true, false, undefined]);
  is("a page whose text was lost may be opened again", /second time only if its text was lost/.test(rule("hand", 5, [])));

  // A fact the checker names is added without losing the check.
  const { holds, lineMark, sayAlso } = await import(path.join(root, "tools/lib/checked.mjs")), sheet3 = [{ id: "F1", claim: "a" }, { id: "F2", claim: "b" }, { id: "F3", claim: "c" }], l1 = { text: "It is so.", fact_ids: ["F1"] }, chk = { mark: lineMark(l1, sheet3), also: ["F2"] };
  is("adding the fact it named keeps the check, another fact does not", [holds(chk, l1, sheet3), holds(chk, { ...l1, fact_ids: ["F1", "F2"] }, sheet3), holds(chk, { ...l1, fact_ids: ["F1", "F3"] }, sheet3), holds(undefined, l1, sheet3)], [true, true, false, false]);
  is("and until then the line says so", [/also rests on F2/.test(sayAlso({ also: ["F2"] }).text), sayAlso({ also: [] }), sayAlso(null)], [true, null, null]);

  // What keeps people looking, seen in the plan (viewing.mjs).
  const { cardTimes, closerLook, firstShotNotes, litOf, quietIn, quietNotes, readingNotes, readingRuns } = await import(path.join(root, "tools/lib/viewing.mjs")), KIND = { d: "document", c: "data_card", m: "map", p: "archive_photo", x: "chapter_card" }, shots = (s, seconds = 5) => [...s].map((c, i) => ({ id: `${i}`, visual: KIND[c], seconds }));
  is("three things to read in a row are pointed out, two are not, and a chapter card does not end the row", ["ddmdc", "mdcd", "dcxdmddd"].map((s) => readingRuns(shots(s)).map((r) => r.length)), [[], [3], [3, 3]]);
  is("a film that is mostly things to read says so, unless its own mix asks for that", [readingNotes(shots("dmdpdc")).map((n) => n.id), readingNotes(shots("dmdpdp"), { documents: 45, data: 5, quotes: 0 }), readingNotes(shots("dmpmp"))], [[null], [], []]);
  const opens = (list, more) => firstShotNotes(list, more).map((n) => n.text.split(" ").slice(0, 5).join(" ")), named = { id: "A", visual: "archive_photo", seconds: 5, text: ["North Rock, 1911"] }, rock = { id: "B", visual: "map", seconds: 5, map: { places: [{ name: "North Rock" }] } };
  is("a bright first picture that names the place is fine", opens([named, rock], { lit: 60 }), []);
  is("a card, a long stay, a black room and no place are each said", [opens([{ ...rock, visual: "data_card" }, rock]), opens([{ ...named, seconds: 11 }, rock]), opens([named, rock], { lit: 2 }), opens([{ ...named, text: ["A man"] }, rock])], [["The film opens on a", "Nothing says where we are"], ["The first picture stays up"], ["The first picture is nearly"], ["Nothing says where we are"]]);
  is("a map within three seconds says where we are, and a chapter card in front is pointed out", [opens([{ ...named, text: [], seconds: 2 }, rock]), opens([{ id: "X", visual: "chapter_card", seconds: 3 }, named, rock])], [[], ["The film opens on a"]]);
  const grey = (name, c) => { const f = P(`${name}.png`); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=0x101010:s=640x360,drawbox=w=160:h=360:c=${c}:t=fill`, "-frames:v", "1", f]); const n = Math.round(litOf(f)); fs.rmSync(f); return n; };
  is("how much of a picture is lit is measured", [grey("lit", "white"), grey("dark", "0x202020")], [25, 0]);
  const still = (visual, seconds, more = {}) => ({ id: "S", visual, frames: seconds * 30, text: [], images: [], ...more }), quiet_ = (c) => { const q = quietIn(c, 30); return q && +q.seconds.toFixed(1); };
  is("nothing new is counted from the last thing that came in; film and 3D move by themselves", [quiet_(still("data_card", 12, { text: ["9", "a"] })), quiet_(still("data_card", 12, { text: ["9", "a"], textAt: [null, 6] })), quiet_(still("document", 12, { images: [{ size: [9, 9] }], highlights: [[0, 0, 1, 1, 7]] })), quiet_(still("scene3d", 12))], [11.4, 6, 7, null]);
  is("and only a long wait is pointed out", [still("archive_photo", 8), still("archive_photo", 12), still("archive_photo", 12, { closer: { at: 6, zoom: 1.3 } })].map((c) => quietNotes([c], 30).length), [0, 1, 0]);
  is("a long photo is seen again closer, from a caption near its middle, if it is short enough of neither time nor pixels", [closerLook({ seconds: 12, size: [1600, 1200], cues: [1, 5, 9] }), closerLook({ seconds: 6, size: [1600, 1200], cues: [3] }), closerLook({ seconds: 12, size: [500, 400], cues: [6] })], [{ at: 5, zoom: 1.32 }, null, null]);
  const saidAt = (o) => (w) => o[w] ?? null;
  is("a card's lines come in as they are said, in order, and stay long enough to read", [cardTimes(["US: 3", "Britain: four"], 12, saidAt({ "Britain:": 7 })), cardTimes(["9", "Later words", "Early words"], 12, saidAt({ Later: 6, Early: 2 })), cardTimes(["9", "Later words"], 8, saidAt({ Later: 7.5 })), cardTimes(["9", "Unsaid thing"], 12, saidAt({}))], [{ textAt: [null, 6.85] }, { textAt: [null, 5.85, 6.15] }, { textAt: [null, 6.5] }, {}]);

  // What can be seen without understanding it.
  const { doubts } = await import(path.join(root, "tools/lib/claims.mjs")), F = [{ id: "F1", claim: "Ana Ruiz signed for Arland on 5 May 1890", evidence: "signed this fifth day of May by Ana Ruiz", when: "1890-05-05", note: "Another copy says 12 pages", confidence: "high" }, { id: "F2", claim: "Arland paid", evidence: "it is said that Arland paid", when: "1890", note: "", confidence: "low", disputed: true }];
  const finds = (text, ...fact_ids) => doubts({ text, fact_ids }, F).map((d) => d.path);
  is("a wrong month, day, name, quotation or number is pointed out", [["It was signed on 5 June 1890.", "F1"], ["It was signed on 6 May 1890.", "F1"], ["It was signed by Otto Berg.", "F1"], ['Ana Ruiz called it "a great day".', "F1"], ["It had 12 pages.", "F1"], ["It had 13 pages.", "F1"]].map((x) => finds(...x)), [["dates"], ["numbers", "dates"], ["names"], ["quote:a great day"], ["note"], ["numbers"]]);
  is("and a disputed fact told as settled", [finds("Arland paid.", "F2"), finds("One paper said Arland paid.", "F2"), finds("Witnesses say Arland paid.", "F2")], [["hedge"], [], []]);
  is("a right line is left alone", [finds("On 5 May 1890, Ana Ruiz signed for the people of Arland.", "F1"), finds('On May 5, Ruiz "signed" it.', "F1"), finds("In May, the Arlanders signed.", "F1")], [[], [], []]);

  // Everything the checker read on screen is said when it is wrong: a chapter's title and words that carry no number too.
  const { checkScreen, markFor, cardsOf } = await import(path.join(root, "tools/lib/onscreen.mjs")), chapters = [{ id: "C1", title: "The King Signs" }], sc = { id: "C1-S1", line_id: "C1-L1", visual: "title_card", on_screen_text: ["The King Signs"], fact_ids: [] }, ln = { id: "C1-L1", text: "Ana Ruiz signed.", fact_ids: ["F1"] };
  const { shown } = await import(path.join(root, "tools/lib/onscreen.mjs")), bad = (x, line) => ({ mark: markFor(x, line), items: shown(x).map((i) => ({ path: i.path, text: i.text, verdict: "wrong", issue: "No king signed", fix: "Ruiz Signs" })) }), card = cardsOf(chapters)[0], saved = { checked: { "C1-CARD": bad(card), "C1-S1": bad(sc, ln) } };
  const told = (ch, right = []) => checkScreen([sc], [ln], F, saved, right, ch).notes.map((n) => n.id); is("a wrong title is shown, on a chapter card and on a shot", told(chapters), ["C1-CARD", "C1-S1"]);
  { const pg = (visual, text) => ({ id: "C1-S2", line_id: "C1-L1", visual, on_screen_text: [text], fact_ids: ["P1"] }), pf = [{ id: "P1", claim: "Ana Ruiz signed", evidence: "", when: "", note: "", source_ids: ["PS"] }], ps = [{ id: "PS", title: "Ruiz signs", publisher: "The Port Gazette", url: "https://example.org/1987/05/19/ruiz" }], odd = (...a) => checkScreen([pg(...a)], [{ ...ln, fact_ids: [] }], pf, undefined, [], [], ps).notes.length;
    is("a page may say its own date, not another, and a card may not", [odd("document", "The Port Gazette, 19 May 1987"), odd("document", "The Port Gazette, 21 May 1987"), odd("data_card", "19 May 1987")], [0, 1, 1]); }
  is("a title that has changed since is not", told([{ id: "C1", title: "Ruiz Signs" }]), ["C1-S1"]);
  return `${asked()} requests answered by the stand-in`;
}

// A second copy of the film: the spending limit, going on after it, and your own changes under a new plan.
// Every request is kept with its answer, and can be rebuilt without sending one.
async function asked() {
  const { requestsOf, requestOf } = await import(path.join(root, "tools/lib/requests.mjs")), all = () => requestsOf(project), { sent } = all(), whole = (r) => requestOf(project, r.run, r.id), outline = sent.find((r) => r.stage === "outline"), o = whole(outline), research = whole(sent.find((r) => r.stage === "research"));
  is("every request to Claude is kept", sent.length >= requests("claude").filter((r) => r.stage !== "check-convert").length && ["research", "facts", "outline", "draft", "check", "polish", "scenes", "continuity", "board", "target", "onscreen", "package"].filter((s) => !sent.some((r) => r.step === s)).length === 0);
  is("with its words, its answer, its cost and where it is written", [o.system.length > 20, o.question[0].text.length > 200, o.answer.length > 20, outline.usd > 0, /^tools\/script-agent\/run\.mjs:\d+$/.test(outline.from), outline.sent], [true, true, true, true, true, true]);
  is("an answer that came in two parts is kept whole", research.answer.length > 100 && research.tools.some((t) => /web_search/.test(t)));
  is("nothing outside the folder can be asked for", [requestOf(project, "..", "001-outline"), requestOf(project, outline.run, "../../../run")], [null, null]);
  const files = () => fs.readdirSync(project, { recursive: true }).filter((f) => !/^(runs|assets|audio|cache|voice)|requests\.jsonl|\.mp4$|\.tmp$/.test(f)).sort().map((f) => [f, fs.statSync(P(f)).isFile() ? fs.statSync(P(f)).size : 0]), was = files().filter(([f]) => /^(chapters|story|[a-z.]+\.json$)/.test(f)), log = requests("claude").length;
  const told = await tool("script-agent/requests.mjs", "--project", project), { now } = all();
  is("the requests of today are rebuilt", ["research", "facts", "outline", "draft", "check", "polish", "story", "scenes", "continuity", "board", "target", "onscreen", "package"].filter((s) => !now.some((r) => r.step === s)), []);
  is("none of them is sent, and none has an answer", [requests("claude").length - log, now.some((r) => r.sent || whole(r).answer), /nothing sent/.test(told)], [0, false, true]);
  is("and the film is left as it was", files().filter(([f]) => /^(chapters|story|[a-z.]+\.json$)/.test(f)), was);
  return `${sent.length} kept, ${now.length} rebuilt`;
}

// The eval of the fact-checker: scored on what it catches and on what it flags for nothing.
async function evals() {
  const { judge, score, compare, range, loadSet } = await import(path.join(root, "tools/lib/evals.mjs")), lines = Object.fromEntries(J(P("lines.json")).map((l) => [l.id, l])), { facts, sources } = J(P("facts.json")), home = path.join(tmp, "evals"), file = path.join(home, "fact-check", "small.json");
  const c = (b, line, expect, more = {}) => ({ id: `${b}/${line}`, line, expect, text: lines[line].text, fact_ids: lines[line].fact_ids, ...more }), wrong = (kind, text, still) => ({ kind, text, wrong: "It is not so", still, from: "planted" });
  const set = { about: "A small one.", film: "test", facts, sources, batches: [{ id: "A", moment: "draft", chapter: "C1", cases: [c("A", "C1-L1", "clean"), c("A", "C1-L2", "flag", wrong("person", "One of them, John Hay, was the American President.", "President")), c("A", "C1-L3", "flag", wrong("date", "It was signed in 1904.", "1904"))] },
    { id: "B", moment: "polished", chapter: "C2", cases: [c("B", "C2-L4", "clean", { was: "As it was." }), c("B", "C2-L5", "clean", { was: "As it was." })] }] };
  fs.mkdirSync(path.dirname(file), { recursive: true }); W(file, set); const run = (...a) => sh("node", [path.join(root, "tools/evals/fact-check.mjs"), "--dir", home, "--set", "small", ...a], { env: { ...env, SELFTEST_DIR: home } }); // its requests are counted apart
  is("the price comes first, and nothing is sent for it", [/5 lines, 2 with an error: about \$[\d.]+ to \$[\d.]+/.test(await run("--estimate")), requests("claude", home).length], [true, 0]);
  const told = await run(), kept = fs.readdirSync(path.join(home, "fact-check", "results")).filter((f) => f.endsWith(".json"));
  is("what it catches, misses and flags for nothing is counted", ["Errors caught      1 of 2", "False alarms       1 of 3", "Corrected rightly  1 of 1"].filter((x) => !told.includes(x)), []);
  { // How it got there: every tool call with what came back, tied to its run, and the habits worth knowing.
    const { traceOf, resultsOf } = await import(path.join(root, "tools/lib/evals.mjs")), { callsOf, habitsOf, sourcesIn } = await import(path.join(root, "tools/lib/calls.mjs")), r = resultsOf(path.join(home, "fact-check"))[0], t = traceOf(home, r, set), a = t.parts.find((p) => p.part === "A");
    is("a run keeps every page it opened, by the line that rests on it", [t.whole, t.parts.map((p) => p.part), a.calls.length > 0 && a.calls.every((x) => x.tool === "web_fetch" && x.state === "ok" && x.title === "Page"), Object.keys(a.cases).length, a.cases["A/C1-L1"].every((s) => s.state === "opened" && a.calls[s.call - 1].what === s.url)], [true, ["A", "B"], true, 3, true]);
    const { run: _, ...old } = r; is("a result from before it named its run finds it all the same", traceOf(home, old, set), t); is("and one whose requests are gone says so", traceOf(home, { ...r, run: "gone" }, set), null);
    const use = (id, name, input, by) => ({ type: "server_tool_use", id, name, input, ...(by ? { caller: { type: "code_execution_20260120", tool_id: by } } : {}) }), back = (id, kind, content) => ({ type: `${kind}_tool_result`, tool_use_id: id, content }), page = (data) => ({ type: "web_fetch_result", content: { type: "document", title: "T", source: { type: "text", data } } }), shut = (error_code) => ({ type: "web_fetch_tool_result_error", error_code });
    const calls = callsOf([use("c", "code_execution", { code: "await web_fetch()" }), use("p", "web_fetch", { url: "https://a.org/1" }, "c"), back("p", "web_fetch", page("---\ntitle: T\n---\nthree words here")), back("c", "code_execution", { type: "code_execution_result", stdout: "found it", stderr: "", return_code: 0 }), use("q", "web_fetch", { url: "https://www.a.org/1/" }), back("q", "web_fetch", page("three words here")), use("s", "web_fetch", { url: "https://b.org/2" }), back("s", "web_fetch", shut("url_not_allowed")), use("w", "web_search", { query: "who" }), back("w", "web_search", [{ type: "web_search_result", title: "F", url: "https://f.org" }]), use("x", "code_execution", { code: "1/0" }), back("x", "code_execution", { type: "encrypted_code_execution_result", encrypted_stdout: "zz", stderr: "ZeroDivisionError", return_code: 1 }), use("m", "web_fetch", { url: "https://d.org" }), back("m", "web_fetch", shut("max_uses_exceeded")), use("z", "web_fetch", { url: "https://e.org" })]);
    is("each call says what was asked, by whom, and what came back", calls.map((x) => [x.n, x.state, x.error ?? x.words ?? x.found?.[0].url ?? x.out]), [[1, "ok", "found it"], [2, "ok", 3], [3, "ok", 3], [4, "failed", "url_not_allowed"], [5, "ok", "https://f.org"], [6, "failed", "stopped"], [7, "failed", "max_uses_exceeded"], [8, "none", undefined]]);
    is("the code is kept, whose call it was, how a page begins, and that its output came back locked", [calls[0].code, calls[1].by, calls[1].start, calls[5].hidden, calls[5].err], ["await web_fetch()", 1, "three words here", true, "ZeroDivisionError"]);
    const src = (...l) => sourcesIn(calls, l.map((url, i) => ({ id: `S${i}`, url }))), said = habitsOf(calls, [{ id: "1", verdict: "wrong", opened: false, full: true, sources: src("https://b.org/2") }, { id: "2", verdict: "supported", opened: false, full: true, sources: src("https://never.org") }, { id: "3", verdict: "supported", opened: false, full: false, sources: src("https://never.org") }, { id: "4", verdict: "wrong", opened: true, full: true, sources: src("https://a.org/1") }]);
    is("a page's fate is told by its address, however it is written", src("https://a.org/1", "https://b.org/2", "https://never.org").map((s) => s.state), ["opened", "failed", "never"]);
    is("a line called wrong unread comes first, then the rest", said.map((h) => [h.level, h.cases.join()]), [["fail", "1"], ["warn", "2"], ["warn", ""], ["warn", ""], ["warn", ""], ["info", ""]]); is("each says what it is", [/called wrong/, /research alone/, /ran out of pages/, /did not open: b\.org$/, /more than once: a\.org \(call 2, call 3\)/, /stopped with an error/].map((re, i) => re.test(said[i]?.text)), [true, true, true, true, true, true]);
    is("an old request, with addresses alone, is not taken for a page that opened", [sourcesIn([{ n: 1, tool: "web_fetch", what: "https://a.org/1" }], [{ id: "S", url: "https://a.org/1" }])[0].state, habitsOf([{ n: 1, tool: "web_fetch", what: "https://a.org/1" }], [])], ["asked", []]); is("the terminal counts them", /Tool calls: \d+ pages, 0 searches, 0 pieces of code/.test(told));
  }
  is("each with the case itself", [/Missed:\n +A\/C1-L3 +\(date\) It was signed in 1904/.test(told), /False alarms:\n +B\/C2-L4/.test(told), kept.length], [true, true, 1]);
  is("a second run is held against the first", /Against .* the same\): 0 better, 0 worse/.test(await run())); is("and a run that stops at its limit is not kept", [await refused(() => run("--max-usd", "0.01"), /Not finished/), fs.readdirSync(path.join(home, "fact-check", "results")).filter((f) => f.endsWith(".json")).length], [true, 2]);
  is("the checker is not told which lines are wrong", !/planted|It is not so|"expect"/.test(JSON.stringify(fs.readdirSync(path.join(home, "runs", "requests"), { recursive: true }).filter((f) => f.endsWith(".json")).map((f) => J(path.join(home, "runs", "requests", f)).question))));
  const no = (change) => { const s = structuredClone(set); change(s.batches[0].cases); W(path.join(tmp, "bad.json"), s); try { loadSet(path.join(tmp, "bad.json")); return "sound"; } catch (e) { return e.message.split("\n")[1].trim(); } };
  is("a set that cannot be right is refused", [no((l) => { l[2].fact_ids = ["F99"]; }), no((l) => { l[1].still = "Queen"; }), no((l) => { l.push({ ...l[1], id: "A/again" }); }), no((l) => { l.push(c("A", "C2-L5", "clean")); }), no(() => {})].map((x) => /no fact F99|does not match|batch twice|not a line of C1|^sound$/.exec(x)?.[0]), ["no fact F99", "does not match", "batch twice", "not a line of C1", "sound"]);
  // A set grows: what was asked before in the same words can still be compared. An error that got past the checker goes in among its neighbours.
  const { addMissed, evalsOf } = await import(path.join(root, "tools/lib/evals.mjs")), all = () => evalsOf(home).sets, one = all()[0], refusal = (x) => { try { addMissed(home, project, x); return "added"; } catch (e) { return e.message; } }, third = lines["C1-L3"];
  is("the page gets every run with its cases and its instructions", [one.runs.length, one.runs[0].score.caught, one.runs[0].against.better.length, one.runs[0].answers["A/C1-L3"][0].verdict, Object.keys(evalsOf(home).words).length], [2, { k: 1, n: 2 }, 0, "supported", 1]);
  is("an error without its line, its reason or its kind is refused", [{ line: "C9-L9", text: "Wrong", wrong: "So", kind: "date" }, { line: "C1-L3", text: "Wrong", wrong: "", kind: "date" }, { line: "C1-L3", text: "Wrong", wrong: "It is", kind: "odd" }].map((x) => /no such line|What is wrong|what kind/.test(refusal(x))), [true, true, true]);
  is("a missed error makes a set of its film's own", [refusal({ line: "C1-L3", text: third.text, wrong: "It was never so", kind: "date" }), /in the set already/.test(refusal({ line: "C1-L3", text: third.text, wrong: "It was never so", kind: "date" }))], ["added", true]);
  const made_ = all().find((s) => s.film === path.basename(project)); is("with the lines around it as good ones", [made_.cases.filter((x) => x.expect === "flag").map((x) => [x.line, x.from]), made_.cases.filter((x) => x.expect === "clean").length > 1, made_.context, made_.broken], [[["C1-L3", "missed"]], true, true, ""]);
  refusal({ line: "C1-L2", text: lines["C1-L2"].text, wrong: "He was not", kind: "person" }); const grown = all().find((s) => s.film === path.basename(project)); is("a line once taken for right is not, when it is the next one", grown.cases.filter((x) => x.line === "C1-L2").map((x) => x.expect), ["flag"]);
  const bigger = structuredClone(set); bigger.batches[0].cases.push(c("A", "C1-L4", "clean")); bigger.batches[1].cases[0].text = "Other words."; W(file, bigger); await run(); is("a run of a set that grew is compared on what did not change", all().find((s) => s.name === "small").runs[0].against.shared, 4); W(file, set);
  { // What a film's check gets beside the lines: the script, the other facts, and whether a quotation is on its page. No answer is given away.
    const { contextFrom, contextOf, contextMark } = await import(path.join(root, "tools/lib/evals.mjs")), { keepPages } = await import(path.join(root, "tools/lib/pages.mjs")), read = path.join(tmp, "eval-pages"), bare = structuredClone(set), fid = bare.batches[0].cases[2].fact_ids[0], fact = facts.find((f) => f.id === fid);
    bare.batches[0].cases[0].fact_ids = []; bare.batches[0].cases[1].fact_ids = []; bare.batches[0].cases[2].sheet = { [fid]: { evidence: "These words were put in by nobody but the test itself." } }; bare.batches[1].cases[0].fact_ids = [fid];
    keepPages(read, sources.map((s) => ({ url: s.url, title: "", text: facts.map((f) => f.evidence).join("\n\n"), cut: false, error: "" }))); const film = path.join(tmp, "eval-film"); fs.mkdirSync(film, { recursive: true }); W(path.join(film, "lines.json"), J(P("lines.json")).filter((l) => l.id !== "C1-L2")); W(path.join(film, "facts.json"), J(P("facts.json")));
    const full = contextFrom(bare, film, read), [A, B] = full.batches, a = contextOf(full, A), b = contextOf(full, B), texts = Object.fromEntries(a.script.map((l) => [l.id, l.text]));
    is("a set that has only its lines is shown as it is", [contextOf(bare, bare.batches[0]), contextMark(bare, bare.batches)], [undefined, undefined]);
    is("the script is the chapter, with the lines as they are asked about, and one the film has dropped in its place", [a.script.every((l) => l.id.startsWith("C1-")), A.cases.every((x) => texts[x.line] === x.text), a.script.slice(0, 3).map((l) => l.id), b.script.every((l) => l.id.startsWith("C2-"))], [true, true, ["C1-L1", "C1-L2", "C1-L3"], true]);
    is("a line that cites the fact a batch has wrong is left out, but not from another batch", [full.script.filter((l) => l.id.startsWith("C1-") && l.fact_ids.includes(fid) && !A.cases.some((x) => x.line === l.id)).some((l) => l.id in texts), a.sheet.facts.find((f) => f.id === fid).evidence === fact.evidence, b.sheet.facts.find((f) => f.id === fid).evidence === fact.evidence], [false, false, true]);
    is("a quotation is looked for as the batch has it", [A.quotes[fid], B.quotes[fid]], ["not", "there"]); is("another context has another mark", contextMark(full, [A]) === contextMark(full, [B]), false);
    is("copying it in is free, and the checker is then shown it", [/set now|now has what a film's check gets/.test(await (async () => { const at = path.join(tmp, "eval-ctx"), here = path.join(at, "_evals", "fact-check"); fs.mkdirSync(here, { recursive: true }); W(path.join(here, "small.json"), { ...set, film: "film" }); fs.symlinkSync(film, path.join(at, "film")); const go = (...x) => sh("node", [path.join(root, "tools/evals/fact-check.mjs"), "--dir", path.join(at, "_evals"), "--set", "small", ...x], { env: { ...env, SELFTEST_DIR: at } }), said = await go("--context"); if (requests("claude", at).length) return "it was sent"; await go("--batch", "B"); const q = fs.readdirSync(path.join(at, "_evals", "runs", "requests"), { recursive: true }).filter((f) => f.endsWith(".json")).map((f) => J(path.join(at, "_evals", "runs", "requests", f)).question[0].text).join(); return /<script>\nC2-L1/.test(q) && !/C1-L1: /.test(q) ? said : q.slice(-600); })())], [true]);
  }
  // Pages: one for each source a draft cites, said to the checker beforehand, the source that carries most lines first.
  const { CHECK_RULES, PAGE_FORMAT, PAGES, PAGE_TOKENS, pageRule, sourcesOf } = await import(path.join(root, "tools/script-agent/fact-check.mjs")), src = (id, kind) => ({ id, kind, url: `https://example.org/${id}`, title: id, publisher: "" }), cites = (...l) => l.map((ids, i) => ({ line_id: `L${i}`, cited: ids.map((id) => ({ id: `F${id}`, sources: [src(id, id === "S2" ? "primary_document" : "journalism")] })) }));
  const order = sourcesOf(cites(["S1", "S3"], ["S3", "S3"], ["S2"])); is("the source that carries most lines comes first, then the best kind", order.map((s) => [s.id, s.lines]), [["S3", 2], ["S2", 1], ["S1", 1]]);
  is("a draft gets a page for each source it cites, an edit only a few", [PAGES.draft(3), PAGES.draft(13), PAGES.draft(40), PAGES.polished(20), PAGES.polished(1)], [6, 15, 22, 8, 3]);
  is("the checker is told its limit, and where to start", [/open 15 pages/.test(pageRule("draft", 15, order)), /one at a time/.test(pageRule("draft", 15, order)), pageRule("draft", 15, order).includes("S3, 2 lines: https://example.org/S3"), pageRule("polished", 3, order).includes("example.org")], [true, true, true, false]);
  { const { requestsOf, requestOf } = await import(path.join(root, "tools/lib/requests.mjs")), q = requestsOf(project).sent.filter((x) => /^check-C1/.test(x.stage)).map((x) => requestOf(project, x.run, x.id)).find((x) => x.tools.length); is("a film's check is asked the same way", [/You may open \d+ pages/.test(q.question[0].text), q.tools[0]], [true, `web_fetch, up to ${q.question[0].text.match(/You may open (\d+) pages/)[1]} times, the first ${PAGE_TOKENS.toLocaleString("en-US")} tokens of a page`]); }
  // What it is told about a page is followed to the letter here, on answers like those the API gives.
  { const said = [...PAGE_FORMAT.matchAll(/r((?:\["\w+"\])+)/g)].map((m) => [...m[1].matchAll(/"(\w+)"/g)].map((x) => x[1])), at = (r, keys) => keys.reduce((o, k) => o?.[k], r), [type, code, text, media] = said, page = JSON.parse(JSON.stringify({ type: "web_fetch_result", url: "https://example.org/a", retrieved_at: "2026-01-01T00:00:00Z", content: { type: "document", source: { type: "text", media_type: "text/plain", data: "The words." } } })), shut = { type: "web_fetch_tool_result_error", error_code: "url_not_accessible" };
    is("the way it is told to read a page leads to its text, and to the reason when it did not open", [said.length, at(page, text), at(page, media), at(page, type).endsWith("error"), at(shut, type).endsWith("error"), at(shut, code)], [4, "The words.", "text/plain", false, true, "url_not_accessible"]); }
  is("it is told what a page looks like at every moment, before its first page", ["draft", "rewritten", "polished", "story", "hand"].every((m) => pageRule(m, 5, order).includes(PAGE_FORMAT)), true);
  is("a claim that is one party's word has to be credited, and a remark is not enough", [/names who says so/.test(CHECK_RULES), /Without the credit the line is overstated/.test(CHECK_RULES), /do not pass it and only advise/.test(CHECK_RULES), /An ordinary detail .* needs no credit/.test(CHECK_RULES)], [true, true, true, true]);
  is("it is told how much of a page it gets", CHECK_RULES.includes(`more than about ${(PAGE_TOKENS * 0.75).toLocaleString("en-US")} words is cut off`), true);
  // Research that is wrong itself: the line agrees with the sheet, and only the source shows it.
  const { sheetOf } = await import(path.join(root, "tools/lib/evals.mjs")), wrongSheet = (more) => (l) => { const f = l[2].fact_ids[0]; l[2].sheet = { [f]: { claim: "It was signed in 1904." } }; l[0].fact_ids = []; l[1].fact_ids = more ? [f] : []; };
  is("a mistake of the research may not be given away by another line", [no(wrongSheet(true)).includes("give it away"), no(wrongSheet(false))], [true, "sound"]);
  { const s = structuredClone(set); wrongSheet(false)(s.batches[0].cases); const f = s.batches[0].cases[2].fact_ids[0], sheet = sheetOf(s, s.batches[0]); is("the checker gets the sheet with the mistake in it, for that batch alone", [sheet[f].claim, sheet[f].evidence === facts.find((x) => x.id === f).evidence, sheetOf(s, s.batches[1])[f].claim === "It was signed in 1904."], ["It was signed in 1904.", true, false]); }
  is("how much was read at the source is counted, for full checks", (() => { const l = set.batches[0].cases.map((x) => ({ ...x, moment: "draft" })); return score([...l, { ...set.batches[1].cases[0], moment: "polished" }], [[...judge(l, l.map((x, i) => ({ line_id: x.line, verdict: "supported", verified_at_source: i > 0 }))), ...judge([set.batches[1].cases[0]], [{ line_id: "C2-L4", verdict: "supported", verified_at_source: false }])]]).opened; })(), { k: 2, n: 3 });
  const two = set.batches[0].cases, r = (...v) => judge(two, v.map((verdict, i) => ({ line_id: two[i].line, verdict, issue: "", fix: "" })));
  is("a line it left out counts against it", r("supported", "wrong").map((x) => x.right), [true, true, false]);
  is("and is told apart from a wrong answer", score(two, [r("supported", "wrong")]).left, 1);
  is("answers that differ are named", score(two, [r("supported", "wrong", "supported"), r("supported", "supported", "supported")]).shaky, ["A/C1-L2"]);
  const many = (n, right) => [Array.from({ length: n }, (_, i) => ({ id: `${i}`, right: right(i) }))]; is("one case more can be chance, ten cannot", [compare(many(20, (i) => i < 10), many(20, (i) => i < 11)).chance, compare(many(20, (i) => i < 10), many(20, () => true)).chance], [true, false]);
  is("a few cases leave much open", range(9, 10).map((x) => Math.round(x * 100)), [65, 98]);
}

async function limits() {
  const dir = `${tmp}-2`, D = (...a) => path.join(dir, ...a), count = (list) => Object.entries(Object.groupBy(list, (r) => r.stage)).map(([k, v]) => `${k} ${v.length}`).filter((x) => !/^(onscreen|lines)/.test(x)).sort();
  fs.mkdirSync(dir);
  // Each request costs about $0.30 here, so a small limit is reached half-way.
  const agent = (extra, more = {}) => sh("node", [path.join(root, "tools/script-agent/run.mjs"), "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", dir, "--mix", MIX, ...extra], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000", ...more } });
  const limit = /Stopped before [\w-]+: .*the limit is \$/;
  is("a limit too small for the first request sends none", [await refused(() => agent(["--max-usd", "0.5"]), limit), requests("claude", dir).length], [true, 0]);
  is("a run stops at its spending limit", await refused(() => agent(["--max-usd", "4"]), limit));
  const first = requests("claude", dir).length, spent = () => fs.readFileSync(D("runs", "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.type === "cost").reduce((n, e) => n + e.cost_usd, 0);
  is("and not after it", [first > 4, spent() <= 4], [true, true]);
  await agent(["--max-usd", "50"]);
  is("going on pays for nothing twice", count(requests("claude", dir)), count(requests("claude")));
  is("and gives the same film", [J(D("lines.json")), J(D("scenes.json")).scenes], [J(P("lines.json")), J(P("scenes.json")).scenes]);
  // Your own search phrase goes into the request, and outlives the package written with it.
  W(D("search.json"), { phrase: "who sold the canal", at: "2026-01-01" }); await agent(["--from", "package", "--max-usd", "5"]);
  { const root = D("runs", "requests"), run = fs.readdirSync(root).filter((d) => !d.startsWith("_")).sort().at(-1), sent = fs.readFileSync(path.join(root, run, fs.readdirSync(path.join(root, run)).find((f) => f.endsWith("package.json"))), "utf8");
    is("your own search phrase is the one that is used", [/the channel has chosen .{1,3}who sold the canal/.test(sent), J(D("upload.json")).search.phrase], [true, "who sold the canal"]); fs.rmSync(D("search.json")); }
  // Shorts: writing them is paid for once, even when the run stops before their check.
  { const shorts = (usd) => sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, "--count", "1", "--max-usd", usd], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000" } }), asked = (s) => requests("claude", dir).filter((r) => r.stage === s).length;
    is("Shorts stop at the limit after they are written, and are kept", [await refused(() => shorts("0.35"), /Stopped before shorts-check/), asked("shorts"), fs.existsSync(D("shorts.draft.json")), fs.existsSync(D("shorts.json"))], [true, 1, true, false]);
    const told = await sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, "--count", "1", "--estimate"]); await shorts("5");
    is("so going on pays only for the checks", [/for the checks alone/.test(told), asked("shorts"), J(D("shorts.json")).shorts[0].title, fs.existsSync(D("shorts.draft.json"))], [true, 1, "Two names on a treaty", false]);
    // The story: a first-time viewer says what is left open, an editor answers it from the facts, what changed is checked again.
    const s1 = J(D("shorts.json")).shorts[0];
    is("a first-time viewer reads each Short, and what is left open is answered", [asked("shorts-view"), asked("shorts-story"), asked("shorts-check"), s1.lines[0].text, s1.story.gaps.map((g) => g.question), s1.story.left.map((x) => x.question)],
      [1, 1, 2, "John Hay and Philippe Bunau-Varilla signed the treaty.", ["Who were the two men?", "How old was Panama?"], ["Why then?"]]);
    const lastAsked = (stage) => { const root = path.join(dir, "runs", "requests"), run = fs.readdirSync(root).filter((d) => !d.startsWith("_")).sort().at(-1); return fs.readFileSync(path.join(root, run, fs.readdirSync(path.join(root, run)).find((f) => f.endsWith(`${stage}.json`))), "utf8"); };
    is("a line changed for no question asked is put back, and what is only of interest is not given to the editor", [s1.lines[1].text, /How old was Panama/.test(lastAsked("shorts-story-S1"))], ["Panama was new then.", false]);
    const kept = fs.readdirSync(dir).filter((f) => f.startsWith("shorts.before-")).length, alone = await sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, "--story", "--only", "S1", "--max-usd", "5"], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000" } });
    is("the story alone can be checked again, on the Shorts there are, and the earlier ones are kept", [asked("shorts"), asked("shorts-view"), asked("shorts-check"), /0 lines rewritten for the story/.test(alone), fs.readdirSync(dir).filter((f) => f.startsWith("shorts.before-")).length], [1, 2, 2, true, kept + 1]);
    is("only a Short that is there", await refused(() => sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, "--story", "--only", "S9", "--estimate"]), /No such Short/));
    // The closing line is put on after the checks, stays through another story check with the words you gave it, and is never sent to be judged.
    is("a Short keeps the name of how it was written, and ends on the closing line", [s1.method, s1.lines.map((l) => [l.id, !!l.sign_off])], ["why", [["S1-L1", false], ["S1-L2", false], ["S1-L3", true]]]);
    const doc = J(D("shorts.json")); doc.shorts[0].lines[2].text = "Subscribe for more like it."; W(D("shorts.json"), doc); await sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, "--story", "--max-usd", "5"], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000" } });
    is("your own closing words stay, and nobody is asked about them", [J(D("shorts.json")).shorts[0].lines.map((l) => l.text).slice(2), /Subscribe for/.test(lastAsked("shorts-story-S1"))], [["Subscribe for more like it."], false]);
    // The way before it can still be chosen: a file of its own kind, with no name and no closing line, as it always was.
    const now = fs.readFileSync(D("shorts.json"), "utf8"); await sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, "--count", "1", "--method", "loop", "--max-usd", "5"], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000" } });
    { const l1 = J(D("shorts.json")).shorts[0]; is("the earlier way of writing them is still there", ["method" in l1, l1.lines.length, /Shorts loop/.test(lastAsked("shorts-story-S1")), /74 to 98 words, in 5 to 7 lines/.test(lastAsked("shorts"))], [false, 2, true, true]); fs.writeFileSync(D("shorts.json"), now); }
    // One Short on a chosen subject: the others may be on YouTube, so they stay letter for letter.
    { const was = J(D("shorts.json")).shorts, had = fs.existsSync(D("assets/assets.json")) ? J(D("assets/assets.json")) : null, bare = !fs.existsSync(D("assets")), one = (...a) => sh("node", [path.join(root, "tools/script-agent/shorts.mjs"), "--project", dir, ...a], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_TOKENS: "15000" } });
      fs.mkdirSync(D("assets"), { recursive: true }); W(D("assets/assets.json"), { ...had, "S4-harbour": { images: ["S4-harbour.jpg"], credit: "A harbour", label: "The harbour, 2026" }, "S5-other": { images: ["x.jpg"], credit: "Another Short's" } });
      await one("--id", "S4", "--about", "How the harbour froze over", "--on", "March 3, 2027", "--max-usd", "5");
      const got = J(D("shorts.json")).shorts, sent = lastAsked("shorts");
      is("one more Short leaves the others as they were", [got.map((x) => x.id), JSON.stringify(got.slice(0, was.length)) === JSON.stringify(was), got.at(-1).lines[0].id], [[...was.map((x) => x.id), "S4"], true, "S4-L1"]);
      is("it is asked for its subject, its day and its own pictures only", [/How the harbour froze over/.test(sent), /goes out on March 3, 2027/.test(sent), /S4-harbour/.test(sent), /S5-other/.test(sent), sent.includes(was[0].title)], [true, true, true, false, true]);
      await one("--id", "S4", "--about", "The same again", "--max-usd", "5"); is("written again, it takes its own place", J(D("shorts.json")).shorts.map((x) => x.id), [...was.map((x) => x.id), "S4"]);
      is("a Short without a subject, or a subject without a Short, costs nothing", [await refused(() => one("--id", "S4", "--max-usd", "5"), /Say what S4 tells/), await refused(() => one("--about", "x", "--max-usd", "5"), /--id takes the name/), await refused(() => one("--id", "S4", "--about", "x", "--count", "2"), /leave out --count/)], [true, true, true]);
      if (had) W(D("assets/assets.json"), had); else fs.rmSync(D(bare ? "assets" : "assets/assets.json"), { recursive: true }); fs.writeFileSync(D("shorts.json"), now); } }
    // Its words by hand, as the Studio's Shorts page changes them, and where it stands.
    { const { editShort, undo, history } = await import(path.join(root, "tools/lib/edit.mjs")), { shortsNow } = await import(path.join(root, "tools/lib/shorts-now.mjs")), now = () => J(D("shorts.json")).shorts[0], old = now(), one = old.lines[0], tries = (x) => { try { return editShort(dir, "S1", x); } catch (e) { return e.name === "Error" ? e.message : String(e); } };
      is("a Short nobody has recorded is heard with the test voice first", shortsNow(dir).map((x) => [x.id, x.voice, x.next, x.steps.length]), [["S1", "none", "try", 5]]);
      is("a quotation from nowhere is refused, and nothing is saved", [/neither its facts nor the film says/.test(tries({ lines: [{ id: one.id, text: "He said 'zebras never signed it'." }] })), JSON.stringify(now()) === JSON.stringify(old)], [true, true]);
      is("new words are saved, and saving them again changes nothing", [tries({ lines: [{ id: one.id, text: `${one.text} So it was.` }], hashtags: ["#Test"] }), now().lines[0].text, now().hashtags, tries({ hashtags: ["#Test"] })], [true, `${one.text} So it was.`, ["#Test"], false]);
      undo(dir, history(dir).at(-1).n); is("and undone, it is as it was", JSON.stringify(now()) === JSON.stringify(old), true); }
    // The upload is done by hand; what was ticked, and where the video is, is written down.
    { const lib = await import(path.join(root, "tools/lib/published.mjs")), up = path.join(tmp, "upload-list"), F = (f) => path.join(up, f), no = (fn) => { try { fn(); return ""; } catch (e) { return e instanceof lib.PublishError ? e.message : String(e.stack); } }, state = (id) => lib.uploadOf(up).steps.find((x) => x.id === id)?.state, words = (d) => W(F("upload.json"), { titles: [{ text: "One" }, { text: "Two" }], tags: ["a"], pinned_comment: "Why?", ...d }), link = "https://youtu.be/abcdefghijk";
      fs.mkdirSync(up); words(); W(F("shorts.json"), { shorts: [{ id: "S1", title: "A Short" }] });
      is("a video is known by any of its addresses, and by no other site's", ["youtu.be/abcdefghijk?si=x", "https://www.youtube.com/watch?v=abcdefghijk&t=3", "https://youtube.com/shorts/abcdefghijk", "https://studio.youtube.com/video/abcdefghijk/edit", "https://youtube.com.evil.example/watch?v=abcdefghijk", "javascript:alert(1)", "https://youtu.be/short", ""].map(lib.videoId), [...Array(4).fill("abcdefghijk"), null, null, null, null]);
      is("only what the film has is on the list", [lib.uploadOf(up).up, state("title"), state("comment"), state("file"), state("description")], [null, "open", "open", undefined, undefined]);
      lib.tick(up, "tags", true); lib.tick(up, "audience", true); is("a tick is kept, and one for nothing refused", [state("tags"), state("title"), no(() => lib.tick(up, "nothing", true)) !== ""], ["done", "open", true]);
      words({ tags: ["a", "b"] }); is("changed after its tick, it says so, and nothing else does", [state("tags"), state("audience")], ["changed", "done"]); lib.tick(up, "tags", true); is("until it is ticked again", state("tags"), "done"); lib.tick(up, "tags", false); is("a tick can be taken back", state("tags"), "open");
      is("a link to nothing, a day to come and a title YouTube refuses are refused", [{ url: "https://example.org" }, { url: link, day: "2999-01-01" }, { url: link, day: "x" }, { url: link, title: "a < b" }].map((x) => no(() => lib.markUploaded(up, "film", x)) !== ""), [true, true, true, true]); is("and nothing was written", lib.onYouTube(up), {});
      const wrote = fs.statSync(F("upload.json")).mtimeMs; lib.markUploaded(up, "film", { url: `${link}?t=1`, title: "Two", day: "2026-01-02" }); const film = lib.uploadOf(up).up; is("the film is up, by the title it has there", [film.url, film.day, film.title, film.newer, J(F("upload.json")).title_used], [link, "2026-01-02", "Two", false, "Two"]);
      is("picking a title does not put the package out of date", Math.abs(fs.statSync(F("upload.json")).mtimeMs - wrote) < 2); is("what was not ticked is only open", [state("tags"), state("comment")], ["open", "open"]); words({ title_used: "Two", pinned_comment: "Why not?" }); is("what changes after the upload is named", [state("comment"), state("title")], ["changed", "open"]);
      is("one link is one video, and only for a Short that is there", [no(() => lib.markUploaded(up, "S1", { url: link })), no(() => lib.markUploaded(up, "S9", { url: link }))].map((x) => /already|no such/.test(x)), [true, true]);
      lib.markUploaded(up, "S1", { url: "https://youtube.com/shorts/ABCDEFGHIJK" }); is("a Short is marked too", [Object.keys(lib.onYouTube(up)), lib.onYouTube(up).S1.title], [["film", "S1"], "A Short"]);
      lib.takeDown(up, "film"); is("it can be taken back, and the ticks stay", [lib.uploadOf(up).up, state("audience"), no(() => lib.takeDown(up, "film")) !== ""], [null, "done", true]); }
  // How it is watched: the two files YouTube Studio gives, read against the words of the film.
  { const r = await import(path.join(root, "tools/lib/results.mjs")), pub = await import(path.join(root, "tools/lib/published.mjs")), { curveZip, numbersZip, zip } = await import("./lib/zip.mjs"), no = (fn) => { try { fn(); return ""; } catch (e) { return e instanceof r.ResultsError ? `${e.status ?? 400} ${e.message}` : `broke: ${e.message}`; } };
    const file = "Audience retention 2026-01-01_2026-01-20 Who built the bridge_ (1).zip", c = r.readExport(file, curveZip((i) => 100 - i / 2)), n = r.readExport("Content 2026-01-01_2026-01-20 A channel.zip", numbersZip(['aaaaaaaaaaa,"A bridge, twice",x,600,"1,204",40.5,-2,0:03:05,30100,4.2', "bbbbbbbbbbb,Another,x,60,5,1,,,,"]));
    is("the viewing curve is the one of all viewers", [c.kind, c.points.length, c.points[0], c.points[99], c.title, c.from, c.to], ["curve", 100, [0, 100], [99, 50.5], "Who built the bridge_", "2026-01-01", "2026-01-20"]);
    is("the numbers are read by their headings, and one that is not there is no zero", n.rows, [{ id: "aaaaaaaaaaa", title: "A bridge, twice", views: 1204, impressions: 30100, clicks: 4.2, seconds: 185, percent: null, hours: 40.5, subscribers: -2 }, { id: "bbbbbbbbbbb", title: "Another", views: 5, impressions: null, clicks: null, seconds: null, percent: null, hours: 1, subscribers: null }]);
    is("the thumbnail's columns are read by their newer names too", r.readExport("x.zip", zip({ "Table data.csv": "Content,Video title,Views,Thumbnail impressions,Thumbnail click-through rate (%)\naaaaaaaaaaa,A,11,\"1,100\",4.76\n" })).rows.map((x) => [x.views, x.impressions, x.clicks]), [[11, 1100, 4.76]]);
    is("a curve with nothing in it yet is said to be empty, not the wrong file", ["", "\n"].map((end) => /^400 YouTube has no retention data/.test(no(() => r.readExport(file, zip({ "Organic.csv": "Video position (%),Absolute audience retention (%),Compared to other videos (%)\n", "All.csv": `\uFEFFVideo position (%),Absolute audience retention (%)\n${end}` }))))), [true, true]);
    is("a table taken out of its zip is read too, in percent or in seconds", [r.readExport("All.csv", Buffer.from(`Video position (%),Absolute audience retention (%)\n${Array.from({ length: 20 }, (_, i) => `${i},9`).join("\n")}`)).share, r.readExport("All.csv", Buffer.from(`Video position (seconds),Absolute audience retention (%)\n${Array.from({ length: 20 }, (_, i) => `0:${String(i).padStart(2, "0")},9`).join("\n")}`)).points[7]], [true, [7, 9]]);
    is("any other file is refused in words", [zip({ "other.csv": "a,b\n1,2" }), zip({ "note.txt": "x" }), Buffer.from("hello"), Buffer.alloc(0), Buffer.from("PK\u0003\u0004 and then nothing"), curveZip(() => 1).subarray(0, 300)].map((b) => /^400 That (is neither|zip could not)/.test(no(() => r.readExport("x.zip", b)))), [true, true, true, true, true, true]);
    const cap = { cues: [{ start: 0.1, end: 1, text: "One" }, { start: 5, end: 6, text: "two." }], lines: [{ id: "C1-L1", text: "One.", start: 0.1, end: 4 }, { id: "C2-L1", text: "Two.", start: 5, end: 9 }] }, tl = { captions: [{ start: 3.1, end: 4, text: "One" }, { start: 11, end: 12, text: "two." }] };
    is("each line moves with the pauses the film puts before it", r.linesOf({ tl, cap }), [{ id: "C1-L1", text: "One.", start: 3.1, end: 7 }, { id: "C2-L1", text: "Two.", start: 11, end: 15 }]); is("and a preview with other words says nothing", r.linesOf({ tl: { captions: [tl.captions[0], { start: 11, end: 12, text: "three" }] }, cap }), null);
    // 400 seconds, ten lines of 40. One percent goes every 10 seconds; 12 more go during the fourth line, and 6 come back in the seventh.
    const lines = Array.from({ length: 10 }, (_, i) => ({ id: `L${i + 1}`, text: "x", start: i * 40, end: i * 40 + 40 })), points = Array.from({ length: 41 }, (_, i) => [i * 10, 90 - i - (i > 13 ? 12 : 0) + (i > 25 ? 10 : 0)]), said = r.reading({ points, lines, seconds: 400, views: 1000 });
    is("a line stands out by what it lost more than the lines around it", [said.left, said.back], [[{ id: "L4", by: 16 }], [{ id: "L7", by: 6 }]]); is("the marks are the hook, the middle and the last line", said.marks.map((m) => [m.t, m.watching]), [[30, 87], [200, 58], [360, 52]]);
    const steep = r.reading({ points: Array.from({ length: 41 }, (_, i) => [i * 10, 20 + 70 * Math.exp(-i / 6) - (i > 25 ? 5 : 0)]), lines, seconds: 400 }); is("and the opening, which always loses the most, is no finding and hides none", steep.left.map((x) => x.id), ["L7"]);
    const few = r.reading({ points, lines, seconds: 400, views: 12 }); is("with a handful of viewers, one or two of them are no finding", [few.one, few.left, few.back], [8.3, [], []]); is("a film nobody leaves has no worst line", r.reading({ points: [[0, 80], [400, 80]], lines, seconds: 400 }).left, []);
    const film = path.join(tmp, "watched"); fs.mkdirSync(film); pub.markUploaded(film, "film", { url: "https://youtu.be/aaaaaaaaaaa", title: "Who built the bridge?", day: "2026-01-02" });
    is("nothing is made up before there is a file", r.resultsOf(film).map((v) => [v.what, v.numbers, v.curve]), [["film", null, null]]);
    is("a curve of another video has to be meant", no(() => r.takeCurve(film, "film", { ...c, title: "Something else entirely" })).slice(0, 38), "409 That file is about “Something else"); is("and a film with no preview has no lines to put it on", /Update the preview/.test(no(() => r.takeCurve(film, "film", c))), true);
    is("a film takes its own row, and a table without it is refused", [r.takeNumbers([film], n), r.resultsOf(film)[0].numbers.views, /None of your uploaded videos/.test(no(() => r.takeNumbers([film], { rows: n.rows.slice(1) })))], [[{ project: "watched", what: "film" }], 1204, true]);
    pub.markUploaded(film, "film", { url: "https://youtu.be/ccccccccccc", title: "Who built the bridge?", day: "2026-01-03" }); is("uploaded again, it starts anew", r.resultsOf(film)[0].numbers, null); }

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
  is("a run stopped before the upload text", await refused(() => agent(["--max-usd", "1.5"], again), /Stopped before package/)); // the changes below must outlive this stop
  await agent(["--max-usd", "50"], again);
  const late = ["polish", "polish-check", "story-view", "film", "scenes", "continuity", "board", "target", "package"], only = (list) => count(list.filter((r) => late.includes(r.stage)));
  is("and goes on without starting over", count(requests("claude", dir).slice(before)), only(requests("claude")));
  const now = J(D("scenes.json")).scenes, on = (words) => now.find((x) => x.starts_at === words), kept = J(D("overrides.json"));
  is("your words follow their moment to its new number", [on("a zone ten miles").id, on("a zone ten miles").on_screen_text], ["C2-S4", ["Ten miles, in my words"]]);
  is("so does the picture behind a card", [on("One word had made").id, on("One word had made").backdrop, on("The canal opened to").id], ["C2-S9", "C2-S7", "C2-S7"]);
  is("your picture is added again, and the other is out again", [now.findIndex((x) => x.on_screen_text?.[0] === "And every year after") - now.findIndex((x) => x.starts_at === "The United States would"), !!on("At the end of")], [1, false]);
  is("your line is still yours", J(D("lines.json")).find((l) => l.id === "C2-L5").text, "The canal opened to ships in the August of 1914.");
  is("a change with no place left is kept and explained", kept.unplaced.map((e) => [e.id, /no picture starts on/.test(e.why)]), [["C2-S5", true]]);
  const { applyEdits } = await import(path.join(root, "tools/lib/overrides.mjs")), say1 = "One two three. Four five six.", shot = (id, visual, starts_at) => ({ id, line_id: "L1", starts_at, visual, [visual]: {} });
  const both = applyEdits([shot("A", "scene3d", "One two three"), shot("B", "map", "Four five six")], [{ id: "L1", text: say1 }], { lines: [], unplaced: [], scenes: [
    { id: "A", at: { line_id: "L1", starts_at: "One two three", visual: "scene3d", words: say1 }, set: { starts_at: "Four five six" } }, { id: "B", remove: true, at: { line_id: "L1", starts_at: "Four five six", visual: "map", words: say1 } }] });
  is("a picture you took out stays out when you moved another onto its words", [both.scenes.map((x) => x.id), both.unplaced.length], [["A"], 0]);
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
  // Words you said are right are not called wrong again, even when the shot is read again.
  const wide = J(D("scenes.json")), say = wide.scenes.find((x) => x.visual === "data_card" || x.on_screen_text?.length), read = () => sh("node", [path.join(root, "tools/script-agent/onscreen.mjs"), "--project", dir], { env: { ...env, SELFTEST_DIR: dir } });
  say.on_screen_text = ["20 miles wide"]; if (!["title_card", "data_card", "timeline", "archive_photo"].includes(say.visual)) say.visual = "data_card"; W(D("scenes.json"), wide);
  const { sayRight } = await import(path.join(root, "tools/lib/edit.mjs")), wrong = async () => new RegExp(`WRONG  ${say.id}:`).test(await read()); is("a wrong number is listed", await wrong());
  sayRight(dir, say.id, { path: "on_screen_text.0", why: "Only for this test" }); const keep = J(D("onscreen.json")); delete keep.checked[say.id]; W(D("onscreen.json"), keep);
  is("but not once you said it is right", await wrong(), false);
  const sent = requests("claude", dir).length; await read(); is("what was read is not read again", requests("claude", dir).length, sent);
  const said = await sh("node", [path.join(root, "tools/script-agent/onscreen.mjs"), "--project", dir, "--again"], { env: { ...env, SELFTEST_DIR: dir } });
  is("unless asked to, and your answers still hold", [requests("claude", dir).length > sent, new RegExp(`WRONG  ${say.id}:`).test(said), Date.now() - new Date(J(D("onscreen.json")).at) < 60000], [true, false, true]);
  is("nothing here asked for the internet", requests("BLOCKED", dir), []);
}

// A third copy, whose story has holes: what a first-time viewer misses is looked up, put in, checked, and read once more.
async function story() {
  const dir = `${tmp}-3`, D = (...a) => path.join(dir, ...a), only = (stage) => requests("claude", dir).filter((r) => r.stage === stage).length; fs.mkdirSync(dir);
  const agent = (...extra) => sh("node", [path.join(root, "tools/script-agent/run.mjs"), "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", dir, ...extra], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_STORY: "1", SELFTEST_TARGET: "1", SELFTEST_TOKENS: "15000", SELFTEST_BIG: "scenes" } });
  is("it stops inside the story at its limit", await refused(() => agent("--max-usd", "5.9"), /Stopped before story-/)); const half = requests("claude", dir).length; await agent("--max-usd", "50");
  is("and goes on from there", [half > 10, only("research"), only("story-outline"), only("write")], [true, 2, 1, 2]);
  const lines = J(D("lines.json")), text = Object.fromEntries(lines.map((l) => [l.id, l.text])), s = J(D("story.json"));
  is("what was missing is in the script", [text["C2-L8"], lines.find((l) => l.id === "C2-L8")?.fact_ids], [MEND, ["F9"]]);
  is("a new line that is wrong takes the checker's words, or is left out", [text["C2-L5"], text["C1-L5"]], ["The canal opened in August 1914.", undefined]);
  is("what it looked up is on the fact sheet, with its own number", J(D("facts.json")).facts.map((f) => f.id).slice(-2), ["F8", "F9"]);
  is("a fact that is not there sends the question to research", s.before.gaps.map((g) => [g.line, g.state]), [["C1-L3", "no_fact"], ["C2-L5", "have_fact"]]);
  is("one round, and the rest is for you", [only("story-view"), only("story-fix"), s.gaps.map((g) => g.what)], [2, 2, ["What did he gain?"]]);
  is("it is in script.md too", /Still missing from the story[\s\S]*What did he gain\?/.test(fs.readFileSync(D("script.md"), "utf8")));
  is("the pictures are planned for the mended script", requests("claude", dir).map((r) => r.stage).lastIndexOf("story-view") < requests("claude", dir).findIndex((r) => r.stage === "scenes"));
  is("a form the API finds too large is asked for in words, and put right once", [J(D("scenes.json")).scenes.filter((x) => x.chapter === "C1").length, only("scenes")], [4, 6]); // two chapters and one of them once more, each in two requests
  // Your own words on a line it added stay through a rebuild.
  const { editLine } = await import(path.join(root, "tools/lib/edit.mjs")); editLine(dir, "C2-L8", { text: "It changed hands in 1999." }); await agent("--from", "report");
  is("your words on an added line are kept", J(D("lines.json")).find((l) => l.id === "C2-L8").text, "It changed hands in 1999.");
  // The target step on its own: one change that fits goes in, with its place in the plan; a page being read out stays.
  const mix3d = "3d=45,documents=10,photos=15,maps=15,data=10,footage=5,quotes=0";
  const viewsBefore = J(D("scenes.json")).scenes.length; await agent("--from", "target", "--max-usd", "50", "--mix", mix3d);
  is("a change that fits is made, and words stand without a number", [J(D("target.json")).changes.map((c) => c.scene_id), J(D("scenes.json")).scenes.length, J(D("scenes.json")).scenes.find((s) => s.id === "C2-S5").scene3d.lines], [["C2-S5"], viewsBefore, ["No formal consent"]]);
  // A shot changed by hand is left alone.
  const mine = J(D("scenes.json")); const chart = J(D("chapters", "C2", "scenes.json")).scenes.find((s) => s.id === "C2-S5"); mine.scenes = mine.scenes.map((s) => (s.id === "C2-S5" ? { ...chart, org: { ...chart.org, title: "My heading" } } : s)); W(D("scenes.json"), mine);
  await agent("--from", "target", "--max-usd", "50", "--mix", mix3d);
  is("the target step leaves a shot of yours alone", [J(D("target.json")).changes.length, J(D("target.json")).dropped.find((d) => d.scene_id === "C2-S5")?.why, J(D("scenes.json")).scenes.find((s) => s.id === "C2-S5").org.title], [0, "you changed this shot yourself", "My heading"]);
  // Another kind: a map.
  const swap = (...extra) => sh("node", [path.join(root, "tools/script-agent/run.mjs"), "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", dir, "--max-usd", "50", ...extra], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_STORY: "1", SELFTEST_SWAP: "1", SELFTEST_AGAIN: "1", SELFTEST_TOKENS: "15000" } });
  await swap("--from", "target", "--mix", "maps=40,3d=5,photos=45,documents=5,data=0,footage=0,quotes=5"); const t2 = J(D("target.json")), shot = (id) => J(D("scenes.json")).scenes.find((s) => s.id === id);
  is("a card can become a map, with only real places on it", [shot("C2-S4").visual, shot("C2-S4").map.places.map((p) => p.name), shot("C2-S4").map.arrows, shot("C2-S4").fact_ids], ["map", ["Washington"], [], ["F4"]]);
  is("what cannot be is refused", t2.changes.some((c) => c.scene_id === "C2-S8"), false);
  // Before the voice: the plan against the target, for the version of the target that was set.
  const { offTarget, targetOf } = await import(path.join(root, "tools/lib/target.mjs")), rows = offTarget(dir).rows, ask = (() => { try { return execFileSync("node", [path.join(root, "tools/approve.mjs"), "script", "--project", dir], { env, stdio: ["ignore", "pipe", "ignore"] }).toString(); } catch (e) { return e.stdout.toString(); } })();
  is("before you approve the words, you hear how far the pictures are off", [rows.length > 0, rows.every((r, i) => !i || Math.abs(r.now - r.target) <= Math.abs(rows[i - 1].now - rows[i - 1].target)), /off your target for screen time/.test(ask)], [true, true, true]);
  is("a target set anew counts at once", (() => { const was = fs.readFileSync(D("visual-mix.json"), "utf8"), a = targetOf(dir).maps; W(D("visual-mix.json"), { preset: "corvid", set: {} }); const b = targetOf(dir).maps; fs.writeFileSync(D("visual-mix.json"), was); return [a, b]; })(), [40, 13]);
  // A chapter far over the target is planned once more. Planned the same again, the first stays; planned better, the second does.
  const twice = () => J(D("chapters", "C2", "scenes.json")).again; is("a second plan that is no better is not used", [twice().kept, J(P("chapters", "C2", "scenes.json")).again.kept, J(D("chapters", "C1", "scenes.json")).again], ["first", "first", undefined]);
  await swap("--from", "scenes", "--mix", "balanced"); const { agentOf } = await import(path.join(root, "tools/lib/agent.mjs"));
  is("a better one is, and the Studio says so", [twice().kept, J(D("chapters", "C2", "scenes.json")).scenes.find((s) => s.id === "C2-S8").visual, agentOf(dir).again.map((g) => [g.chapter, g.kept, g.rows[0].kind, g.rows[0].second < g.rows[0].first])], ["second", "archive_photo", [["C2", "second", "cards", true]]]);
  { const at = D("runs", "requests"), asked = fs.readdirSync(at).filter((d) => !d.startsWith("_")).sort().flatMap((d) => fs.readdirSync(path.join(at, d)).map((f) => path.join(at, d, f))), last = (stage) => fs.readFileSync(asked.filter((f) => f.endsWith(`${stage}.json`)).at(-1), "utf8"), [one, two] = ["scenes-C1", "scenes-C2"].map(last);
    is("a chapter hears who was met before it, and the last one that it ends the film", [/introduced these people before this chapter/.test(one), /introduced these people before this chapter/.test(two), /This is the end of the film/.test(one), /This is the end of the film/.test(two)], [false, J(D("outline.json")).cast?.length > 0, false, true]); }
  // Quoted words without their page are a reason too, and the plan that has the page is taken, nearer to the target or not.
  { const files = ["polished.json", "scenes.json", "scenes.first.json", "story.json"].map((f) => D("chapters", "C2", f)), was = files.map((f) => fs.readFileSync(f));
    for (const f of [files[0], files[3]]) { const p = J(f); for (const l of p.lines.filter((x) => x.id === "C2-L1")) { l.text += " It was signed away 'in perpetuity'."; l.fact_ids = [...l.fact_ids, "F3"]; } W(f, p); }
    const log = String(await swap("--from", "scenes", "--mix", "balanced") ?? ""), now = J(files[1]).scenes.find((s) => s.id === "C2-S9"); is("a chapter that quotes without the page is planned once more, with the list", [now?.visual, now?.quote, /quoted 1 time without the page on screen.*Now every quotation has its page/.test(log)], ["document", "in perpetuity", true]);
    files.forEach((f, i) => fs.writeFileSync(f, was[i])); }
  fs.rmSync(D("chapters", "C2", "scenes.json")); const paid = only("scenes"); await swap(); is("a run that stopped between the two pays only for the second", only("scenes") - paid, 1);
  // A script that was finished before this check existed is never rewritten by it.
  const words = fs.readFileSync(D("lines.json"), "utf8"); for (const f of ["story.json", "chapters/C2/scenes.json"]) fs.rmSync(D(f)); const before = only("story-view"); await agent("--max-usd", "50");
  is("a finished script is not read again unasked", [only("story-view"), fs.readFileSync(D("lines.json"), "utf8") === words], [before, true]);
  const said = await sh("node", [path.join(root, "tools/script-agent/story.mjs"), "--project", dir], { env: { ...env, SELFTEST_DIR: dir, SELFTEST_STORY: "1" } });
  is("run alone it lists and changes nothing", [/No line was changed/.test(said), J(D("story.json")).gaps.length > 0, fs.readFileSync(D("lines.json"), "utf8") === words], [true, true, true]);
  await sh("node", [path.join(root, "tools/status.mjs"), "--project", dir, "--json"], { env: { ...env, SELFTEST_DIR: dir } });
  is("what is missing is on the status page, and yours to tick off", J(D("runs", "state.json")).todo.filter((t) => /^Story, /.test(t.text)).every((t) => t.done && !t.step) && J(D("runs", "state.json")).todo.some((t) => /^Story, /.test(t.text)));
  is("nothing here asked for the internet", requests("BLOCKED", dir), []);
}

// A fourth copy, for which the archives have film: what may be called what, where it goes, and what is shown of it.
async function realFilm() {
  const { licenceOf, doubts, unfit, settleFilm, fitFilm, chapterOf } = await import(path.join(root, "tools/lib/archive-film.mjs")), rank = (x) => licenceOf(x, 2026).rank, pd = "http://creativecommons.org/publicdomain/zero/1.0/";
  is("rights: a known collection, the National Archives and great age hold; an uploader's word does not", [{ collection: "prelinger", licenseurl: pd }, { collection: ["usgovfilms"], creator: "National Archives", year: 1944 }, { collection: "opensource_movies", year: 1930 }, { collection: "opensource_movies", year: 1931, licenseurl: pd }, { collection: "opensource_movies", year: 1931 }, { licenseurl: "https://creativecommons.org/licenses/by-nc/4.0/", year: 1910 }].map(rank), [0, 0.5, 0.7, 2, 9, 9]);
  is("sound in 1912 and colour put in by software are doubted", [doubts({ year: 1912, sound: "Sd" }), doubts({ year: 1912, sound: "Si", color: "B&W" }), doubts({ year: 1914, title: "Canal, restored", id: "x-s-ai-1910s" }), doubts({ year: 1914, title: "Main street, Spain" })].map(Boolean), [true, false, true, false]);
  const c = (title, year, more = {}) => ({ title, year, url: title, page: title, rank: 0, licence: "Public domain", mb: 20, seconds: 60, description: "", ...more }), T = (found, year = 1903) => [{ id: "T1", subject: "x", year, years: [1898, 1910], line_ids: ["L1"], query: "x", found }], R = (film, shows, quote, place = "", name = "") => ({ subject: "T1", film, shows, quote, place, name, what: "w" });
  const told = settleFilm(T([c("Ships at Colon", 1903), c("Ships at Colon again", 1899), c("Ships at Colon later", 1908), c("No date here", null), c("Too late by far", 1920)]), [R(0, "event", "ships at colon", "Colon"), R(1, "event", "ships at colon", "Havana"), R(2, "period", "ships at colon"), R(3, "event", "no date"), R(4, "period", "too late")]);
  is("only film made then is the event; other film says its year, and a place only the catalogue names", told.films.map((f) => [f.kind, f.label]), [["event", "Filmed in 1903"], ["period", "Period film, 1899"]]);
  is("the rest is left out, with the reason", told.left_out.map((x) => x.why), ["two better ones were found", "the catalogue gives no date", "made in 1920, outside 1898 to 1910"]);
  const both = T([c("The canal, 1901", 1904), c("Ships", 1905, { description: "Ships at the countryside of Gatun" }), c("The canal, 1890", 1905)]); both.push({ ...both[0], id: "T2", line_ids: ["L2"], found: [both[0].found[1]] });
  const shared = settleFilm(both, [R(0, "event", "the canal 1901"), R(1, "period", "ships at the countryside", "the countryside of Gatun"), R(2, "period", "the canal 1890"), { ...R(0, "period", "ships at the countryside", "Gatun"), subject: "T2" }]);
  is("a film with two years gives both and is never the event; a description is no place", shared.films.map((f) => f.label), ["Period film, 1901 to 1904", "Period film, 1905"]);
  is("one that suits two subjects is kept once, for the lines of both", [shared.films[1].line_ids, shared.none, shared.left_out.map((x) => x.why)], [["L1", "L2"], [], ["its title says 1890 and its date 1905"]]);
  const { near } = await import(path.join(root, "tools/lib/archive-film.mjs")); is("a film whose record never speaks of it is not read", [near(c("Canal at Panama", 1912), ["Panama Canal"]), near(c("State of the Union", 2010), ["Panama Canal", "Canal Zone"])], [true, false]);
  is("a film too big to fetch, or too small to see, is left out", [unfit(c("a", 1903, { mb: 900 }), null), unfit(c("a", 1903, { height: 120 }), null)].every(Boolean));
  const shares = { "3d": 50, photos: 40, footage: 10 }; is("the target for film is what the archives can fill, and the rest goes to the others", [fitFilm({ shares }, [{ shots: 1 }], 700).shares, fitFilm({ shares }, [], 700).shares.footage, fitFilm({ shares }, [{ shots: 10 }], 700).shares], [{ "3d": 55, photos: 44, footage: 1 }, 0, shares]);
  const { filmPlaced } = await import(path.join(root, "tools/lib/archive-film.mjs")), roomy = fitFilm({ shares }, [{ shots: 90 }], 700);
  is("the room film does not use goes back to the others, and it never owes more than its own share", [filmPlaced(roomy, 14).shares, filmPlaced(roomy, 3).shares, filmPlaced(roomy, 60).shares, filmPlaced({ shares }, 3).shares], [{ "3d": 47.8, photos: 38.2, footage: 14 }, shares, roomy.shares, shares]);
  is("where there is more real film, it gets up to twice its share, unless you named one", [fitFilm({ shares }, [{ shots: 15 }], 700).shares, fitFilm({ shares }, [{ shots: 90 }], 700).shares.footage, fitFilm({ shares, set: { footage: 10 } }, [{ shots: 90 }], 700).shares], [{ "3d": 47.2, photos: 37.8, footage: 15 }, 20, shares]);
  is("a film is offered to one chapter only", chapterOf({ line_ids: ["L1", "L2", "L3"] }, [{ id: "L1", chapter: "C1" }, { id: "L2", chapter: "C2" }, { id: "L3", chapter: "C2" }]), "C2");

  // Europe's archives, in a program of its own so that the stand-in answers.
  const eu = async (key) => { const at = path.join(tmp, "europeana"); fs.mkdirSync(at, { recursive: true }); const was = requests("europeana", at).length;
    const out = await sh("node", ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/lib/archive-film.mjs")).href)}); const found = await m.europeana("Panama kanaal", [1910, 1916]); console.log("=>" + JSON.stringify({ found: found.map((c) => ({ ...c, unfit: m.unfit(c, [1910, 1916]) })), lost: m.net.lost, sources: m.sources() }));`], { env: { ...env, SELFTEST_DIR: at, EUROPEANA_API_KEY: key } });
    return { ...JSON.parse(out.split("=>")[1]), out, asked: requests("europeana", at).slice(was), hosts: requests("film-host", at) }; };
  const [off, bad, on] = [await eu(""), await eu("wrong"), await eu("test-key")], good = on.found[0];
  is("without a key Europe is not searched, and it does not claim to be", [off.asked.length, off.lost, off.sources], [0, 0, ["Internet Archive", "Wikimedia Commons"]]);
  is("a refused key is said, not taken for nothing found", [bad.found.length, bad.lost, /refused.*Check its key/.test(bad.out), bad.out.includes("wrong"), bad.asked.length], [0, 1, true, false, 1]);
  is("a European film comes with its rights, size, length and archive", [good.title, good.year, good.licence, good.rank, good.mb, good.seconds, good.creator, good.page, good.unfit], ["Opening van het kanaal", 1914, "CC BY-SA 3.0", 1, 20, 90, "Test Filmarchief", "https://www.europeana.eu/item/1/good", ""]);
  const of = (title) => on.found.find((c) => c.title === title) ?? {};
  is("what its record leaves out is looked for: the size at its host, the date in the record", [of("Zonder maat").mb, of("Zonder maat").unfit, of("Weeknummer 14-33").year, of("Weeknummer 14-33").description], [30, "", 1914, "Ships pass through the locks Schepen varen door de sluizen"]);
  is("an archive that wants no programs is not asked for its files, and you are told", [of("Weeknummer 14-33").by_hand, of("Weeknummer 14-33").unfit, on.hosts.filter((r) => r.host.startsWith("closed")).map((r) => r.path), good.by_hand], [true, "", ["/robots.txt"], undefined]);
  is("one with several dates is not used; a page, a closed licence and other years are not offered", [on.found.length, of("Het kanaal").unfit], [4, "the catalogue gives several dates (1914, 1998)"]);
  is("it asks only for free film, with the key in no address", [on.asked[0].q, on.asked[0].query, on.asked.some((r) => r.keyInAddress)], [["TYPE:VIDEO", "YEAR:[1910 TO 1916]"], "panama AND kanaal", false]);
  const what = (name, place = "Gatun") => settleFilm(T([c("Canal locks at Gatun", 1905)]), [R(0, "period", "locks at gatun", place, name)]).films[0].label;
  is("period film says what it really shows, in the catalogue's words only", [what("canal locks"), what("Locks at Gatun"), what("the opening day"), what("canal locks", ""), what("")], ["Period film: canal locks, Gatun, 1905", "Period film: Locks at Gatun, 1905", "Period film, Gatun, 1905", "Period film: canal locks, 1905", "Period film, Gatun, 1905"]);
  // Commons too busy at first, and free when it is asked once more.
  const at2 = path.join(tmp, "busy"); fs.mkdirSync(at2); const late = await sh("node", ["--input-type=module", "-e", `const { findFilm } = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/script-agent/film.mjs")).href)}); const give = { subjects: [{ subject: "x", line_ids: ["L1"], year: null, years: [1910, 1916], queries: ["canal work"] }], read: [] }; let found; const r = await findFilm({ topic: "t", lines: [{ id: "L1", text: "t" }], facts: [], want: 1, once: async (n, make) => give[n] ?? (found = await make()) }); console.log("=>" + JSON.stringify([found.lost, found.by.T1.map((f) => f.title), r.lost ?? 0]));`], { env: { ...env, SELFTEST_DIR: at2, SELFTEST_FILM: "late" } });
  is("a search Commons had no time for is made again", JSON.parse(late.split("=>")[1]), [0, ["Canal at work, 1912"], 0]);
  { const old = [{ id: "A1", film: { url: "Ships 1905" } }, { id: "A3", film: { url: "Ships 1906" } }], all3 = [c("New ships", 1904), c("Ships 1905", 1905), c("Ships 1906", 1906)], line = (i, q) => R(i, "period", q);
    is("films found later get names of their own; the old ones keep theirs", settleFilm([{ ...T(all3)[0], id: "T1" }, { ...T([all3[2]])[0], id: "T2" }], [line(0, "new ships"), line(1, "ships 1905"), { ...line(0, "ships 1906"), subject: "T2" }], old).films.map((f) => [f.film.title, f.id]), [["New ships", "A4"], ["Ships 1905", "A1"], ["Ships 1906", "A3"]]); }
  const { allowed } = await import(path.join(root, "tools/lib/archive-film.mjs")), says = "User-agent: Other\nDisallow: /\n\nUser-agent: x\nUser-agent: *\nAllow: /files/free/\nDisallow: /files/ # no\nDisallow: /*?q=\nDisallow: /end$\n";
  is("robots.txt is read as it is meant", ["/media/1", "/files/a.mp4", "/files/free/a.mp4", "/media?q=x", "/end", "/ending"].map((p) => allowed(says, p)), [true, false, true, false, false, true]);

  const dir = `${tmp}-4`, D = (...a) => path.join(dir, ...a), e4 = { env: { ...env, SELFTEST_DIR: dir, SELFTEST_FILM: "1" } }, only = (stage) => requests("claude", dir).filter((r) => r.stage === stage).length; fs.mkdirSync(dir);
  const agent = (...extra) => sh("node", [path.join(root, "tools/script-agent/run.mjs"), "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", dir, "--mix", "3d=15,footage=25,photos=25,maps=10,documents=10,data=10,quotes=5", "--max-usd", "50", ...extra], e4), run = (file, ...a) => sh("node", [path.join(root, "tools", file), ...a, "--project", dir], e4);
  W(D("film.json"), { chapter_cards: "opening" }); // the film's own settings, which are something else
  const said = await agent(), film = J(D("archive-film.json")), by = () => Object.fromEntries(J(D("scenes.json")).scenes.map((s) => [s.id, s])), order = requests("claude", dir).map((r) => r.stage);
  is("film is looked for before any shot is planned", [order.indexOf("film") < order.indexOf("scenes"), only("film"), only("film-read")], [true, 1, 1]);
  is("what was found, and as what", film.films.map((f) => [f.id, f.label, f.film.title, f.line_ids, f.shots]), [["A1", "Filmed in 1914", "Opening of the Panama Canal", ["C2-L5"], 3], ["A2", "Period film: canal locks, Gatun, 1912", "Panama Canal locks", ["C2-L5"], 1]]);
  is("acted, unproven and wrongly dated film is left out", film.left_out.map((x) => x.title).sort(), ["Panama Canal with narration", "Panama Canal, rare", "Scenes", "The battle of the canal"]);
  is("it says where it looked", film.sources, ["Internet Archive", "Wikimedia Commons"]);
  is("an archive that did not answer is not called empty", [film.lost > 0, /got no answer/.test(said)], [true, true]);
  is("a shot plays what was found, and one that does not exist becomes a photo", [by()["C2-S6"].footage_film, by()["C2-S6"].visual, by()["C2-S8"].visual], ["A1", "archive_photo", "archive_photo"]);
  is("what is left over goes to one more shot, once", [by()["C2-S8"].footage_film, by()["C1-S2"].footage_film], ["A2", undefined]);
  const { agentOf } = await import(path.join(root, "tools/lib/agent.mjs")); is("the Studio says where each film plays", agentOf(dir).film.found.map((f) => [f.kind, f.shots]), [["event", ["C2-S6"]], ["period", ["C2-S8"]]]);

  // Fetched after a yes: the found film itself, its label, and two shots of one reel that show different parts of it.
  const all = J(D("scenes.json")); all.scenes.find((s) => s.id === "C2-S3").visual = "archive_photo"; Object.assign(all.scenes.find((s) => s.id === "C2-S3"), { footage_film: "A1", footage_query: "x", footage_years: [1910, 1916] }); W(D("scenes.json"), all);
  const asked = requests("archive", dir).length; await run("assets/footage.mjs"); is("film that was found already is not searched for again", requests("archive", dir).length, asked);
  is("no film comes without a yes", await refused(() => run("assets/footage.mjs", "--download"), /approve/), true);
  execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x240:r=10:d=70", "-pix_fmt", "yuv420p", D("reel.mp4")]);
  W(D("assets", "assets.json"), { "C2-S8": { images: ["p.jpg"] }, "C1-S2": { images: ["p.jpg"] } }); fs.writeFileSync(D("assets", "CREDITS.md"), "# Credits\n\n- C2-S8: A photo. https://example.org/photo\n");
  await run("approve.mjs", "film", "--yes"); await run("assets/footage.mjs", "--download"); const credited = fs.readFileSync(D("assets", "CREDITS.md"), "utf8");
  is("a photo another shot still shows keeps its credit when film takes its place", credited.match(/^- C2-S8: [^.]*/gm), ["- C2-S8: A photo", "- C2-S8: Panama Canal locks (1912)"]);
  const got = J(D("assets", "assets.json")), cut = (id) => J(D("assets", "footage.json"))[id].cut, [p, q] = ["C2-S3", "C2-S6"].map(cut);
  is("period film keeps its label", [got["C2-S8"].film_label, got["C2-S6"].film_label], ["Period film: canal locks, Gatun, 1912", "Filmed in 1914"]);
  is("one reel is fetched once, and no part of it is shown twice", [requests("download", dir).filter((r) => /opening/.test(r.file)).length, p.start + p.seconds <= q.start || q.start + q.seconds <= p.start], [1, true]);

  // Film its archive will not give to a program: nothing to approve or fetch, and it is used once you have put it there.
  const kept = J(D("archive-film.json")); kept.films.find((f) => f.id === "A2").film.by_hand = true; W(D("archive-film.json"), kept); for (const f of ["C2-S8.src.mp4", "C2-S8.mp4"]) fs.rmSync(D("assets", "footage", f));
  await run("assets/footage.mjs"); const fetched = requests("download", dir).length, told2 = await run("assets/footage.mjs", "--download", "--only", "C2-S8");
  is("such film is left for you to download, with where to save it", [/download it yourself from .*C2-S8\.src\.mp4/.test(told2), requests("download", dir).length === fetched, fs.existsSync(D("assets", "footage", "C2-S8.mp4"))], [true, true, false]);
  fs.copyFileSync(D("reel.mp4"), D("assets", "footage", "C2-S8.src.mp4")); await run("assets/footage.mjs", "--download", "--only", "C2-S8"); is("and is used once it is there", fs.existsSync(D("assets", "footage", "C2-S8.mp4")));
  is("and fetching again writes no credit twice", fs.readFileSync(D("assets", "CREDITS.md"), "utf8").match(/^- C2-S8: /gm).length, 2);

  // A film planned before this step existed goes on as it was.
  fs.rmSync(D("archive-film.json")); const before = only("film"); await agent("--from", "target"); is("a film planned before this is left alone", [only("film"), fs.existsSync(D("archive-film.json")), J(D("film.json"))], [before, false, { chapter_cards: "opening" }]);
  is("nothing here asked for the internet", requests("BLOCKED", dir), []);
}

// A fifth copy, whose archives are busy: the shots wait, the search is made again, and nothing is paid for twice.
async function busyFilm() {
  const dir = `${tmp}-5`, D = (...a) => path.join(dir, ...a); fs.mkdirSync(dir);
  const go = (at, film, ...extra) => sh("node", [path.join(root, "tools/script-agent/run.mjs"), "--stock-sets", "--topic", TOPIC, "--minutes", "2", "--out", at, "--max-usd", "50", ...extra], { env: { ...env, SELFTEST_DIR: at, SELFTEST_FILM: film } }), only = (stage, at = dir) => requests("claude", at).filter((r) => r.stage === stage).length;
  const { filmWait } = await import(path.join(root, "tools/lib/archive-film.mjs")), { agentOf } = await import(path.join(root, "tools/lib/agent.mjs"));
  // An archive that stays busy: it is left alone after two, the others are still asked, and nobody calls the subject empty.
  const at3 = `${tmp}-5c`; fs.mkdirSync(at3); const never = sh("node", ["--input-type=module", "-e", `const { findFilm } = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/script-agent/film.mjs")).href)}); const give = { subjects: [{ subject: "x", line_ids: ["L1"], year: null, years: [1910, 1916], queries: ["canal work", "canal dig", "canal ship"] }, { subject: "y", line_ids: ["L1"], year: null, years: [1910, 1916], queries: ["canal town"] }] }; const r = await findFilm({ topic: "t", lines: [{ id: "L1", text: "t" }], facts: [], want: 1, once: async (n, make) => give[n] ?? make() }); console.log("=>" + JSON.stringify([r.waiting, r.lost, r.none.map((n) => [n.subject, n.why, n.waiting])]));`], { env: { ...env, SELFTEST_DIR: at3, SELFTEST_FILM: "hold" } }), w = (subject, query) => ({ subject, query, source: "Wikimedia Commons" });
  is("shots are not planned while the archives have not answered", [await refused(() => go(dir, "hold"), /Stopped before the shot plan: .*The canal opening/), only("scenes"), filmWait(dir)], [true, 0, { subjects: ["The canal opening"], searches: 1 }]);
  is("the same command asks again, and stops again", [await refused(() => go(dir, "hold"), /Stopped before the shot plan/), only("film"), only("research")], [true, 1, 2]);
  const on = `${dir}b`; fs.cpSync(dir, on, { recursive: true });
  await go(on, "hold", "--from", "scenes", "--go-on"); is("you can go on without an answer", [only("scenes", on) > 0, J(path.join(on, "archive-film.json")).went_on, filmWait(on), agentOf(on).film.paused], [true, true, null, false]);
  await go(dir, "late", "--film-again"); const film = J(D("archive-film.json"));
  is("asked again, it answers: only the new film is read, and no shot is planned", [film.films.map((f) => [f.id, f.film.title]), film.lost, film.waiting, only("film"), only("film-read"), only("scenes"), filmWait(dir)], [[["A1", "Canal at work, 1912"]], undefined, undefined, 1, 1, 0, null]);
  const asked = requests("commons", dir).length; is("then there is nothing left to ask", [/nothing to ask again/.test(await go(dir, "late", "--film-again")), requests("commons", dir).length], [true, asked]);
  const plan = fs.readFileSync(path.join(on, "scenes.json"), "utf8"); await go(on, "late", "--film-again"); const a = agentOf(on).film;
  is("film found after the shots are planned changes none of them, and is offered", [fs.readFileSync(path.join(on, "scenes.json"), "utf8") === plan, a.found.length, a.late, a.lost], [true, 1, 1, 0]);
  is("a search without an answer is kept, and is not the same as nothing found", JSON.parse((await never).split("=>")[1]), [[w("T1", "canal work"), w("T1", "canal dig"), w("T1", "canal ship"), w("T2", "canal town")], 4, [["x", "not known yet: 3 of its searches got no answer", 3], ["y", "not known yet: 1 of its searches got no answer", 1]]]);
  is("a busy archive is left alone after two, while the other is asked everything", [requests("commons", at3).length, requests("archive", at3).length], [10, 8]);
  const at4 = path.join(tmp, "slow"); fs.mkdirSync(at4); const told = await sh("node", ["--input-type=module", "-e", `const { askAgain } = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/lib/archive-film.mjs")).href)}); const w = ["a b", "c d", "e f"].map((query) => ({ query, source: "Wikimedia Commons", years: null })); console.log("=>" + (await askAgain(w, () => {}, [0, 0, 0])).length);`], { env: { ...env, SELFTEST_DIR: at4, SELFTEST_FILM: "slow" } });
  is("an archive that says we ask too much is asked once, and then left alone", [told.split("=>")[1].trim(), requests("commons", at4).length], ["3", 1]);
  // Its search refuses, and its lists by subject answer: read under the name Commons files by, and told apart from a search.
  const lists = async (film) => { const at = path.join(tmp, film); fs.mkdirSync(at); const out = await sh("node", ["--input-type=module", "-e", `const { findFilm } = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/script-agent/film.mjs")).href)}); const s = (subject, queries) => ({ subject, line_ids: ["L1"], year: null, years: [1910, 1916], queries }), give = { subjects: [s("x", ["digging ships"]), s("y", ["nobody filed"])], read: [{ subject: "T1", film: 0, shows: "period", quote: "Videos of the Panama Canal", place: "", name: "", what: "w" }] }; let found; const r = await findFilm({ topic: "t", lines: [{ id: "L1", text: "t" }], facts: [], want: 1, once: async (n, make) => give[n] ?? (found = await make()) }); console.log("=>" + JSON.stringify({ all: found.by.T1.map((f) => [f.title, f.filed]), r }));`], { env: { ...env, SELFTEST_DIR: at, SELFTEST_FILM: film } }); return { ...JSON.parse(out.split("=>")[1]), asked: requests("commons-lists", at), blocked: requests("BLOCKED", at) }; };
  const [read, cut] = await Promise.all([lists("lists"), lists("lists-stop")]);
  is("when the search of Commons refuses, its lists by subject are read", [read.all, read.r.films.map((f) => f.film.title), read.blocked], [[["Scavo del canale, 1913", "Videos of the Panama Canal"]], ["Scavo del canale, 1913"], []]);
  is("which is told apart from a search, and does not hold up the shots", [read.r.listed, read.r.waiting, read.r.lost, read.r.none], [[w("T1", "digging ships"), w("T2", "nobody filed")], undefined, undefined, [{ subject: "y", why: "nothing in the lists of Wikimedia Commons, whose search did not answer, or in the other archives" }]]);
  is("a list is read once, and lists that do not exist are not opened", read.asked.filter((r) => r.list).map((r) => r.list), ["Videos of the Panama Canal", "Panama Canal"]);
  is("Commons asking us to stop ends it at once, and the searches still wait", [cut.asked.length, cut.r.waiting.length, cut.r.listed], [2, 2, undefined]);
  is("a film that never looked has nothing to ask again", await refused(() => go(tmp, "late", "--film-again"), /./), true);
  is("nothing here asked for the internet", [...requests("BLOCKED", dir), ...requests("BLOCKED", on)], []);
  fs.rmSync(on, { recursive: true, force: true });
}

// The US National Archives: found by rule, and nothing of what they say is kept.
async function usArchives() {
  const at = path.join(tmp, "us-archives"), S = (f) => path.join(at, f), my = { env: { ...env, SELFTEST_DIR: at, NATIONAL_ARCHIVES_API_KEY: "test-key" } }, go = (file, ...a) => sh("node", [path.join(root, "tools/assets", file), "--project", at, ...a], my); fs.mkdirSync(at);
  W(S("scenes.json"), { scenes: [{ id: "C1-S1", line_id: "L1", visual: "archive_photo", asset_query: "John Hay portrait 1903", asset_needed: "x", footage_query: "John Hay", footage_years: [1900, 1910] }] });
  const said = await go("search.mjs", "--archives"), found = () => J(S("assets/candidates.json"))["C1-S1"].found, plan = () => J(S("assets/plan.json"))["C1-S1"];
  is("a photo of the US National Archives is kept as a number and an address", found(), [{ kind: "photo", source: "US National Archives", naid: 1, title: "National Archives Identifier 1", page: "https://catalog.archives.gov/id/1", url: "https://catalog.archives.gov/id/1", licence: "No known restrictions", by_hand: true }]);
  is("you pick it, not the search", plan().pick, null);
  is("their notice is shown", /not endorsed or certified by the National Archives/.test(said), true);
  W(S("assets/plan.json"), { "C1-S1": { pick: 0, manual: true } });
  const again = await go("search.mjs"); is("your pick follows its picture when other finds come before it", [found().length > 1, found()[plan().pick].naid], [true, 1]);
  is("a file of theirs is left for you to save, with where to put it", /Save the picture from https:\/\/catalog\.archives\.gov\/id\/1 as .*C1-S1\.jpg/.test(await go("search.mjs", "--download")), true);
  is("and is not fetched", requests("download", at).length, 0);
  fs.copyFileSync(P("photo.jpg"), S("assets/C1-S1.jpg")); await go("search.mjs", "--download");
  is("saved by you, it is used and credited", J(S("assets/assets.json"))["C1-S1"], { images: ["C1-S1.jpg"], credit: "National Archives Identifier 1. US National Archives, No known restrictions" });
  const film = await go("footage.mjs"), f = J(S("assets/footage.json"))["C1-S1"]; is("film of theirs is listed the same way, and picked by you", [f.found.map((c) => c.naid), f.pick], [[11], null]);
  const files = fs.readdirSync(at, { recursive: true }).filter((n) => fs.statSync(S(n)).isFile() && !/\.jpg$/.test(n)); is("nothing they say is written down or printed", [files.filter((n) => /zebra/i.test(fs.readFileSync(S(n), "utf8"))), /zebra/i.test(said + again + film)], [[], false]);
  const look = JSON.parse((await sh("node", ["--input-type=module", "-e", `const m = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/lib/national-archives.mjs")).href)}); console.log(JSON.stringify([await m.lookUp([{ naid: 1, kind: "photo" }]), await m.lookUp([{ naid: 1, kind: "photo" }], ""), await m.searchArchives("John Hay", { key: "", fits: () => 1 })]));`], my)).trim());
  is("a page that is open can ask for the words again, of those records only", [Object.keys(look[0]), look[0][1].title, look[0][1].thumb], [["1"], "John Hay, zebra", "https://catalog.archives.gov/zebra/1.jpg"]); is("without a key nothing is asked", look.slice(1), [{}, []]);
  const asked = requests("us-archives", at); is("the key goes as a header, never in an address", [asked.every((r) => r.key), asked.some((r) => r.keyInAddress), requests("BLOCKED", at)], [true, false, []]);
}

// Another picture is picked after one was downloaded: the file and the credit change together, or neither does.
async function changedPick() {
  const at = path.join(tmp, "changed-pick"), S = (f) => path.join(at, f), my = { env: { ...env, SELFTEST_DIR: at } }, go = (file, ...a) => sh("node", [path.join(root, "tools", file), ...a, "--project", at], my); fs.mkdirSync(S("assets"), { recursive: true });
  const photo = (name, ext = "jpg") => ({ title: `${name}.${ext}`, source: "Wikimedia Commons", artist: name, licence: "Public domain", url: `https://upload.wikimedia.org/${name}.${ext}`, page: `https://commons.wikimedia.org/wiki/${name}`, bytes: 1000 }), theirs = { ...photo("Theirs"), url: "https://catalog.archives.gov/id/1", page: "https://catalog.archives.gov/id/1", source: "US National Archives", naid: 1, by_hand: true };
  W(S("scenes.json"), { scenes: [{ id: "C1-S1", line_id: "L1", visual: "archive_photo", asset_query: "x", asset_needed: "x" }] }); W(S("assets/candidates.json"), { "C1-S1": { found: [photo("Ann"), photo("Bob"), photo("Cy", "png"), theirs] } }); W(S("assets/plan.json"), { "C1-S1": { pick: 0 } }); fs.copyFileSync(P("photo.jpg"), S("photo.jpg"));
  const pick = (n) => W(S("assets/plan.json"), { "C1-S1": { ...J(S("assets/plan.json"))["C1-S1"], pick: n } }), yes = () => go("approve.mjs", "pictures", "--yes"), get = () => go("assets/search.mjs", "--download"), shown = () => J(S("assets/assets.json"))["C1-S1"], fetched = () => requests("download", at).map((r) => r.file), credits = () => fs.readFileSync(S("assets/CREDITS.md"), "utf8").match(/wiki\/\w+|id\/1/g);
  await yes(); await get(); pick(1);
  const refused = await get().then(() => "", (e) => e.message); is("another pick is not fetched before you approve it", [/approve/i.test(refused), fetched(), shown().credit.slice(0, 4)], [true, ["Ann.jpg"], "Ann."]);
  await yes(); await get(); is("once approved, the new picture takes the place of the old one, with its own credit", [fetched(), shown(), credits()], [["Ann.jpg", "Bob.jpg"], { images: ["C1-S1.jpg"], credit: "Bob. Public domain, via Wikimedia Commons" }, ["wiki/Bob"]]);
  await get(); is("the same pick is not fetched twice", fetched().length, 2);
  pick(2); await yes(); await get(); is("so it does when it is another kind of file", [fetched()[2], shown().images], ["Cy.png", ["C1-S1.png"]]);
  pick(3); const wait = await get(); is("the old file is never credited to a picture you still have to save yourself", [/still the earlier picture/.test(wait), shown().credit.slice(0, 3), credits()], [true, "Cy.", ["wiki/Cy"]]);
  fs.appendFileSync(S("assets/C1-S1.png"), "new"); await get(); is("saved over the old one, it is used", [credits(), fetched().length], [["id/1"], 3]);
  const old = J(S("assets/plan.json")); delete old["C1-S1"].got; old["C1-S1"].pick = 0; W(S("assets/plan.json"), old); is("a film from before this is told by its credits", (await import(path.join(root, "tools/lib/approvals.mjs"))).picturesWaiting(at).map((w) => w.title), ["Ann.jpg"]);
}

// The photo search of Commons refuses, and its lists by subject answer.
async function busyPhotos() {
  const run = async (mode) => {
    const at = path.join(tmp, `photos-${mode}`), S = (f) => path.join(at, f), shot = (id, asset_query, asset_needed = asset_query) => ({ id, line_id: "L1", visual: "archive_photo", asset_query, asset_needed }); fs.mkdirSync(at);
    W(S("scenes.json"), { scenes: [shot("C1-S1", "John Hay portrait 1903"), shot("C1-S2", "Sir Paul Reed engineer"), shot("C1-S3", "steam shovel Culebra Cut 1912"), shot("C1-S4", "Thomas Grey"), shot("C1-S5", "John Hay portrait 1903"), shot("C1-S6", "John Hay", "John Hay, 1950"), shot("C1-S7", "John Hay Bogota 1903"), shot("C1-S8", "Gatun Locks 1912")] });
    const said = await sh("node", [path.join(root, "tools/assets/search.mjs"), "--project", at], { env: { ...env, SELFTEST_DIR: at, SELFTEST_PHOTO: mode } }), c = Object.fromEntries(Object.entries(J(S("assets/candidates.json"))).sort(([a], [b]) => a.localeCompare(b)));
    return { said, c, titles: Object.values(c).map((x) => x.found.map((f) => f.title)), marks: Object.values(c).map((x) => (x.waiting ? "waits" : x.listed ? "lists" : "")), asked: requests("photo-lists", at), searches: requests("commons", at).length, blocked: requests("BLOCKED", at), page: fs.readFileSync(S("assets/review.html"), "utf8") };
  };
  const [read, cut, much] = await Promise.all([run("lists"), run("stop"), run("much")]), opened = read.asked.filter((r) => r.list).map((r) => r.list);
  is("when the photo search of Commons refuses, its lists by subject are read", [read.titles[0], read.titles[4], read.marks], [["John Hay, 1903.jpg"], ["John Hay, 1903.jpg"], Array(8).fill("lists")]);
  is("a list that holds little leads to the lists under it", read.c["C1-S8"].found.map((f) => [f.title, f.filed]), [["Gatun Locks, 1912.jpg", "Building of Gatun Locks"]]);
  is("nor is a photo from another time, or one without the other name that was asked for", [read.titles[5], read.titles[6]], [[], []]);
  is("a photo from a list says which, and has to show most of what was asked", [read.c["C1-S3"].found.map((f) => [f.title, f.filed]), /In the list: Culebra Cut in 1912/.test(read.page)], [[["Steam shovel at work.jpg", "Culebra Cut in 1912"]], true]);
  is("a man of the same name is not taken for the one asked for", [read.titles[1], read.titles[3], opened.sort()], [[], [], ["Building of Gatun Locks", "Culebra Cut", "Culebra Cut in 1912", "Gatun Locks", "John Hay"]]);
  is("after two searches without an answer the photo search is left alone", read.searches <= 12, true);
  is("a photo nobody could look up is not called missing", [cut.marks, cut.asked.length, /Not searched yet/.test(cut.page), /not "nothing found"/.test(cut.said)], [Array(8).fill("waits"), 2, true, true]);
  is("and one who asks too much does not ask for the lists either", [much.marks, much.asked.length], [Array(8).fill("waits"), 0]);
  is("looking for photos in the lists asks for nothing else", [...read.blocked, ...cut.blocked, ...much.blocked], []);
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
  a["C2-S6"].video = "footage/C2-S6.mp4"; a["C2-S6"].film_label = "Period film, Panama, 1913"; W(P("assets", "assets.json"), a);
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
  { const l = cap.lines.find((x) => x.id === "C1-L4"); is("a scrap of sound after a long silence is not taken for speech", l.end - l.start < l.text.length / 14 + 0.25); is("and no word is timed past its line", cap.lines.filter((x, i) => cap.words.some((w) => w.start >= x.start && w.start < x.end && w.end > x.end + 0.02)).map((x) => x.id), []); }
  const changed = lines.map((l) => (l.id === "C2-L7" ? { ...l, text: "One word did it." } : l)); W(P("lines.json"), changed);
  is("new words are not recorded before somebody has checked them", [await refused(() => tool("voice/run.mjs", ...args), /1 line nobody has fact-checked as they now read: C2-L7/), requests("elevenlabs").length], [true, lines.length]);
  await tool("script-agent/lines.mjs", "--project", project, "--right", "C2-L7", "--why", "It is the word in the treaty");
  is("an edit cancels that yes", [await refused(() => tool("voice/run.mjs", ...args), /script changed since you approved it/), requests("elevenlabs").length], [true, lines.length]);
  await approve("script"); await tool("voice/run.mjs", ...args);
  is("an edited line is the only one paid for again", requests("elevenlabs").slice(lines.length).map((r) => r.chars), ["One word did it.".length]);
  { const now = J(P("lines.json")), paid = requests("elevenlabs").length, after = () => { const c = J(P("audio", "captions.json")).lines, i = c.findIndex((x) => x.id === "C1-L1"); return +(c[i + 1].start - c[i].end).toFixed(2); }, usual = after();
    W(P("lines.json"), now.map((l) => (l.id === "C1-L1" ? { ...l, pause_after: 2 } : l))); await tool("voice/run.mjs", ...args); const longer = after(); W(P("lines.json"), now); await tool("voice/run.mjs", ...args);
    is("a line can be given a longer pause after it, for nothing, and it goes again", [usual, longer, after(), requests("elevenlabs").length - paid], [0.5, 2, 0.5, 0]); }
  W(P("lines.json"), lines); await tool("voice/run.mjs", ...args);
  is("a line recorded before is free", requests("elevenlabs").length, lines.length + 1);
  // The same words once more, for another reading, and back to the one before it.
  const paid = () => requests("elevenlabs").length, n0 = paid(), kept = () => fs.readdirSync(P("audio", ".cache", "takes")).filter((f) => f.endsWith(".mp3")).length, { lineKey, takesOf } = await import(path.join(root, "tools/lib/takes.mjs")), key = lineKey(J(P("audio", "captions.json")), lines[2].text), use = P("audio", ".cache", `${key}.mp3`);
  is("what a line costs again is said first", JSON.parse(await tool("voice/run.mjs", ...args, "--again", lines[2].id, "--dry-run", "--json")).todo, [lines[2].id]);
  is("recording again waits for your yes to the script too", [await refused(() => tool("voice/run.mjs", ...args, "--again", lines[2].id), /script changed since you approved it/), paid() - n0], [true, 0]); await approve("script");
  const firstTake = fs.readFileSync(use); await tool("voice/run.mjs", ...args, "--again", lines[2].id);
  is("only that line is paid for again, and what it had is kept", [paid() - n0, kept(), takesOf(P("audio"), key).map((t) => t.n)], [1, 1, [1]]);
  is("a take that is not there, or a line that is not, is refused", [await refused(() => tool("voice/run.mjs", ...args, "--take", `${lines[2].id}:9`), /not there any more/), await refused(() => tool("voice/run.mjs", ...args, "--again", "C9-L9"), /no line C9-L9/)], [true, true]);
  W(P("lines.json"), changed.map((l) => (l.id === "C2-L6" ? { ...l, text: "Never recorded." } : l))); is("going back to a take never pays for a changed line", [await refused(() => tool("voice/run.mjs", ...args, "--take", `${lines[2].id}:1`), /Record C2-L6 first/), paid() - n0], [true, 1]); W(P("lines.json"), lines);
  fs.writeFileSync(use, Buffer.concat([firstTake, Buffer.from("second")])); await tool("voice/run.mjs", ...args, "--take", `${lines[2].id}:1`);
  is("an earlier take comes back for free, and the other is kept", [fs.readFileSync(use).equals(firstTake), paid() - n0, takesOf(P("audio"), key).map((t) => t.n)], [true, 1, [2]]);
  return `${cap.duration.toFixed(0)} s of narration`;
}

let timeline;
const readTimeline = () => J(path.join(made[0], "timeline.json"));
const KINDS = { "C1-S1": "scene3d", "C1-S2": "archive_photo", "C1-S3": "map", "C1-S4": "title_card", "C2-CARD": "chapter_card", "C2-S1": "city", "C2-S2": "document", "C2-S3": "data_card", "C2-S4": "timeline", "C2-S5": "org_chart", "C2-S6": "footage", "C2-S7": "map", "C2-S8": "quote_card" };
async function plan() {
  W(P("film.json"), { chapter_cards: "skip-first" });   // this film has asked for cards, so that they are drawn too
  await tool("assemble/plan.mjs", "--remotion");
  timeline = readTimeline();
  const clip = Object.fromEntries(timeline.clips.map((c) => [c.id, c]));
  const { spokenYears } = await import(path.join(root, "tools/assemble/plan.mjs")), dated = { sc: { on_screen_text: ["1903: One", "1979: Two"] } };
  is("a date on a timeline waits until its year is said", [spokenYears("timeline", dated, (y) => (y === "1979" ? 3.7 : null)), spokenYears("timeline", dated, () => null), spokenYears("data_card", dated, () => 1)], [{ textAt: [null, 3.7] }, {}, {}]);
  is("a timeline does not stay bare while its first date is still to be said", [spokenYears("timeline", dated, (y) => (y === "1903" ? 6.8 : 7.4)), spokenYears("timeline", dated, (y) => (y === "1903" ? 1.9 : 7.4))], [{ textAt: [0.8, 7.4] }, { textAt: [1.9, 7.4] }]);
  is("the last picture is held after the last word", Math.round(10 * (timeline.durationInFrames / timeline.fps - J(P("audio", "captions.json")).duration - 3)) / 10, 3); // the other 3: the second chapter's card
  is("every shot is there, in its kind", Object.fromEntries(timeline.clips.map((c) => [c.id, c.visual])), KINDS);
  const { cardsOf, mustCredit, nameOf } = await import(path.join(root, "tools/lib/film.mjs")), { buildPlan } = await import(path.join(root, "tools/assemble/plan.mjs"));
  is("only what is free without a credit goes without", ["A. Public domain, via X", "CC0, via X", "No restrictions, via X", "B. CC BY 4.0, via X", "C. CC BY-SA 3.0, public domain in the US", "© Me", "Me. Mine", ""].map(mustCredit), [false, false, false, true, true, true, true, true]);
  { const f = timeline.clips.find((c) => c.visual === "footage"); is("period film says on screen that it is", f.footage.label, "Period film, Panama, 1913"); }
  is("a page or film by the same rule", ["P. Archive, Not in copyright. No known restrictions", "P, NOT_IN_COPYRIGHT", "P (public domain in the US)", "F. Prelinger Archives, Internet Archive", "Flag, drawn for this film", "P. US government work", "A Magazine (short excerpt, not public domain)", "A Magazine (short excerpt, quoted for comment)", "Post by A on X, May 1", "F. Public domain, says the uploader", "F. Licence not stated", "P. Internet Archive, check"].map(mustCredit), [false, false, false, false, false, false, true, true, true, true, true, true]);
  is("what it is, without where it was found", ["W. Author, A Book (1912), p. 27. Internet Archive, public domain", "A Train (1896). Wikimedia Commons, A Person. Public domain", "A Court, page 4. US government work", "Public domain, via Wikimedia Commons"].map((x) => nameOf(x)), ["W. Author, A Book (1912), p. 27", "A Train (1896)", "A Court, page 4", ""]);
  { const all = J(P("assets", "assets.json")), shown = timeline.clips.filter((c) => c.credit), out = timeline.clips.filter((c) => !c.credit && c.visual === "document" && all[c.id]?.credit);
    is("a free page shows no credit, and what needs one keeps it", [shown.every((c) => mustCredit(c.credit)), out.length > 0], [true, true]);
    // A page with no label of its own, and film with no tag, say what they are.
    const af = P("assets", "assets.json"), sf = P("scenes.json"), was = [af, sf].map((f) => [f, fs.readFileSync(f, "utf8")]), sc = J(sf), page = out[0].id, film = timeline.clips.find((c) => c.visual === "footage").id;
    all[page].credit = "A Treaty, page 9. Wikisource, Public domain"; all[film].credit = "Old Locks (1912). Internet Archive, public domain"; delete all[film].film_label; sc.scenes.find((s) => s.id === page).on_screen_text = ["\"some quoted words\""]; W(af, all); W(sf, sc);
    const again = async () => { await tool("assemble/plan.mjs", "--remotion"); const t = readTimeline(); return [page, film].map((id) => t.clips.find((c) => c.id === id)); }, [a1, b1] = await again();
    is("a page without a label says what it is, and so does film without a tag", [a1.text, a1.credit, b1.footage.label, b1.credit], [["\"some quoted words\"", "A Treaty, page 9"], "", "Old Locks (1912)", ""]);
    all[film].modern = true; W(af, all); { const f = (await again())[1].footage; is("film of today is marked as such, and is not tagged as if it were old", [b1.footage.modern, f.modern, f.label], [undefined, true, undefined]); }
    all[page].credit = "A Magazine, 1977 (short excerpt, quoted for comment)"; W(af, all); is("an excerpt is credited on the page itself", (await again())[0].credit, "A Magazine, 1977 (short excerpt, quoted for comment)");
    for (const [f, text] of was) fs.writeFileSync(f, text); await again(); }
  // No cards, but the music still has its moment: the first shot starts at once and the voice comes after the same pause.
  const o = buildPlan(project, { chapterCards: "opening" }), voiceAt = J(P("audio", "captions.json")).lines[0].start, n = o.clips.length;
  is("the opening plays over the first shot", [o.clips[0].sc.id, o.clips[0].start, Math.round(o.cap.lines[0].start - voiceAt), o.gaps.length], ["C1-S1", 0, 3, 1]);
  is("with no cards and no chapter titles", [n, o.clips.some((c) => c.card || c.chapter), o.chapterList.map((c) => c.start)[0], o.chapterList.length], [timeline.clips.length - 1, false, 0, 2]);
  { const every = buildPlan(project, { chapterCards: "all" }); is("a card in front of the first chapter too, if it is asked for", [every.clips[0].sc.id, every.gaps.length], ["C1-CARD", 2]); }
  W(P("film.json"), { chapter_cards: "opening" }); is("a film keeps its own choice, and a flag wins", [cardsOf(project), cardsOf(project, "none")], ["opening", "none"]); fs.rmSync(P("film.json")); is("the usual has no cards", cardsOf(project), "opening"); W(P("film.json"), { chapter_cards: "skip-first" });
  const words = J(P("audio", "captions.json")).words, sec = (c) => c.from / timeline.fps;
  const spoken = (phrase, pause) => { const w = phrase.split(" "), i = words.findIndex((_, k) => w.every((x, j) => words[k + j]?.text === x)); return words[i].start + pause; };
  // A chapter card opens a 3 s pause before each chapter but the first.
  const late = [["C1-S2", "One of them,", 0], ["C2-S3", "a zone ten", 3], ["C2-S8", "One word had", 3]].filter(([id, phrase, pause]) => Math.abs(sec(clip[id]) - spoken(phrase, pause)) > 0.35).map(([id]) => id);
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
// Each side's one colour, the way down to a place, and the words that fill the screen: what decides them, without drawing.
async function sidesAndDives() {
  const s = await import(path.join(root, "tools/lib/sides.mjs")), { look, depth, isle, inFrame } = await import(path.join(root, "remotion/src/dive.ts")), { DIVE, diveOf, fitSpan, keyOf, mapFills } = await import(path.join(root, "tools/assemble/plan.mjs")), { quietIn, readingNotes } = await import(path.join(root, "tools/lib/viewing.mjs"));
  const two = [{ name: "France", countries: ["France"], also: ["French", "Paris"] }, { name: "Britain", countries: ["United Kingdom"], also: ["British", "London"] }], sides = s.withColors(two), color = (list) => s.withColors(list).map((x) => x.color);
  is("sides get their colours in order, and one chosen by hand is kept free for it", [color(two), color([{ name: "A" }, { name: "B", color: "red" }]), color([{ name: "A", color: "red" }, { name: "B", color: "red" }]), color([{ name: "A", color: "pink" }, { name: "B" }])], [["red", "blue"], ["blue", "red"], ["red", "blue"], ["red", "blue"]]);
  is("a text belongs to the one side it names", ["The French army", "LONDON", "London to Paris", "Vienna", "Parisian", ""].map((t) => s.sideIn(t, sides)?.name ?? null), ["France", "Britain", null, null, null, null]);
  const near = s.withColors([{ name: "United States", countries: ["United States of America"] }, { name: "Colombia", also: ["United States of Colombia"] }]); is("a longer name is not mistaken for the shorter one inside it", ["United States of Colombia", "United States"].map((t) => s.sideIn(t, near)?.name), ["Colombia", "United States"]);
  const map = { center: [5, 48], span: 30, places: [{ name: "Paris", lon: 2, lat: 49 }, { name: "London", lon: 0, lat: 51 }, { name: "Vienna", lon: 16, lat: 48 }], arrows: [{ from: "Paris", to: "Vienna" }, { from: "Vienna", to: "Paris" }], regions: [{ name: "FRENCH EMPIRE", lon: 3, lat: 45 }], lines: [{ label: "The front", points: [] }], fills: [{ countries: ["United Kingdom"], label: "The enemy of the French", color: "red" }, { countries: ["France", "United Kingdom"] }, { countries: ["Spain"], label: "SPAIN", color: "gold" }] }, done = s.colorMap(map, sides);
  is("on a map everything has its side's colour, an arrow that of who sets out, and what is nobody's stays plain", ["places", "arrows", "regions", "lines", "fills"].map((k) => done[k].map((x) => x.color)), [["red", "blue", "plain"], ["red", "plain"], ["red"], ["plain"], ["blue", "plain", "plain"]]);
  is("nobody's fill may be marked in a colour no side has, and a side keeps its own", [["Spain", "green"], ["Spain", "red"], ["France", "green"]].map(([c, mark]) => s.fillColor({ countries: [c], mark }, sides)), ["green", "plain", "red"]);
  is("the plan gives a fill the same, whatever its scene asked for", [mapFills({ id: "M", map: { ...map, fills: [map.fills[0]] } }, null, sides), mapFills({ id: "M", map: { ...map, fills: [map.fills[0]] } })].map((x) => x.spec[0].color), ["blue", "red"]);
  is("without sides nothing is touched", [s.colorMap(map, []) === map, s.tints(["French"], []), s.thumbColor("gold", ["France"], []), s.thumbColor(undefined, [], [])], [true, {}, "gold", "red"]);
  is("a card is in the colour of the side it is about, and each line of its own", [s.tints(["600,000 men", "The French army"], sides), s.tints(["1 million", "French", "British"], sides), s.tints(["Vienna"], sides)].map((x) => x.tints), [["red", "red"], [null, "red", "blue"], [null]]);
  is("the thumbnail shows the side in its picture, and no other side's colour by accident", [s.thumbColor("gold", ["United Kingdom"], sides), s.thumbColor("red", ["Vienna"], sides), s.thumbColor("gold", [], sides)], ["blue", "gold", "gold"]);
  const dir = path.join(tmp, "sided"), clip = (id, c) => ({ id, map: { fills: [{ countries: ["Panama"], color: c }] } }), notes = (list, clips = []) => { W(path.join(dir, "film.json"), { sides: list }); return [s.sidesOf(dir).length, s.sideNotes(dir, clips).length]; }; fs.mkdirSync(dir);
  is("a list that cannot work says so", [notes(two), notes([two[0]]), notes([{ ...two[0], color: "blue" }, { ...two[1], color: "blue" }]), notes([two[0], { ...two[1], also: ["Paris"] }]), notes(["A", "B", "C", "D", "E"].map((name) => ({ name })))], [[2, 0], [0, 1], [2, 1], [2, 1], [4, 1]]);
  is("a country that changes colour is found in a film without a list", [notes([], [clip("C1-S1", "red"), clip("C1-S2", "gold"), clip("C1-S3", "gold")]), s.sideNotes(dir, [clip("C1-S1", "red"), clip("C1-S2", "gold")])[0].id, notes([], [clip("C1-S1", "red"), clip("C1-S2", "red")]), notes([], [{ id: "C1-S1", map: { fills: ["gold", "red"].map((color) => ({ countries: ["Panama"], color })) } }, clip("C1-S2", "red")])], [[0, 1], "C1-S2", [0, 0], [0, 0]]);
  is("a strip of one side inside the land of another is not mixed with it", [mapFills({ id: "M", map: { ...map, fills: [{ strip: { points: [{ lon: 0, lat: 50 }, { lon: 1, lat: 50 }], miles: 10 }, label: "British zone" }] } }, null, sides)].map((x) => [x.spec[0].color, x.spec[0].inside])[0], ["blue", true]);
  W(path.join(dir, "outline.json"), { sides: two }); is("the outline's sides count, unless the film has its own", [notes(undefined)[0], notes([])[0]], [2, 0]);

  // The way down.
  const wide = { center: [-8, 18], span: 80, places: [{ name: "Saint Helena", lon: -5.72, lat: -15.96 }], arrows: [], regions: [] }, go = (dive, seconds = 9, said = null) => diveOf({ ...wide, dive }, seconds, () => said), d = go({ place: "saint helena", span: 0.7, say: "x" }, 9, 4).dive, from = fitSpan(wide);
  is("a dive starts with the words, and is over in two seconds at most", [d.at, d.seconds > 1.1 && d.seconds <= 2, d.to, d.name], [3.7, true, [-5.72, -15.96], "Saint Helena"]);
  is("however late they are said, there is time to see the place, and time to see where it is", [go({ place: "Saint Helena", span: 0.7, say: "x" }, 9, 8.8), go({ place: "Saint Helena", span: 0.7, say: "x" }, 9, 0.2)].map(({ dive: x }) => [x.at >= DIVE.before, 9 - x.at - x.seconds >= DIVE.after - 0.001]), [[true, true], [true, true]]);
  is("one that could not be seen is left out, and says why", [go({ place: "Elba", span: 1 }), go({ place: "Saint Helena", span: 100 }), go({ place: "Saint Helena", span: 0.7 }, 3), go(null)].map((x) => [x.dive, x.why?.match(/no place|closer|needs/)?.[0] ?? null]), [[null, "no place"], [null, "closer"], [null, "needs"], [null, null]]);
  const way = Array.from({ length: 61 }, (_, i) => look(d, wide.center, from, d.at + (i / 60) * d.seconds)), onScreen = way.map((w) => Math.abs((d.to[1] - w.center[1]) / w.span)), end = look(d, wide.center, from, 9);
  is("it begins as the map was and ends on the place", [look(d, wide.center, from, d.at - 0.1).center, Math.round(look(d, wide.center, from, 0).span), end.center.map((x) => +x.toFixed(6)), end.span < d.span * 1.12 && end.span >= d.span], [wide.center, Math.round(from), d.to, true]);
  is("it only ever comes closer, and the place never leaves the picture on the way", [way.every((w, i) => !i || w.span <= way[i - 1].span + 1e-9), onScreen.every((x, i) => !i || x <= onScreen[i - 1] + 1e-9), depth(d, 0), depth(d, 9)], [true, true, 0, 1]);
  is("it takes the short way over the date line", look({ ...d, to: [-179, 0] }, [179, 0], 60, d.at + d.seconds / 2).center[0] > 178 || look({ ...d, to: [-179, 0] }, [179, 0], 60, d.at + d.seconds / 2).center[0] < -178);
  const square = (x, y, r) => [[x - r, y - r], [x + r, y - r], [x + r, y + r], [x - r, y + r]]; is("the ring finds the island it goes round, and does not take a continent for one", [isle([square(9, 9, 1), square(0, 0, 0.1)], [0, 0], 0.5)?.length, isle([square(0, 0, 30)], [0, 0], 0.5), isle([], [0, 0], 0.5)], [4, null, null]);
  is("a line far longer than the picture is cut to it, in as many pieces as are in it", [inFrame([[-1e6, 50], [1e6, 50]], 100, 100, 0), inFrame([[-50, 50], [50, 50], [50, 900], [80, 900], [80, 50]], 100, 100, 0).length, inFrame([[-9, -9], [-5, -50]], 100, 100, 0)], [[[[0, 50], [100, 50]]], 2, []]);

  // The words.
  const word = (text, x, y) => ({ text, box: [x, y, x + 40, y + 20] }), ocr = { lines: [{ words: [word("in", 0, 0), word("perpetuity", 50, 0)] }, { words: [word("granted", 0, 500), word("in", 50, 500), word("perpetuity", 100, 500)] }] }, marks = [[0, 500, 140, 520, 2]], key = (words, more = {}) => keyOf({ key: { words, say: "" }, quote: "granted, in perpetuity, forever", ...more.sc }, { marks, ocr, seconds: 9, say: () => more.said ?? null });
  is("key words wait for the marker, or for the voice if that is later", [key("in perpetuity").key.at, key("in perpetuity", { said: 5 }).key.at, key("in perpetuity", { said: 8.9 }).key.at], [3.5, 5, 6.9]);
  is("they come out of the marked line, not from where else they stand", key("“in perpetuity,”").key, { words: "in perpetuity", at: 3.5, box: [50, 500, 140, 520] });
  is("words the page does not have are never shown as its own", [key("for all time"), key("forever"), key("perpetuity forever"), key("granted in perpetuity forever and"), keyOf({ key: { words: "in perpetuity" }, quote: "in perpetuity" }, { marks, seconds: 3, say: () => null }), keyOf({}, { seconds: 9 })].map((x) => [x.key?.words ?? null, x.why?.match(/not on the page|5 words|no time/)?.[0] ?? null]), [[null, "not on the page"], ["forever", null], ["perpetuity forever", null], [null, "5 words"], [null, "no time"], [null, null]]);
  const quiet = (c) => +quietIn({ frames: 270, text: [], images: [], ...c }, 30).seconds.toFixed(1); is("both count as something new", [quiet({ visual: "map", map: { places: [] } }), quiet({ visual: "map", map: { places: [], dive: d } }), quiet({ visual: "document", key: { words: "x", at: 5 } })], [9, 3.7, 4.1]);
  const said = s.asSaid({ places: [{ name: "North" }, { name: "South", say: "toward the south" }], arrows: [{ from: "North", to: "South", say: "pushing" }, { from: "South", to: "North", say: "never spoken" }], regions: [{ name: "NORTH", say: "the north" }] }, (w) => ({ "toward the south": 6, pushing: 4, "the north": 2 })[w] ?? null);
  is("a place, a name or an arrow on a map can wait for its words; what has none, or is never spoken, comes at the start", [said.places.map((p) => p.at ?? null), said.arrows.map((a) => a.at ?? null), said.regions[0].at, s.asSaid(null, () => 1)], [[null, 6], [4, null], 2, null]);
  is("and the viewing check counts each one as it comes", quiet({ visual: "map", map: { ...said, arrows: said.arrows.slice(0, 1) } }), 3);
  const pages = (n, k) => Array.from({ length: n * 3 }, (_, i) => ({ id: `S${i}`, visual: i % 3 ? "map" : "document", seconds: 5, ...(i % 3 === 0 && i / 3 < k ? { key: { words: "x" } } : {}) })); is("words that fill the screen on most pages are too many, and they add nothing to what there is to read", [readingNotes(pages(4, 3)).length, readingNotes(pages(4, 2)).length, readingNotes(pages(4, 0)).length], [1, 0, 0]);
}

// The one map that carries through a film: what is on it at each visit, and where the camera goes. Without drawing.
// Evidence on its real page: a card gives way to the page its words stand on, once the film has it.
async function shortsWays() {
  const { DEFAULT_METHOD, METHODS, SIGN_OFF, countFor, mapLook, methodOf, signOff, unsigned } = await import(path.join(root, "tools/lib/shorts-methods.mjs")), { PROMPTS } = await import(path.join(root, "tools/script-agent/shorts-prompts.mjs")), { checkShorts } = await import(path.join(root, "tools/lib/shorts.mjs"));
  const no = (...a) => { try { return countFor(...a); } catch (e) { return e.message; } }, hash = (x) => crypto.createHash("sha256").update(JSON.stringify(x)).digest("hex").slice(0, 16);
  is("every way of writing Shorts has its instructions", [Object.keys(METHODS), DEFAULT_METHOD], [Object.keys(PROMPTS), "why"]);
  is("the earlier way is word for word what it was", hash([PROMPTS.loop.system, PROMPTS.loop.prompt({ count: 3, least: 3, words: "74 to 98 words", question: "Who signed?", sheet: [{ id: "F1" }], pictures: [{ id: "C1-S1" }], lines: [{ id: "L1", text: "Two men signed." }] }), PROMPTS.loop.ending]), "8a0dbd01c0a0ee6c");
  is("six a film, or five; the number you ask for is the number", [countFor("why", undefined, 70), countFor("why", 4, 70), countFor("loop", undefined, 70), countFor("loop", undefined, 400)], [{ count: 6, least: 5 }, { count: 4, least: 4 }, { count: 3, least: 3 }, { count: 5, least: 5 }]);
  is("too many, none, half a Short and a way there is not are refused", [no("why", 7, 70), no("loop", 6, 70), no("why", 0, 70), no("why", 2.5, 70), no("constructor", 2, 70)].map((x) => typeof x), Array(5).fill("string"));
  const make = (more, n, scenes) => ({ id: "S1", title: "T", ...more, lines: Array.from({ length: n }, (_, i) => ({ id: `S1-L${i + 1}`, text: i === 2 ? "So why did anybody build a canal there at all, in the end, do you think?" : "The canal was built by many men who came from a long way away.", fact_ids: ["F1"] })), scenes });
  const pics = (n, first) => Array.from({ length: n }, (_, i) => ({ line_id: `S1-L${Math.min(9, i + 1)}`, visual: i ? "title_card" : first, on_screen_text: ["Words"], starts_at: "" })), film = { facts: [{ id: "F1", claim: "The canal was built.", evidence: "" }], scenes: [], lines: [] }, says = (s) => checkShorts([s], film).map((p) => p.name).filter((x) => ["Length", "Question", "Opening", "Ending", "Method", "Maps", "Pace", "Cards"].includes(x));
  const real = (n, cards) => pics(n, "map").map((p, i) => (i && i <= cards ? p : { ...p, visual: i % 2 ? "document" : "map" }));
  const good = signOff(make({ method: "why" }, 14, real(17, 1))), before = JSON.stringify(good);
  is("a Short that asks its why over a map and closes as it should has nothing against it", says(good), []);
  is("the closing line goes on once, over the first picture, and comes off for whoever reads the story", [JSON.stringify(signOff(good)) === before, good.lines.at(-1).text, good.scenes.at(-1).visual, unsigned(structuredClone(good)).lines.length, JSON.stringify(signOff(unsigned(structuredClone(good)))) === before], [true, SIGN_OFF, "map", 14, true]);
  is("no question, no map, two cards, no closing line and a clip too short are each said", says({ ...make({ method: "why" }, 2, pics(2, "title_card")) }), ["Length", "Question", "Opening", "Cards", "Ending"]);
  is("words on a dark background more than once are said, with where they are", checkShorts([signOff(make({ method: "why" }, 14, real(17, 3)))], film).filter((p) => p.name === "Cards").map((p) => [p.level, p.detail.slice(0, 16)]), [["warn", "pictures 2, 3, 4"]]);
  const old = make({}, 7, pics(9, "title_card")); is("a Short from before is judged as it was, and left alone", [methodOf(old) === METHODS.loop, says(old), signOff(structuredClone(old)).lines.length], [true, [], 7]);
  is("a way nobody knows is refused", says(make({ method: "zigzag" }, 7, pics(9, "map"))), ["Method"]);
  const look = (s, map = {}, from) => { const m = mapLook(s, { ...(from ? { from } : {}), map: { label: "HEADING", ...map } }).map; return [m.bright ?? "as in the film", m.label]; };
  is("a Short's maps look like the film's, unless it asks for bright ones", [look({ method: "why" }), look({}), look({ method: "why", maps: "bright" }), look({ method: "why", maps: "film" }, { bright: true })].map((x) => x[0]), ["as in the film", "as in the film", true, false]);
  is("the heading a map had in the film stays there, and only what is a map is touched", [look({ method: "why" }, {}, "C1-S1")[1], look({ method: "why" })[1], look({}, {}, "C1-S1")[1], mapLook({ method: "why", maps: "bright" }, { visual: "document" })], ["", "HEADING", "HEADING", { visual: "document" }]);
  { const t = await import(path.join(root, "tools/lib/short-thumb.mjs")), s = { id: "S1", scenes: [{ visual: "title_card" }, { from: "C1-S1" }, { from: "C1-S2" }, { visual: "archive_photo", picture: "S1-door" }] }, visual = (id) => ({ "C1-S1": "map", "C1-S2": "scene3d" })[id], cover = (picture, more = {}) => t.coverFrom(s, { lines: ["TWO KEYS ", "", "ONE DOOR"], accent: 1, picture, ...more }, visual);
    is("a thumbnail stands on the picture that was named, or on the first there is", [cover("C1-S2"), cover("S1-door").shot, cover("C9-S9").shot, cover("C1-S2", { accent: 7 }).accent, cover("C1-S2", { lines: [" "] }), t.coverFrom({ id: "S1", scenes: [{ visual: "data_card" }] }, { lines: ["A"], accent: 0, picture: "" }, visual)], [{ lines: ["TWO KEYS", "ONE DOOR"], accent: 1, shot: "S1-3" }, "S1-4", "S1-2", 1, null, null]);
    const bad = (x) => t.thumbProblems({ ...s, thumbnail: { ...cover("C1-S2"), ...x } }).length;
    is("too many words, a line too long, no such line or picture, and a place off the frame are each said", [t.thumbProblems(s).length, bad({}), bad({ lines: ["ONE TWO", "THREE FOUR", "FIVE SIX"] }), bad({ lines: ["SEVENTEEN LETTERS"], accent: 0 }), bad({ accent: 2 }), bad({ shot: "S1-5" }), bad({ shot: "S2-1" }), bad({ zoom: 9 }), bad({ down: "low" })], [0, 0, 1, 1, 1, 1, 1, 1, 1]);
    { const m = { id: "S2", scenes: [{ from: "C1-S1" }, { from: "C1-S3" }, { from: "C1-S2" }, { visual: "map", map: { places: [{ name: "Port" }] } }] }, seen = (id) => ({ "C1-S1": "map", "C1-S2": "scene3d", "C1-S3": "archive_photo" })[id], got = (x) => { const { person, stand, pins } = t.coverFrom(m, { lines: ["A"], accent: 0, picture: "C1-S1", person: "", stand: "right", pins: [], ...x }, seen, () => ["Isle", "Bay"]); return [person, stand, pins]; };
      is("a cover keeps someone from a photo of this Short and places its map names, and leaves out the rest", [got({ person: "C1-S3", stand: "left", pins: ["isle", "Nowhere", "Bay", "Bay"] }), got({ person: "C1-S2", pins: ["Nowhere"] }), got({ person: "C1-S9" }), got({ picture: "C1-S2", pins: ["Isle"] }), got({ picture: "C1-S3", person: "C1-S3" })], [["S2-2", "left", ["Isle", "Bay"]], [undefined, undefined, undefined], [undefined, undefined, undefined], [undefined, undefined, undefined], [undefined, undefined, undefined]]);
      is("a person who is not in the Short, a third side and a fourth circle are each said", [{ person: "S1-4", stand: "left", pins: ["a"] }, { person: "S1-9" }, { person: "" }, { stand: "up" }, { pins: [] }, { pins: ["a", "b", "c", "d"] }].map(bad), [0, 1, 1, 1, 1, 1]);
      // Upright: a head and shoulders under the words, whole in the frame, and the circles in what is left beside them.
      const { outlineOf, standTall, fitTall, TALL_WORDS_END: end } = await import(path.join(root, "tools/lib/thumbmap.mjs")), a = new Uint8Array(1e4); for (let y = 0; y < 100; y++) for (let x = y < 45 ? 38 : 8; x < (y < 45 ? 62 : 92); x++) a[y * 100 + x] = 255;
      const o = outlineOf(a, 100, 100), spots = [{ name: "a", lon: 10.1, lat: 5 }, { name: "b", lon: 10.4, lat: 5.3 }], side = (stand) => { const p = standTall(o, stand), k = p.at.width / 100, head = [p.at.left + 38 * k, p.at.left + 62 * k], v = fitTall(spots, p.free, stand === "right" ? "left" : "right", 4); return [p.at.top >= end, head[0] >= 0 && head[1] <= 1080, v.apart, v.pins.every((q) => q.y - v.ring > end && q.x - v.ring > 0 && q.x + v.ring < 1080 && (stand === "right" ? q.x + v.ring < head[0] : q.x - v.ring > head[1]))]; };
      is("upright, the head is whole under the words and the circles lie beside it, on either side", [side("left"), side("right")], [[true, true, true, true], [true, true, true, true]]);
      const f = path.join(tmp, "tall.png"), box = [[[9, 4], [11, 4], [11, 6], [9, 6]]], map = (color) => ({ id: "S2-1", map: { span: 4, places: spots, arrows: [{ from: "b", to: "a" }], fills: [{ color }] } }), made = (color) => { const r = t.circled(map(color), ["A", "b"], null, "right", f, { color: "red", shapes: [box], dir: tmp, rings: box }), px = execFileSync("ffmpeg", ["-v", "error", "-i", f, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 27 }), p = r.pins[0], i = (p.y * 1080 + p.x) * 3; return [r.arcs, px.length, px[i] > 215]; };
      is("a country lit on the shot's map is lit here, but not in the colour under the words; its arrow comes too", [made("gold"), made("red")], [[[[1, 0]], 1080 * 1920 * 3, true], [[[1, 0]], 1080 * 1920 * 3, false]]);
      const no = (g) => { try { g(); return ""; } catch (e) { return e.message; } }; is("a place that is not on the map, and a shot that is no map, are said by name", [/no place called x; it has a, b/.test(no(() => t.circled(map("gold"), ["x"], null, "right", f))), /is not a map/.test(no(() => t.circled({ id: "S2-3" }, ["a"], null, "right", f)))], [true, true]); }
    { const { editShort } = await import(path.join(root, "tools/lib/edit.mjs")), d = path.join(tmp, "cover"), put = (n, v) => fs.writeFileSync(path.join(d, n), JSON.stringify(v)); fs.mkdirSync(d, { recursive: true });
      put("facts.json", { facts: [] }); put("lines.json", []); put("scenes.json", { scenes: [{ id: "C1-S1", visual: "map", map: { places: [{ name: "Isle" }] } }, { id: "C1-S2", visual: "archive_photo" }, { id: "C1-S3", visual: "document" }] });
      put("shorts.json", { shorts: [{ id: "S1", title: "T", caption: "", hashtags: [], lines: [{ id: "S1-L1", text: "One line.", fact_ids: [] }], scenes: [1, 2, 3].map((k) => ({ line_id: "S1-L1", starts_at: "", from: `C1-S${k}` })) }] });
      const go = (x) => { try { editShort(d, "S1", { thumbnail: { lines: ["A"], accent: 0, shot: "S1-1", ...x } }); return JSON.parse(fs.readFileSync(path.join(d, "shorts.json"), "utf8")).shorts[0].thumbnail; } catch (e) { return e.message; } }, plain = { lines: ["A"], accent: 0, shot: "S1-1" }, full = { ...plain, person: "S1-2", stand: "left", pins: ["Isle"] };
      is("saving refuses a person who is on no photo and a place the picture does not name, keeps the two when nothing is said of them, and takes them away when asked", [go({ person: "S1-3" }), go({ pins: ["Nowhere"] }), go({ person: "S1-2", stand: "left", pins: ["Isle"] }), go({ lines: ["A"] }), go({ person: "", stand: "left", pins: [] })], ["Thumbnail: the person comes from a photo", "Thumbnail: its picture is not a map with Nowhere on it", full, full, plain]); }
    const pic = (c) => t.pictureOf(c, (f) => `still of ${f}`, () => [9, 16]);
    is("the picture is the shot's own: its map, a frame of its clip, its photo, its page with what is marked, or nothing", [Object.keys(pic({ map: {} })), pic({ scene3d: { clip: "a.mp4" }, images: [] }), pic({ footage: { file: "b.mp4" }, images: [{ file: "b.jpg" }] }).image, pic({ visual: "archive_photo", images: [{ file: "c.jpg", size: [3, 2] }], highlights: [[1, 2, 3, 4]] }), pic({ visual: "document", images: [{ file: "d.jpg", size: [2, 3] }], highlights: [[1, 2, 3, 4, 0.5]] }).boxes, pic({ images: [], backdrop: null })],
      [["map"], { image: "still of a.mp4", size: [9, 16] }, "still of b.mp4", { image: "c.jpg", size: [3, 2] }, [[1, 2, 3, 4]], {}]); }
  is("a look for its maps that nobody knows is refused", [says({ ...good, maps: "film" }), says({ ...good, maps: "neon" })], [[], ["Maps"]]);
}
async function labels() {
  const { plainLabels, labelNotes } = await import(path.join(root, "tools/lib/labels.mjs")), s = (id, visual, on_screen_text, more = { one_label: true }) => ({ id, visual, on_screen_text, ...more }), words = (l) => plainLabels(l).map((x) => x.on_screen_text);
  is("a person is named once in a film, and a quotation or a second line does not stand on a photo", words([s("A", "archive_photo", ["John Hay, US Secretary of State", "'I took it'"]), s("B", "archive_photo", ["John Hay"]), s("C", "archive_photo", ["“I took it”"]), s("D", "archive_photo", [])]), [["John Hay, US Secretary of State"], [], [], []]);
  is("the same place in another year is another line", words([s("A", "archive_photo", ["House of Commons, 1961"]), s("B", "archive_photo", ["House of Commons, 1971"])]), [["House of Commons, 1961"], ["House of Commons, 1971"]]);
  is("a page keeps its name and the words set in type for it", words([s("A", "document", ["Treaty of Bex, 1890", "As printed later", "“in perpetuity”"])]), [["Treaty of Bex, 1890", "“in perpetuity”"]]);
  const old = [s("A", "archive_photo", ["John Hay", "Secretary"], {}), s("B", "data_card", ["1", "2"]), s("C", "archive_photo", ["The canal"]), s("D", "archive_photo", ["The canal"])];
  is("a film planned before keeps its words, and so does a card", words(old.slice(0, 2)), [["John Hay", "Secretary"], ["1", "2"]]);
  is("the checks say where photos carry too much", labelNotes(old).map((n) => n.id), ["A", "D"]);
}
// What one film was sent back for five times over, so that the next is not: pictures that come back, old film for new events, a map without
// the country it is about, other words marked than are said, an ending that leaves the question open.
async function lessons() {
  const V = await import(path.join(root, "tools/lib/variety.mjs")), R = await import(path.join(root, "tools/lib/recent.mjs")), M = await import(path.join(root, "tools/lib/marks.mjs")), { boxOf, wholeView } = await import(path.join(root, "tools/lib/mapview.mjs")), { endingNotes } = await import(path.join(root, "tools/lib/retention.mjs")), { checkAssets } = await import(path.join(root, "tools/lib/checks.mjs"));
  const cast = [{ name: "John Hay" }, { name: "the King" }, { name: "Ana Maria Ruiz Soto" }], photo = (id, asset_needed, more = {}) => ({ id, line_id: "L1", visual: "archive_photo", asset_needed, ...more }), own = (l) => Object.fromEntries(l.map((s) => [s.id, { images: [`${s.id}.jpg`] }])), ids = (n) => n.map((x) => x.id);
  // Pictures that come back.
  const faces = [photo("A", "John Hay at his desk"), photo("B", "the harbour of Bex"), photo("C", "Portrait of John Hay"), photo("D", "Hayward Bridge"), photo("E", "Hay's house, with Hay in front")];
  is("a person has two photos in a film, and a third is one too many; another word that starts the same is not them", [ids(V.varietyNotes(faces.slice(0, 4), own(faces), cast)), ids(V.varietyNotes(faces, own(faces), cast))], [[], ["E"]]);
  is("nor are they shown twice in a row", V.varietyNotes([faces[0], faces[2]], own(faces), cast).map((n) => [n.id, /twice in a row/.test(n.text)]), [["C", true]]);
  is("one that plays film, or that you gave another picture, is judged by what it shows now", [V.varietyNotes(faces, { ...own(faces), C: { video: "c.mp4", images: ["C.jpg"] }, E: { images: ["E.own1.jpg"] } }, cast), ids(V.varietyNotes(faces, { ...own(faces), D: { images: ["B.jpg"] }, C: { images: ["C.own1.jpg"] } }, cast))], [[], ["D"]]);
  is("the same photo in two shots is named at the later one, and more plainly at the end of the film", V.varietyNotes([photo("A", "x"), photo("B", "y"), photo("C", "z"), photo("D", "w")], { A: { images: ["A.jpg"] }, B: { images: ["A.jpg"] }, C: { images: ["C.jpg"] }, D: { images: ["C.jpg"] } }).map((n) => [n.id, /ends on a photo it has shown before/.test(n.text)]), [["B", false], ["D", true]]);
  is("a page may come back", V.varietyNotes([{ id: "A", visual: "document" }, { id: "B", visual: "document" }], { A: { images: ["A.jpg"] }, B: { images: ["A.jpg"] } }), []);
  is("a long name is known by any of its parts, a title is not a name", [V.keysOf("Ana Maria Ruiz Soto"), V.keysOf("the King"), V.keysOf("General Luis de Bex")], [["Maria", "Ruiz", "Soto"], ["King"], ["Bex"]]);
  const chapters = [{ id: "C1" }, { id: "C2" }, { id: "C3" }], told = { C1: [{ text: "Hay's plan was ready." }], C2: [{ text: "The King said no." }], C3: [] };
  is("two people who share a first name or a surname are not one person", [["Portrait of John Quill", "John B. Hale"], ["Photo of Hale speaking", "John B. Hale"], ["John B. Hale at his desk", "John B. Hale"], ["John Hale signs", "John B. Hale"], ["Edith Hale portrait 1904", "Frank Hale"], ["President Hale speaks", "Frank Hale"], ["But Hale waits", "Frank Hale"], ["Ana, Maria Ruiz Soto", "Ana Maria Ruiz Soto"], ["Quill's Hale letter", "Frank Hale"]].map(([text, who]) => V.names(text, who)), [false, true, true, true, false, true, true, true, true]);
  is("a chapter is told whose face the film has shown before it", chapters.map((c) => V.metBefore(cast, chapters, c.id, (x) => told[x.id])), [[], ["John Hay"], ["John Hay", "the King"]]);
  is("and which photos show them again, to be staged first", [...V.facesAgain(faces, cast)], ["C", "E"]);
  const f = (url, more = {}) => ({ url, ...more }); is("a shot gets a photo no other has, or the best one if there is no other; never one that you have to fetch", [V.freshPick([f("a"), f("b")], new Set(["a"])), V.freshPick([f("a")], new Set(["a"])), V.freshPick([f("a", { by_hand: true }), f("b")], new Set()), V.freshPick([f("a", { by_hand: true })], new Set())], [1, 0, 1, null]);
  // New events.
  const facts = [{ id: "F1", when: "3 March 2025" }, { id: "F2", when: "1903" }], line = (id, text, ...fact_ids) => ({ id, text, fact_ids }), lines = [line("L1", "In 1903 the port was sold.", "F2"), line("L2", "In 2025 ships were turned back.", "F1"), line("L3", "Then the port was closed.", "F1"), line("L4", "It had been so since 1903, and in 2025 again.", "F1"), line("L5", "Nobody knew.", "F1", "F2"), line("L6", "By 2040 it will be full.", "F1")];
  is("a line tells of the last years by the years it names, or by all of its facts", R.recentLines(lines, facts, 2026).map((l) => l.id), ["L2", "L3"]);
  is("the film search is told so, and a film of the past hears nothing of it", [/since 2016\): L2, L3\./.test(R.lateRule(R.recentLines(lines, facts, 2026), 2026)), R.lateRule([])], [true, ""]);
  const dir = path.join(tmp, "lessons"), D = (...a) => path.join(dir, ...a), sc = (id, line_id, visual, more = {}) => ({ id, line_id, starts_at: "", visual, ...more }); fs.mkdirSync(D("assets"), { recursive: true });
  W(D("lines.json"), lines); W(D("facts.json"), { facts, sources: [] }); W(D("outline.json"), { cast }); W(D("assets", "assets.json"), {}); const put = (...scenes) => W(D("scenes.json"), { scenes }), recent = () => ids(R.recentNotes(dir, 2026));
  put(sc("A", "L1", "map"), sc("B", "L2", "archive_photo"), sc("C", "L3", "map")); is("shots of new events without real film are named", [recent(), /2 shots tell/.test(R.recentNotes(dir, 2026)[0].text)], [["B"], true]);
  W(D("archive-film.json"), { subjects: [{ line_ids: ["L2"], years: [2024, 2026] }] }); is("not when it was looked for", recent(), []); W(D("archive-film.json"), { subjects: [{ line_ids: ["L2"], years: [1900, 1910] }] }); is("but old film does not count", recent(), ["B"]);
  put(sc("A", "L1", "map"), sc("B", "L2", "archive_photo", { footage_film: "A1" }), sc("C", "L3", "map")); is("nor when one of them plays film", recent(), []);
  // Country and place in one view.
  const box = boxOf("Panama"), holds = (m, [w, s, e, n]) => { const lon = m.span / 2, lat = (lon / (16 / 9)) * Math.cos((m.center[1] * Math.PI) / 180); return m.center[0] - lon <= w && m.center[0] + lon >= e && m.center[1] - lat <= s && m.center[1] + lat >= n; };
  const near = { center: [-79.55, 8.95], span: 1, places: [{ name: "Bex", lon: -79.5, lat: 11.5 }], whole: "Panama" }, wide = wholeView(near).map;
  is("the view widens until the whole country and the place are in it", [holds(near, box), holds(wide, [box[0], box[1], box[2], 11.5]), "whole" in wide], [false, true, false]);
  is("one that holds them already stays, and so does one that names no country, or none there is", [wholeView({ ...near, center: [-80, 9], span: 40 }).map.span, wholeView({ ...near, whole: "" }).map.span, wholeView({ ...near, whole: "Arland" })], [40, 1, { map: { center: near.center, span: 1, places: near.places }, why: 'no country called "Arland"' }]);
  is("a country is its mainland and the islands near it, not land an ocean away", [boxOf("France")[0] > -10, boxOf("Fiji").every(Number.isFinite), boxOf("Japan")[3] > 44, boxOf("United States")[3] < 50, boxOf("Indonesia")[2] - boxOf("Indonesia")[0] > 40], [true, true, true, true, true]);
  // What is marked is what is said.
  const source = { id: "S1", title: "The Port Act", kind: "primary_document", url: "https://example.org/act" }, sheet = { sources: [source], facts: [{ id: "F1", claim: "", evidence: "Bexland calls for the dispute to go to the Port Court. The port shall be held in perpetuity. Nothing here gives a price.", source_ids: ["S1"] }] };
  const say = [line("L1", "The act says it is held 'in perpetuity' by them.", "F1"), line("L2", "Bexland wants the dispute to go to the Port Court.", "F1"), line("L3", "Five men then rowed home at night.", "F1"), line("L4", "Its last page was signed by the Port Court.", "F1")], page = (id, line_id, quote) => sc(id, line_id, "document", { quote, fact_ids: [] });
  const marks = (...q) => M.markNotes(q.map((x, i) => page(`P${i + 1}`, `L${i + 1}`, x)), say, sheet).map((n) => [n.id, n.text.split(" ").slice(0, 4).join(" ")]);
  is("the words that are read out, the whole claim, and a name that is signed are right", marks("held in perpetuitỵ", "the dispute to go to the Port Court", "men rowed home", "Port Court"), []);
  is("other words, a name without its claim, and words nobody says are not", marks("Nothing here gives a price", "Port Court", "Nothing here gives a price"), [["P1", "The narrator reads “in"], ["P2", "Only a name is"], ["P3", "None of the words"]]);
  is("such a page counts as a quotation without its page when the chapter is planned", M.misreadIn([page("P1", "L1", "Nothing here gives a price")], say, sheet).map((x) => [x.id, x.quote, x.marked, x.source.id]), [["P1", "in perpetuity", "Nothing here gives a price", "S1"]]);
  { const two = [line("L1", "The act isn't its own 'port for all' but a hold 'in perpetuity' by them.", "F1", "F2")], both = { sources: [source, { ...source, id: "S2", title: "The Port Song" }], facts: [...sheet.facts, { id: "F2", claim: "", evidence: "They sang of a port for all.", source_ids: ["S2"] }] }, over = (quote, ...source_ids) => M.misreadIn([sc("P1", "L1", "document", { quote, fact_ids: [], source_ids })], two, both).map((x) => x.quote);
    is("of two quotations over one page, the one from another page is not asked for", [over("in perpetuity", "S1"), over("in perpetuity", "S1", "S2"), over("Nothing here gives a price", "S1")], [[], ["port for all"], ["port for all", "in perpetuity"]]); }
  W(D("lines.json"), say); W(D("facts.json"), sheet); put(page("P3", "L3", "Nothing here gives a price")); W(D("scenes.plan.json"), { scenes: [page("P3", "L3", "something else")] }); is("what you marked yourself to prove it in other words is yours", M.marksOfFilm(dir), []); fs.rmSync(D("scenes.plan.json"));
  is("all of it is in the checks, and a film on YouTube or a Short hears nothing", [checkAssets(dir).filter((c) => c.level === "warn" && c.name === "What is marked is what is said").length, ...["published.json", "short.json"].map((x) => { W(D(x), { film: { up: { url: "https://example.org" } } }); const n = [M.marksOfFilm(dir), V.varietyOf(dir), R.recentNotes(dir)].flat().length; fs.rmSync(D(x)); return n; })], [1, 0, 0]);
  fs.writeFileSync(D("assets", "A.jpg"), "one picture"); fs.writeFileSync(D("assets", "B.jpg"), "one picture"); fs.writeFileSync(D("assets", "C.jpg"), "two picture"); W(D("assets", "assets.json"), own([photo("A"), photo("B"), photo("C")])); put(photo("A", "x"), photo("B", "y"), photo("C", "z"));
  is("the same photo is known under another file name", ids(V.varietyOf(dir)), ["B"]);
  await sh("node", [path.join(root, "tools/status.mjs"), "--project", dir, "--json"], { env: { ...env, SELFTEST_DIR: dir } }); is("it is on Corrections, at its shot, and yours to tick off", J(D("runs", "state.json")).todo.filter((t) => /same photo/.test(t.text)).map((t) => [t.scene, t.level, t.done]), [["B", "warn", true]]);
  W(D("assets", "plan.json"), { A: { pick: 0 }, C: { pick: 0 } }); W(D("assets", "candidates.json"), { A: { found: [{}] }, C: { found: [{}] } }); W(D("assets", "assets.json"), { A: { video: "footage/A.mp4" } });
  await sh("node", [path.join(root, "tools/status.mjs"), "--project", dir, "--json"], { env: { ...env, SELFTEST_DIR: dir } }); is("a photo that was picked is not waited for once film plays there", J(D("runs", "state.json")).todo.filter((t) => /not downloaded yet/.test(t.text)).map((t) => t.text.match(/\((.*?)\)/)[1]), ["C"]); for (const f of ["plan.json", "candidates.json"]) fs.rmSync(D("assets", f));
  // An ending that settles it.
  const end = (...t) => endingNotes(t.map((x, i) => line(`E${i + 1}`, x))).map((n) => n.line);
  is("an ending does not stop at what the sources leave out; said earlier, it may", [end("He got the port.", "Whether he paid, these papers don't say.", "He died in Bex."), end("Whether he paid, these papers don't say.", "He got the port.", "He died in Bex."), end("He signed.", "Nobody knows why.")], [["E2"], [], ["E2"]]);
  is("a line that only sounds like it is left alone", end("The papers say he paid.", "He never told the pilot.", "The records show that it was left open."), []);
}
async function evidence() {
  const E = await import(path.join(root, "tools/lib/evidence.mjs")), { history, undo } = await import(path.join(root, "tools/lib/edit.mjs")), { checkAssets } = await import(path.join(root, "tools/lib/checks.mjs"));
  is("a number is the same in figures and in words", ["$10 million", "ten million dollars ($10,000,000)", "two hundred and fifty thousand", "22 men, one two", "in 1903 and 1904", "seventy-six", "land and sea"].map((t) => [...E.valuesIn(t)]), [[1e7], [1e7], [250000], [22, 1, 2], [1903, 1904], [76], []]);
  const terms = "shall pay ten million dollars ($10,000,000) in gold coin ... and an annual payment of two hundred and fifty thousand dollars";
  is("a figure is found as the source prints it", [E.printed({ value: 1e7 }, terms).words, E.printed({ value: 250000 }, terms).words, E.printed({ value: 10 }, terms), E.printed({ value: 200 }, terms)], ["$10,000,000", "two hundred and fifty thousand dollars", null, null]);
  is("a quotation has to be there word for word", [E.printed({ quote: "annual payment" }, terms).around, E.printed({ quote: "gold coin and an annual" }, terms), E.printed({ quote: "yearly payment" }, terms)], ["and an annual payment of two hundred and", null, null]);
  // A small film: a treaty page, and cards that say what stands on it, or do not.
  const dir = path.join(tmp, "evidence"), D = (...a) => path.join(dir, ...a), card = (id, line_id, on_screen_text, fact_ids, more = {}) => ({ id, line_id, starts_at: "", visual: "data_card", on_screen_text, fact_ids, page_first: true, ...more });
  const L = (y, text) => ({ words: text.split(" ").map((t, i) => ({ text: t, box: [100 + i * 100, y, 190 + i * 100, y + 30] })) });
  const treaty = { width: 1400, height: 1000, lines: [L(100, "The ten articles below are agreed"), L(200, "Bexland shall pay ten million crowns"), L(300, "in gold coin and hold the port"), L(400, "in perpetuity for ten years")] };
  const scenes = [
    { id: "A", line_id: "L1", starts_at: "", visual: "document", on_screen_text: ["Treaty of Bex, 1890"], quote: "hold the port", fact_ids: ["F1"], page_first: true },
    card("B", "L2", ["10 million crowns", "In gold"], ["F1"]), card("C", "L3", ["'in perpetuity'"], ["F2"], { visual: "quote_card" }), card("D", "L4", ["30 years"], ["F1"]), card("E", "L5", ["4 million crowns"], ["F1", "F3", "F4"]),
    card("F", "L6", ["'never again'"], ["F5"], { visual: "quote_card" }), { ...card("G", "L2", ["10 million crowns"], ["F1"]), page_first: undefined }, { id: "H", line_id: "L6", starts_at: "", visual: "document", asset_needed: "'The Port Act', 1891", quote: "x y z", on_screen_text: [], fact_ids: ["F5"], page_first: true }];
  const fact = (id, claim, evidence, source) => ({ id, claim, evidence, source_ids: [source] }), source = (id, title, kind, scan_url = "") => ({ id, title, kind, url: `https://example.org/${id}`, scan_url });
  const sheet = { sources: [source("S1", "Treaty of Bex", "primary_document"), source("S2", "The Port Act", "primary_document", "https://example.org/scan"), source("S3", "A letter", "scholarly")], facts: [fact("F1", "Bexland pays ten million crowns", "Bexland shall pay ten million crowns in gold coin", "S1"),
    fact("F2", "The port is held for ever", "hold the port in perpetuity", "S1"), fact("F3", "The law allowed a price of up to four million", "not more than four million crowns", "S1"), fact("F4", "The company was paid four million crowns in full", "received four million crowns", "S3"), fact("F5", "The minister wrote it", "It shall happen never again", "S2")] };
  const lines = [["L1", "They would hold the port."], ["L2", "The price was ten million crowns."], ["L3", "And it was theirs in perpetuity."], ["L4", "That is thirty years."], ["L5", "The company was paid four million crowns in full."], ["L6", "Never again, he wrote."]].map(([id, text]) => ({ id, text, fact_ids: [] }));
  fs.mkdirSync(D("assets"), { recursive: true }); W(D("scenes.json"), { scenes }); W(D("facts.json"), sheet); W(D("lines.json"), lines); W(D("narration.txt"), ""); W(D("assets", "assets.json"), { A: { images: ["A.jpg"], credit: "Treaty of Bex. Public domain" } });
  fs.writeFileSync(D("assets", "A.jpg"), "a page"); W(D("assets", "A.jpg.ocr.json"), treaty);
  const by = () => Object.fromEntries(J(D("scenes.json")).scenes.map((s) => [s.id, s])), asset = (id) => J(D("assets", "assets.json"))[id], use = () => E.usePages(dir, { readPage: () => treaty });
  is("only what stands on the page goes to it, and its own marks are put on", use(), [{ id: "A", page: null }, { id: "B", page: "A" }, { id: "C", page: "A" }]);
  is("a card is the page now, under the page's own name", [by().B.visual, by().B.on_screen_text, asset("B").images, asset("B").credit], ["document", ["Treaty of Bex, 1890"], ["A.jpg"], "Treaty of Bex. Public domain"]);
  is("the right ten is marked, as it is said", asset("B").highlights, [{ box: [400, 200, 690, 230], say: "ten million" }]);
  is("two words are found by what stands around them", [asset("C").highlights, by().C.quote], [[{ box: [100, 400, 290, 430], say: "in perpetuity" }], "in perpetuity"]);
  is("words the researcher put after a quotation do not hide it", [E.boxesOn(treaty, { words: "ten million crowns", around: "Bexland shall pay ten million crowns altogether, he says" })?.length, E.boxesOn(treaty, { words: "ten", around: "it was ten or so" })], [1, null]);
  is("a number that was worked out stays on its card, and so does a film planned before this", [by().D.visual, by().G.visual], ["data_card", "data_card"]);
  is("a figure is held to the fact the line tells, not to another with the same number", E.printedIn(scenes[4], lines[4], sheet).source.id, "S3");
  is("nothing is done twice", use(), []);
  undo(dir, history(dir).find((e) => e.id === "B").n); is("undone, it is a card again and stays one", [by().B.visual, use(), by().B.visual], ["data_card", [], "data_card"]);
  const notes = E.pageNotes(dir); is("what has no page yet is listed, with where to look", [notes.map((n) => n.id), /The Port Act: https:\/\/example.org\/scan/.test(notes[0].text), /set in type/.test(notes[1].text)], [["F", "H"], true, true]);
  is("and it is in the checks", checkAssets(dir).filter((c) => c.name === "Evidence is on its real page").map((c) => [c.level, c.step]), [["warn", "F"], ["warn", "H"]]);
  // What the narrator quotes has its page on screen while it is said: here over a map, in a line that starts on it, and in the shot of the line before.
  const said = [["Q1", "The minister wrote that it would 'happen never again' in Bex."], ["Q2", "He called it 'in perpetuity', and no 'deal'."], ["Q3", "Somebody shouted 'down with Bex' at him."]].map(([id, text]) => ({ id, text, fact_ids: ["F2", "F5"] })), shot_ = (id, line_id, starts_at, visual) => ({ id, line_id, starts_at, visual, fact_ids: [] }), told = [shot_("M", "Q1", "The minister", "map"), shot_("N", "Q2", "He called", "scene3d")];
  is("quoted words without their page are found, a single word and what no source has are left alone", E.unseenIn(told, said, sheet).map((x) => [x.id, x.line, x.quote, x.source.id]), [["M", "Q1", "happen never again", "S2"], ["N", "Q2", "in perpetuity", "S1"]]);
  const cut_ = [told[0], shot_("P", "Q1", "that it would", "document"), shot_("Q", "Q2", "'in perpetuity', and", "document")];
  is("a page that starts at the quotation, or just before it, is enough", [E.unseenIn(cut_, said, sheet), [...E.readOutOn(cut_, said)]], [[], ["P", "Q"]]);
  is("one that comes when it is over is not", E.unseenIn([told[0], shot_("P", "Q1", "in Bex", "document"), cut_[2]], said, sheet).map((x) => x.id), ["M"]);
  const { readingNotes: tooMuch } = await import(path.join(root, "tools/lib/viewing.mjs")), half = ["document", "map", "document", "map"].map((visual, i) => ({ id: `${i}`, visual, seconds: 5 }));
  is("a page that is read out is heard, not one more thing to read", [tooMuch(half).length, tooMuch(half, null, new Set(["0"])).length], [1, 0]);
  const { readOut } = await import(path.join(root, "tools/lib/target.mjs")); is("nor is it given away for another picture, however short the quotation", [readOut("hold the port in perpetuity", said[1].text), readOut("hold the port in perpetuity", "It was theirs for ever.")], [true, false]);
  W(D("lines.json"), [...lines, ...said]); W(D("scenes.json"), { scenes: [...scenes, ...told] }); const missing = () => E.pageNotes(dir).filter((n) => ["M", "N"].includes(n.id)).map((n) => [n.id, /Look in The Port Act: https:\/\/example.org\/scan/.test(n.text), /The page in A has these words/.test(n.text)]);
  is("the checks say where the page is: with its source, or in the film already", missing(), [["M", true, false], ["N", false, true]]);
  W(D("published.json"), { film: { up: { url: "https://example.org/film" } } }); is("a film that is on YouTube is left alone", missing(), []); fs.rmSync(D("published.json")); W(D("lines.json"), lines);
  is("a page that cannot be read changes nothing", (() => { W(D("scenes.json"), { scenes }); fs.rmSync(D("edits.jsonl")); W(D("assets", "assets.json"), { A: { images: ["A.jpg"], credit: "x" } }); return E.usePages(dir, { readPage: () => { throw new Error("no reader here"); } }); })(), []);
}
async function oneMap() {
  const o = await import(path.join(root, "tools/lib/onemap.mjs")), { travel } = await import(path.join(root, "remotion/src/onemap.ts")), { oneMapShot } = await import(path.join(root, "tools/assemble/plan.mjs")), { withColors } = await import(path.join(root, "tools/lib/sides.mjs")), { shown, refsOf, applyFixes } = await import(path.join(root, "tools/lib/onscreen.mjs"));
  const sides = withColors([{ name: "France", countries: ["France"], also: ["French", "Toulon"] }, { name: "Britain", countries: ["United Kingdom"], also: ["British"] }]), at = (name, lon, lat) => ({ name, lon, lat }), isle = at("Corsica", 9.1, 42.15), town = at("Bastia", 9.45, 42.7);
  const M = (id, date, holds, more = {}) => ({ id, date, event: `Event ${id}`, center: [9.1, 42.1], span: 4.5, places: [isle, town], fact_ids: ["F1"], holds, ...more }), h = (side, ...land) => ({ land, side });
  const list = [M("M1", "1768", [h("France", "France", "Corsica")], { center: [7, 43.5], span: 14, places: [isle, at("Toulon", 5.93, 43.12)] }), M("M2", "June 1794", [h("Britain", "Corsica")]), M("M3", "October 1796", [h("French", "Corsica")])], settle = (l, ids) => o.settle(l, sides, ids), ok = settle(list, ["F1"]).moments;
  is("dates are read, and shortened so that no two look the same", [o.dateOf("3 November 1903"), o.dateOf("June 1794"), o.dateOf("soon"), ["1902", "3 November 1903", "18 November 1903", "1 October 1979"].map((d, _, all) => o.shortDate(d, all)), o.shortDate("May 1940", ["May 1940", "June 1940"])], [{ y: 1903, m: 11, d: 3 }, { y: 1794, m: 6, d: 0 }, null, ["1902", "3 NOV 1903", "18 NOV 1903", "1979"], "MAY 1940"]);
  is("the moments are put in the order of time, and every change of hands is kept", [settle([list[2], list[0], list[1]]).moments.map((m) => m.id), ok.map((m) => m.holds.map((x) => `${x.name} ${x.color}`))], [["M1", "M2", "M3"], [["France red", "Corsica red"], ["Corsica blue"], ["Corsica red"]]]);
  const why = (m, ids) => settle([...list, m], ids).notes.join(" ").match(/no year|no fact|where the map looks|twice|none of the sides|no land changes|there are 6/g);
  is("a moment that cannot be shown says why", [why(M("M4", "later", [h("Britain", "Corsica")])), why(M("M4", "1800", [h("Britain", "Corsica")], { fact_ids: ["F9"] }), ["F1"]), why(M("M4", "1800", [h("Britain", "Corsica")], { center: [900, 0] })), why(M("M3", "1800", [h("Britain", "Corsica")])), why(M("M4", "1800", [h("Spain", "Corsica")])), why(M("M4", "1800", [h("France", "Corsica")]))], [["no year"], ["no fact"], ["where the map looks"], ["twice"], ["none of the sides", "no land changes"], ["no land changes"]]);
  is("too few of them are no story, too many do not fit, and nobody can hold land in a film without sides", [settle(list.slice(0, 2)).moments.length, settle(Array.from({ length: 8 }, (_, i) => M(`N${i}`, String(1800 + i), [h(i % 2 ? "Britain" : "France", "Corsica")]))).moments.length, o.settle(list, []).moments.length, o.settle([], []).notes.length], [0, 6, 0, 0]);
  is("who had it before comes from the moments before", [o.heldAt(ok, -1), o.heldAt(ok, 1), o.heldAt(ok, 2).corsica], [{}, { france: "red", corsica: "blue" }, "red"]);

  // A scene may only say which moment it shows.
  const sc = { id: "C2-S1", visual: "map", on_screen_text: ["x"], fact_ids: [], map: { center: [0, 0], span: 99, label: "MINE", places: [at("Calvi", 8.76, 42.57)], arrows: [], regions: [at("SPAIN", 0, 40)], lines: [], fills: [{ countries: ["France"] }], dive: { place: "Calvi" }, moment: { id: "M2", say: "the British king" } } }, put = (x, text) => o.placeMoment({ ...sc, map: { ...sc.map, moment: x } }, ok, sides, text).scene.map;
  const placed = put(sc.map.moment, "It took the British king.");
  is("its view, year and words come from the moment, and nothing speaks against them", [placed.center, placed.span, placed.year, placed.label, placed.regions, placed.fills, placed.dive, placed.places.length, placed.moment], [[9.1, 42.1], 4.5, 1794, "", [], [], null, 1, { id: "M2", say: "the British king", date: "June 1794", event: "Event M2", holds: ["Corsica: Britain"], fact_ids: ["F1"] }]);
  is("words that are not spoken time nothing, and an unknown moment leaves an ordinary map", [put({ id: "M2", say: "the Spanish king" }, "It took the British king.").moment.say, put({ id: "M7", say: "" }, "").moment, put({ id: "M7", say: "" }, "").label], ["", null, "MINE"]);
  const screen = { ...sc, map: placed }, items = shown(screen).filter((i) => i.path.startsWith("map.moment"));
  is("the date, the event and the holders are checked like any words on screen, against the moment's facts", [items.map((i) => [i.path, i.text, i.claim]), refsOf(screen)], [[["map.moment.date", "June 1794", true], ["map.moment.event", "Event M2", true], ["map.moment.holds", "Corsica: Britain", true]], ["F1"]]);
  const dir = path.join(tmp, "onemap"), fixed = applyFixes([screen], [{ at: "C2-S1", path: "map.moment.event", was: "Event M2", now: "Corsica changes king" }, { at: "C2-S1", path: "map.moment.holds", was: "Corsica: Britain", now: "x" }]); fs.mkdirSync(dir); W(path.join(dir, "film.json"), { sides: [{ name: "France" }, { name: "Britain" }], moments: list.map((m) => ({ ...m, holds: m.holds.map((x) => ({ ...x, side: x.side === "French" ? "France" : x.side })) })) });
  is("a correction of the words is what the strip shows; the holders cannot be reworded away", [o.momentsOf(dir, fixed).map((m) => m.event), fixed[0].map.moment.holds], [["Event M1", "Corsica changes king", "Event M3"], ["Corsica: Britain"]]);
  is("a moment nobody sees is pointed out", [o.momentNotes(dir, fixed).map((n) => n.text.match(/\(M\d\)/g)), o.momentNotes(dir, ["M1", "M2", "M3"].map((id) => ({ ...sc, id, map: { ...placed, moment: { id } } })))], [[["(M1)", "(M3)"]], []]);

  // The visits, one after another.
  const visits = [], go = (id, more = {}) => { const s = oneMapShot({ id, map: { ...sc.map, places: [], moment: { id, say: "" } } }, ok, sides, { prev: visits.at(-1), seconds: 8, ...more }); visits.push(s.visit); return s; }, a = go("M1"), b = go("M2", { said: 4 }), c = go("M3", { said: 0.1, joined: true }), again = go("M3", { seen: true });
  const see = (s) => s.map.fills.map((f) => [f.countries[0], f.color, f.at < 0 ? "is" : f.at, f.until ?? null]);
  is("the first visit only shows how it stood", [see(a), a.map.one.from, a.map.one.at, a.map.one.was], [[["France", "red", 0.5, null], ["Corsica", "red", 0.5, null]], null, null, null]);
  is("on the next the island changes hands as the narrator says so, and its towns with it", [see(b).slice(1), b.map.places.map((p) => [p.name, p.color, p.was]), b.map.one.now, b.map.one.was, b.map.one.sides.map((s) => [s.had, s.on])], [[["Corsica", "red", "is", 4], ["Corsica", "blue", 4, null]], [["Corsica", "blue", "red"], ["Bastia", "blue", "red"]], 1, 0, [[true, true], [false, true]]]);
  is("said too early, it waits until it can be seen; shown again, nothing changes any more", [c.map.one.at >= 0.8, again.map.one.at, see(again).every((f) => f[2] === "is" && f[3] == null), again.map.one.was], [true, null, true, null]);
  is("an island listed for itself is no longer part of its country, so it never has two colours", a.files.fills[0].some((r) => o.within([isle.lon, isle.lat], [r])), false);
  is("each visit begins exactly where the last one ended", [b, c].map((s, i) => { const from = travel(s.map.one, 0, 8), was = travel([a, b][i].map.one, 8, 8); return Math.abs(from.span - was.span) < 1e-6 && Math.hypot(from.center[0] - was.center[0], from.center[1] - was.center[1]) < 1e-6; }), [true, true]);
  const far = { from: { center: [9, 42], span: 4 }, view: { center: [14, 36], span: 30 }, move: { at: 0.25, seconds: 2 } }, way = Array.from({ length: 80 }, (_, i) => travel(far, i / 10, 8)), step = way.slice(1).map((v, i) => Math.hypot(v.center[0] - way[i].center[0], v.center[1] - way[i].center[1]) / way[i].span);
  is("it goes wider as smoothly as it comes closer, without a jump", [way[0].span, +way[79].span.toFixed(1), Math.max(...step) < 0.12, travel(far, 8, 8).center.map((x) => +x.toFixed(6))], [4, 30, true, [14, 36]]);
  is("it creeps on where it already stands", [travel(c.map.one, 0, 8).span > travel(c.map.one, 4, 8).span, travel(c.map.one, 4, 8).span > travel(c.map.one, 8, 8).span], [true, true]);
  const [W0, H0] = [1920, 1080], spread = [at("North", 0, 10), at("South", 6, -10), at("West", -15, 0)], v = o.viewOf({ center: [0, 0], span: 5 }, spread, W0, H0), P0 = o.onScreen(v, W0, H0), room = o.roomOf(W0, H0);
  is("every place stands between the strip and the captions, upright too", [spread.every((p) => { const [x, y] = P0(p.lon, p.lat); return x > 60 && x < W0 - 60 && y > room.top && y < room.low; }), [1080, 1920].every((w) => { const h = 3000 - w, u = o.viewOf({ center: [0, 0], span: 5 }, spread, w, h), Q = o.onScreen(u, w, h), r = o.roomOf(w, h); return spread.every((p) => { const y = Q(p.lon, p.lat)[1]; return y > r.top && y < r.low; }); })], [true, true]);
  const box = [[0, 0], [10, 0], [10, 10], [0, 10]], spot = o.labelSpot([box], "LAND", { center: [5, 5], span: 25 }, [], W0, H0), tiny = o.labelSpot([box.map(([x, y]) => [x / 40, y / 40])], "ROCK", { center: [0, 0], span: 25 }, [], W0, H0);
  is("the name of a land stands on it, that of a rock beside it, and none where there is no room", [o.within(spot, [box]), !!tiny && !o.within(tiny, [box.map(([x, y]) => [x / 40, y / 40])]), o.labelSpot([box], "LAND", { center: [5, 5], span: 25 }, [[0, 0, W0, H0]], W0, H0)], [true, true, null]);
  is("the list of the sides goes where fewer places are", [o.keyBox(["A", "B"], [[200, 800]], W0, H0).right, o.keyBox(["A", "B"], [[1800, 800]], W0, H0).right], [true, false]);
  const zone = { name: "Zone", strip: { points: [at("", 2, 46), at("", 3, 46)], miles: 20 } }, z = o.settle([list[0], M("M2", "1800", [{ ...zone, side: "Britain" }], { center: [2.5, 46], span: 6, places: [] }), M("M3", "1900", [{ ...zone, side: "France" }], { center: [2.5, 46], span: 6, places: [] })], sides).moments, zs = (id) => oneMapShot({ id, map: { places: [], moment: { id, say: "" } } }, z, sides, { seconds: 8, said: 4 }).map.fills.filter((f) => f.inside).map((f) => [f.color, f.at, f.until ?? null, !!f.gone]);
  is("a zone given back to those around it melts away, and leaves its outline", [zs("M2"), zs("M3")], [[["blue", 4, null, false]], [["blue", -5, 4, false]]]);
  const { newIn: _, quietIn } = await import(path.join(root, "tools/lib/viewing.mjs")), { settle: change } = await import(path.join(root, "tools/lib/target.mjs"));
  is("the camera's arrival and the change count as something new", +quietIn({ frames: 240, text: [], images: [], visual: "map", map: { places: [], one: { there: 2, at: 4 } } }, 30).seconds.toFixed(1), 4);
  is("nothing else takes the place of a moment", change([{ scene_id: "A", to: "3d" }], { scenes: [{ id: "A", line_id: "L", starts_at: "It", visual: "map", map: { moment: { id: "M1" } } }], lines: [{ id: "L", text: "It fell." }], target: { "3d": 100, maps: 0 } }).dropped[0]?.why, "it is a moment of the one map");
}

// The same film with its sides listed, a dive and key words: drawn, and compared like the others. A copy, so that the film itself goes on
// proving that a film without them looks as it always did.
async function sided() {
  const dir = `${tmp}-sides`, D = (...a) => path.join(dir, ...a), run = (file, ...args) => sh("node", [path.join(root, "tools", file), ...args, "--project", dir]); fs.cpSync(project, dir, { recursive: true, filter: (f) => !/\/runs$/.test(f) });
  const COL = { name: "Colón", lon: -79.9, lat: 9.36 }, PAN = { name: "Panama City", lon: -79.52, lat: 8.98 }, sc = J(D("scenes.json")), one = (id) => sc.scenes.find((s) => s.id === id); for (const [id, moment, say] of [["C1-S1", "M1", ""], ["C2-S1", "M2", "declared its independence"], ["C2-S7", "M3", "the canal passed"]]) Object.assign(one(id), { visual: "map", on_screen_text: [], map: { places: [], arrows: [], ...(id === "C2-S1" ? { bright: true } : {}), moment: { id: moment, say } } });   // one of them in daylight, as in a Short
  one("C1-S3").map.dive = { place: "Colón", span: 3, say: "a country" }; one("C2-S2").key = { words: "occupation and control", say: "" }; one("C2-S4").on_screen_text = ["1903: Panama is paid", "1913: Washington pays yearly"]; sc.scenes = sc.scenes.filter((s) => !["C1-S4", "C2-S3"].includes(s.id)); W(D("scenes.json"), sc);
  W(D("film.json"), { chapter_cards: "skip-first", sides: [{ name: "Panama", countries: ["Panama"], also: ["Panamanian", "Colón", "the envoy"] }, { name: "The United States", countries: ["United States of America"], also: ["Washington", "John Hay"] }, { name: "Colombia", countries: ["Colombia"] }], moments: [
    { id: "M1", date: "1902", event: "Panama is part of Colombia", center: [-77.2, 8.3], span: 15, places: [COL, PAN], holds: [{ land: ["Colombia", "Panama"], side: "Colombia" }] },
    { id: "M2", date: "3 November 1903", event: "Panama declares independence", center: [-78.9, 8.9], span: 9, places: [COL, PAN], holds: [{ land: ["Panama"], side: "Panama" }] },
    { id: "M3", date: "18 November 1903", event: "A treaty grants a zone", center: [-79.72, 9.14], span: 2.1, places: [COL, PAN], holds: [{ name: "Canal Zone", strip: { points: [COL, PAN], miles: 10 }, side: "The United States" }] }] });
  await run("assemble/plan.mjs", "--remotion"); const film = D("film-out.mp4"), t = J(path.join(root, "remotion/public", path.basename(dir), "timeline.json")), clip = Object.fromEntries(t.clips.map((c) => [c.id, c]));
  is("the plan carries the sides, the dive and the words", [clip["C1-S3"].map.fills[0].color, clip["C1-S3"].map.arrows[0].color, clip["C1-S3"].map.dive?.name, clip["C2-S2"].key?.words, clip["C1-S2"].tints[0], clip["C2-S4"].tints], ["red", "blue", "Colón", "occupation and control", "blue", ["red", "blue"]]);
  is("the one map carries on from visit to visit", ["C1-S1", "C2-S1", "C2-S7"].map((id) => [clip[id].map.one?.now, clip[id].map.one?.was, clip[id].map.one?.from?.span === (id === "C2-S1" ? clip["C1-S1"] : clip["C2-S1"]).map.span, clip[id].map.fills.at(-1).color]), [[0, null, false, "green"], [1, 0, true, "red"], [2, 1, true, "blue"]]);
  if (quick) return "planned, not drawn";
  await run("assemble/remotion.mjs", "--draft", "--no-3d", "--out", film);
  const expected = fs.existsSync(expectedFile) ? J(expectedFile) : {}, ids = ["C1-S1", "C1-S2", "C1-S3", "C2-S1", "C2-S2", "C2-S4", "C2-S5", "C2-S7"];
  for (const id of ids) {
    const px = thumb(film, clip[id], path.join(shown, `sides-${id}.jpg`)), name = `sides:${id}`; if (flag("update")) { expected[name] = packed(px); continue; }
    if (!expected[name]) { is(`${name} has an expected picture: npm test -- --update`, false); continue; }
    const share = changed(px, unpacked(expected[name])); if (share) failures.push(`${name} looks different: about ${share}% of the picture changed. See out/selftest/sides-${id}.jpg; if you meant it: npm test -- --update`); else passed++;
  }
  if (flag("update")) W(expectedFile, expected);
  return `${ids.length} pictures compared`;
}

// Blender, played by a stand-in that can fail in every way the real one has: nothing half done is taken for a clip.
async function blender() {
  const dir = `${tmp}-blender`, slug = path.basename(dir), D = (...a) => path.join(dir, ...a), pub = path.join(root, "remotion", "public", slug); fs.cpSync(project, dir, { recursive: true, filter: (f) => !/\/(runs|cache|render3d)$/.test(f) }); fs.mkdirSync(pub, { recursive: true });
  try {
    fs.copyFileSync(path.join(root, "remotion", "public", path.basename(project), "timeline.json"), path.join(pub, "timeline.json"));
    const fake = D("blender.sh"), dot = D("dot.png"); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "color=c=gray:s=64x36", "-frames:v", "1", dot]);
    fs.writeFileSync(D("fake.mjs"), `import fs from "node:fs"; const a = process.argv.slice(2), of = (k) => a[a.indexOf(k) + 1], n = Math.round(of("--seconds") * of("--fps")), how = process.env.FAKE; fs.writeFileSync(${JSON.stringify(D("asked.json"))}, JSON.stringify(a)); const draw = (k) => { for (let i = 1; i <= k; i++) fs.copyFileSync(${JSON.stringify(dot)}, of("--out") + "/frame_" + String(i).padStart(4, "0") + ".png"); };
draw(how === "ok" ? n : Math.floor(n / 2)); if (how === "crash") { console.error("Traceback (most recent call last):\\n  File x\\nKeyError: 'lamp'\\n\\nBlender quit"); process.exit(a.includes("--python-exit-code") ? 1 : 0); } if (how === "killed") process.kill(process.pid, "SIGKILL");`);
    fs.writeFileSync(fake, `#!/bin/sh\nexec "${process.execPath}" "${D("fake.mjs")}" "$@"\n`); fs.chmodSync(fake, 0o755);
    const go = (FAKE, only = "C1-S1") => sh("node", [path.join(root, "tools/render3d/render.mjs"), "--project", dir, "--only", only, "--draft"], { env: { ...env, SELFTEST_DIR: dir, BLENDER: fake, FAKE, NODE_OPTIONS: "" } }), clip = D("assets", "render3d", "draft", "C1-S1.mp4"), rec = () => (fs.existsSync(D("assets", "render3d", "draft", "render3d.json")) ? Object.keys(J(D("assets", "render3d", "draft", "render3d.json"))) : []);
    is("a script that stops halfway is a failure, with its reason", [await refused(() => go("crash"), /C1-S1: Blender stopped \(code 1\): KeyError: 'lamp'[^]*1 3D scene was not rendered/), fs.existsSync(clip), rec()], [true, false, []]);
    is("so is one that was killed, or drew only half and said all was well", [await refused(() => go("killed"), /Blender stopped \(SIGKILL\)/), await refused(() => go("half"), /Blender drew \d+ of \d+ pictures/), rec()], [true, true, []]);
    await go("ok"); const good = fs.readFileSync(clip); is("a whole one is kept", [good.length > 0, rec()], [true, ["C1-S1"]]);
    { const own = process.env.OWN_SETS, plan = J(D("scenes.json")), s = plan.scenes.find((x) => x.id === "C1-S1"), before = s.scene3d, plain = J(D("asked.json")).includes("--python-expr"); fs.mkdirSync(own); fs.writeFileSync(path.join(own, "yard.py"), "from common import args\n"); W(path.join(own, "sets.json"), { yard: { what: "A yard", only: true, views: { gate: "the gate" } } });
      s.scene3d = { set: "yard", view: "gate" }; W(D("scenes.json"), plan); await go("ok"); const a = J(D("asked.json")), at = (k) => a[a.indexOf(k) + 1]; is("a set of your own is drawn by its own script, which finds the engine's modules", [plain, at("--python"), at("--python-expr").includes(path.join(root, "tools/render3d")), a.indexOf("--python-expr") < a.indexOf("--python")], [false, path.join(own, "yard.py"), true, true]);
      s.scene3d = before; W(D("scenes.json"), plan); fs.rmSync(own, { recursive: true }); await go("ok"); }
    const all = J(D("scenes.json")), s1 = all.scenes.find((s) => s.id === "C1-S1"), other = all.scenes.find((s) => s.visual === "title_card" || s.visual === "data_card"), was = s1.scene3d; s1.scene3d = { ...was, view: "high" }; W(D("scenes.json"), all);
    is("a failure later leaves the clip and its record as they were", [await refused(() => go("crash"), /was not rendered/), fs.readFileSync(clip).equals(good), rec()], [true, true, ["C1-S1"]]);
    Object.assign(other, { visual: "scene3d", scene3d: { set: "town" } }); W(D("scenes.json"), all);
    is("one that fails does not stop the next", [await refused(() => go("ok", `C1-S1,${other.id}`), /does not say where it is[^]*1 3D scene was not rendered/), fs.readdirSync(D("assets", "render3d", "draft")).filter((f) => /frames|tmp/.test(f))], [true, []]);
    other.scene3d = { set: "town", lon: -150.5, lat: -45.5 }; W(D("scenes.json"), all); is("a town whose streets are not here says how to get them", await refused(() => go("ok", other.id), /no street plan for this area yet/), true);
    is("and the log has each failure", fs.readFileSync(D("runs", "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((x) => x.type === "step" && x.status === "failed").length, 6);
    // Your eye on each 3D shot. Nothing is taken for good that nobody could have seen, and a yes goes with the picture, not with the file.
    const L = await import(path.join(root, "tools/lib/looks.mjs")), N = await import(path.join(root, "tools/lib/notes.mjs")), now = () => Object.fromEntries(L.looksOf(dir).map((x) => [x.id, x.state])), of = (id) => L.looksOf(dir).find((x) => x.id === id), no = (fn, re) => { try { fn(); return false; } catch (e) { return re.test(e.message); } };
    const put = (fn) => { fn(); W(D("scenes.json"), all); }, film = (...a) => sh("node", [path.join(root, "tools/assemble/remotion.mjs"), "--project", dir, ...a], { env: { ...env, SELFTEST_DIR: dir, BLENDER: fake, FAKE: "ok" } }), yes = (...a) => sh("node", [path.join(root, "tools/approve.mjs"), "3d", "--project", dir, ...a], { env });
    put(() => { s1.scene3d = was; other.scene3d = { set: "gold", view: "push" }; }); await go("ok");
    is("a shot with a draft is there to look at, one without needs one first", [now(), no(() => L.sayLook(dir, other.id, { verdict: "good" }), /Make a draft first/)], [{ "C1-S1": "look", [other.id]: "draft" }, true]);
    is("the whole film waits for your eye, and says how", await refused(() => film("--out", D("x.mp4")), new RegExp(`2 3D shots do not have your yes yet: C1-S1 to look at; ${other.id} without a draft[^]*--draft --only ${other.id}[^]*approve.mjs 3d`)), true);
    is("the terminal does not say yes for you", [await refused(() => yes(), /type yes/), now()["C1-S1"]], [true, "look"]);
    is("a yes to something you were not shown is none", no(() => N.judge3d(dir, "C1-S1", { verdict: "good", expected: "another" }), /changed since you looked/), true);
    is("sending one back needs a reason, which becomes a note", [no(() => N.judge3d(dir, "C1-S1", { verdict: "redo", text: " " }), /what is wrong/), now()["C1-S1"], N.judge3d(dir, "C1-S1", { verdict: "redo", text: "Too dark", into: 1, expected: of("C1-S1").key }).note, now()["C1-S1"], N.readNotes(dir).map((n) => [n.shot, n.text, n.into, n.now])], [true, "look", "N1", "redo", [["C1-S1", "Too dark", 1, "open"]]]);
    N.judge3d(dir, "C1-S1", { verdict: "redo", text: "Still dark" }); is("a second word goes on the same note", N.readNotes(dir).map((n) => [n.id, n.log.at(-1).text]), [["N1", "Still dark"]]);
    N.judge3d(dir, "C1-S1", { verdict: "good" }); is("and calling it good closes it", [now()["C1-S1"], N.readNotes(dir)[0].now], ["good", "closed"]);
    fs.writeFileSync(path.join(pub, "new.mp4"), "x"); const tf = path.join(pub, "timeline.json"), tl = J(tf); tl.clips.find((c) => c.id === "C1-S1").scene3d.clip = "new.mp4"; W(tf, tl); is("the finished clip of a good draft does not open it again", N.readNotes(dir)[0].now, "closed");
    put(() => { s1.scene3d = { ...was, date: "Another day" }; }); is("a yes holds when only the words over it change", now()["C1-S1"], "good");
    put(() => { s1.scene3d = { ...was, view: "high" }; }); is("not when the picture does", [now()["C1-S1"], of("C1-S1").said.same, N.readNotes(dir)[0].now], ["draft", false, "look"]);
    put(() => { s1.scene3d = was; }); await go("ok", other.id); await yes("--yes"); is("the terminal can say yes to all it has shown", [Object.values(now()), L.looksWait(dir)], [["good", "good"], null]);
    is("then the film asks for the cut, and nothing else", await refused(() => film("--out", D("x.mp4")), /^(?![^]*3D shots? do)[^]*cut is not approved yet/), true);
    put(() => { other.scene3d = { set: "town" }; }); is("a town that is nowhere cannot be good", [of(other.id).state, of(other.id).lost], ["draft", "It does not say where the town is yet"]);
    { const v = other.scene3d; other.scene3d = { set: "nosuchset", view: "wide" }; W(D("scenes.json"), all); is("a shot whose set is not there is said to have none, and holds up the film", [of(other.id).lost, of(other.id).gone, /1 without|without a draft/.test(L.looksWait(dir) ?? "")], ["There is no 3D set called “nosuchset”", true, true]); other.scene3d = v; W(D("scenes.json"), all); }
    const shelf = D("shelf"); fs.mkdirSync(path.join(shelf, "projects"), { recursive: true }); is("nothing to measure by until you choose", L.bestLook(shelf), null); L.setBest(dir, "C1-S1", shelf); fs.symlinkSync(dir, path.join(shelf, "projects", slug));
    is("the shot to measure by is found again", [L.bestLook(shelf), no(() => L.setBest(dir, "C9-S9", shelf), /no 3D clip/)], [{ film: slug, shot: "C1-S1", file: "assets/render3d/draft/C1-S1.mp4" }, true]);
  } finally { fs.rmSync(pub, { recursive: true, force: true }); fs.rmSync(dir, { recursive: true, force: true }); }
}
// What you noted while watching: where it is kept, when it asks you to look again, and that only you close it.
// The Studio's tools for one shot, on a copy of the film: marks on a page, a shot more or less, another part of a film.
async function shots() {
  const dir = `${tmp}-shots`; fs.cpSync(project, dir, { recursive: true, filter: (f) => !/\/(runs|cache)$/.test(f) });
  const D = (...a) => path.join(dir, ...a), e = await import(path.join(root, "tools/lib/edit.mjs")), no = (fn, why) => { try { fn(); return "it was allowed"; } catch (x) { return (x instanceof e.EditError && why.test(x.message)) || x.message; } }, scenes = () => J(D("scenes.json")).scenes, one = (id) => scenes().find((s) => s.id === id), asset = (id) => J(D("assets", "assets.json"))[id], last = () => e.history(dir).at(-1).n, start = fs.readFileSync(D("scenes.json"), "utf8"), startAssets = JSON.stringify(J(D("assets", "assets.json")));
  const doc = scenes().find((s) => s.visual === "document" && asset(s.id)?.images?.length), said = J(D("lines.json")).find((l) => l.id === doc.line_id).text.split(" ").slice(0, 3).join(" "), page = D("assets", `${asset(doc.id).images[0]}.ocr.json`);
  W(page, { width: 1000, height: 1400, lines: [{ words: [{ text: "ten", box: [100, 100, 180, 130] }, { text: "miles", box: [190, 100, 300, 130] }] }, { words: [{ text: "wide", box: [100, 140, 200, 170] }] }] });
  const mark = (boxes, say) => e.editScene(dir, doc.id, { marks: [{ boxes, say }] });
  is("words are marked on a page, over two lines of print", [mark([[95, 98, 305, 132], [98, 138, 202, 172]], said), asset(doc.id).highlights, one(doc.id).quote], [true, [{ box: [95, 98, 305, 132], say: said }, [98, 138, 202, 172]], "ten miles wide"]);
  is("the marks read back as they were set", e.marksOf(asset(doc.id).highlights), [{ boxes: [[95, 98, 305, 132], [98, 138, 202, 172]], say: said }]);
  is("the same marks again change nothing", mark([[95, 98, 305, 132], [98, 138, 202, 172]], said), false);
  is("a mark off the page, or for words that are not said, is refused", [no(() => mark([[0, 0, 5000, 10]], said), /not on the page/), no(() => mark([[1, 1, 50, 50]], "zebra crossing"), /not said/)], [true, true]);
  e.undo(dir, last()); is("undone, the old marks are back", [one(doc.id).quote, JSON.stringify(J(D("assets", "assets.json"))) === startAssets], [J(P("scenes.json")).scenes.find((s) => s.id === doc.id).quote, true]);
  const lone = scenes().find((s) => s.visual === "title_card" || s.visual === "data_card").id, stage = (scene3d) => e.editScene(dir, lone, { visual: "scene3d", scene3d });
  is("a town has to say where it is", [no(() => stage({ set: "town" }), /Say where the town is/), no(() => stage({ set: "town", lat: 45, lon: 200 }), /Say where/), no(() => stage({ set: "town", lat: 45, lon: 10, radius: 9 }), /300 to 3000/)], [true, true, true]);
  is("and keeps it", [stage({ set: "town", lat: 45.5, lon: 10.5, radius: 900, year: 1903, glow: true }), one(lone).scene3d], [true, { set: "town", lon: 10.5, lat: 45.5, radius: 900, year: 1903, glow: true }]); const placed1 = last();
  is("a place that is wiped out is not kept in silence, a year that is wiped out goes", [no(() => stage({ set: "town", lat: null, lon: null }), /Say where/), stage({ set: "town", year: null }), "year" in one(lone).scene3d], [true, true, false]); e.undo(dir, last()); e.undo(dir, placed1);
  is("a ship's flag is one of the list", [no(() => stage({ set: "warship", flag: "pirate" }), /flag: one of none/), stage({ set: "warship", flag: "british" }), one(lone).scene3d.flag], [true, true, "british"]); e.undo(dir, last());
  // ---- a shot more
  const L = J(D("lines.json")).map((l) => ({ ...l, mine: scenes().filter((s) => s.line_id === l.id).length })).filter((l) => l.mine === 1).sort((a, b) => b.text.length - a.text.length)[0], words = L.text.split(" "), from = words.slice(Math.floor(words.length / 2)).slice(0, 3).join(" "), card = (x) => e.addScene(dir, { line_id: L.id, starts_at: from, visual: "title_card", on_screen_text: ["Halfway"], ...x });
  const id = card(), order = scenes().map((s) => s.id), host = scenes().find((s) => s.line_id === L.id && s.id !== id).id;
  is("a shot is added where its words are said", [order.indexOf(id) - order.indexOf(host), one(id).fact_ids, /^C\d+-S\d+[a-z]?$/.test(id)], [1, L.fact_ids ?? [], true]);
  is("two shots cannot start on the same word", no(card, /already starts there/)); is("nor one on words nobody says", no(() => card({ starts_at: "zebra crossing" }), /is not in/));
  is("a card needs words and a picture has to be there", [no(() => card({ starts_at: words.at(-1), on_screen_text: [" "] }), /Write what the card says/), no(() => card({ starts_at: words.at(-1), visual: "archive_photo", picture: "C9-S9" }), /Choose a picture/)], [true, true]);
  is("one that would only flash by is refused, with the reason", no(() => card({ starts_at: words[1] }), /too short to see/));
  e.undo(dir, last()); is("undone, it is gone", scenes().map((s) => s.id), J(P("scenes.json")).scenes.map((s) => s.id));
  e.undo(dir, last()); is("and the undo can be undone", !!one(id)); e.undo(dir, last());
  const pic = card({ visual: "archive_photo", picture: doc.id, on_screen_text: [] }); is("a new shot can show a picture the film has, without its marks", [asset(pic).images, asset(pic).highlights], [asset(doc.id).images, undefined]); is("a number is never used twice", pic !== id); e.undo(dir, last());
  // ---- a shot less
  const users = scenes().flatMap((s) => (s.backdrop ? [s.backdrop] : [])), free = scenes().slice(1).find((s) => ["archive_photo", "data_card", "map", "timeline"].includes(s.visual) && !users.includes(s.id) && no(() => { throw new e.EditError("x"); }, /x/) && !JSON.stringify(scenes().filter((x) => x.id !== s.id)).includes(`"${s.id}"`));
  e.removeScene(dir, free.id); is("a shot is taken out", !one(free.id)); e.undo(dir, last()); is("and put back in its place", [scenes().map((s) => s.id), one(free.id)], [J(P("scenes.json")).scenes.map((s) => s.id), free]);
  is("one that is behind a card cannot go, and it says where", no(() => e.removeScene(dir, users[0]), /background/)); is("nor the one the film opens on", no(() => e.removeScene(dir, scenes()[0].id), /open on a picture/));
  // ---- another part of a film (the test film has only the part it shows: here it is the whole film as well)
  fs.copyFileSync(D("assets", "footage", "C2-S6.mp4"), D("assets", "footage", "C2-S6.src.mp4"));
  const film = Object.keys(J(D("assets", "assets.json"))).find((x) => e.filmOf(dir, x, asset(x))), was = asset(film).video, cuts = () => (fs.existsSync(D("assets", "footage.json")) ? J(D("assets", "footage.json"))[film] : undefined), began = e.filmStart(asset(film), cuts()); let late = ""; try { await e.cutFilm(dir, film, { start: 1e6 }); } catch (x) { late = x.message; }
  is("another part of the film is shown", [await e.cutFilm(dir, film, { start: 0.5 }), e.filmStart(asset(film)), fs.existsSync(D("assets", asset(film).video)), await e.cutFilm(dir, film, { start: 0.5 })], [true, 0.5, true, false]); is("a moment past its end is refused", /end of the film/.test(late));
  e.undo(dir, last()); is("undone, it is the part it was, that is still there, and starts where it did", [asset(film).video, fs.existsSync(D("assets", was)), e.filmStart(asset(film), cuts())], [was, true, began]);
  is("after all that the film is as it was", [fs.readFileSync(D("scenes.json"), "utf8") === start || JSON.stringify(J(D("scenes.json"))) === JSON.stringify(JSON.parse(start)), JSON.stringify(J(D("assets", "assets.json"))) === startAssets], [true, true]);
  return `${e.history(dir).length} edits, each undone`;
}

async function notes() {
  const lib = await import(path.join(root, "tools/lib/notes.mjs")), tf = path.join(made[0], "timeline.json"), was = fs.readFileSync(tf, "utf8"), tl = JSON.parse(was), no = (fn) => { try { fn(); return false; } catch (e) { return e instanceof lib.NoteError; } };
  const c = tl.clips.find((c) => c.id === "C2-S3"), one = () => { const { now, why, frame, shot } = lib.readNotes(project)[0]; return [shot, now, why, frame - c.from]; }, put = (fn) => { const t = JSON.parse(was); fn(t.clips.find((x) => x.id === "C2-S3"), t); W(tf, t); }, answer = (what, text) => lib.answerNote(project, "N1", { do: what, text });
  is("a note needs words, and a moment in the film", [no(() => lib.addNote(project, { frame: c.from, text: " " })), no(() => lib.addNote(project, { frame: 1e9, text: "Too late" })), no(() => lib.addNote(project, { text: "No moment" })), no(() => lib.addNote(project, { what: "../x", frame: 1, text: "Elsewhere" })), no(() => lib.addNote(project, { what: "S9", frame: 1, text: "No such Short" })), lib.readNotes(project).length], [true, true, true, true, true, 0]);
  lib.addNote(project, { frame: c.from + 20, text: "Wrong number" }); is("it knows its shot and line", [one(), lib.readNotes(project)[0].line], [["C2-S3", "open", null, 20], J(P("scenes.json")).scenes.find((s) => s.id === "C2-S3").line_id]);
  put((x, t) => { for (const y of t.clips) y.from += 45; for (const q of [...(t.captions ?? []), ...(t.words ?? [])]) { q.start += 1.5; q.end += 1.5; } }); is("a shot that only moved keeps its note where it was", one(), ["C2-S3", "open", null, 65]);
  put((x) => { x.text = ["Other words"]; }); is("a shot that changed asks you to look", one(), ["C2-S3", "look", "changed", 20]);
  answer("still", "The colour too"); is("still wrong: open again, for the shot as it is now", [one().slice(1, 3), lib.readNotes(project)[0].log.at(-1).text], [["open", null], "The colour too"]);
  is("who fixed it has to say what was changed", no(() => answer("fixed", ""))); answer("fixed", "New colour"); is("and then you look, it is not closed", one().slice(1, 3), ["look", "fixed"]);
  answer("close"); is("you close it", [one().slice(1, 3), lib.openNotes(project).length], [["closed", null], 0]);
  fs.writeFileSync(tf, was); is("a closed one asks again if the shot changes", one().slice(1, 3), ["look", "again"]);
  W(tf, { ...tl, clips: tl.clips.filter((x) => x.id !== "C2-S3") }); is("a shot that is gone is said to be gone", [lib.readNotes(project)[0].why, lib.readNotes(project)[0].frame], ["gone", null]);
  fs.renameSync(tf, `${tf}.away`); is("while the preview is rebuilt, nothing is said to have changed, or written", [lib.readNotes(project)[0].now, no(() => answer("close"))], ["closed", true]); fs.renameSync(`${tf}.away`, tf); fs.writeFileSync(tf, was);
  // The Studio asks what is missing whenever the project changes: an answer that changes the project would set it off again, for ever.
  const logged = () => fs.statSync(P("runs", "events.jsonl")).size, size0 = logged(); await tool("maps/city.mjs"); await tool("maps/terrain.mjs"); is("asking what is missing writes nothing down", logged(), size0);
  is("the list for whoever fixes it", /N1 {2}Film {2}C2-S3 .*\n +Wrong number/.test(await tool("notes.mjs")));
  // The one list: steps of the work stay out, what you ticked off stays off until it says something else.
  const todo = [{ level: "warn", text: "Voice is stale", step: true }, { level: "info", text: "A remark", done: true }, { level: "fail", text: "Broken", scene: "C1-S1" }], lines = [{ id: "C1-L1", notes: [{ level: "warn", path: "numbers", text: "15 is in none" }] }], all = (d) => lib.corrections({ notes: lib.readNotes(project), todo, lines, filmed: true, done: lib.loadNotes(project).done, ...d });
  is("notes, checks, lines and the news in one list", all().list.map((x) => x.kind), ["note", "check", "check", "line", "check"]);
  lib.settle(project, "A remark"); is("what you dealt with leaves it", [all().list.length, all().settled.map((x) => x.text), no(() => lib.settle(project, "A remark"))], [4, ["A remark"], true]);
  is("other words come back", lib.corrections({ todo: [{ level: "info", text: "Another remark", done: true }], done: lib.loadNotes(project).done }).list.length, 1); lib.settle(project, "A remark", true); is("and it can be taken back", all().list.length, 5);
  is("the fact-checker's remarks know their line", lib.remarks("**C1-L1** Text\n> Rewritten: why\n> Later note: x\n\n**C1-L2** More\n> Other"), [{ line: "C1-L1", text: "Rewritten: why" }, { line: "C1-L2", text: "Other" }]);
  // What is left before the upload: one list, for the Overview and Publish.
  { const { leftOf } = await import(path.join(root, "tools/lib/left.mjs")), good = { shots: [{ rendered: true }], checks: { render: [{ name: "Loudness", level: "ok" }] }, video: { old: false }, pack: { written: true, built: true, stale: false } }, seen = { fresh: true, changed: 0, unclear: 0, edited: [], at: "2026-01-01" };
    const list = ({ s, list = [], settled = [], ...x } = {}) => leftOf({ s: { ...good, ...s }, wrong: { list, settled }, lock: { open: true, why: "" }, news: seen, ...x }), left = (x) => list(x).filter((r) => r.state !== "ok").map((r) => `${r.id} ${r.state}`), text = (x, id) => list(x).find((r) => r.id === id).text;
    is("nothing is left of a finished film, and what may change it comes first", [left(), list().map((r) => r.id)], [[], ["film", "corrections", "news", "editor", "package"]]);
    is("each thing left is named", [left({ s: { video: null } }), left({ s: { shots: [{ rendered: false }] } }), left({ s: { checks: { render: [{ name: "Loudness", level: "fail" }] } } }), left({ lock: { open: false, why: "1 fault to fix" } }), left({ s: { pack: { written: true, built: true, stale: true } } })], [["film todo"], ["film todo"], ["film todo"], ["editor todo"], ["package todo"]]);
    is("a note on the film holds it up, one on a Short does not", [left({ list: [{ kind: "note", id: "N1", note: { what: "film" } }] }), left({ list: [{ kind: "note", id: "N1", note: { what: "S1" } }] })], [["corrections todo"], []]);
    is("the news is asked for once, not as a correction as well", left({ news: null, list: [{ kind: "check", id: "news" }] }), ["news todo"]); const off = { news: null, settled: [{ id: "news" }] };
    is("ticked off is neither done nor left, and says so", [left(off), text(off, "news")], [["news off"], "Not checked, and you ticked that off"]); is("but what the check did find is left", left({ ...off, news: { ...seen, changed: 1 } }), ["news todo"]);
    const cut = lib.corrections({ filmed: true, news: { ...seen, edited: ["C1-L1"] } }).list; is("words changed since the news check are on Corrections too", [cut.map((x) => [x.id, x.done]), left({ list: cut, news: { ...seen, edited: ["C1-L1"] } })], [[["news", true]], ["news todo"]]); }
  { const { forLater, leftOf } = await import(path.join(root, "tools/lib/left.mjs")), open = [{ kind: "note", id: "N1", note: { what: "film" } }, { kind: "note", id: "N2", note: { what: "S1" } }, { kind: "note", id: "N3", note: { what: "S2" } }, { kind: "check", id: "c" }], later = (up) => forLater(open, up).filter((x) => x.later).map((x) => x.id), row = (up) => leftOf({ s: { shots: [{ rendered: false }], checks: {}, video: { old: false }, pack: { written: true, built: true, stale: true } }, wrong: { list: open, settled: [] }, lock: { open: true }, news: null, up }).map((r) => r.state);
    is("what is open about a video on YouTube is kept for another upload, and nothing else is", [later(), later({ film: {} }), later({ S1: {} }), later({ film: {}, S1: {}, S2: {} }), forLater(open, { film: {} }).length], [[], ["N1", "c"], ["N2"], ["N1", "N2", "N3", "c"], 4]);
    is("and nothing is left to do for that film", [row(), row({ S1: {} }), row({ film: {} })], [["todo", "todo", "todo", "ok", "todo"], ["todo", "todo", "todo", "ok", "todo"], ["off", "off", "off", "ok", "off"]]); }
  // What comes next: one ordered list, for the Overview and the Films page.
  { const { nextOf, missing, stepsOf } = await import(path.join(root, "tools/lib/next.mjs")), { leftOf } = await import(path.join(root, "tools/lib/left.mjs")), all = { elevenlabs: true, claude: true, blender: true, ffmpeg: true, python: true }, ids = ["script", "assets", "voice", "plan", "render"], seen = { fresh: true, changed: 0, unclear: 0, edited: [], at: "2026-01-01" };
    // A film that has only its script and its pictures; `is_` says how each stage stands, `off` which one broke off and why.
    const at = ({ now = {}, off = {}, bare = [], list = [], settled = [], news = null, up = {}, lock = { open: false, why: "Not looked at" }, looks = { look: 0, draft: 0, redo: 0, gone: [] }, setup = {}, voice = null, video = null, shots = [], shorts = [], pack = { written: true, built: false }, ...x } = {}) => {
      const s = { stages: ids.map((id) => ({ id, state: { script: "done", assets: "done", voice: "not run", plan: "not run", render: "not run", ...now }[id], stale: null, broke: off[id] ? { error: off[id] } : null })), checks: { assets: bare.length ? [{ name: "Every photo scene has a picture", level: "warn", scenes: bare }] : [], render: [] }, voice, video, film: video ? {} : null, shots, shorts, pack }, wrong = { list, settled };
      return stepsOf({ s, left: leftOf({ s, wrong, lock, news, up }), wrong, looks, news, up, setup: { ...all, ...setup }, ...x }); };
    const next = (x) => nextOf(at(x)), title = (x) => next(x)?.title, order = (x) => at(x).map((r) => r.id), done = { voice: "done", plan: "done", render: "done" }, whole = { now: done, voice: "real", video: { old: false }, shots: [{ rendered: true }], news: seen, lock: { open: true, why: "" }, pack: { written: true, built: true, stale: false } };
    is("the steps are in the order the work goes, the news before the voice", order(), ["script", "downloads", "pictures", "corrections", "facts", "news", "voice", "preview", "looks", "render", "editor", "package", "upload", "shorts"]);
    is("once the words are recorded, what you still change comes before the render, and the paid checks after it", order({ voice: "real", now: { voice: "done" } }), ["script", "downloads", "voice", "preview", "looks", "pictures", "corrections", "news", "render", "facts", "editor", "package", "upload", "shorts"]);
    { const say = (x) => { const n = next(x); return [n.id, n.buttons[0].action ?? n.buttons[0].to]; }, recorded = { voice: "real", now: done, news: seen }, unseen = { ...whole, lock: { open: false, why: "x" }, editor: "new" }, note = { kind: "note", id: "N1", note: { what: "film", now: "open" } };
      is("a recorded film with changes: your notes, the render, and only then the check of what is on screen", [say({ ...recorded, screen: 2, list: [note] }), say({ ...recorded, now: { ...done, render: "not run" }, screen: 2 })[0], say({ ...unseen, screen: 2 })], [["corrections", "corrections"], "render", ["facts", "check-round"]]);
      is("a line already found wrong is put right before the render", order({ ...recorded, lines: { bad: 1, unchecked: 0, source: 0, unread: 0 } }).slice(6, 10), ["corrections", "facts", "news", "render"]);
      is("more than one check is one press, one alone is itself", [say({ screen: 2 }), say({ screen: 2, news: seen }), say({ lines: { bad: 0, unchecked: 1, source: 0, unread: 0 }, screen: 1, news: seen }), say({ ...whole, screen: 2 }), say({ ...whole, news: { ...seen, fresh: false } }), say({ ...unseen, news: { ...seen, fresh: false } })].map((x) => x[1]), ["check-round", "check-screen", "check-round", "check-screen", "check-news", "check-round"]);
      is("the news is checked before the changes are rendered, alone", say({ ...unseen, shots: [{ rendered: false }], screen: 2, news: { ...seen, fresh: false } }), ["news", "check-news"]);
      const { firstFix } = await import(path.join(root, "tools/lib/round.mjs")), { toSettle } = await import(path.join(root, "tools/lib/left.mjs")), list = [note, { ...note, note: { what: "film", now: "look" } }, { ...note, note: { what: "S1", now: "open" } }, { kind: "check", id: "a" }, { kind: "check", id: "b", act: "check-screen" }, { kind: "check", id: "news" }];
      is("what is still to be fixed is said before a check is paid for, not what only the check can clear", [firstFix(toSettle(list)), firstFix(list, "S1"), firstFix(toSettle(list.slice(4)))], ["You still have 1 note open and 1 correction from the checks. Fix them first, so that you pay once.", "You still have 1 note open. Fix it first, so that you pay once.", null]); }
    is("one thing after the other leads to the voice", [title({ now: { script: "not run", assets: "not run" } }), title({ now: { assets: "not run" } }), title({ downloads: 2, bare: ["C1-S1"] }), title({ bare: ["C1-S1"] }), title({ screen: 2 }), title({ list: [{ kind: "check", id: "a" }] }), title(), title({ news: seen })],
      ["Write the script", "Find the pictures", "2 things to download", "1 shot without a picture", "Fact-check what is on screen in 2 shots", "1 correction to look through", "Check the news before you record", "Record the narration"]);
    const labels = (x) => next(x).buttons.map((b) => b.label); is("what is only good sense can be gone past, a line nobody checked cannot", [labels().at(-1), next().buttons.at(-1).action, labels({ lines: { bad: 0, unchecked: 1, source: 0, unread: 0 } })], ["Record anyway", "voice", ["See the cost", "See them"]]);
    is("a check is not asked for twice, as a step and as a correction", title({ list: [{ kind: "check", id: "a", act: "check-screen" }, { kind: "check", id: "news" }, { kind: "line", id: "b", path: "check" }] }), "Check the news before you record");
    is("a run that broke off comes before advice, and says why", [["assets", { bare: ["C1-S1"] }], ["voice", {}], ["plan", { voice: "real", now: { voice: "done", plan: "failed" } }], ["render", { voice: "real", now: { voice: "done", plan: "done" } }]].map(([id, x]) => { const n = next({ ...x, off: { [id]: "No answer\nat line 1" } }); return [n.id, n.state, n.text, n.buttons[0].label]; }),
      [["pictures", "fail", "No answer", "Try again"], ["voice", "fail", "No answer", "Try again"], ["preview", "fail", "No answer", "Try again"], ["render", "fail", "No answer", "Try again"]]);
    is("one that no longer matters does not", [title({ ...whole, off: { assets: "No answer", voice: "No answer" } })], ["Ready to upload"]);
    is("what has to be done first is still first", title({ downloads: 1, off: { voice: "No answer" } }), "1 thing to download");
    is("a missing key is said where it stops the work", [next({ news: seen, setup: { elevenlabs: false } }).need.includes("ELEVENLABS_API_KEY"), /narrator/.test(next({ news: seen, narrator: false }).need), next({ news: seen, setup: { blender: false } }).need, missing({ ...all, blender: false }).length], [true, true, undefined, 1]);
    is("3D shots are looked at before the film is rendered, and one without its set is named", [title({ voice: "real", now: { voice: "done", plan: "done" }, looks: { look: 2, draft: 1, redo: 0, gone: ["C1-S2"] } }), /C1-S2 asks for a 3D set that is not there/.test(next({ voice: "real", now: { voice: "done", plan: "done" }, looks: { look: 2, draft: 1, redo: 0, gone: ["C1-S2"] } }).text)], ["Look at 2 3D shots", true]);
    is("rendered, it is the list that Publish shows", [title({ ...whole, news: { ...seen, fresh: false } }), title({ ...whole, lock: { open: false, why: "x" } }), title({ ...whole, pack: { written: true, built: false } }), title(whole)], ["Check it against the news again", "Have the editor check it", "Build the upload package", "Ready to upload"]);
    is("on YouTube, only its Shorts are left", [title({ up: { film: {} }, shorts: [{ id: "S1" }, { id: "S2" }] }), title({ up: { film: {}, S1: {} }, shorts: [{ id: "S1" }] })], ["2 Shorts still to go up", undefined]); }
  answer("remove"); is("a note can be deleted, and its number is not used again", [lib.readNotes(project).length, lib.addNote(project, { frame: c.from + 20, text: "Again" }).id], [0, "N2"]); fs.rmSync(P("notes.json"));
}

async function render() {
  const film = P("film-out.mp4"), draft = () => tool("assemble/remotion.mjs", "--draft", ...(flag("blender") ? [] : ["--no-3d"]), "--out", film);
  await draft();
  timeline = readTimeline();
  const { checkRender } = await import(path.join(root, "tools/lib/checks.mjs"));
  const { blackSpots } = await import(path.join(root, "tools/lib/checks.mjs")), dark = (name, on) => { const f = P(`${name}.mp4`); execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=white:s=320x180:r=30:d=6,drawbox=c=black:t=fill:enable='${on}'`, "-pix_fmt", "yuv420p", f]); return blackSpots(f).length; };
  is("a film may fade out, but not go black", [dark("fade", "gte(t,5.2)"), dark("hole", "between(t,2,3)"), dark("dead-end", "gte(t,3)")], [0, 1, 1]);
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
  // The picture of a note's moment: drawn when the shot has changed since it was rendered, else cut from its kept clip.
  const { addNote } = await import(path.join(root, "tools/lib/notes.mjs")), { frameOf } = await import(path.join(root, "tools/assemble/segments.mjs")), size = (f) => execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=width,height", "-of", "csv=p=0", f]).toString().trim();
  const t = readTimeline(), at = (id) => t.clips.find((c) => c.id === id).from + 30; addNote(project, { frame: at("C2-S3"), text: "See this" }); const tf = path.join(made[0], "timeline.json"); fs.renameSync(tf, `${tf}.away`); setTimeout(() => fs.renameSync(`${tf}.away`, tf), 1500); await tool("notes.mjs", "--picture", "N1"); // asked while the preview is being rebuilt, it waits
  is("a note gets its picture", size(P("notes", "N1.jpg")), `${t.width / 2},${t.height / 2}`); is("a shot rendered as it stands is not drawn again", [await frameOf(project, t, at("C2-S8"), P("notes", "kept.jpg")), size(P("notes", "kept.jpg"))], [true, `${t.width / 2},${t.height / 2}`]); fs.rmSync(P("notes"), { recursive: true }); fs.rmSync(P("notes.json"));
  fs.writeFileSync(P("scenes.json"), before); await tool("assemble/plan.mjs", "--remotion");
  is("put back as it was, the yes holds", state(project, "cut"), "approved");
}

async function pack() {
  // A picture you added yourself is credited like any other: its file is named C1-S2.own1.jpg.
  const tf = path.join(made[0], "timeline.json"), cf = P("assets", "CREDITS.md"), kept = [tf, cf].map((f) => [f, fs.readFileSync(f, "utf8")]), t = J(tf), shot = t.clips.find((c) => c.id === "C2-S8");
  shot.mine = "C2-S8.own1.jpg"; W(tf, t); fs.appendFileSync(cf, "\n- C2-S8: My own page. https://example.org/mine\n");
  await tool("package.mjs"); is("a picture added by hand is in the source list", /My own page: https:\/\/example\.org\/mine/.test(fs.readFileSync(path.join(made[1], "sources.txt"), "utf8")));
  // A page that is quoted, not free: named in the description, never among the pictures called free.
  fs.appendFileSync(cf, "- C2-S8: A Magazine, 1977: short excerpt, not public domain. https://example.org/quoted (C2-S8.own1.jpg)\n- C2-S8: My drawing, all rights reserved (C2-S8.own1.jpg)\n"); await tool("package.mjs");
  { const said = fs.readFileSync(path.join(made[1], "description.txt"), "utf8"); is("a quoted page is credited by name, with or without an address", [/A Magazine, 1977: short excerpt, not public domain: https:\/\/example\.org\/quoted/.test(said), /^My drawing, all rights reserved$/m.test(said)], [true, true]); }
  // A shot that shows another file now does not credit the one it had, and a page the fact sheet lists twice is one line.
  { const ff = P("facts.json"), was = fs.readFileSync(ff, "utf8"), d = J(ff), one = d.sources.find((s) => s.url && s.kind !== "other" && d.facts.some((f) => f.source_ids.includes(s.id)));
    for (const f of d.facts) if (f.source_ids.includes(one.id)) f.source_ids.push("S99"); d.sources.push({ ...one, id: "S99", title: "The same page again" }); W(ff, d);
    shot.mine = "C2-S8.own2.jpg"; W(tf, t); fs.appendFileSync(cf, "- C2-S8: The page it shows now (C2-S8.own2.jpg)\n");
    try { await tool("package.mjs"); const all = fs.readFileSync(path.join(made[1], "sources.txt"), "utf8"); is("only the file a shot shows is credited, and one page is listed once", [/The page it shows now/, /My drawing/, /The same page again/].map((x) => x.test(all)), [true, false, false]); }
    finally { fs.writeFileSync(ff, was); } }
  // A 3D scene built after a photo whose licence asks for a name gives it; one built after a free picture is in the full list only.
  { const own = process.env.OWN_SETS, had = fs.existsSync(own); fs.mkdirSync(own, { recursive: true }); fs.writeFileSync(path.join(own, "mypier.py"), "#"); W(path.join(own, "sets.json"), { mypier: { what: "a pier", from: ["photograph of a pier (A. Name, CC BY 3.0) https://example.org/pier", "etching of a pier, 1822 (public domain)"], views: { a: "it" } } });
    const c = t.clips.find((c) => c.id === "C2-S8"), was3d = c.scene3d; c.scene3d = { set: "mypier", view: "a" }; W(tf, t);
    try { await tool("package.mjs"); const [said, all] = ["description.txt", "sources.txt"].map((f) => fs.readFileSync(path.join(made[1], f), "utf8")); is("a photo a 3D scene was built after is credited where its licence asks for it", [/3D scene modelled after: photograph of a pier \(A\. Name, CC BY 3\.0\): https:\/\/example\.org\/pier/.test(said), /etching of a pier/.test(said), /etching of a pier/.test(all)], [true, false, true]); }
    finally { c.scene3d = was3d; if (!had) fs.rmSync(own, { recursive: true }); } }
  for (const [f, was] of kept) fs.writeFileSync(f, was);
  await tool("package.mjs");
  const dir = made[1], text = fs.readFileSync(path.join(dir, "description.txt"), "utf8");
  // Someone beside a map: the words and the circles are drawn, and the head stays clear.
  { const box = path.join(made[0], "package"), at = path.join(tmp, "pinned.jpg"), props = path.join(tmp, "pinned.json"); fs.mkdirSync(box, { recursive: true });
    try { for (const [name, color] of [["m.png", "0x104060:s=1920x1080"], ["c.png", "0x808080:s=600x900"]]) execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", `color=${color}`, "-frames:v", "1", path.join(box, name)]);
      W(props, { project: path.basename(made[0]), thumb: { layout: "person", lines: ["One", "Two"], accent: 1, side: "left", color: "red", image: "package/m.png", cutout: "package/c.png", map: null, at: { left: 1240, top: 66, width: 680 }, free: Array(54).fill(1240), pins: [{ x: 400, y: 800 }], ring: 60 } });
      await sh("node", [path.join(root, "remotion/node_modules/@remotion/cli/remotion-cli.js"), "still", "src/thumbnail.tsx", "Thumbnail", at, `--props=${props}`, "--image-format=jpeg", "--log=error"], { cwd: path.join(root, "remotion") });
      const px = execFileSync("ffmpeg", ["-v", "error", "-i", at, "-f", "rawvideo", "-pix_fmt", "rgb24", "-"], { maxBuffer: 1 << 27 }), red = (x, y) => { const i = (y * 1920 + x) * 3; return px[i] > 200 && px[i + 1] < 120; };
      is("a circled place has its ring, and the map shows inside it", [red(400, 740), red(400, 800), red(464, 800)], [true, false, true]);
    } finally { fs.rmSync(box, { recursive: true, force: true }); } }
  is("three thumbnails", ["A", "B", "C"].filter((t) => fs.existsSync(path.join(dir, `thumbnail-${t}.jpg`))), ["A", "B", "C"]);
  is("the description has chapters, sources and the AI voice note", ["CHAPTERS\n0:00 ", "SOURCES\nTreaty text", "Narrated with an AI voice"].filter((x) => !text.includes(x)), []);
  is("subtitles match the film's captions", (fs.readFileSync(path.join(dir, "subtitles.srt"), "utf8").match(/-->/g) ?? []).length, timeline.captions.length);
}

// The editor's check of a finished film, and the lock it holds on Publish.
async function editor() {
  const lib = await import(path.join(root, "tools/lib/editor.mjs")), film = path.join(root, "out", `${slug}.mp4`), run = (...a) => sh("node", [path.join(root, "tools/script-agent/editor.mjs"), "--project", project, ...a]);
  const now = () => lib.reportOf(project), no = (fn) => { try { fn(); return false; } catch (e) { return e.message; } }, pageLock = () => /"film":\{"open":true/.test(fs.readFileSync(path.join(made[1], "lock.js"), "utf8")), asked = () => requests("claude").filter((r) => /^editor/.test(r.stage)); let from = asked().length;
  is("without a film there is nothing to publish", [now().state, now().open], ["none", false]);
  try {
    fs.copyFileSync(P("film-out.mp4"), film); is("a film nobody looked at is locked", [now().state, now().open], ["new", false]);
    await run("--measure"); is("measuring is free, finds no fault here, and opens nothing", [now().findings.filter((x) => x.level === "must").map((x) => x.text), now().open, asked().length - from], [[], false, 0]);
    const told = await run("--estimate"); is("the price is said before anything is sent", [/\d+ of \d+ shots to look at: about \$[\d.]+ to \$[\d.]+/.test(told), asked().length - from], [true, 0]);
    const { roundOf } = await import(path.join(root, "tools/lib/round.mjs")), round = (...a) => tool("script-agent/round.mjs", "--project", project, ...a), had = fs.existsSync(P("news.json")) ? fs.readFileSync(P("news.json")) : null;
    is("one round knows which checks are needed", roundOf(project), { needs: ["news", "editor"], late: false, off: false });
    { const { corrections, settle } = await import(path.join(root, "tools/lib/notes.mjs")), text = corrections({ filmed: true }).list[0].text; settle(project, text); is("the news, ticked off, is not asked for", [roundOf(project).needs, roundOf(project).off], [["editor"], true]); settle(project, text, true); }
    { const list = JSON.parse(await round("--estimate", "--json")); is("and says the price of each, for nothing", [list.map((x) => x.id), list.every((x) => x.usd > 0), /\d+ of \d+ shots/.test(list[1].what), asked().length - from], [["news", "editor"], true, true, 0]); }
    { const l = J(P("lines.json")), was = fs.readFileSync(P("lines.json")); l[0].text += " Changed."; W(P("lines.json"), l); is("a film whose words changed since has to be rendered before the editor sees it", [roundOf(project).late, roundOf(project).needs.includes("editor")], [true, false]); fs.writeFileSync(P("lines.json"), was); }
    is("only checks there are", await refused(() => round("--checks", "everything"), /--checks takes/), true);
    is("one that fails stops the round before the next", [await refused(() => sh("node", [path.join(root, "tools/script-agent/round.mjs"), "--project", project], { env: { ...env, SELFTEST_DIR: path.join(tmp, "not-there") } }), /did not finish, so 1 more was not started/), now().state], [true, "new"]);
    const tried = await run("--only", "C1-S2,C2-S3"), one = asked().slice(from); is("instructions can be tried on two shots, and nothing comes of it", [one.map((x) => x.stage), one[0].shots, /One man is seen/.test(tried), now().state], [["editor-look"], ["C1-S2", "C2-S3"], true, "new"]);
    is("only on shots there are", await refused(() => run("--only", "C9-S9"), /Not in this film/)); from = asked().length;
    is("a limit too small stops it", await refused(() => run("--max-usd", "0.01"), /limit is/)); is("and still nothing is open", now().open, false);
    const told_ = await round(), news = requests("claude").filter((r) => /^news/.test(r.stage)).length, first = asked().slice(from), r = now();
    is("the round runs them one after the other, and then there is nothing left to pay for", [/The news|about today \(1 of 2\)/.test(told_), /finished film \(2 of 2\)/.test(told_), news > 0, roundOf(project).needs, /checked as it now stands/.test(await round())], [true, true, true, [], true]);
    if (had) fs.writeFileSync(P("news.json"), had); else fs.rmSync(P("news.json"));
    is("every shot is seen once, then the whole", [first.map((x) => x.stage), first[0].shots.length, first[0].pictures], [["editor-look", "editor-cut"], timeline.clips.length, timeline.clips.length]);
    is("what the second look drops is gone, what it adds is there", r.findings.filter((x) => x.by === "eye").map((x) => [x.shot, x.level]), [["C1-S2", "should"], ["C2-S3", "could"]]);
    const { requestsOf, requestOf } = await import(path.join(root, "tools/lib/requests.mjs")), mine = requestsOf(project).sent.filter((x, _, l) => x.step === "editor" && x.run === l.find((y) => y.step === "editor").run), look = requestOf(project, mine[1].run, mine[1].id), work = lib.workOf(project);
    is("what it was shown and what it answered are kept", [mine.map((x) => x.stage), look.question.filter((b) => b.picture).length, /One man is seen/.test(look.answer)], [["editor-cut", "editor-look-1"], timeline.clips.length, true]);
    is("and so is how the second look ruled", work.ruled.map((x) => [x.shot, x.keep, x.why]), [["C1-S2", true, "Seen"], ["C2-S8", false, "Seen"]]); is("with every shot, what was seen and heard in it", [work.shots.length, work.shots.every((s) => s.shows && s.fits === "yes" && s.now), work.shots.some((s) => s.said.length > 10)], [timeline.clips.length, true, true]);
    is("a point without an answer keeps it locked", [r.state, r.open, pageLock(), /point/.test(r.why)], ["open", false, false, true]);
    const eye = r.findings.find((x) => x.shot === "C1-S2"); is("it stays only with a reason", no(() => lib.answer(project, "film", eye.id, { do: "stays", why: " " })) !== false);
    for (const x of r.findings.filter((x) => x.level === "should")) lib.answer(project, "film", x.id, { do: "stays", why: "It is meant that way" }); is("answered, it opens, and a suggestion holds nothing up", [now().state, now().open, pageLock()], ["clear", true, true]);
    lib.answer(project, "film", eye.id, { do: "back" }); is("an answer taken back locks it again", [now().open, pageLock()], [false, false]);
    const made1 = lib.answer(project, "film", eye.id, { do: "correct" }); is("a finding becomes a note on its shot, once", [made1.shot, now().findings.find((x) => x.id === eye.id).note, no(() => lib.answer(project, "film", eye.id, { do: "correct" })) !== false, now().open], ["C1-S2", made1.note, true, false]);
    // Fixed in the plan is not in the video: the point says so, until a render has the shot as it is planned.
    { const { answerNote, readNotes } = await import(path.join(root, "tools/lib/notes.mjs")), tf = path.join(made[0], "timeline.json"), was = fs.readFileSync(tf, "utf8"), at = fs.statSync(tf), old = fs.statSync(film), fate = () => { const r = now(); return [r.findings.find((x) => x.id === eye.id).fate, r.waiting]; }, video = () => lib.withVideo(project, readNotes(project)).find((n) => n.id === made1.note).video, stamp = (f, s) => { const d = new Date(Date.now() + s * 1000); fs.utimesSync(f, d, d); };
      is("a point on Corrections is not fixed yet", [...fate(), video()], ["open", 0, null]);
      answerNote(project, made1.note, { do: "close" }); is("closed without a change, it says so", [...fate(), video(), now().open], ["closed", 0, "in", false]);
      const plan = (id) => { const t = JSON.parse(was); t.clips.find((c) => c.id === id).credit = "Another credit"; W(tf, t); stamp(tf, 3); };
      plan("C2-S3"); is("another shot's change is not its fix, but the film is behind", [now().findings.find((x) => x.shot === "C2-S3").fate, now().behind], ["changed", true]);
      plan("C1-S2"); is("changed in the plan, it waits for a render", [...fate(), video(), now().why, now().open], ["changed", 1, "waiting", "1 changed and waiting for a render", false]);
      answerNote(project, made1.note, { do: "fixed", text: "The credit" }); answerNote(project, made1.note, { do: "close" }); is("closing the note does not put it in the video", [...fate(), video()], ["waiting", 1, "waiting"]);
      const t = JSON.parse(was); for (const q of t.words ?? []) q.start += 0.3; W(tf, t); stamp(tf, 3); if (t.words) is("a new take of a line counts as a change", video(), "waiting");
      plan("C1-S2"); fs.appendFileSync(film, "again"); stamp(film, 6); is("rendered, it is in the video, and the editor has yet to look", [video(), now().state, now().earlier.map((x) => [x.shot, x.fate, x.note])], ["in", "new", [["C1-S2", "in", made1.note]]]);
      fs.writeFileSync(tf, was); fs.utimesSync(tf, at.atime, at.mtime); fs.copyFileSync(P("film-out.mp4"), film); fs.utimesSync(film, old.atime, old.mtime); is("and as it was, it is as it was", [now().state, now().waiting], ["open", 0]); }
    lib.answer(project, "film", eye.id, { do: "stays", why: "It is meant that way" });
    { const sf = P("runs", "editor", "film.json"), was = fs.readFileSync(sf, "utf8"); W(sf, { ...JSON.parse(was), rules: 0 }); is("a file measured by older rules is measured again before it opens", [now().state, now().open], ["new", false]); fs.writeFileSync(sf, was); is("and is open as before", now().open); }
    // Another file, with a flash in one shot: locked again, and only that shot is paid for.
    const c = timeline.clips.find((x) => x.visual === "data_card" && x.id !== "C1-S2"), f = c.from + (c.frames >> 1);
    await sh("ffmpeg", ["-v", "error", "-y", "-i", P("film-out.mp4"), "-vf", `drawbox=x=0:y=0:w=iw/2:h=ih:c=white:t=fill:enable='eq(n,${f})+eq(n,${f + 6})+eq(n,${f + 12})'`, "-c:v", "libx264", "-crf", "16", "-preset", "veryfast", "-c:a", "copy", film]);
    const later = new Date(Date.now() + 2000); fs.utimesSync(film, later, later);
    is("a new file is locked, whatever was said of the last one", [now().state, now().open], ["new", false]); const n = asked().length;
    await run("--measure"); const flash = now().findings.filter((x) => x.level === "must"); is("a flash is found, in its shot", flash.map((x) => [x.shot, x.kind]), [[c.id, "flash"]]);
    is("a measured fault cannot be talked away", /only a new render/.test(no(() => lib.answer(project, "film", flash[0].id, { do: "stays", why: "I like it" })))); await run();
    is("shots that did not change are not paid for again", (asked()[n]?.shots ?? []).length <= 1);
    is("answers about them still hold, and the fault keeps it locked", [now().findings.find((x) => x.id === eye.id)?.said?.why, now().must, now().open], ["It is meant that way", 1, false]);
    is("the film's file is held back, a preview is not", [path.relative(root, film), `out/package/${slug}/subtitles.srt`, `out/preview/${slug}/C1.draft.mp4`].map((x) => lib.waitsFor(project, x)), ["film", "film", null]);
    // The file for YouTube: the same render under the film's title, one at a time. A file of yours in that folder stays.
    { const up = await import(path.join(root, "tools/lib/upload-file.mjs")), a = up.nameForUpload(project), dir = path.dirname(a), pk = P("upload.json"), was = fs.readFileSync(pk, "utf8"), own = path.join(dir, "mine.mp4"), names = () => fs.readdirSync(dir).filter((f) => f.endsWith(".mp4")).sort();
      is("the file for YouTube is the render under its title", [path.basename(a), fs.statSync(a).ino === fs.statSync(film).ino], [`${up.uploadName(J(pk).title_used ?? J(pk).titles[0].text)}.mp4`, true]); fs.writeFileSync(own, "x");
      W(pk, { ...J(pk), title_used: "Who Sold It: The Canal?" }); up.nameForUpload(project); is("with another title it has that name only, and what you put there stays", names(), ["Who Sold It - The Canal.mp4", "mine.mp4"]);
      is("it waits for the editor, and a Short's for its own check", [path.relative(root, path.join(dir, "x.mp4")), `out/package/${slug}/shorts/S2/A title.mp4`, `out/package/${slug}/shorts/S2.mp4`].map((x) => lib.waitsFor(project, x)), ["film", "S2", "S2"]); fs.rmSync(own); fs.writeFileSync(pk, was); }
    const tl = path.join(made[0], "timeline.json"), was = fs.statSync(tl); fs.utimesSync(tl, new Date(Date.now() + 9000), new Date(Date.now() + 9000)); is("a film that is behind its plan is not checked", await refused(() => run("--measure"), /changed since this render/)); fs.utimesSync(tl, was.atime, was.mtime);
  } finally { fs.rmSync(film, { force: true }); fs.rmSync(P("notes.json"), { force: true }); }
}

// Ideas and the news check have no film to wait for, so they get a small folder of their own.
async function ideas() {
  const lib = await import(path.join(root, "tools/lib/ideas.mjs")), { channelOf, secondsOf, readYouTube } = await import(path.join(root, "tools/lib/youtube.mjs")), { newsOf } = await import(path.join(root, "tools/lib/news.mjs"));
  is("a channel is known by name, id or address", ["@Some.Name", "https://www.youtube.com/@name1/videos", `youtube.com/channel/UC${"x".repeat(22)}`, "a name", "https://example.org/@name"].map((c) => { const w = channelOf(c); return w?.handle ?? w?.id ?? null; }), ["@Some.Name", "@name1", `UC${"x".repeat(22)}`, null, null]);
  is("a video's length is read", ["PT58S", "PT21M5S", "PT1H2M", "P0D"].map(secondsOf), [58, 1265, 3720, 0]);
  // Trending: asked of a stand-in in this process, so nothing goes out.
  { const t = await import(path.join(root, "tools/lib/trending.mjs")), dir = path.join(tmp, "trending"), real = globalThis.fetch, calls = [], now = new Date(), set = { searches: ["one search"], channels: ["@here", "@gone"] }, reply = (x) => new Response(JSON.stringify(x));
    const info = { en: { defaultAudioLanguage: "en-GB" }, hi: { defaultAudioLanguage: "hi" }, plain: {}, script: { title: "Большая новость" }, live: { defaultAudioLanguage: "en", liveBroadcastContent: "live" }, short: { defaultAudioLanguage: "en" }, mine: { defaultAudioLanguage: "fr" } }, views = { en: "10", plain: "900", mine: undefined };
    globalThis.fetch = async (u, init) => { const url = new URL(u), what = url.pathname.split("/").at(-1), q = url.searchParams; calls.push({ what, q: Object.fromEntries(q), key: new Headers(init.headers).get("x-goog-api-key"), open: /test-key/.test(url.href) });
      if (what === "search") return reply({ items: (q.get("q") ? ["plain"] : ["en", "hi", "plain", "script", "live", "short"]).map((videoId) => ({ id: { videoId } })) });
      if (what === "channels") return reply(q.get("forHandle") === "@gone" ? {} : { items: [{ contentDetails: { relatedPlaylists: { uploads: "UU" } } }] });
      if (what === "playlistItems") return reply({ items: [["mine", 1], ["older", 9]].map(([videoId, d]) => ({ contentDetails: { videoId, videoPublishedAt: new Date(now - d * 864e5).toISOString() } })) });
      return reply({ items: q.get("id").split(",").map((id) => ({ id, snippet: { title: `Video ${id}`, channelTitle: "A channel", publishedAt: now.toISOString(), ...info[id] }, statistics: { viewCount: views[id] ?? undefined }, contentDetails: { duration: id === "short" ? "PT58S" : "PT12M" } })) }); };
    try {
      is("nothing is read before you ask", t.loadTrending(dir, "week", set), null); const r = await t.readTrending(dir, "week", set, { key: "test-key", now }), searches = calls.filter((c) => c.what === "search");
      is("the most watched come first, in English, without Shorts or running streams", r.groups.map((g) => [g.name, g.videos.map((v) => v.id)]), [["News and politics", ["plain", "en"]], ["Education", ["plain", "en"]], ["one search", ["plain"]], ["Channels you follow", ["mine"]]]);
      is("views that are hidden are not a zero", r.groups[3].videos[0].views, null); is("a channel that is gone is named there too", r.missing, ["@gone"]);
      is("it takes the searches it says, all of this week", [searches.length, t.callsFor(set), searches.every((c) => now - new Date(c.q.publishedAfter) < 7.01 * 864e5)], [6, 6, true]); is("the key is in no address here either", calls.some((c) => c.open || c.key !== "test-key"), false);
      const at = (h, s = set) => t.loadTrending(dir, "week", s, +now + h * 36e5); is("a reading is old after half a day, or when you look for something else", [at(1).fresh, at(13).fresh, at(1, { ...set, searches: ["another"] }).fresh], [true, false, false]);
      is("and is deleted after 30 days, whichever period you look at", [t.loadTrending(dir, "month", set, +now + 31 * 864e5), fs.existsSync(path.join(dir, "cache", "trending.json"))], [null, false]);
    } finally { globalThis.fetch = real; } }
  // Rising searches: the file Google Trends gives, in both its shapes.
  { const { readList, addRising, loadRising, dropRising } = await import(path.join(root, "tools/lib/rising.mjs")), dir = path.join(tmp, "rising"), no = (t, n) => { try { readList(t, n); return "read"; } catch (e) { return e.message; } }, add = (more, at) => addRising(dir, more, new Date(at));
    const parts = "\uFEFFCategory: All categories\n\nTOP\na song,100\nnews today,45\nrare,<1\n\nRISING\nred sea,Breakout\n\"who owns \"\"it\"\", now\",\"+4,500%\"\nred sea,+70%\n", heads = "query,search interest,increase percent\r\na strait,80,\"5,200%\"\r\na war,20,Breakout\r\na flag,7,110\r\n";
    is("a list with two parts is read as Google wrote it", readList(parts), { rising: [{ q: "red sea", value: "Breakout" }, { q: 'who owns "it", now', value: "+4,500%" }], top: [{ q: "a song", value: "100" }, { q: "news today", value: "45" }, { q: "rare", value: "<1" }] });
    is("and one with headings, by its name or by what is in it", [readList(heads, "rising.csv"), readList(heads).rising.length, readList(heads, "top-queries.csv").top.map((x) => x.value), readList("Query;Interest\nx y;12\n").top], [{ rising: [{ q: "a strait", value: "+5,200%" }, { q: "a war", value: "Breakout" }, { q: "a flag", value: "+110%" }], top: [] }, 3, ["80", "20", "7"], [{ q: "x y", value: "12" }]]);
    is("another file is refused, with what to do", [no("Day,panama: (Worldwide)\n2026-12-01,55\n"), no(""), no("Trends,Search volume,Started\nx,200K+,today\n")].map((m) => [/no list of searches/.test(m), /Trending now/.test(m)]), [[true, false], [true, false], [false, true]]);
    add({ text: parts }, "2026-12-01"); add({ text: heads, name: "top.csv", about: " The  Canal " }, "2026-12-02"); add({ text: heads, name: "rising.csv", about: "the canal" }, "2026-12-09"); const l = loadRising(dir);
    is("each subject keeps its last list, and rising and top may come apart", l.map((x) => [x.about, x.rising?.at.slice(0, 10), x.top?.at.slice(0, 10)]), [["the canal", "2026-12-09", "2026-12-02"], ["", "2026-12-01", "2026-12-01"]]);
    for (const x of l) dropRising(dir, x.id); is("and can be removed", [loadRising(dir), fs.existsSync(path.join(dir, "cache", "rising.json"))], [[], false]); }
  const all = path.join(tmp, "films"), dir = path.join(all, lib.IDEAS), film = path.join(all, "a-film"), mine = path.join(tmp, "ideas-requests"), my = { env: { ...env, SELFTEST_DIR: mine, YOUTUBE_API_KEY: "test-key" } }; for (const d of [mine, film]) fs.mkdirSync(d, { recursive: true });
  const find = (more, e = my) => sh("node", [path.join(root, "tools/script-agent/ideas.mjs"), "--projects", all, ...more], e), asked = (s) => requests(s, mine);
  W(path.join(film, "run.json"), { topic: "A film that is already made" });
  lib.saveSettings(dir, { searches: ["one search"], channels: ["https://youtube.com/@here", "@gone"] }); is("a bad channel is refused", (() => { try { lib.saveSettings(dir, { searches: [], channels: ["no channel"] }); return "saved"; } catch (e) { return e instanceof lib.IdeaError; } })());
  await find(["--estimate"]); is("an estimate asks nobody", asked().length, 0);
  is("a refused YouTube key stops before anything is paid", await refused(() => find([], { env: { ...my.env, YOUTUBE_API_KEY: "wrong" } }), /did not accept the key.*Nothing was spent/s)); is("Claude was not asked", asked("claude").length, 0);
  const out = await find([]), d = lib.loadIdeas(dir), by = Object.fromEntries(d.ideas.map((i) => [i.title, i]));
  is("a channel that is gone is named", /no channel @gone/.test(out)); is("the key is in no address", asked("youtube").some((r) => r.keyInAddress), false);
  is("the search is told what is made, and sees no Shorts or old videos", [/A film that is already made/, /"long1"/, /"short1"/, /"old1"/].map((re) => re.test(asked("claude").find((r) => r.stage === "ideas").prompt)), [true, true, false, false]);
  is("the best-grounded idea comes first", d.ideas[0].title, "Real link");
  is("a link without a source, or with one never seen, is only a likeness", ["Real link", "Claimed cause", "Invented source"].map((t) => by[t].link.kind), ["direct", "parallel", "parallel"]);
  is("an address is read however it is written, and nothing else is one", ["site.org/a?b=1", "<https://site.org/a>", "[A page](https://site.org/a)", "https://site.org/a.", "search result 4", "Reuters", "javascript:alert(1)", ""].map(lib.address), ["https://site.org/a?b=1", "https://site.org/a", "https://site.org/a", "https://site.org/a", null, null, null, null]);
  is("a source keeps the address of the page that was found", by["Real link"].link.sources.map((s) => [s.url, !!s.unseen]), [["https://www.example.org/then/", false]]); is("one without an address is named, not dropped in silence", /no address came with it: Example/.test(by["Claimed cause"].notes.join()));
  is("without a list of pages found, no source counts as seen", lib.settle([{ ...by["Real link"], link: { ...by["Real link"].link, kind: "direct" } }])[0].link.kind, "parallel");
  is("the second call gets the pages that were found", asked("claude").find((r) => r.stage === "ideas-grade").pages, ["https://news.example.org/now", "https://www.example.org/then/"]);
  const filed = path.join(dir, "cache", "searches"); is("what a search wrote down is kept, without the videos", fs.readdirSync(filed).map((f) => { const n = J(path.join(filed, f)); return [n.text, n.answer.ideas.length, "youtube" in n]; }), [["Notes on three ideas.", 4, false]]);
  is("a likeness may not be told as a cause", /never say or suggest that one caused/.test(lib.briefOf(by["Claimed cause"])) && lib.briefOf({ ...by["Claimed cause"], angle: "x ".repeat(400) }).length <= 600);
  const tube = path.join(dir, "cache", "youtube.json"); is("only videos an idea points to are kept, apart from the ideas", [J(tube).scans[0].videos.map((v) => v.id), /Video long1|123456/.test(fs.readFileSync(path.join(dir, "ideas.json"), "utf8"))], [["long1"], false]);
  is("and deleted after 30 days", [lib.loadVideos(dir, Date.now() + 29 * 864e5).length, lib.loadVideos(dir, Date.now() + 31 * 864e5).length, fs.existsSync(tube)], [1, 0, false]);
  lib.mark(dir, "I1", "dismissed"); await find(["--topic", "Quiet history"]); const e = lib.loadIdeas(dir);
  is("a history without news says so, and older ideas stay as you left them", [e.ideas[0].id, e.ideas[0].link.kind, e.searches.at(-1).verdict, e.ideas.find((i) => i.id === "I1").status], ["I5", "none", "Nothing current connects.", "dismissed"]);
  // Stopped after the search was paid for: the same command goes on from its notes.
  const before = asked("claude").length; await refused(() => find(["--topic", "Costly history", "--max-usd", "1"], { env: { ...my.env, SELFTEST_TOKENS: "60000" } }), /limit/); is("a search already paid for is kept", fs.existsSync(path.join(dir, "cache", "notes.json")));
  await find(["--topic", "Costly history"]); is("and not paid for twice", asked("claude").slice(before).map((r) => r.stage), ["ideas", "ideas-grade"]);
  // The news check
  W(path.join(film, "lines.json"), [{ id: "C1-L1", text: "Somebody holds the office today." }, { id: "C1-L2", text: "It is still so." }]); await sh("node", [path.join(root, "tools/script-agent/news.mjs"), "--project", film], my);
  const n = newsOf(film); is("what moved is found, an answer without a source is none, an unknown line is dropped", n.items.map((i) => [i.id, i.status, !!i.rewrite]), [["C1-L1", "changed", true], ["C1-L2", "unclear", false]]);
  { const { sayStill } = await import(path.join(root, "tools/lib/news.mjs")), no = (f) => { try { f(); return "saved"; } catch (e) { return e.constructor.name; } };
    is("an answer needs a reason and a real link, and a line the check knows", [no(() => sayStill(film, "C1-L2", { why: " " })), no(() => sayStill(film, "C1-L2", { why: "I read it", url: "javascript:alert(1)" })), no(() => sayStill(film, "C9-L9", { why: "I read it" })), no(() => sayStill(film, "C1-L2", { back: true }))], ["NewsError", "NewsError", "NewsError", "NewsError"]);
    sayStill(film, "C1-L2", { why: "The ministry says so", url: "https://example.org/a" }); const s = newsOf(film), i = s.items.find((x) => x.id === "C1-L2"); is("still true, on your word, is no longer open", [s.unclear, s.changed, i.said.why, i.said.url], [0, 1, "The ministry says so", "https://example.org/a"]);
    const was = fs.readFileSync(path.join(film, "news.json"), "utf8"), again = JSON.parse(was); again.items.find((x) => x.id === "C1-L2").now = "Something else was found"; const later = (more) => { again.items = [again.items[0], ...more.map((x) => ({ ...i, said: undefined, now: "Something else was found", ...x }))]; W(path.join(film, "news.json"), again); const x = newsOf(film); return [x.unclear, x.changed - 1]; };
    is("and the next check does not ask again when it finds no source once more", later([{}]), [0, 0]);
    is("it does when a source says it is no longer so", later([{ status: "changed" }]), [0, 1]);
    is("and when it is about something else in the line, which can be answered too", [later([{}, { says: "a ministry was moved abroad" }]), (sayStill(film, "C1-L2", { why: "I looked" }), newsOf(film).items.map((x) => x.said?.why ?? null))], [[1, 0], [null, "The ministry says so", "I looked"]]);
    sayStill(film, "C1-L2", { back: true }); sayStill(film, "C1-L2", { back: true }); sayStill(film, "C1-L2", { why: "The ministry says so", url: "https://example.org/a" });
    { const l = path.join(film, "lines.json"), had = fs.readFileSync(l, "utf8"), text = "It is still so, they say."; W(l, JSON.parse(had).map((x) => (x.id === "C1-L2" ? { ...x, text } : x))); is("and when the words changed", later([{ text }]), [1, 0]); fs.writeFileSync(l, had); }
    fs.writeFileSync(path.join(film, "news.json"), was); sayStill(film, "C1-L2", { back: true }); is("it can be taken back", newsOf(film).unclear, 1); }
  W(path.join(film, "lines.json"), [{ id: "C1-L1", text: "Somebody new holds the office today." }, { id: "C1-L2", text: "It is still so." }]); const m = newsOf(film, Date.now() + 8 * 864e5);
  is("a changed line needs checking again, and so does everything after a week", [m.items.map((i) => i.id), m.edited, n.fresh, m.fresh], [["C1-L2"], ["C1-L1"], true, false]);
  { // A line that only lost a sentence was read already; new words, or an open finding about what went, were not
    const f = path.join(film, "news.json"), was = fs.readFileSync(f, "utf8"), n = JSON.parse(was), two = "It is still so. They said it in May.", put = (status, text) => { W(f, { ...n, at: new Date().toISOString(), items: [{ ...n.items.find((i) => i.id === "C1-L2"), text: two, status }], read: { "C1-L2": two } }); W(path.join(film, "lines.json"), [{ id: "C1-L2", text }]); const x = newsOf(film); return [x.edited.includes("C1-L2"), x.items.length]; };
    is("a line that only got shorter needs no new check", [put("holds", "It is still so."), put("holds", "It is still so today."), put("changed", "It is still so."), put("unclear", "They said it in May.")], [[false, 1], [true, 0], [true, 0], [true, 0]]); fs.writeFileSync(f, was); }
  is("nothing asked for the internet", asked("BLOCKED").length, 0);
  return "news, history, YouTube";
}

async function status() {
  const out = await tool("status.mjs");
  is("the status page knows every stage", (out.match(/(Script|Assets|Voice|Plan): done/g) ?? []).length, 4);
  is("the status page is written", fs.existsSync(P("runs", "status.html")));
  // What a shot is told to check: a warning about it, not one about the shot that had its number in an older plan.
  const log = P("runs", "events.jsonl"), was = fs.readFileSync(log, "utf8"), from = was.split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.tool === "script-agent").at(-1), told = (id) => J(P("runs", "state.json")).scenes.find((s) => s.id === id).notes.map((n) => n.text);
  for (const [step, msg] of [["C2-S3", "your change did not fit the new plan: C2-S3, on “Old words”: backdrop: gone"], ["C2-S4", "a real warning"]]) fs.appendFileSync(log, JSON.stringify({ ...from, type: "warn", step, msg }) + "\n");
  await tool("status.mjs", "--json"); is("an old plan's message is not pinned on the shot that has its number now", [told("C2-S3").some((t) => /did not fit/.test(t)), told("C2-S4").includes("a real warning")], [false, true]); fs.writeFileSync(log, was);
  const aside = path.join(tmp, "aside"); await sh("node", ["--input-type=module", "-e", `const { startRun } = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/lib/runlog.mjs")).href)}); startRun(${JSON.stringify(aside)}, "plan", { tool: "t" }); console.warn("words not spoken in C2-S14a today");`]);
  // A run from a terminal or by Claude keeps what it prints and who it is, for the Studio. What the Studio or another run starts does not.
  { const go = async (name, more, code) => { const dir = path.join(tmp, name), e = { ...env, ...more }; for (const k of Object.keys(e)) if (e[k] === undefined) delete e[k]; await sh("node", ["--input-type=module", "-e", `import { execFileSync } from "node:child_process"; const { startRun } = await import(${JSON.stringify(pathToFileURL(path.join(root, "tools/lib/runlog.mjs")).href)}); const log = startRun(${JSON.stringify(dir)}, "plan", { tool: "t", argv: ["--set", "x", "--key", "hidden"] }); ${code}`], { env: e }).catch(() => {}); const at = path.join(dir, "runs", "outside"), all = fs.existsSync(at) ? fs.readdirSync(at) : []; return all.length ? { n: all.length, ...J(path.join(at, all.find((f) => f.endsWith(".json")))), said: fs.readFileSync(path.join(at, all.find((f) => f.endsWith(".log"))), "utf8") } : null; };
    const claude = await go("out-1", { RUN_BY: undefined, CLAUDECODE: "1" }, `console.log("one"); console.warn("two"); log.cost(0.25); log.cost(0.5); process.stdout.write("three");`);
    is("a run outside the Studio keeps what it prints, who started it and what it cost, and no secret", [claude.said, claude.by, claude.cost, claude.status, !!claude.ended, claude.argv], ["one\ntwo\nthree", "claude", 0.75, "ok", true, ["--set", "x", "--key", "***"]]);
    const hand = await go("out-2", { RUN_BY: undefined, CLAUDECODE: undefined }, `execFileSync("node", ["--input-type=module", "-e", 'const { startRun } = await import(' + JSON.stringify(${JSON.stringify(pathToFileURL(path.join(root, "tools/lib/runlog.mjs")).href)}) + '); startRun(' + JSON.stringify(${JSON.stringify(path.join(tmp, "out-2"))}) + ', "plan", { tool: "inner" });']); throw new Error("it broke");`);
    is("one that breaks says so, and a run it started itself is not listed beside it", [hand.by, hand.status, /it broke/.test(hand.said), hand.n], ["terminal", "failed", true, 2]);
    is("what the Studio starts is not kept twice", await go("out-3", { RUN_BY: "studio" }, `console.log("x");`), null); }
  is("a warning finds a shot whose number has a letter", fs.readFileSync(path.join(aside, "runs", "events.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === "warn")?.step, "C2-S14a");
  // Playing a whole film to check it is slow, so it is done once per film, not after every edit.
  if (fs.existsSync(P("film-out.mp4"))) {
    const film = path.join(root, "out", `${path.basename(project)}.mp4`), kept = P("runs", "render-check.json"), tl = path.join(made[0], "timeline.json");
    fs.copyFileSync(P("film-out.mp4"), film);
    try { await tool("status.mjs"); const at = fs.statSync(kept).mtimeMs; fs.utimesSync(tl, new Date(), new Date()); await tool("status.mjs"); is("an edit does not check the finished film again", fs.statSync(kept).mtimeMs, at); } finally { fs.rmSync(film, { force: true }); }
  }
}

// ---------------------------------------------------------------- run
const t0 = Date.now(), gitBefore = tracked();
let finished = false;
try {
  const ff = (...a) => sh("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", ...a]);
  const ready = Promise.all([ff("testsrc2=s=1200x900:r=1", "-frames:v", "1", P("photo.jpg")), ff("color=c=0xe8dfc8:s=1200x1600:r=1,drawbox=x=200:y=300:w=800:h=20:c=0x333333:t=fill,drawbox=x=200:y=715:w=800:h=20:c=0x333333:t=fill,drawbox=x=200:y=1100:w=600:h=20:c=0x333333:t=fill", "-frames:v", "1", P("page.jpg")),
    ff("testsrc=s=640x480:r=25:d=8", "-pix_fmt", "yuv420p", P("film.mp4"))]);
  const apart = Promise.all([step("Code is valid", code), step("Small parts", parts), step("Evidence on its page", evidence), step("Few words on photos", labels), step("Lessons of a film", lessons), step("The ways to write Shorts", shortsWays), step("Git holds no media or keys", gitClean), step("Ideas and the news check", ideas)]);
  await ready;
  if (await step("Script agent", script)) {
    await step("What was asked", asked);
    await step("Eval of the fact-checker", evals);
    await step("Lines nobody has checked", linesChecked);
    const both = await Promise.all([step("Archive pictures", assets), step("Voice", voice), step("Limit, going on, own changes", limits), step("Story", story), step("Archive film", realFilm), step("Busy archives", busyFilm), step("Busy photo search", busyPhotos), step("US National Archives", usArchives), step("Another picture picked", changedPick)]);
    if (both.every(Boolean) && await step("Plan", plan)) {
      await step("Notes and corrections", notes);
      await step("Changes to a shot", shots); await step("Blender, when it fails", blender);
      await apart; // the render gets the machine to itself
      if (!quick) { const drawn = await step("Render every kind of shot", render); if (drawn) { await step("Sides, a dive and key words", sided); await step("Fix one shot", correction); await step("Upload package", pack); await step("The editor and the lock", editor); } }
      else await step("Sides, a dive and key words", sided);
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
