import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "wouter";
import { RotateCw, Square } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, onLog, useJobs, usePast, useProjects, useProject, type Job, type Run } from "@/lib/api";
import { ago, many, money, place, size, starter, took, tool } from "@/lib/format";
import { CopyButton, Empty, Loading, Notes, State } from "@/parts/bits";
import { LogLine } from "@/parts/log";
import { readLog } from "@/lib/lines";
import { useRun } from "@/parts/run";

export const jobLevel = { queued: "idle", running: "live", done: "done", failed: "fail", stopped: "warn" } as const;
const WORD = { queued: "Waiting", running: "Running", done: "Done", failed: "Failed", stopped: "Stopped" };

// The tool's own output as it is written. A line that rewrites itself (a progress counter) shows only its last state.
function Log({ job }: { job: Job }) {
  const [text, setText] = useState(""), [find, setFind] = useState(""), box = useRef<HTMLDivElement>(null), stick = useRef(true);
  useEffect(() => {
    let end = 0, live = true, loading = true, again = false; setText(""); stick.current = true;
    const load = async () => { loading = true; const r = await api<{ text: string; end: number }>(`/jobs/${job.id}/log`).catch(() => null); loading = false; if (!live || !r) return; end = r.end; setText(r.text); if (again) { again = false; void load(); } };
    void load();
    const off = onLog((l) => { if (l.id !== job.id) return; if (loading) { again = true; return; } if (l.from === end) { end = l.end; setText((t) => (t + l.text).slice(-600_000)); } else if (l.end > end) void load(); });
    return () => { live = false; off(); };
  }, [job.id, job.startedAt]);
  useEffect(() => { const b = box.current; if (b && stick.current) b.scrollTop = b.scrollHeight; }, [text]);
  const lines = text.split("\n").map((l) => l.replace(/\r+$/, "").split("\r").at(-1)!).filter((l, i, a) => l.trim() || (i > 0 && a[i - 1].trim())), shown = readLog(lines, !find).filter((r) => !find || r.raw.toLowerCase().includes(find.toLowerCase()));
  return (
    <div className="flex min-h-0 flex-1 flex-col"><div className="flex items-center gap-2 pb-2"><Input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find in this log" aria-label="Find in this log" className="h-8 max-w-64" />{find && <span className="text-[13px] text-muted-foreground">{many(shown.length, "line")}</span>}<span className="ml-auto" /><CopyButton text={text} label="Copy the log" /></div>
      <div ref={box} onScroll={(e) => { const b = e.currentTarget; stick.current = b.scrollHeight - b.scrollTop - b.clientHeight < 40; }} tabIndex={0} className="min-h-40 flex-1 overflow-auto rounded-lg bg-well p-4 font-mono text-[12.5px] leading-[1.65] text-body">
        {shown.length ? shown.map((r, i) => <LogLine key={i} row={r} find={find} />) : <span className="text-muted-foreground">{find ? "No line has that." : job.state === "queued" ? "Waiting for the job before it." : "No output yet."}</span>}</div></div>
  );
}

function Detail({ job }: { job: Job }) {
  const run = useRun(), on = ["running", "queued"].includes(job.state), ms = job.startedAt ? new Date(job.endedAt ?? Date.now()).getTime() - new Date(job.startedAt).getTime() : null, [, tick] = useState(0);
  useEffect(() => { if (job.state !== "running") return; const t = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(t); }, [job.state]);
  return (
    <div className="flex h-full min-h-0 flex-col px-7 pt-6 pb-5"><header className="mb-4 flex flex-wrap items-start justify-between gap-4"><div><h1>{job.label}</h1><p className="mt-1 flex flex-wrap items-center gap-x-3 text-muted-foreground"><State level={jobLevel[job.state]}>{WORD[job.state]}{job.state === "running" && job.progress ? ` ${job.progress.done} of ${job.progress.of}` : ""}</State><Link href={place(job.project).to} className="underline-offset-2 hover:underline">{place(job.project).name}</Link><span>{ago(job.queuedAt)}</span>{ms != null && <span>{took(ms)}</span>}{job.by && <span>started {starter(job.by)}</span>}{!!job.cost && <span>{money(job.cost)}{on ? " so far" : ""}</span>}{job.approved && <span>you approved {job.approved.usd != null ? `${job.approved.about ? "up to " : ""}${money(job.approved.usd)}` : size(job.approved.mb ?? 0)}</span>}</p></div>
      {job.by ? on && <span className="text-[13px] text-muted-foreground">Stop it where it was started</span> : on ? <Button variant="outline" onClick={async () => { try { await api(`/jobs/${job.id}/stop`, "POST", {}); } catch (e) { toast.error((e as Error).message); } }}><Square />{job.state === "queued" ? "Take it out of the line" : "Stop"}</Button> : <Button variant="outline" onClick={() => void run(job.project, job.action, job.params)}><RotateCw />Run it again</Button>}</header>
      {job.error && !on && <div className="mb-4 rounded-lg bg-card px-4 py-3"><Notes list={[{ level: job.state === "failed" ? "fail" : "warn", text: job.error.split("\n").slice(-2).join(" ") }]} /></div>}<Log key={job.id} job={job} /></div>
  );
}

