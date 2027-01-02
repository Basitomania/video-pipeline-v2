// What is left before the film goes to YouTube, in one list. The Overview and Publish both show this and nothing of their own, so
// they cannot say different things. In the order to do it in: what may still change the film comes before what is made from it.
//   state: "ok" | "todo" | "off" (not done, and you ticked it off on Corrections, or the film is on YouTube already)
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

// What is open about a video that is on YouTube is kept, but it is no work any more: YouTube cannot swap a video's file, so it is for
// another upload. up: onYouTube() of tools/lib/published.mjs. Take the mark off, and all of it counts again.
export const forLater = (list, up = {}) => list.map((x) => (up[x.note?.what ?? "film"] ? { ...x, later: true } : x));

// What is on Corrections for the film itself, without what only a check can clear: that is no fix, it has a step of its own.
export const toSettle = (list) => list.filter((x) => !x.later && !x.news && x.id !== "news" && !["check-screen", "check-lines"].includes(x.act) && !(x.kind === "line" && ["check", "source"].includes(x.path)) && (!x.note || x.note.what === "film"));

// s: what the status tool says of the project. wrong: corrections() of tools/lib/notes.mjs. lock: the film's, of tools/lib/editor.mjs.
export function leftOf({ s, wrong, lock, news, up = {} }) {
  const changed = s.shots.filter((x) => !x.rendered).length, failed = (s.checks.render ?? []).filter((c) => c.level === "fail"), row = (id, name, state, text) => ({ id, name, state: up.film && state === "todo" ? "off" : state, text });
  const film = !s.video ? ["todo", "Not rendered yet"] : changed || s.video.old ? ["todo", `${changed ? many(changed, "shot") : "The timeline"} changed since this render`] : failed.length ? ["todo", `Failed a check: ${failed.map((c) => c.name).join(", ")}`] : ["ok", "Matches the script and the storyboard"];
  // The news has a row of its own, and a note on a Short holds up that Short, not the film.
  const open = wrong.list.filter((x) => !x.news && x.id !== "news" && (!x.note || x.note.what === "film")), notes = open.filter((x) => x.note).length, found = open.length - notes;
  const moved = news ? news.changed + news.unclear : 0, off = wrong.settled.some((x) => x.id === "news"), old = !news ? "Not checked" : !news.fresh ? "Last checked over a week ago" : news.edited.length ? `${many(news.edited.length, "line or title", "lines and titles")} changed since the check` : null;
  return [row("film", "The film", ...film),
    row("corrections", "Corrections", open.length ? "todo" : "ok", open.length ? [notes && many(notes, "note of yours", "notes of yours"), found && `${many(found, "thing")} the checks found`].filter(Boolean).join(" and ") : "Nothing open"),
    // What the check found is not waved through by a tick that only said "not now".
    row("news", "The news", moved ? "todo" : !old ? "ok" : off ? "off" : "todo", moved ? `${many(moved, "statement")} may not be so any more` : !old ? "Still true" : off ? `${old}, and you ticked that off` : old),
    row("editor", "The editor’s check", lock?.open ? "ok" : "todo", lock?.open ? "Passed" : lock?.why ?? "The editor has not looked at it yet"),
    row("package", "The upload package", s.pack.built && !s.pack.stale ? "ok" : "todo", !s.pack.written ? "Not written yet: the script agent’s last step" : !s.pack.built ? "Not built yet" : s.pack.stale ? "Older than the film or its words" : "Built, and matches the film")];
}
