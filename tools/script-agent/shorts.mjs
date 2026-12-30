#!/usr/bin/env node
// Writes a film's Shorts (projects/<p>/shorts.json) with Claude, from the film's own checked facts and pictures.
//
//   node tools/script-agent/shorts.mjs --project projects/<p> --estimate     the expected cost, and stop
//   node tools/script-agent/shorts.mjs --project projects/<p> [--count 6] [--method why]    write them (paid);
//                                                          --max-usd 1 stops before a request that would pass that
//
// --method: how they are written, by name (tools/lib/shorts-methods.mjs): "why", the usual one, or "loop", the one before it.
//
//   --id S4 --about "what it tells" [--on "March 3, 2027"]   write that one Short and leave the others as they are; --on is the day
//                                                          it goes out, the only one on which it may say "today"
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
import { PROMPTS } from "./shorts-prompts.mjs";
import { DEFAULT_METHOD, METHODS, countFor, methodOf, signOff, unsigned } from "../lib/shorts-methods.mjs";
import { checkShorts, reanchor, secondsOf, wordsOf } from "../lib/shorts.mjs";
import { coverFrom, thumbProblems } from "../lib/short-thumb.mjs";
import { startRun } from "../lib/runlog.mjs";
import { parseLimit, setLimit } from "../lib/budget.mjs";

const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; };
if (!opt("--project")) { console.error(`usage: shorts.mjs --project projects/<p> [--count 6] [--method ${Object.keys(METHODS).join("|")}] [--estimate]`); process.exit(1); }
const project = path.resolve(opt("--project")), P = (f) => path.join(project, f), J = (f) => JSON.parse(fs.readFileSync(P(f), "utf8"));
for (const f of ["facts.json", "lines.json", "scenes.json"]) if (!fs.existsSync(P(f))) { console.error(`No ${f} in ${opt("--project")}: the film's script comes first (tools/script-agent/run.mjs)`); process.exit(1); }
// One Short on a subject of your own, put beside the others: they may be on YouTube already.
const one = opt("--id"), about = opt("--about")?.trim(), day = opt("--on")?.trim();
if (one !== undefined || about !== undefined || day !== undefined) {
  const wrong = !/^S[1-9]\d*$/.test(one ?? "") ? "--id takes the name of one Short, such as S4" : !about || about.startsWith("--") ? `Say what ${one} tells: --about "..."` : argv.includes("--story") || argv.includes("--count") ? "--id writes one Short: leave out --count and --story" : day !== undefined && (!day || day.startsWith("--")) ? '--on takes the day it goes out, such as "March 3, 2027"' : "";
  if (wrong) { console.error(wrong); process.exit(1); }
}
const lines = J("lines.json"), scenes = J("scenes.json").scenes, { facts } = J("facts.json");
const method = opt("--method") ?? DEFAULT_METHOD, way = METHODS[method];
let count, least; try { ({ count, least } = countFor(method, one ? 1 : opt("--count"), lines.length)); } catch (e) { console.error(e.message); process.exit(1); }

// The city, board and placeholders are left out: an aerial's stamp, a half-built board or an empty frame says little alone.
const assets = fs.existsSync(P("assets/assets.json")) ? J("assets/assets.json") : {};
const line = Object.fromEntries(lines.map((l) => [l.id, l.text]));
const usable = scenes.filter((s) => ["document", "map", "scene3d", "org_chart", "timeline", "data_card", "quote_card"].includes(s.visual) || (["archive_photo", "archive_footage"].includes(s.visual) && (assets[s.id]?.images?.length || assets[s.id]?.video)));
const pictures = usable.map((s) => ({ id: s.id, kind: s.visual, shows: s.asset_needed || s.map?.label || s.scene3d?.set || s.description, words: s.on_screen_text ?? [], ...(s.visual === "map" && s.map?.places?.length ? { places: s.map.places.map((p) => p.name) } : {}), over: (line[s.line_id] ?? "").slice(0, 140) }));
// Pictures kept for this Short by name ("S4-harbour" in assets.json), which no film shot has.
const own = one ? Object.keys(assets).filter((k) => k.startsWith(`${one}-`) && (assets[k].video || assets[k].images?.length)) : [];
for (const id of own) pictures.push({ id, kind: assets[id].video ? "archive_footage" : "archive_photo", shows: assets[id].credit ?? "", words: [], over: `kept for this Short: use it, once${assets[id].label ? `, it already carries these words: ${assets[id].label}` : ""}` });
const sheet = facts.map((f) => ({ id: f.id, claim: f.claim, when: f.when, evidence: f.evidence, confidence: f.confidence, disputed: f.disputed, note: f.note }));

