#!/usr/bin/env node
// Research + script agent, built for long videos (works for short ones too).
//
//   research -> fact sheet -> outline (chapters) -> top-up research for gaps
//   (the outline is checked first: does every question a viewer needs answered have a beat and a fact?)
//   then for every chapter: write -> fact-check at source -> revise + re-check
//   -> polish for the ear + re-check
//   then over the whole script: a first-time viewer says what is missing, and it is put in (story.mjs)
//   then real film of the story is looked for in the archives, so that the shots can be planned around what exists (film.mjs)
//   then for every chapter: sentence-level scene plan; one far over the target mix is planned once more, and the nearer kept
//   then over the whole script: continuity check -> 3D sets, film and backdrops -> the plan held to the target mix, and 3D ideas
//   (target.mjs) -> check of everything written on screen
//   -> titles, thumbnails and description
//   -> report: script.md, narration.txt, lines.json, scenes.json, chapters.json
//
// Chapters are written in order (each sees the ones before it); checking, revising,
// polishing and scene planning run a few chapters at a time. Every step is saved under
// <out>/chapters/<id>/, so an interrupted run resumes where it stopped.
//
// usage:
//   node tools/script-agent/run.mjs --topic "..." [--angle "..."] [--minutes 35] [--out projects/<slug>]
//   [--from research|facts|outline|gaps|write|check|revise|polish|story|film|scenes|continuity|board|target|onscreen|package|report]   redo from a stage
//                    (what it replaces is kept in <out>/stages.before-<time>/; your own changes to pictures and lines are put
//                    back on top, see tools/lib/overrides.mjs)
//   [--no-gaps]      skip the top-up research
//   [--no-story]     skip the two checks of the story
//   [--jobs 3]       chapters processed at once in the parallel stages
//   [--mix "3d=30, photos=20"]   the visual mix to plan towards (or a preset: corvid, balanced, documents); kept in
//                    <out>/visual-mix.json. Without it: that file, else the pipeline's visual-mix.json, else no target.
//                    See tools/mix.mjs.
//   [--max-usd 25]   stop before a request that would pass this (default: the top of the estimate). Run the same command
//                    again, without --from, to go on: nothing that was paid for is paid for twice
//   [--film-again]   only ask the archives again what they gave no answer to, and stop
//   [--go-on]        plan the shots although some film searches got no answer
//   [--estimate]     print the expected cost and stop
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { call, ledger, total, fmt, WEB_SEARCH, WEB_FETCH } from "./lib.mjs";
import { checkLines, evidenceOf, packet } from "./fact-check.mjs";
import { quoteNotes, quotesOf } from "../lib/pages.mjs";
import { startRun } from "../lib/runlog.mjs";
import { parseLimit, setLimit, usual } from "../lib/budget.mjs";
import { applyEdits, assemble, capture, describe, editedLine, ensurePlan, savePlan } from "../lib/overrides.mjs";
import { followPictures, followShorts } from "../lib/pictures.mjs";
import { applyFixes } from "../lib/onscreen.mjs";
import { checkOnScreen } from "./onscreen.mjs";
import { askTarget, setsText } from "./target.mjs";
import { findFilm, filmList } from "./film.mjs";
import { FIRST_FILM, chapterOf, filmFields, filmMost, filmPlaced, fitFilm, lastYear, spare, uses } from "../lib/archive-film.mjs";
import { askedOf, calmer, counted, misses, mixOf, nearer, planned, settle, tooMany, whole, withTarget } from "../lib/target.mjs";
import { checkOutline, checkStory, tell } from "./story.mjs";
import { mended, roomFor, saySo } from "../lib/story.mjs";
import { checkScript } from "../lib/checks.mjs";
import { confirmPosts, postScene } from "../lib/posts.mjs";
import { checkWords, LIMITS } from "../lib/package.mjs";
import { EARLY, checkSearch, saysHow, searchOf, searchesFor } from "../lib/search.mjs";
import { IDEAS } from "../lib/ideas.mjs";
import { musicFirst } from "../lib/film.mjs";
import { sidesOf, withColors } from "../lib/sides.mjs";
import { carried, momentsOf, placeMoment, settle as settleMoments } from "../lib/onemap.mjs";
import { FIRST, QUIET, READ, readingRuns } from "../lib/viewing.mjs";
import { unseenIn, wantsPage } from "../lib/evidence.mjs";
import { hasLabel, plainLabels } from "../lib/labels.mjs";
import { wholeView } from "../lib/mapview.mjs";
import { misreadIn } from "../lib/marks.mjs";
import { facesAgain, metBefore } from "../lib/variety.mjs";
import { HOOK_SECONDS, LAST_SENTENCE, OPENING, castMost, castNotes, endingNotes, groundedPlan, hookWords, officialNotes, openingNotes, SIGNPOSTS, signpostNotes, signpostsIn, tellNotes } from "../lib/retention.mjs";
import { SETS, whereSpec, yearsFor } from "../render3d/clips.mjs";
import { assignViews, fitMix, coverLine } from "../lib/coverage.mjs";
import { offered } from "../lib/real3d.mjs";
import { KINDS, parseMix, saveMix, loadMix, fromScenes, sceneSeconds, mixTable } from "../lib/mix.mjs";
import { FactSheet, Outline, ChapterScript, ChapterScenes, Continuity, SpecialShots, UploadPackage } from "./schemas.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
// "report" re-runs no model stage: it rebuilds the outputs from saved results,
// e.g. after a line is corrected by hand in chapters/<id>/polished.json.
const STAGES = ["research", "facts", "outline", "gaps", "write", "check", "revise", "polish", "story", "film", "scenes", "continuity", "board", "target", "onscreen", "package", "report"];

const args = Object.fromEntries(process.argv.slice(2).reduce((acc, a, i, all) => {
  if (a.startsWith("--")) acc.push([a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]);
  return acc;
}, []));
if (!args.topic) {
  console.error('usage: run.mjs --topic "..." [--angle "..."] [--minutes 35] [--out dir] [--from stage] [--mix "3d=30, photos=20"] [--no-gaps] [--no-story] [--jobs 3] [--max-usd 25] [--film-again | --go-on] [--stock-sets] [--estimate]');
  process.exit(1);
}
const minutes = Number(args.minutes ?? 3);
const slug = String(args.topic).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
const out = path.resolve(args.out ?? path.join("projects", slug));
// Without --from, only what is missing is made: a new film from the start, a stopped one from where it stopped.
const from = args.from ? STAGES.indexOf(args.from) : STAGES.length;
const asks = args.from !== "report"; // "report" calls no model
if (from < 0) throw new Error(`--from must be one of ${STAGES.join(", ")}`);
const JOBS = Number(args.jobs ?? 3);
// The 3D sets this film may have: rebuilt from real evidence, in views no other film has shown (tools/lib/real3d.mjs).
const OFFER = offered(out, { stock: "stock-sets" in args });
// Only the film searches that got no answer are asked again: free, but for reading what they bring.
const filmAgain = "film-again" in args; if (filmAgain && (args.from || "go-on" in args)) { console.error("--film-again goes alone"); process.exit(1); }
let maxUsd = null;
if ("max-usd" in args) try { maxUsd = parseLimit(args["max-usd"]); } catch (e) { console.error(e.message); process.exit(1); }
let askedMix = null; // a bad mix stops here, before anything is spent
if (args.mix) try { askedMix = parseMix(args.mix); } catch (e) { console.error(`--mix: ${e.message}`); process.exit(1); }

const budget = {
  words: Math.round(minutes * 140),          // narration at a calm documentary pace
  chapters: Math.max(1, Math.round(minutes / 4)),
  facts: Math.min(160, Math.max(20, minutes * 6)),
  searches: Math.min(40, Math.max(10, Math.round(minutes * 1.5) + 8)),
  fetches: Math.min(30, Math.max(10, minutes + 8)),
  checkFetches: 18,                           // per chapter, about: a page for each source it cites (fact-check.mjs)
  gapSearches: 6, gapFetches: 4,              // per chapter with gaps
};

// City aerials a chapter may have, by how much 3D is asked for; about half of them find a place that suits.
function citiesPerChapter(m) { return !m || m.shares["3d"] < 20 ? 1 : m.shares["3d"] < 40 ? 2 : 3; }
function cityCount(m) { return Math.round(budget.chapters * citiesPerChapter(m) / 2); }

// What it should cost, in dollars: [low, high].
function estimate() {
  if (filmAgain) return [0, 0.2]; // reading what is new: $0.11 for the eight films of a first search
  // Calibrated on measured runs (Dec 2026): research ~$1.7 at 12 searches/10 fetches, scaling with
  // the tool budget; per chapter of ~500 words: write ~$0.4, check ~$0.8, revise+recheck ~$0.35,
  // polish+check ~$0.6, scenes ~$0.35 (and $0.2 for the chapters planned twice), on-screen check ~$0.4; gap research ~$0.5 per chapter that needs it. 3D, film and backdrops: about $0.3
  // (estimated, not yet measured).
  // From the pictures on: only their stages, by the words the script really has (measured on a 9-minute film: scenes $0.89,
  // one chapter planned twice $0.50, film $0.20, continuity $0.08, board $0.25, target $0.32, on-screen check $1).
  if (args.from && from >= STAGES.indexOf("film")) {
    const script = path.join(out, "lines.json"), n = (fs.existsSync(script) ? JSON.parse(fs.readFileSync(script, "utf8")).reduce((s, l) => s + l.text.split(/\s+/).length, 0) : budget.words) / 500;
    const usd = { film: 0.2, scenes: 0.55 * n + (from > STAGES.indexOf("film") && !fs.existsSync(path.join(out, "archive-film.json")) ? 0.2 : 0) /* film is looked for first */, continuity: 0.1, board: 0.3, target: 0.35, onscreen: 0.4 * n, package: 0.15 }, mid = STAGES.slice(from).reduce((n, s) => n + (usd[s] ?? 0), 0);
    return [Math.max(0.1, +(mid * 0.7).toFixed(1)), Math.max(0.5, +(mid * 1.5).toFixed(1))];
  }
  const research = 0.6 + 0.06 * budget.searches + 0.06 * budget.fetches;
  const perChapter = 2.6 * (budget.words / budget.chapters / 500);
  const story = args["no-story"] ? 0 : 1.2 + 0.35 * Math.min(4, budget.chapters); // outline check, two readings, research, the chapters it changes (estimated)
  const mid = story + research + 0.6 /* facts */ + 0.5 /* outline */ + 0.65 /* board, target */ + 0.25 /* film: two requests, $0.20 measured on a 10-minute film */ + budget.chapters * (perChapter + 0.15 + 0.25 * (budget.words / budget.chapters / 500) + (args["no-gaps"] ? 0 : 0.3));
  return [Math.max(1, Math.round(mid * 0.75)), Math.ceil(mid * 1.35)];
}
if (args.estimate) {
  const [low, high] = estimate();
  if (filmAgain) { console.log(`Estimated cost: about $0 to $${high}`); process.exit(0); }
  console.log(`${minutes}-minute video: ~${budget.words} words in ~${budget.chapters} chapters, up to ${budget.searches} searches and ${budget.fetches + budget.chapters * budget.checkFetches} fetches.`);
  console.log(`Estimated cost: about $${low} to $${high}`);
  const wanted = askedMix ?? loadMix(out);
  if (wanted) console.log(coverLine(fitMix(wanted, minutes * 60, { cities: cityCount(wanted), sets: OFFER }).cover, minutes));
  process.exit(0);
}

// Going on with a film needs the same film: another topic or length has to say from where to start again.
const before = fs.existsSync(path.join(out, "run.json")) ? JSON.parse(fs.readFileSync(path.join(out, "run.json"), "utf8")) : null;
if (before && !args.from) for (const [what, was, now] of [["topic", before.topic, args.topic], ["length in minutes", before.minutes, minutes]]) if (was != null && was !== now) {
  console.error(`${path.relative(process.cwd(), out)} already holds a film with another ${what} (${was}, not ${now}). To go on with it, use that; to start it again, add --from research; or choose another --out.`); process.exit(1);
}
if (filmAgain && !["archive-film.json", "archive-film/subjects.json", "archive-film/found.json"].every((f) => fs.existsSync(path.join(out, f)))) { console.error("No film was looked for yet, so there is nothing to ask again"); process.exit(1); }
fs.mkdirSync(out, { recursive: true });
const log = startRun(out, "script", { tool: filmAgain ? "film-again" : "script-agent" });
if (askedMix) saveMix(out, askedMix);
// "report" only puts saved results together: any request it would make is stopped before it is sent.
if (args.from === "report") maxUsd = 0;
maxUsd ??= estimate()[1];
setLimit(maxUsd);
// The target mix, as far as the 3D sets can carry it at this length (tools/lib/coverage.mjs).
const targetMix = loadMix(out); let mix = targetMix && fitMix(targetMix, minutes * 60, { cities: cityCount(targetMix), sets: OFFER });
if (mix) console.log(coverLine(mix.cover, minutes));
const CITIES = ["", "once", "twice", "three times"][citiesPerChapter(mix)];
const file = (name) => path.join(out, name);
const has = (name) => fs.existsSync(file(name));
const save = (name, data) => {
  fs.mkdirSync(path.dirname(file(name)), { recursive: true });
  fs.writeFileSync(file(name), typeof data === "string" ? data : JSON.stringify(data, null, 2));
};
const load = (name) => JSON.parse(fs.readFileSync(file(name), "utf8"));
const runStage = (stage, name) => STAGES.indexOf(stage) >= from || !has(name);
const styleGuide = fs.readFileSync(path.join(here, "style-guide.md"), "utf8");
const words = (s) => s.split(/\s+/).filter(Boolean).length;

async function pool(items, n, fn) {
  const results = new Array(items.length);
  let next = 0, failed = null;
  // One failure (or the spending limit) lets the others finish and save what they are already paying for, then stops.
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (next < items.length && !failed) { const i = next++; try { results[i] = await fn(items[i], i); } catch (e) { failed ??= e; } }
  }));
  if (failed) throw failed;
  return results;
}

console.log(`Topic: ${args.topic}\nLength: ${minutes} min (~${budget.words} words, ~${budget.chapters} chapters)\nOutput: ${out}${args.from === "report" ? "" : `\nSpending limit for this run: $${maxUsd}${"max-usd" in args ? "" : " (the top of the estimate; --max-usd sets another)"}`}\n`);

// What was asked and what it cost, kept from the start and on the way out, so that a stopped run loses neither.
const prior = before?.ledger ?? [];
const saveRun = () => save("run.json", { topic: args.topic, angle: args.angle ?? null, minutes, ledger: [...prior.filter((l) => !ledger.some((n) => n.stage === l.stage)), ...ledger] });
saveRun();
process.on("exit", saveRun);

// Your own changes to the pictures and lines, taken down before anything is planned again.
ensurePlan(out);
let edits = capture(out);

