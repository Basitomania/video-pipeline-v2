#!/usr/bin/env node
// What you noted while watching a film in the Studio ("Something's wrong", on the Preview page), for whoever fixes it.
//
//   node tools/notes.mjs --project projects/<p>                              the notes that are not closed (--all: closed ones too)
//   node tools/notes.mjs --project projects/<p> --fixed N3 --say "..."       say what was changed; the Studio then asks you to look
//   node tools/notes.mjs --project projects/<p> --picture N3                 make the picture of its moment again
//
// Only you close a note, in the Studio, after looking. How notes are kept: tools/lib/notes.mjs.
import fs from "node:fs";
import path from "node:path";
import { frameOf } from "./assemble/segments.mjs";
import { withVideo } from "./lib/editor.mjs";
import { answerNote, look, openNotes, playing, readNotes } from "./lib/notes.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] ?? "" : undefined; };
if (!opt("--project")) { console.error('usage: notes.mjs --project projects/<p> [--all] [--fixed N3 --say "what was changed"] [--picture N3]'); process.exit(1); }
const project = path.resolve(opt("--project")); if (!fs.existsSync(project)) { console.error(`There is no ${opt("--project")}`); process.exit(1); }
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
try {
  if (opt("--picture") !== undefined) {
    const id = opt("--picture"), out = path.join(project, "notes", `${id}.jpg`);
    // A preview update takes the film's folder apart for a second or two: then wait for it, and try again.
    for (let i = 0; ; i++) {
      const n = readNotes(project).find((n) => n.id === id); if (!n) throw new Error(`There is no note ${id}`);
      const film = playing(project, n.what); if (film.tl && n.frame == null) throw new Error(`${n.shot} is not in the film now`);
      try {
        if (!film.tl) throw new Error("The preview is being updated");
        const before = JSON.stringify(look(film, n.shot)); await frameOf(film.dir, film.tl, n.frame, out); const after = playing(project, n.what);
        if (!after.tl || JSON.stringify(look(after, n.shot)) !== before) { fs.rmSync(out, { force: true }); throw new Error("The shot changed while its picture was made"); }
        break;
      } catch (e) { if (i >= 8) throw e; await new Promise((ok) => setTimeout(ok, 1000)); }
    }
    console.log(path.relative(process.cwd(), out));
  } else if (opt("--fixed") !== undefined) {
    answerNote(project, opt("--fixed"), { do: "fixed", text: opt("--say") }); console.log(`${opt("--fixed")}: the Studio now asks you to look at it`);
  } else {
    const list = withVideo(project, argv.includes("--all") ? readNotes(project) : openNotes(project));
    const WHY = { changed: "the shot has changed since; waiting for you to look", fixed: "said to be fixed; waiting for you to look", again: "closed, but the shot has changed since", gone: "its shot is not in the film now" };
    console.log(list.length ? `${list.length} note${list.length > 1 ? "s" : ""}` : "No open notes");
    for (const n of list) {
      console.log(`\n${n.id}  ${n.what === "film" ? "Film" : `Short ${n.what}`}  ${n.shot}${n.visual ? ` (${n.visual})` : ""}${n.time == null ? "" : `  ${clock(n.time)}, frame ${n.frame}`}${n.line ? `  line ${n.line}` : ""}  ${n.why ? WHY[n.why] : n.now}${n.video ? { in: "  (in the video)", waiting: "  (not in the video yet)" }[n.video] : ""}\n    ${n.text.replace(/\n/g, "\n    ")}`);
      if (n.heard) console.log(`    heard: “${n.heard}”`);
      for (const l of n.log) if (l.text) console.log(`    ${{ still: "still wrong", fixed: "fixed", close: "closed", reopen: "opened again" }[l.what] ?? l.what}: ${l.text}`);
      if (n.picture) console.log(`    picture: ${path.relative(process.cwd(), path.join(project, "notes", `${n.id}.jpg`))}`);
    }
  }
} catch (e) { console.error(e.message); process.exit(1); }
