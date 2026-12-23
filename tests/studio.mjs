#!/usr/bin/env node
// Checks the Studio's server: who may ask, which files it hands out, what it agrees to run, and that edits save and undo.
//
//   npm run test:studio -- --project _some-copy      while the Studio is running (npm run studio)
//
// It edits the project it is given (and undoes it), so give it a copy, whose name starts with "_". Nothing is paid for.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";

const opt = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; }, port = Number(opt("--port", 4600)), P = opt("--project");
if (!P?.startsWith("_")) { console.error("Give it a copy of a project, named with a leading underscore: --project _test-copy"); process.exit(1); }
const root = path.resolve(import.meta.dirname, "..");
// A copy of a film whose cut was approved has that yes too: here it has to be asked for.
execFileSync("node", ["tools/approve.mjs", "cut", "--project", `projects/${P}`, "--withdraw"], { cwd: root, stdio: "ignore" });
execFileSync("node", ["tools/approve.mjs", "3d", "--project", `projects/${P}`, "--withdraw"], { cwd: root, stdio: "ignore" });
const ask = (method, path, { body, headers = {}, ours = true } = {}) => new Promise((ok, no) => {
  const data = body === undefined ? null : Buffer.isBuffer(body) ? body : JSON.stringify(body);
  const r = http.request({ host: "127.0.0.1", port, method, path, headers: { host: `localhost:${port}`, ...(ours && method !== "GET" ? { "x-studio": "1", "content-type": "application/json" } : {}), ...(data ? { "content-length": Buffer.byteLength(data) } : {}), ...headers } }, (res) => { const b = []; res.on("data", (d) => b.push(d)); res.on("end", () => { const t = Buffer.concat(b).toString(); let j = null; try { j = JSON.parse(t); } catch { /* a file */ } ok({ code: res.statusCode, json: j, text: t }); }); });
  r.setTimeout(30000, () => { r.destroy(new Error(`${method} ${path}: no answer in 30 s`)); }); r.on("error", no); r.end(data ?? undefined);
});
const get = (p) => ask("GET", `/api${p}`), post = (p, body) => ask("POST", `/api${p}`, { body }), put = (p, body) => ask("PUT", `/api${p}`, { body });
let bad = 0, n = 0; const is = (what, ok, got) => { n++; if (!ok) { bad++; console.log(`FAIL  ${what}: ${JSON.stringify(got)?.slice(0, 300)}`); } };
const job = (action, params, token) => post("/jobs", { project: P, action, params, token });

