#!/usr/bin/env node
// Does the film answer its own question? Two requests: a first-time viewer, who gets only what is spoken, and an editor, who
// compares what that viewer missed with the facts. It is a stage of the script agent, which also closes the gaps before any
// picture is planned; run it alone on a script that is there already:
//
//   node tools/script-agent/story.mjs --project projects/<p> --estimate       the expected cost, and stop
//   node tools/script-agent/story.mjs --project projects/<p> [--max-usd 1]    check (paid)
//
// Run alone it changes no line: what is missing is listed, for you to decide. Kept in story.json (tools/lib/story.mjs).
import fs from "node:fs";
import path from "node:path";
import { filmOf, markOf, saySo, settleGaps, rooms, settleOutline, storyPrice, PER_BEAT } from "../lib/story.mjs";

const spoken = (film) => film.chapters.map((c) => `## ${c.title}\n${film.lines.filter((l) => l.chapter === c.id).map((l) => `${l.id}: ${l.text}`).join("\n")}`).join("\n\n");
const factsOf = (facts) => JSON.stringify(facts.facts.map(({ id, claim, when, confidence, disputed, note }) => ({ id, claim, when, confidence, disputed, note })));
const agent = () => Promise.all([import("./lib.mjs"), import("./schemas.mjs")]);

// ---------------------------------------------------------------- before writing
export async function checkOutline({ topic, outline, facts }) {
  const [{ call }, { OutlineCheck }] = await agent();
  const r = await call({
    stage: "story-outline", effort: "medium", schema: OutlineCheck,
    system: "You are the story editor for a documentary channel. You read a plan before anyone writes from it, and find what a viewer would still be asking at the end.",
    prompt: `This is the plan for a video about: ${topic}

Central question: ${outline.central_question}
Planned answer: ${outline.one_line_answer}

1. Break the central question into the 4 to 8 smaller questions a viewer must have answered for that answer to make sense and to be believed. Think of people and reasons, not only of events: who is each person who matters, how did they come to be in that place, what did they want or stand to gain, who decided and on whose behalf, why did the other side accept it, and what did it lead to. Only questions the central question cannot do without.
2. For each, say where the plan answers it:
- covered: a beat really answers it. Naming the event is not answering it: "X is accepted as minister" does not say how X got the post. Give the beat's chapter and the facts.
- no_beat: facts on the sheet answer it, but no beat tells it. Write the beat, and where it goes.
- no_fact: nothing on the sheet answers it. Write the beat, where it goes, and in "gap" exactly what to research.
3. A beat takes about ${PER_BEAT} words to tell, and one you add takes room as well. Beats now, and the most each chapter can tell: ${rooms(outline.chapters).map((c) => `${c.chapter} ${c.beats}, at most ${c.most}`).join("; ") || "no limit"}. Where a chapter would hold more than that with your additions, list under leave_out enough of its beats to bring it back, the ones the answer needs least first. Never a beat that answers a question above, a setup's payoff, or the one thing that ties the story to today. If none can go, leave them in.

<plan>
${JSON.stringify(outline.chapters.map((c) => ({ id: c.id, title: c.title, purpose: c.purpose, words: c.words, beats: c.beats.map((b, i) => `${i + 1}. ${b}`), already_to_research: c.gaps })))}
</plan>

<setups_and_payoffs>
${JSON.stringify(outline.plants)}
</setups_and_payoffs>

<facts>
${factsOf(facts)}
</facts>`,
  });
  return settleOutline(outline, r.parsed, facts.facts.map((f) => f.id));
}

