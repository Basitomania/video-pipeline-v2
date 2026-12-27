// What the script agent did for a film, step by step, and how each line came to say what it says. It only reads what the agent
// saved on its way (tools/script-agent/run.mjs): nothing is asked of a model, and nothing is written. Used by the Studio.
//
// A line changed by hand is changed in the agent's own files as well (tools/lib/edit.mjs), so that a rebuild keeps it. Here
// edits.jsonl tells the two apart: the agent is shown with the words that were its own.
import fs from "node:fs";
import path from "node:path";
import { loadRight } from "./onscreen.mjs";
import { saySo } from "./story.mjs";
import { givenFor, holds, loadChecks, verdictOf } from "./checked.mjs";
import { KINDS, withoutBoard } from "./mix.mjs";
const kindName = (k) => KINDS[k]?.name ?? "Pinboard (no longer used)";
import { quotesOf } from "./pages.mjs";
import { filmWait } from "./archive-film.mjs";
import { ideasOf, mixOf } from "./target.mjs";
import { searchOf } from "./search.mjs";

const BAD = new Set(["overstated", "unsupported", "wrong"]);
const count = (text) => text.split(/\s+/).filter(Boolean).length, many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;
const by = (list, key) => Object.fromEntries((list ?? []).map((x) => [x[key], x]));

// What the last read of the whole script found, as it is listed on Corrections (tools/status.mjs).
export const continuityNotes = (c) => [
  ...(c?.plants ?? []).filter((p) => p.status !== "lands").map((p) => ({ level: "warn", text: `Continuity (${p.status}): ${p.what}${p.fix ? ` · fix: ${p.fix}` : ""}` })),
  ...(c?.other_issues ?? []).map((x) => ({ level: "info", text: `Continuity note: ${typeof x === "string" ? x : JSON.stringify(x)}` }))];

// ---------------------------------------------------------------- the steps
const STEPS = [
  ["research", "Find out", "Research", "Searches the web, opens the most important sources and writes down what they say. Primary documents first; blogs and opinion pieces may not be used."],
  ["facts", "Find out", "Facts", "Turns the research into a numbered list. Every fact has a quote from its source, how sure it is, and whether anyone disputes it. The script may say nothing that is not on this list."],
  ["outline", "Decide", "Outline", "Chooses the question the film answers, the chapters, and what each one has to tell. This shapes everything after it."],
  ["gaps", "Decide", "Fill the holes", "Looks up what the outline needs and the facts do not hold yet."],
  ["draft", "Write", "First draft", "Writes each chapter from the facts, in the voice of the style guide. Every line names the facts it rests on."],
  ["check", "Write", "Fact-check", "Another pass, told to be independent of the writer, compares every line with its source. What is not backed is rewritten, and what was rewritten is checked again."],
  ["polish", "Write", "Polish", "Rewrites for the ear. Style edits tend to drop a careful word, so every changed line is fact-checked once more; one that fails loses the polish."],
  ["story", "Write", "Viewer check", "Somebody who has seen neither the outline nor the facts reads the script and says what they are still asking. Gaps that weaken the answer are looked up, written in and checked."],
  ["film", "Show", "Real film", "Looks in the archives for real film of the story before any shot is planned. A film counts as the event itself only if it was made then and its catalogue says so. Any other is period film, and the year is put on screen. Nothing is downloaded until you approve it."],
  ["scenes", "Show", "Shot plan", "Plans a picture for every sentence: photos, pages, maps, cards, and the film that was found. A chapter with far too much of one kind is planned once more, and the plan nearer to your target is kept."],
  ["continuity", "Show", "Read it through", "Reads the finished script as a whole: do the setups pay off, does anything repeat or contradict?"],
  ["board", "Show", "Special shots", "Turns some shots into 3D scenes and archive film, and puts pictures behind the cards."],
  ["target", "Show", "Screen time and 3D", "Measures the plan against your target for screen time, changes shots where the story allows it, and says why when it still misses. Then it names the moments the story would want in 3D, whether or not a set for them exists."],
  ["onscreen", "Show", "On-screen check", "Compares the words, dates and labels on every shot with the facts, and corrects its own."],
  ["package", "Show", "Titles and description", "Writes the titles, thumbnails and description, and may promise only what the script says."],
];

