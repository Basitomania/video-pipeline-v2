import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { Link } from "wouter";
import { ExternalLink, FileUp, Play, Plus, Trash2 } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { ApiError, api, refresh, useResults, type Curve, type Heard, type Project, type Watched } from "@/lib/api";
import { ago, clock, many } from "@/lib/format";
import { Empty, Loading, Notes, Oops, Page } from "@/parts/bits";

const nameOf = (what: string) => (what === "film" ? "Film" : what), pct = (n: number) => `${n.toLocaleString("en", { maximumFractionDigits: 1 })}%`, day = (d: string) => new Date(`${d}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const span = (x: { from: string | null; to: string | null; at: string }) => (x.from && x.to ? `${day(x.from)} to ${day(x.to)}` : `added ${ago(x.at)}`), points = (n: number) => many(n, "point");
const base64 = (f: File) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(",")[1] ?? ""); r.onerror = () => no(new Error("That file could not be read")); r.readAsDataURL(f); });

// ---------------------------------------------------------------- the two files, which only you can download
type Took = { kind: "curve"; what: string } | { kind: "numbers"; took: { project: string; what: string }[] };
function Add({ slug, v, done }: { slug: string; v: Watched; done: (what?: string) => void }) {
  const [over, setOver] = useState(false), [busy, setBusy] = useState(false), input = useRef<HTMLInputElement>(null);
  const send = async (f: File) => { const x = { what: v.what, name: f.name, data: await base64(f) }, go = (sure: boolean) => api<Took>(`/projects/${slug}/results`, "POST", { ...x, sure });
    try { return await go(false); } catch (e) { if (e instanceof ApiError && e.status === 409) return confirm(`${e.message}\n\nUse it for this video all the same?`) ? go(true) : null; throw e; } };
  const take = async (files?: FileList | null) => { const list = [...(files ?? [])]; if (!list.length || busy) return; setBusy(true); let to: string | undefined, n = 0;
    try { for (const f of list) { const r = await send(f); if (!r) continue; n++; if (r.kind === "curve") { to = r.what; toast.success(`Viewing curve added to ${r.what === "film" ? "the film" : r.what}`); } else toast.success(`Numbers added for ${many(r.took.length, "video")}`); } } catch (e) { toast.error((e as Error).message); }
    await refresh(slug); setBusy(false); if (n) done(to); };
  return <div className="grid gap-5 text-left">
    <section><h3 className="font-medium">Where people stop watching</h3><ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-body marker:text-faint">
      <li><a href={`https://studio.youtube.com/video/${v.id}/analytics/tab-overview/period-default`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">Open {v.what === "film" ? "the film" : v.what} in YouTube Studio<ExternalLink className="size-3" /></a> and choose <b className="font-medium">Advanced mode</b>, or “See more” under a chart.</li>
      <li>Set the report to <b className="font-medium">Audience retention</b>, and the dates to since it was published.</li><li>Press the download arrow and choose <b className="font-medium">Comma-separated values (.csv)</b>.</li></ol></section>
    <section><h3 className="font-medium">Views and clicks, for all your videos at once</h3><ol className="mt-1.5 list-decimal space-y-1.5 pl-5 text-body marker:text-faint">
      <li><a href="https://studio.youtube.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">Open YouTube Studio<ExternalLink className="size-3" /></a>, go to Insights (it was called Analytics), then <b className="font-medium">Advanced mode</b>.</li>
      <li>Stay on <b className="font-medium">Content</b>, set the dates to Lifetime, and download it the same way.</li></ol></section>
    <input ref={input} type="file" multiple accept=".zip,.csv,application/zip,text/csv" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { void take(e.target.files); e.target.value = ""; }} />
    <button type="button" disabled={busy} onClick={() => input.current?.click()} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void take(e.dataTransfer.files); }}
      className={cn("flex flex-col items-center gap-1 rounded-lg border border-dashed px-6 py-7 hover:bg-accent/50", over && "border-foreground bg-accent")}><FileUp className="mb-1 size-5 text-muted-foreground" /><span className="font-medium">{busy ? "Reading" : "Choose the files, or drop them here"}</span><span className="text-[13px] text-muted-foreground">Either one, or both. The .zip as it came.</span></button>
  </div>;
}