// Redoing from a stage: what it replaces is set aside first. Then a run that stops half-way goes on with the same command
// without --from, and no stage reads a chapter from the version before.
if (args.from && asks) {
  const made = { research: ["research.md", "citations.json"], facts: ["facts.base.json", "posts.json"], outline: ["outline.draft.json", "outline.base.json", "outline.json"], gaps: ["gaps.done", "*/gaps.json"], write: ["*/draft.json"],
    check: ["*/check.json", "*/check-report.md"], revise: ["*/revised.json", "*/recheck.json"], polish: ["*/polished.json", "*/polish-check.json"], story: ["story.json", "story/view.json", "story/first.json", "story/research.json", "story/view-again.json", "*/story.json", "*/story-check.json"], film: ["archive-film.json", "archive-film/subjects.json", "archive-film/found.json", "archive-film/read.json"], scenes: ["*/scenes.json", "*/scenes.first.json"], continuity: ["continuity.json"], board: ["board.json"], target: ["target.json"],
    onscreen: args.from === "onscreen" ? ["onscreen.json"] : [], package: ["upload.json"] };
  const ids = has("chapters") ? fs.readdirSync(file("chapters")).filter((d) => fs.statSync(file(`chapters/${d}`)).isDirectory()) : [];
  const aside = `stages.before-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-")}`;
  let moved = 0;
  for (const name of STAGES.slice(from).flatMap((s) => made[s] ?? []).flatMap((f) => (f.startsWith("*/") ? ids.map((id) => `chapters/${id}/${f.slice(2)}`) : [f]))) {
    if (!has(name)) continue;
    const to = file(path.join(aside, name)); fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(file(name), to); moved++;
  }
  if (from <= STAGES.indexOf("story")) save("story/due", "The story is read again in this run, or in the one that goes on with it.\n");
  if (moved) console.log(`The version before is kept in ${aside}/ (${moved} files)\n`);
}

// ---------------------------------------------------------------- 1. research
if (runStage("research", "research.md")) {
  console.log("Research");
  const r = await call({
    stage: "research",
    expect: 0.06 * (budget.searches + budget.fetches) + 0.6,
    effort: "high",
    tools: [WEB_SEARCH(budget.searches), WEB_FETCH(budget.fetches)],
    system: "You are the research producer for a documentary YouTube channel about geopolitics and history. You find facts that can be shown on screen and defended in the comments.",
    prompt: `Research this topic for a ${minutes}-minute video.

Topic: ${args.topic}
${args.angle ? `Angle: ${args.angle}\n` : ""}
How to research:
- Search widely, then open and read the most important sources with web_fetch instead of trusting search snippets.
- Prefer primary sources: treaty, law and constitution texts, declassified documents, official statistics, transcripts, contemporaneous reporting. Then scholarship. Then quality journalism. Encyclopedias last, and never as the only source for a key fact.
- Cover the present-day event that makes this topical (if there is one), the historical chain that explains it, the key people, dates and numbers, short quotable lines from primary documents, and the main disputes.
- Where sources disagree, record each side's figure and who gives it.
- Copy evidence from the page itself: a program searches the page you opened for those very words. Cite the address where you read them. If a page will not open, look for the same document at another address (an official copy, an archive, a newspaper of record) and cite the one that opened. What you saw only in a search result is at best medium confidence, and the note says so.
- Source quality: never use opinion columns, blogs, Substack, forums, partisan outlets or AI-written sites as a source for a fact. Wikipedia and similar are for finding leads only; cite what they cite. Label such sources "other" if you list them at all.
- Notes are your commentary. Never put a claim about what a source says in a note unless you read it in that source.

Write a markdown dossier with these sections:

## Sources
Numbered S1, S2, ... Each with title, publisher, URL, and kind (primary document, government, scholarly, journalism, reference).
For each primary document, also look for a scan of the original printed page (an archive.org item, a Wikisource page with its scan, the Library of Congress, the National Archives) and give its URL as "Scan:" when you find one. Videos show the real page with the quote highlighted, so a scan is worth one or two searches.

## Facts
About ${budget.facts} facts, numbered F1, F2, ... in rough chronological order. For each:
- Claim: one self-contained statement
- Evidence: the exact words from the source, in quotation marks
- Source: S numbers
- When: the date or period
- Confidence: high, medium or low
- Dispute: who disagrees and how, or "none"

## Cold open candidates
3 to 6 concrete moments (time, place, what happened) that could open the video, each tied to fact numbers.

## Plant and payoff links
Earlier events that explain later ones, each tied to fact numbers.

## Posts
Only if the story reaches the social media age: up to 6 public posts (X, Bluesky, Mastodon or Truth Social) by the people or institutions the story is about, where the post itself is the event: an announcement, a threat, an official reply. Not commentary, not posts about the story by others. For each, numbered P1, P2, ...:
- Address: the full address of that one post, exactly as a page you opened links to it or quotes it. Never build or guess an address; leave the post out if you have not seen its address.
- Author and date
- Words: its exact words, in the original language
- Facts: the fact numbers it supports
Write "none" if there are none.

## Open questions
What you could not confirm.`,
  });
  save("research.md", r.text);
  save("citations.json", r.citations);
}

