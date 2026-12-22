// The fact-checker: every line the agent writes or rewrites goes through it, beside the facts it cites. It is in a file of its own so
// that its eval (tools/evals/fact-check.mjs) tries the very instructions the films are checked with. Change them here, then run that.
import { addressOf, onPages } from "../lib/pages.mjs";

export const SYSTEM = "You are the fact-checker for a documentary channel. Your job is to catch every error before a viewer does, without inventing errors that are not there. You are independent of the writer and the researcher.";

// What is asked of it at each of the four moments a line is checked.
export const INTRO = {
  draft: (id) => `Check every line of chapter ${id}. Compare each line with the facts it cites, then verify at the source: open the source URLs with web_fetch for every direct quote and every specific number or date, most important first, and confirm the evidence really appears and says what the fact claims. If the source contradicts the fact sheet, the line is wrong even if it matches the fact sheet.`,
  rewritten: (id) => `These lines of chapter ${id} were rewritten after an earlier fact-check. Judge each one strictly. "source_opened" marks the lines whose source was read in that check: for those, open it again only when you are about to mark the line wrong or unsupported. For the others nobody has read it yet, and their evidence is only what the researcher wrote down: open it with web_fetch for every direct quote, number and date.`,
  polished: (id) => `An editor just rewrote these lines of chapter ${id} for style, and editors drift. Flag any lost qualifier, any claim moved to the wrong person or date, and any hedge or dispute that disappeared. "earlier_wording" is the accurate version before editing. Open a source only when you are about to mark a line wrong or unsupported.`,
  story: (id) => `These lines of chapter ${id} are new, or were changed to tell the viewer something that was missing. Judge each one strictly, and confirm at its source every one that is new: open the source with web_fetch.`,
  hand: (id) => `These lines of ${id} go into the film as they stand. Some were written by hand after the fact-check, some are the fact-checker's own rewrites, and some passed without their source being opened. Judge each one strictly and as new: open the source with web_fetch and confirm that the evidence really appears there and says what the line says. Where there is an "earlier_wording", it was checked before: look for what the new words add, drop or turn around.`,
};

// How many pages it may open, from the number of sources the lines cite. It was six for every chapter, and chapters cite up to twenty: a
// third of the lines of one film were never held against their source (Dec 2026). A draft is checked at the source, so it gets a page
// for each and two to spare; after an edit it only opens what it is about to call wrong.
export const PAGES = { draft: (n) => Math.min(22, Math.max(6, n + 2)), rewritten: (n) => Math.min(8, Math.max(3, n)), polished: (n) => Math.min(8, Math.max(3, n)), story: (n) => Math.min(14, Math.max(4, n + 1)), hand: (n) => Math.min(22, Math.max(4, n + 2)) };
export const AT_SOURCE = ["draft", "story", "rewritten", "hand"]; // the moments a source is opened to confirm, not only to refute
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
// What a page looks like to its code. Left to guess, it took the answer for a list: its code stopped with an error on that in all seven
// parts of an eval, and in three of them the page was lost and had to be fetched again, out of the pages it may open (Dec 2026).
export const PAGE_FORMAT = `When you call web_fetch from code, the answer is a string that holds JSON, whatever the tool's description says, so write one function for every page and use it from the first: keep the raw answer in a file, then r = json.loads(answer). If r["type"] ends in "error" the page did not open, and r["error_code"] says why. Otherwise its text is r["content"]["source"]["data"] (in a PDF that can be base64: r["content"]["source"]["media_type"] tells). Keep the text in a file too, and print how long it is and its first lines before you search it. If an answer looks different, print the start of the raw one from its file; do not fetch the page again. The answer of web_search is a string with JSON as well, a list of results.`;
// Opened all at once, pages failed together and each still counted, so the limit was gone before one had been read. And "never open
// the same page twice" left three pages unread whose text its own code had lost: eight right lines were not held against their source
// for it (Dec 2026).
export const pageRule = (moment, pages, sources) => `You may open ${pages} pages in this check. Open them one at a time and read each before you ask for the next: every call counts against that number, also one that fails, and calls made together fail together. One page can settle several lines. ${PAGE_FORMAT} Do not open a page again that you have read; open it a second time only if its text was lost before you could read it.${AT_SOURCE.includes(moment) && sources.length ? ` Go down this list, which puts the source that carries most lines first, and say "verified_at_source" only for a line whose proof you read on a page you opened:\n${sources.map((s) => `- ${s.id}, ${s.lines} line${s.lines === 1 ? "" : "s"}: ${s.url}`).join("\n")}` : ""}`;

