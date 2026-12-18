#!/usr/bin/env node
// Writes a film's Shorts (projects/<p>/shorts.json) with Claude, from the film's own checked facts and pictures.
//
//   node tools/script-agent/shorts.mjs --project projects/<p> --estimate     the expected cost, and stop
//   node tools/script-agent/shorts.mjs --project projects/<p> [--count 3]    write them (paid); --max-usd 1 stops
//                                                                           before a request that would pass that
//
// Run it once the film is settled: it reads facts.json, lines.json and scenes.json as they are now, hand edits included.
// Two calls: one writes the Shorts; a second, which never saw the reasoning, checks every line against the facts and
// rewrites what they do not carry. It does no research, so a Short can say nothing the film's facts do not.
// An existing shorts.json is kept as shorts.before-<time>.json. Then: node tools/shorts.mjs --project projects/<p> --list
import fs from "node:fs";
import path from "node:path";
import { call, ledger, fmt } from "./lib.mjs";
import { ShortsPlan, ShortsCheck } from "./schemas.mjs";
import { LENGTH, checkShorts, secondsOf, wordsOf } from "../lib/shorts.mjs";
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

let maxUsd = null;
if (argv.includes("--max-usd")) try { maxUsd = parseLimit(opt("--max-usd")); } catch (e) { console.error(e.message); process.exit(1); }
{
  // Reading: the facts, script and pictures twice, at about 4 characters a token; writing: about 1,500 tokens a Short and a call, thinking included twice over.
  const read = (JSON.stringify(sheet).length * 2 + JSON.stringify(pictures).length + lines.reduce((n, l) => n + l.text.length, 0)) / 4, write = count * 1500 * 2 * 2;
  const { costOf } = await import("./price.mjs"), usd = costOf({ input: read, output: write, cacheWrite: 0, cacheRead: 0, searches: 0, fetches: 0 });
  console.log(`${count} Shorts: about $${Math.max(0.1, usd * 0.7).toFixed(2)} to $${Math.max(0.2, usd * 1.6).toFixed(2)} (an estimate, not yet measured)${argv.includes("--estimate") ? "" : `. Spending limit: $${(maxUsd ?? Math.max(0.5, usd * 1.6)).toFixed(2)}`}`);
  if (argv.includes("--estimate")) process.exit(0);
  setLimit(maxUsd ?? Math.max(0.5, usd * 1.6));
}

const log = startRun(project, "script", { tool: "shorts-script" });
const words = `${Math.round(LENGTH.min * 2.45)} to ${Math.round((LENGTH.max - 10) * 2.45)} words`;
console.log(`Writing ${count} Shorts`);
const r = await call({
  stage: "shorts", effort: "high", schema: ShortsPlan,
  system: "You write vertical Shorts for a serious history and geopolitics channel. Each is a complete story in about a minute, told in plain spoken sentences, true in every word. You never use outrage, never tease something you do not deliver, and never claim more than the facts given.",
  prompt: `This film is finished. Write ${count} Shorts from the same research, for YouTube Shorts, Instagram Reels and TikTok.

A Short is not a piece cut out of the film and not a trailer for it. Each tells one different story from start to finish, for someone who has not seen the film and may have the sound off.

Each Short:
- ${words}, in 8 to 12 lines. Short sentences, easy to say aloud. Present it as a story, not a list.
- Line 1 is the hook: at most 14 words in its first sentence, the strangest or sharpest true thing in this story, with the person or country named. No greeting, no question of the "did you know" kind.
- Every name gets a few words saying who they are the first time. Assume no knowledge of the film.
- The end settles what the hook opened, and reads well running back into line 1, because Shorts loop. No "follow for more", no "watch the full video".
- Every line cites the facts it rests on. Use only these facts: no outside knowledge, even if you are sure of it. A quotation is copied exactly from a fact's evidence. What is disputed or rests on one person's word is told as their account.
- The Shorts share as few facts as possible: different people, different turning points.

Pictures: a new one every 3 to 5 seconds, so 12 to 18 for each Short, the first on line 1. Most come from the film, by id: they fill a phone's screen with the same photo, page, map or 3D scene. A page is worth showing when its marked words are being said. Where no picture fits, use a card (data_card for one number, timeline for dates, title_card for a few words) with a photo behind it. The same picture at most twice in a Short. Mix the kinds: not three photos or three cards in a row.

<facts>
${JSON.stringify(sheet)}
</facts>

<pictures>
${JSON.stringify(pictures)}
</pictures>

<film>
${lines.map((l) => `${l.id}: ${l.text}`).join("\n")}
</film>`,
});

