import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "cn";
import { useRequest, useRequests, type Asked, type AskedWhole } from "@/lib/api";
import { ago, many, money, took } from "@/lib/format";
import { CopyButton } from "@/parts/bits";
import { RunButton } from "@/parts/run";

// What a step asked Claude, word for word, and what came back. A request that was sent is told apart from one that was only
// rebuilt from today's instructions: the second is what the step would ask now, not what it asked then.
const size = (n: number) => (n < 1000 ? `${n} characters` : `${Math.round(n / 1000).toLocaleString("en")},000 characters`);
const Words = ({ text }: { text: string }) => <div className="text-[13px] leading-relaxed break-words whitespace-pre-wrap">{text}</div>;
const pretty = (t: string) => { try { return JSON.stringify(JSON.parse(t), null, 2); } catch { return t; } };

// The instructions are read in full; the material that goes with them (<facts> ... </facts>) is long, so it is folded away.
function Question({ text }: { text: string }) {
  const parts: { tag?: string; text: string }[] = []; let at = 0;
  for (const m of text.matchAll(/<([a-z_]+)>\n([\s\S]*?)\n<\/\1>/g)) { if (m.index > at) parts.push({ text: text.slice(at, m.index) }); parts.push({ tag: m[1], text: m[2] }); at = m.index + m[0].length; }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return <>{parts.filter((p) => p.text.trim()).map((p, i) => p.tag ? <details key={i} className="my-2 rounded-md border bg-background"><summary className="cursor-pointer px-3 py-1.5 text-[13px]"><span className="font-medium">{p.tag}</span> <span className="text-muted-foreground">{size(p.text.length)}</span></summary><div className="max-h-[28rem] overflow-auto border-t px-3 py-2"><Words text={pretty(p.text)} /></div></details> : <Words key={i} text={p.text.trim()} />)}</>;
}

const Head = ({ name, copy }: { name: string; copy?: string }) => <div className="mt-5 mb-1.5 flex items-center justify-between first:mt-0"><h4 className="font-medium">{name}</h4>{copy && <CopyButton text={copy} />}</div>;
function Whole({ slug, r }: { slug: string; r: AskedWhole }) {
  const words = r.question.map((b) => b.text ?? (b.picture ? `[picture ${b.picture}]` : "[picture]")).join("\n\n"), gone = r.question.some((b) => b.gone);
  return <div className="border-t px-4 py-4">
    <p className="mb-4 text-[13px] text-muted-foreground">{[r.model, `effort: ${r.effort}`, r.from && `written in ${r.from}`].filter(Boolean).join(" · ")}</p>
    <Head name="Instructions" copy={r.system} /><Words text={r.system} />
    <Head name="Question" copy={words} /><div className="space-y-2">{r.question.map((b, i) => b.picture ? <a key={i} href={`/media/project/${slug}/runs/requests/${r.run}/${b.picture}`} target="_blank" rel="noreferrer" className="block"><img loading="lazy" src={`/media/project/${slug}/runs/requests/${r.run}/${b.picture}`} alt={`Picture ${i + 1} that was sent`} className="max-h-60 max-w-full rounded-md bg-well" /></a> : b.text ? <Question key={i} text={b.text} /> : null)}</div>
    {gone && <p className="mt-2 text-[13px] text-muted-foreground">Pictures went with this question. Only the last three checks keep theirs, because they are large.</p>}
    {r.tools.length > 0 && <><Head name="What it could use" /><Words text={r.tools.join("\n")} /></>}
    {!!r.form && <details className="mt-4"><summary className="cursor-pointer text-[13px] text-muted-foreground">The form the answer had to take</summary><pre className="mt-2 max-h-96 overflow-auto rounded-md bg-well p-3 text-xs">{JSON.stringify(r.form, null, 2)}</pre></details>}
    {!!r.searches?.length && <><Head name="What it looked up" /><ul className="space-y-1 text-[13px]">{r.searches.map((s, i) => <li key={i} className="break-words">{s.tool === "web_fetch" ? "Opened" : "Searched"}: {s.what}</li>)}</ul></>}
    <Head name="Answer" copy={r.answer} />{r.error ? <p className="text-[13px] text-fail">It stopped: {r.error}</p> : r.answer ? <div className="max-h-[36rem] overflow-auto rounded-md bg-well p-3"><Words text={pretty(r.answer)} /></div> : <p className="text-[13px] text-muted-foreground">None: this was rebuilt, not sent.</p>}
  </div>;
}