// ---------------------------------------------------------------- who may ask
is("another host name is refused", (await ask("GET", "/api/projects", { headers: { host: `evil.example:${port}` } })).code === 403);
is("a form on another site cannot start work", (await ask("POST", "/api/jobs", { ours: false, body: { project: P, action: "plan" } })).code === 403);
is("a script on another site cannot either", (await ask("POST", "/api/jobs", { headers: { origin: "https://evil.example" }, body: { project: P, action: "plan" } })).code === 403);
// ---------------------------------------------------------------- files
for (const u of ["/media/project/../.env", "/media/project/%2e%2e/%2e%2e/.env", `/media/project/${P}/facts.json`, `/media/project/${P}/audio/.cache/x.json`, "/media/out/../package.json", "/media/public/..%2f..%2fpackage.json", "/assets/../../server.mjs", `/media/project/${P}/script.md`]) { const r = await ask("GET", u); is(`${u} is not handed out`, r.code === 404 || /<title>Studio/.test(r.text), [r.code, r.text.slice(0, 80)]); }
const part = await ask("GET", `/media/project/${P}/audio/voice.wav`, { headers: { range: "bytes=0-3" } }); is("part of a sound file can be fetched", part.code === 206 && part.text === "RIFF", [part.code, part.text.slice(0, 8)]);
is("a range past the end is refused", (await ask("GET", `/media/project/${P}/audio/voice.wav`, { headers: { range: "bytes=99999999999-" } })).code === 416);
// ---------------------------------------------------------------- what may run
const started = async () => (await get("/jobs")).json.length, atFirst = await started();
for (const [what, project, action, params] of [["an unknown action", P, "rm", {}], ["a project outside the folder", "../x", "plan", {}], ["a project that is not there", "_nowhere", "plan", {}], ["a shot name with a command in it", P, "render", { only: "C1-S1; rm -rf x" }], ["a shot name that is a flag", P, "render", { only: "--fresh" }], ["too many Shorts", P, "write-shorts", { count: 50 }], ["a topic that is a flag", P, "script", { topic: "--from report now", minutes: 5 }], ["a script written into the ideas", "_ideas", "script", { topic: "A long enough topic", minutes: 5 }], ["a film rendered from the ideas", "_ideas", "plan", {}], ["an idea search inside a film", P, "find-ideas", {}], ["an idea that is a flag", "_ideas", "find-ideas", { topic: "--estimate" }], ["a hundred ideas", "_ideas", "find-ideas", { count: 100 }], ["a film from an idea that is not there", "_new-film", "script", { topic: "A long enough topic", minutes: 5, idea: "I99999" }], ["a three-hour film", P, "script", { topic: "A long enough topic", minutes: 180 }]]) { const r = await post("/jobs", { project, action, params }); is(`${what} is refused`, r.code === 400, r); }
const free = await job("write-shorts", { count: 3 }); is("paid work without approval is refused", [400, 409].includes(free.code) && !free.json.id, free);
is("a made-up approval is refused", [400, 409].includes((await job("write-shorts", { count: 3 }, "00000000-0000-4000-8000-000000000000")).code));
const q = await post("/quote", { project: P, action: "write-shorts", params: { count: 2 } });
if (q.code === 200) { is("a quote has a price", q.json.usd > 0 && q.json.token, q.json); is("approval for 2 does not buy 5", (await job("write-shorts", { count: 5 }, q.json.token)).code === 409); is("an approval is used up by one try", (await job("write-shorts", { count: 2 }, q.json.token)).code === 409); }
is("the test voice cannot replace a real one", (await job("test-voice", {})).code === 400);
for (const [what, project, action, params = {}] of [["an idea search", "_ideas", "find-ideas"], ["a news check", P, "check-news"], ["the editor's check", P, "check-edit", { again: true }], ["an eval", "_evals", "run-eval", { set: "panama" }]]) is(`${what} without approval is refused`, [400, 409].includes((await post("/jobs", { project, action, params })).code));
const ideas = await get("/ideas"); is("the ideas are listed, and no key with them", ideas.code === 200 && Array.isArray(ideas.json.ideas) && !/AIza|sk-ant/.test(ideas.text)); is("the ideas are not a film", !(await get("/projects")).json.projects.some((p) => p.slug === "_ideas") && (await get("/projects/_ideas")).code === 400);
{ const t = await get("/trending/week"); is("what is trending can be read, and no key with it", t.code === 200 && t.json.calls > 0 && !/AIza/.test(t.text)); is("only a week or a month", (await get("/trending/year")).code === 400 && (await post("/trending/constructor", {})).code === 400); is("another site cannot use up the searches", (await ask("POST", "/api/trending/week", { headers: { origin: "https://evil.example" }, body: {} })).code === 403); }
{ const mine = (await get("/rising")).json.lists.map((l) => l.id), about = "zz a studio test", r = await post("/rising", { text: "RISING\nred sea,Breakout\n", about }), l = (await get("/rising")).json.lists.find((x) => x.about === about); is("a list from Google Trends is taken", r.code === 200 && l?.rising.rows[0].q === "red sea", r.json);
  is("a file that is none is refused", (await post("/rising", { text: "nothing", about })).code === 400 && (await post("/rising", {})).code === 400); is("and removed again, with yours left alone", (await ask("DELETE", `/api/rising/${l?.id}`, {})).code === 200 && (await get("/rising")).json.lists.map((x) => x.id).join() === mine.join()); }