const Figure = ({ name, value, note }: { name: string; value: ReactNode; note?: string }) => <div><dt className="text-[13px] text-muted-foreground">{name}</dt><dd className="mt-0.5 text-xl font-semibold tracking-tight">{value}</dd>{note && <dd className="text-[13px] text-muted-foreground">{note}</dd>}</div>;
function Figures({ v }: { v: Watched }) {
  const n = v.numbers!, some = (x: number | null) => x?.toLocaleString("en") ?? "Not given";
  return <section aria-label="Numbers"><dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-x-6 gap-y-5 border-y py-5">
    <Figure name="Views" value={some(n.views)} />
    <Figure name="Clicked the thumbnail" value={n.clicks == null ? "Not given" : pct(n.clicks)} note={n.impressions == null ? undefined : `of ${n.impressions.toLocaleString("en")} times it was shown`} />
    <Figure name="Watched on average" value={n.seconds == null ? "Not given" : clock(n.seconds)} note={n.percent == null ? undefined : `${pct(n.percent)} of the video`} />
    <Figure name="New subscribers" value={some(n.subscribers)} /></dl><p className="mt-2 text-[13px] text-muted-foreground">{n.from && n.to ? `${span(n)}, ` : ""}added {ago(n.at)}</p></section>;
}

// ---------------------------------------------------------------- the curve, and the words under it
const W = 1000, H = 240;
function Chart({ c, line, pick }: { c: Curve; line: Heard; pick: (id: string) => void }) {
  const top = Math.max(100, Math.ceil(Math.max(...c.points.map(([, y]) => y)) / 20) * 20), X = (t: number) => (Math.min(t, c.seconds) / c.seconds) * W, Y = (y: number) => H - (y / top) * H, at = `${(line.start / c.seconds) * 100}%`;
  const path = c.points.map(([t, y], i) => `${i ? "L" : "M"}${X(t).toFixed(1)} ${Y(y).toFixed(1)}`).join(""), first = X(c.points[0][0]), last = X(c.points.at(-1)![0]), bad = new Set(c.left.map((x) => x.id)), step = [15, 30, 60, 120, 300, 600].find((s) => c.seconds / s <= 7) ?? 1200, grid = [0, 25, 50, 75, 100];
  const near = (t: number) => c.lines.findLast((l) => l.start <= t) ?? c.lines[0], move = (e: PointerEvent<HTMLDivElement>) => { const b = e.currentTarget.getBoundingClientRect(); pick(near(((e.clientX - b.left) / b.width) * c.seconds).id); };
  const key = (e: KeyboardEvent) => { const i = c.lines.findIndex((l) => l.id === line.id), to = ({ ArrowRight: i + 1, ArrowUp: i + 1, ArrowLeft: i - 1, ArrowDown: i - 1, Home: 0, End: c.lines.length - 1 } as Record<string, number>)[e.key]; if (to === undefined) return; e.preventDefault(); if (c.lines[to]) pick(c.lines[to].id); };
  return <div className="pl-10"><div className="relative h-60 cursor-crosshair touch-pan-y select-none" role="slider" tabIndex={0} aria-label="Moment of the video" aria-valuemin={0} aria-valuemax={Math.round(c.seconds)} aria-valuenow={Math.round(line.start)} aria-valuetext={`${clock(line.start)}, ${pct(line.from)} watching. ${line.text}`} onKeyDown={key} onPointerDown={move} onPointerMove={(e) => { if (e.pointerType === "mouse" || e.buttons) move(e); }}>
      {grid.map((g) => <span key={g} aria-hidden className="absolute right-full mr-2 -translate-y-1/2 text-xs text-faint" style={{ top: `${(Y(g) / H) * 100}%` }}>{g}%</span>)}
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-hidden className="absolute inset-0 size-full overflow-visible">
        {grid.map((g) => <line key={g} x1={0} x2={W} y1={Y(g)} y2={Y(g)} className="stroke-border" vectorEffect="non-scaling-stroke" />)}
        {c.lines.filter((l) => bad.has(l.id)).map((l) => <rect key={l.id} x={X(l.start)} width={Math.max(2, X(l.end) - X(l.start))} y={0} height={H} className="fill-warn/20" />)}
        <path d={`${path}L${last} ${H}L${first} ${H}Z`} className="fill-foreground/6" /><path d={path} fill="none" className="stroke-foreground" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
      </svg>
      <span aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-primary" style={{ left: at }} /><span aria-hidden className="absolute size-2.5 -translate-1/2 rounded-full bg-primary ring-2 ring-background" style={{ left: at, top: `${(Y(line.from) / H) * 100}%` }} /></div>
    <div aria-hidden className="relative mt-1.5 h-5 text-xs text-faint">{Array.from({ length: Math.floor(c.seconds / step) + 1 }, (_, i) => i * step).map((t) => <span key={t} className={cn("absolute", t > 0 && "-translate-x-1/2")} style={{ left: `${(t / c.seconds) * 100}%` }}>{clock(t)}</span>)}</div></div>;
}

