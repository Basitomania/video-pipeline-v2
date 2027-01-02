// What comes next in making a film: every step in the order the work goes, where each one stands, and the one to do now. The Overview
// shows the whole list and the Films page its first line, so they cannot say different things. What is left once a film is rendered is
// leftOf() in left.mjs, which Publish shows too.
//
// The order is the point. What may still change the words or the pictures comes before what is paid for or takes long: a line that the
// news has overtaken is cheap to change before it is recorded, and not after. So is what you still want to change before what is paid to
// be checked: your notes, the corrections and the news, then the render, then one round of checks (round.mjs). A step that is only good
// sense (`soft`) can be gone past, and the step it goes to says so ("Record anyway"). One the tools would refuse to go past cannot: a line
// nobody fact-checked is not recorded.
//
// step: { id, name, state, title, text, buttons, soft?, need? }
//   state    "ok" | "todo" | "fail" (its last run did not finish) | "off" (not done, and you ticked it off)
//   buttons  { label, action, params? } starts work, { label, to } goes to a page of this film, { label, href } leaves the Studio
//   need     what is missing on this Mac before it can be done
import { toSettle } from "./left.mjs";

const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const names = (l) => (l.length > 4 ? `${l.slice(0, 3).join(", ")} and ${l.length - 3} more` : l.length > 1 ? `${l.slice(0, -1).join(", ")} and ${l.at(-1)}` : l[0] ?? "");

// What a missing key or program stops, in words. The Films page lists all of them, a film only the one in its way.
const MISSING = {
  elevenlabs: "The ElevenLabs key is missing, so narration cannot be recorded. Add ELEVENLABS_API_KEY=... to the .env file in video-pipeline-v2.",
  claude: "Claude is not set up, so nothing can be written or checked. In a terminal, run: ant auth login",
  blender: "Blender is not installed, so 3D scenes cannot be rendered.",
  ffmpeg: "ffmpeg is not installed, so nothing can be rendered.",
  python: "The Python folder (.venv) is missing, so sound cannot be mixed. The README says how to make it.",
};
const NEEDS = { script: ["claude"], facts: ["claude"], news: ["claude"], voice: ["elevenlabs"], looks: ["blender"], render: ["ffmpeg", "python"], editor: ["claude"] };
export const missing = (setup = {}) => Object.keys(MISSING).filter((k) => setup[k] === false).map((k) => MISSING[k]);

// Why the last run of a stage did not finish, or null.
const broke = (stage) => (stage?.broke ? String(stage.broke.error ?? "").split("\n")[0].trim().slice(0, 220) || "It stopped without saying why. The log on Runs has the rest." : null);