// ---------------------------------------------------------------- 2. fact sheet
async function toFactSheet(stage, dossier, citations = [], expect = usual(stage)) {
  const r = await call({
    stage, expect,
    effort: "low",
    schema: FactSheet,
    system: "You convert a research dossier into structured data. Copy claims, evidence and URLs faithfully. Do not add, merge away or improve facts.",
    prompt: `Convert this dossier into the fact sheet schema. Keep the dossier's S, F and P numbers. Use the citation list to fill in or correct URLs.

<dossier>
${dossier}
</dossier>

<citations>
${JSON.stringify(citations.slice(0, 300))}
</citations>`,
  });
  return r.parsed;
}
if (runStage("facts", "facts.base.json")) {
  console.log("Fact sheet");
  const sheet = await toFactSheet("facts", fs.readFileSync(file("research.md"), "utf8"), has("citations.json") ? load("citations.json") : []);
  save("facts.base.json", sheet);
  save("facts.json", sheet);
}
// Posts the film may show: noted by the researcher, then confirmed by the platform itself (address, author and words).
if (runStage("facts", "posts.json")) {
  const base = load("facts.base.json");
  const posts = await confirmPosts(base.posts, Object.fromEntries(base.facts.map((f) => [f.id, f])), (p, why) => console.warn(`  post ${p.id} left out: ${why}`));
  save("posts.json", posts);
  if (base.posts?.length) console.log(`  ${posts.length} of ${base.posts.length} posts confirmed`);
}
const posts = load("posts.json");
const dossier = fs.readFileSync(file("research.md"), "utf8");
const section = (name) => (dossier.split(/^## /m).find((s) => s.toLowerCase().startsWith(name)) ?? "").trim();

// The writer only sees facts backed by at least one usable source.
function writerFactsOf(facts) {
  const usable = new Set(facts.sources.filter((src) => src.kind !== "other").map((src) => src.id));
  return {
    usable,
    sheet: { sources: facts.sources.filter((src) => usable.has(src.id)), facts: facts.facts.filter((f) => f.source_ids.some((id) => usable.has(id))) },
  };
}

// ---------------------------------------------------------------- 3. outline
if (runStage("outline", "outline.json")) {
  console.log("Outline");
  const { sheet } = writerFactsOf(load("facts.base.json"));
  // Already planned by a run that stopped before the plan was checked: only the check is left to pay for.
  if (!has("outline.draft.json")) save("outline.draft.json", (await call({
    stage: "outline",
    effort: "high",
    schema: Outline,
    system: styleGuide,
    prompt: `Plan a ${minutes}-minute video (about ${budget.words} words of narration) as about ${budget.chapters} chapters.

Topic: ${args.topic}
${args.angle ? `Angle: ${args.angle}\n` : ""}
- Start with why someone would click: write the title options and thumbnail texts first, then plan the film that keeps that promise. If no title makes a stranger curious, the central question is not sharp enough yet: sharpen it.
- opening: look through every fact for the strongest scene in the whole story, not the first one in time and not the signing or the vote if somebody's reaction to it is stronger. The film opens on it.
- cast: one or two leads the film follows, and at most ${castMost(minutes)} named people in all. Everyone else is called by what they are.
- Follow the style guide's structure across the whole video. ${budget.chapters > 1 ? `C1 is the cold open (${OPENING.min} to ${OPENING.max} words): the opening scene, the central question within the first ${hookWords} words, then the step back in time. The last chapter is the close.` : "There is one chapter, so it holds the cold open and the close as well."}
- official: is there an account given in public, then or now, that other facts contradict? Then the film tells it first, fairly, and breaks it afterwards. Only one that a fact records somebody giving; never what people "probably believed". Leave it empty if there is none.
- pattern: does the same thing happen more than once in this story (a promise before each retreat, a warning filed each time)? Then show the first case early and let the film meet it again. Every case needs its own facts. Leave it empty if it happens only once.
- sides: who is against whom? List the 2 to 4 sides, and every name by which each may appear on screen: its colour is given out by those names, the same on every map, card and thumbnail. Someone who changes sides, or whose loyalty is the question of the film, stands under none.
- moments: does land change hands in this story, at least three times counting how it stood at the start (a country breaks away, an island is taken, given back)? Then list those moments: the film shows them on one map that comes back each time, moves on from where it stood, and gives the land its new holder's colour. Who had it before is worked out from the earlier moments, so give each change once. Every moment needs its own facts. A country is filled with today's borders, so name one only if its borders then were about the same; land that is neither such a country nor an island or a town cannot be shown, and its moment is left out. Leave the list empty rather than stretch it: a meeting, a law or a battle that moved no land is no moment.
- Each chapter answers one part of the central question. Where the facts allow, its last beat is what failed, was refused or went wrong, and the tease into the next chapter grows out of that. Never make a success look like a failure.
- Give each chapter a word budget; the budgets add up to ${budget.words}.
- List the facts each chapter will use. A fact may appear in more than one chapter only if a later chapter pays it off.
- Plants must be planted in an earlier chapter than their payoff.
- Under gaps, name specific missing facts a chapter needs (a date, a figure, a quote, who said what). Leave it empty if the fact sheet covers the chapter.
- Give 5 title options (specific and curious, never a promise the video does not keep). Each is one sentence or question, never "Topic: the rest", and leaves something to wonder: a plain label of the subject is not a title. At least two turn on a contradiction the facts bear out: what did not happen, who was never asked, what should not have been possible ("Why didn't ...", "... nobody signed"). Name a place or thing a stranger can picture. Also give 3 thumbnail texts of at most 3 words (4 if one is a number). A thumbnail text is plain and concrete, read in half a second: "15 DAYS OLD", never a legal or foreign term such as "IN PERPETUITY". It adds to the title and shares no word with it.

<fact_sheet>
${JSON.stringify(sheet)}
</fact_sheet>

These research notes are for ideas only; they are not citable:
<notes>
${section("cold open")}

${section("plant")}
</notes>`,
  })).parsed);
  let plan = load("outline.draft.json");
  if (!args["no-story"]) {
    const checked = await checkOutline({ topic: args.topic, outline: plan, facts: sheet }); plan = checked.outline;
    for (const n of checked.notes) (/ is still crowded: /.test(n) ? console.warn : console.log)(`  ${n}`);
  }
  const drawn = plan; plan = groundedPlan(plan, sheet.facts.map((f) => f.id));
  for (const [k, name, was] of [["official", "official version", drawn.official?.account], ["pattern", "pattern", drawn.pattern?.what]]) if (was && !plan[k]) console.warn(`  The plan's ${name} rests on too few facts and is left out: ${was}`);
  for (const n of castNotes(plan.cast, minutes)) console.warn(`  ${n.text}`);
  const map = settleMoments(plan.moments ?? [], withColors((plan.sides ?? []).length > 1 ? plan.sides : []), sheet.facts.map((f) => f.id)), stays = new Set(map.moments.map((m) => m.id));
  for (const n of map.notes) console.warn(`  ${n}`);
  if (map.moments.length) console.log(`  One map through the film: ${map.moments.map((m) => m.date).join(", ")}`);
  plan = { ...plan, moments: (plan.moments ?? []).filter((m) => stays.has(m.id)) };
  save("outline.base.json", plan);
  save("outline.json", plan);
}
const cdir = (c, name) => `chapters/${c.id}/${name}`;

// ---------------------------------------------------------------- 4. top-up research
// Looks up what the fact sheet lacks, and puts what it finds in the sheet's form (numbered from 1 again).
async function findFacts(stage, where, gaps) {
  const r = await call({
    stage,
    effort: "medium",
    tools: [WEB_SEARCH(budget.gapSearches), WEB_FETCH(budget.gapFetches)],
    system: "You are the research producer for a documentary channel. You fill specific gaps with sourced facts and nothing else.",
    prompt: `Find sourced facts for these gaps ${where} a video about: ${args.topic}

Gaps:
${gaps.map((g) => `- ${g}`).join("\n")}

Same source rules as the main research: primary sources first, then scholarship, then quality journalism; no opinion, blogs, Substack, partisan or AI-written sites. Open sources with web_fetch before quoting them, and copy the words from the page: a program searches it for them. If a page will not open, look for the same document at another address and cite the one that opened. If a gap cannot be confirmed, say so under Open questions instead of guessing.

Write the same dossier format: ## Sources (numbered S1...), ## Facts (numbered F1..., each with Claim, Evidence in quotes, Source, When, Confidence, Dispute), ## Open questions.`,
  });
  return toFactSheet(stage, r.text, r.citations, 0);
}
if (!args["no-gaps"] && runStage("gaps", "gaps.done")) {
  // Start from the outline and fact sheet as they were before any top-up, so a re-run never doubles up.
  const outline = load("outline.base.json");
  const chapters = outline.chapters;
  const needing = chapters.filter((c) => c.gaps.length);
  console.log(`Top-up research (${needing.length} chapters with gaps)`);
  const facts = load("facts.base.json");
  let nextS = Math.max(0, ...facts.sources.map((s) => Number(s.id.slice(1)) || 0)) + 1;
  let nextF = Math.max(0, ...facts.facts.map((f) => Number(f.id.slice(1)) || 0)) + 1;
  // Research in parallel, then renumber in chapter order so ids stay stable.
  const found = await pool(needing, JOBS, async (c) => {
    if (has(cdir(c, "gaps.json"))) return load(cdir(c, "gaps.json"));
    const sheet = await findFacts(`gaps-${c.id}`, `in the chapter "${c.title}" of`, c.gaps);
    save(cdir(c, "gaps.json"), sheet);
    return sheet;
  });
  for (const [k, sheet] of found.entries()) {
    const c = needing[k];
    const sMap = {};
    for (const s of sheet.sources) { sMap[s.id] = `S${nextS++}`; facts.sources.push({ ...s, id: sMap[s.id] }); }
    for (const f of sheet.facts) {
      const id = `F${nextF++}`;
      facts.facts.push({ ...f, id, source_ids: f.source_ids.map((s) => sMap[s]).filter(Boolean) });
      c.fact_ids.push(id);
    }
    facts.open_questions.push(...sheet.open_questions.map((q) => `${c.id}: ${q}`));
  }
  save("facts.json", facts);
  save("outline.json", outline);
  save("gaps.done", new Date().toISOString());
}
const outline = load("outline.json");
const chapters = outline.chapters, sides = sidesOf(out), moments = momentsOf(out);
const facts = load("facts.json");
const factById = Object.fromEntries(facts.facts.map((f) => [f.id, f]));
const srcById = Object.fromEntries(facts.sources.map((s) => [s.id, s]));
const { usable, sheet: writerFacts } = writerFactsOf(facts);
// Facts found after the outline: numbered on from the sheet's own, then added to everything that reads it. Adding twice changes nothing.
function numbered(sheet) {
  const next = (list) => Math.max(0, ...list.map((x) => Number(x.id.slice(1)) || 0)) + 1, s0 = next(facts.sources), f0 = next(facts.facts), sMap = Object.fromEntries(sheet.sources.map((s, i) => [s.id, `S${s0 + i}`]));
  return { sources: sheet.sources.map((s) => ({ ...s, id: sMap[s.id] })), facts: sheet.facts.map((f, i) => ({ ...f, id: `F${f0 + i}`, source_ids: f.source_ids.map((s) => sMap[s]).filter(Boolean) })), open_questions: sheet.open_questions.map((q) => `Story: ${q}`) };
}
function addFacts(sheet) {
  for (const s of sheet.sources) if (!srcById[s.id]) { srcById[s.id] = s; facts.sources.push(s); if (s.kind !== "other") { usable.add(s.id); writerFacts.sources.push(s); } }
  for (const f of sheet.facts) if (!factById[f.id]) { factById[f.id] = f; facts.facts.push(f); if (f.source_ids.some((id) => usable.has(id))) writerFacts.facts.push(f); }
  facts.open_questions = [...new Set([...facts.open_questions, ...sheet.open_questions])];
  save("facts.json", facts);
}
const evidenceFor = (ids) => evidenceOf(ids, factById, srcById, quotesOf(out, facts));
// Were the quotations really on the pages? Free: the pages that were opened are kept (tools/lib/pages.mjs).
if (from <= STAGES.indexOf("check")) {
  const q = Object.values(quotesOf(out, facts)), n = (s) => q.filter((x) => x.state === s).length;
  if (n("there") + n("not") + n("shut")) { console.log(`  Quotations: ${n("there")} of ${q.length} found on their page by a program, ${n("not")} not there as written, ${n("shut")} on pages that would not open, ${n("unread")} not known`); for (const x of quoteNotes(out, facts, new Set(facts.facts.map((f) => f.id)))) console.log(`  ${x.text}`); }
}
const flagged = new Set(["overstated", "unsupported", "wrong"]);
const textOf = (lines) => lines.map((l) => l.text).join(" ");
// Chapter-scoped ids even if the model forgets the prefix.
const scoped = (c, lines) => lines.map((l, i) => ({ ...l, id: l.id.startsWith(`${c.id}-`) ? l.id : `${c.id}-L${i + 1}` }));

// The checker itself is in fact-check.mjs, so that its eval (tools/evals/fact-check.mjs) runs the very same one.
const packetOf = (lines) => packet(lines, evidenceFor);
// The chapter around the lines, so that what it has just said is not asked for again; and the facts from the same sources.
const around = (lines) => ({ script: lines, sheet: writerFacts });
// A fact the checker says a line rests on as well is written down with it, before anything is built on the line.
function cite(name, checked) {
  const also = Object.fromEntries(checked.lines.filter((v) => !flagged.has(v.verdict)).map((v) => [v.line_id, (v.also_rests_on ?? []).filter((id) => factById[id])])), d = load(name), more = (l) => (also[l.id] ?? []).filter((id) => !l.fact_ids.includes(id));
  if (d.lines.some((l) => more(l).length)) save(name, { ...d, lines: d.lines.map((l) => ({ ...l, fact_ids: [...l.fact_ids, ...more(l)] })) });
}
const outlineBrief = (c) => JSON.stringify({ id: c.id, title: c.title, purpose: c.purpose, beats: c.beats, words: c.words, ends_with: c.ends_with, fact_ids: c.fact_ids });
const questionsOf = (c) => (outline.questions ?? []).filter((q) => q.chapter === c.id).map((q) => q.question);
// What keeps people watching (tools/lib/retention.mjs): said to the writer, then measured in what was written. Free.
const isFirst = (c) => c === chapters[0], isLast = (c) => c === chapters.at(-1);
const besides = (c, lines = []) => chapters.flatMap((x) => (x === c ? lines : has(cdir(x, "draft.json")) ? load(cdir(x, "draft.json")).lines : []));
// Each chapter is written on its own, so it is told how often the others ask the viewer to remember something.
const signRule = (c) => { const n = signpostsIn(besides(c)); return `Telling the viewer to remember something ("remember that", "hold on to that", "it comes back"): once in the whole film, ${SIGNPOSTS} times at the very most. ${n.length ? `Other chapters already do: ${n.map((s) => `“${s.text}” (${s.line})`).join(", ")}. ${n.length >= SIGNPOSTS ? "Do not do it here." : "Leave it out here, unless the film turns on what this chapter plants."}` : "No other chapter does so far. Do it here only for the one detail the film turns on."}`; };
// The shape of the story: the official version, the pattern, and how a chapter ends.
const shapeRules = (c) => {
  const { official: o, pattern: p } = outline, mine = (ids) => ids.some((id) => c.fact_ids.includes(id)), k = p ? p.cases.findIndex((x) => x.chapter === c.id) : -1, k0 = k >= 0 && p.cases[k].chapter === p.cases[0].chapter;
  return [
    ...(o && !isFirst(c) && (mine(o.fact_ids) || mine(o.broken_by)) ? [`The official version of this story: ${o.account}${o.said_by ? ` (${o.said_by})` : ""}. ${o.fact_ids.join(", ")} record it, ${o.broken_by.join(", ")} contradict it. The first time the film tells it, tell it straight, as the person who gave it would, with no hint that it will not hold. Only then bring the evidence, and let that do the breaking: no "but that was a lie", and no motive that no fact gives.`] : []),
    ...(k >= 0 ? [`A pattern runs through this film: ${p.what} ${k0 ? `It is shown here for the first time: ${p.cases[k].what} Make this case clear, and do not announce that there will be more.` : `It comes round again here: ${p.cases[k].what} Tell the new case in words that echo the first (${p.cases[0].what}), so that the viewer sees it alone. Do not retell the first and do not explain the likeness.`}`] : []),
    ...(isLast(c) ? [] : ["If something fails, is refused or goes wrong in this chapter, close on that, and let the tease grow out of it. One movement, two sentences at most. If nothing does, close on the tease alone."]),
  ];
};
const keepRules = (c) => [
  signRule(c), ...shapeRules(c),
  ...(isFirst(c) ? [`This is the cold open.${outline.opening ? ` Open on this scene, inside the action: ${JSON.stringify(outline.opening)}` : " Open inside the strongest scene, on somebody doing something."} Ask the central question out loud within the first ${hookWords} words (${HOOK_SECONDS} seconds), and use at most ${OPENING.figures} dates and figures before it. Other dates, prices and the wording of documents come after the question.`] : []),
  ...(outline.cast?.length ? [`Named people: ${outline.cast.map((p) => `${p.name} (${p.who}${p.lead ? "; the film follows them" : ""})`).join("; ")}. Call anyone else by what they are, except where a quotation or a disputed claim has to be attributed by name.`] : []),
  ...(isLast(c) ? [`This is the close. The answer comes as the last turn of the story, in one or two sentences; then the strongest counterpoint; then a final sentence of at most ${LAST_SENTENCE} words. It answers the question that was asked in the opening, plainly enough that a viewer could repeat it. What the sources leave open is said before the answer, never after it: the last two lines tell something that is known. Do not ask the central question again and do not sum up.`] : []),
].map((x) => `${x}\n`).join("");
// Said with line ids, to whoever rewrites the chapter next.
const keepNotes = (c, lines) => {
  const others = besides(c, lines), mine = new Set(lines.map((l) => l.id));
  const notes = [...(isFirst(c) ? openingNotes(lines) : []), ...[...signpostNotes(others), ...officialNotes(outline.official, others)].filter((n) => mine.has(n.line)), ...(isLast(c) ? endingNotes(others).filter((n) => mine.has(n.line)) : [])];
  return notes.length ? `\nMeasured in this chapter, and to be put right in your version without losing a fact the story needs:\n${tellNotes(notes)}\n` : "";
};
const plantsFor = (c) => outline.plants.filter((p) => p.plant_chapter === c.id || p.payoff_chapter === c.id);

// ---------------------------------------------------------------- 5. write (in order)
const writeStage = STAGES.indexOf("write") >= from;
for (const [i, c] of chapters.entries()) {
  if (!writeStage && has(cdir(c, "draft.json"))) continue;
  console.log(`Write ${c.id} "${c.title}" (${c.words} words)`);
  const before = chapters.slice(0, i).map((p) => {
    const best = ["polished.json", "revised.json", "draft.json"].find((n) => has(cdir(p, n)));
    return `## ${p.id} ${p.title}\n${textOf(load(cdir(p, best)).lines)}`;
  }).join("\n\n");
  const r = await call({
    stage: `write-${c.id}`,
    effort: "high",
    schema: ChapterScript,
    system: styleGuide,
    prompt: `Write the narration for chapter ${c.id} of ${chapters.length}: "${c.title}".

Whole video: ${args.topic}. Central question: ${outline.central_question}
Chapter plan: ${outlineBrief(c)}
${plantsFor(c).length ? `Plants and payoffs touching this chapter: ${JSON.stringify(plantsFor(c))}\n` : ""}${questionsOf(c).length ? `After this chapter a viewer who knows nothing else must be able to answer: ${JSON.stringify(questionsOf(c))} Where the facts do not say, leave it open and say so; never guess.\n` : ""}${keepRules(c)}
Requirements:
- Number lines ${c.id}-L1, ${c.id}-L2, ... Each line is one to three sentences.
- Every line with factual content lists every fact ID it relies on. Use only facts from the fact sheet.
- Say only what the evidence says. No framing or interpretation unless a cited fact makes that argument. A wrong emphasis is an error, not style.
- Keep each fact's exact scope: who said it, to whom, about what, when. Do not round dates or numbers.
- Low-confidence facts need hedged wording. Disputed facts must mention the dispute.
- Pick up naturally from the end of the previous chapter. Do not repeat what earlier chapters already said.
- Stay within 10% of ${c.words} words. End with the chapter's tease.

${before ? `<previous_chapters>\n${before}\n</previous_chapters>\n\n` : ""}<fact_sheet>
${JSON.stringify(writerFacts)}
</fact_sheet>`,
  });
  save(cdir(c, "draft.json"), { lines: scoped(c, r.parsed.lines) });
}

// ---------------------------------------------------------------- 6-8. per-chapter stages (parallel)
await pool(chapters, JOBS, async (c, i) => {
  let draft = load(cdir(c, "draft.json")).lines;
  const neighbours = () => ({
    previous_chapter_end: i > 0 ? textOf(lastLines(chapters[i - 1], 3)) : "",
    next_chapter_start: i < chapters.length - 1 && has(cdir(chapters[i + 1], "draft.json")) ? textOf(load(cdir(chapters[i + 1], "draft.json")).lines.slice(0, 2)) : "",
  });

  // 6. fact-check at source
  if (runStage("check", cdir(c, "check.json"))) {
    console.log(`Check ${c.id}`);
    const { parsed, report } = await checkLines(`check-${c.id}`,
      "draft", c.id, packetOf(draft), undefined, around(draft));
    save(cdir(c, "check-report.md"), report);
    cite(cdir(c, "draft.json"), parsed); draft = load(cdir(c, "draft.json")).lines;
    save(cdir(c, "check.json"), parsed);
  }
  const check = load(cdir(c, "check.json"));
  const verdicts = Object.fromEntries(check.lines.map((v) => [v.line_id, v]));

  // 7. revise the whole chapter with the corrections, re-check what changed
  if (runStage("revise", cdir(c, "recheck.json"))) {
    console.log(`Revise ${c.id}`);
    // Already rewritten by a run that stopped before the re-check: only the re-check is left to pay for.
    if (!has(cdir(c, "revised.json"))) save(cdir(c, "revised.json"), { lines: scoped(c, (await call({
      stage: `revise-${c.id}`,
      effort: "high",
      schema: ChapterScript,
      system: styleGuide,
      prompt: `The fact-checker reviewed chapter ${c.id} ("${c.title}"). Rewrite the chapter so every problem is fixed and it still reads as one story.

- Apply every correction. Where a claim could not be verified at the source, cut it or attribute it clearly.
- If a correction breaks a plant and payoff, rebuild the pair around facts that hold, or drop both.
- Keep lines the checker marked supported unless the story needs a small change around them.
- Keep the same line id for a line that survives; give new lines new ids after the highest existing one.
- Keep the joins to the neighbouring chapters smooth: ${JSON.stringify(neighbours())}
- Stay within 10% of ${c.words} words.
${keepRules(c)}
<chapter>
${JSON.stringify(draft)}
</chapter>

<fact_check>
${JSON.stringify(check)}
</fact_check>

<fact_sheet>
${JSON.stringify(writerFacts)}
</fact_sheet>`,
    })).parsed.lines) });
    const revised = load(cdir(c, "revised.json")).lines;
    const was = Object.fromEntries(draft.map((l) => [l.id, l.text]));
    const changed = revised.filter((l) => was[l.id] !== l.text).map((l) => ({ ...l, was: was[l.id], source_opened: !!verdicts[l.id]?.verified_at_source && l.fact_ids.every((f) => draft.find((d) => d.id === l.id).fact_ids.includes(f)) }));
    const rc = changed.length
      ? (await checkLines(`recheck-${c.id}`, "rewritten", c.id, packetOf(changed), undefined, around(revised))).parsed
      : { lines: [], summary: "No lines changed." };
    cite(cdir(c, "revised.json"), rc);
    save(cdir(c, "recheck.json"), rc);
  }

  // A line still flagged after revision takes the checker's own grounded rewrite.
  const reVerdicts = Object.fromEntries(load(cdir(c, "recheck.json")).lines.map((v) => [v.line_id, v]));
  const corrected = load(cdir(c, "revised.json")).lines.map((l) => {
    const v = reVerdicts[l.id];
    return v && flagged.has(v.verdict) && v.fix ? { ...l, text: v.fix, replaced: { verdict: v.verdict, issue: v.issue, was: l.text } } : l;
  });

  // 8. polish for the ear, re-check what changed; a failed line takes the fix or reverts
  if (runStage("polish", cdir(c, "polish-check.json"))) {
    console.log(`Polish ${c.id}`);
    const mustKeep = corrected.filter((l) => l.replaced || flagged.has(verdicts[l.id]?.verdict))
      .map((l) => ({ line_id: l.id, why: (l.replaced ?? verdicts[l.id]).issue }));
    if (!has(cdir(c, "polished.json"))) save(cdir(c, "polished.json"), { lines: scoped(c, (await call({
      stage: `polish-${c.id}`,
      effort: "high",
      schema: ChapterScript,
      system: styleGuide,
      prompt: `You are the script editor. Chapter ${c.id} ("${c.title}") is fact-checked and accurate, but may read like a report. Rewrite it so it sounds great read aloud, following the Voice section of the style guide.

You may: reword, shorten, split or merge lines; reorder sentences; cut weak lines; replace source names with the author or plain words ("historians") while keeping every claim attributed to the right party; turn hedges into plain statements of the range or the disagreement; sharpen plants and payoffs, by the detail itself.
You must not: add any fact, number, date, name or quote not already in the chapter or the fact sheet; change what a quote says or who said it to whom; drop the qualifier the fact-checker required on these lines (you may phrase it more simply): ${JSON.stringify(mustKeep)}; remove a dispute or hedge a disputed or low-confidence fact needs.

Keep each line's fact_ids accurate. Keep ids for surviving lines; new lines get new ids after the highest. Land between ${Math.round(c.words * 0.92)} and ${c.words} words. Keep the joins to the neighbouring chapters smooth: ${JSON.stringify(neighbours())}

${keepRules(c)}${keepNotes(c, corrected)}
<chapter>
${JSON.stringify(corrected.map(({ replaced, ...l }) => l))}
</chapter>

<fact_sheet>
${JSON.stringify(writerFacts)}
</fact_sheet>`,
    })).parsed.lines) });
    const polished = load(cdir(c, "polished.json")).lines;
    const was = Object.fromEntries(corrected.map((l) => [l.id, l.text]));
    const changed = polished.filter((l) => was[l.id] !== l.text).map((l) => ({ ...l, was: was[l.id] }));
    const pc = changed.length
      ? (await checkLines(`polish-check-${c.id}`, "polished", c.id, packetOf(changed), undefined, around(polished))).parsed
      : { lines: [], summary: "No lines changed." };
    cite(cdir(c, "polished.json"), pc);
    save(cdir(c, "polish-check.json"), pc);
  }
});

// ---------------------------------------------------------------- 9. the story
// Every line can be true and the film still not answer its own question (Panama, Dec 2026: how a Frenchman came to sign for
// Panama was never told). Before any picture is planned, a first-time viewer reads the whole script; what they miss is looked up
// if need be, put in, fact-checked like any other line, and read once more. One round: what is still missing is for you.
// A script finished before this check existed is left as it is: there, run tools/script-agent/story.mjs, which changes nothing.
if (asks && !args["no-story"] && (STAGES.indexOf("story") >= from || (!has("story.json") && (!has("script.json") || has("story/due"))))) {
  console.log("Story");
  const film = () => ({ title: outline.title_options[0], question: outline.central_question, answer: outline.one_line_answer, questions: outline.questions ?? [], chapters, lines: chapters.flatMap(finalLines), facts: writerFacts });
  const once = (name) => async (make) => { if (!has(name)) save(name, await make()); return load(name); };
  if (!has("story/first.json")) save("story/first.json", await checkStory(film(), { once: once("story/view.json") }));
  const first = load("story/first.json"); tell(first);
  const missing = first.gaps.filter((g) => g.state === "no_fact");
  if (missing.length && !args["no-gaps"]) {
    if (!has("story/research.json")) save("story/research.json", numbered(await findFacts("story-research", "in", missing.map((g) => `${g.what} ${g.fix}`))));
    addFacts(load("story/research.json"));
  }
  const found = has("story/research.json") ? load("story/research.json").facts.map((f) => f.id).filter((id) => writerFacts.facts.some((f) => f.id === id)) : [];
  const todo = first.gaps.filter((g) => g.state === "have_fact" || found.length), lines = chapters.flatMap(baseLines), room = roomFor(todo, lines);
  await pool(chapters.filter((c) => room[c.id]), JOBS, async (c) => {
    const before = baseLines(c), mine = todo.filter((g) => before.some((l) => l.id === g.line));
    if (!has(cdir(c, "story.json"))) save(cdir(c, "story.json"), { lines: scoped(c, (await call({
      stage: `story-fix-${c.id}`,
      effort: "high",
      schema: ChapterScript,
      system: styleGuide,
      prompt: `A first-time viewer of this film was left with questions. Close the ones below in chapter ${c.id} ("${c.title}") and leave the rest of it alone: it is fact-checked and polished.

- Add a line, or change one, where the viewer needs it. Tell it as story, in the voice of the lines around it; never as an explanation tacked on.
- Use only facts from the fact sheet, with their exact scope, and list every fact ID a line relies on. Low-confidence facts need hedged wording, and disputed ones must say so. A fact with one interested witness is told as that person's account.
- If the facts do not answer a question, leave it open: say nothing rather than guess.
- A line that stays keeps its id and its exact words. New lines get new ids after the highest, and stand where they are spoken. For a problem of order, move the lines.
${isFirst(c) ? `- This is the cold open: the central question stays within its first ${hookWords} words, so what you add comes after it.\n` : ""}${isLast(c) ? "- This is the close: the last line stays last, and nothing you add sums up or asks the central question again.\n" : ""}- The chapter may grow by about ${room[c.id]} words. Cut an aside or a repeated point if that makes room; never a setup's payoff, a dispute, or a qualifier.
- Do not add a line that tells the viewer to remember something.

<questions>
${JSON.stringify(mine.map(({ line, what, why, fact_ids, fix, state }) => ({ after: line, question: what, why, fix, fact_ids: state === "no_fact" ? found : fact_ids })))}
</questions>

<whole_film>
${chapters.map((x) => `## ${x.id} ${x.title}\n${baseLines(x).map((l) => `${l.id}: ${l.text}`).join("\n")}`).join("\n\n")}
</whole_film>

<chapter>
${JSON.stringify(before.map(({ id, text, fact_ids, device }) => ({ id, text, fact_ids, device })))}
</chapter>

<fact_sheet>
${JSON.stringify(writerFacts)}
</fact_sheet>`,
    })).parsed.lines) });
    if (has(cdir(c, "story-check.json"))) return;
    const was = Object.fromEntries(before.map((l) => [l.id, l.text])), changed = load(cdir(c, "story.json")).lines.filter((l) => was[l.id] !== l.text).map((l) => ({ ...l, was: was[l.id] }));
    const sc = changed.length
      ? (await checkLines(`story-check-${c.id}`, "story", c.id, packetOf(changed), undefined, around(load(cdir(c, "story.json")).lines))).parsed
      : { lines: [], summary: "No lines changed." };
    cite(cdir(c, "story.json"), sc);
    save(cdir(c, "story-check.json"), sc);
  });
  // Read once more only if something was put in.
  const mendedAny = chapters.some((c) => has(cdir(c, "story-check.json"))), last = mendedAny ? await checkStory(film(), { name: "-again", once: once("story/view-again.json") }) : first;
  if (mendedAny) tell(last);
  save("story.json", { ...last, ...(mendedAny ? { before: { read: first.read, gaps: first.gaps } } : {}) });
  fs.rmSync(file("story/due"), { force: true });
}

// ---------------------------------------------------------------- 9b. real film, before any shot is planned
// Looked for when the pictures are about to be planned. A film whose shots were planned before this step existed is left as
// it is, unless it is asked for (--from film, or --from scenes).
const spoken = chapters.flatMap((c) => finalLines(c)), spokenSeconds = spoken.reduce((n, l) => n + words(l.text), 0) * 60 / 140;
const shotless = !chapters.some((c) => has(cdir(c, "scenes.json"))), searched = has("archive-film.json") ? load("archive-film.json") : null; // no shot is planned yet: film can still shape the plan
// A run that stopped for want of an answer asks once more before it goes on; "--go-on" does without.
const askMore = !("go-on" in args) && ((filmAgain && !!searched?.listed?.length) || (!!searched?.waiting?.length && (filmAgain || (asks && shotless))));
if (asks && (askMore || (!searched && !filmAgain && (from <= STAGES.indexOf("scenes") || shotless)))) {
  const last = lastYear([...spoken.map((l) => l.text), ...facts.facts.map((f) => f.when ?? "")]), share = mix ? filmMost(mix) : 5; // the most it may come to, if that much is found
  const skip = share <= 0 ? "The target for archive film is 0%." : last && last < FIRST_FILM ? `The story ends in ${last}, before there was film.` : "";
  if (skip) { console.log(`Film: none looked for. ${skip}`); save("archive-film.json", { films: [], left_out: [], none: [], subjects: [], skipped: skip }); }
  else {
    console.log("Film");
    const once = async (name, make) => { const f = `archive-film/${name}.json`; if (!has(f)) save(f, await make()); return load(f); };
    const r = await findFilm({ topic: args.topic, lines: spoken, facts: writerFacts.facts, want: Math.ceil((share / 100) * spokenSeconds / 7), once, put: (name, v) => save(`archive-film/${name}.json`, v), again: askMore, was: searched?.films ?? [] });
    save("archive-film.json", { ...r, ...(searched?.went_on ? { went_on: true } : {}) });
    for (const f of r.films) console.log(`  ${f.id} ${f.label}: ${f.film.title.slice(0, 70)} (${f.film.licence})`);
    for (const n of r.none) console.log(`  ${n.subject}: ${n.why}`);
    if (r.listed?.length) console.log(`  ${r.listed.length} search${r.listed.length > 1 ? "es were" : " was"} looked up in the lists of Wikimedia Commons instead, so film filed elsewhere may be missing`);
    if (askMore) { const more = r.films.filter((f) => !searched.films.some((x) => x.id === f.id)); console.log(more.length ? `  New: ${more.map((f) => `${f.id} ${f.label}`).join("; ")}` : "  Nothing new to use"); }
  }
}
if (filmAgain) { if (!askMore) console.log("Every search has its answer: there is nothing to ask again"); process.exit(0); }
// Shots are planned around the film there is. With a subject still in doubt, and room left for film, that is yours to decide:
// ask again later, or go on without it.
if (asks && shotless && has("archive-film.json")) {
  const f = load("archive-film.json"), open = f.none.filter((n) => n.waiting), room = !mix || f.films.reduce((n, x) => n + x.shots, 0) * 700 / Math.max(1, spokenSeconds) < filmMost(mix);
  if ("go-on" in args) { if (f.waiting?.length) console.log(`Going on without an answer to ${f.waiting.length} film search${f.waiting.length > 1 ? "es" : ""}`); save("archive-film.json", { ...f, went_on: true }); }
  else if (open.length && room && !f.went_on) throw Object.assign(new Error(`Stopped before the shot plan: the archives gave no answer about ${open.map((n) => n.subject).join("; ")}.\nThe same command asks again and goes on, now or later. To plan the shots without them, add --go-on.`), { name: "Waiting" });
}
const films = has("archive-film.json") ? load("archive-film.json").films : null; // null: planned before film was looked for first
if (mix && films) mix = fitFilm(mix, films, spokenSeconds);
const filmsFor = Object.groupBy(films ?? [], (f) => chapterOf(f, spoken) ?? "none");
const NAMED = { pages: "document pages", maps: "maps", cards: "cards, timelines and charts", photos: "photos, 3D and film" }; // what a chapter plans, in words (tools/lib/target.mjs)

// Whose faces are known before a chapter starts: the people of the plan that an earlier one has named (tools/lib/variety.mjs).
const metIn = (c) => metBefore(outline.cast, chapters, c.id, finalLines);

// ---------------------------------------------------------------- 10. sentence-level scene plan (parallel)
await pool(chapters, JOBS, async (c) => {
  if (runStage("scenes", cdir(c, "scenes.json"))) {
    console.log(`Scenes ${c.id}`);
    const lines = finalLines(c), plan = async (first) => validateScenes(c, lines, (await call({
      stage: `scenes-${c.id}${first ? "-again" : ""}`,
      effort: "medium",
      schema: ChapterScenes,
      system: "You are the visual director for a narrated documentary channel. The look: code-drawn maps, illustrative 3D city aerials, timelines and cards, real archive photos, and real document pages with the quoted line highlighted. No presenter on camera, no AI-generated images of real events or people.",
      prompt: `Plan the pictures for chapter ${c.id} ("${c.title}").

The rule that matters most: whatever is on screen must show what the narrator is saying at that moment. Change the picture when the subject changes, even in the middle of a line. A portrait appears when a person is new to the viewer, a map when places or movements are described, the real page when something written is quoted or a printed number is the point.

- Each scene starts at a phrase: give its line_id and starts_at, the first 3 to 6 words of the sentence or clause where the picture should change, copied exactly from the line.
- The first scene starts at the first words of ${lines[0]?.id}. Scenes follow the narration in order.
- A scene should last about 4 to 12 seconds of speech (10 to 30 words). Split longer stretches. Something new must come in at least every ${QUIET} seconds: where one picture has to stay longer, give it parts that arrive with the words (map fills with say, org highlights, several dates).
- Documents, cards, timelines and org charts are all things to read. Never more than ${READ.inARow} of them in a row: then show a person, a place, a map or something happening. ${mix ? "" : `All together at most about ${READ.share}% of the screen time. `}A number or a date that is said clearly often needs no card. Words on screen need time: about three words a second, and a shot of 4 seconds carries at most 10.
- Every picture is a new one. A person's portrait is for the moment the viewer meets them, and once more at most, where they themselves do the deciding or speaking. Whenever else they are named, show what the sentence tells: what was done, the place, the paper, who it was done to. Never the same person in two scenes in a row, and never the same photo in two scenes.${metIn(c).length ? ` The film has introduced these people before this chapter, so their faces are not new here: ${metIn(c).join(", ")}.` : ""}
- archive_photo: a real photo of the named person, place or event from the time; give asset_needed and asset_query (2 to 6 words that would find it in Wikimedia Commons or the Library of Congress).
${filmsFor[c.id]?.length ? `- archive_footage: real film, found in the archives for this chapter and listed in <film>. It is the strongest proof the channel has, so use every one of them where the narration talks about what it shows, ahead of a photo, a card or a map of the same thing: once, or as often as "shots" allows; keep the scene within 4 to 12 seconds. Give film (its id), and asset_needed and asset_query for a photo of the same subject, which is shown if the film cannot be used. A film of kind "event" may play over that event. One of kind "period" was not filmed there and then: use it only over words about the place, the work or the time in general, never over words that say "this is what happened", and never write in on_screen_text that it shows the event; a label with what it really shows and its year is put on screen by itself. Leave out a film that fits none of the words.
` : ""}- Evidence is shown where it stands. Whenever the narrator quotes or reports what a treaty, law, letter, telegram, report, book or newspaper says, and whenever the point is a number that is printed in one, the picture is that page (document) with those words marked, and not a card that repeats them. Look at the kind of the sources behind the line's facts: something written has a page. This is instead of a card and not besides it, so the rule about things to read still holds.
- A quotation is the first thing to get its page. Every time the narrator says words in quotation marks that a written source has, however few, their page is on screen while they are said, with exactly those words as quote. Who says it or where comes first: a short person, place or happening of 2 to 4 seconds, and the page starts at the words just before the quotation. So split such a line into two scenes. Never leave quoted words to a photo, a map or a 3D scene, and never write them on one. The same page may come back for another of its sentences.
- document: a real page; give asset_needed with the document's exact title in quotes and its year (e.g. 'Russia and Persia', American Journal of International Law, 1912), asset_query (title words and year), and quote (the exact words to highlight, copied from a fact's evidence: at least 6 consecutive words, distinctive enough to find the right page in a long volume). What is marked says the same as the narrator at that moment: the words that are read out, or, where the narrator reports in other words, the passage that states it. Mark the whole claim and not a name out of it: "calls for the dispute to go to the Port Court" proves something, "Port Court" does not. Where a claim stands in two places of a page, give it two scenes, each with its own words. If the page has nothing that says what is being said, keep a picture up and bring the page in where it has. Nothing else on screen says what page it is, so the first item of on_screen_text names it as short as it can be told apart, with its year (e.g. 'Treaty of Versailles, 1919'), and it is the only item.
  Where the whole passage turns on 1 to 4 of its words ("in perpetuity", "without consent"), give them as key: once the line is marked they come out of the page and fill the screen. Keep it for the pages that matter most, fewer than half of them, with at least 6 seconds for the scene. It replaces the card or quote you would have cut to; never add one with the same words after it.
- map: give map.center [lon, lat], map.span, the places with coordinates, arrows for movements, and a short label. Use accurate coordinates.
  For a map of the past, set map.year. Modern borders are hidden on period maps, so do not rely on them: label the states of that year with map.regions, and draw a border, treaty line, front or route with map.lines only when a cited fact describes it (for example a treaty line running through towns the treaty names). Every line needs its fact_ids; never draw a border from general knowledge.
  Where the story first comes to a small place that everything turns on (an island, a strait, a village), set map.dive: the map holds wide so that the viewer knows where in the world this is, then goes down fast to that place and rings it. Once per place, in the scene where it is first named, and at most twice a chapter; the camera of every other map stays where it is.
  Where the narration tells of a country's claim to a place, its threat to it or its hold on it, the viewer has to see both at once: fill the country, put the place in places, and name the country in map.whole. The view then widens by itself until all of the country and the place are in it.
  To make the country the narration is about stand out, fill it with map.fills (today's borders, washed in red as the narrator names it, with say set to those words). On a period map, fill only a country whose borders then were about the same as today, citing the facts; empires and states that no longer exist get a regions label instead.
${sides.length ? `  The film's sides are ${sides.map((s) => `${s.name} (${s.color})`).join(", ")}. They get these colours by themselves wherever they are named; what belongs to no side stays plain. So name places and states as the narrator does, and where a side takes part in what the map shows, fill its country.
` : ""}${moments.length ? `  One map carries through this film: at each of the moments in <moments> it comes back, moves on from where it last stood, and the land takes its new holder's colour. ${moments.some((m) => m.chapter === c.id) ? `This chapter tells ${moments.filter((m) => m.chapter === c.id).map((m) => m.id).join(" and ")}: where the narrator tells it, make that scene a map with map.moment, once each, in place of an ordinary map of the same thing and not besides it. The scene lasts at least 5 seconds. Still give center, span, places, label and year as for any map.` : "None of them is told in this chapter, so map.moment stays null."}
` : ""}- city: an illustrative aerial of a real street plan (today's OpenStreetMap buildings as plain blocks, haze, the camera drifting in on a focus point). Use it to establish where an event happens at street level (a square, a palace, a port, an old quarter), at most about ${CITIES} per chapter, and only for places whose street plan survives roughly as it was; never for open country, battles in the field, or a city rebuilt since. Give city.lon and city.lat at the focus (accurate coordinates), city.radius, city.year for a past event, and city.date and city.place as a short stamp. city.label names only what the cited facts support; set city.glow only when the narrated event happened at that exact point. Also give a map for the same scene when one would do (it is shown if the city data cannot be fetched); else map is null.
- org_chart: who answered to whom, or who acted for whom (a chain of command, a delegation, the people behind a deal, a front company and its owners), when the structure itself is the point. Give org.nodes (2 to 10 boxes, each a person, office or body the cited facts name, with its parent), mark a contested, irregular or secret link dashed with a short link_label, light up the box the line is about with highlights (its exact spoken words), and the org.fact_ids it rests on. Never add a box or a link the facts do not support.
${posts.length ? `- post: the real social media post itself, shown as a page with the quoted words highlighted. Only for a post in <posts>, at the moment the narration reports or quotes that very post; at most once per chapter, and never for a statement made somewhere else (a speech, an interview). Give post.post_id, post.highlight (3 to 12 consecutive words copied exactly from the post, in its own language) and post.say (2 to 5 consecutive words of the line, copied exactly, at which they are highlighted). Also give on_screen_text (who and when, then the quoted words in single quotes), shown if the post disappears.
` : ""}- quote_card only for words that were spoken and of which no written record is cited; timeline for a run of dates; data_card only for a number that no source prints as it is said: one that was worked out, or several from different sources side by side; title_card only for the chapter's opening question.
- on_screen_text: at most 3 short items that repeat or label what is said; never new facts.
  An archive_photo has none, because the subtitles already carry the words: leave it empty. It gets one line, and only one, in three cases: the first time a person is seen in the film, their name and who they were ("John Hay, US Secretary of State"); a picture that could be taken for what is being told but shows another time, place or person, what it really shows and its year ("House of Commons, 1961"); and the place, where the opening asks for it below. Never the narration's words, a quotation or a figure over a photo.
- fact_ids: for every scene that shows a number, a date, a name, a label or a border, the facts all of it rests on (not only those of the spoken line). Show nothing that no fact supports. Empty only when nothing of the kind is on screen.
${isFirst(c) ? `- This is the opening, and most people decide here. The first picture must be clear on a phone in half a second: a face, a real photo or film, or a 3D scene seen close, never a dark room, a wide view in the dark, a page of text or a card. It stays up for at most ${FIRST.most} seconds${musicFirst(out) ? `, and the first ${musicFirst(out)} of them are music before the narrator speaks` : ""}: a second picture comes in after about ${Math.round((FIRST.most - musicFirst(out)) * 2.2)} words. Within ${FIRST.place} seconds the viewer sees where this is: write the name of the place first in its on_screen_text, or make it a map. Until the central question has been asked, show people, places and what happens; at most one page or card.\n` : ""}${isLast(c) ? `- This is the end of the film. Its last scene is a picture the film has not shown before, and one that closes: the place as it is today, what is left of it, or a map of how it stands now. Not a page, a card or a portrait, and nothing from the opening shown again.\n` : ""}${mixBrief()}
<lines>
${JSON.stringify(lines.map(({ id, text, fact_ids }) => ({ id, text, fact_ids })))}
</lines>

<sources>
${JSON.stringify(facts.sources.filter((s) => usable.has(s.id)).map(({ id, title, publisher, kind }) => ({ id, title, publisher, kind })))}
</sources>${posts.length ? `

<posts>
${JSON.stringify(posts.map(({ id, author, platform, date, text, fact_ids }) => ({ id, author, platform, date, text, fact_ids })))}
</posts>` : ""}${moments.some((m) => m.chapter === c.id) ? `

<moments>
${JSON.stringify(moments.filter((m) => m.chapter === c.id).map((m) => { const { say: _, fact_ids: __, ...x } = carried(m, "", sides); return x; }))}
</moments>` : ""}${filmsFor[c.id]?.length ? `

<film>
${filmList(filmsFor[c.id])}
</film>` : ""}${first ? onceMore(first, lines) : ""}`,
    })).parsed.scenes);
    // The first plan is kept as soon as it is there: a run that stops before the second one does not pay for it again.
    if (!has(cdir(c, "scenes.first.json"))) save(cdir(c, "scenes.first.json"), { scenes: await plan() });
    const first = load(cdir(c, "scenes.first.json")).scenes, over = mix ? tooMany(first, lines, mix.shares) : [], long = mix ? readingRuns(first) : [], bare = (l) => [...unseenIn(l, lines, facts), ...misreadIn(l, lines, facts)], left = bare(first); let scenes = first, again = null;
    if (over.length || long.length || left.length) {
      const says = over.map((g) => `${NAMED[g.kind]} ${Math.round(g.now)}%, aim ${Math.round(g.aim)}%`).join("; "), second = await plan(first), now = bare(second).length, better = now <= left.length && ((mix && (nearer(first, second, lines, mix.shares) || calmer(first, second, lines, mix.shares))) || (now < left.length && whole(first, second, lines)));
      if (better) scenes = second;
      if (left.length) console.log(`  ${c.id} quoted ${left.length} time${left.length === 1 ? "" : "s"} without the page on screen${left.some((x) => x.marked) ? ", or with other words marked on it" : ""}, so it was planned once more. ${better ? (now ? `Now ${now}` : "Now every quotation has its page") : "It was no better, so the first stays"}`);
      if (mix) again = { over: over.length ? over : planned(first, lines, mix.shares).filter((g) => ["pages", "cards"].includes(g.kind)), kept: better ? "second" : "first", before: planned(first, lines, mix.shares), after: planned(second, lines, mix.shares) };
      if (!over.length && long.length) console.log(`  ${c.id} had ${long.map((r) => r.length).join(" and ")} things to read in a row, so it was planned once more. ${better ? "The second plan is kept" : "It was no better, so the first stays"}`);
      else if (over.length) console.log(`  ${c.id} was far off the target (${says}), so it was planned once more. ${better ? `Now ${over.map((g) => `${NAMED[g.kind]} ${Math.round(again.after.find((x) => x.kind === g.kind).now)}%`).join("; ")}` : "The second plan was no better, so the first stays"}`);
    }
    save(cdir(c, "scenes.json"), { scenes, ...(again ? { again } : {}) });
  }
});

function lastLines(c, n) {
  const best = ["polished.json", "revised.json", "draft.json"].find((name) => has(cdir(c, name)));
  return best ? load(cdir(c, best)).lines.slice(-n) : [];
}

// The chapter as it will be recorded: the polished lines, what the story check put in, then your own changes.
function finalLines(c) {
  const lines = baseLines(c), mend = has(cdir(c, "story.json")) && has(cdir(c, "story-check.json"));
  return (mend ? mended(lines, load(cdir(c, "story.json")).lines, load(cdir(c, "story-check.json")).lines) : lines).map((l) => editedLine(edits, l));
}
// Polished lines, with any line that failed its re-check replaced by the checker's fix (or the accurate pre-polish wording).
function baseLines(c) {
  const reVerdicts = Object.fromEntries(load(cdir(c, "recheck.json")).lines.map((v) => [v.line_id, v]));
  const corrected = Object.fromEntries(load(cdir(c, "revised.json")).lines.map((l) => {
    const v = reVerdicts[l.id];
    return [l.id, v && flagged.has(v.verdict) && v.fix ? { ...l, text: v.fix, replaced: { verdict: v.verdict, issue: v.issue, was: l.text } } : l];
  }));
  const pv = Object.fromEntries(load(cdir(c, "polish-check.json")).lines.map((v) => [v.line_id, v]));
  return load(cdir(c, "polished.json")).lines.flatMap((l) => {
    const base = corrected[l.id];
    let line = { ...l, chapter: c.id, ...(base?.replaced ? { replaced: base.replaced } : {}) };
    const v = pv[l.id];
    if (v && flagged.has(v.verdict)) {
      const note = { verdict: v.verdict, issue: v.issue, was: l.text };
      if (v.fix) line = { ...line, text: v.fix, polish_rejected: { ...note, how: "checker's fix" } };
      else if (base) line = { ...base, chapter: c.id, polish_rejected: { ...note, how: "pre-polish wording" } };
      else return [];
    } else if (v?.verdict === "supported" && v.issue) line.later_note = v.issue;
    return [line];
  });
}

// The target mix as the chapter planner can act on it. It only plans some kinds itself: 3D sets and
// film are made later (the board stage) out of its photo and card scenes, so it has to leave enough of those.
function mixBrief() {
  if (!mix) return "";
  const s = mix.shares, pc = (n) => `${Math.round(n)}%`;
  return `
The channel's target mix of screen time, across the whole video: ${Object.entries(KINDS).map(([k, v]) => `${v.name.toLowerCase()} ${pc(s[k])}`).join(", ")}.
Plan this chapter so the whole can reach it:
- map scenes for about ${pc(s.maps)} of the chapter's screen time, and document scenes for about ${pc(s.documents)}.
- archive_photo and card scenes for the rest. A later pass turns some of them into staged 3D scenes (${pc(s["3d"])})${films ? "" : ` and archive film (${pc(s.footage)})`}; what stays should be about ${pc(s.photos)} photos, ${pc(s.data)} data cards, timelines and org charts, and ${pc(s.quotes)} quote and title cards.${s["3d"] >= 15 ? `
- 3D needs moments of action, so give every one an archive_photo scene of its own: a signing, a vote, ships sent, a crowd, troops marching in, a departure, or anything else the story turns on (a dig, a train, a fire, a machine at work), even when no photo of it is likely. Do this instead of folding it into a map or a card. City aerials count as 3D.` : ""}
The mix is an aim, not a quota. What the narrator is saying comes first: never choose a picture that does not show it, invent a document, or cut a scene short to hit a number.
`;
}
// The second request for a chapter's pictures: the same, with the first plan and what is wrong with it.
function onceMore(first, lines) {
  const secs = sceneSeconds(first, lines), over = mix ? tooMany(first, lines, mix.shares) : [], runs = mix ? readingRuns(first) : [], left = [...unseenIn(first, lines, facts), ...misreadIn(first, lines, facts)], unseen = left.filter((x) => !x.marked), misread = left.filter((x) => x.marked);
  return `

<first_plan>
${JSON.stringify(first.map(({ chapter: _, footage_film, footage_query: __, footage_years: ___, ...s }, i) => ({ ...s, seconds: Math.round(secs[i]), ...(footage_film ? { visual: "archive_footage", film: footage_film } : {}) })))}
</first_plan>

That is your first plan for this chapter. ${over.length ? "Measured in screen time, it has far too much of something: " : ""}${over.map((g) => `${NAMED[g.kind]} take ${Math.round(g.now)}%, and should take about ${Math.round(g.aim)}% (about ${g.shots} shots too many)`).join("; ")}${over.length ? ". " : ""}${runs.map((r) => `${r[0].id} to ${r.at(-1).id} are ${r.length} things to read in a row; ${READ.inARow} is the most. `).join("")}${unseen.length ? `The narrator reads out words whose page is not on screen: ${unseen.map((x) => `“${x.quote}” in ${x.line}, during ${x.id} (${x.source.id}, ${x.source.title})`).join("; ")}. ` : ""}${misread.length ? `Other words are marked than the narrator reads out: ${misread.map((x) => `“${x.quote}” in ${x.line} is read while ${x.id} marks “${x.marked}”`).join("; ")}. ` : ""}${mix ? `All of it: ${planned(first, lines, mix.shares).map((g) => `${NAMED[g.kind]} ${Math.round(g.now)}% of about ${Math.round(g.aim)}%`).join(", ")}.` : ""}
Plan the whole chapter once more, ${mix ? "nearer to the target" : "with every quotation on its page"}${runs.length ? " and with no such stretch" : ""}:
- Keep unchanged every scene that is the best picture for its words, every page the narrator reads out, and every film.
${left.length ? `- Give each of the quotations listed above its page: end the scene before it at the words just before the quotation, and start a document scene there, with exactly those words as quote. This comes before the target.
` : ""}- Look at each of the others of the kinds there are too many of. Ask what a viewer would want to see at that moment: the person, the place, the thing, the movement. Where one of the other kinds shows that as well, use it.
- Do not reach the target by letting a picture stand longer, or with a picture that does not show what is said. If the story truly needs what is there, leave it.
Give all scenes of the chapter again, in order, not only the changed ones.`;
}
// Every scene must start on words that are really in its line; repair what is not.
function validateScenes(c, lines, scenes) {
  const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, "").replace(/\s+/g, " ").trim();
  const byId = Object.fromEntries(lines.map((l) => [l.id, l]));
  const fixed = [], shown = new Set();
  for (const [k, s] of scenes.entries()) {
    const line = byId[s.line_id] ?? byId[`${c.id}-${s.line_id}`];
    let sc = { ...s, id: s.id.startsWith(`${c.id}-`) ? s.id : `${c.id}-S${k + 1}`, chapter: c.id };
    if (!line) { console.warn(`  ${sc.id}: unknown line ${s.line_id}, dropped`); continue; }
    sc.line_id = line.id;
    sc.fact_ids = (sc.fact_ids ?? []).filter((id) => factById[id]);
    if (!norm(line.text).includes(norm(s.starts_at))) {
      console.warn(`  ${sc.id}: "${s.starts_at}" not in ${line.id}; starting at the line instead`);
      sc.starts_at = line.text.split(/\s+/).slice(0, 4).join(" ");
    }
    if (sc.visual === "map" && !sc.map) { console.warn(`  ${sc.id}: map without coordinates, using a title card`); sc.visual = "title_card"; }
    if (sc.visual === "city" && !(Number.isFinite(sc.city?.lon) && Number.isFinite(sc.city?.lat))) {
      console.warn(`  ${sc.id}: city without a focus point, using ${sc.map ? "its map" : "a title card"}`);
      sc.visual = sc.map ? "map" : "title_card";
    }
    if (sc.visual === "post") {
      const { scene, why } = postScene(sc, shown.size ? [] : posts, line, shown);
      if (why) console.warn(`  ${sc.id}: ${shown.size && why.startsWith("unknown") ? "a chapter shows at most one post" : why}; quote card instead`);
      sc = scene;
    } else delete sc.post;
    if (sc.visual !== "city") sc.city = null;
    // A film that was found plays over its photo, which stays until the film is here. Any other becomes the photo.
    if (sc.visual === "archive_footage") {
      const f = (filmsFor[c.id] ?? []).find((x) => x.id === sc.film); sc.visual = "archive_photo";
      if (f && uses(fixed, f.id) < f.shots) Object.assign(sc, filmFields(f));
      else console.warn(`  ${sc.id}: ${f ? `${f.id} is used already` : `there is no film "${sc.film ?? ""}"`}; its photo instead`);
      if (!sc.asset_needed) sc.asset_needed = f?.subject ?? sc.description;
      if (!sc.asset_query) sc.asset_query = f?.query ?? "";
    }
    delete sc.film;
    // Words that fill the screen as the page's own have to be the page's own.
    if (sc.key && (sc.visual !== "document" || !sc.key.words?.trim() || !` ${norm(sc.quote ?? "")} `.includes(` ${norm(sc.key.words)} `) || sc.key.words.trim().split(/\s+/).length > 4)) {
      if (sc.visual === "document" && sc.key.words?.trim()) console.warn(`  ${sc.id}: "${sc.key.words}" will not fill the screen (it has to be 1 to 4 words, as they stand in the quote)`);
      sc.key = null;
    }
    // A drawn line must rest on a fact the script uses; anything else is dropped, not guessed.
    if (sc.map?.lines?.length) {
      sc.map = { ...sc.map, lines: sc.map.lines.filter((ln) => {
        const ok = ln.points.length >= 2 && ln.fact_ids.length && ln.fact_ids.every((id) => factById[id]);
        if (!ok) console.warn(`  ${sc.id}: map line "${ln.label}" dropped (no valid fact_ids or too few points)`);
        return ok;
      }) };
    }
    // A country and the place it claims, in one view (tools/lib/mapview.mjs). A visit to the one map has its own.
    if (sc.map && "whole" in sc.map) { const { map, why } = wholeView(sc.map.moment ? { ...sc.map, whole: "" } : sc.map); if (why) console.warn(`  ${sc.id}: the view stays as planned: ${why}`); sc.map = map; }
    if (sc.map?.moment) { const { scene, why } = placeMoment(sc, moments, sides, line.text); if (why) console.warn(`  ${sc.id}: ${why}`); sc = scene; }
    if (sc.map?.dive) {
      const { place, span } = sc.map.dive, ok = sc.map.places.some((p) => p.name === place) && span > 0 && span * 2.5 <= sc.map.span;
      if (!ok) { console.warn(`  ${sc.id}: no dive to "${place}" (${sc.map.places.some((p) => p.name === place) ? "it would hardly come closer" : "not a place on this map"})`); sc.map = { ...sc.map, dive: null }; }
    }
    if (sc.visual === "org_chart") {
      const o = sc.org, ids = new Set((o?.nodes ?? []).map((n) => n.id));
      const ok = o && o.nodes.length >= 2 && o.nodes.every((n) => !n.parent || ids.has(n.parent)) && o.fact_ids.length && o.fact_ids.every((id) => factById[id]);
      if (!ok) { console.warn(`  ${sc.id}: org chart dropped (needs 2+ boxes, known parents and valid fact_ids); data card instead`); sc.visual = "data_card"; sc.org = null; }
    } else sc.org = null;
    // Evidence belongs on its real page: once that page is here, a card gives way to it (tools/lib/evidence.mjs).
    if (wantsPage(sc.visual) && !sc.post_url) sc.page_first = true;
    // A photo or a page carries one line at most, and the same one only once (tools/lib/labels.mjs).
    if (hasLabel(sc.visual)) sc.one_label = true;
    if (sc.map?.fills?.length) {
      sc.map = { ...sc.map, fills: sc.map.fills.filter((f) => {
        const ok = f.countries.length && (!sc.map.year || (f.fact_ids.length && f.fact_ids.every((id) => factById[id])));
        if (!ok) console.warn(`  ${sc.id}: map fill "${f.label || f.countries.join(", ")}" dropped (a period map needs valid fact_ids)`);
        return ok;
      }) };
    }
    fixed.push(sc);
  }
  if (fixed.length && fixed[0].line_id !== lines[0].id) {
    fixed.unshift({ ...fixed[0], id: `${c.id}-S0`, line_id: lines[0].id, starts_at: lines[0].text.split(/\s+/).slice(0, 4).join(" ") });
  }
  return fixed;
}

// ---------------------------------------------------------------- 11. continuity
// Chapters are edited separately, so a setup can lose its payoff (Panama test, Dec 2026: the
// "same date as 1901" plant lost its date in polishing). One cheap read of the whole script.
const all = chapters.flatMap((c) => finalLines(c));
if (asks && runStage("continuity", "continuity.json")) {
  console.log("Continuity");
  const r = await call({
    stage: "continuity",
    effort: "medium",
    schema: Continuity,
    system: "You are the story editor for a documentary channel. You check that a finished script holds together across chapters.",
    prompt: `For each planned plant and payoff, find the setup line and the payoff line in the script and say whether it lands: the viewer must be able to connect the two from the narration alone. Report "planted_only" if the setup is there but the payoff does not make the link explicit.
Also list other cross-chapter problems: a point repeated in two chapters (a new case of the same pattern is not a repeat), a reference to something never explained, a contradiction.
For each problem, suggest the smallest fix, quoting the line to change. Never one that tells the viewer to remember something: the detail said again is enough. Do not add facts that are not already in the script.

<plants>
${JSON.stringify(outline.plants)}
</plants>

<script>
${chapters.map((c) => `## ${c.id} ${c.title}\n${all.filter((l) => l.chapter === c.id).map((l) => `${l.id}: ${l.text}`).join("\n")}`).join("\n\n")}
</script>`,
  });
  save("continuity.json", r.parsed);
}
const continuity = has("continuity.json") ? load("continuity.json") : { plants: [], other_issues: [] };

// ---------------------------------------------------------------- 12. 3D sets, film and backdrops
// The stage and its file are still called "board", after the pinboard they once planned too. No film gets a pinboard any more;
// one that was planned with it keeps what it has (assemble() in overrides.mjs) until this stage runs for it again. It is planned
// here, over all chapters, because the chapter scene plans run in parallel and cannot see each other.
const chapterScenes = chapters.flatMap((c) => has(cdir(c, "scenes.json")) ? load(cdir(c, "scenes.json")).scenes : []);
const CARDS = new Set(["title_card", "data_card", "quote_card", "timeline"]);
if (asks && runStage("board", "board.json")) {
  const cards = chapterScenes.filter((s) => CARDS.has(s.visual));
  const photos = chapterScenes.filter((s) => s.visual === "archive_photo");
  // Real film for about one photo scene per four minutes of narration, at most one per chapter.
  const minutes = all.reduce((n, l) => n + words(l.text), 0) / 140;
  // With a target mix, the caps are the number of average-length scenes that would fill each share.
  const planned = fromScenes(chapterScenes, all), sceneLen = planned.seconds / Math.max(1, chapterScenes.length);
  const fill = (k) => Math.round((mix.shares[k] / 100) * planned.seconds / sceneLen);
  const cities = chapterScenes.filter((s) => s.visual === "city").length;
  // When film was looked for first, the chapters have taken what they could; only what is left over can still be placed.
  const placed = chapterScenes.filter((s) => s.footage_query).length, left = films && spare(films, chapterScenes);
  const footageCap = Math.min(left ? left.reduce((n, f) => n + f.shots - uses(chapterScenes, f.id), 0) : Infinity, mix ? Math.max(0, fill("footage") - placed) : Math.max(left ? 0 : 1, Math.min(chapters.length, Math.round(minutes / 4)) - placed));
  // Illustrative 3D sets: about one scene per two minutes, at most two per chapter (only where a set fits).
  // Now that the scenes are planned, the real length, scene length and aerials decide how many sets there can be.
  const room = mix && fitMix(targetMix, planned.seconds, { sceneLen, cities, sets: OFFER }).cover;
  if (room) console.log(`  ${coverLine(room, planned.seconds / 60)}`);
  const reconCap = !Object.keys(OFFER).length ? 0 : mix ? room.staged : Math.max(1, Math.min(chapters.length * 2, Math.round(minutes / 2)));
  if (!cards.length && !photos.length) save("board.json", { backdrops: [], footage: [], reconstructions: [], due: true });
  else {
    console.log("3D, film and backdrops");
    const aim = (n, what) => mix ? ` The channel's target mix asks for about ${n} ${what}: look for that many that truly fit, and stop short rather than force one.` : "";
    const facesOld = facesAgain(chapterScenes, outline.cast);
    const r = await call({
      stage: "board",
      effort: "medium",
      schema: SpecialShots,
      system: "You are the visual director for a narrated history documentary, choosing its special shots: real archive film, staged 3D scenes, and the picture behind each text card.",
      prompt: `Some shots of this plan can show more than a photo or a plain card. Choose them.

${footageCap < 1 ? "Archive film: none for this video; return an empty list." : `Archive film: for at most ${footageCap} of the archive_photo scenes, real film could play instead of the photo. ${left ? `Only film in <film>, which is what the archives have: give its id in film. "period" film was not shot at the event, so only over words about the place or the time in general; a wrong match is worse than the photo.${aim(footageCap, "more film scenes")} None is fine.` : `Choose only where a camera plausibly filmed that very subject and it adds the most: a public event, place or machine (a canal, a warship, a parade, a riot, a signing ceremony), from 1895 onwards.${aim(footageCap, "film scenes")} Never for portraits, documents, private moments or anything before film existed; fewer is better, and none is fine. Give 2 to 6 search words naming the subject as an archive would catalogue it (e.g. "Panama Canal locks") and the years [from, to] around the event. The photo stays if no film is found.`}`}

${reconCap < 1 ? "3D reconstructions: none for this video; return an empty list." : `3D reconstructions: stage up to ${reconCap} archive_photo or text-card scenes as illustrative 3D sets, in a simple model style with faceless figures.${aim(reconCap, "staged scenes")} Only where one of these sets truly shows the moment the narration describes, at a time it fits:
${setsText(OFFER)}
Give each scene the view that tells its moment best, and never the same view of a set twice: a long video must keep showing new pictures. Two scenes in a row may share a set as two angles on one moment, not three. When a scene is about a crowd or troops, take a view that shows them (not the street's tower, or the harbour's water, across or gangway for troops). Use the same "place" only for a real return to it; another place gets its own street or harbour. Who is in the picture must match the words: no crowd, troops or ships the narration does not mention, and no flag on a ship whose navy it does not name. Two towns are two pictures, so each may have any view; do not show as a town a place that already has a city scene.
Prefer moments that are about an action (signing, sending ships, voting, marching in, leaving by sea) over moments that are about a person (keep their portrait where the viewer first meets them). The scenes marked face_again show somebody the film has shown already: stage those first, wherever a set shows what the words tell. Never stage a scene you chose for archive film, or one that plays film. If you stage ${chapterScenes[0].id}, the first picture of the film, take a set and view in daylight or full light, seen close, and give its place: most people see it on a phone. The stamp's date and place, and any figure and lines, must repeat what the narration says in or before that scene; use a figure only when a number is the point. fact_ids: the facts the stamp, figure and lines rest on.`}

Backdrops: every text card you do not stage is shown over a darkened photo or page from another scene. For each, pick the archive_photo or document scene below whose picture shows what the card is about: the person it quotes or counts, the treaty whose terms it lists, the place or event it dates. It may come from anywhere in the video. Leave a card out when no picture fits: a wrong picture is worse than none.

<text_card_scenes>
${JSON.stringify(cards.map(({ id, line_id, visual, starts_at, on_screen_text }) => ({ id, line_id, visual, starts_at, on_screen_text })))}
</text_card_scenes>

<archive_photo_scenes>
${JSON.stringify(chapterScenes.filter((s) => s.visual === "archive_photo").map(({ id, line_id, asset_needed, footage_query }) => ({ id, line_id, shows: asset_needed, ...(facesOld.has(id) ? { face_again: true } : {}), ...(footage_query ? { plays_film: true } : {}) })))}
</archive_photo_scenes>${left?.length && footageCap > 0 ? `

<film>
${filmList(left)}
</film>` : ""}

<document_scenes>
${JSON.stringify(chapterScenes.filter((s) => s.visual === "document").map(({ id, line_id, asset_needed }) => ({ id, line_id, shows: asset_needed })))}
</document_scenes>

<script>
${chapters.map((c) => `## ${c.id} ${c.title}\n${all.filter((l) => l.chapter === c.id).map((l) => `${l.id}: ${l.text}`).join("\n")}`).join("\n\n")}
</script>`,
    });
    const footage = validateFootage(r.parsed.footage ?? [], chapterScenes, footageCap);
    const secs = sceneSeconds(chapterScenes, all), startAt = {};
    let clock = 0;
    chapterScenes.forEach((s, i) => { startAt[s.id] = clock; clock += secs[i]; });
    const staged3d = validateReconstructions(r.parsed.reconstructions ?? [], chapterScenes, footage, reconCap).map((x) => ({ ...x, at: startAt[x.scene_id] }));
    const reconstructions = assignViews(staged3d, (id, why, kept) => (kept ? console.log : console.warn)(`  3D: ${id} ${kept ? "" : "dropped: "}${why}`), OFFER).map(({ at, ...x }) => x);
    const staged = new Set(reconstructions.map((x) => x.scene_id));
    // "due": the plan still has to be held to the target. A film planned before that step existed never has it, and is left alone.
    save("board.json", { due: true, footage, reconstructions,
      backdrops: validateBackdrops(r.parsed.backdrops ?? [], chapterScenes).filter((b) => !staged.has(b.scene_id)) });
  }
}
const boardPlan = has("board.json") ? load("board.json") : { backdrops: [] };

// ---------------------------------------------------------------- the target mix, and 3D ideas
// The plan is measured, and what the target lacks is looked for once more, over every shot. A film whose pictures were
// planned before this step existed is left as it is, unless it is asked for (--from target).
if (asks && chapterScenes.length && (from <= STAGES.indexOf("target") || boardPlan.due) && !has("target.json")) {
  console.log("Target");
  // As the film stands with your own changes on it. A shot you changed is yours: it is counted, and left alone.
  const withYours = (plan) => applyEdits(plan, all, structuredClone(edits)).scenes, plain0 = assemble(chapterScenes, boardPlan), now = withYours(plain0), before = mixOf(now, all);
  const target = mix ? { ...filmPlaced(mix, before.footage).shares, footage: mix.shares.footage } : null; // film may still take all its room; the others aim for what it leaves
  const asPlanned = Object.fromEntries(plain0.map((s) => [s.id, JSON.stringify(s)])), yours = new Set(now.filter((s) => asPlanned[s.id] !== JSON.stringify(s)).map((s) => s.id));
  const r = await askTarget({ scenes: now, lines: all, facts: writerFacts.facts, outline, target, yours, films: films && spare(films, now), sets: OFFER, unbuilt: mix?.cover.short ?? 0 });
  const secs = sceneSeconds(now, all), startAt = {}; let clock = 0; now.forEach((s, i) => { startAt[s.id] = clock; clock += secs[i]; });
  const facts_ = (ids) => (ids ?? []).filter((id) => factById[id]), why = Object.fromEntries(r.staged.map((x) => [x.scene_id, x.why]));
  let sets = now.filter((s) => s.visual === "scene3d" && s.scene3d).map((s) => ({ scene_id: s.id, scene3d: s.scene3d, at: startAt[s.id] })); const added = [];
  const staged = validateReconstructions(r.staged, now.filter((s) => s.visual !== "scene3d"), boardPlan.footage ?? [], Infinity, true).map((x) => ({ ...x, to: "3d", why: why[x.scene_id] || "3D shows it better." }));
  const film = validateFootage(r.film, now, Infinity, true).map((x) => ({ ...x, to: "footage", why: r.film.find((f) => f.scene_id === x.scene_id).why }));
  const maps = validateMaps(r.maps ?? []).map((x) => ({ ...x, to: "maps" }));
  const photos = r.photos.filter((x) => x.asset_needed.trim() && x.asset_query.trim()).map((x) => ({ ...x, fact_ids: facts_(x.fact_ids), to: "photos" }));
  // Real film first, then whatever the plan lacks most.
  const lack = (l) => (l.length ? target[l[0].to] - before[l[0].to] : 0), offers = target ? [...film, ...[staged, maps, photos].sort((a, b) => lack(b) - lack(a)).flat()] : [];
  const { kept, dropped } = target ? settle(offers, { scenes: now, lines: all, target, yours, fits: (c) => {
    if (c.to !== "3d") return "";
    // Every scene that was there keeps its place; the new one needs a view of its own.
    const at = startAt[c.scene_id], views = Object.keys(OFFER[c.scene3d.set].views), others = (list) => JSON.stringify(list.filter((x) => x.scene_id !== c.scene_id)), was = others(assignViews(sets, undefined, OFFER)); let said = "";
    for (const view of [c.scene3d.view, ...views.filter((v) => v !== c.scene3d.view)]) {
      const next = assignViews([...sets, { scene_id: c.scene_id, scene3d: { ...c.scene3d, view }, at }], (id, w, kept) => { if (!kept && id === c.scene_id) said = w; }, OFFER), mine = next.find((x) => x.scene_id === c.scene_id);
      if (!mine || others(next) !== was) continue;
      sets = [...sets, mine]; added.push({ scene_id: c.scene_id, scene3d: mine.scene3d, fact_ids: c.fact_ids, why: c.why }); return "";
    }
    return said || "no view of that set is left";
  } }) : { kept: [], dropped: [] };
  const plain = ({ to, from: _, ...x }) => x, of = (k) => kept.filter((c) => c.to === k).map(plain);
  const board = { reconstructions: [...(boardPlan.reconstructions ?? []), ...added], footage: [...(boardPlan.footage ?? []), ...of("footage")], photos: of("photos"), maps: of("maps") }, staged3d = new Set(kept.map((c) => c.scene_id));
  board.backdrops = (boardPlan.backdrops ?? []).filter((b) => !staged3d.has(b.scene_id));
  const planned = withYours(assemble(chapterScenes, withTarget(boardPlan, { board }))), after = mixOf(planned, all), byId = Object.fromEntries(planned.map((s) => [s.id, s]));
  const ideas = r.ideas.filter((x) => byId[x.scene_id] && x.title.trim() && x.shows.trim()).map(({ scene_id, fact_ids, ...x }) => ({ scene_id, line_id: byId[scene_id].line_id, starts_at: byId[scene_id].starts_at, ...x, fact_ids: facts_(fact_ids) }));
  const aim = mix ? filmPlaced(mix, after.footage).shares : null, left = aim ? misses(aim, after, r.reasons) : [];
  for (const c of kept) console.log(`  ${c.scene_id}: ${KINDS[c.from].name.toLowerCase()} to ${KINDS[c.to].name.toLowerCase()} (${c.why})`);
  for (const d of dropped) console.log(`  ${d.scene_id} stays as it is: ${d.why}`);
  for (const l of left) console.log(`  still off: ${KINDS[l.kind].name} ${l.now}%, target ${l.target}%. ${l.why || "No reason was given."}`);
  if (ideas.length) console.log(`  3D the story asks for: ${ideas.map((i) => i.title).join("; ")}`);
  save("target.json", { asked: askedOf(mix), target: aim, before, after, changes: kept.map(({ scene_id, to, from: was, why: w }) => ({ scene_id, line_id: byId[scene_id].line_id, starts_at: byId[scene_id].starts_at, from: was, to, why: w })), dropped, left, ideas, board });
}

// A set staged decades from the year in its own stamp would be an anachronism: gas lamps in 1980, a steamer in 1700.
function wrongTime(x) {
  const year = Number(String(x.date ?? "").match(/\b(1[0-9]{3}|20[0-9]{2})\b/)?.[1]), span = yearsFor(x.set, x);
  return year && span && (year < span[0] || year > span[1]) ? `the ${x.set} set looks like ${span.join("-")}, not ${year}` : "";
}

// A reconstruction only on a photo or card scene that is not a footage pick, with the set's own
// options only, a real document scene as its page, and short text; over the cap it is dropped.
function validateReconstructions(list, scenes, footage, cap, any = false) {
  const byId = Object.fromEntries(scenes.map((s) => [s.id, s]));
  const taken = new Set([...footage.map((f) => f.scene_id), ...scenes.filter((s) => s.footage_query).map((s) => s.id)]), out = [];
  for (const x of list) {
    const sc = byId[x.scene_id];
    const why = !sc || !(any || sc.visual === "archive_photo" || CARDS.has(sc.visual)) ? "not a photo or card scene"
      : taken.has(x.scene_id) ? "already a footage pick" : out.some((o) => o.scene_id === x.scene_id) ? "repeated"
      : !SETS[x.set] ? "unknown set" : !OFFER[x.set] ? `the ${x.set} set was not rebuilt from real evidence, or other films have shown all of it` : SETS[x.set].where && !whereSpec(x) ? `a ${x.set} needs its longitude and latitude` : wrongTime(x) ? wrongTime(x) : out.length >= cap ? `over the cap of ${cap}` : "";
    if (why) { console.warn(`  3D: ${x.scene_id} dropped (${why})`); continue; }
    const short = (v, n) => String(v ?? "").trim().slice(0, n);
    const spec = { set: x.set, ...(short(x.date, 40) ? { date: short(x.date, 40) } : {}), ...(short(x.place, 70) ? { place: short(x.place, 70) } : {}) };
    if (x.set === "study") {
      if (x.people) spec.people = true;
      if (x.shot === "page") {
        if (byId[x.paper]?.visual === "document") { spec.shot = "page"; spec.paper = x.paper; }
        else console.warn(`  3D: ${x.scene_id} page shot without a document scene; wide shot instead`);
      }
    }
    const views = OFFER[x.set].views; spec.view = views[x.view] ? x.view : views.wide ? "wide" : Object.keys(views)[0];
    for (const [k, allowed] of Object.entries(SETS[x.set].options ?? {})) spec[k] = allowed.includes(x[k]) ? x[k] : allowed[0];
    if (x.set === "harbour") spec.ships = Math.min(3, Math.max(1, Math.round(x.ships || 1)));
    // Its street plan is fetched like a city shot's, after a yes (tools/maps/city.mjs).
    if (SETS[x.set].where) Object.assign(spec, whereSpec(x));
    if (x.set === "warship") spec.ships = Math.min(3, Math.max(1, Math.round(x.ships || 2)));
    const said = (x.lines ?? []).map((l) => short(l, 40)).filter(Boolean).slice(0, 3);
    if (short(x.figure, 24)) spec.figure = short(x.figure, 24);
    if (spec.figure || said.length) spec.lines = said;
    out.push({ scene_id: x.scene_id, scene3d: spec, fact_ids: (x.fact_ids ?? []).filter((id) => factById[id]) });
  }
  return out;
}

// Film only for photo scenes, only from years film existed (1895 on), with a short query, under the cap. When the archives
// were searched first, only what was found, and no film more often than it has parts to show.
// `any`: a card or page may become film too, when it brings a photo to fall back on (the target step).
function validateFootage(list, scenes, cap, any = false) {
  const byId = Object.fromEntries(scenes.map((s) => [s.id, s])), out = [];
  for (const f of list) {
    if (films) {
      const it = films.find((x) => x.id === f.film), sc = byId[f.scene_id];
      const photo = any && sc && sc.visual !== "archive_photo" && f.asset_needed?.trim() && f.asset_query?.trim() ? { asset_needed: f.asset_needed.trim(), asset_query: f.asset_query.trim() } : null;
      const why = sc?.visual !== "archive_photo" && !photo ? "not a photo scene" : sc.footage_query || out.some((o) => o.scene_id === f.scene_id) ? "it plays film already" : !it ? `there is no film "${f.film ?? ""}"`
        : uses(scenes, it.id) + out.filter((o) => o.film === it.id).length >= it.shots ? `${it.id} is used already` : out.length >= cap ? `over the cap of ${cap}` : "";
      if (why) console.warn(`  footage: ${f.scene_id} dropped (${why})`); else out.push({ scene_id: f.scene_id, film: it.id, query: it.query, years: it.years, ...photo });
      continue;
    }
    const q = String(f.query ?? "").trim(), n = q.split(/\s+/).filter(Boolean).length;
    let years = Array.isArray(f.years) && f.years.length === 2 ? [...f.years].sort((a, b) => a - b) : null;
    const why = byId[f.scene_id]?.visual !== "archive_photo" ? "not a photo scene"
      : out.some((o) => o.scene_id === f.scene_id) ? "repeated" : n < 1 || n > 8 ? "query must be 1 to 8 words"
      : years && years[1] < 1895 ? "before film existed" : out.length >= cap ? `over the cap of ${cap}` : "";
    if (why) { console.warn(`  footage: ${f.scene_id} "${q}" dropped (${why})`); continue; }
    if (years) years = [Math.max(1895, years[0]), years[1]];
    out.push({ scene_id: f.scene_id, query: q, ...(years ? { years } : {}) });
  }
  return out;
}

// A map from the target step: real coordinates, arrows between places that are on it, and never a border or a front.
function validateMaps(list) {
  const on = (p) => Number.isFinite(p.lon) && Number.isFinite(p.lat) && Math.abs(p.lon) <= 180 && Math.abs(p.lat) <= 85;
  return list.flatMap((x) => {
    const places = x.places.filter((p) => p.name.trim() && on(p)), regions = x.regions.filter((p) => p.name.trim() && on(p)), has_ = new Set(places.map((p) => p.name)), [lon, lat] = x.center;
    if (!on({ lon, lat }) || !(x.span > 0 && x.span <= 360) || !(places.length || regions.length)) { console.warn(`  map: ${x.scene_id} dropped (no place on it, or no real coordinates)`); return []; }
    return [{ scene_id: x.scene_id, why: x.why, fact_ids: x.fact_ids.filter((id) => factById[id]), map: { center: [lon, lat], span: x.span, places, arrows: x.arrows.filter((a) => a.from !== a.to && has_.has(a.from) && has_.has(a.to)), label: x.label.trim(), year: x.year, regions, lines: [], fills: [] } }];
  });
}

// A backdrop goes only on a text card that stayed a card, and must be a photo or page scene that exists.
function validateBackdrops(list, scenes) {
  const byId = Object.fromEntries(scenes.map((s) => [s.id, s]));
  const out = [];
  for (const b of list) {
    const card = byId[b.scene_id], pic = byId[b.backdrop];
    const ok = card && CARDS.has(card.visual) && pic && ["archive_photo", "document"].includes(pic.visual)
      && !out.some((o) => o.scene_id === b.scene_id);
    if (!ok) { console.warn(`  backdrop: ${b.scene_id} <- ${b.backdrop} dropped (not a free text card, or not a photo/page scene)`); continue; }
    out.push({ scene_id: b.scene_id, backdrop: b.backdrop });
  }
  return out;
}

// ---------------------------------------------------------------- 12. what is on screen, then the report
// The plan, with the checker's corrections to what is on screen, and your own changes on top (tools/lib/overrides.mjs).
edits = capture(out); // again: you may have changed something while this ran
const screen = () => (has("onscreen.json") ? load("onscreen.json") : { checked: {}, fixes: [] });
const assembled = plainLabels(assemble(chapterScenes, withTarget(boardPlan, has("target.json") ? load("target.json") : null)));
let plan = applyFixes(assembled, screen().fixes), result = applyEdits(plan, all, edits);
// "report" promises to call no model; any other run checks whatever on screen has not been checked as it now stands.
if (asks) {
  const check = () => checkOnScreen({ project: out, scenes: result.scenes, lines: all, facts, chapters: chapters.map(({ id, title }) => ({ id, title })), jobs: JOBS });
  const found = await check();
  // A correction goes into the plan, never over words of yours; what it changed is checked once more.
  const titles = found.filter((f) => f.now && chapters.some((c) => `${c.id}-CARD` === f.at && c.title.trim() === f.was));
  for (const f of titles) { // a chapter's title is in the outline, not in the plan; and in the one a redone "gaps" starts from
    console.log(`  ${f.at}: "${f.was}" corrected to "${f.now}" (${f.issue})`);
    chapters.find((c) => `${c.id}-CARD` === f.at).title = f.now; save("outline.json", outline);
    if (has("outline.base.json")) { const base = load("outline.base.json"), c = base.chapters.find((c) => `${c.id}-CARD` === f.at); if (c) { c.title = f.now; save("outline.base.json", base); } }
  }
  const fixes = found.filter((f) => { const s = plan.find((s) => s.id === f.at); return f.now && s && JSON.stringify(applyFixes([s], [f])[0]) !== JSON.stringify(s); });
  if (fixes.length) {
    for (const f of fixes) console.log(`  ${f.at}: "${f.was}" corrected to "${f.now}" (${f.issue})`);
    save("onscreen.json", { ...screen(), fixes: [...screen().fixes, ...fixes] });
    plan = applyFixes(assembled, screen().fixes); result = applyEdits(plan, all, edits);
  }
  if (titles.length || fixes.length) await check();
}
const scenes = result.scenes;
if (result.placed.length) console.log(`Your changes are back on the new plan: ${result.placed.length}`);
for (const e of result.unplaced) console.warn(`  your change did not fit the new plan: ${describe(e)}: ${e.why}`);
// Any other difference from the scenes.json of before is the new plan; the old one is kept as a copy.
if (has("scenes.json") && JSON.stringify(load("scenes.json").scenes) !== JSON.stringify(scenes)) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-");
  let copy = `scenes.before-${stamp}.json`;
  for (let n = 2; has(copy); n++) copy = `scenes.before-${stamp}-${n}.json`;
  fs.copyFileSync(file("scenes.json"), file(copy), fs.constants.COPYFILE_EXCL); // never over an earlier copy
  console.log(`scenes.json is planned again: the old one is kept as ${copy}`);
  // Everything already downloaded or rendered goes with its shot to its new number. scenes.json follows at once, so that the
  // two never disagree.
  if (has("lines.json")) {
    const was = { scenes: load("scenes.json").scenes, lines: load("lines.json") }, now = { scenes, lines: all };
    const went = followPictures(out, was, now, result), lost = followShorts(out, was, now);
    save("scenes.json", { scenes });
    if (went) {
      console.log(`Pictures moved with their shots: ${went.moved.length} to a new number${went.dropped.length ? `; ${went.dropped.length} left out, their shot is gone or wants another (${went.dropped.join(", ")})` : ""}. The old folder is kept as ${went.kept}`);
      const bare = scenes.filter((s) => ["archive_photo", "document"].includes(s.visual) && !load("assets/assets.json")[s.id]?.images?.length);
      if (bare.length) console.log(`  ${bare.length} shots have no picture yet: node tools/assets/search.mjs --project ${path.relative(process.cwd(), out)}`);
    }
    for (const id of lost) console.warn(`  Short ${id} uses a shot that is no longer in the film: choose another in shorts.json ("gone:...")`);
  }
}

// The plan and your changes to it are saved together, and before the next request: a run that stops there loses none of them.
const held = fs.existsSync(path.join(out, "lines.json")) ? load("lines.json").filter((l) => l.pause_after) : [];   // a pause set by hand stays with its words
save("lines.json", all.map(({ id, chapter, text, fact_ids }) => { const p = held.find((l) => l.text === text)?.pause_after; return { id, chapter, chapter_title: chapters.find((c) => c.id === chapter).title, text, fact_ids, ...(p ? { pause_after: p } : {}) }; }));
save("scenes.json", { scenes });
savePlan(out, plan, all, result, edits);

// ---------------------------------------------------------------- titles, thumbnails, description
// "report" promises to call no model, so a missing package is written only by a run that reaches this stage.
if (asks && runStage("package", "upload.json")) {
  console.log("Package");
  const line = Object.fromEntries(all.map((l) => [l.id, l.text]));
  const pictures = scenes.filter((s) => ["archive_photo", "document", "map", "scene3d"].includes(s.visual))
    .map((s) => ({ id: s.id, kind: s.visual, shows: s.asset_needed || s.scene3d?.set || s.map?.label || s.description, ...(s.visual === "map" && s.map?.places?.length ? { places: s.map.places.map((x) => x.name) } : {}), ...(s.map?.fills?.length ? { filled: s.map.fills.flatMap((f) => f.countries ?? []) } : {}), narration: (line[s.line_id] ?? "").slice(0, 140) }));
  // Your own phrase stands. Else Claude picks one, with what your Google Trends lists say about this story, if they say anything.
  const own = searchOf(out)?.mine ? searchOf(out).phrase : null, asked = own ? [] : searchesFor(path.join(path.dirname(out), IDEAS), [args.topic, args.angle, outline.central_question].filter(Boolean).join(" "));
  const r = await call({
    stage: "package", effort: "medium", schema: UploadPackage,
    system: "You write the packaging for a serious history and geopolitics channel: titles, thumbnails and descriptions that make people curious and then keep the promise. Never clickbait: everything must be true as the script tells it, nothing may be claimed that the script hedges or disputes, and no one is accused of more than the facts show.",
    prompt: `Package this video for YouTube. Its titles and thumbnails will be tested against each other, so make the three pairs genuinely different.

A thumbnail is seen about 200 pixels wide for under a second: one clear picture, at most 3 words (4 if one is a number), and the words add to the title without repeating any of it. Plain, concrete words: "15 DAYS OLD" works, a legal or foreign term such as "IN PERPETUITY" does not. If the title names the oddity, the picture shows who or where.
A goes with the strongest title and is the one you would bet on. If any photo shows the person the film follows clearly, A is that face (layout person). If the story turns on a place, give that face a map as its ground and circle the 1 to 3 places the story is about (pins): the picture then says who and where at once. Only a map of a region works, one that lists those places; not a map of the world. A country in colour comes next; a page of text is the weakest at this size, so use it at most once and never for A. Use only the pictures listed, by id.

Each title is one sentence or question, never "Topic: the rest", and not a plain label of the subject. At least one of the first two turns on a contradiction the script bears out: what did not happen, who was never asked, what should not have been possible.

Main search phrase: ${own ? `the channel has chosen "${own}". Return exactly that.` : `choose the 2 to 4 words that someone who wants this story would type into YouTube's search: the plain, common name of the event, place or person, not its formal or foreign one, and not a whole question.${asked.length ? " <searches> holds real searches. Take one of them if this video truly answers it; never one that only shares a word with it." : ""}`}
The third title is the one for search: it says that phrase word for word within its first ${EARLY} characters, and is still a title people want to click. The first two are there for curiosity, and use the phrase only where it fits by itself. The first two lines of the description say the phrase once, in a natural sentence. Nowhere is it repeated for its own sake.
${asked.length ? `
<searches>
${asked.map((s) => `${s.q} (${saysHow(s)})`).join("\n")}
</searches>
` : ""}
Central question: ${outline.central_question}
Answer: ${outline.one_line_answer}
Working titles: ${outline.title_options.join(" | ")}
Working thumbnail words: ${outline.thumbnail_text_options.join(" | ")}

<pictures>
${JSON.stringify(pictures)}
</pictures>

<script>
${chapters.map((c) => `## ${c.id} ${c.title}\n${all.filter((l) => l.chapter === c.id).map((l) => `${l.id} [${l.fact_ids.join(" ")}]: ${l.text}`).join("\n")}`).join("\n\n")}
</script>`,
  });
  // Only pictures that exist and are of the right kind, and only facts the sheet holds.
  const kind = Object.fromEntries(pictures.map((p) => [p.id, p.kind])), p = r.parsed;
  for (const t of p.thumbnails) {
    const need = { person: ["person", "archive_photo"], document: ["page", "document"] }[t.layout];
    if (need && kind[t[need[0]]] !== need[1]) { console.warn(`  thumbnail ${t.id}: ${t[need[0]] || "no scene"} is not a ${need[1]} scene; plain scene instead`); t.layout = "scene"; }
    if (t.ground && (!kind[t.ground] || kind[t.ground] === "document")) { console.warn(`  thumbnail ${t.id}: background ${t.ground} is not a usable picture; plain ground`); t.ground = ""; }
    const known = t.layout === "person" && kind[t.ground] === "map" ? pictures.find((x) => x.id === t.ground).places ?? [] : [], pins = (t.pins ?? []).filter((n) => known.includes(n)).slice(0, LIMITS.thumbPins);
    if (pins.length < (t.pins ?? []).length) console.warn(`  thumbnail ${t.id}: not circled, for ${t.ground || "its ground"} does not show it: ${t.pins.filter((n) => !pins.includes(n)).join(", ")}`);
    t.pins = pins;
    t.accent = Math.min(Math.max(0, Math.round(t.accent)), t.lines.length - 1);
  }
  for (const x of [...p.titles, ...p.thumbnails]) { const bad = x.fact_ids.filter((id) => !factById[id]); if (bad.length || !x.fact_ids.length) console.warn(`  "${x.text ?? x.lines.join(" ")}" rests on ${bad.length ? `unknown facts ${bad.join(", ")}` : "no fact"}: check it`); }
  p.extra_chapters = chapters.length < 3 ? p.extra_chapters.filter((x) => line[x.line_id]) : [];
  if (own) p.search = { phrase: own, why: "" };
  for (const c of [...checkWords(p), ...checkSearch(p, p.search.phrase)]) console.warn(`  ${c.name}: ${c.detail}`);
  save("upload.json", p);
}
save("narration.txt", all.map((l) => l.text).join("\n\n") + "\n");
save("chapters.json", chapters.map(({ id, title }) => ({ id, title, first_line: all.find((l) => l.chapter === id)?.id })));
save("script.json", { ...outline, chapters: chapters.map((c) => ({ id: c.id, title: c.title, lines: all.filter((l) => l.chapter === c.id) })) });

let md = `# ${outline.title_options[0]}\n\n**Central question:** ${outline.central_question}\n\n**Answer:** ${outline.one_line_answer}\n\n`;
md += `**Title options:** ${outline.title_options.join(" | ")}\n\n**Thumbnail text:** ${outline.thumbnail_text_options.join(" | ")}\n\n`;
const open = [];
for (const c of chapters) {
  md += `## ${c.id} ${c.title}\n\n`;
  for (const l of all.filter((x) => x.chapter === c.id)) {
    md += `**${l.id}** ${l.text}${l.fact_ids.length ? ` <sub>${l.fact_ids.join(" ")}</sub>` : ""}\n`;
    if (l.replaced) { open.push(l.id); md += `> Rewritten by the fact-checker (${l.replaced.verdict}): ${l.replaced.issue}\n> Was: ${l.replaced.was}\n`; }
    if (l.polish_rejected) { open.push(l.id); md += `> Polish corrected with the ${l.polish_rejected.how} (${l.polish_rejected.verdict}): ${l.polish_rejected.issue}\n> Polished version was: ${l.polish_rejected.was}\n`; }
    if (l.later_note) md += `> Later note: ${l.later_note}\n`;
    md += "\n";
  }
}
const firstChecks = chapters.flatMap((c) => load(cdir(c, "check.json")).lines);
// Let through on the evidence quote alone, because the page was cut off or would not open. A line reworded since is in here too.
const unseen = firstChecks.filter((v) => v.verdict === "supported" && !v.verified_at_source && v.issue && all.some((l) => l.id === v.line_id));
const lowConf = facts.facts.filter((f) => f.confidence === "low" && all.some((l) => l.fact_ids.includes(f.id)));
md += `## Before recording\n\n`;
md += open.length ? `- Read these lines, which the fact-checker rewrote: ${[...new Set(open)].join(", ")}\n` : "- Nothing rewritten by the checker.\n";
md += unseen.length ? `- Not confirmed at their source, so open it yourself:\n${unseen.map((v) => `  - ${v.line_id}: ${v.issue}`).join("\n")}\n` : "";
md += lowConf.length ? `- Low-confidence facts in use: ${lowConf.map((f) => `${f.id} (${f.claim})`).join("; ")}\n` : "";
const gapsLeft = has("story.json") ? load("story.json").gaps : [];
md += gapsLeft.length ? `- Still missing from the story, as a first-time viewer hears it:\n${gapsLeft.map((g) => `  - ${saySo(g)}`).join("\n")}\n` : "";
const broken = continuity.plants.filter((p) => p.status !== "lands");
md += broken.length ? `- Setups that do not pay off:\n${broken.map((p) => `  - ${p.what} (${p.status}${p.plant_line ? `, ${p.plant_line}` : ""}${p.payoff_line ? ` → ${p.payoff_line}` : ""}). Fix: ${p.fix}`).join("\n")}\n` : "";
md += continuity.other_issues.length ? `- Other continuity notes:\n${continuity.other_issues.map((x) => `  - ${x}`).join("\n")}\n` : "";
md += facts.open_questions.length ? `- Open research questions: ${facts.open_questions.length} (see facts.json)\n` : "";
md += `\n## Plants and payoffs\n\n${outline.plants.map((p) => `- ${p.plant_chapter} → ${p.payoff_chapter}: ${p.what}`).join("\n")}\n\n`;
md += `## Sources\n\n${facts.sources.filter((x) => usable.has(x.id)).map((x) => `- ${x.id} ${x.title}, ${x.publisher} (${x.kind}): ${x.url}`).join("\n")}\n`;
save("script.md", md);

saveRun();
const count = all.reduce((n, l) => n + words(l.text), 0);
console.log(`
Facts: ${facts.facts.length} from ${facts.sources.length} sources (${facts.facts.filter((f) => f.disputed).length} disputed)
Chapters: ${chapters.length}; ${all.length} lines, ${count} words (~${(count / 140).toFixed(1)} min at 140 wpm)
First fact-check: ${Object.entries(Object.groupBy(firstChecks, (v) => v.verdict)).map(([k, v]) => `${v.length} ${k}`).join(", ")}; ${firstChecks.filter((v) => v.verified_at_source).length} lines verified at source
Rewritten by the checker: ${[...new Set(open)].length}
Scenes: ${scenes.length} (${Object.entries(Object.groupBy(scenes, (s) => s.visual)).map(([k, v]) => `${v.length} ${k}`).join(", ")})
This run: ${fmt(ledger)}
Read: ${file("script.md")}`);
// The mix as planned (film counts once it is found and approved), next to the target.
const plannedMix = fromScenes(counted(scenes), all);
console.log(`\nVisual mix, estimated from the script${mix ? "" : " (no target set: node tools/mix.mjs)"}\n  ${"".padEnd(29)}${"target".padStart(7)}${"plan".padStart(7)}\n${mixTable(mix, plannedMix)}`);
log.step("visual-mix", { data: { target: mix?.shares ?? null, planned: plannedMix.shares } });

log.checks(checkScript(out));