function Watching({ p, v }: { p: Project; v: Watched }) {
  const c = v.curve!, by = Object.fromEntries(c.lines.map((l) => [l.id, l])), [at, setAt] = useState(c.left[0]?.id ?? c.lines[0].id), line = by[at] ?? c.lines[0], fps = p.film?.fps ?? 30;
  const see = (l: Heard) => `/film/${p.slug}/preview?play=${v.what}&frame=${Math.round(l.start * fps)}`, MARK = { hook: `After ${c.hook} seconds`, half: "Halfway", end: "At the last line" };
  const picture = (l: Heard) => { const s = v.what === "film" && !c.moved ? p.shots.findLast((s) => s.from <= (l.start + l.end) / 2 * fps) : undefined; return s && p.thumbs[s.id] ? `/media/project/${p.slug}/runs/${p.thumbs[s.id]}` : null; };
  // What the engine had said about the line before the film was made.
  const warned = (l: Heard) => c.known[l.id] && <div className="mt-1.5"><Notes list={c.known[l.id].map((t) => ({ level: "warn", text: `The script check had said: ${t}` }))} /></div>;
  const row = (x: { id: string; by: number }, what: string) => { const l = by[x.id], pic = picture(l); return <li key={x.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3.5">
    {pic && <img src={pic} alt="" loading="lazy" className="aspect-video w-28 shrink-0 rounded-md bg-well object-cover max-md:hidden" />}
    <div className="min-w-56 flex-1"><p className="text-pretty">{l.text}</p><p className="mt-0.5 text-[13px] text-muted-foreground">{clock(l.start)}, {pct(l.from)} to {pct(l.to)} watching <span className="text-faint">{l.id}</span></p>
      {warned(l)}</div>
    <span className="w-28 text-right text-[13px] font-medium max-md:w-auto max-md:text-left">{what} {points(x.by)}</span>
    <div className="flex gap-1"><Button variant="ghost" size="xs" onClick={() => { setAt(x.id); document.getElementById("curve")?.scrollIntoView({ block: "nearest" }); }}>On the curve</Button><Button asChild variant="outline" size="xs"><Link href={see(l)} aria-label={`Play ${l.id} in the Preview`}><Play />Play</Link></Button></div></li>; };
  return <div className="space-y-10">
    <section id="curve" aria-labelledby="curve-h" className="scroll-mt-6"><div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-6"><h2 id="curve-h">Who is still watching</h2><p className="text-[13px] text-muted-foreground">{span(c)}</p></div>
      <dl className="mb-6 flex flex-wrap gap-x-8 gap-y-1">{c.marks.map((m) => <div key={m.name} className="flex gap-2"><dt className="text-muted-foreground">{MARK[m.name]}</dt><dd className="font-medium">{pct(m.watching)}</dd></div>)}</dl>
      {(c.moved || (c.one ?? 0) >= 1) && <div className="mb-5"><Notes list={[...((c.one ?? 0) >= 1 ? [{ level: "info" as const, text: `Few people have seen it yet: one viewer moves this curve by ${points(c.one!)}. Read it as a hint, and add a new file later.` }] : []), ...(c.moved ? [{ level: "warn" as const, text: "The film has changed since this upload, or its file is gone, so the lines can be a little off." }] : [])]} /></div>}
      <Chart c={c} line={line} pick={setAt} />
      <div className="mt-3 min-h-[4.75rem] rounded-lg bg-card px-4 py-3"><p className="text-[13px] text-muted-foreground">{clock(line.start)}, {pct(line.from)} watching{line.to !== line.from && `, ${pct(line.to)} at the end of the line`} <span className="text-faint">{line.id}</span></p><p className="mt-0.5 text-pretty">{line.text}</p>{warned(line)}</div></section>
    <section aria-labelledby="left-h"><h2 id="left-h">Where more people left</h2><p className="mt-0.5 max-w-[72ch] text-muted-foreground">{c.left.length ? "Every video loses viewers all the time, most of them at the start. These lines lost more than the lines around them; the first and last are left out, since every video loses people there. Some viewers skipped ahead and did not leave." : "No line lost clearly more than the lines around it."}</p>{c.left.length > 0 && <ul className="mt-2 divide-y border-y">{c.left.map((x) => row(x, "Lost"))}</ul>}</section>
    {c.back.length > 0 && <section aria-labelledby="back-h"><h2 id="back-h">Where people came back</h2><p className="mt-0.5 max-w-[72ch] text-muted-foreground">They jumped to these lines, or played them twice.</p><ul className="mt-2 divide-y border-y">{c.back.map((x) => row(x, "Gained"))}</ul></section>}
    <details><summary className="cursor-pointer text-muted-foreground hover:text-foreground">Every line, as a table</summary><div className="mt-3 overflow-x-auto"><table className="w-full text-left text-[13px]"><thead className="border-b text-muted-foreground"><tr><th className="py-2 pr-4 font-normal">Time</th><th className="py-2 pr-4 font-normal">Watching</th><th className="py-2 font-normal">Line</th></tr></thead>
      <tbody>{c.lines.map((l) => <tr key={l.id} className="border-b align-top"><td className="py-2 pr-4 tabular-nums">{clock(l.start)}</td><td className="py-2 pr-4 whitespace-nowrap tabular-nums">{pct(l.from)}</td><td className="min-w-64 py-2 text-body">{l.text}</td></tr>)}</tbody></table></div></details>
  </div>;
}

export function Results({ p }: { p: Project; sel: string | null }) {
  const q = useResults(p.slug), [open, setOpen] = useState("film"), [adding, setAdding] = useState(false); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const list = q.data.videos, v = list.find((x) => x.what === open) ?? list[0], note = "How people watch it on YouTube, line by line. YouTube Studio gives you the files; nothing leaves this Mac.";
  if (!v) return <Page title="Results" note={note}><Empty title="Nothing is on YouTube yet" action={<Button asChild variant="outline"><Link href={`/film/${p.slug}/publish`}>Go to Publish</Link></Button>}>Once the film or a Short is marked as uploaded, this page shows how it is watched.</Empty></Page>;
  const some = v.numbers || v.curve, take = (what?: string) => { if (what) setOpen(what); setAdding(false); };
  return <Page title="Results" note={note} actions={some && <Dialog open={adding} onOpenChange={setAdding}><DialogTrigger asChild><Button size="sm" variant="outline"><Plus />Add newer files</Button></DialogTrigger><DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-[560px]"><DialogHeader><DialogTitle>Add files from YouTube Studio</DialogTitle><DialogDescription>A new file takes the place of the old one.</DialogDescription></DialogHeader><Add slug={p.slug} v={v} done={take} /></DialogContent></Dialog>}>
    <div className="mb-6 flex flex-wrap items-center justify-between gap-x-6 gap-y-3"><div className="flex flex-wrap gap-1" role="group" aria-label="Which video">{list.map((x) => <button key={x.what} aria-pressed={x === v} onClick={() => setOpen(x.what)} className={cn("rounded-md px-2.5 py-1 text-[13px] max-md:py-2", x === v ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>{nameOf(x.what)}</button>)}</div>
      <p className="min-w-0 text-[13px] text-muted-foreground"><a href={v.url} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{v.title}</a>, uploaded {day(v.day)}</p></div>
    {!some ? <section className="mx-auto max-w-[620px] rounded-lg border border-dashed px-8 py-8 max-md:px-5"><h2>Add two files from YouTube Studio</h2><p className="mt-0.5 mb-5 text-muted-foreground">YouTube takes a day or two to count, so a new video may have no curve yet.</p><Add slug={p.slug} v={v} done={take} /></section>
      : <div className="space-y-10">{v.numbers ? <Figures v={v} /> : <Notes list={[{ level: "info", text: "Views and clicks are not here yet. They are in the other file: press Add newer files." }]} />}
        {v.curve ? <Watching key={`${v.what}${v.curve.at}`} p={p} v={v} /> : <Notes list={[{ level: "info", text: "The viewing curve is not here yet. It is in the other file: press Add newer files." }]} />}
        <Button variant="ghost" size="xs" className="-ml-2.5 text-muted-foreground" onClick={async () => { if (!confirm(`Remove these results of ${v.what === "film" ? "the film" : v.what}? You can add the files again.`)) return; try { await api(`/projects/${p.slug}/results/${v.what}`, "DELETE"); } catch (e) { toast.error((e as Error).message); } await refresh(p.slug); }}><Trash2 />Remove these results</Button></div>}
  </Page>;
}
