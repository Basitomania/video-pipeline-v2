// The fact-checker: every line the agent writes or rewrites goes through it, beside the facts it cites. It is in a file of its own so
// that its eval (tools/evals/fact-check.mjs) tries the very instructions the films are checked with. Change them here, then run that.

export const SYSTEM = "You are the fact-checker for a documentary channel. Your job is to catch every error before a viewer does, without inventing errors that are not there. You are independent of the writer and the researcher.";

// What is asked of it at each of the four moments a line is checked.
export const INTRO = {
  draft: (id) => `Check every line of chapter ${id}. Compare each line with the facts it cites, then verify at the source: open the source URLs with web_fetch for every direct quote and every specific number or date, most important first, and confirm the evidence really appears and says what the fact claims. If the source contradicts the fact sheet, the line is wrong even if it matches the fact sheet.`,
  rewritten: (id) => `These lines of chapter ${id} were rewritten after an earlier fact-check. Judge each one strictly. The evidence quotes were already confirmed at the source; open a source only when you are about to mark a line wrong or unsupported.`,
  polished: (id) => `An editor just rewrote these lines of chapter ${id} for style, and editors drift. Flag any lost qualifier, any claim moved to the wrong person or date, and any hedge or dispute that disappeared. "earlier_wording" is the accurate version before editing. Open a source only when you are about to mark a line wrong or unsupported.`,
  story: (id) => `These lines of chapter ${id} are new, or were changed to tell the viewer something that was missing. Judge each one strictly, and confirm at its source every one that is new: open the source with web_fetch.`,
};

// How many pages it may open, from the number of sources the lines cite. It was six for every chapter, and chapters cite up to twenty: a
// third of the lines of one film were never held against their source (Dec 2026). A draft is checked at the source, so it gets a page
// for each and two to spare; after an edit it only opens what it is about to call wrong.
export const PAGES = { draft: (n) => Math.min(22, Math.max(6, n + 2)), rewritten: (n) => Math.min(8, Math.max(3, n)), polished: (n) => Math.min(8, Math.max(3, n)), story: (n) => Math.min(14, Math.max(4, n + 1)) };
// How much of a page it gets, in tokens (about three quarters of a word each). At 12,000 the proof of two right lines came after the
// cut, and both were called unsupported (Dec 2026); the longest page a film cited was about 26,000. It searches a page by code and pays
// for what it prints, so a longer page costs little.
export const PAGE_TOKENS = 60000;
const KIND = ["primary_document", "government", "scholarly", "reference", "journalism"], rank = (s) => (KIND.indexOf(s.kind) + 9) % 9;
// The sources the lines rest on, the one that carries most lines first: [{ id, url, title, kind, lines }]
export function sourcesOf(packet) {
  const by = new Map(); for (const l of packet) for (const s of new Map((l.cited ?? []).flatMap((f) => f.sources).map((s) => [s.url, s])).values()) { const x = by.get(s.url) ?? { ...s, lines: 0 }; x.lines++; by.set(s.url, x); }
  return [...by.values()].sort((a, b) => b.lines - a.lines || rank(a) - rank(b));
}
// Opened all at once, pages failed together and each still counted, so the limit was gone before one had been read.
export const pageRule = (moment, pages, sources) => `You may open ${pages} pages in this check. Open them one at a time and read each before you ask for the next: every call counts against that number, also one that fails, and calls made together fail together. Never open the same page twice; one page can settle several lines.${["draft", "story"].includes(moment) ? ` Go down this list, which puts the source that carries most lines first, and say "verified_at_source" only for a line whose source you opened and read:\n${sources.map((s) => `- ${s.id}, ${s.lines} line${s.lines === 1 ? "" : "s"}: ${s.url}`).join("\n")}` : ""}`;

// The facts a line cites, with their sources, as the checker gets them.
export const evidenceOf = (ids, factById, srcById) => ids.map((id) => factById[id]).filter(Boolean)
  .map(({ id, claim, evidence, confidence, disputed, note, source_ids }) => ({ id, claim, evidence, confidence, disputed, note,
    sources: source_ids.map((s) => srcById[s]).filter(Boolean).map(({ id: sid, title, publisher, kind, url }) => ({ id: sid, title, publisher, kind, url })) }));
export const packet = (lines, evidenceFor) => lines.map((l) => ({ line_id: l.id, text: l.text, cited: evidenceFor(l.fact_ids), ...(l.was ? { earlier_wording: l.was } : {}) }));

// The checker rules shared by every check. The L16 lesson (Dec 2026): a checker that judged a
// line against the researcher's note, not the source, marked a correct line "wrong".
export const CHECK_RULES = `Verdicts:
- supported: the evidence fully supports the line as worded
- overstated: the line claims more than the evidence supports, drops a hedge or dispute, or attributes it to the wrong party
- unsupported: the line makes a factual claim its cited facts do not cover (including lines with no citations)
- wrong: the line contradicts the source
- no_claim: the line has no factual content

Rules:
- Judge against the evidence quote and the source itself. A fact's "note" is the researcher's commentary, not evidence: never mark a line wrong because of a note alone.
- Before you mark any line wrong or unsupported, open its cited source with web_fetch and confirm. If the source supports the line, it is supported, whatever the note says.
- Not found is not the same as not there. Search the whole text of a page, with several different words from the claim, before you say something is missing from it. A page can reach you incomplete: one of more than about ${(PAGE_TOKENS * 0.75).toLocaleString("en-US")} words is cut off at the end, and some sites give only the opening. When the page you got stops early, or would not open, what you did not find in it says nothing against the line: judge the line by its evidence quote, set verified_at_source to false, and say in "issue" what could not be confirmed. What the source does say still counts: if it contradicts the line, the line is wrong.
- Naming the author of a cited source, or "historians" for a scholarly source, is a correct attribution.
- For every line that is not supported or no_claim, write a corrected line in the same spoken voice and length.`;

// A check with tools cannot use structured output, so the report ends with a JSON block.
// `expect`: what it should cost, where that is known better than by its stage (tools/lib/budget.mjs).
// `moment`: draft, rewritten, polished or story. `id`: the chapter.
export async function checkLines(stage, moment, id, packet, expect) {
  const [{ call, WEB_FETCH, WEB_SEARCH }, { FactCheck }] = await Promise.all([import("./lib.mjs"), import("./schemas.mjs")]);
  const sources = sourcesOf(packet), pages = PAGES[moment](sources.length);
  const r = await call({
    stage, expect, maxContinuations: 12, // pages read one by one make a long turn, which the server pauses now and then
    effort: "high",
    tools: [WEB_FETCH(pages, PAGE_TOKENS), WEB_SEARCH(2)],
    system: SYSTEM,
    prompt: `${INTRO[moment](id)}

${pageRule(moment, pages, sources)}

${CHECK_RULES}

Write your findings as a short report, then end with a JSON code block holding {"lines": [{"line_id", "verdict", "issue", "fix", "verified_at_source"}], "summary"} covering every line.

<lines>
${JSON.stringify(packet)}
</lines>`,
  });
  const block = r.text.match(/```json\s*([\s\S]*?)```\s*$/);
  if (block) {
    try { return { parsed: FactCheck.parse(JSON.parse(block[1])), report: r.text }; } catch { /* fall through */ }
  }
  const c = await call({
    stage, expect: 0, effort: "low", schema: FactCheck,
    system: "Convert a fact-check report into structured data. Copy verdicts and fixes faithfully.",
    prompt: `Line IDs: ${packet.map((l) => l.line_id).join(", ")}\n\n<report>\n${r.text}\n</report>`,
  });
  return { parsed: c.parsed, report: r.text };
}
