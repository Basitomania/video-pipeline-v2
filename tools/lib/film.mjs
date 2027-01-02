// How one film is put together, where it differs from the usual: projects/<p>/film.json, e.g. { "chapter_cards": "opening" }.
import fs from "node:fs";
import path from "node:path";

// all         a full-screen card in a 3 s pause before every chapter
// skip-first  the same, but the film starts straight with the first line and its picture
// opening     no cards and no chapter titles: only the pause at the start, where the music plays alone over the first shot (the usual:
//             whoever watches should not see that the film was written in chapters; YouTube's list has their titles)
// none        no pauses: a chapter's title is a banner over its first shot
export const CARDS = ["all", "skip-first", "opening", "none"];
// What was asked for on the command line, else the film's own setting, else the usual.
export function cardsOf(project, asked) {
  const f = path.join(project, "film.json"), mode = asked ?? (fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")).chapter_cards : null) ?? "opening";
  if (!CARDS.includes(mode)) throw new Error(`Chapter cards: one of ${CARDS.join(", ")}, not "${mode}"`);
  return mode;
}

// Seconds of music before the first word, all of them over the first shot: it is up that much longer than its words take.
export const PAUSE = 3;
export const musicFirst = (project) => (cardsOf(project) === "opening" ? PAUSE : 0);

// The one rule for credits in the picture. What may be used without one (public domain, CC0, a collection given for free use, drawn
// for the film) shows none, whether it is a photo, a page or film: it is listed with the film instead (tools/package.mjs). What stays
// is what has to be there: a licence that asks for it, an excerpt of someone's work, a post (who said it, and when), and anything
// whose rights are not clear.
const FREE = /(?<!\bnot )(?<!\bnot in the )\bpublic domain\b(?!,? says)|\bCC0\b|\bno (known )?(copyright )?restrictions\b|\bnot[ _]in[ _]copyright\b|\bgovernment work\b|\bPrelinger Archives\b|\bUS National Archives\b|\bdrawn for this film\b/i;
const ASKS = /\bCC[ -]?BY|\bGFDL\b|attribution required|©|\bexcerpt\b|\bquoted\b|^post by\b/i;
export const mustCredit = (credit) => !FREE.test(credit ?? "") || ASKS.test(credit);
export const asksCredit = (credit) => ASKS.test(credit ?? ""); // its own words ask for it, as a CC BY licence does

// What a page or a film is, from its credit: "A Book (1912), p. 27. Internet Archive, public domain" without
// where it was found and its licence. For a shot that would otherwise not say what is on screen.
const HOUSE = /[.,]\s+(?:via )?(?:Wikimedia Commons|Wikisource|Internet Archive|Prelinger Archives|US National Archives|Library of Congress|US Government Publishing Office)\b/i;
export function nameOf(credit, most = 70) {
  const t = String(credit ?? "").replace(/&amp;/g, "&").trim(), house = t.search(HOUSE), head = house > 0 ? t.slice(0, house) : t, free = head.search(FREE);
  const name = (free < 0 ? head : head.slice(0, Math.max(0, head.lastIndexOf(". ", free)))).replace(/[\s.,;:]+$/, "");
  return name.length <= most ? name : `${name.slice(0, most).replace(/[\s,;:.([]+\S*$/, "")}…`;
}