const words = `${Math.round(way.length.min * 2.45)} to ${Math.round((way.length.max - way.over) * 2.45)} words`;
// The film's own question is what a Short leaves for the film.
const question = fs.existsSync(P("script.json")) ? J("script.json").central_question ?? "" : "";
const others = one && fs.existsSync(P("shorts.json")) ? J("shorts.json").shorts.filter((s) => s.id !== one) : [];
const subject = one ? `\n\n<subject>\nThis one Short tells the following. The story is chosen; everything said above about how to tell it still holds.\n${about}${day ? `\nIt goes out on ${day}, and only then: in this Short you may say "today" for that day, and for no other.` : ""}${others.length ? `\nThese Shorts are out already. Tell none of their stories again:\n${others.map((s) => `- ${s.title}`).join("\n")}` : ""}\n</subject>` : "";
const SYSTEM = PROMPTS[method].system, PROMPT = PROMPTS[method].prompt({ count, least, words, question, sheet, pictures, lines }) + subject;
// The same question asked again, of the same facts, script and pictures: what was written for it is still good.
const key = crypto.createHash("sha256").update(JSON.stringify([SYSTEM, PROMPT, "with a thumbnail, its person and circles"])).digest("hex").slice(0, 16);
const draft = fs.existsSync(P("shorts.draft.json")) ? J("shorts.draft.json") : null, written = draft?.key === key ? ShortsPlan.parse(draft.shorts) : null;
// --story: only the story check, on the Shorts there are now (--only S1,S2 for some of them).
const storyOnly = argv.includes("--story"), only = opt("--only")?.split(",").map((x) => x.trim()).filter(Boolean);
const before = fs.existsSync(P("shorts.json")) ? J("shorts.json").shorts : [], told = before.filter((s) => !only || only.includes(s.id)).map(unsigned);
if (storyOnly && !told.length) { console.error(before.length ? `No such Short. There are: ${before.map((s) => s.id).join(", ")}` : "No Shorts yet: write them first"); process.exit(1); }

