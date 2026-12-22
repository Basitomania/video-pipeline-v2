import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ExternalLink, History as Clock, Pause, Play, Plus, Undo2, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Textarea } from "@/components/ui/textarea";
import { api, notesOf, refresh, useEdits, useScript, type Edit, type Fact, type Line, type Project, type ScriptData } from "@/lib/api";
import { ago, clock, many } from "@/lib/format";
import { settled, useUnsaved } from "@/lib/leave";
import { Empty, Loading, Notes, Oops, Page, Part, State, Tab } from "@/parts/bits";
import { NewsCheck } from "@/parts/news";
import { NotesHere } from "@/parts/notes";
import { Answered, ScreenNote } from "@/parts/right";
import { RunButton } from "@/parts/run";
import { Sources } from "@/pages/ideas";

// The narration of one line, out of the whole recording; or a recording of its own.
function Listen({ src, at, quiet }: { src: string; at?: [number, number]; quiet?: boolean }) {
  const ref = useRef<HTMLAudioElement | null>(null), [on, setOn] = useState(false);
  useEffect(() => () => { ref.current?.pause(); }, []);
  const toggle = () => {
    const a = (ref.current ??= new Audio()); if (on) { a.pause(); return; }
    if (!a.src) { a.src = src; a.ontimeupdate = () => { if (at && a.currentTime >= at[1] + 0.1) a.pause(); }; a.onpause = () => setOn(false); a.onplay = () => setOn(true); a.onerror = () => toast.error("The recording could not be played"); }
    a.currentTime = at?.[0] ?? 0; void a.play().catch(() => {});
  };
  return <Button variant={quiet ? "ghost" : "outline"} size={quiet ? "xs" : "sm"} onClick={toggle}>{on ? <Pause /> : <Play />}{on ? "Stop" : "Listen"}</Button>;
}