// ids the rest of the pipeline counts on, whatever the model called them; "same" keeps the film scene's own kind.
const known = new Set(scenes.map((s) => s.id));
const shorts = r.parsed.shorts.slice(0, count).map((s, i) => {
  const id = `S${i + 1}`, as = Object.fromEntries(s.lines.map((l, k) => [l.id, `${id}-L${k + 1}`]));
  return { id, title: s.title, why: s.why, caption: s.caption, hashtags: s.hashtags, lines: s.lines.map((l) => ({ id: as[l.id], text: l.text.trim(), fact_ids: l.fact_ids })),
    scenes: s.scenes.flatMap((c) => {
      if (!as[c.line_id]) { console.warn(`  ${id}: a picture on ${c.line_id}, which is not a line; left out`); return []; }
      if (c.visual === "same" && !usable.some((u) => u.id === c.from)) { console.warn(`  ${id}: ${c.from || "no picture"} cannot be used; left out`); return []; }
      const photo = c.backdrop && known.has(c.backdrop) && assets[c.backdrop]?.images?.length ? { backdrop: c.backdrop } : {};
      return [{ line_id: as[c.line_id], starts_at: c.starts_at, ...(c.visual === "same" ? { from: c.from } : { visual: c.visual, ...photo }), on_screen_text: c.on_screen_text.slice(0, 3) }];
    }) };
});

console.log("Checking every line against the facts");
const all = shorts.flatMap((s) => s.lines), cited = new Set(all.flatMap((l) => l.fact_ids));
const c = await call({
  stage: "shorts-check", effort: "high", schema: ShortsCheck,
  system: "You are a strict fact-checker. You judge only whether the facts given carry each line as a listener would understand it. You are not asked to be kind.",
  prompt: `Check these lines against the facts they cite. A line fails if it says more than its facts do: a cause or motive they do not state, a certainty they do not have, a date, number or order of events that differs, a quotation that is not word for word in the evidence, or one person's account told as settled. A hook that is only true with a qualification it leaves out also fails.

For a line that fails, rewrite it: same place in the story, same length or shorter, as plain and as sharp as the facts allow. Read each Short through again with your rewrites in it: it must still make sense.

<facts>
${JSON.stringify(sheet.filter((f) => cited.has(f.id)))}
</facts>

${shorts.map((s) => `<short id="${s.id}" title="${s.title}">\n${s.lines.map((l) => `${l.id} [${l.fact_ids.join(" ")}]: ${l.text}`).join("\n")}\n</short>`).join("\n\n")}`,
});
let rewritten = 0;
for (const v of c.parsed.lines) {
  const l = all.find((x) => x.id === v.line_id); if (!l || v.ok) continue;
  if (!v.rewrite.trim()) { console.warn(`  ${v.line_id}: ${v.issue} (no rewrite given: fix it by hand)`); continue; }
  console.log(`  ${v.line_id} rewritten: ${v.issue}\n    was: ${l.text}\n    now: ${v.rewrite}`);
  l.text = v.rewrite.trim(); rewritten++;
}
for (const t of c.parsed.titles ?? []) { const s = shorts.find((x) => x.id === t.short_id); if (s && !t.ok && t.rewrite.trim()) { console.log(`  ${s.id} title: ${t.issue}\n    was: ${s.title}\n    now: ${t.rewrite}`); s.title = t.rewrite.trim(); } }

if (fs.existsSync(P("shorts.json"))) {
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, "-"), copy = `shorts.before-${stamp}.json`;
  fs.copyFileSync(P("shorts.json"), P(copy), fs.constants.COPYFILE_EXCL);
  console.log(`The earlier Shorts are kept as ${copy}`);
}
fs.writeFileSync(P("shorts.json"), JSON.stringify({ shorts }, null, 1));
const problems = checkShorts(shorts, { facts, scenes, lines });
for (const s of shorts) console.log(`${s.id}  ${s.title}: ${wordsOf(s)} words, about ${secondsOf(s).toFixed(0)} s, ${s.scenes.length} pictures`);
for (const p of problems) console.warn(`  ${p.id} ${p.level}: ${p.name}: ${p.detail}`);
log.checks(problems.length ? problems.map((p) => ({ name: `${p.id} ${p.name}`, ok: p.level !== "fail", level: p.level, detail: p.detail })) : [{ name: "Shorts written", ok: true, level: "ok", detail: `${shorts.length}` }]);
console.log(`${rewritten} lines rewritten by the checker. ${fmt(ledger)}\nRead them in ${path.relative(process.cwd(), P("shorts.json"))}, then: node tools/shorts.mjs --project ${opt("--project")} --list`);
