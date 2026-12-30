// Where each Short stands, and the one thing to do next: words, your yes, voice, video, the editor's check. For the Shorts page
// of the Studio. It only reads. The small project of a Short (projects/<p>/shorts/<p>-S1/) has to be up to date with shorts.json
// for the yes to be judged: tools/shorts.mjs --list sees to that, and is free.
import fs from "node:fs";
import path from "node:path";
import { loadApprovals, state as yesTo } from "./approvals.mjs";
import { behind, fileOf, reportOf } from "./editor.mjs";
import { mustCredit } from "./film.mjs";
import { playing, readNotes } from "./notes.mjs";
import { checkShorts, fullScene, secondsOf, wordsOf } from "./shorts.mjs";
import { canShow, thumbOf } from "./short-thumb.mjs";
import { onStreets } from "../maps/city.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f), mtime = (f) => (has(f) ? fs.statSync(f).mtimeMs : 0), flat = (t) => t.replace(/\s+/g, " ").trim(), many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
export const folderOf = (project, id) => path.join(project, "shorts", `${path.basename(path.resolve(project))}-${id}`);

// Whose voice says these very words: "real", "test", "old" (it says other words) or "none".
export function voiceOf(project, s) {
  const f = path.join(folderOf(project, s.id), "audio", "captions.json"); if (!has(f)) return { voice: "none", seconds: null };
  const c = J(f), same = c.lines.length === s.lines.length && s.lines.every((l, i) => c.lines[i].text.trim() === flat(l.text));
  return { voice: !same ? "old" : c.engine === "mock-say" ? "test" : "real", seconds: same ? c.duration : null };
}

// The film's title as it is on YouTube, which every caption sends people to: the one you said you used, else the first on the list.
export const titleOf = (project) => { const f = path.join(project, "upload.json"), u = has(f) ? J(f) : null; return u?.title_used || u?.titles?.[0]?.text || path.basename(path.resolve(project)); };
// What the licences and the platforms ask for, from what is on screen and playing.
function creditsOf(project, id) {
  const { tl, dir } = playing(project, id), mus = path.join(dir, "music", "CREDITS.txt"); if (!tl) return [];
  return [...new Set(tl.clips.map((c) => c.credit).filter((c) => c && mustCredit(c)))].concat(
    tl.clips.some(onStreets) ? ["City buildings: © OpenStreetMap contributors (ODbL)"] : [], tl.clips.some((c) => c.map?.terrain) ? ["Elevation: Mapzen / AWS Terrain Tiles"] : [], has(mus) ? fs.readFileSync(mus, "utf8").split("\n").filter((l) => l.trim() && !/attribution not required/i.test(l)) : []);
}
export function postOf(project, s) { const c = creditsOf(project, s.id); return [s.caption, "", `Full story: "${titleOf(project)}", on the channel.`, ...(c.length ? ["", ...c] : []), "", (s.hashtags ?? []).join(" ")].join("\n").trim(); }

// The finished video shows the words, pictures and voice there are now: it was made after your yes, and that yes is for what is there.
const current = (project, id, file) => { const d = folderOf(project, id), yes = loadApprovals(d).short; return !behind(project, id, file) && yesTo(d, "short") === "approved" && Date.parse(yes.at) <= mtime(file) && mtime(path.join(d, "audio", "captions.json")) <= mtime(file); };

export function shortsNow(project) {
  const P = (...a) => path.join(project, ...a); if (!has(P("shorts.json"))) return [];
  const { shorts } = J(P("shorts.json")), film = { facts: J(P("facts.json")).facts, scenes: J(P("scenes.json")).scenes, lines: J(P("lines.json")), assets: has(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {} };
  const problems = checkShorts(shorts, film), notes = readNotes(project).filter((n) => n.now !== "closed");
  return shorts.map((s) => {
    const mine = problems.filter((p) => p.id === s.id), wrong = mine.filter((p) => p.level === "fail"), { voice, seconds } = voiceOf(project, s), dir = folderOf(project, s.id);
    const file = fileOf(project, s.id), fresh = !!file && voice === "real" && current(project, s.id, file), e = reportOf(project, s.id), left = e.must + e.should;
    const kept = yesTo(dir, "short"), built = has(path.join(dir, "lines.json")) && JSON.stringify(J(path.join(dir, "lines.json")).map((l) => l.text)) === JSON.stringify(s.lines.map((l) => l.text)), yes = kept === "approved" && !built ? "changed" : kept;
    const steps = [
      { id: "words", name: "Words", level: wrong.length ? "fail" : "ok", text: wrong.length ? `${wrong.length} to fix` : many(wordsOf(s), "word") },
      { id: "yes", name: "Your yes", level: yes === "approved" ? "ok" : yes === "changed" ? "warn" : "idle", text: { approved: "Approved", changed: "Changed since" }[yes] ?? "Not yet" },
      { id: "voice", name: "Voice", level: voice === "real" ? "ok" : voice === "old" ? "warn" : "idle", text: { real: "Recorded", old: "Words changed", test: "Test voice", none: "Not recorded" }[voice] },
      { id: "video", name: "Video", level: fresh ? "ok" : file ? "warn" : "idle", text: fresh ? "Rendered" : file ? "Out of date" : "Not rendered" },
      { id: "editor", name: "Editor", level: !file || e.state === "new" ? "idle" : e.state === "open" || !fresh ? "warn" : "ok", text: !file || e.state === "new" ? "Not checked" : !fresh ? "Saw the old one" : e.state === "open" ? `${left} to answer` : "Passed" }];
    const next = wrong.length ? "fix" : voice === "none" || voice === "old" ? "try" : voice === "test" ? "record" : !fresh || yes !== "approved" ? "render" : e.state === "new" ? "check" : e.state === "open" ? "answer" : "ready";
    const full = s.scenes.map((c, n) => fullScene(s, c, n, film)), places = Object.fromEntries(full.filter((c) => c.visual === "map" && c.map?.places?.length).map((c) => [c.id, c.map.places.map((p) => p.name)]));
    const scenes = s.scenes.map((c, n) => ({ n, line: c.line_id, ...(({ id, visual, on_screen_text, starts_at }) => ({ id, visual, words: on_screen_text ?? [], starts_at }))(full[n]) }));
    return { id: s.id, title: s.title, why: s.why ?? "", caption: s.caption ?? "", hashtags: s.hashtags ?? [], lines: s.lines.map(({ id, text, fact_ids }) => ({ id, text, fact_ids: fact_ids ?? [] })), scenes, problems: mine.map(({ level, name, detail }) => ({ level, text: `${name}: ${detail}` })),
      notes: notes.filter((n) => n.what === s.id).length, voice, seconds: Math.round(seconds ?? secondsOf(s)), guessed: seconds == null, yes, at: file ? Math.round(mtime(file)) : null, elsewhere: !!file && has(file.replace(/\.mp4$/, ".reels-tiktok.mp4")), fresh, preview: !!playing(project, s.id).tl, thumb: { ...thumbOf(project, s), shots: scenes.filter((c) => canShow(c.visual)).map((c) => c.id), photos: scenes.filter((c) => c.visual === "archive_photo").map((c) => c.id), places }, steps, next, post: postOf(project, s), editor: e };
  });
}