const FactCard = ({ f, d, remove }: { f: Fact; d: NonNullable<ScriptData>; remove?: () => void }) => (
  <article className="py-3 text-[13px]"><div className="flex items-start gap-2"><b className="w-8 shrink-0 font-medium text-muted-foreground">{f.id}</b><p className="min-w-0 flex-1 text-sm">{f.claim}</p>{remove && <Button variant="ghost" size="icon-xs" aria-label={`Stop citing ${f.id}`} onClick={remove}><X /></Button>}</div>
    <div className="ml-10 mt-1.5 space-y-1.5 text-muted-foreground">{f.evidence && <p className="line-clamp-4 hover:line-clamp-none">“{f.evidence}”</p>}{f.note && <p>{f.note}</p>}
      <p className="flex flex-wrap gap-x-3 gap-y-1">{f.confidence !== "high" && <span className="text-warn">{f.confidence} confidence</span>}{f.disputed && <span className="text-warn">disputed</span>}{f.source_ids.map((id) => { const s = d.sources.find((s) => s.id === id); return s && <a key={id} href={s.url} target="_blank" rel="noreferrer" title={s.title} className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground">{s.publisher || id}<ExternalLink className="size-3" /></a>; })}</p></div></article>
);

function Cite({ d, have, add }: { d: NonNullable<ScriptData>; have: string[]; add: (id: string) => void }) {
  const [find, setFind] = useState(""), t = find.toLowerCase(), list = d.facts.filter((f) => !have.includes(f.id) && (!t || `${f.id} ${f.claim} ${f.evidence}`.toLowerCase().includes(t)));
  return <Popover><PopoverTrigger asChild><Button variant="ghost" size="sm" className="-ml-2.5"><Plus />Cite another fact</Button></PopoverTrigger><PopoverContent align="start" className="w-[26rem] p-2"><Input autoFocus value={find} onChange={(e) => setFind(e.target.value)} placeholder="Find a fact" aria-label="Find a fact" /><div className="mt-2 max-h-72 overflow-auto">{list.map((f) => <button key={f.id} onClick={() => add(f.id)} className="flex w-full gap-2 rounded px-2 py-1.5 text-left text-[13px] hover:bg-accent"><b className="w-8 shrink-0 font-medium text-muted-foreground">{f.id}</b>{f.claim}</button>)}{!list.length && <p className="p-3 text-[13px] text-muted-foreground">No fact has that.</p>}</div></PopoverContent></Popover>;
}

function Editor({ p, d, line, close }: { p: Project; d: NonNullable<ScriptData>; line: Line; close: () => void }) {
  const [text, setText] = useState(line.text), [facts, setFacts] = useState(line.fact_ids ?? []), [saving, setSaving] = useState(false), changed = text.replace(/\s+/g, " ").trim() !== line.text || facts.join() !== (line.fact_ids ?? []).join();
  useUnsaved(changed, "Leave this line without saving it?");
  // New words from outside (an undo, the script agent) replace these, unless you are in the middle of changing them.
  const from = useRef(line); useEffect(() => { if (from.current.text !== line.text && text === from.current.text) { setText(line.text); } if (facts.join() === (from.current.fact_ids ?? []).join()) setFacts(line.fact_ids ?? []); from.current = line; }, [line]); // eslint-disable-line
  const save = async () => { if (!changed || saving) return; setSaving(true); try { await api(`/projects/${p.slug}/lines/${line.id}`, "PUT", { text, fact_ids: facts }); settled(); await refresh(p.slug); toast.success(`${line.id} saved`); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); } };
  const pictures = p.shots.filter((s) => d.sceneLines[s.id] === line.id);
  return (
    <aside aria-label={`Line ${line.id}`} className="flex h-full flex-col overflow-y-auto border-l bg-card" onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void save(); } if (e.key === "Escape" && !changed) close(); }}>
      <div className="sticky top-0 z-10 flex items-center justify-between border-b bg-card px-5 py-3"><h2>{line.id}</h2><Button variant="ghost" size="icon-sm" aria-label="Close" onClick={close}><X /></Button></div>
      <div className="space-y-6 p-5">
        <div><label htmlFor="line" className="sr-only">Words of {line.id}</label><Textarea id="line" value={text} onChange={(e) => setText(e.target.value)} rows={6} className="resize-y bg-background text-[15px] leading-relaxed md:text-[15px]" />
          <div className="mt-2.5 flex flex-wrap items-center gap-2"><Button size="sm" disabled={!changed || saving || !text.trim()} onClick={() => void save()}>Save</Button>{changed && <Button size="sm" variant="ghost" onClick={() => { setText(line.text); setFacts(line.fact_ids ?? []); }}>Discard</Button>}{line.at && d.audio && <Listen key={`${line.at[0]}${d.audio}`} src={d.audio} at={line.at} />}{d.voice === "real" && line.recorded && !changed && <RunButton project={p.slug} action="voice" params={{ again: line.id }} variant="outline" size="sm">Record again</RunButton>}<span className="ml-auto text-[13px] text-muted-foreground">{many(text.trim().split(/\s+/).filter(Boolean).length, "word")}{line.at && `, ${(line.at[1] - line.at[0]).toFixed(1)} s`}</span></div>
          {changed && d.voice === "real" && text.trim() !== line.text && <p className="mt-2 text-[13px] text-muted-foreground">Saving is free. The line then needs recording again, about ${Math.max(0.01, text.length * 0.0001).toFixed(2)}.</p>}
          {!!line.takes?.length && !changed && <div className="mt-4"><h3 className="text-[13px] font-medium">Earlier recordings of these words</h3><ul className="mt-1 divide-y text-[13px]">{line.takes.map((t) => <li key={t.n} className="flex items-center gap-2 py-1.5"><span className="flex-1 text-muted-foreground">Replaced {ago(t.at)}</span><Listen src={t.url} quiet /><RunButton project={p.slug} action="take" params={{ line: line.id, n: t.n }} variant="ghost" size="xs">Use this one</RunButton></li>)}</ul></div>}</div>
        <NotesHere slug={p.slug} list={notesOf(p, (n) => n.line === line.id)} />
        {line.notes.length > 0 && <section><h3 className="mb-2 font-medium">Check this</h3><div className="space-y-3"><Notes list={line.notes.filter((n) => !n.path)} />{line.notes.filter((n) => n.path).map((n) => <ScreenNote key={n.path} slug={p.slug} scene={line.id} path={n.path!} level={n.level} says={n.text} line />)}</div>{(line.check?.state === "unchecked" || line.notes.some((n) => n.path === "source")) && !line.check?.at && !changed && <RunButton project={p.slug} action="check-lines" params={{ only: line.id }} variant="outline" size="xs" className="mt-3 ml-5.5">Fact-check this line</RunButton>}{line.notes.filter((n) => n.instead || n.sources?.length).map((n, i) => <div key={i} className="mt-3 text-[13px]">{n.instead && <><p className="text-muted-foreground">It could say:</p><p className="mt-0.5 text-sm">{n.instead}</p><Button variant="outline" size="xs" className="mt-1.5" onClick={() => setText(n.instead!)}>Use these words</Button></>}{n.sources && <Sources list={n.sources} />}</div>)}</section>}
        {line.right.length > 0 && <Part title="You said this is right"><Answered slug={p.slug} scene={line.id} list={line.right} line /></Part>}
        {pictures.length > 0 && <section><h3 className="mb-2 font-medium">On screen</h3><div className="grid grid-cols-3 gap-2">{pictures.map((s) => <Link key={s.id} href={`/film/${p.slug}/storyboard/${s.id}`} className="group text-[13px] text-muted-foreground"><span className="block aspect-video overflow-hidden rounded bg-well">{p.thumbs[s.id] && <img src={`/media/project/${p.slug}/runs/${p.thumbs[s.id]}`} alt="" className="size-full object-cover" />}</span><span className="group-hover:text-foreground group-hover:underline">{s.id}</span></Link>)}</div></section>}
        <p className="text-[13px]"><Link href={`/film/${p.slug}/agent/${line.id}`} className="text-muted-foreground underline underline-offset-2 hover:text-foreground">See how this line was written</Link></p>
        <section><h3 className="font-medium">What it rests on</h3>{facts.length ? <div className="divide-y">{facts.map((id) => { const f = d.facts.find((f) => f.id === id); return f ? <FactCard key={id} f={f} d={d} remove={() => setFacts(facts.filter((x) => x !== id))} /> : <p key={id} className="py-3 text-fail">{id} is not in the fact sheet.</p>; })}</div> : <p className="py-2 text-muted-foreground">No fact is cited. A statement of fact needs one.</p>}<Cite d={d} have={facts} add={(id) => setFacts([...facts, id])} /></section>
      </div>
    </aside>
  );
}