// The facts a line cites, with their sources, as the checker gets them.
// `quotes`: whether a program found the quotation on its page (tools/lib/pages.mjs), said only where that is known.
const FOUND = { there: true, not: false };
export const evidenceOf = (ids, factById, srcById, quotes = {}) => ids.map((id) => factById[id]).filter(Boolean)
  .map(({ id, claim, evidence, confidence, disputed, note, source_ids }) => ({ id, claim, evidence, ...(quotes[id]?.state in FOUND ? { quote_on_page: FOUND[quotes[id].state] } : {}), confidence, disputed, note,
    sources: source_ids.map((s) => srcById[s]).filter(Boolean).map(({ id: sid, title, publisher, kind, url }) => ({ id: sid, title, publisher, kind, url })) }));
export const packet = (lines, evidenceFor) => lines.map((l) => ({ line_id: l.id, text: l.text, cited: evidenceFor(l.fact_ids), ...(l.was ? { earlier_wording: l.was } : {}), ...(l.source_opened ? { source_opened: true } : {}) }));

// What the checker gets beside the lines. `script`: the lines the viewer hears before and around them, in order; without them it once
// called a line overstated for leaving out what the film had said nine lines earlier (Dec 2026). `sheet`: the facts, of which those that
// share a source with these lines are named, so that it can say which one a line rests on without citing it.
const MOST_FACTS = 80;
export function aroundOf(packet, { script = [], sheet = null } = {}) {
  const ids = new Set(packet.map((l) => l.line_id)), last = script.findLastIndex((l) => ids.has(l.id)), heard = script.slice(0, last + 1);
  const cited = new Set(packet.flatMap((l) => l.cited.map((f) => f.id))), urls = new Set(sourcesOf(packet).map((s) => s.id)), others = (sheet?.facts ?? []).filter((f) => !cited.has(f.id) && f.source_ids.some((s) => urls.has(s))).slice(0, MOST_FACTS);
  return `${heard.some((l) => !ids.has(l.id)) ? `

What the viewer hears up to there, in order. It is for context only: give no verdict on a line that is not under <lines>.
<script>
${heard.map((l) => `${l.id}: ${l.text}`).join("\n")}
</script>` : ""}${others.length ? `

Other facts of the sheet from the same sources, which these lines do not cite:
<other_facts>
${others.map((f) => `${f.id}: ${f.claim}`).join("\n")}
</other_facts>` : ""}`;
}

// The checker rules shared by every check. The L16 lesson (Dec 2026): a checker that judged a
// line against the researcher's note, not the source, marked a correct line "wrong".
// "Say whose word it is": it passed two lines that had one magazine's word as fact, and wrote beside both that a credit "would be prudent"
// (Dec 2026). A verdict is acted on, a remark on a line that passed is not.
export const CHECK_RULES = `Verdicts:
- supported: the evidence fully supports the line as worded
- overstated: the line claims more than the evidence supports, drops a hedge or dispute, or attributes it to the wrong party
- unsupported: the line makes a factual claim its cited facts do not cover (including lines with no citations)
- wrong: the line contradicts the source
- no_claim: the line has no factual content

Rules:
- Judge against the evidence quote and the source itself. A fact's "note" is the researcher's commentary, not evidence: never mark a line wrong because of a note alone.
- "quote_on_page" is a program's own search of the page: true means the evidence is there word for word, so read around it only to see that it means what the line says; false means the page was read to its end and those words are not on it, so open that one first. Where it is missing, nobody has looked.
- Before you mark any line wrong or unsupported, open its cited source with web_fetch and confirm. If the source supports the line, it is supported, whatever the note says.
- Not found is not the same as not there. Search the whole text of a page, with several different words from the claim, before you say something is missing from it. A page can reach you incomplete: one of more than about ${(PAGE_TOKENS * 0.75).toLocaleString("en-US")} words is cut off at the end, and some sites give only the opening. When the page you got stops early, or would not open, what you did not find in it says nothing against the line: look for the same document or the same words at another address: an official copy, an archive, a newspaper of record, or a page you have already opened. If you read them there, the line is verified, and "read_at" is the address where you read them. If you find them nowhere, judge the line by its evidence quote, set verified_at_source to false, and say in "issue" what could not be confirmed. What the source does say still counts: if it contradicts the line, the line is wrong.
- Lines are heard in order. What <script> has said plainly a little earlier need not be said again, so do not call a line overstated only for leaving it out. A line that would still leave the viewer believing something false is overstated all the same, and nothing said earlier makes a wrong line right.
- If a line also states something that only a fact under <other_facts> supports, judge it with that fact and name its id in "also_rests_on". Name none that the line does not need.
- Naming the author of a cited source, or "historians" for a scholarly source, is a correct attribution.
- Say whose word it is. Where the claim of a cited fact names who says so ("the paper wrote", "the minister claimed", "by her own account"), a line that uses that part has to say it too. So does a line with an accusation, a motive or a judgement of someone that rests on one article or one witness, with no document behind it. Without the credit the line is overstated, even when the source has every word of it: do not pass it and only advise the credit in "issue". An ordinary detail (a date, a place, who was there) needs no credit, and nor does what <script> credited a little earlier.
- For every line that is not supported or no_claim, write a corrected line in the same spoken voice and length.`;