is("a channel that is none is refused", (await put("/ideas/settings", { searches: [], channels: ["; rm"] })).code === 400); is("an idea cannot be marked made by hand", (await put("/ideas/I1", { status: "made" })).code === 400);
{ const now = await started(); is("nothing was started by any of this", now === atFirst, [atFirst, now]); }
// ---------------------------------------------------------------- editing, and back again
const before = (await get(`/projects/${P}/script`)).json, line = before.lines[5], words = `${line.text} Word 77.`, history = () => get(`/projects/${P}/history`).then((r) => r.json);
is("a line is saved", (await put(`/projects/${P}/lines/${line.id}`, { text: words, fact_ids: line.fact_ids })).json?.changed === true);
let now = (await get(`/projects/${P}/script`)).json.lines[5]; is("the new words are there, unrecorded, with a warning about 77", now.text === words && !now.recorded && now.notes.some((x) => /77/.test(x.text)), now);
is("words you changed are not taken for checked", now.check?.state === "unchecked" && now.check.why === "hand" && now.notes.some((x) => x.path === "check"), now);
{ const one = await post("/quote", { project: P, action: "check-lines", params: { only: line.id } }); if (one.code === 200) is("and one line can be checked, for a price said first", one.json.usd > 0 && one.json.usd < 1 && !!one.json.token, one.json); is("which waits for your yes", [400, 409].includes((await job("check-lines", { only: line.id })).code)); is("only a line can be named", (await post("/quote", { project: P, action: "check-lines", params: { only: "; rm" } })).code === 400); }
{ const rec = await post("/quote", { project: P, action: "voice", params: {} }); is("and are not recorded before that", rec.code !== 200 && /fact-check|narrator|key/i.test(rec.json?.error ?? ""), rec.json); }
is("an empty line is refused", (await put(`/projects/${P}/lines/${line.id}`, { text: "  " })).code === 400); is("a line that is not there is refused", (await put(`/projects/${P}/lines/C9-L9`, { text: "x" })).code === 400);
const lineRight = (id, x) => post(`/projects/${P}/lines/${id}/right`, x), lineNow = async () => (await get(`/projects/${P}/script`)).json.lines[5], odd = now.notes.find((x) => /77/.test(x.text));
is("a line's note is not dismissed without a reason", (await lineRight(line.id, { path: odd?.path, why: "" })).code === 400); is("a line that is not there has nothing to be right about", (await lineRight("C9-L9", { path: "numbers", why: "Because" })).code === 400);
is("with a reason it is", (await lineRight(line.id, { path: odd?.path, why: "Only for this test" })).code === 200); now = await lineNow(); is("and is shown on its line", !now.notes.some((x) => x.path === odd?.path) && now.right[0]?.why === "Only for this test", now);
is("undoing brings the line's note back", (await lineRight(line.id, { path: odd?.path, back: true })).code === 200 && (await lineNow()).notes.some((x) => /77/.test(x.text)));
is("the edit is undone", (await post(`/projects/${P}/undo/${(await history())[0].n}`, {})).code === 200); now = (await get(`/projects/${P}/script`)).json.lines[5]; is("the old words are back and recorded", now.text === line.text && now.recorded, now);
const b = (await get(`/projects/${P}/board`)).json, shot = b.scenes.find((s) => s.on_screen_text.length && ["data_card", "archive_photo"].includes(s.visual)), three = b.scenes.find((s) => s.scene3d?.set === "harbour") ?? b.scenes.find((s) => s.visual === "scene3d"), scene = (id, x) => put(`/projects/${P}/scenes/${id}`, x);
is("a shot is saved", (await scene(shot.id, { on_screen_text: ["Changed words"] })).json?.changed === true);
for (const [what, id, x] of [["a kind it has nothing for", shot.id, { visual: "org_chart" }], ["a field that is not for editing", shot.id, { description: "x" }], ["a start the line does not say", shot.id, { starts_at: "zebra crossing" }], ["someone else's missing picture", shot.id, { picture: "C9-S9" }], ...(three ? [["a 3D set that is not there", three.id, { scene3d: { set: "castle" } }], ["a camera that is not there", three.id, { scene3d: { set: three.scene3d.set, view: "moon" } }]] : [])]) is(`${what} is refused`, (await scene(id, x)).code === 400);
is("a text file is not taken as a picture", (await ask("POST", `/api/projects/${P}/scenes/${shot.id}/picture?credit=a&licence=b`, { headers: { "content-type": "image/jpeg" }, body: Buffer.from("not a picture") })).code === 400);
is("the shot is put back", (await post(`/projects/${P}/undo/${(await history())[0].n}`, {})).code === 200);
const after = (await get(`/projects/${P}/board`)).json.scenes.find((s) => s.id === shot.id); is("exactly as it was", JSON.stringify(after) === JSON.stringify(shot), [after, shot]);
// ---------------------------------------------------------------- marks on a page, a shot more or less, the part of a film, another take
const del = (p) => ask("DELETE", `/api${p}`), boardNow = async () => (await get(`/projects/${P}/board`)).json, undoLast = async () => (await post(`/projects/${P}/undo/${(await history())[0].n}`, {})).code === 200, shotsThen = (await boardNow()).scenes;
const sheet = shotsThen.find((s) => s.visual === "document" && s.marks.length && s.asset?.images?.length);
if (sheet) {
  const read = (await get(`/projects/${P}/scenes/${sheet.id}/page`)).json; is("a page comes with its words and its marks", read?.lines?.flat().length > 20 && read.marks.length === sheet.marks.length && read.width > 0, [read?.lines?.length, read?.marks]);
  const line = read.lines.find((l) => l.length > 2), box = [line[0].box[0], Math.min(line[0].box[1], line[1].box[1]), line[1].box[2], Math.max(line[0].box[3], line[1].box[3])], spoken = b.lines[sheet.line_id].split(" ").slice(0, 2).join(" ");
  is("words are marked on it", (await scene(sheet.id, { marks: [{ boxes: [box], say: spoken }] })).json?.changed === true); const marked = (await boardNow()).scenes.find((s) => s.id === sheet.id); is("and the shot has that mark", marked.marks.length === 1 && marked.marks[0].say === spoken, marked.marks);
  is("a mark outside the page is refused", (await scene(sheet.id, { marks: [{ boxes: [[0, 0, 1e6, 10]], say: spoken }] })).code === 400); is("the marks are put back", await undoLast() && JSON.stringify((await boardNow()).scenes.find((s) => s.id === sheet.id)) === JSON.stringify(sheet));
} else console.log("note  this copy has no page with marks");
const roomy = Object.entries(b.lines).map(([id, t]) => [id, t.split(/\s+/), shotsThen.filter((s) => s.line_id === id).length]).filter((x) => x[2] === 1).sort((x, y) => y[1].length - x[1].length)[0];
if (roomy) {
  const [line_id, said] = roomy, fresh = { line_id, starts_at: said.slice(Math.floor(said.length / 2)).slice(0, 4).join(" "), visual: "title_card", on_screen_text: ["Only for this test"] }, added = await post(`/projects/${P}/scenes`, fresh); is("a shot is added", !!added.json?.id, added);
  is("and is in the film", (await boardNow()).scenes.some((s) => s.id === added.json.id)); is("a second one on the same word is refused", (await post(`/projects/${P}/scenes`, fresh)).code === 400);
  is("it is taken out again", (await del(`/projects/${P}/scenes/${added.json.id}`)).code === 200 && !(await boardNow()).scenes.some((s) => s.id === added.json.id)); is("both can be undone", await undoLast() && (await boardNow()).scenes.some((s) => s.id === added.json.id) && await post(`/projects/${P}/undo/${(await history()).find((e) => e.id === added.json.id && !e.before.scene && !e.undoes).n}`, {}).then((r) => r.code === 200));
}
is("the film cannot lose the shot it opens on", (await del(`/projects/${P}/scenes/${shotsThen[0].id}`)).code === 400); is("a shot that is not there cannot be taken out", (await del(`/projects/${P}/scenes/C9-S9`)).code === 400);
const reel = shotsThen.find((s) => s.film); if (reel) { is("another part of a film is cut", (await put(`/projects/${P}/scenes/${reel.id}/film`, { start: 5 })).json?.changed === true && (await boardNow()).scenes.find((s) => s.id === reel.id).film.start === 5); is("a moment that is none is refused", (await put(`/projects/${P}/scenes/${reel.id}/film`, { start: "x" })).code === 400); is("and the part there was comes back", await undoLast() && (await boardNow()).scenes.find((s) => s.id === reel.id).film.start === reel.film.start); } else console.log("note  this copy has no archive film");
is("the shots are as they were", JSON.stringify((await boardNow()).scenes) === JSON.stringify(shotsThen)); is("every change can be listed", (await history()).every((e) => e.before && e.after));
is("recording a line again is not free", [400, 409].includes((await job("voice", { again: line.id })).code)); is("one line at a time, and only a line", (await job("voice", { again: "C1-L1,C1-L2" })).code === 400 && (await job("voice", { again: "; rm" })).code === 400); is("a recording has to be chosen", (await job("take", { line: line.id, n: 0 })).code === 400);
is("a recording is only served from its own folder", (await ask("GET", `/media/take/${P}/..%2f..%2fcaptions.json`)).code !== 200 && (await ask("GET", `/media/take/${P}/0123456789abcdef.1.mp3`)).code === 404);
const made = (await get(`/projects/${P}/agent`)).json; is("the script agent's steps and lines can be read", made?.steps.length > 10 && made.lines.length > 0 && made.lines.every((l) => b.lines[l.id] === l.text), made?.steps?.length); is("a project that is not there has none", (await get("/projects/_nowhere/agent")).code === 400); is("a 3D idea that is not on the list cannot be wanted", (await post(`/projects/${P}/ideas3d/nothing`, { state: "wanted" })).code === 400);
// The lock on Publish: what the editor has not passed is not handed out, whoever asks.
{ const pub = (await get(`/projects/${P}/publish`)).json, e = pub?.editor?.film, must = e?.findings.find((x) => x.level === "must"); is("Publish says whether it is open, and why not", !!e && (e.open || e.why.length > 5) && (await get(`/projects/${P}`)).json.locks.film.open === e.open, e);
  if (e?.file && !e.open) is("a film the editor has not passed is not handed out", (await post("/reveal", { file: e.file })).code === 423); else console.log("note  this copy has no locked film");
  is("only a finding of the report can be answered", (await post(`/projects/${P}/editor/film/nothing`, { do: "stays", why: "Because" })).code === 400 && (await post(`/projects/${P}/editor/..%2fx/nothing`, { do: "stays", why: "Because" })).code >= 400);
  const asked = (await get(`/projects/${P}/requests`)).json, one = asked?.sent[0] ?? asked?.now[0]; is("the requests can be listed, and one read whole", Array.isArray(asked?.sent) && (!one || (await get(`/projects/${P}/requests/${one.run}/${one.id}`)).json?.system.length > 10)); is("and only from their own folder", (await get(`/projects/${P}/requests/..%2f..%2f/run`)).code >= 400);
  // A run started outside the Studio: followed while it goes, read back after, and never stopped or started from here.
  { const { RUN_BY, ...bare } = process.env, start = (code) => spawn("node", ["--input-type=module", "-e", `const { startRun } = await import(${JSON.stringify(path.join(root, "tools/lib/runlog.mjs"))}); const log = startRun(${JSON.stringify(path.join(root, "projects", P))}, "plan", { tool: "footage", argv: [] }); ${code}`], { env: { ...bare, CLAUDECODE: "1" }, stdio: "ignore" });
    const old = new Set((await get("/jobs")).json.map((j) => j.id)), mine = async () => (await get("/jobs")).json.find((j) => j.by && j.project === P && !old.has(j.id)), until = async (ok) => { let j; for (const t0 = Date.now(); Date.now() - t0 < 15000 && !ok(j = await mine());) await new Promise((r) => setTimeout(r, 150)); return j; };
    const c = start(`console.log("https://example.org/2025/01/21/x"); console.log("3/9 done"); log.cost(0.4); await new Promise((r) => setTimeout(r, 6000));`), j = await until((x) => x?.progress && x.cost);
    is("a run Claude started is listed while it goes, with how far it is and what it has cost", j?.state === "running" && j.by === "claude" && j.progress.done === 3 && j.progress.of === 9 && j.cost === 0.4, j); is("what it prints can be read", /3\/9 done/.test((await get(`/jobs/${j?.id}/log`)).json?.text ?? "")); is("it cannot be stopped from here", (await post(`/jobs/${j?.id}/stop`, {})).code === 400);
    const over = await until((x) => x && x.state !== "running"); is("and is done when it is done", over?.state === "done" && !!over.endedAt, over); await new Promise((r) => (c.exitCode === null ? c.on("exit", r) : r())); old.add(j?.id);
    const k = start("await new Promise((r) => setTimeout(r, 30000));"); await until((x) => x?.state === "running"); k.kill("SIGKILL"); const cut = await until((x) => x && x.state !== "running"); is("one that is killed is not shown as running for ever", cut?.state === "stopped" && /Cut off/.test(cut.error ?? ""), cut); }
  { const past = (await get("/past/_evals")).json; is("the evals and the ideas have their past runs too, a film has not here", Array.isArray(past?.runs) && past.spent >= 0 && (await get("/past/_ideas")).code === 200 && (await get(`/past/${P}`)).code === 400, past); }
  const ev = (await get("/evals")).json; is("the evals can be read, and are no film", Array.isArray(ev?.sets) && !(await get("/projects")).json.projects.some((x) => x.slug === "_evals") && (await get("/projects/_evals")).code === 400, ev);
  { const r = ev?.sets.flatMap((s) => s.runs)[0]; is("the tool calls of an eval can be read, and only of a run that is there", (!r || (await get(`/evals/calls/${r.id}`)).code === 200) && (await get("/evals/calls/..%2f..%2fx")).code >= 400); }
  is("an eval runs nowhere else, and only with a set's name", (await post("/jobs", { project: P, action: "run-eval", params: { set: "panama" } })).code === 400 && (await post("/quote", { project: "_evals", action: "run-eval", params: { set: "--dir" } })).code === 400 && (await post("/jobs", { project: "_evals", action: "render", params: {} })).code === 400);
  is("a missed error needs its line", (await post("/evals/missed", { film: P, line: "C9-L99", text: "Wrong", wrong: "It is", kind: "date" })).code === 400);
  is("the editor's work can be read", !!(await get(`/projects/${P}/editor`)).json?.film.report);
  if (must) is("a measured fault cannot be answered away", (await post(`/projects/${P}/editor/film/${must.id}`, { do: "stays", why: "I like it" })).code === 400); }