// ---------------------------------------------------------------- after writing
// { mark, at, read, gaps, aside }. `name` keeps a second reading apart in the spending log; `once(make)` keeps what the viewer
// said, so that a run stopped between the two requests does not pay for the first again.
export async function checkStory(film, { name = "", once = (make) => make() } = {}) {
  const [{ call }, { ViewerRead, StorySort }] = await agent();
  // The viewer is told neither the question, nor the planned answer, nor that anything was found before: whoever knows the plan
  // fills its holes without noticing.
  const read = await once(async () => (await call({
    stage: `story-view${name}`, effort: "medium", schema: ViewerRead,
    system: "You are an ordinary, curious person watching a documentary for the first time. You know nothing about its subject. You notice when a film does not tell you something you need, and you do not go looking for faults that are not there.",
    prompt: `Below is everything that is said in a film called "${film.title}", in order. You have only these words.

You may know this history from elsewhere. Do not use it: if you understand something only because you already knew it, the film has not told you, and that is a gap.

Answer:
- question: the main question the film asks, in your own words
- answer: what the film answers, in one or two sentences, using only what it says. Empty if it never does.
- answered: "yes" if a viewer could now explain it to a friend, "partly" if a link in the explanation is missing, "no" if it is not answered
- gaps: what you are still left asking, most important for the main question first, at most 8:
  - unanswered: part of the main question it never answers
  - unexplained: a person, group, thing or event that matters and arrives from nowhere (who are they, how did they get there?)
  - motive: somebody does something important, and you are not told why or what they gain
  - unfinished: something is set up and never comes back
  - order: you are told something before the thing you need to understand it
  For each, give the line where you noticed it, the question in plain words, and why it matters for the main question.
  Curiosity about detail is not a gap. If the film is whole, the list is short or empty.
- ending: one sentence on whether the last lines settle the question, or why not

<film>
${spoken(film)}
</film>`,
  })).parsed);
  const base = { mark: markOf(film.lines), at: new Date().toISOString(), read };
  if (!read.gaps.length && read.answered === "yes") return { ...base, gaps: [], aside: [] };
  const sorted = (await call({
    stage: `story-sort${name}`, effort: "medium", schema: StorySort,
    system: "You are the story editor for a documentary channel. A first-time viewer tells you what they missed, and you decide what to do about each. You are strict about what the main answer needs, and you leave out what it does not.",
    prompt: `A viewer who has seen only the film asked the questions below. Compare each with the script and the facts.

Central question: ${film.question}
Planned answer: ${film.answer}
${film.questions.length ? `Questions the film was planned to answer: ${JSON.stringify(film.questions.map((q) => q.question))}\n` : ""}
For each of the viewer's questions, by its number:
- answered: the script does answer it, in so many words, and the viewer missed it. "line" is that line.
- have_fact: the script does not answer it and the facts do. Give the fact_ids.
- no_fact: neither does. Say in "fix" exactly what has to be found out.
- on_purpose: leaving it out is right: it belongs to another story, or the film says openly that nobody knows.
- weakens: true only if the main answer is harder to follow or to believe without it.
- line: otherwise, the line it belongs after, or the line to change.
- fix: the smallest change that closes it, in one or two sentences. Use only the facts. A setup that never comes back is closed by telling what came of it, if a fact does. An order problem is closed by moving something.
Two questions with one answer: keep the first, and mark the other on_purpose.
Then, with gap 0, add any part of the planned answer or planned question that the script never says and the viewer did not notice. Most important first. At most 10 in all.

<viewer>
${JSON.stringify({ understood: read.answer, questions: read.gaps.map((g, i) => ({ gap: i + 1, ...g })), ending: read.ending })}
</viewer>

<script>
${spoken(film)}
</script>

<facts>
${factsOf(film.facts)}
</facts>`,
  })).parsed.gaps;
  return { ...base, ...settleGaps(sorted, read, film) };
}

export function tell(story) {
  console.log(`  A first-time viewer understood: ${story.read.answer || "(no answer)"} (answered: ${story.read.answered})`);
  for (const g of story.gaps) console.log(`  ${g.id} ${saySo(g).replace(/^Story, /, "")}`);
  console.log(story.gaps.length ? `  ${story.gaps.length} gap${story.gaps.length > 1 ? "s" : ""} in the story, ${story.aside.length} set aside` : "  Nothing is missing from the story.");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const argv = process.argv.slice(2), opt = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }, stop = (m) => { console.error(m); process.exit(1); };
  if (!opt("--project")) stop("usage: story.mjs --project projects/<p> [--estimate] [--max-usd 1]");
  const project = path.resolve(opt("--project")), film = filmOf(project); if (!film) stop(`No script in ${opt("--project")}: it comes first (tools/script-agent/run.mjs)`);
  const { low, high } = storyPrice(film);
  console.log(`${film.lines.length} lines to read as a first-time viewer: about $${low.toFixed(2)} to $${high.toFixed(2)} (an estimate)`);
  if (argv.includes("--estimate")) process.exit(0);
  const { parseLimit, setLimit } = await import("../lib/budget.mjs"), { startRun } = await import("../lib/runlog.mjs"), { ledger, fmt } = await import("./lib.mjs");
  try { setLimit(argv.includes("--max-usd") ? parseLimit(opt("--max-usd")) : Math.max(0.6, high)); } catch (e) { stop(e.message); }
  startRun(project, "script", { tool: "story" });
  const story = await checkStory(film), f = path.join(project, "story.json");
  fs.writeFileSync(`${f}.tmp`, JSON.stringify(story, null, 1)); fs.renameSync(`${f}.tmp`, f);
  tell(story); console.log(`This run: ${fmt(ledger)}. No line was changed.`);
}