// "verified_at_source" is the checker's own word for it. In 83 such claims of the evals (Dec 2026) two lines had none of their sources
// opened, so it is held against the pages that were asked for and came back.
export function openedIn(content) {
  const failed = new Set(content.filter((b) => b.tool_use_id && /error/.test(b.content?.type ?? "")).map((b) => b.tool_use_id));
  return content.filter((b) => b.type === "server_tool_use" && b.name === "web_fetch" && b.input?.url && !failed.has(b.id)).map((b) => b.input.url);
}
// A page of the same site counts: a document is often cited by its cover page and read a page further on. So does the page it names
// under "read_at", if it was opened. The other way round, a line it passed on the quotation alone is held against its source when
// a program finds the quotation of every fact it cites on their pages: in those that came back now (`pages`), or before (quote_on_page).
export function heldToPages(parsed, packet, opened, pages = []) {
  const seen = opened.map(addressOf), all = new Set(seen.map((p) => p.all)), hosts = new Set(seen.map((p) => p.host)), by = Object.fromEntries(packet.map((l) => [l.line_id, l])), texts = pages.filter((p) => p.text), known = new Set(packet.flatMap((l) => l.cited ?? []).map((f) => f.id));
  const proven = (f) => f.quote_on_page === true || onPages(f.evidence, texts.filter((p) => f.sources.some((s) => addressOf(s.url).all === addressOf(p.url).all)).map((p) => p.text)).found === true;
  return { ...parsed, lines: parsed.lines.map((v) => {
    const cited = by[v.line_id]?.cited ?? [], mine = cited.flatMap((f) => f.sources).map((s) => addressOf(s.url)), at = v.read_at && all.has(addressOf(v.read_at).all) ? v.read_at : "", also = (v.also_rests_on ?? []).filter((id) => !cited.some((f) => f.id === id));
    const told = v.verified_at_source && (!!at || mine.some((a) => all.has(a.all) || (a.host && hosts.has(a.host)))), found = !told && v.verdict === "supported" && cited.length > 0 && !also.length && cited.every(proven);
    return { ...v, read_at: at && !mine.some((a) => a.all === addressOf(at).all) ? at : "", also_rests_on: also, verified_at_source: told || found, ...(found ? { found_by: "program" } : {}), ...(v.verified_at_source && !told && !found && !v.issue ? { issue: "The checker said it read the source, but opened none of the pages this line cites" } : {}) };
  }) };
}

// A check with tools cannot use structured output, so the report ends with a JSON block.
// `expect`: what it should cost, where that is known better than by its stage (tools/lib/budget.mjs).
// `moment`: draft, rewritten, polished, story or hand. `id`: the chapter. `around`: { script, sheet }, see aroundOf.
export async function checkLines(stage, moment, id, packet, expect, around) {
  const [{ call, filled, WEB_FETCH, WEB_SEARCH }, { FactCheck }, { z }] = await Promise.all([import("./lib.mjs"), import("./schemas.mjs"), import("zod")]);
  const sources = sourcesOf(moment === "rewritten" ? packet.filter((l) => !l.source_opened) : packet), pages = PAGES[moment](sources.length);
  const r = await call({
    stage, expect, maxContinuations: 12, // pages read one by one make a long turn, which the server pauses now and then
    effort: "high",
    tools: [WEB_FETCH(pages, PAGE_TOKENS), WEB_SEARCH(AT_SOURCE.includes(moment) ? 4 : 2)],
    system: SYSTEM,
    prompt: `${INTRO[moment](id)}

${pageRule(moment, pages, sources)}

${CHECK_RULES}

Write your findings as a short report, then end with a JSON code block holding {"lines": [{"line_id", "verdict", "issue", "fix", "verified_at_source", "read_at", "also_rests_on"}], "summary"} covering every line. "read_at" is empty unless you read the proof somewhere else than at the cited address; "also_rests_on" is a list of fact ids, usually empty.

<lines>
${JSON.stringify(packet)}
</lines>${aroundOf(packet, around)}`,
  });
  // A field it left out because there was nothing to say is no reason to ask again.
  const form = z.toJSONSchema(FactCheck), read = (x) => heldToPages(FactCheck.parse(filled(form, x)), packet, openedIn(r.content), r.pages);
  const block = r.text.match(/```json\s*([\s\S]*?)```\s*$/);
  if (block) {
    try { return { parsed: read(JSON.parse(block[1])), report: r.text }; } catch { /* fall through */ }
  }
  const c = await call({
    stage, expect: 0, effort: "low", schema: FactCheck,
    system: "Convert a fact-check report into structured data. Copy verdicts and fixes faithfully.",
    prompt: `Line IDs: ${packet.map((l) => l.line_id).join(", ")}\n\n<report>\n${r.text}\n</report>`,
  });
  return { parsed: read(c.parsed), report: r.text };
}
