// A 3D scene shows something real: it is rebuilt from photos, film or records of the very thing the words are about, and no other film
// has shown it. A general desk, quay or marching column stands for anything and so proves nothing, and it comes back film after film.
//
//   the list      a set says what it was rebuilt from: "from": ["photographs of the room, 1880 and 1901"] (clips.mjs, projects/_sets/sets.json)
//   the planner   is offered only such sets, and of those only the views no other film of yours has shown (offered). What else the story
//                 wants in 3D it asks for as an idea, with the evidence to build it from (target.mjs)
//   the checks    name each 3D shot that rests on nothing, or was seen in another film, until you have judged it by eye (realNotes)
//
// A painting made long after the event is no record of it. Any set can still be chosen by hand in Storyboard; --stock-sets offers all to the planner.
import fs from "node:fs";
import path from "node:path";
import { SETS, freshSets } from "../render3d/clips.mjs";
import { looksOf } from "./looks.mjs";

const J = (f, none) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return none; } };
export const backed = (v) => Array.isArray(v?.from) && v.from.some((x) => String(x).trim());

// What the other films beside this one have shown: { "set view": the film }. A folder that starts with _ is a trial.
export function shownElsewhere(project) {
  const dir = path.dirname(path.resolve(project)), me = path.basename(path.resolve(project)), out = {}; if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) if (d.isDirectory() && !/^[_.]/.test(d.name) && d.name !== me)
    for (const s of J(path.join(dir, d.name, "scenes.json"), {}).scenes ?? []) if (s.visual === "scene3d" && s.scene3d) out[`${s.scene3d.set} ${s.scene3d.view ?? "wide"}`] ??= d.name;
  return out;
}

// The sets a film may be given, each with the views that are still new.
export function offered(project, { stock = false } = {}) {
  const sets = freshSets(); if (stock) return { ...sets };
  const seen = shownElsewhere(project), out = {};
  for (const [k, v] of Object.entries(sets)) if (backed(v)) { const views = Object.fromEntries(Object.entries(v.views).filter(([n]) => !seen[`${k} ${n}`])); if (Object.keys(views).length) out[k] = { ...v, views }; }
  return out;
}

// [{ id, text }] for the 3D shots you have not judged yet. Good is good, and a redo has its note already.
export function realNotes(project) {
  const seen = shownElsewhere(project);
  return looksOf(project).filter((x) => !x.gone && !["good", "redo"].includes(x.state)).flatMap((x) => {
    const film = seen[`${x.set} ${x.view}`];
    if (film) return [{ id: x.id, text: `This 3D scene (${x.set}, ${x.view}) was already in ${film}. Rebuild one from real photos or film of what the words are about` }];
    return backed(SETS[x.set]) ? [] : [{ id: x.id, text: `Nothing says which real photos, film or records this 3D scene (${x.set}) was rebuilt from. Rebuild it from some, or show a real picture` }];
  });
}
