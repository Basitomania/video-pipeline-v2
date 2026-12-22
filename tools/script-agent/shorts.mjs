#!/usr/bin/env node
// Writes a film's Shorts (projects/<p>/shorts.json) with Claude, from the film's own checked facts and pictures.
//
//   node tools/script-agent/shorts.mjs --project projects/<p> --estimate     the expected cost, and stop
//   node tools/script-agent/shorts.mjs --project projects/<p> [--count 3]    write them (paid); --max-usd 1 stops
//                                                                           before a request that would pass that
//
// Run it once the film is settled: it reads facts.json, lines.json and scenes.json as they are now, hand edits included.
// One call writes the Shorts; a second, which never saw the reasoning, checks every line against the facts and rewrites what
// they do not carry. Then a first-time viewer reads each one, an editor closes what was left open from the same facts, and what
// the editor changed is checked again. It does no research, so a Short can say nothing the film's facts do not.
//   node tools/script-agent/shorts.mjs --project projects/<p> --story [--only S1]   only the story check, on the Shorts there are
// The written Shorts are kept in shorts.draft.json until the check is done, so a run that stops there pays only for the check
// next time, as long as the facts, script and pictures are as they were. An existing shorts.json is kept as shorts.before-<time>.json. Then: node tools/shorts.mjs --project projects/<p> --list
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { call, ledger, fmt } from "./lib.mjs";
import { ShortsPlan, ShortsCheck } from "./schemas.mjs";
import { LENGTH, checkShorts, reanchor, secondsOf, wordsOf } from "../lib/shorts.mjs";
import { startRun } from "../lib/runlog.mjs";
import { parseLimit, setLimit } from "../lib/budget.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
if (!opt("--project")) { console.error("usage: shorts.mjs --project projects/<p> [--count 3] [--estimate]"); process.exit(1); }
const project = path.resolve(opt("--project")), P = (f) => path.join(project, f), J = (f) => JSON.parse(fs.readFileSync(P(f), "utf8"));
for (const f of ["facts.json", "lines.json", "scenes.json"]) if (!fs.existsSync(P(f))) { console.error(`No ${f} in ${opt("--project")}: the film's script comes first (tools/script-agent/run.mjs)`); process.exit(1); }
const lines = J("lines.json"), scenes = J("scenes.json").scenes, { facts } = J("facts.json");
const count = Number(opt("--count") ?? Math.min(5, Math.max(3, Math.round(lines.length / 40))));
if (!(count >= 1 && count <= 5)) { console.error("--count takes 1 to 5: a few strong Shorts, not many thin ones"); process.exit(1); }

// The city, board and placeholders are left out: an aerial's stamp, a half-built board or an empty frame says little alone.
const assets = fs.existsSync(P("assets/assets.json")) ? J("assets/assets.json") : {};
const line = Object.fromEntries(lines.map((l) => [l.id, l.text]));
const usable = scenes.filter((s) => ["document", "map", "scene3d", "org_chart", "timeline", "data_card", "quote_card"].includes(s.visual) || (["archive_photo", "archive_footage"].includes(s.visual) && (assets[s.id]?.images?.length || assets[s.id]?.video)));
const pictures = usable.map((s) => ({ id: s.id, kind: s.visual, shows: s.asset_needed || s.map?.label || s.scene3d?.set || s.description, words: s.on_screen_text ?? [], over: (line[s.line_id] ?? "").slice(0, 140) }));
const sheet = facts.map((f) => ({ id: f.id, claim: f.claim, when: f.when, evidence: f.evidence, confidence: f.confidence, disputed: f.disputed, note: f.note }));

