// What was sent to Claude, word for word, and what came back: projects/<p>/runs/requests/<run>/. It stays on this Mac (runs/ is
// in no Git repository) and holds no key. Read by the Studio, to see why a step did what it did and what to ask differently.
//
//   index.jsonl             one line per request: stage, step, when, model, effort, cost, time, and the line of code that wrote it
//   001-outline.json        the whole of it: instructions, question, answer, and every tool it used with what came back (`searches`, calls.mjs)
//   001-editor-look-1.1.jpg the pictures that went with it; only the last KEEP runs with pictures hold on to theirs
//
// With $SHOW_REQUESTS=<folder> a request is written there and never sent: the program then waits for an answer that does not come,
// and ends. That is how script-agent/requests.mjs shows what a step would ask today.
import fs from "node:fs";
import path from "node:path";
import { currentRun } from "./runlog.mjs";

const KEEP = 3;
export const SHOW = process.env.SHOW_REQUESTS || null;
export const NOW = "_now"; // the folder of requests that were rebuilt, not sent
const home = (project) => path.join(project, "runs", "requests");

// Which step of the script agent (tools/lib/agent.mjs), or which other tool, a stage belongs to.
const STEP = [[/^research/, "research"], [/^facts/, "facts"], [/^outline/, "outline"], [/^gaps/, "gaps"], [/^write/, "draft"], [/^(check|recheck|revise|lines)/, "check"], [/^polish/, "polish"], [/^story/, "story"], [/^film/, "film"], [/^scenes/, "scenes"],
  [/^continuity/, "continuity"], [/^board/, "board"], [/^target/, "target"], [/^onscreen/, "onscreen"], [/^package/, "package"], [/^editor/, "editor"], [/^news/, "news"], [/^shorts/, "shorts"], [/^ideas/, "ideas"], [/^eval/, "eval"]];
export const stepOf = (stage) => STEP.find(([re]) => re.test(stage))?.[1] ?? "other";

// The line that wrote the request, so that you know where to change it.
export function writtenAt() {
  const l = new Error().stack.split("\n").slice(1).filter((x) => !/ at (async )?call /.test(x)).map((x) => x.match(/(tools\/[\w/-]+\.mjs):(\d+)/)).find((m) => m && !/lib\/requests|script-agent\/lib\.mjs/.test(m[1]));
  return l ? `${l[1]}:${l[2]}` : "";
}

let n = 0;
// Call it as the request goes out; then .done({ answer, ... }) or .failed(error) on what it returns. Never stops the request itself.
export function keepRequest({ stage, from, model, effort, system, messages, tools, form }) {
  const run = currentRun(), dir = SHOW ?? (run ? path.join(path.dirname(run.file), "requests", run.run) : null); if (!dir) return { done() {}, failed() {} };
  const id = `${String(++n).padStart(3, "0")}-${stage.replace(/[^\w-]/g, "_")}`, t0 = Date.now(); let pictures = 0;
  const part = (b) => { if (b.type !== "image") return { text: b.text ?? "" }; const name = `${id}.${++pictures}.jpg`; fs.writeFileSync(path.join(dir, name), Buffer.from(b.source.data, "base64")); return { picture: name }; };
  const write = (more) => {
    const head = { id, stage, step: stepOf(stage), at: new Date(t0).toISOString(), from, model, effort, sent: !SHOW, pictures, chars: system.length + body.question.reduce((a, b) => a + (b.text?.length ?? 0), 0), ...more.head };
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ ...head, ...body, ...more.body }, null, 1)); fs.appendFileSync(path.join(dir, "index.jsonl"), `${JSON.stringify(head)}\n`);
  };
  let body; const safe = (fn) => { try { fn(); } catch (e) { console.log(`  (this request could not be kept: ${e.message})`); } };
  safe(() => {
    const blocks = messages.flatMap((m, i) => [...(i ? [{ text: m.role === "assistant" ? "[its first answer]" : "[asked again]" }] : []), ...(typeof m.content === "string" ? [{ type: "text", text: m.content }] : m.role === "assistant" ? m.content.filter((b) => b.type === "text") : m.content)]);
    fs.mkdirSync(dir, { recursive: true }); if (!SHOW && blocks.some((b) => b.type === "image")) tidy(path.dirname(dir), path.basename(dir));
    body = { system, question: blocks.map((b) => (b.type ? part(b) : b)), tools: (tools ?? []).map((t) => `${t.name}${t.max_uses ? `, up to ${t.max_uses} times` : ""}${t.max_content_tokens ? `, the first ${t.max_content_tokens.toLocaleString("en-US")} tokens of a page` : ""}`), form: form ?? null };
    if (SHOW) write({ head: {}, body: {} });
  });
  return { done: ({ answer, searches, usd, ms }) => body && safe(() => write({ head: { ms, usd }, body: { answer, searches } })), failed: (e, usd, searches) => body && safe(() => write({ head: { ms: Date.now() - t0, usd, error: String(e?.message ?? e).slice(0, 600) }, body: { searches } })) };
}
// Pictures are large: only the last few runs that sent some keep theirs.
function tidy(root, mine) {
  const dirs = fs.readdirSync(root).filter((d) => d !== NOW && !d.startsWith(".") && d !== mine && fs.statSync(path.join(root, d)).isDirectory()).sort().reverse(); let seen = 1;
  for (const d of dirs) { const l = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".jpg")); if (l.length && ++seen > KEEP) for (const f of l) fs.rmSync(path.join(root, d, f)); }
}

// ---------------------------------------------------------------- reading them
const heads = (dir) => { const f = path.join(dir, "index.jsonl"); return fs.existsSync(f) ? fs.readFileSync(f, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [{ run: path.basename(dir), ...JSON.parse(l) }]; } catch { return []; } }) : []; };
// { sent: newest first, now: as rebuilt, in order of the steps, nowAt }
export function requestsOf(project) {
  const root = home(project), dirs = fs.existsSync(root) ? fs.readdirSync(root).filter((d) => !d.startsWith(".")) : [], order = STEP.map(([, s]) => s), now = heads(path.join(root, NOW)).sort((a, b) => order.indexOf(a.step) - order.indexOf(b.step) || a.at.localeCompare(b.at));
  return { sent: dirs.filter((d) => d !== NOW).flatMap((d) => heads(path.join(root, d))).sort((a, b) => b.at.localeCompare(a.at)), now, nowAt: now[0]?.at ?? null };
}
export function requestOf(project, run, id) {
  if (!/^[\w-]+$/.test(run) || !/^\d{3,}-[\w-]+$/.test(id)) return null; const f = path.join(home(project), run, `${id}.json`); if (!fs.existsSync(f)) return null;
  const d = JSON.parse(fs.readFileSync(f, "utf8")), dir = path.join(home(project), run); return { run, ...d, question: d.question.map((b) => (b.picture && !fs.existsSync(path.join(dir, b.picture)) ? { gone: true } : b)) };
}