// ---------------------------------------------------------------- "This is right"
// An edit rebuilds the preview, and for that second the page shows its last whole state: ask when it is done.
for (const t0 = Date.now(); (await get("/jobs")).json.some((j) => j.project === P && ["queued", "running"].includes(j.state)) && Date.now() - t0 < 60000;) await new Promise((r) => setTimeout(r, 100));
const doubt = async () => (await get(`/projects/${P}`)).json.todo.filter((t) => t.path && t.scene), right = (id, x) => post(`/projects/${P}/scenes/${id}/right`, x), all = await doubt();
is("a shot that is not there has nothing to be right about", (await right("C9-S9", { path: "quote", why: "Because" })).code === 400); is("a note that is not there neither", (await right(shot.id, { path: "nowhere", why: "Because" })).code === 400);
if (all.length) {
  const one = all[0]; is("a note is not dismissed without a reason", (await right(one.scene, { path: one.path, why: "" })).code === 400 && (await doubt()).length === all.length);
  is("with a reason it goes", (await right(one.scene, { path: one.path, why: "It says so on the page" })).code === 200 && (await doubt()).length === all.length - 1);
  is("and is shown on its shot", (await get(`/projects/${P}/board`)).json.scenes.find((s) => s.id === one.scene).right[0]?.why === "It says so on the page");
  is("undoing brings it back", (await right(one.scene, { path: one.path, back: true })).code === 200 && (await doubt()).length === all.length);
} else console.log("note  this copy has no note about what is on screen, so \"This is right\" was only refused, not used");
// ---------------------------------------------------------------- notes, and the one list
const page = async () => (await get(`/projects/${P}`)).json, note = (id, x) => post(`/projects/${P}/notes${id ? `/${id}` : ""}`, x), first = await page(), spotted = first.shots[3], mine = async () => (await page()).wrong.list.filter((x) => x.kind === "note" && x.text === "Only for this test"); // the film may have others open
is("a note needs words and a moment", (await note("", { what: "film", frame: spotted.from, text: "" })).code === 400 && (await note("", { what: "film", frame: 1e9, text: "Too late" })).code === 400 && (await note("", { what: "../..", frame: 1, text: "Elsewhere" })).code === 400);
const noted = await note("", { what: "film", frame: spotted.from + 5, text: "Only for this test" }); is("a note is saved on its shot", noted.json?.shot === spotted.id && (await mine()).some((x) => x.text === "Only for this test" && x.note.now === "open"), noted);
for (const t0 = Date.now(); !(await mine())[0]?.note.picture && Date.now() - t0 < 60000;) await new Promise((r) => setTimeout(r, 200)); is("its picture follows", !!(await mine())[0]?.note.picture);
is("a page cannot say it is fixed for you", (await note(noted.json.id, { do: "fixed", text: "Done" })).code === 400); is("a note that is not there is refused", (await note("N999", { do: "close" })).code === 400);
// ---------------------------------------------------------------- your eye on the 3D, before the film
{ const looks = async () => (await get(`/projects/${P}/looks`)).json.shots, all = await looks(), x = all.find((s) => s.state === "look"), say = (body, id = x.id) => post(`/projects/${P}/looks/${id}`, body);
  is("every 3D shot is there, and none is good by itself", all.length > 0 && all.every((s) => s.state !== "good" && s.key), all.map((s) => [s.id, s.state])); is("its clip can be watched", (await ask("GET", x.url)).code === 200, x.url);
  const wait = await post("/quote", { project: P, action: "render", params: {} }); is("the whole film waits for them", wait.code === 400 && /do not have your yes yet/.test(wait.json.error), wait.json); is("and does not start", (await job("render", {})).code === 400);
  is("a yes says which version was seen", (await say({ verdict: "good" })).code === 400 && (await say({ verdict: "good", key: "0".repeat(16) })).code === 400); is("only a 3D shot is asked about", (await say({ verdict: "good", key: x.key }, "C9-S9")).code === 400); is("it is good or it is not", (await say({ verdict: "maybe", key: x.key })).code === 400);
  is("sending it back needs a reason", (await say({ verdict: "redo", key: x.key })).code === 400); const sent = await say({ verdict: "redo", text: "Too dark, for this test", into: 1, key: x.key }), list = async () => (await get(`/projects/${P}`)).json; let p = await list();
  is("which goes on Corrections", !!sent.json.note && p.wrong.list.some((w) => w.note?.id === sent.json.note && w.note.shot === x.id) && p.looks.redo === 1, sent.json);
  for (const s of all.filter((s) => s.state === "look")) await say({ verdict: "good", key: s.key }, s.id); p = await list(); is("good closes it", !p.wrong.list.some((w) => w.note?.id === sent.json.note) && p.looks.look === 0 && p.looks.redo === 0, p.looks);
  await post(`/projects/${P}/notes/${sent.json.note}`, { do: "remove" });
  // Those whose clip is older than their set would have to be drawn first: here they are given their yes by hand.
  const f = path.join(root, "projects", P, "approvals.json"), a = JSON.parse(fs.readFileSync(f, "utf8")); for (const s of all.filter((s) => s.state === "draft")) a.looks[s.id] = { key: s.key, verdict: "good", at: new Date().toISOString(), by: "test" }; fs.writeFileSync(f, JSON.stringify(a)); }