let maxUsd = null;
if (argv.includes("--max-usd")) try { maxUsd = parseLimit(opt("--max-usd")); } catch (e) { console.error(e.message); process.exit(1); }
{
  // Measured (Dec 2026): writing 3 Shorts read 28k tokens and wrote 34k, its thinking included, for $0.81; checking them, 11k and 8k
  // for $0.22. The story check of a Short (a viewer, an editor with the facts, a check of what the editor changed) is not measured yet.
  const keptFor = fs.existsSync(P("shorts.story.json")) ? JSON.parse(fs.readFileSync(P("shorts.story.json"), "utf8")) : {}, fresh = storyOnly ? told.filter((s) => !keptFor[s.id]?.fix || keptFor[s.id].key !== crypto.createHash("sha256").update(JSON.stringify([s.id, s.lines.map((l) => [l.id, l.text, l.fact_ids])])).digest("hex").slice(0, 16)).length : count;
  const n = fresh + (storyOnly ? (told.length - fresh) * 0.35 : 0), story = { input: n * (5000 + JSON.stringify(sheet).length / 4), output: n * 11000 * (storyOnly ? 1 : way.work) };
  const read = (storyOnly || written ? 0 : PROMPT.length / 4) + (storyOnly ? 0 : 11000 * way.work * count / 3) + story.input, write = (storyOnly || written ? 0 : count * 11500 * way.work) + (storyOnly ? 0 : 8000 * way.work * count / 3) + story.output;
  const { costOf } = await import("./price.mjs"), usd = costOf({ input: read, output: write, cacheWrite: 0, cacheRead: 0, searches: 0, fetches: 0 });
  console.log(`${storyOnly ? `The story of ${told.map((s) => s.id).join(", ")}` : `${least < count ? `${least} or ${count}` : count} Shorts (${way.name.toLowerCase()}, ${way.length.min} to ${way.length.max} s)`}: about $${Math.max(0.1, usd * 0.7).toFixed(2)} to $${Math.max(0.2, usd * 1.6).toFixed(2)}${written && !storyOnly ? " for the checks alone: the Shorts written before for these same facts are kept" : ""} (an estimate)${argv.includes("--estimate") ? "" : `. Spending limit: $${(maxUsd ?? Math.max(0.5, usd * 1.6)).toFixed(2)}`}`);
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
    const id = one ?? `S${i + 1}`, as = Object.fromEntries(s.lines.map((l, k) => [l.id, `${id}-L${k + 1}`]));
    return { id, ...(method === "loop" ? {} : { method }), title: s.title, why: s.why, caption: s.caption, hashtags: s.hashtags, lines: s.lines.map((l) => ({ id: as[l.id], text: l.text.trim(), fact_ids: l.fact_ids })),
      scenes: s.scenes.flatMap((c) => {
        if (!as[c.line_id]) { console.warn(`  ${id}: a picture on ${c.line_id}, which is not a line; left out`); return []; }
        if (own.includes(c.from)) return [{ line_id: as[c.line_id], starts_at: c.starts_at, visual: "archive_photo", picture: c.from, on_screen_text: assets[c.from].label ? [] : c.on_screen_text.slice(0, 1) }];
        if (c.visual === "same" && !usable.some((u) => u.id === c.from)) { console.warn(`  ${id}: ${c.from || "no picture"} cannot be used; left out`); return []; }
        const photo = c.backdrop && known.has(c.backdrop) && assets[c.backdrop]?.images?.length ? { backdrop: c.backdrop } : {};
        return [{ line_id: as[c.line_id], starts_at: c.starts_at, ...(c.visual === "same" ? { from: c.from } : { visual: c.visual, ...photo }), on_screen_text: c.on_screen_text.slice(0, 3) }];
      }) };
  });
  shorts.forEach((s, i) => {
    const t = coverFrom(s, plan.shorts[i].thumbnail, (id) => scenes.find((x) => x.id === id)?.visual, (id) => scenes.find((x) => x.id === id)?.map?.places?.map((p) => p.name)); if (!t) { console.warn(`  ${s.id}: no picture or no words for a thumbnail`); return; }
    s.thumbnail = t; for (const w of thumbProblems(s)) console.warn(`  ${s.id}: its thumbnail: ${w}`);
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

Judge only these lines, which were just rewritten: ${[...judge].join(", ")}. The others were checked before and are here so you can read each Short through; leave them out of your answer, and leave the titles and thumbnails out.` : ""}

<facts>
${JSON.stringify(sheet.filter((f) => cited.has(f.id)))}
</facts>

${list.map((s) => `<short id="${s.id}" title="${s.title}"${s.thumbnail ? ` thumbnail="${s.thumbnail.lines.join(" / ")}"` : ""}>\n${s.lines.map((l) => `${l.id} [${l.fact_ids.join(" ")}]: ${l.text}`).join("\n")}\n</short>`).join("\n\n")}`,
  });
  let n = 0;
  for (const v of c.parsed.lines) {
    const s = list.find((x) => x.lines.some((l) => l.id === v.line_id)), l = s?.lines.find((x) => x.id === v.line_id);
    if (!l || v.ok || (judge && !judge.has(l.id))) continue;
    if (!v.rewrite.trim()) { console.warn(`  ${v.line_id}: ${v.issue} (no rewrite given: fix it by hand)`); continue; }
    reword(s, l, v.rewrite.trim(), `rewritten by the checker: ${v.issue}`); n++;
  }
  if (!judge) for (const t of c.parsed.titles ?? []) { const s = list.find((x) => x.id === t.short_id); if (s && !t.ok && t.rewrite.trim()) { console.log(`  ${s.id} title: ${t.issue}\n    was: ${s.title}\n    now: ${t.rewrite}`); s.title = t.rewrite.trim(); } }
  // Words on a thumbnail that say too much are taken off: there is no line around them to put them right.
  if (!judge) for (const t of c.parsed.thumbnails ?? []) { const s = list.find((x) => x.id === t.short_id); if (s?.thumbnail && !t.ok) { console.warn(`  ${s.id}: its thumbnail said "${s.thumbnail.lines.join(" ")}", and ${t.issue}. Taken off: write other words on the Shorts page`); delete s.thumbnail; } }
  return n;
}

