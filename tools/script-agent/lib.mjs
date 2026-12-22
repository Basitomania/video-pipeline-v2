import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import path from "node:path";
import { callsOf } from "../lib/calls.mjs";
import { keepPages, pagesIn } from "../lib/pages.mjs";
import { currentRun } from "../lib/runlog.mjs";

export const MODEL = "claude-opus-5-5";
import { costOf } from "./price.mjs";
import { hold, spend } from "../lib/budget.mjs";
import { SHOW, keepRequest, writtenAt } from "../lib/requests.mjs";
export { costOf };

const client = new Anthropic(); // ANTHROPIC_API_KEY, or an `ant auth login` profile

export const ledger = [];

export const WEB_SEARCH = (max) => ({ type: "web_search_20260209", name: "web_search", max_uses: max });
// Cap each fetched page so one long page cannot dominate the context. What is past `tokens` is gone before Claude can search the page.
export const WEB_FETCH = (max, tokens = 12000) => ({ type: "web_fetch_20260209", name: "web_fetch", max_uses: max, max_content_tokens: tokens });

/**
 * One stage = one streamed request. Server tools (web search/fetch) may pause a
 * long turn with `pause_turn`; resend the turn so far and the server resumes.
 * `expect` is what it should cost, for the spending limit (tools/lib/budget.mjs); 0 for one that only tidies up work
 * already paid for. `prompt` is text, or a list of content blocks when there are pictures in it.
 */