is("the yes to the film mentions it", (await post("/quote", { project: P, action: "render", params: {} })).json?.items?.some((i) => /Only for this test/.test(i.title)));
await note(noted.json.id, { do: "close" }); is("closed, it leaves the list", (await mine()).length === 0 && (await page()).wrong.closed.some((n) => n.id === noted.json.id)); await note(noted.json.id, { do: "remove" });
const tick = (await page()).wrong.list.find((x) => x.done), settle = (x) => post(`/projects/${P}/settle`, x); is("only what is on the list can be ticked off", (await settle({ text: "Not there" })).code === 400);
if (tick) { await settle({ text: tick.text }); is("what you dealt with leaves the list", !(await page()).wrong.list.some((x) => x.text === tick.text) && (await page()).wrong.settled.some((x) => x.text === tick.text)); await settle({ text: tick.text, back: true }); is("and comes back when you undo it", (await page()).wrong.list.some((x) => x.text === tick.text)); } else console.log("note  nothing here to tick off");
// ---------------------------------------------------------------- what is left before the upload
{ const p = await page(), at = (id) => p.left.find((x) => x.id === id), mine = p.wrong.list.filter((x) => x.id !== "news" && !x.news && (!x.note || x.note.what === "film"));
  is("what is left is one list, and agrees with the lock, the package and Corrections", p.left.length === 5 && (at("editor").state === "ok") === p.locks.film.open && (at("package").state === "ok") === (p.pack.built && !p.pack.stale) && (at("corrections").state === "ok") === !mine.length, p.left); }