// What an edit did to a shot. One that was added has nothing before it, one that was taken out nothing after it.
const shotEdit = (e: Edit) => {
  const was = e.before.scene, is = e.after.scene; if (!was || !is) return is ? "Added to the film" : "Taken out of the film";
  const what: string[] = Object.keys({ ...was, ...is }).filter((k) => JSON.stringify(is[k]) !== JSON.stringify(was[k]) && !(k === "quote" && e.after.asset)).map((k) => ({ on_screen_text: "words on screen", starts_at: "where it starts", scene3d: "3D scene", visual: "kind of picture", backdrop: "background" })[k] ?? k), a = e.before.asset, z = e.after.asset;
  if (z || a) what.push(JSON.stringify(a?.images) !== JSON.stringify(z?.images) ? "picture" : a?.video !== z?.video ? "part of the film" : "marked words");
  return `${what.join(", ") || "picture"} changed`;
};
const shortDiff = (e: Edit) => [...e.after.lines.flatMap((l: { id: string; text: string }) => { const was = e.before.lines.find((x: { id: string }) => x.id === l.id)?.text; return was !== l.text ? [[was, l.text]] : []; }), ...(["title", "caption"] as const).flatMap((k) => (e.before[k] !== e.after[k] ? [[e.before[k], e.after[k]]] : []))] as [string, string][];
const Was = ({ e }: { e: Edit }) => e.kind === "short" ? <>{shortDiff(e).map(([a, b], i) => <div key={i}><p className="text-muted-foreground line-through decoration-muted-foreground/50">{a}</p><p>{b}</p></div>)}{!shortDiff(e).length && <p className="text-muted-foreground">Words on screen or hashtags changed</p>}</> : e.kind === "line" ? <><p className="text-muted-foreground line-through decoration-muted-foreground/50">{e.before.text !== e.after.text ? e.before.text : `Facts: ${e.before.fact_ids.join(", ") || "none"}`}</p><p>{e.before.text !== e.after.text ? e.after.text : `Facts: ${e.after.fact_ids.join(", ") || "none"}`}</p></> : <p className="text-muted-foreground first-letter:uppercase">{shotEdit(e)}</p>;
export function HistorySheet({ slug }: { slug: string }) {
  const [open, setOpen] = useState(false), q = useEdits(slug, open);
  return <><Button variant="ghost" onClick={() => setOpen(true)}><Clock />Changes</Button><Sheet open={open} onOpenChange={setOpen}><SheetContent className="w-[30rem] max-w-full gap-0 sm:max-w-[30rem]"><SheetHeader className="border-b"><SheetTitle>Changes</SheetTitle><SheetDescription>Every edit to a line, a shot or a Short. Undoing one is an edit too.</SheetDescription></SheetHeader>
    <div className="flex-1 divide-y overflow-auto px-4">{q.data?.length === 0 && <p className="py-8 text-center text-muted-foreground">No edits yet.</p>}{q.data?.map((e) => <article key={e.n} className="space-y-1 py-3 text-[13px]"><div className="flex items-center justify-between"><span><b className="font-medium">{e.id}</b> <span className="text-muted-foreground">{e.undoes ? "undone " : ""}{ago(e.t)}</span></span><Button variant="ghost" size="xs" onClick={async () => { try { await api(`/projects/${slug}/undo/${e.n}`, "POST", {}); await refresh(slug); toast.success(`${e.id} is as it was`); } catch (x) { toast.error((x as Error).message); } }}><Undo2 />Undo</Button></div><Was e={e} /></article>)}</div></SheetContent></Sheet></>;
}

