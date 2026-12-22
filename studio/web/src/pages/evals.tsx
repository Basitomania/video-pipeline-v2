import { useEffect, useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { LoaderCircle, Plus } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { EVALS, api, refresh, useEvalCalls, useEvalLines, useEvals, useJobs, type EvalCase, type EvalPart, type EvalRun, type EvalSet, type EvalsData, type Share } from "@/lib/api";
import { ago, many, money, nice, starter } from "@/lib/format";
import { Empty, Loading, Oops, Page, State, Tab } from "@/parts/bits";
import { Part, Sources } from "@/parts/calls";
import { RunButton } from "@/parts/run";

// How good the fact-checker is: lines with known errors among lines that are right, and what it made of them. It is about the
// pipeline, not about one film, so it stands beside Ideas and Runs.
const share = (t: Share) => (t.n ? `${Math.round((100 * t.k) / t.n)}%` : "–"), likely = (r: [number, number]) => `likely ${r.map((x) => Math.round(100 * x)).join(" to ")}%`;
const VERDICT: Record<string, string> = { supported: "called it right", overstated: "called it overstated", unsupported: "said nothing supports it", wrong: "called it wrong", no_claim: "saw nothing to check", "no answer": "left it out of its answer" };
const FROM: Record<string, string> = { planted: "planted", real: "met in a film", missed: "got past the checker", film: "from the film" };

const Score = ({ name, t, range, good }: { name: string; t: Share; range: [number, number]; good: string }) => <div className="rounded-lg bg-card px-5 py-4"><p className="text-[13px] text-muted-foreground">{name}</p><p className="mt-1 text-2xl font-semibold tracking-tight">{share(t)}</p><p className="mt-0.5 text-[13px]">{t.k} of {t.n}, {likely(range)}</p><p className="mt-1 text-[13px] text-muted-foreground">{good}</p></div>;

// ---------------------------------------------------------------- one case, and every answer to it
function Case({ c, r, parts, see }: { c: EvalCase; r: EvalRun; parts: EvalPart[]; see: (p: EvalPart) => void }) {
  const l = r.answers[c.id] ?? [], right = l.filter((x) => x.right).length, bad = c.expect === "flag", all = right === l.length, a = l.find((x) => !x.right) ?? l.find((x) => x.fixed === false) ?? l[0], p = parts.find((x) => x.part === c.part && x.time === l.indexOf(a) + 1), sources = p?.cases[c.id] ?? [];
  return <li className="py-4"><div className="flex flex-wrap items-center gap-x-3 gap-y-1"><State level={!l.length ? "idle" : all ? "ok" : right ? "warn" : "fail"}>{!l.length ? "Not in this run" : l.every((x) => x.verdict === "no answer") ? "Left out of its answer" : `${bad ? (all ? "Caught" : "Missed") : all ? "Left alone" : "False alarm"}${l.length > 1 && !all ? ` ${l.length - right} of ${l.length} times` : ""}`}</State><span className="text-[13px] text-muted-foreground">{[c.id, bad && c.kind, c.from && FROM[c.from], c.moment === "polished" && "after an edit"].filter(Boolean).join(" · ")}</span></div>
    <p className="mt-1.5 max-w-[76ch] break-words">{c.text}</p>{c.was && c.was !== c.text && <p className="mt-1 max-w-[76ch] text-[13px] break-words text-muted-foreground">Before the edit: {c.was}</p>}
    {c.sheet && <p className="mt-1 max-w-[76ch] text-[13px] text-muted-foreground">The research has the same mistake, so only the source itself shows it.</p>}
    {bad && <p className="mt-1 max-w-[76ch] text-[13px]"><span className="text-muted-foreground">What is wrong:</span> {c.wrong}</p>}
    {a && <p className="mt-1 max-w-[76ch] text-[13px] break-words"><span className="text-muted-foreground">The checker:</span> {VERDICT[a.verdict] ?? a.verdict}{a.issue && `. ${a.issue}`}</p>}
    {a?.fixed === false && <p className="mt-1 max-w-[76ch] text-[13px] text-warn">{a.fix ? `Its correction still has the error: ${a.fix}` : "It gave no correction."}</p>}
    {p && <p className="mt-1 max-w-[76ch] text-[13px] text-muted-foreground">{sources.length > 0 ? <>Its sources: <Sources list={sources} />. </> : "It cites no source. "}<button onClick={() => see(p)} className="text-foreground underline underline-offset-2">Tool calls of {c.part}</button></p>}</li>;
}

// The instructions of a run, and what is new in them beside another run's.
function Words({ id, words, than }: { id: string; words: Record<string, string>; than?: string }) {
  const lines = (x?: string) => (x ? (words[x] ?? "").split("\n").map((l) => l.trim()).filter(Boolean) : []), now = lines(id), old = lines(than), added = now.filter((l) => !old.includes(l)), gone = old.filter((l) => !now.includes(l)), moved = !!than && than !== id;
  if (!now.length) return <p className="text-muted-foreground">These instructions were not kept.</p>;
  return <>{moved && <div className="mb-4 space-y-2">{added.map((l, i) => <p key={`a${i}`} className="border-l-2 border-ok pl-3 text-[13px] break-words"><span className="text-ok">New:</span> {l}</p>)}{gone.map((l, i) => <p key={`g${i}`} className="border-l-2 border-fail pl-3 text-[13px] break-words text-muted-foreground"><span className="text-fail">Gone:</span> {l}</p>)}</div>}
    <details><summary className="cursor-pointer text-[13px] text-muted-foreground">All of them, as they were sent</summary><div className="mt-2 max-h-[30rem] overflow-auto rounded-md bg-well p-4 text-[13px] leading-relaxed break-words whitespace-pre-wrap">{words[id]}</div></details></>;
}

function Result({ s, d }: { s: EvalSet; d: EvalsData }) {
  const [at, setAt] = useState(0), [tab, setTab] = useState<"missed" | "alarms" | "fix" | "all">("missed"), r = s.runs[Math.min(at, s.runs.length - 1)], of = (f: (c: EvalCase, l: EvalRun["answers"][string]) => boolean) => s.cases.filter((c) => f(c, r.answers[c.id] ?? []));
  const q = useEvalCalls(r.id), parts = q.data?.parts ?? [], [open, setOpen] = useState<string[]>([]), key = (p: EvalPart) => `${p.part}-${p.time}`, sum = (k: keyof EvalPart["count"]) => parts.reduce((n, p) => n + p.count[k], 0);
  const see = (p: EvalPart) => { setOpen((o) => [...new Set([...o, key(p)])]); requestAnimationFrame(() => document.getElementById(`calls-${key(p)}`)?.scrollIntoView({ block: "start" })); };
  const lists = { missed: of((c, l) => c.expect === "flag" && l.some((x) => !x.flagged)), alarms: of((c, l) => c.expect === "clean" && l.some((x) => x.flagged)), fix: of((_, l) => l.some((x) => x.fixed === false)), all: s.cases }, a = r.against, changed = a ? a.better.length + a.worse.length : 0, kinds = Object.entries(r.score.kinds).sort(([, x], [, y]) => x.k / x.n - y.k / y.n);
  return <>
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Score name="Errors caught" t={r.score.caught} range={r.likely.caught} good="Higher is better" /><Score name="False alarms" t={r.score.alarms} range={r.likely.alarms} good="Good lines it flagged. Lower is better" /><Score name="Corrected rightly" t={r.score.fixed} range={r.likely.fixed} good="Of the errors it caught" />{r.score.opened.n > 0 && <Score name="Checked at the source" t={r.score.opened} range={r.likely.opened} good="Lines whose source it opened. Higher is better" />}</div>
    <p className="mt-3 text-[13px] text-muted-foreground">{[`Run ${ago(r.at)}`, r.times > 1 && `${r.times} times over`, r.part && `only ${r.part}`, money(r.usd), r.model].filter(Boolean).join(" · ")}{r.instructions !== d.now.instructions && <span className="text-warn"> · The instructions have changed since</span>}</p>
    {!r.context && <p className="mt-1 max-w-[76ch] text-[13px] text-muted-foreground">This run got the lines and their facts alone. {s.context ? "The next one also gets what a film’s check does: the script around them, the other facts from the same sources, and whether each quotation is on its page." : "A film’s check also gets the script around them, the other facts from the same sources, and whether each quotation is on its page."}</p>}
    {a && <p className="mt-2 max-w-[76ch]">Beside the run before, {ago(a.at)}: {changed ? `${a.better.length} better, ${a.worse.length} worse. ` : "every case came out the same. "}{changed > 0 && (a.chance ? "So small a difference can be chance: run it three times before you trust it." : "That is unlikely to be chance.")}{changed > 0 && !a.sameContext && " The two were not shown the same script, facts and quotations, so that can be the reason too."}{changed > 0 && <span className="mt-1 block text-[13px] text-muted-foreground">{[a.better.length && `Better: ${a.better.join(", ")}`, a.worse.length && `Worse: ${a.worse.join(", ")}`].filter(Boolean).join(". ")}</span>}</p>}
    {kinds.length > 0 && <section className="mt-9"><h3 className="mb-2 font-medium">Caught, by kind of error</h3><ul className="grid gap-x-10 gap-y-1.5 text-[13px] sm:grid-cols-2">{kinds.map(([k, t]) => <li key={k} className="grid grid-cols-[8rem_1fr_3rem] items-center gap-3"><span>{nice(k)}</span><span className="h-2 rounded-sm bg-muted"><i className={cn("block h-full rounded-sm", t.k === t.n ? "bg-ok" : "bg-warn")} style={{ width: `${(100 * t.k) / t.n}%` }} /></span><span className="text-right text-muted-foreground">{t.k} of {t.n}</span></li>)}</ul></section>}
    <section className="mt-9"><div className="mb-1 flex flex-wrap gap-1"><Tab on={tab === "missed"} pick={() => setTab("missed")} label="Missed" n={lists.missed.length} /><Tab on={tab === "alarms"} pick={() => setTab("alarms")} label="False alarms" n={lists.alarms.length} /><Tab on={tab === "fix"} pick={() => setTab("fix")} label="Bad corrections" n={lists.fix.length} /><Tab on={tab === "all"} pick={() => setTab("all")} label="All" n={lists.all.length} /></div>
      {lists[tab].length ? <ul className="divide-y border-y">{lists[tab].map((c) => <Case key={c.id} c={c} r={r} parts={parts} see={see} />)}</ul> : <p className="py-4 text-muted-foreground">None in this run.</p>}</section>
    <section className="mt-9"><h3 className="font-medium">Tool calls</h3>
      {parts.length > 0 ? <><p className="mt-0.5 mb-3 max-w-[76ch] text-muted-foreground">How it got there: {many(sum("pages"), "page")} asked for, {many(sum("searches"), "search", "searches")} and {many(sum("code"), "piece of code", "pieces of code")}, in order.{!q.data?.whole && " Only the addresses and the words it searched for were kept of this run. From the next run on, what came back and the code are there too."}</p>
        <ul className="space-y-2">{parts.map((p) => <Part key={key(p)} p={p} whole={!!q.data?.whole} name={`${p.part}, ${many(s.batches.find((b) => b.id === p.part)?.lines ?? 0, "line")}${r.times > 1 ? `, time ${p.time}` : ""}`} open={open.includes(key(p))} toggle={() => setOpen((o) => (o.includes(key(p)) ? o.filter((x) => x !== key(p)) : [...o, key(p)]))} />)}</ul></>
        : <p className="mt-0.5 text-muted-foreground">{q.isPending ? "Loading" : q.isError ? q.error.message : "Not kept for this run. They stay on the Mac that ran it."}</p>}</section>
    <section className="mt-9"><h3 className="mb-2 font-medium">The instructions it had</h3><Words id={r.instructions} words={d.words} than={a?.instructions} /></section>
    {s.runs.length > 1 && <section className="mt-9"><h3 className="mb-2 font-medium">Every run</h3><div className="overflow-x-auto"><table className="w-full text-left"><thead className="text-[13px] text-muted-foreground"><tr><th className="py-1.5 pr-4 pl-2 font-normal">When</th><th className="py-1.5 pr-4 font-normal">Caught</th><th className="py-1.5 pr-4 font-normal">False alarms</th><th className="py-1.5 pr-4 font-normal">Instructions</th><th className="py-1.5 pr-4 font-normal">Cost</th><th /></tr></thead>
      <tbody className="divide-y border-y">{s.runs.map((x, i) => <tr key={x.id} className={cn(x === r && "bg-accent/50")}><td className="py-2 pr-4 pl-2 whitespace-nowrap">{ago(x.at)}</td><td className="py-2 pr-4">{share(x.score.caught)}</td><td className="py-2 pr-4">{share(x.score.alarms)}</td><td className="py-2 pr-4 text-[13px] text-muted-foreground">{x.instructions}{x.instructions === d.now.instructions && ", as now"}</td><td className="py-2 pr-4">{money(x.usd)}</td><td className="py-1 pr-2 text-right">{x === r ? <span className="text-[13px] text-muted-foreground">Shown</span> : <Button size="xs" variant="ghost" onClick={() => { setAt(i); setTab("missed"); setOpen([]); }}>Show</Button>}</td></tr>)}</tbody></table></div></section>}
  </>;
}

// ---------------------------------------------------------------- an error you found that the checker let through
function Missed({ d }: { d: EvalsData }) {
  const [open, setOpen] = useState(false), [film, setFilm] = useState(""), [line, setLine] = useState(""), [text, setText] = useState(""), [wrong, setWrong] = useState(""), [kind, setKind] = useState(""), [busy, setBusy] = useState(false), q = useEvalLines(film), [, go] = useLocation();
  const ready = film && line && kind && text.trim().length > 2 && wrong.trim().length > 2, clear = () => { setLine(""); setText(""); setWrong(""); setKind(""); };
  const save = async () => { if (!ready || busy) return; setBusy(true); try { const r = await api<{ set: string; id: string }>("/evals/missed", "POST", { film, line, text, wrong, kind }); await refresh(EVALS); toast.success(`Added to the ${r.set} set`); setOpen(false); clear(); go(`/evals/${r.set}`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } };
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="outline"><Plus />Add a missed error</Button></DialogTrigger><DialogContent className="sm:max-w-[560px]"><DialogHeader><DialogTitle>Add an error the checker missed</DialogTitle><DialogDescription>These are the most valuable cases, because they are real. The lines around it go in as well, as good ones. Your film is not changed.</DialogDescription></DialogHeader>
    <form id="missed" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="grid gap-1.5"><Label htmlFor="ev-film">Film</Label><Select value={film} onValueChange={(v) => { setFilm(v); clear(); }}><SelectTrigger id="ev-film" className="w-full"><SelectValue placeholder="Choose a film" /></SelectTrigger><SelectContent>{d.films.map((f) => <SelectItem key={f} value={f}>{f}</SelectItem>)}</SelectContent></Select></div>
      {film && <div className="grid gap-1.5"><Label htmlFor="ev-line">Line</Label><Select value={line} onValueChange={(v) => { setLine(v); setText(q.data?.find((l) => l.id === v)?.text ?? ""); }}><SelectTrigger id="ev-line" className="w-full min-w-0 [&>span]:truncate"><SelectValue placeholder={q.isPending ? "Loading" : "Choose the line"} /></SelectTrigger><SelectContent className="max-w-[32rem]">{q.data?.map((l) => <SelectItem key={l.id} value={l.id}>{l.id}: {l.text.length > 70 ? `${l.text.slice(0, 70)}…` : l.text}</SelectItem>)}</SelectContent></Select></div>}
      {line && <><div className="grid gap-1.5"><Label htmlFor="ev-text">The line with the error in it</Label><Textarea id="ev-text" rows={3} value={text} maxLength={1200} onChange={(e) => setText(e.target.value)} /><p className="text-[13px] text-muted-foreground">If you corrected the film already, put the wrong wording back here.</p></div>
        <div className="grid gap-1.5"><Label htmlFor="ev-wrong">What is wrong</Label><Input id="ev-wrong" value={wrong} maxLength={300} onChange={(e) => setWrong(e.target.value)} placeholder="It was signed in 1901, not 1902" /></div>
        <div className="grid gap-1.5"><Label htmlFor="ev-kind">Kind of error</Label><Select value={kind} onValueChange={setKind}><SelectTrigger id="ev-kind" className="w-full"><SelectValue placeholder="Choose one" /></SelectTrigger><SelectContent>{d.kinds.map((k) => <SelectItem key={k} value={k}>{nice(k)}</SelectItem>)}</SelectContent></Select></div></>}</form>
    <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" form="missed" disabled={!ready || busy}>{busy && <LoaderCircle className="animate-spin" />}Add it</Button></DialogFooter></DialogContent></Dialog>;
}

export function Evals() {
  const q = useEvals(), { data: jobs } = useJobs(), { set } = useParams<{ set?: string }>();
  useEffect(() => { document.title = "Evals · Studio"; return () => { document.title = "Studio"; }; }, []);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const d = q.data, s = d.sets.find((x) => x.name === set) ?? d.sets.find((x) => !x.aside) ?? d.sets[0], job = jobs?.find((j) => j.project === EVALS && ["queued", "running"].includes(j.state)), twice = !!s && !!jobs?.some((j) => j.project === EVALS && j.by && j.state === "running" && j.params.set === s.name); // run now, it would be paid for twice
  return <Page title="Evals" note="How good the fact-checker is. It gets lines with known errors among lines that are right, and is scored on what it catches and on what it flags for nothing." actions={<Missed d={d} />}>
    {!s ? <Empty title="No sets yet">Add an error the checker missed, and the first set is made from it.</Empty> : <>
      {d.sets.length > 1 && <div className="mb-5 flex flex-wrap gap-1">{d.sets.map((x) => <Button key={x.name} asChild size="sm" variant={x === s ? "secondary" : "ghost"}><Link href={`/evals/${x.name}`} aria-current={x === s ? "page" : undefined}>{nice(x.name)}{x.aside && <span className="text-muted-foreground"> kept aside</span>}</Link></Button>)}</div>}
      {s.broken ? <p className="whitespace-pre-wrap text-fail">{s.broken}</p> : <>
        <div className="mb-8 flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1 basis-80"><p className="max-w-[72ch]">{s.about}</p><p className="mt-1 text-[13px] text-muted-foreground">{many(s.cases.filter((c) => c.expect === "flag").length, "error")} among {many(s.cases.filter((c) => c.expect === "clean").length, "good line")}{job && <>. {job.label}{job.by && `, started ${starter(job.by)}`}: <Link href={`/runs/${job.id}`} className="text-foreground underline underline-offset-2">see the log</Link></>}</p></div>
          <div className="flex flex-wrap gap-2"><RunButton project={EVALS} action="run-eval" params={{ set: s.name }} disabled={twice} variant={s.aside || s.runs.length ? "outline" : "default"}>{twice ? "Running" : s.runs.length ? "Run it again" : "Run it"}</RunButton><RunButton project={EVALS} action="run-eval" params={{ set: s.name, repeat: 3 }} disabled={twice} variant="ghost">Run it three times</RunButton></div></div>
        {s.runs.length ? <Result key={s.name} s={s} d={d} /> : <><Empty title="Not run yet">You see the price first. Until then, these are the cases it would get.</Empty><ul className="mt-8 divide-y border-y">{s.cases.filter((c) => c.expect === "flag").map((c) => <li key={c.id} className="py-3"><p className="text-[13px] text-muted-foreground">{[c.id, c.kind, c.from && FROM[c.from]].filter(Boolean).join(" · ")}</p><p className="mt-0.5 max-w-[76ch]">{c.text}</p><p className="mt-0.5 max-w-[76ch] text-[13px] text-muted-foreground">{c.wrong}</p></li>)}</ul></>}</>}</>}
  </Page>;
}