const words = `${Math.round(LENGTH.min * 2.45)} to ${Math.round((LENGTH.max - 5) * 2.45)} words`;
// The film's own question is what a Short leaves for the film.
const question = fs.existsSync(P("script.json")) ? J("script.json").central_question ?? "" : "";
const SYSTEM = "You write vertical Shorts for a serious history and geopolitics channel. Each is one small, complete story in well under a minute, told in plain spoken sentences, true in every word. You never use outrage, never tease something you do not deliver, and never claim more than the facts given.", PROMPT = `This film is finished. Write ${count} Shorts from the same research, for YouTube Shorts, Instagram Reels and TikTok.

A Short is not a piece cut out of the film and not a trailer for it. Each tells one different story from start to finish, for someone who has not seen the film and may have the sound off.

Each Short:
- ${words}, in 5 to 7 lines: one scene or one turning point, not the whole affair. Short sentences, easy to say aloud. Present it as a story, not a list.
- Line 1 is the hook: at most 14 words in its first sentence, the strangest or sharpest true thing in this story, with the person or country named. No greeting, no question of the "did you know" kind.
- Every name gets a few words saying who they are the first time. Assume no knowledge of the film.
- The end settles what the hook opened, and reads well running back into line 1, because Shorts loop. No "follow for more", no "watch the full video".
${question ? `- The film answers this: "${question}" A Short may raise it and never answers it, nor walks through the steps to its answer. It settles only the smaller thing its own first line opened.\n` : ""}- Every line cites the facts it rests on. Use only these facts: no outside knowledge, even if you are sure of it. A quotation is copied exactly from a fact's evidence. What is disputed or rests on one person's word is told as their account.
- The Shorts share as few facts as possible: different people, different turning points.

Pictures: a new one every 3 to 5 seconds, so 8 to 12 for each Short, the first on line 1. Most come from the film, by id: they fill a phone's screen with the same photo, page, map or 3D scene. A page is worth showing when its marked words are being said. Where no picture fits, use a card (data_card for one number, timeline for dates, title_card for a few words) with a photo behind it. The same picture at most twice in a Short. Mix the kinds: not three photos or three cards in a row.

<facts>
${JSON.stringify(sheet)}
</facts>

<pictures>
${JSON.stringify(pictures)}
</pictures>

<film>
${lines.map((l) => `${l.id}: ${l.text}`).join("\n")}
</film>`;
// The same question asked again, of the same facts, script and pictures: what was written for it is still good.
const key = crypto.createHash("sha256").update(JSON.stringify([SYSTEM, PROMPT])).digest("hex").slice(0, 16);
const draft = fs.existsSync(P("shorts.draft.json")) ? J("shorts.draft.json") : null, written = draft?.key === key ? ShortsPlan.parse(draft.shorts) : null;
// --story: only the story check, on the Shorts there are now (--only S1,S2 for some of them).
const storyOnly = argv.includes("--story"), only = opt("--only")?.split(",").map((x) => x.trim()).filter(Boolean);
const before = fs.existsSync(P("shorts.json")) ? J("shorts.json").shorts : [], told = before.filter((s) => !only || only.includes(s.id));
if (storyOnly && !told.length) { console.error(before.length ? `No such Short. There are: ${before.map((s) => s.id).join(", ")}` : "No Shorts yet: write them first"); process.exit(1); }

let maxUsd = null;
if (argv.includes("--max-usd")) try { maxUsd = parseLimit(opt("--max-usd")); } catch (e) { console.error(e.message); process.exit(1); }
{
  // Measured (Dec 2026): writing 3 Shorts read 28k tokens and wrote 34k, its thinking included, for $0.81; checking them, 11k and 8k
  // for $0.22. The story check of a Short (a viewer, an editor with the facts, a check of what the editor changed) is not measured yet.
  const keptFor = fs.existsSync(P("shorts.story.json")) ? JSON.parse(fs.readFileSync(P("shorts.story.json"), "utf8")) : {}, fresh = storyOnly ? told.filter((s) => !keptFor[s.id]?.fix || keptFor[s.id].key !== crypto.createHash("sha256").update(JSON.stringify([s.id, s.lines.map((l) => [l.id, l.text, l.fact_ids])])).digest("hex").slice(0, 16)).length : count;
  const n = fresh + (storyOnly ? (told.length - fresh) * 0.35 : 0), story = { input: n * (5000 + JSON.stringify(sheet).length / 4), output: n * 11000 };
  const read = (storyOnly || written ? 0 : PROMPT.length / 4) + (storyOnly ? 0 : 11000) + story.input, write = (storyOnly || written ? 0 : count * 11500) + (storyOnly ? 0 : 8000) + story.output;
  const { costOf } = await import("./price.mjs"), usd = costOf({ input: read, output: write, cacheWrite: 0, cacheRead: 0, searches: 0, fetches: 0 });
  console.log(`${storyOnly ? `The story of ${told.map((s) => s.id).join(", ")}` : `${count} Shorts`}: about $${Math.max(0.1, usd * 0.7).toFixed(2)} to $${Math.max(0.2, usd * 1.6).toFixed(2)}${written && !storyOnly ? " for the checks alone: the Shorts written before for these same facts are kept" : ""} (an estimate)${argv.includes("--estimate") ? "" : `. Spending limit: $${(maxUsd ?? Math.max(0.5, usd * 1.6)).toFixed(2)}`}`);
  if (argv.includes("--estimate")) process.exit(0);
  setLimit(maxUsd ?? Math.max(0.5, usd * 1.6));
}