// ---------------------------------------------------------------- the upload, done by hand
{ const list = async () => (await get(`/projects/${P}/publish`)).json.upload, step = async (id) => (await list()).steps.find((x) => x.id === id), was = await list(), url = "https://youtu.be/aaaaaaaaaaa", mark = (what, x) => post(`/projects/${P}/uploaded/${what}`, x), one = was.steps[0].id;
  is("the steps are listed, none twice", was.steps.length > 5 && new Set(was.steps.map((x) => x.id)).size === was.steps.length, was); const then = (await step(one)).state;
  is("a step is ticked, and unticked", (await put(`/projects/${P}/upload/${one}`, { done: true })).code === 200 && (await step(one)).state === "done" && (await put(`/projects/${P}/upload/${one}`, { done: false })).code === 200 && (await step(one)).state === "open"); if (then === "done") await put(`/projects/${P}/upload/${one}`, { done: true });
  is("a step that is not there is refused", (await put(`/projects/${P}/upload/nothing`, { done: true })).code === 400); is("another site's link is refused", (await mark("film", { url: "https://example.org/watch?v=aaaaaaaaaaa" })).code === 400);
  if (!was.up) { is("the film is marked as uploaded", (await mark("film", { url, title: was.title })).code === 200 && (await list()).up.url === url && (await get(`/projects/${P}`)).json.online.film.url === url && (await get("/projects")).json.projects.find((x) => x.slug === P).url === url); is("the same link is not a Short as well", (await mark("S1", { url })).code === 400);
    { const film = (x) => !x.note || x.note.what === "film", p = await page(); is("what was open about it is kept, but is no work any more", p.wrong.list.every((x) => !!x.later === film(x)) && !p.left.some((x) => x.state === "todo"), p.left); }
    is("and it is taken back", (await ask("DELETE", `/api/projects/${P}/uploaded/film`)).code === 200 && (await list()).up === null && !(await page()).wrong.list.some((x) => x.later)); }
  is("another site cannot mark it", (await ask("POST", `/api/projects/${P}/uploaded/film`, { headers: { origin: "https://evil.example" }, body: { url } })).code === 403); }