function Row({ slug, r, name }: { slug: string; r: Asked; name: string }) {
  const [open, set] = useState(false), q = useRequest(slug, r.run, r.id, open);
  return <li className="rounded-lg bg-card"><button onClick={() => set(!open)} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-2.5 text-left"><ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-90")} /><span className="min-w-0 flex-1"><span className="font-medium">{name}</span><span className="block text-[13px] text-muted-foreground">{[r.sent ? `sent ${ago(r.at)}` : `rebuilt ${ago(r.at)}, not sent`, size(r.chars), r.pictures && many(r.pictures, "picture"), took(r.ms), r.usd != null && money(r.usd)].filter(Boolean).join(" · ")}</span></span>{r.error && <span className="text-[13px] text-fail">Stopped</span>}</button>
    {open && (q.data ? <Whole slug={slug} r={q.data} /> : <p className="border-t px-4 py-3 text-[13px] text-muted-foreground">{q.isError ? q.error.message : "Loading"}</p>)}</li>;
}

const KINDS: [RegExp, string][] = [[/^check/, "Fact-check"], [/^revise/, "Rewrite what was stopped"], [/^recheck/, "Check the rewrites"], [/^polish-check/, "Check the polish"], [/^polish/, "Polish"], [/^write/, "First draft"], [/^gaps/, "Look up what is missing"], [/^scenes/, "Plan the shots"], [/^onscreen/, "Read what is on screen"], [/^film-read/, "Read what was found"], [/^film/, "What to look for"],
  [/^story-outline/, "Check the outline"], [/^story-view/, "Read it as a viewer"], [/^story-sort/, "Compare with the facts"], [/^story-research/, "Look up what is missing"], [/^story-fix/, "Write it in"], [/^story-check/, "Check what was written in"], [/^editor-look/, "Look at the shots"], [/^editor-cut/, "Second look, at the whole"]];
const called = (stage: string) => { const k = KINDS.find(([re]) => re.test(stage))?.[1], part = stage.match(/-(C\d+)(?:-(\d+))?/), n = stage.match(/^editor-look-(\d+)/)?.[1]; return k ? `${k}${part ? `, chapter ${part[1].slice(1)}${part[2] ? `, part ${part[2]}` : ""}` : n ? `, part ${n}` : ""}` : stage.replace(/^./, (c) => c.toUpperCase()); };

export function Requests({ slug, step }: { slug: string; step: string }) {
  const { data } = useRequests(slug), [old, setOld] = useState(false); if (!data) return null;
  const mine = data.sent.filter((r) => r.step === step), last = mine[0]?.run, latest = mine.filter((r) => r.run === last).reverse(), before = mine.filter((r) => r.run !== last), now = data.now.filter((r) => r.step === step);
  const list = (l: Asked[]) => <ul className="space-y-2">{l.map((r) => <Row key={`${r.run}${r.id}`} slug={slug} r={r} name={called(r.stage)} />)}</ul>;
  return <section className="mt-12 border-t pt-7"><div className="flex flex-wrap items-start justify-between gap-3"><div><h2>What Claude was asked</h2><p className="mt-0.5 max-w-[68ch] text-muted-foreground">{latest.length ? "The last time this step ran, word for word, with the answer." : "Not kept for this film: this step ran before the requests were saved. From its next run on they are."}</p></div>
      <RunButton project={slug} action="show-requests" variant="outline" size="sm">{data.nowAt ? "Rebuild them again" : "Show what it would ask today"}</RunButton></div>
    {latest.length > 0 && <div className="mt-4">{list(latest)}</div>}
    {before.length > 0 && <button onClick={() => setOld(!old)} className="mt-3 text-[13px] text-muted-foreground underline underline-offset-2">{old ? "Hide the earlier runs" : `${many(before.length, "request")} from earlier runs`}</button>}{old && <div className="mt-3">{list(before)}</div>}
    {now.length > 0 && <div className="mt-6"><h3 className="font-medium">What it would ask today</h3><p className="mt-0.5 mb-3 max-w-[68ch] text-[13px] text-muted-foreground">Rebuilt for free from today’s instructions and the film’s files as they are now. Nothing was sent, so there is no answer, and it may differ from what was asked when the film was made. Change an instruction, rebuild, and see the difference here before paying for it.</p>{list(now)}</div>}
  </section>;
}