// What an eval was run on. For a film's tools the name says enough.
const on = (r: Run) => { const after = (k: string) => (r.argv.includes(k) ? r.argv[r.argv.indexOf(k) + 1] ?? "" : ""); return r.tool === "eval-fact-check" ? [after("--set"), after("--batch").replaceAll(",", " and ")].filter(Boolean).join(", ") : ""; };
// Everything the tools logged for one film, or for the evals or the ideas, from the Studio and from the command line alike.
const Past = ({ name, spent, left = [], runs }: { name: string; spent: number; left?: string[]; runs: Run[] }) => {
  const [open, setOpen] = useState<string | null>(null);
  return <div className="overflow-auto px-7 pt-6 pb-10"><h1>Past runs of {name}</h1><p className="mt-1 text-muted-foreground">Every tool, whether started here, by Claude or in a terminal. {money(spent)} spent{left.length ? `, not counting ${left.join(", ")}` : ""}.</p>
    <table className="mt-5 w-full"><thead><tr className="text-left text-[13px] text-muted-foreground"><th className="py-2 font-normal">What</th><th className="font-normal">How it went</th><th className="font-normal">When</th><th className="text-right font-normal">Took</th><th className="pl-4 text-right font-normal">Cost</th></tr></thead><tbody className="divide-y border-y">{runs.map((r: Run) => <tr key={r.run} className={cn(r.notes.length && "hover:bg-card")} onClick={() => r.notes.length && setOpen(open === r.run ? null : r.run)}><td className="py-2 pr-4 align-top">{tool(r.tool)}{on(r) && <span className="block text-[13px] text-muted-foreground">{on(r)}</span>}</td><td className="py-2 pr-4 align-top"><State level={r.status === "ok" ? "done" : r.status === "failed" ? "fail" : "idle"}>{r.status === "ok" ? "Done" : r.status === "failed" ? "Failed" : "Cut off or still running"}</State>{r.notes.length > 0 && <button className="ml-3 text-[13px] text-muted-foreground underline underline-offset-2" aria-expanded={open === r.run}>{r.notes.length} {r.notes.length === 1 ? "note" : "notes"}</button>}{open === r.run && <div className="mt-2 pb-2"><Notes list={r.notes.map((n) => ({ level: n.level, text: `${n.step ? `${n.step}: ` : ""}${n.text}` }))} /></div>}</td><td className="py-2 pr-4 align-top whitespace-nowrap text-muted-foreground">{ago(r.t)}</td><td className="py-2 text-right align-top whitespace-nowrap text-muted-foreground">{took(r.ms)}</td><td className="py-2 pl-4 text-right align-top text-muted-foreground">{r.cost ? money(r.cost) : ""}</td></tr>)}</tbody></table></div>;
};
function FilmPast({ slug }: { slug: string }) { const { data: p } = useProject(slug); return p ? <Past name={slug} spent={p.spent.total} left={p.spent.notCounted} runs={p.runs} /> : <Loading />; }
function OtherPast({ slug }: { slug: string }) { const { data: p } = usePast(slug); return p ? <Past name={place(slug).name} spent={p.spent} runs={p.runs} /> : <Loading />; }
const OTHERS = ["_evals", "_ideas"];

export function Runs() {
  const { id } = useParams<{ id?: string }>(), { data: jobs } = useJobs(), { data: all } = useProjects(); if (!jobs) return <Loading />;
  const past = id?.startsWith("past-") ? id.slice(5) : null, job = past ? null : jobs.find((j) => j.id === id) ?? jobs.find((j) => j.state === "running" && !j.by) ?? jobs.find((j) => j.state === "running") ?? jobs[0];
  const link = (to: string, on: boolean, children: React.ReactNode) => <Link key={to} href={to} aria-current={on || undefined} className={cn("block rounded-md px-3 py-2", on ? "bg-accent" : "hover:bg-accent/60")}>{children}</Link>;
  return (
    <div className="flex min-h-0 flex-1 max-lg:flex-col"><aside className="w-72 shrink-0 overflow-auto border-r p-3 max-lg:h-56 max-lg:w-full max-lg:border-r-0 max-lg:border-b" aria-label="Runs">
      {jobs.length > 0 && <h2 className="px-3 pt-2 pb-1.5 text-[13px]">Latest</h2>}{jobs.slice(0, 60).map((j) => link(`/runs/${j.id}`, j.id === job?.id, <><span className="flex items-baseline justify-between gap-2"><span className="truncate font-medium">{j.label}</span><span className="shrink-0 text-xs text-muted-foreground">{ago(j.queuedAt)}</span></span><span className="flex justify-between gap-2 text-[13px] text-muted-foreground"><span className="truncate">{[place(j.project).name, starter(j.by)].filter(Boolean).join(" · ")}</span><State level={jobLevel[j.state]}>{WORD[j.state]}</State></span></>))}
      <h2 className="px-3 pt-4 pb-1.5 text-[13px]">All past runs</h2>{(all?.projects ?? []).filter((p) => !p.slug.startsWith("_")).map((p) => link(`/runs/past-${p.slug}`, past === p.slug, p.slug))}{OTHERS.map((p) => link(`/runs/past-${p}`, past === p, place(p).name))}</aside>
      <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{past ? <div className="h-full overflow-auto">{OTHERS.includes(past) ? <OtherPast key={past} slug={past} /> : <FilmPast key={past} slug={past} />}</div> : job ? <Detail job={job} /> : <div className="p-8"><Empty title="Nothing has been run yet">Start something on a film's Overview and its output appears here as it happens.</Empty></div>}</div></div>
  );
}