const log = startRun(project, "script", { tool: "shorts-script" });
const known = new Set(scenes.map((s) => s.id));
let shorts = before;
if (!storyOnly) {
  let plan = written;
  if (plan) console.log(`The ${count} Shorts written before for these same facts are kept: only the checks are left`);
  else {
    console.log(`Writing ${count} Shorts`);
    plan = (await call({ stage: "shorts", effort: "high", schema: ShortsPlan, system: SYSTEM, prompt: PROMPT })).parsed;
    fs.writeFileSync(P("shorts.draft.json"), JSON.stringify({ key, at: new Date().toISOString(), shorts: plan }, null, 1));
  }
  // ids the rest of the pipeline counts on, whatever the model called them; "same" keeps the film scene's own kind.
  shorts = plan.shorts.slice(0, count).map((s, i) => {
    const id = `S${i + 1}`, as = Object.fromEntries(s.lines.map((l, k) => [l.id, `${id}-L${k + 1}`]));
    return { id, title: s.title, why: s.why, caption: s.caption, hashtags: s.hashtags, lines: s.lines.map((l) => ({ id: as[l.id], text: l.text.trim(), fact_ids: l.fact_ids })),
      scenes: s.scenes.flatMap((c) => {
        if (!as[c.line_id]) { console.warn(`  ${id}: a picture on ${c.line_id}, which is not a line; left out`); return []; }
        if (c.visual === "same" && !usable.some((u) => u.id === c.from)) { console.warn(`  ${id}: ${c.from || "no picture"} cannot be used; left out`); return []; }
        const photo = c.backdrop && known.has(c.backdrop) && assets[c.backdrop]?.images?.length ? { backdrop: c.backdrop } : {};
        return [{ line_id: as[c.line_id], starts_at: c.starts_at, ...(c.visual === "same" ? { from: c.from } : { visual: c.visual, ...photo }), on_screen_text: c.on_screen_text.slice(0, 3) }];
      }) };
  });
}

// A line's new words, with the pictures on it moved to where their words are now.
function reword(s, l, text, why) {
  const was = l.text; l.text = text;
  console.log(`  ${l.id} ${why}\n    was: ${was}\n    now: ${text}`);
  for (const c of s.scenes.filter((c) => c.line_id === l.id && c.starts_at)) { const at = reanchor(was, text, c.starts_at); if (at !== c.starts_at) { console.log(`    a picture moves its start from "${c.starts_at}" to "${at || "the start of the line"}"`); c.starts_at = at; } }
}

// Every line against the facts it cites; with `judge`, only those lines, the rest being there to read each Short through.
async function factCheck(stage, list, judge = null) {
  const all = list.flatMap((s) => s.lines), cited = new Set(all.flatMap((l) => l.fact_ids));
  const c = await call({
    stage, effort: "high", schema: ShortsCheck, ...(judge ? { expect: 0.04 + 0.01 * judge.size } : {}),
    system: "You are a strict fact-checker. You judge only whether the facts given carry each line as a listener would understand it. You are not asked to be kind.",
    prompt: `Check these lines against the facts they cite. A line fails if it says more than its facts do: a cause or motive they do not state, a certainty they do not have, a date, number or order of events that differs, a quotation that is not word for word in the evidence, or one person's account told as settled. A hook that is only true with a qualification it leaves out also fails.

For a line that fails, rewrite it: same place in the story, same length or shorter, as plain and as sharp as the facts allow. Read each Short through again with your rewrites in it: it must still make sense.${judge ? `

Judge only these lines, which were just rewritten: ${[...judge].join(", ")}. The others were checked before and are here so you can read each Short through; leave them out of your answer, and leave the titles out.` : ""}

<facts>
${JSON.stringify(sheet.filter((f) => cited.has(f.id)))}
</facts>

${list.map((s) => `<short id="${s.id}" title="${s.title}">\n${s.lines.map((l) => `${l.id} [${l.fact_ids.join(" ")}]: ${l.text}`).join("\n")}\n</short>`).join("\n\n")}`,
  });
  let n = 0;
  for (const v of c.parsed.lines) {
    const s = list.find((x) => x.lines.some((l) => l.id === v.line_id)), l = s?.lines.find((x) => x.id === v.line_id);
    if (!l || v.ok || (judge && !judge.has(l.id))) continue;
    if (!v.rewrite.trim()) { console.warn(`  ${v.line_id}: ${v.issue} (no rewrite given: fix it by hand)`); continue; }
    reword(s, l, v.rewrite.trim(), `rewritten by the checker: ${v.issue}`); n++;
  }
  if (!judge) for (const t of c.parsed.titles ?? []) { const s = list.find((x) => x.id === t.short_id); if (s && !t.ok && t.rewrite.trim()) { console.log(`  ${s.id} title: ${t.issue}\n    was: ${s.title}\n    now: ${t.rewrite}`); s.title = t.rewrite.trim(); } }
  return n;
}

