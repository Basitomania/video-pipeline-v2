// How one film is put together, where it differs from the usual: projects/<p>/film.json, e.g. { "chapter_cards": "opening" }.
import fs from "node:fs";
import path from "node:path";

// all         a full-screen card in a 3 s pause before every chapter (the usual)
// skip-first  the same, but the film starts straight with the first line
// opening     no cards and no chapter titles: only the pause at the start, where the music plays alone over the first shot
// none        no pauses: a chapter's title is a banner over its first shot
export const CARDS = ["all", "skip-first", "opening", "none"];
// What was asked for on the command line, else the film's own setting, else the usual.
export function cardsOf(project, asked) {
  const f = path.join(project, "film.json"), mode = asked ?? (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).chapter_cards : null) ?? "all";
  if (!CARDS.includes(mode)) throw new Error(`Chapter cards: one of ${CARDS.join(", ")}, not "${mode}"`);
  return mode;
}

// A photo that is free to use without a credit shows none: it is listed with the film instead (tools/package.mjs). Anything else
// keeps it, also when its licence is not clear. Pages, posts and archive film always say where they are from: that is evidence.
export const mustCredit = (credit) => !/public domain|\bCC0\b|\bno (known )?(copyright )?restrictions\b|\bnot in copyright\b/i.test(credit ?? "") || /\bCC[ -]?BY|\bGFDL\b|attribution required|©/i.test(credit);