export async function call({ stage, expect, ...request }) {
  request.from = writtenAt();
  // Only shown, never sent: the answer does not come, so the program ends here (script-agent/requests.mjs).
  if (SHOW) { keepRequest({ stage, from: request.from, model: MODEL, effort: request.effort ?? "high", system: request.system, messages: [{ role: "user", content: request.prompt }], tools: request.tools, form: request.schema ? z.toJSONSchema(request.schema) : null }); return new Promise(() => {}); }
  const release = hold(stage, expect);
  try { return await send({ stage, ...request }).catch((e) => {
    // Some plans (a chapter's pictures, Dec 2026) have more kinds of field than the API will enforce. It refuses before anything
    // is billed; then the same form is asked for in words and checked here.
    if (!request.schema || !/compiled grammar is too large|schema is too complex/i.test(e?.message ?? "")) throw e;
    return inWords({ stage, ...request });
  }); } finally { release(); }
}
// A field left out because there is nothing to say in it: null where that is allowed, else an empty list or no words. A number or a
// choice is never made up.
export function filled(s, v, defs = s.$defs ?? {}) {
  if (s.$ref) return filled(defs[s.$ref.split("/").at(-1)], v, defs);
  const kinds = s.anyOf ?? s.oneOf;
  if (kinds) return v == null ? (kinds.some((k) => k.type === "null") ? null : v) : filled(kinds.find((k) => k.type !== "null"), v, defs);
  if (v === undefined) return s.type === "array" ? [] : s.type === "string" && !s.enum ? "" : v;
  if (s.type === "array" && Array.isArray(v)) return v.map((x) => filled(s.items, x, defs));
  if (s.type === "object" && v && typeof v === "object" && s.properties) return { ...v, ...Object.fromEntries(Object.entries(s.properties).map(([k, x]) => [k, filled(x, v[k], defs)]).filter(([, x]) => x !== undefined)) };
  return v;
}
async function inWords({ schema, prompt, ...request }) {
  const shape = z.toJSONSchema(schema), asForm = `Answer with one JSON object and nothing else. It must match this JSON schema, with every required field present:\n${JSON.stringify(shape)}`, form = Array.isArray(prompt) ? [...prompt, { type: "text", text: asForm }] : `${prompt}\n\n${asForm}`;
  const read = (text) => { try { return schema.safeParse(filled(shape, JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)))); } catch (e) { return { success: false, error: e }; } };
  let r = await send({ ...request, prompt: form }), got = read(r.text);
  if (!got.success) { // once more, with what is wrong: the work itself is already paid for
    console.log(`  [${request.stage}] the answer needs its form put right: ${got.error.message.replace(/\s+/g, " ").slice(0, 300)}`);
    hold(request.stage, 0)();
    r = await send({ ...request, effort: "low", prompt: form, then: [{ role: "assistant", content: r.content }, { role: "user", content: `That does not match the schema: ${got.error.message.slice(0, 3000)}\n\nGive the whole object again, corrected, and nothing else.` }] }); got = read(r.text);
  }
  if (!got.success) throw new Error(`${request.stage}: the answer does not have the form that was asked for: ${got.error.message.slice(0, 400)}`);
  return { ...r, parsed: got.data };
}
// Sends it, and keeps what was asked and answered (lib/requests.mjs).
async function send({ from, ...r }) {
  const kept = keepRequest({ stage: r.stage, from, model: MODEL, effort: r.effort ?? "high", system: r.system, messages: [{ role: "user", content: r.prompt }, ...(r.then ?? [])], tools: r.tools, form: r.schema ? z.toJSONSchema(r.schema) : null }), t0 = Date.now(), from_ = ledger.length;
  const got = [], calls = () => callsOf(got, r.tools?.find((t) => t.name === "web_fetch")?.max_content_tokens); // what came before it broke off, too
  const cost = () => +ledger.slice(from_).filter((l) => l.stage === r.stage).reduce((n, l) => n + costOf(l), 0).toFixed(4);
  try {
    const a = await converse({ ...r, content: got });
    kept.done({ answer: a.text, usd: cost(), ms: Date.now() - t0, searches: calls() });
    return a;
  } catch (e) { kept.failed(e, cost(), calls()); throw e; }
}
async function converse({ stage, system, prompt, tools, effort = "high", schema, maxContinuations = 6, then = [], content = [] }) {
  const asked = [{ role: "user", content: prompt }, ...then];
  let final;
  const t0 = Date.now();
  for (let i = 0; i <= maxContinuations; i++) {
    if (i) hold(stage, 0)(); // a paused turn goes on only while there is money left
    const messages = content.length ? [...asked, { role: "assistant", content: [...content] }] : asked;
    const stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      system,
      messages,
      // Rare policy declines on war/geopolitics topics are re-run on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort, ...(schema ? { format: zodOutputFormat(schema) } : {}) },
      // Cache the growing prefix. With server tools the API also caches after each
      // search/fetch result, so later rounds of the same turn re-read it at 5% of the price.
      cache_control: { type: "ephemeral" },
      ...(tools ? { tools } : {}),
    });
    stream.on("contentBlock", (block) => {
      if (block.type === "server_tool_use") {
        const q = block.input?.query ?? block.input?.url ?? "";
        console.log(`  [${stage}] ${block.name}: ${q}`);
      }
    });
    final = await stream.finalMessage();
    record(stage, final.usage);
    content.push(...final.content);
    if (final.stop_reason === "refusal") {
      const d = final.stop_details;
      throw new Error(`${stage}: declined (${d?.category ?? "unknown"}): ${d?.explanation ?? ""}`);
    }
    if (final.stop_reason === "max_tokens") throw new Error(`${stage}: hit max_tokens before finishing`);
    if (final.stop_reason !== "pause_turn") break;
    console.log(`  [${stage}] paused by server, resuming (${i + 1})`);
  }
  if (final.stop_reason === "pause_turn") throw new Error(`${stage}: still paused after ${maxContinuations} resumes`);

  const texts = content.filter((b) => b.type === "text");
  const citations = texts.flatMap((b) => b.citations ?? [])
    .filter((c) => c.url)
    .map((c) => ({ url: c.url, title: c.title ?? "", cited_text: c.cited_text ?? "" }));
  // Every address the searches and opened pages returned, so a source can be told from one the model remembers.
  const seen = [...new Set([...citations.map((c) => c.url), ...content.filter((b) => b.type !== "text" && b.type !== "server_tool_use" && b.type !== "thinking").flatMap((b) => JSON.stringify(b).match(/https?:\/\/[^\s"\\<>]+/g) ?? [])])];
  const seconds = ((Date.now() - t0) / 1000).toFixed(0);
  console.log(`  [${stage}] done in ${seconds}s, ${fmt(ledger.filter((l) => l.stage === stage))}`);
  currentRun()?.step(stage, { ms: Date.now() - t0, model: final.model, data: total(ledger.filter((l) => l.stage === stage)) });
  // The pages that were opened, kept with the film: a quotation can then be looked for by a program (lib/pages.mjs).
  const pages = pagesIn(content, tools?.find((t) => t.name === "web_fetch")?.max_content_tokens), run = currentRun();
  if (run && pages.length) try { keepPages(path.dirname(path.dirname(run.file)), pages); } catch (e) { console.log(`  (the pages could not be kept: ${e.message})`); }
  return { text: texts.map((b) => b.text).join(""), content, citations, seen, pages, parsed: final.parsed_output ?? null, model: final.model };
}

function record(stage, u) {
  const row = {
    stage,
    input: u.input_tokens ?? 0,
    output: u.output_tokens ?? 0,
    cacheWrite: u.cache_creation_input_tokens ?? 0,
    cacheRead: u.cache_read_input_tokens ?? 0,
    searches: u.server_tool_use?.web_search_requests ?? 0,
    fetches: u.server_tool_use?.web_fetch_requests ?? 0,
  };
  ledger.push(row);
  spend(costOf(row));
  currentRun()?.cost(costOf(row), { step: stage, source: "claude" });
}

export function total(rows = ledger) {
  return rows.reduce((a, r) => {
    for (const k of Object.keys(a)) a[k] += r[k];
    return a;
  }, { input: 0, output: 0, cacheWrite: 0, cacheRead: 0, searches: 0, fetches: 0 });
}
export function fmt(rows) {
  const t = total(rows);
  return `${Math.round((t.input + t.cacheRead + t.cacheWrite) / 1000)}k in / ${Math.round(t.output / 1000)}k out, ` +
    `${t.searches} searches, ${t.fetches} fetches, ~$${costOf(t).toFixed(2)}`;
}

export { Anthropic };