// ---------------------------------------------------------------- the Shorts page
{ const shorts = async () => (await get(`/projects/${P}/shorts`)).json, S = await shorts(), s = S.shorts[0], edit = (x, id = s.id) => put(`/projects/${P}/shorts/${id}`, x);
  if (!s) console.log("note  this copy has no Shorts"); else {
    is("every Short says where it stands and what is next", S.shorts.every((x) => x.steps.length === 5 && x.next && x.post.includes(S.title)), S.shorts.map((x) => [x.next, x.steps]));
    is("a line cannot be emptied, nor quote what nobody said", (await edit({ lines: [{ id: s.lines[0].id, text: " " }] })).code === 400 && (await edit({ lines: [{ id: s.lines[0].id, text: "He said 'zebras never signed it'." }] })).code === 400 && (await shorts()).shorts[0].lines[0].text === s.lines[0].text);
    is("a Short, a line or a shot that is not there is refused", (await edit({ title: "X" }, "S99")).code === 400 && (await edit({ lines: [{ id: "S99-L1", text: "Words" }] })).code === 400 && (await edit({ words: [{ n: 999, list: [] }] })).code === 400);
    const text = `${s.lines[0].text} And so it was.`, was = s.title, r = await edit({ title: "Only for this test", lines: [{ id: s.lines[0].id, text }] }), t = (await shorts()).shorts[0];
    is("its words are saved, and then the voice is out of date", r.json?.changed === true && t.title === "Only for this test" && t.lines[0].text === text && t.voice !== "real" && t.next !== "ready", [r, t.steps]); is("the same again changes nothing", (await edit({ title: t.title })).json?.changed === false);
    const e = (await get(`/projects/${P}/history`)).json[0]; await post(`/projects/${P}/undo/${e.n}`, {}); const u = (await shorts()).shorts[0]; is("and it can be undone", e.kind === "short" && u.title === was && u.lines[0].text === s.lines[0].text && u.voice === s.voice, u.steps);
    is("the test voice is free, and never asked for", (await post("/quote", { project: P, action: "try-shorts", params: { shorts: s.id } })).json?.free === true);
    is("the real one waits for your yes", s.voice === "real" || [400, 409].includes((await job("voice-shorts", { shorts: s.id })).code));
    if (S.words) { await put(`/projects/${P}/film-title`, { title: "What it is called" }); is("every caption names the film as it is on YouTube", (await shorts()).shorts.every((x) => x.post.includes('"What it is called"'))); is("a title YouTube refuses is refused", (await put(`/projects/${P}/film-title`, { title: "a < b" })).code === 400); await put(`/projects/${P}/film-title`, { title: S.title }); }
  } }