// s: what the status tool says of the project. left: leftOf(). wrong: corrections(), after forLater(). looks: how many 3D shots wait.
// downloads: how many things wait for a yes. lines: openLines() as counts { bad, unchecked, source, unread }. screen: the shots whose
// words on screen nobody checked as they now stand. news: newsOf(). up: onYouTube(). setup: the keys and programs on this Mac.
export function stepsOf({ s, left, wrong, looks, downloads = 0, lines = null, screen = 0, news = null, up = {}, film_wait = null, setup = {}, narrator = true, editor = "" }) {
  const st = Object.fromEntries(s.stages.map((x) => [x.id, x])), row = Object.fromEntries(left.map((x) => [x.id, x])), go = (to, label) => ({ label, to }), act = (action, label, params) => ({ label, action, ...(params ? { params } : {}) });
  const step = (id, name, open, title, text, buttons, more = {}) => ({ id, name, state: open ? "todo" : "ok", ...(open ? { title, text, buttons, ...more } : {}) });
  // A run that broke off only matters while its step is open: a search that failed once every shot has its picture is nothing to do. A script
  // can look whole and not be.
  const failed = (x, stage, title, button) => { const why = (x.state === "todo" || stage === "script") && broke(st[stage]); return why ? { ...x, state: "fail", title, text: why, buttons: [button, { label: "See the log", href: "/runs" }], soft: false } : x; };
  const shorts = s.shorts ?? [], toUpload = shorts.filter((x) => !up[x.id]).length;
  const upShorts = step("shorts", "Shorts", !shorts.length || toUpload > 0, toUpload ? `${many(toUpload, "Short")} still to go up` : "Make its Shorts", toUpload ? "One every day or two." : "Shorts bring new people to the film.", [go("shorts", "Go to Shorts")]);
  // Once the film is up, only its Shorts are left. YouTube cannot swap a video's file, so a change to the film is for another upload.
  if (up.film) return [{ id: "upload", name: "Upload", state: "ok" }, upShorts];

  // ---------------------------------------------------------------- the words and the pictures
  const written = st.script.state !== "not run", searched = st.assets.state !== "not run", bare = s.checks.assets?.find((c) => c.name === "Every photo scene has a picture")?.scenes ?? [];
  const script = film_wait ? step("script", "Script", true, "The film archives have not answered", `The shots wait to be planned, because nothing is known yet about ${film_wait.subjects.join("; ")}. You can search again now, or come back to it later.`, [act("ask-archives", "Search again"), act("script", "Go on without them", { from: "scenes", go_on: true })])
    : failed(step("script", "Script", !written, "Write the script", "Claude researches the topic and plans every picture. You see the cost first.", [act("script", "See the cost")]), "script", "The script did not finish", act("script", "Carry on"));
  const search = step("pictures", "Pictures", !searched, "Find the pictures", "Searches public archives for every photo and document. Nothing is downloaded yet.", [act("find-pictures", "Search the archives")]);
  const pictures = failed(!searched ? search : step("pictures", "Pictures", bare.length > 0, `${many(bare.length, "shot")} without a picture`, `${names(bare)} ${bare.length > 1 ? "show" : "shows"} a placeholder. Search again, or give ${bare.length > 1 ? "each" : "it"} a picture of your own on the Storyboard.`, [go(`storyboard/${bare[0]}`, bare.length > 1 ? "See the first one" : "See the shot"), act("find-pictures", "Search again")], { soft: true }), "assets", "The search for pictures did not finish", act("find-pictures", "Try again"));
  const fetch = step("downloads", "Downloads", downloads > 0, `${many(downloads, "thing")} to download`, "Pictures, film, posts or map data are picked and waiting for your yes.", [go("downloads", "Review them")]);

  // ---------------------------------------------------------------- what is checked before it is paid for
  const l = lines ?? { bad: 0, unchecked: 0, source: 0, unread: 0 }, open = l.bad + l.unchecked + l.source + l.unread, ask = l.unchecked + l.source;
  const real = s.voice === "real", saying = !real || ["stale", "check failed"].includes(st.voice.state);
  const changed = s.shots.filter((x) => !x.rendered).length, late = !s.video || s.video.old || changed > 0;
  // More than one check is needed: one press and one price for all of them.
  const old = row.news.state === "todo" && !wrong.settled.some((x) => x.id === "news") && (!news?.fresh || news.edited.length > 0), see = !saying && !late && editor === "new", more = [old && "the news", see && "the editor’s look at the film"].filter(Boolean), due = [ask, screen, old, see].filter(Boolean).length;
  const pay = (action) => act(due > 1 ? "check-round" : action, "See the cost");
  const facts = step("facts", "Fact-check", open + screen > 0, l.bad ? `${many(l.bad, "line")} the fact-checker calls wrong` : open ? `${many(open, "line")} to fact-check` : `Fact-check what is on screen in ${many(screen, "shot")}`,
    `${open ? `A line is recorded only when somebody held it against its source.${screen ? ` What is on screen in ${many(screen, "shot")} was not checked either.` : ""}` : "Names, dates, numbers or labels changed since they were checked, or never were."}${ask + screen > 0 && more.length ? ` The same round takes in ${more.join(" and ")}, for one price.` : ""}`,
    [...(ask ? [pay("check-lines")] : open && !screen ? [] : [pay("check-screen")]), go("corrections", "See them")], { soft: !open || !saying });
  const mine = toSettle(wrong.list), notes = mine.filter((x) => x.note).length, found = mine.length - notes;
  const correct = (then) => step("corrections", "Corrections", mine.length > 0, notes ? `${many(notes, "note")} of yours to settle` : `${many(found, "correction")} to look through`, `${notes && found ? `The checks found ${many(found, "thing")} as well. ` : ""}${then}`, [go("corrections", "See them")], { soft: true });

  // ---------------------------------------------------------------- the voice, the preview, the 3D and the film
  const voice = failed(step("voice", "Voice", saying, real ? "Record the changed lines" : "Record the narration",
    real ? st.voice.stale ?? "What was recorded does not pass its checks." : s.voice === "test" ? "The free test voice is speaking now. Watch the preview, then record the real one." : "Read the script through first: recording costs money, reading does not.",
    [act("voice", "See the cost"), s.voice === "test" && s.film ? go("preview", "Watch the preview") : !real ? act("test-voice", "Use the free test voice") : go("script", "Read the script")], { anyway: "Record anyway" }), "voice", "The recording did not finish", act("voice", "Try again"));
  const preview = failed(step("preview", "Preview", ["not run", "stale", "failed", "check failed"].includes(st.plan.state), "Update the preview", "Puts your latest words and pictures on the timeline. Takes a few seconds.", [act("plan", "Update it")], { anyway: "Update the preview anyway" }), "plan", "The preview could not be made", act("plan", "Try again"));
  const k = looks ?? { look: 0, draft: 0, redo: 0 }, gone = k.gone ?? [], three = k.look + k.draft + k.redo;
  const wait = [k.look && k.draft > 0 && `${k.draft} more ${k.draft > 1 ? "need" : "needs"} a draft first.`, k.look + k.draft > 0 && k.redo > 0 && `${k.redo} ${k.redo > 1 ? "are" : "is"} to be redone.`, gone.length > 0 && `${names(gone)} ${gone.length > 1 ? "ask" : "asks"} for a 3D set that is not there.`].filter(Boolean).join(" ");
  const shots3d = step("looks", "3D shots", late && three > 0, k.look ? `Look at ${many(k.look, "3D shot")}` : k.draft ? `Draft ${many(k.draft, "3D shot")}` : `${many(k.redo, "3D shot")} to redo`, `The film is rendered when every 3D shot is good. ${wait}`.trim(), [go("3d", "Go to 3D shots")]);
  const render = failed(step("render", "Render", row.film.state === "todo", late ? (s.video ? "Render the changes" : "Render the film") : "The film failed a check", late ? (s.video ? `${changed ? many(changed, "shot") : "The timeline"} changed since the last render. What has not changed is kept.` : "Watch the preview first. Only changed shots are rendered after this.") : `${row.film.text}.`,
    [act("render", s.video && changed ? `Render ${many(changed, "shot")}` : late ? "Render it" : "Render again"), go("preview", "Watch the preview")], { anyway: "Render anyway" }), "render", "The render did not finish", act("render", "Try again"));

  // ---------------------------------------------------------------- once it is rendered
  const today = (title, text) => ({ ...step("news", "The news", row.news.state === "todo", title, text, news && news.changed + news.unclear > 0 ? [go("corrections", "See them")] : [real && late ? act("check-news", "See the cost") : pay("check-news"), go("script", "Read the script")], { soft: true }), ...(row.news.state === "off" ? { state: "off" } : {}) });
  const edit = step("editor", "Editor’s check", row.editor.state === "todo", editor === "open" ? "Answer the editor" : "Have the editor check it", `${row.editor.text}.`, [go("publish", "Go to Publish")]);
  const pack = step("package", "Upload package", row.package.state === "todo", "Build the upload package", `${row.package.text}.`, [s.pack.written ? act("package", s.pack.built ? "Build it again" : "Build it") : go("publish", "Go to Publish")]);
  const upload = step("upload", "Upload", true, "Ready to upload", "The film and its package match, and every check has passed or was ticked off by you.", [go("publish", "Go to Publish")]);

  // What may still change the film goes before the next thing that is paid for or takes long: the voice, or else the render. What is
  // recorded already is checked after the render, together with the editor's look; a line that was found wrong is a fix, not a check.
  const cheap = [pictures, correct(saying ? "Settle what may change the words now: a changed line has to be recorded again." : late ? "Settle them before you render and before the checks are paid for: then both are done once." : "Putting one right may change the film, which is then rendered again.")];
  const news_ = !real ? today(news ? "Check the news again before you record" : "Check the news before you record", `${row.news.text}. The news moves while a film is made, and a line it has overtaken would have to be recorded again.`)
    : today(news ? "Check it against the news again" : "Check it against the news", `${row.news.text}. What the film says about today has to be so on the day it goes up.${late ? " What moved is then in the same render as your other changes." : ""}`);
  const list = [script, ...(searched ? [] : [cheap.shift()]), fetch, ...(saying ? [...cheap, facts, news_] : []), voice, preview, shots3d, ...(saying ? [] : [...cheap, ...(l.bad ? [facts] : []), news_]), render, ...(saying || l.bad ? [] : [facts]), edit, pack, upload, upShorts];
  return list.map((x) => { const need = x.state === "ok" || x.state === "off" ? [] : [...(NEEDS[x.id] ?? []).filter((n) => setup[n] === false).map((n) => MISSING[n]), ...(x.id === "voice" && setup.elevenlabs !== false && !narrator ? ["No narrator is chosen yet. Add ELEVENLABS_VOICE_ID=... to the .env file in video-pipeline-v2."] : [])]; return need.length ? { ...x, need: need.join(" ") } : x; });
}

// The one to do now, what comes after it, and the way past it if it has one. A run that broke off goes before advice, and after what
// has to be done anyway.
export function nextOf(steps) {
  const waits = steps.filter((x) => ["todo", "fail"].includes(x.state)), now = waits.find((x) => x.state === "fail" || !x.soft), first = now?.state === "fail" ? now : waits[0]; if (!first) return null;
  const past = first.soft && waits.find((x) => !x.soft), way = past?.anyway && past.buttons[0];
  return { ...first, buttons: [...first.buttons, ...(way ? [{ ...way, label: past.anyway }] : [])], then: waits.slice(waits.indexOf(first) + 1).map((x) => x.name) };
}