export function agentOf(project, { dealt = () => false } = {}) {
  const P = (...a) => path.join(project, ...a), has = (...a) => fs.existsSync(P(...a)), J = (...a) => { try { return JSON.parse(fs.readFileSync(P(...a), "utf8")); } catch { return null; } };
  if (!has("research.md") && !has("facts.json")) return null;
  const facts = J("facts.json") ?? { facts: [], sources: [], open_questions: [] }, base = J("facts.base.json"), outline = J("outline.json") ?? J("outline.base.json"), chapters = outline?.chapters ?? [], now = J("lines.json") ?? [];
  const part = Object.fromEntries(chapters.map((c) => [c.id, Object.fromEntries(["gaps", "draft", "check", "revised", "recheck", "polished", "polish-check", "story", "story-check", "scenes"].map((f) => [f, J("chapters", c.id, `${f}.json`)]))]));
  const edits = has("edits.jsonl") ? fs.readFileSync(P("edits.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.kind === "line") : [];

  // ---------------------------------------------------------------- every line, from its first draft to the film
  const lines = [], cut = [], later = loadChecks(project).lines;
  const home = (c) => { const p = part[c.id], map = (f, check) => { const m = by(p[f]?.lines, "id"); for (const v of p[check]?.lines ?? []) { const g = givenFor(v); if (g && m[v.line_id]) m[v.line_id] = { ...m[v.line_id], ...g, given: true }; } return m; }, verdicts = (f) => by((p[f]?.lines ?? []).map((v) => ({ ...verdictOf(v), line_id: v.line_id })).filter((v) => v.verdict), "line_id"); return { draft: map("draft"), check: verdicts("check"), revised: map("revised"), recheck: verdicts("recheck"), polished: map("polished", "polish-check"), polishCheck: verdicts("polish-check"), story: p.story && p["story-check"] ? map("story", "story-check") : null, storyCheck: verdicts("story-check") }; };
  for (const c of chapters) {
    const h = home(c), here = now.filter((l) => (l.chapter ?? l.id.split("-")[0]) === c.id), final = by(here, "id");
    const ids = [...new Set([...here.map((l) => l.id), ...["draft", "revised", "polished"].flatMap((k) => Object.keys(h[k])), ...Object.keys(h.story ?? {})])];
    for (const id of ids) {
      const mine = edits.filter((e) => e.id === id), own = (text) => mine.reduceRight((t, e) => (e.after.text === t ? e.before.text : t), text), events = [];
      let text = null, gone = null; // the words as they stand after each step; the step that dropped the line
      const say = (step, title, next, more = {}) => { text = next; gone = null; events.push({ step, kind: "text", title, text: next, ...more }); };
      const judge = (step, v, reset) => { if (!v || (reset && v.verdict === "supported" && !v.issue)) return; events.push(BAD.has(v.verdict) ? { step, kind: "stopped", verdict: v.verdict, why: v.issue } : { step, kind: "passed", verdict: v.verdict, why: v.issue || "", source: !!v.verified_at_source }); };
      const drop = (step) => { if (text !== null && !gone) { gone = step; text = null; } };

      if (h.draft[id]) say("draft", "First draft", h.draft[id].text);
      judge("check", h.check[id]);
      if (Object.keys(h.revised).length) {
        const r = h.revised[id], v = h.recheck[id];
        if (!r) drop("check"); else if (r.text !== text) say("check", text === null ? "Added while fixing the chapter" : "Rewritten", r.text);
        if (r) judge("check", v); if (r && BAD.has(v?.verdict) && v.fix) say("check", "The checker's own words were used", v.fix);
      }
      if (Object.keys(h.polished).length) {
        const raw = h.polished[id], v = h.polishCheck[id], before = text, o = raw && (raw.given ? raw.text : own(raw.text));
        if (!raw) drop("polish"); else if (o !== text) say("polish", text === null ? "Added in the polish" : "Polished", o);
        // Before Dec 2026 a change by hand was put down as "supported": that says nothing about the agent's own words.
        if (raw) judge("polish", v, o !== raw.text);
        if (raw && BAD.has(v?.verdict)) { if (v.fix) say("polish", "The checker's own words were used", v.fix); else if (before !== null) say("polish", "Back to the wording before", before); else drop("polish"); }
      }
      if (h.story) {
        const raw = h.story[id], v = h.storyCheck[id], before = text, o = raw && (raw.given ? raw.text : own(raw.text));
        if (!raw) drop("story"); else if (o !== text) { say("story", text === null ? "Added for the viewer" : "Changed for the viewer", o); judge("story", v, o !== raw.text); if (BAD.has(v?.verdict)) { if (v.fix) say("story", "The checker's own words were used", v.fix); else if (before !== null) say("story", "Back to the wording before", before); else drop("story"); } }
      }
      const l = final[id];
      if (!l) { if (events.length) cut.push({ id, chapter: c.id, text: events.findLast((e) => e.kind === "text")?.text ?? "", step: gone ?? "you" }); continue; }
      if (l.text !== text) say("you", text === null ? "Written by hand" : "Changed by hand", l.text, { at: mine.at(-1)?.t ?? null });
      if (holds(later[id], l, facts.facts)) judge("again", { ...later[id], verified_at_source: later[id].source });
      lines.push({ id, chapter: c.id, text: l.text, fact_ids: l.fact_ids ?? [], caught: events.filter((e) => e.kind === "stopped").length, hand: events.some((e) => e.step === "you"), events });
    }
  }
  // As they are spoken, not as they were numbered.
  const order = Object.fromEntries(now.map((l, i) => [l.id, i])); lines.sort((a, b) => order[a.id] - order[b.id]);

  // ---------------------------------------------------------------- where each fact came from, and what uses it
  const claims = (sheet) => new Set((sheet?.facts ?? []).map((f) => f.claim)), first = base ? claims(base) : null, topped = new Set(chapters.flatMap((c) => [...claims(part[c.id].gaps)])), told = claims(J("story", "research.json"));
  const proof = quotesOf(project, facts), sheet = facts.facts.map((f) => ({ ...f, quote: proof[f.id], from: !first || first.has(f.claim) ? "research" : topped.has(f.claim) ? "gaps" : told.has(f.claim) ? "story" : "you", used: now.filter((l) => l.fact_ids?.includes(f.id)).map((l) => l.id) }));

  // ---------------------------------------------------------------- what each step came to
  const all = (f) => chapters.map((c) => part[c.id][f]?.lines ?? []).flat(), made = (f) => chapters.filter((c) => part[c.id][f]).length, story = J("story.json"), cont = J("continuity.json"), board = J("board.json"), screen = J("onscreen.json"), pack = J("upload.json"), scenes = J("scenes.json")?.scenes ?? [], planned = J("scenes.plan.json")?.scenes ?? scenes, overrides = J("overrides.json");
  const asked = chapters.flatMap((c) => (c.gaps ?? []).map((g) => ({ chapter: c.id, question: g }))), filled = chapters.flatMap((c) => part[c.id].gaps?.facts ?? []), gapsThen = story?.before?.gaps ?? story?.gaps ?? [];
  const stopped = (step) => lines.filter((l) => l.events.some((e) => e.kind === "stopped" && e.step === step)).length, sent = all("check").filter((v) => BAD.has(v.verdict)).length;
  // What you answered with "This is right" is not a doubt any more.
  const yes = new Set(loadRight(project).map((r) => `${r.scene} ${r.path} ${r.text}`));
  const items = Object.entries(screen?.checked ?? {}).filter(([id]) => /CARD/.test(id) || scenes.some((s) => s.id === id)).flatMap(([id, x]) => x.items.map((i) => ({ shot: id, ...i, ...(BAD.has(i.verdict) && yes.has(`${id} ${i.path} ${i.text}`) ? { verdict: "yours" } : {}) })));
  const contNotes = continuityNotes(cont).map((n) => ({ ...n, dealt: dealt(n.text) })), left = (story?.gaps ?? []).map((g) => ({ ...g, dealt: dealt(saySo(g)) })), beats = chapters.reduce((n, c) => n + (c.beats?.length ?? 0), 0), draftLines = all("draft");
  const film = J("archive-film.json"), plays = (f) => scenes.filter((s) => s.footage_film === f.id).map((s) => s.id);
  const aim = J("target.json"), ideas = ideasOf(project), mixNow = aim && scenes.length && now.length ? mixOf(scenes, now) : null;
  const R = {
    research: has("research.md") && many((base ?? facts).sources.length, "source"),
    facts: has("facts.json") && `${many(facts.facts.length, "fact")}${facts.facts.some((f) => f.disputed) ? `, ${facts.facts.filter((f) => f.disputed).length} disputed` : ""}`,
    outline: outline && `${many(chapters.length, "chapter")}, ${many(beats, "point")} to tell`,
    gaps: has("gaps.done") && (asked.length ? `${many(asked.length, "question")}, ${many(filled.length, "fact")} found` : "Nothing was missing"),
    draft: made("draft") > 0 && `${many(draftLines.length, "line")}, ${draftLines.reduce((n, l) => n + count(l.text), 0).toLocaleString("en")} words`,
    check: made("check") > 0 && (sent ? `${many(sent, "line")} sent back` : "Every line held"),
    polish: made("polish-check") > 0 && (stopped("polish") ? `${many(stopped("polish"), "slip")} caught` : "Nothing lost in the polish"),
    story: !!story && (left.length ? `${many(left.length, "question")} left open` : gapsThen.length ? `${many(gapsThen.length, "gap")} closed` : "Nothing was missing"),
    film: !!film && (film.films.length ? `${many(film.films.length, "film")} found` : film.skipped ? "None looked for" : "Nothing that holds up"),
    scenes: made("scenes") > 0 && `${many(planned.length, "shot")} planned`,
    continuity: !!cont && (contNotes.length ? many(contNotes.length, "note") : "It holds together"),
    board: !!board && `${many((board.shots?.length ?? 0) + (board.reconstructions?.length ?? 0) + (board.footage?.length ?? 0), "shot")} changed`,
    target: !!aim && `${many(aim.changes.length, "shot")} changed, ${many(ideas.length, "idea")} for 3D`,
    onscreen: !!screen && `${many(items.length, "item")} read${screen.fixes?.length ? `, ${screen.fixes.length} corrected` : ""}`,
    package: !!pack && `${many(pack.titles?.length ?? 0, "title")}, ${many(pack.thumbnails?.length ?? 0, "thumbnail")}`,
  };
  const parts = { draft: "draft", check: "recheck", polish: "polish-check", scenes: "scenes" }, lastDone = STEPS.findLastIndex(([id]) => R[id]);
  const steps = STEPS.map(([id, group, name, does], i) => {
    const of = chapters.length, n = parts[id] ? made(parts[id]) : null, state = R[id] ? (n !== null && n < of ? "part" : "done") : i < lastDone || !outline && has("script.json") ? "skipped" : "todo";
    // Only what still waits for you: what a check caught and put right is how it should go.
    const look = id === "film" ? !!filmWait(project) : id === "story" ? left.some((g) => !g.dealt) : id === "continuity" ? contNotes.some((x) => !x.dealt) : false;
    return { id, group, name, does, state, look, result: state === "part" ? `${n} of ${many(of, "chapter")}` : R[id] || (state === "skipped" ? (outline ? "Not used for this film" : "Not saved then") : "Not yet") };
  });
  const kinds = Object.entries(Object.groupBy(planned, (s) => s.visual)).map(([visual, l]) => ({ visual, n: l.length })).sort((a, b) => b.n - a.n);
  return {
    // The first films were written in one go, before there were chapters: less of it was saved.
    early: !outline, question: outline?.central_question ?? null, answer: outline?.one_line_answer ?? null, steps, lines, cut,
    research: has("research.md") ? fs.readFileSync(P("research.md"), "utf8") : "", sources: facts.sources.map((s) => ({ ...s, facts: facts.facts.filter((f) => f.source_ids?.includes(s.id)).length })), facts: sheet, open: facts.open_questions ?? [],
    outline: outline && { chapters: chapters.map(({ id, title, purpose, beats, words, ends_with }) => ({ id, title, purpose, beats: beats ?? [], words, ends_with })), plants: outline.plants ?? [], questions: outline.questions ?? [], redone: has("outline.draft.json") }, gaps: { asked, found: filled.length },
    verdicts: Object.entries(Object.groupBy(all("check"), (v) => v.verdict)).map(([verdict, l]) => ({ verdict, n: l.length })), atSource: all("check").filter((v) => v.verified_at_source).length,
    story: story && { answered: story.read?.answered ?? null, understood: story.read?.answer ?? "", first: gapsThen, left, aside: story.aside ?? [] },
    shots: { planned: planned.length, now: scenes.length, kinds, hand: overrides?.scenes?.length ?? 0 }, continuity: contNotes,
    film: film && { found: film.films.map((f) => ({ id: f.id, subject: f.subject, kind: f.kind, label: f.label, what: f.what, quote: f.quote, title: f.film.title, source: f.film.source, licence: f.film.licence, page: f.film.page, hand: !!f.film.by_hand, minutes: f.film.seconds ? +(f.film.seconds / 60).toFixed(1) : null, shots: plays(f) })), left: film.left_out, none: film.none, skipped: film.skipped ?? "", sources: film.sources ?? [], lost: film.lost ?? 0, listed: (film.listed ?? []).length, waiting: (film.waiting ?? []).map((w) => ({ query: w.query, source: w.source, subject: (film.subjects ?? []).find((s) => s.id === w.subject)?.subject ?? "" })), paused: !!filmWait(project), late: film.films.filter((f) => f.film.late && !plays(f).length).length },
    again: chapters.flatMap((c) => { const g = part[c.id].scenes?.again; return g ? [{ chapter: c.id, title: c.title, kept: g.kept, rows: g.over.map((o) => ({ kind: o.kind, aim: Math.round(o.aim), first: Math.round(o.now), second: Math.round(g.after.find((x) => x.kind === o.kind).now) })) }] : []; }),
    board: board && { pinned: (board.shots ?? []).map((s) => ({ shot: s.scene_id, why: s.why })), sets: (board.reconstructions ?? []).map((s) => ({ shot: s.scene_id, set: s.scene3d?.set, date: s.scene3d?.date ?? "" })), film: (board.footage ?? []).map((s) => ({ shot: s.scene_id, query: s.query })), behind: board.backdrops?.length ?? 0 },
    aim: aim && { rows: Object.entries(KINDS).map(([k, v]) => ({ kind: k, name: v.name, target: aim.target ? Math.round(withoutBoard(aim.target)[k]) : null, before: Math.round(aim.before[k]), after: Math.round(aim.after[k]), now: mixNow ? Math.round(mixNow[k]) : null })),
      changes: aim.changes.map((c) => ({ ...c, from: kindName(c.from), to: kindName(c.to), shot: scenes.find((s) => s.line_id === c.line_id && s.starts_at === c.starts_at)?.id ?? null })), left: aim.left.map((l) => ({ ...l, name: KINDS[l.kind].name })) }, ideas,
    screen: screen && { items: items.length, verdicts: Object.entries(Object.groupBy(items, (i) => i.verdict)).map(([verdict, l]) => ({ verdict, n: l.length })), fixes: screen.fixes ?? [] },
    titles: (pack?.titles ?? []).map(({ text, why }) => ({ text, why })), search: searchOf(project)?.phrase ?? null,
  };
}
