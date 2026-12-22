// Every tool Claude used on the way to an answer, in order, with what came back. An answer alone does not say how it was reached: a
// line can be called wrong without its source having been opened. Kept with the request (requests.mjs), shown by the Studio, and read
// by the evals.
//
//   { n, tool, what, by, state, error, ... }   what: the address or the words searched for. by: the piece of code (its n) that made the call
//     state: "ok", "failed" (then error says why) or "none": no result came, as when the answer broke off
//     web_fetch    title, words (how many reached Claude), cut (the page may go on), start (its opening)
//     web_search   found: [{ title, url }]
//     code         code, out, err; hidden: its output came back locked, which the API does when the code made a search
//   A request of before 22 December 2026 has only { tool, what }, and nothing at all for code.
//
// The whole text of a page is not repeated here: it is in runs/pages/ (pages.mjs).
import { addressOf, pagesIn } from "./pages.mjs";

const CODE = 12000, OUT = 6000, START = 300; // letters kept of each
const some = (s, most) => { const t = String(s ?? ""); return t.length > most ? `${t.slice(0, most)}\n[${(t.length - most).toLocaleString("en-US")} more letters]` : t; };
export const isCode = (tool) => /code_execution/.test(tool);

export function callsOf(content, tokens = Infinity) {
  const uses = (content ?? []).filter((b) => b.type === "server_tool_use"), back = Object.fromEntries((content ?? []).filter((b) => b.tool_use_id).map((b) => [b.tool_use_id, b.content])), at = Object.fromEntries(uses.map((b, i) => [b.id, i + 1]));
  return uses.map((b, i) => {
    const r = back[b.id], failed = /error/.test(r?.type ?? ""), by = at[b.caller?.tool_id], call = { n: i + 1, tool: b.name, what: b.input?.query ?? b.input?.url ?? "", ...(by ? { by } : {}), state: r === undefined ? "none" : failed ? "failed" : "ok", ...(failed ? { error: r.error_code ?? "error" } : {}) };
    if (b.name === "web_fetch") { const [p] = pagesIn([b, ...(r ? [{ type: "web_fetch_tool_result", tool_use_id: b.id, content: r }] : [])], tokens), text = (p?.text ?? "").trim().replace(/^---\n[\s\S]*?\n---\n/, "").trim(); /* without what the page says of itself to machines */ return call.state === "ok" && p ? { ...call, title: p.title, words: p.text ? text.split(/\s+/).filter(Boolean).length : null, cut: p.cut, start: some(text.replace(/<!--[\s\S]*?-->/g, " ").replace(/!?\[([^\]]*)\]\([^)]*\)/g, (_, t) => (/^https?:/.test(t) ? " " : t)).replace(/\s+/g, " "), START).split("\n[")[0] } : call; }
    if (b.name === "web_search") return Array.isArray(r) ? { ...call, found: r.map((x) => ({ title: x.title ?? "", url: x.url ?? "" })) } : call;
    if (!isCode(b.name)) return call;
    const bad = !failed && r?.return_code > 0; return { ...call, ...(bad ? { state: "failed", error: "stopped" } : {}), code: some(b.input?.code ?? b.input?.command ?? JSON.stringify(b.input ?? {}), CODE), out: some(r?.stdout, OUT), err: some(r?.stderr, OUT), ...(r?.encrypted_stdout ? { hidden: true } : {}) };
  });
}

// ---------------------------------------------------------------- what they say about the answer
const page = (url) => addressOf(url).all, limit = (c) => c.error === "max_uses_exceeded" || (isCode(c.tool) && /max_uses|use limit/i.test(`${c.err} ${c.out}`));
// What became of the pages a line rests on: "opened", "failed", "asked" (an old request, which does not say) or "never"; `call`: which one.
export function sourcesIn(calls, sources) {
  return sources.map((s) => { const mine = calls.filter((c) => c.tool === "web_fetch" && page(c.what) === page(s.url)), c = mine.find((x) => x.state === "ok") ?? mine[0]; return { id: s.id, url: s.url, state: !c ? "never" : !c.state ? "asked" : c.state === "ok" ? "opened" : "failed", ...(c ? { call: c.n } : {}) }; });
}
// Habits that make an answer less sure, or dearer. `answers`: [{ id, verdict, opened, sources: as sourcesIn gives them, full }]; full: every
// line of this check was to be read at its source. [{ level, text, cases }], the worst first.
export function habitsOf(calls, answers) {
  const out = [], say = (level, text, cases = []) => out.push({ level, text, cases }), many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`, fetches = calls.filter((c) => c.tool === "web_fetch"), unread = answers.filter((a) => a.sources.length && !a.opened && !a.sources.some((s) => s.state === "opened"));
  const wrong = unread.filter((a) => ["wrong", "unsupported"].includes(a.verdict)), rest = unread.filter((a) => a.full && !wrong.includes(a) && !["no_claim", "no answer"].includes(a.verdict));
  if (wrong.length) say("fail", `${many(wrong.length, "line was", "lines were")} called wrong or unsupported without being confirmed at a source`, wrong.map((a) => a.id));
  if (rest.length) say("warn", `${many(rest.length, "line was", "lines were")} judged on the research alone, not confirmed at a source`, rest.map((a) => a.id));
  if (calls.some(limit)) say("warn", "It ran out of pages it may open, so what came last was not read");
  const shut = fetches.filter((c) => c.state === "failed" && !limit(c)); if (shut.length) say("warn", `${many(shut.length, "page")} did not open: ${[...new Set(shut.map((c) => addressOf(c.what).host || c.what))].join(", ")}`);
  const times = Object.values(Object.groupBy(fetches.filter((c) => c.state !== "failed" && c.state !== "none"), (c) => page(c.what))).filter((l) => l.length > 1); if (times.length) say("warn", `${many(times.length, "page was", "pages were")} asked for more than once: ${times.map((l) => `${addressOf(l[0].what).host} (${l.map((c) => `call ${c.n}`).join(", ")})`).join("; ")}`);
  const broke = calls.filter((c) => isCode(c.tool) && c.state === "failed" && !limit(c)); if (broke.length) say("info", `${many(broke.length, "piece")} of its code stopped with an error`);
  return out;
}
export const countOf = (calls) => ({ pages: calls.filter((c) => c.tool === "web_fetch").length, searches: calls.filter((c) => c.tool === "web_search").length, code: calls.filter((c) => isCode(c.tool)).length });
