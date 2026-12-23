import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import type { EvalPart, SourceState, ToolCall } from "@/lib/api";
import { many, money, took } from "@/lib/format";
import { soughtIn } from "@/lib/lines";
import { Notes, State } from "@/parts/bits";
import { Marked } from "@/parts/log";

// The tools Claude used on the way to an answer, in order, each with what came back (tools/lib/calls.mjs).
const WHY: Record<string, string> = { url_not_allowed: "the site does not allow it", url_not_accessible: "the address did not answer", max_uses_exceeded: "it had no pages left", too_many_requests: "too many requests at once", unsupported_content_type: "not a kind of page it can read", content_too_large: "too large", url_not_in_prior_context: "it was never given that address", url_too_long: "the address is too long", invalid_tool_input: "the address was not a valid one", unavailable: "the tool was down", execution_time_exceeded: "it took too long", stopped: "it ended with an error" };
const code = (c: ToolCall) => /code_execution/.test(c.tool), site = (u: string) => u.replace(/^https?:\/\/(www\.)?/, "");
const Link = ({ url, children }: { url: string; children?: string }) => (/^https?:\/\//.test(url) ? <a href={url} target="_blank" rel="noreferrer" className="[overflow-wrap:anywhere] underline decoration-border underline-offset-2 hover:decoration-current">{children || site(url)}</a> : <span className="[overflow-wrap:anywhere]">{children || url}</span>);
// What Claude ran and what it printed are one box with two halves: the code on a lighter strip behind a ">", the output
// under it in quieter text, with the words the code was looking for marked.
const Ran = ({ c }: { c: ToolCall }) => <div className="mt-2 overflow-hidden rounded-md border text-xs">
  <div className="grid max-h-80 grid-cols-[1rem_minmax(0,1fr)] overflow-auto bg-secondary p-3"><span aria-hidden className="font-mono text-muted-foreground select-none">&gt;</span><pre aria-label="The code" className="font-mono whitespace-pre-wrap [overflow-wrap:anywhere]">{c.code!.trim()}</pre></div>
  {c.out ? <pre aria-label="What it printed" tabIndex={0} className="max-h-80 overflow-auto border-t bg-well p-3 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] text-muted-foreground"><Marked text={c.out.trim()} words={soughtIn(c.code!)} /></pre> : <p className="border-t bg-well p-3 text-muted-foreground">{c.hidden ? "What it printed came back locked: Claude can read it, we cannot." : "It printed nothing."}</p>}
  {c.err && <pre aria-label="Its error" className="max-h-80 overflow-auto border-t border-l-2 border-l-fail bg-fail/12 p-3 font-mono whitespace-pre-wrap [overflow-wrap:anywhere] text-fail">{c.err.trim()}</pre>}</div>;

function Result({ c }: { c: ToolCall }) {
  if (!c.state) return null;
  if (c.state === "failed") return <p className="mt-0.5 text-fail">{code(c) ? "Failed" : "Did not open"}: {WHY[c.error ?? ""] ?? c.error}</p>;
  if (c.state === "none") return <p className="mt-0.5 text-warn">No result came back</p>;
  if (c.tool === "web_fetch") return <><p className="mt-0.5 text-faint">{c.words == null ? "It came as a file, such as a PDF" : `${c.words.toLocaleString("en")} words came back`}{c.cut && ", and the page may go on after that"}</p>{c.start && <p className="mt-0.5 line-clamp-2 break-words text-muted-foreground">{c.start}</p>}</>;
  if (c.found) return c.found.length ? <details className="mt-0.5"><summary className="cursor-pointer text-muted-foreground">{many(c.found.length, "result")}</summary><ul className="mt-1 space-y-1">{c.found.map((f, i) => <li key={i}><Link url={f.url}>{f.title}</Link></li>)}</ul></details> : <p className="mt-0.5 text-muted-foreground">Nothing found</p>;
  return null;
}
function Row({ c }: { c: ToolCall }) {
  const lines = c.code?.split("\n").length ?? 0;
  return <li className={cn("grid grid-cols-[2rem_minmax(0,1fr)] py-2 text-[13px] text-body", c.by && "ml-8 max-md:ml-4")}><span className="text-faint tabular-nums">{c.n}</span><div className="min-w-0">
    {code(c) ? c.code ? <details><summary className="cursor-pointer"><span className="font-medium text-foreground">Ran code</span> <span className="text-faint">{many(lines, "line")}</span></summary><Ran c={c} /></details> : <><span className="font-medium text-foreground">Ran code</span> <span className="text-faint">not kept</span></>
      : <p className="break-words"><span className="font-medium text-foreground">{c.tool === "web_fetch" ? "Opened" : c.tool === "web_search" ? "Searched for" : c.tool}</span> {c.tool === "web_fetch" ? <>{c.title && `${c.title}, `}<Link url={c.what} /></> : c.what}</p>}
    <Result c={c} /></div></li>;
}
export const Calls = ({ list }: { list: ToolCall[] }) => <ol className="divide-y">{list.map((c, i) => <Row key={i} c={{ ...c, n: c.n ?? i + 1 }} />)}</ol>;

// What became of the pages a line rests on.
const SAYS: Record<SourceState["state"], string> = { opened: "opened", failed: "did not open", asked: "asked for", never: "never asked for" };
export const Sources = ({ list }: { list: SourceState[] }) => <>{list.map((s, i) => <span key={s.id}>{i > 0 && ", "}<Link url={s.url}>{s.id}</Link> <span className={cn(s.state === "failed" && "text-warn")}>{SAYS[s.state]}{s.call && ` (call ${s.call})`}</span></span>)}</>;

// One part of an eval: what it did, and the habits worth knowing.
export function Part({ p, name, whole, open, toggle }: { p: EvalPart; name: string; whole: boolean; open: boolean; toggle: () => void }) {
  const [every, setEvery] = useState(false), n = p.habits.filter((h) => h.level !== "info").length, shown = every ? p.calls : p.calls.filter((c) => !code(c)).map((c) => ({ ...c, by: undefined }));
  return <li id={`calls-${p.part}-${p.time}`} className="scroll-mt-6 rounded-lg bg-card"><button onClick={toggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-2.5 text-left"><ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} /><span className="min-w-0 flex-1"><span className="font-medium">{name}</span><span className="block text-[13px] text-muted-foreground">{[many(p.count.pages, "page"), many(p.count.searches, "search", "searches"), many(p.count.code, "piece of code", "pieces of code"), took(p.ms), money(p.usd)].filter(Boolean).join(" · ")}</span></span>{n > 0 && <State level={p.habits.some((h) => h.level === "fail") ? "fail" : "warn"}>{many(n, "warning")}</State>}</button>
    {open && <div className="border-t px-4 py-4">{p.habits.length > 0 && <div className="mb-4 max-w-[76ch]"><Notes list={p.habits.map((h) => ({ level: h.level, text: `${h.text}${h.cases.length ? `. ${h.cases.map((c) => c.split("/")[1]).join(", ")}` : ""}` }))} /></div>}
      {p.count.code > 0 && whole && <label className="mb-2 flex w-fit cursor-pointer items-center gap-2 text-[13px]"><input type="checkbox" checked={every} onChange={(e) => setEvery(e.target.checked)} className="size-4 accent-current" />Show the code it ran</label>}
      {shown.length ? <Calls list={shown} /> : <p className="text-[13px] text-muted-foreground">It opened no page and searched for nothing.</p>}</div>}</li>;
}