// ---------------------------------------------------------------- "Check now"
const due = (await get(`/projects/${P}/checks`)).json; is("lines nobody checked are counted", Number.isInteger(due.lines?.unchecked) && Number.isInteger(due.lines?.source), due.lines); is("each check says when it ran and what it costs", due.screen?.all.usd > 0 && due.screen.left.shots <= due.screen.all.shots && due.news?.high > due.news?.low, due);
const anew = await post("/quote", { project: P, action: "check-screen", params: { again: true } }); if (anew.code === 200) is("the price shown is the price asked", anew.json.usd === due.screen.all.usd && !!anew.json.token, [anew.json, due.screen]);
is("reading it all again waits for your yes", [400, 409].includes((await job("check-screen", { again: true })).code)); is("a project that is not there has no checks", (await get("/projects/_nowhere/checks")).code === 400);
// ---------------------------------------------------------------- your yes to the film, and what cancels it
is("the full-size film does not start without a yes", (await job("render", {})).code === 409);
is("a draft does not ask", (await post("/quote", { project: P, action: "render", params: { draft: true } })).json?.free === true);
const cut = await post("/quote", { project: P, action: "render", params: {} });
is("the yes is asked for the cut as it is", cut.code === 200 && /Approve/.test(cut.json.heading) && !!cut.json.token && !!cut.json.version, cut.json);
const go = await job("render", {}, cut.json.token); is("with it the render starts", go.code === 200 && go.json.action === "render", go);
await post(`/jobs/${go.json.id}/stop`, {});
// Stopped while it was making the preview anew, there is none for a moment: make it, and ask then.
{ const plan = await job("plan", {}); for (const t0 = Date.now(); Date.now() - t0 < 60000 && !(await get("/jobs")).json.find((j) => j.id === plan.json.id)?.endedAt;) await new Promise((r) => setTimeout(r, 200));
  const q = await post("/quote", { project: P, action: "render", params: {} }); is("and is not asked for again", q.json?.free === true, q.json); }
console.log(bad ? `${bad} of ${n} checks failed` : `All ${n} checks passed. Nothing was billed.`); process.exit(bad ? 1 : 0);