// Does each Short tell a whole story? A first-time viewer, who has only its words, says what is left open; an editor answers it
// from the facts within the same length, line for line; what the editor changed is checked again. The fact check alone passed a
// Short whose ending meant nothing to anyone who had not seen the film (Dec 2026).
// What they said is kept in shorts.story.json by the words they read, so a run that stops before the last check does not pay for
// them again.
const STORY = P("shorts.story.json"), storyKey = (s) => crypto.createHash("sha256").update(JSON.stringify([s.id, s.lines.map((l) => [l.id, l.text, l.fact_ids])])).digest("hex").slice(0, 16);
const keptStory = () => (fs.existsSync(STORY) ? JSON.parse(fs.readFileSync(STORY, "utf8")) : {}), keepStory = (s, k, v) => { const all = keptStory(); all[s.id] = { ...(all[s.id]?.key === k ? all[s.id] : { key: k }), ...v }; fs.writeFileSync(STORY, JSON.stringify(all, null, 1)); };
const nameOf = (s) => Object.keys(METHODS).find((k) => METHODS[k] === methodOf(s)), endingFor = (s) => PROMPTS[nameOf(s)].ending, wordsFor = (s) => { const w = methodOf(s); return `${Math.round(w.length.min * 2.45)} to ${Math.round((w.length.max - w.over) * 2.45)} words`; };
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
- The whole Short stays within ${wordsFor(s)}; it is ${now} now. It is spoken: short sentences, easy to say aloud.
${question ? `- The film itself answers "${question}" If a question below is that one, leave it, and list it under left.\n` : ""}- ${endingFor(s)}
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

for (const s of shorts) signOff(s);
if (one) { const all = fs.existsSync(P("shorts.json")) ? J("shorts.json").shorts : [], at = all.findIndex((s) => s.id === one); if (at < 0) all.push(shorts[0]); else all[at] = shorts[0]; shorts = all; }
if (fs.existsSync(P("shorts.json"))) {
  const stamp = new Date().toISOString().slice(0, 23).replace(/[:T.]/g, "-"), copy = `shorts.before-${stamp}.json`;
  fs.copyFileSync(P("shorts.json"), P(copy), fs.constants.COPYFILE_EXCL);
  console.log(`The earlier Shorts are kept as ${copy}`);
}
fs.writeFileSync(P("shorts.json"), JSON.stringify({ shorts }, null, 1)); fs.rmSync(P("shorts.draft.json"), { force: true }); fs.rmSync(STORY, { force: true });
const problems = checkShorts(shorts, { facts, scenes, lines, assets });
for (const s of shorts) console.log(`${s.id}  ${s.title}: ${wordsOf(s)} words, about ${secondsOf(s).toFixed(0)} s, ${s.scenes.length} pictures`);
for (const p of problems) console.warn(`  ${p.id} ${p.level}: ${p.name}: ${p.detail}`);
log.checks(problems.length ? problems.map((p) => ({ name: `${p.id} ${p.name}`, ok: p.level !== "fail", level: p.level, detail: p.detail })) : [{ name: storyOnly ? "Story checked" : "Shorts written", ok: true, level: "ok", detail: `${(storyOnly ? told : shorts).length}` }]);
console.log(`${changed.size} line${changed.size === 1 ? "" : "s"} rewritten for the story, ${rewritten} by the checker. ${fmt(ledger)}${changed.size || rewritten ? "\nRecord the changed lines again before rendering: their words are new." : ""}\nRead them in ${path.relative(process.cwd(), P("shorts.json"))}, then: node tools/shorts.mjs --project ${opt("--project")} --list`);