// Does each Short tell a whole story? A first-time viewer, who has only its words, says what is left open; an editor answers it
// from the facts within the same length, line for line; what the editor changed is checked again. The fact check alone passed a
// Short whose ending meant nothing to anyone who had not seen the film (Dec 2026).
// What they said is kept in shorts.story.json by the words they read, so a run that stops before the last check does not pay for
// them again.
const STORY = P("shorts.story.json"), storyKey = (s) => crypto.createHash("sha256").update(JSON.stringify([s.id, s.lines.map((l) => [l.id, l.text, l.fact_ids])])).digest("hex").slice(0, 16);
const keptStory = () => (fs.existsSync(STORY) ? JSON.parse(fs.readFileSync(STORY, "utf8")) : {}), keepStory = (s, k, v) => { const all = keptStory(); all[s.id] = { ...(all[s.id]?.key === k ? all[s.id] : { key: k }), ...v }; fs.writeFileSync(STORY, JSON.stringify(all, null, 1)); };
async function storyOf(s) {
  const { ShortView, ShortFix } = await import("./schemas.mjs"), said = s.lines.map((l) => `${l.id}: ${l.text}`).join("\n"), now = wordsOf(s), k = storyKey(s), kept = keptStory()[s.id]?.key === k ? keptStory()[s.id] : {};
  if (kept.view) console.log(`  ${s.id}: what the viewer and the editor said for these same words is kept`);
  const view = kept.view ?? (await call({
    stage: `shorts-view-${s.id}`, effort: "medium", schema: ShortView,
    system: "You are an ordinary, curious person scrolling Shorts. You know nothing about this subject. You notice when a story leaves you asking something it needed to tell you, and you do not go looking for faults that are not there.",
    prompt: `Below is everything said in a Short, in order. You have only these words. If you understand something only because you already knew it from elsewhere, the Short has not told you.

Say what it is about, then what you are left asking that the story needed to tell you, most important first. A person who arrives without a word on who they are, a choice or a reaction you are not given the reason for, something that is set up and never comes back: these are gaps. Mark each one "need" only if the story does not make sense, or its ending does not land, without the answer. Something you would merely like to know, such as what happened later or an exact amount, is not needed unless the story turns on it. Then say whether the end settles what the first line opened, and whether the last line lands for someone who heard only this.

<short title="${s.title}">
${said}
</short>`,
  })).parsed;
  keepStory(s, k, { view });
  // Only what the story needs is answered: asked again, a viewer always finds something more to wonder about, and an editor given
  // all of it rewrote nine lines of ten a second time (Dec 2026).
  const needed = view.gaps.filter((g) => g.need ?? true), ending = !(view.hook_paid && view.ending_lands);
  s.story = { at: new Date().toISOString(), gaps: view.gaps, hook_paid: view.hook_paid, ending_lands: view.ending_lands, ending: view.ending, closed: [], left: [] };
  console.log(`  ${s.id}: ${needed.length} question${needed.length === 1 ? "" : "s"} the story needs answered${view.gaps.length > needed.length ? `, ${view.gaps.length - needed.length} only of interest` : ""}; the ending ${view.ending_lands ? "lands" : "does not land"}${view.hook_paid ? "" : ", and does not settle the hook"}`);
  for (const g of view.gaps) console.log(`    ${g.line_id}: ${g.question}${g.need ?? true ? "" : " (of interest only; left)"}`);
  if (!needed.length && !ending) return [];
  const fix = kept.fix ?? (await call({
    stage: `shorts-story-${s.id}`, effort: "high", schema: ShortFix,
    system: "You are the story editor for a history channel's Shorts. You make a Short whole without making it longer, and every word stays true to the facts given.",
    prompt: `A first-time viewer heard this Short and was left with the questions below. Rewrite its lines so that the ones that matter most are answered and the ending lands for someone who heard only this Short.

- Answer a question only with the facts below, and cite every fact a line rests on. Where no fact answers it, leave it, and say so.
- Keep every line, in the same order and with the same id. Change only a line that answers one of the questions below, and say which in "for"; or a line that gives up words to make room for such an answer, with "for" ROOM. Every other line stays exactly as it is, word for word, even where you would put it differently.
- The whole Short stays within ${words}; it is ${now} now. It is spoken: short sentences, easy to say aloud.
${question ? `- The film itself answers "${question}" If a question below is that one, leave it, and list it under left.\n` : ""}- Line 1 stays the hook. The last line settles what line 1 opened and reads well running back into it, because Shorts loop.
- A quotation is copied exactly from a fact's evidence. What is disputed or rests on one person's word is told as their account.
- Give back every line, changed or not.

<questions>
${needed.map((g, i) => `Q${i + 1} (${g.line_id}): ${g.question} (${g.why})`).join("\n")}${ending ? `\nEND: ${view.ending}${view.hook_paid ? "" : " It does not settle what line 1 opened."}` : ""}
</questions>

<short title="${s.title}">
${s.lines.map((l) => `${l.id} [${l.fact_ids.join(" ")}]: ${l.text}`).join("\n")}
</short>

<facts>
${JSON.stringify(sheet)}
</facts>`,
  })).parsed;
  keepStory(s, k, { fix });
  if (fix.lines.map((l) => l.id).join() !== s.lines.map((l) => l.id).join()) { console.warn(`  ${s.id}: the editor did not keep the lines as they were (${fix.lines.map((l) => l.id).join(", ")}); nothing changed`); return []; }
  // A change has to say what it is for: a question asked, the ending, or room for one of those. Any other is put back.
  const ids = new Set(sheet.map((f) => f.id)), asked = new Set([...needed.map((_, i) => `Q${i + 1}`), ...(ending ? ["END"] : [])]), changed = [], count = (t) => t.split(/\s+/).filter(Boolean).length;
  const tag = (n) => String(n.for ?? "").trim().toUpperCase(), answers = fix.lines.filter((n, i) => n.text.trim() !== s.lines[i].text && asked.has(tag(n))).length;
  fix.lines.forEach((n, i) => {
    const l = s.lines[i], text = n.text.trim(), cites = n.fact_ids.filter((f) => ids.has(f)), why = tag(n);
    if (text === l.text) return;
    if (!asked.has(why) && !(why === "ROOM" && answers && count(text) < count(l.text))) { console.log(`  ${l.id}: changed for no question asked${why ? ` (${why})` : ""}; kept as it was`); return; }
    if (!cites.length) { console.warn(`  ${l.id}: the editor's words cite no fact on the sheet; kept as it was`); return; }
    l.fact_ids = cites; reword(s, l, text, why === "ROOM" ? "shortened to make room" : `rewritten for the story (${why})`); changed.push(l.id);
  });
  s.story.closed = fix.closed; s.story.left = fix.left;
  for (const x of fix.left) console.log(`    still open: ${x.question} (${x.why})`);
  return changed;
}

