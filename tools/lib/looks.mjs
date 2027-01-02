// Is each 3D shot good enough? Only an eye can say, so yours is asked: the whole, full-size film is not rendered until you have said
// "good" to every 3D shot in it. A draft is enough to judge by. What you said is kept with your other approvals (approvals.json).
//
// A yes belongs to what Blender draws (lookKey in tools/render3d/clips.mjs): it holds from the draft to the finished clip, through a
// reworded stamp and a shot that got longer, and is asked for again when the set, its camera or its code changes.
// Shorts have a yes of their own, to the whole Short, so their 3D is not asked about here.
import fs from "node:fs";
import path from "node:path";
import { NotApproved, ROOT, change, loadApprovals } from "./approvals.mjs";
import { QUALITY, SETS, clipFor, freshSets, lookKey, scriptFor, specFor } from "../render3d/clips.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8")), has = (f) => fs.existsSync(f);
export class LookError extends Error {}

// Every 3D shot of the film, in order, and where it stands:
//   good    you said so, to what it still shows          look   there is a clip of it as it is now: watch it
//   redo    you said what is wrong, and it is the same   draft  nothing shows it as it is now, so a draft comes first
export function looksOf(project) {
  const P = (...a) => path.join(project, ...a), tf = path.join(ROOT, "remotion", "public", path.basename(path.resolve(project)), "timeline.json"); if (!has(P("scenes.json"))) return [];
  freshSets(); let tl = null; try { tl = J(tf); } catch { /* not planned yet, or being written */ }
  const assets = has(P("assets", "assets.json")) ? J(P("assets", "assets.json")) : {}, said = loadApprovals(project).looks ?? {}, cut = Object.fromEntries((tl?.clips ?? []).map((c) => [c.id, c]));
  return J(P("scenes.json")).scenes.filter((s) => s.visual === "scene3d" && s.scene3d && (!SETS[s.scene3d.set] || has(scriptFor(s.scene3d.set)))).map((s) => {
    // A set that is not there is said to be missing: left out, its shot would be missed by nobody until the film is watched.
    if (!SETS[s.scene3d.set]) return { id: s.id, line: s.line_id, set: s.scene3d.set, view: s.scene3d.view ?? "wide", key: "", state: "draft", clip: "live", file: null, lost: `There is no 3D set called “${s.scene3d.set}”`, gone: true };
    const c = cut[s.id], seconds = c ? c.frames / tl.fps : null, key = lookKey(specFor(project, s.scene3d, assets)), v = said[s.id], same = v?.key === key;
    const clip = seconds == null ? { file: null, state: "live" } : clipFor(project, s.id, s.scene3d, seconds, assets), now = ["final", "draft"].includes(clip.state);
    const lost = SETS[s.scene3d.set].where && !(Number.isFinite(s.scene3d.lon) && Number.isFinite(s.scene3d.lat)) ? "It does not say where the town is yet" : !c ? "It is not in the preview yet" : null;
    return { id: s.id, line: s.line_id, set: s.scene3d.set, view: s.scene3d.view ?? "wide", key, state: same ? v.verdict : now ? "look" : "draft", clip: clip.state, file: clip.file ? path.relative(project, clip.file) : null, lost,
      ...(v ? { said: { verdict: v.verdict, at: v.at, why: v.why ?? "", note: v.note ?? null, same } } : {}) };
  });
}
export const waitingLooks = (project) => looksOf(project).filter((x) => x.state !== "good");

// `expected` is the version you were shown: if it draws something else by now, nothing is written down.
export function sayLook(project, id, { verdict, why = "", note = null, expected, by = "terminal" }) {
  if (!["good", "redo"].includes(verdict)) throw new LookError("A 3D shot is good, or it is to be redone");
  const x = looksOf(project).find((x) => x.id === id); if (!x) throw new LookError(`${id} is not a 3D shot of this film`);
  if (expected && expected !== x.key) throw new LookError("This shot changed since you looked at it. Have another look.");
  // Nobody can say yes to a picture that has not been drawn.
  if (x.state === "draft") throw new LookError(`${id} has no clip that shows it as it is now. Make a draft first.`);
  const at = new Date().toISOString();
  change(project, (a) => { a.looks = { ...a.looks, [id]: { key: x.key, verdict, at, by, ...(why ? { why } : {}), ...(note ? { note } : {}) } }; a.log.push({ at, what: `3D ${id}: ${verdict}`, key: x.key, by }); });
}
// The notes whose shot you have since called good, and which still shows that.
export const goodNotes = (project) => { const l = Object.values(loadApprovals(project).looks ?? {}); return l.some((v) => v.note && v.verdict === "good") ? new Set(looksOf(project).filter((x) => x.state === "good" && x.said.note).map((x) => x.said.note)) : new Set(); };

const list = (l) => l.map((x) => x.id).join(", ");
// Why the film has to wait, in one line, or null.
export function looksWait(project) {
  const l = waitingLooks(project), of = (s) => l.filter((x) => x.state === s); if (!l.length) return null;
  return `${l.length} 3D ${l.length > 1 ? "shots do" : "shot does"} not have your yes yet: ${[["look", "to look at"], ["draft", "without a draft"], ["redo", "to redo"]].filter(([s]) => of(s).length).map(([s, name]) => `${list(of(s))} ${name}`).join("; ")}`;
}
export function requireLooks(project) {
  const why = looksWait(project); if (!why) return;
  const p = path.relative(ROOT, path.resolve(project)) || ".", drafts = waitingLooks(project).filter((x) => x.state === "draft" && !x.lost).map((x) => x.id);
  throw new NotApproved(`${why}. Nothing was started.\n${drafts.length ? `Make the drafts: node tools/render3d/render.mjs --project ${p} --draft --only ${drafts.join(",")}\n` : ""}Look at them on the 3D page of the Studio (npm run studio), or: node tools/approve.mjs 3d --project ${p}`);
}

// ---------------------------------------------------------------- the one to measure the others by: a shot of yours, shown beside each
const best = (root) => path.join(root, "projects", "_best-3d.json");
export function bestLook(root = ROOT) {
  let b; try { b = J(best(root)); } catch { return null; }
  const dir = path.join(root, "projects", String(b.film)); if (!/^[\w][\w-]*$/.test(b.film) || !/^[\w-]+$/.test(b.shot)) return null;
  const file = ["final", "draft"].map((q) => `assets/${QUALITY[q].dir}/${b.shot}.mp4`).find((f) => has(path.join(dir, f))); return file ? { film: b.film, shot: b.shot, file } : null;
}
export function setBest(project, shot, root = ROOT) {
  const x = looksOf(project).find((x) => x.id === shot); if (!x?.file) throw new LookError(`${shot} has no 3D clip to measure by`);
  const f = best(root); fs.writeFileSync(`${f}.tmp`, JSON.stringify({ film: path.basename(path.resolve(project)), shot }, null, 1)); fs.renameSync(`${f}.tmp`, f);
}
