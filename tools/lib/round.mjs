// One round of checks: which of the paid ones a film needs as it now stands, so that they are asked for together, for one price, after
// everything you still wanted to change. tools/script-agent/round.mjs runs them; the Studio shows it as "Check everything that changed".
//
//   lines    words nobody held against their source     screen   words on screen that changed since they were read
//   news     what the film says about today, over a week old or changed since     editor   a finished film the editor has not seen
import fs from "node:fs";
import path from "node:path";
import { toCheck } from "./checked.mjs";
import { behind, fileOf, reportOf } from "./editor.mjs";
import { newsOf } from "./news.mjs";
import { corrections, loadNotes } from "./notes.mjs";
import { unread } from "../script-agent/onscreen.mjs";

const J = (f) => JSON.parse(fs.readFileSync(f, "utf8"));
export const CHECKS = ["lines", "screen", "news", "editor"]; // the cheap ones first
// { needs: [of CHECKS], late, off }. late: the film changed since its render, so the editor has to wait for the next one. off: the news
// would be due, but you ticked that check off on Corrections.
export function roundOf(project) {
  const P = (f) => path.join(project, f), has = (f) => fs.existsSync(P(f)); if (!["lines.json", "facts.json", "scenes.json"].every(has)) return { needs: [], late: false, off: false };
  const film = { project, scenes: J(P("scenes.json")).scenes, lines: J(P("lines.json")), chapters: has("chapters.json") ? J(P("chapters.json")) : [] }, news = newsOf(project), file = fileOf(project), heard = has("audio/captions.json") ? J(P("audio/captions.json")).lines ?? [] : [], text = Object.fromEntries(film.lines.map((l) => [l.id, l.text.trim()]));
  const late = !!file && (behind(project, "film", file) || heard.length !== film.lines.length || heard.some((l) => l.text.trim() !== text[l.id]));
  const off = corrections({ news, filmed: true, done: loadNotes(project).done }).settled.some((x) => x.id === "news");
  const on = { lines: toCheck(project).length > 0, screen: unread(film).shots > 0, news: !off && (!news?.fresh || news.edited.length > 0), editor: !!file && !late && reportOf(project).state === "new" };
  return { needs: CHECKS.filter((c) => on[c]), late, off };
}

// What should be settled before a check is paid for: what it finds may change the same shots, and then it is paid for twice. Only what
// is still to be fixed counts, not a note that was dealt with and waits for your look. null if there is nothing.
export function firstFix(list, what = "film") {
  const notes = list.filter((x) => x.note?.what === what && x.note.now === "open").length, found = what === "film" ? list.filter((x) => !x.note).length : 0; if (!notes && !found) return null;
  const many = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
  return `You still have ${[notes && `${many(notes, "note")} open`, found && `${many(found, "correction")} from the checks`].filter(Boolean).join(" and ")}. Fix ${notes + found === 1 ? "it" : "them"} first, so that you pay once.`;
}