export function Script({ p }: { p: Project; sel: string | null }) {
  const q = useScript(p.slug), [loc, go] = useLocation(), sel = loc.split("/")[4] ?? null, [only, setOnly] = useState<"all" | "check" | "changed">("all");
  useEffect(() => { if (sel) document.getElementById(`l-${sel}`)?.scrollIntoView({ block: "nearest" }); }, [sel]);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (q.isPending) return <Loading />;
  if (!q.data) return <Page title="Script"><Empty title="No script yet" action={<RunButton project={p.slug} action="script">See what it costs</RunButton>}>Claude researches the topic, checks every fact at its source, and writes the narration.</Empty></Page>;
  const d = q.data, lines = d.lines, stale = lines.filter((l) => !l.recorded), check = lines.filter((l) => l.notes.length), words = lines.reduce((n, l) => n + l.text.split(/\s+/).length, 0), shown = only === "check" ? check : only === "changed" ? stale : lines, line = lines.find((l) => l.id === sel);
  const open = (id: string | null) => go(`/film/${p.slug}/script${id ? `/${id}` : ""}`);
  return (
    <div className="flex h-full"><div className="min-w-0 flex-1 overflow-y-auto">
      <Page title="Script" note={`${many(words, "word")}${p.film ? `, ${clock(p.film.seconds)} on screen` : ""}. Every line shows the facts it rests on. Select one to change it.`}
        actions={<><HistorySheet slug={p.slug} />{stale.length > 0 ? <RunButton project={p.slug} action="voice" title="Only these lines are paid for">{d.voice === "real" ? `Record ${many(stale.length, "changed line")}` : "Record the narration"}</RunButton> : <State level={d.voice === "real" ? "ok" : "warn"}>{d.voice === "real" ? "Every line is recorded" : "Test voice"}</State>}</>}>
        <div className="mb-6"><NewsCheck slug={p.slug} news={d.news} when="before you record" /></div>
        <div className="mb-4 flex gap-1"><Tab on={only === "all"} pick={() => setOnly("all")} label="All lines" n={lines.length} /><Tab on={only === "check"} pick={() => setOnly("check")} label="To check" n={check.length} /><Tab on={only === "changed"} pick={() => setOnly("changed")} label="Not recorded" n={stale.length} /></div>
        {!shown.length && <Empty title={only === "check" ? "Nothing to check" : "Every line is recorded"} />}
        {shown.map((l, i) => <div key={l.id}>{l.chapter && l.chapter !== shown[i - 1]?.chapter && <h2 className={cn("mb-2", i && "mt-9")}>{l.chapter_title}</h2>}
          <button id={`l-${l.id}`} onClick={() => open(l.id)} aria-pressed={l.id === sel} className={cn("group grid w-full grid-cols-[4rem_1fr] gap-3 rounded-md px-3 py-2.5 text-left transition-colors", l.id === sel ? "bg-accent" : "hover:bg-card")}>
            <span className="pt-0.5 text-[13px] text-muted-foreground">{l.id.replace(/^C\d+-/, "")}</span><span className="min-w-0"><span className="block max-w-[72ch] text-[15px] leading-relaxed">{l.text}</span><span className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-muted-foreground">{l.fact_ids?.length ? <span>{l.fact_ids.join(" ")}</span> : <span>no facts</span>}{!l.recorded && d.voice && <State level="warn">Changed since it was recorded</State>}{l.notes.length > 0 && <State level={l.notes.some((n) => n.level === "fail") ? "fail" : "warn"}>{many(l.notes.length, "thing")} to check</State>}</span></span></button></div>)}
      </Page></div>
      {line && <div className="w-[27rem] shrink-0 max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:w-[min(27rem,100vw)] max-lg:shadow-2xl"><Editor key={line.id} p={p} d={d} line={line} close={() => open(null)} /></div>}
    </div>
  );
}
