// The shot plan held to the target mix, and the 3D scenes a story asks for. The target step of the script agent
// (tools/script-agent/target.mjs) proposes both; what may happen to the plan is decided here, by rule:
//   - a change goes from a kind of picture the film has enough of to one it has too little of, never past either target
//   - a shot you changed by hand is yours, and stays
//   - a page stays while its words are being read out, and a picture stays that another shot borrows
// A 3D idea may be anything the story wants, whether or not a set exists. It changes nothing until somebody builds it:
// you say which you want (ideas3d.json), and `node tools/render3d/wanted.mjs` lists those of every film.
//
//   target.json    { target, before, after, changes, dropped, left, ideas, board }
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { KINDS, fromScenes, kindOf, sceneSeconds } from "./mix.mjs";

const J = (f) => (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null);
const bare = (s) => String(s ?? "").toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").split(/\s+/).filter(Boolean);
const SLACK = 2;   // percent a kind may end up past its target, or under it when it gives a picture away
const OFF = 5;     // percent off the target that has to be explained

// A photo that film is planned for counts as film, as in the report at the end of a run.
export const counted = (scenes) => scenes.map((s) => (s.footage_query && s.visual === "archive_photo" ? { ...s, visual: "footage" } : s));
export const mixOf = (scenes, lines) => fromScenes(counted(scenes), lines).shares;

// The words spoken while each scene is on screen: { id: words }.
export function heard(scenes, lines) {
  const out = {};
  for (const l of lines) {
    const words = l.text.split(/\s+/).filter(Boolean), clean = words.map((w) => bare(w).join(""));
    const mine = scenes.filter((s) => s.line_id === l.id).map((s) => { const p = bare(s.starts_at); return [s.id, Math.max(0, clean.findIndex((_, i) => p.length && p.every((x, j) => clean[i + j] === x)))]; }).sort((a, b) => a[1] - b[1]);
    mine.forEach(([id, i], k) => { out[id] = words.slice(i, mine[k + 1]?.[1]).join(" "); });
  }
  return out;
}

// Is at least four words in a row of the page's quotation in the line?
export function readOut(quote, text) {
  const q = bare(quote), t = ` ${bare(text).join(" ")} `;
  return q.some((_, i) => i + 4 <= q.length && t.includes(` ${q.slice(i, i + 4).join(" ")} `));
}
// Pictures another shot needs: behind a card, on the desk in a 3D scene, pinned to the board.
export const borrowed = (scenes) => new Set(scenes.flatMap((s) => [s.backdrop, s.scene3d?.paper, ...(s.board?.add ?? []).map((i) => i.from)]).filter(Boolean));

// Which of the proposed changes may be made. `changes`: [{ scene_id, to: "3d"|"footage"|"photos", why, ... }], best first.
// `fits(change)` has the last word (a 3D view that was already shown); it is asked only when the shares allow the change.
export function settle(changes, { scenes, lines, target, yours = new Set(), fits = () => "" }) {
  const now = counted(scenes).map((s) => ({ ...s })), secs = sceneSeconds(now, lines), total = secs.reduce((a, b) => a + b, 0) || 1;
  const kept = [], dropped = [], lent = borrowed(scenes), line = Object.fromEntries(lines.map((l) => [l.id, l.text]));
  const share = (k) => now.reduce((n, s, i) => n + (kindOf(s.visual) === k ? secs[i] : 0), 0) * 100 / total;
  const AS = { "3d": "scene3d", footage: "footage", photos: "archive_photo" };
  for (const c of changes) {
    const i = now.findIndex((s) => s.id === c.scene_id), s = now[i], from = s && kindOf(s.visual), size = (secs[i] ?? 0) * 100 / total, name = (k) => KINDS[k].name.toLowerCase();
    const why = !s ? "there is no such shot" : kept.some((k) => k.scene_id === s.id) ? "it was changed already" : yours.has(s.id) ? "you changed this shot yourself" : !from || s.visual === "board" ? "it is on the evidence board" : from === c.to ? "it is that kind already"
      : c.to === "footage" && s.visual !== "archive_photo" ? "film needs a photo to fall back on"
      : share(c.to) > target[c.to] - 1 ? `the target for ${name(c.to)} is met already` : share(c.to) + size > target[c.to] + SLACK ? `it would go past the target for ${name(c.to)}`
      : share(from) - size < target[from] - SLACK ? `it would fall under the target for ${name(from)}`
      : c.to !== "footage" && lent.has(s.id) ? "another shot uses its picture" : s.visual === "document" && readOut(s.quote, line[s.line_id]) ? "the narrator reads that page out" : fits(c);
    if (why) { dropped.push({ scene_id: c.scene_id, to: c.to, why }); continue; }
    kept.push({ ...c, from }); s.visual = AS[c.to];
  }
  return { kept, dropped };
}

// What still misses the target by more than a little, with the reason given for it.
export const misses = (target, shares, reasons = []) => Object.keys(KINDS).filter((k) => Math.abs(shares[k] - target[k]) >= OFF)
  .map((k) => ({ kind: k, target: Math.round(target[k]), now: Math.round(shares[k]), why: reasons.find((r) => r.kind === k)?.why?.trim() || "" }));

// The board plan with the changes of the target step in it, for assemble() (overrides.mjs).
export const withTarget = (board, t) => (t?.board ? { ...board, ...t.board } : board);

// ---------------------------------------------------------------- 3D ideas, and which of them you want
export const ideaKey = (i) => crypto.createHash("sha256").update(JSON.stringify([bare(i.title), bare(i.shows)])).digest("hex").slice(0, 12);
const picksFile = (project) => path.join(project, "ideas3d.json");
const loadPicks = (project) => J(picksFile(project)) ?? { wanted: [], no: [] };

// Every idea of the plan, and any you wanted from a plan before it, with the shot that plays at those words now.
export function ideasOf(project) {
  const picks = loadPicks(project), made = J(path.join(project, "target.json"))?.ideas ?? [], scenes = J(path.join(project, "scenes.json"))?.scenes ?? [], keys = new Set(made.map(ideaKey));
  return [...made, ...picks.wanted.filter((w) => !keys.has(ideaKey(w)))].map((i) => {
    const key = ideaKey(i), s = scenes.find((x) => x.line_id === i.line_id && bare(x.starts_at).join(" ") === bare(i.starts_at).join(" "));
    return { ...i, key, shot: s?.id ?? null, now: s?.visual ?? null, set: s?.scene3d?.set ?? null, state: picks.wanted.some((w) => ideaKey(w) === key) ? "wanted" : picks.no.includes(key) ? "no" : "open" };
  });
}
export function answerIdea(project, key, state) {
  if (!["wanted", "no", "open"].includes(state)) throw new Error("Say whether you want it, or not");
  const idea = ideasOf(project).find((i) => i.key === key); if (!idea) throw new Error("That idea is not on the list any more");
  const picks = loadPicks(project), { key: _, shot, now, set, state: __, ...plain } = idea;
  const wanted = picks.wanted.filter((w) => ideaKey(w) !== key), no = picks.no.filter((k) => k !== key);
  if (state === "wanted") wanted.push({ ...plain, at: new Date().toISOString() }); if (state === "no") no.push(key);
  const f = picksFile(project); if (!wanted.length && !no.length) fs.rmSync(f, { force: true }); else { fs.writeFileSync(`${f}.tmp`, JSON.stringify({ wanted, no }, null, 2)); fs.renameSync(`${f}.tmp`, f); }
  return state;
}