let rewritten = 0;
if (!storyOnly) { console.log("Checking every line against the facts"); rewritten += await factCheck("shorts-check", shorts); }
const reading = storyOnly ? told : shorts;
console.log("A first-time viewer reads each one");
const changed = new Set((await Promise.all(reading.map(storyOf))).flat());
if (changed.size) { console.log("Checking the rewritten lines against the facts"); rewritten += await factCheck("shorts-story-check", reading.filter((s) => s.lines.some((l) => changed.has(l.id))), changed); }

if (fs.existsSync(P("shorts.json"))) {
  const stamp = new Date().toISOString().slice(0, 23).replace(/[:T.]/g, "-"), copy = `shorts.before-${stamp}.json`;
  fs.copyFileSync(P("shorts.json"), P(copy), fs.constants.COPYFILE_EXCL);
  console.log(`The earlier Shorts are kept as ${copy}`);
}
fs.writeFileSync(P("shorts.json"), JSON.stringify({ shorts }, null, 1)); fs.rmSync(P("shorts.draft.json"), { force: true }); fs.rmSync(STORY, { force: true });
const problems = checkShorts(shorts, { facts, scenes, lines });
for (const s of shorts) console.log(`${s.id}  ${s.title}: ${wordsOf(s)} words, about ${secondsOf(s).toFixed(0)} s, ${s.scenes.length} pictures`);
for (const p of problems) console.warn(`  ${p.id} ${p.level}: ${p.name}: ${p.detail}`);
log.checks(problems.length ? problems.map((p) => ({ name: `${p.id} ${p.name}`, ok: p.level !== "fail", level: p.level, detail: p.detail })) : [{ name: storyOnly ? "Story checked" : "Shorts written", ok: true, level: "ok", detail: `${(storyOnly ? told : shorts).length}` }]);
console.log(`${changed.size} line${changed.size === 1 ? "" : "s"} rewritten for the story, ${rewritten} by the checker. ${fmt(ledger)}${changed.size || rewritten ? "\nRecord the changed lines again before rendering: their words are new." : ""}\nRead them in ${path.relative(process.cwd(), P("shorts.json"))}, then: node tools/shorts.mjs --project ${opt("--project")} --list`);
