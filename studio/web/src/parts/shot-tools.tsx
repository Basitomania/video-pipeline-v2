import { useEffect, useMemo, useRef, useState } from "react";
import { Highlighter, LoaderCircle, Play, Plus, Trash2, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, refresh, usePageWords, type Board, type Box, type PageWord, type Scene } from "@/lib/api";
import { clock, many } from "@/lib/format";
import { Part } from "@/parts/bits";

type B = NonNullable<Board>;
const bare = (w: string) => w.toLowerCase().normalize("NFD").replace(/[^\p{L}\p{N}]/gu, "");
const startAt = (words: string[], phrase: string) => { const want = phrase.split(/\s+/).map(bare).filter(Boolean); return want.length ? Math.max(0, words.findIndex((_, i) => want.every((w, j) => bare(words[i + j] ?? "") === w))) : 0; };
// The words spoken while a shot is on screen: from where it starts to where the next shot on its line does.
function heard(b: B, s: Scene) {
  const words = (b.lines[s.line_id] ?? "").split(/\s+/), from = startAt(words, s.starts_at ?? ""), next = b.scenes.filter((x) => x.line_id === s.line_id && x.id !== s.id).map((x) => startAt(words, x.starts_at ?? "")).filter((i) => i > from);
  return words.slice(from, next.length ? Math.min(...next) : undefined);
}

// ---------------------------------------------------------------- the words marked on a page
type Draft = { boxes: Box[]; say: string; text: string };
type At = [line: number, word: number];
const inside = (w: PageWord, b: Box) => { const x = (w.box[0] + w.box[2]) / 2, y = (w.box[1] + w.box[3]) / 2; return x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]; };
// From one word to another in reading order: a box for each line of print, and the words in it.
function between(lines: PageWord[][], a: At, z: At) {
  const [p, q] = a[0] < z[0] || (a[0] === z[0] && a[1] <= z[1]) ? [a, z] : [z, a], boxes: Box[] = [], words: string[] = [];
  for (let l = p[0]; l <= q[0]; l++) { const part = lines[l].slice(l === p[0] ? p[1] : 0, l === q[0] ? q[1] + 1 : undefined); if (!part.length) continue; words.push(...part.map((w) => w.text)); boxes.push([Math.min(...part.map((w) => w.box[0])), Math.min(...part.map((w) => w.box[1])), Math.max(...part.map((w) => w.box[2])), Math.max(...part.map((w) => w.box[3]))]); }
  return { boxes, text: words.join(" ") };
}
function seek(lines: PageWord[][], phrase: string): [At, At] | null {
  const want = phrase.split(/\s+/).map(bare).filter(Boolean), all = lines.flatMap((l, i) => l.map((w, j) => ({ t: bare(w.text), at: [i, j] as At }))).filter((w) => w.t); if (!want.length) return null;
  const k = all.findIndex((_, i) => want.every((w, j) => all[i + j]?.t === w)); return k < 0 ? null : [all[k].at, all[k + want.length - 1].at];
}

// Where the narrator reads out what is marked: at the first of its words that are said one after the other, three at a time,
// then two, then a single long one. Nowhere (-1) when the narration says it in other words.
function readOut(said: string[], marked: string[]) {
  const a = said.map(bare), m = marked.map(bare).filter(Boolean);
  for (const n of [3, 2, 1]) for (let i = 0; i + n <= m.length; i++) { const want = m.slice(i, i + n); if (n === 1 && want[0].length < 5) continue; const k = a.findIndex((_, j) => want.every((w, x) => a[j + x] === w)); if (k >= 0) return k; }
  return -1;
}

function When({ words, say, set }: { words: string[]; say: string; set: (v: string) => void }) {
  const at = say ? startAt(words, say) : -1;
  return <p className="leading-relaxed">{words.map((w, i) => <span key={i}><button onClick={() => set(words.slice(i, i + 4).join(" "))} title="Mark it when this is said" aria-pressed={i === at} className={cn("rounded-sm px-px decoration-primary decoration-2 underline-offset-4 hover:bg-accent", i === at ? "font-medium underline" : "text-muted-foreground")}>{w}</button> </span>)}</p>;
}

function Marker({ slug, b, s, close }: { slug: string; b: B; s: Scene; close: () => void }) {
  const { data: page, error } = usePageWords(slug, s.id), [marks, setMarks] = useState<Draft[] | null>(null), [first, setFirst] = useState<At | null>(null), [over, setOver] = useState<At | null>(null), [find, setFind] = useState(""), [lost, setLost] = useState(false), [saving, setSaving] = useState(false), scroller = useRef<HTMLDivElement>(null);
  const said = useMemo(() => heard(b, s), [b, s]);
  useEffect(() => { if (page && !marks) setMarks(page.marks.map((m) => ({ ...m, text: page.lines.flat().filter((w) => m.boxes.some((x) => inside(w, x))).map((w) => w.text).join(" ") }))); }, [page, marks]);
  const show = (box?: Box) => { const el = scroller.current; if (el && page && box) el.scrollTo({ top: (box[1] / page.height) * el.scrollHeight - el.clientHeight / 3 }); };
  const add = (a: At, z: At) => {
    const { boxes, text } = between(page!.lines, a, z); setFirst(null); setOver(null);
    if (boxes.length > 12) return void toast.error("That is more than 12 lines of print. Mark less of it.");
    if ((marks?.length ?? 0) >= 8) return void toast.error("8 marks is the most a page can have.");
    const k = Math.max(0, readOut(said, text.split(/\s+/))); setMarks([...(marks ?? []), { boxes, text, say: said.slice(k, k + 4).join(" ") }]);
  };
  const press = (at: At) => (first ? add(first, at) : (setFirst(at), setOver(at))), look = () => { const r = page && seek(page.lines, find); setLost(!r); if (r) { add(...r); setFind(""); show(page!.lines[r[0][0]][r[0][1]].box); } };
  const ghost = page && first && over ? between(page.lines, first, over).boxes : [];
  const save = async () => {
    setSaving(true);
    // One that comes up by itself has to be the first.
    try { await api(`/projects/${slug}/scenes/${s.id}`, "PUT", { marks: [...marks!].sort((x, y) => +!!x.say - +!!y.say).map(({ boxes, say }) => ({ boxes, say })) }); await refresh(slug); toast.success(`${s.id}: ${marks!.length ? many(marks!.length, "mark") : "no marks"} saved`); close(); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };
  const pct = (x: Box) => ({ left: `${(x[0] / page!.width) * 100}%`, top: `${(x[1] / page!.height) * 100}%`, width: `${((x[2] - x[0]) / page!.width) * 100}%`, height: `${((x[3] - x[1]) / page!.height) * 100}%` });
  return (
    <DialogContent className="flex h-[88vh] flex-col gap-0 p-0 sm:max-w-[min(78rem,calc(100%-2rem))]" onEscapeKeyDown={(e) => { if (first) { e.preventDefault(); setFirst(null); } }}>
      <DialogHeader className="border-b px-6 py-4"><DialogTitle>Mark words on the page</DialogTitle><DialogDescription>{first ? "Now press the last word. Escape starts over." : "Press the first word you want marked, then the last one."}</DialogDescription></DialogHeader>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_21rem] max-lg:grid-cols-1 max-lg:grid-rows-[minmax(0,1fr)_16rem]">
        <div ref={scroller} className="overflow-auto bg-well p-6">
          {error ? <p className="text-[13px]">{error.message}</p> : !page ? <p className="flex items-center gap-2 text-[13px] text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />Reading the page</p> :
            <div className="relative mx-auto max-w-[60rem] select-none"><img src={`/media/project/${slug}/assets/${page.file}?${b.assetsAt}`} alt="The page" className="block w-full" draggable={false} onLoad={() => show(page.marks[0]?.boxes[0])} />
              {marks?.map((m, i) => m.boxes.map((x, k) => <span key={`${i}.${k}`} aria-hidden className="pointer-events-none absolute rounded-sm bg-[#ffd21f]/40" style={pct(x)} />))}{ghost.map((x, k) => <span key={k} aria-hidden className="pointer-events-none absolute rounded-sm bg-live/35" style={pct(x)} />)}
              {page.lines.map((l, i) => l.map((w, j) => <button key={`${i}.${j}`} tabIndex={-1} aria-label={w.text} onClick={() => press([i, j])} onPointerEnter={() => first && setOver([i, j])} className="absolute rounded-sm hover:bg-live/30" style={pct(w.box)} />))}</div>}
        </div>
        <div className="flex min-h-0 flex-col border-l max-lg:border-t max-lg:border-l-0">
          <div className="min-h-0 flex-1 space-y-5 overflow-auto p-5 text-[13px]">
            <form onSubmit={(e) => { e.preventDefault(); look(); }}><Label htmlFor="find-words" className="mb-1.5">Or type them</Label><div className="flex gap-2"><Input id="find-words" value={find} disabled={!page} onChange={(e) => { setFind(e.target.value); setLost(false); }} placeholder="as printed on the page" /><Button type="submit" variant="outline" disabled={!page || !find.trim()}>Mark</Button></div>{lost && <p className="mt-1.5 text-warn">Those words were not found together on this page.</p>}</form>
            {marks?.length === 0 && <p className="text-muted-foreground">Nothing is marked yet.</p>}
            {marks?.map((m, i) => <section key={i}><div className="flex items-start gap-2"><button className="min-w-0 flex-1 text-left text-sm hover:underline" onClick={() => show(m.boxes[0])} title="Show it on the page"><span className="box-decoration-clone rounded-sm bg-[#ffdc3e]/25 px-0.5">{m.text || "A part without readable words"}</span></button><Button variant="ghost" size="icon-xs" aria-label={`Remove mark ${i + 1}`} onClick={() => setMarks(marks.filter((_, k) => k !== i))}><X /></Button></div>
              <p className="mt-2 text-muted-foreground">{m.say ? "Marked when this is said:" : "Comes up by itself. Press a word to mark it when that is said:"}</p><When words={said} say={m.say} set={(say) => setMarks(marks.map((x, k) => (k === i ? { ...x, say } : x)))} /></section>)}
          </div>
          <DialogFooter className="border-t px-5 py-3"><Button variant="ghost" onClick={close}>Cancel</Button><Button disabled={saving || !marks} onClick={() => void save()}>{saving && <LoaderCircle className="animate-spin" />}Save the marks</Button></DialogFooter>
        </div>
      </div>
    </DialogContent>
  );
}
export function Marks({ slug, b, s, unsaved }: { slug: string; b: B; s: Scene; unsaved: boolean }) {
  const [open, set] = useState(false), n = s.marks?.length ?? 0;
  return <Part title="Marked words"><p className="mb-2 text-[13px] text-muted-foreground">{n ? `${many(n, "mark")} on this page.` : "Nothing is marked on this page."}{unsaved && " Save the shot to change them."}</p><Button variant="outline" size="sm" disabled={unsaved} onClick={() => set(true)}><Highlighter />{n ? "Change the marks" : "Mark words"}</Button><Dialog open={open} onOpenChange={set}>{open && <Marker slug={slug} b={b} s={s} close={() => set(false)} />}</Dialog></Part>;
}

// ---------------------------------------------------------------- which part of an archive film is shown
const moment = (s: number) => `${clock(s)}.${Math.floor((s % 1) * 10)}`;
export function FilmPart({ slug, s, seconds }: { slug: string; s: Scene; seconds: number | null }) {
  const film = s.film!, [at, setAt] = useState(film.start), [busy, setBusy] = useState(false), video = useRef<HTMLVideoElement>(null), stop = useRef<number | null>(null), moved = Math.abs(at - film.start) >= 0.1, long = seconds ?? 6;
  useEffect(() => setAt(film.start), [film.start]);
  const play = () => { const v = video.current; if (!v) return; v.currentTime = at; stop.current = at + long; void v.play().catch(() => {}); };
  return <Part title="Part of the film"><video ref={video} src={`/media/project/${slug}/assets/${film.src}`} preload="metadata" controls muted className="aspect-video w-full rounded-md bg-well" onLoadedMetadata={(e) => { e.currentTarget.currentTime = film.start; }} onTimeUpdate={(e) => { if (stop.current !== null && e.currentTarget.currentTime >= stop.current) { e.currentTarget.pause(); stop.current = null; } }} />
    <p className="mt-1.5 text-[13px] text-muted-foreground">This is the whole film. Stop where the shot should begin, then press “Start here”. It shows {long.toFixed(1)} s from there, starting at <b className="font-medium text-foreground">{moment(at)}</b>.</p>
    <div className="mt-2.5 flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={busy} onClick={() => { const v = video.current; if (v) { v.pause(); stop.current = null; setAt(+v.currentTime.toFixed(1)); } }}>Start here</Button><Button variant="outline" size="sm" disabled={busy} onClick={play}><Play />Play this part</Button>
      {moved && <Button size="sm" disabled={busy} onClick={async () => { setBusy(true); try { await api(`/projects/${slug}/scenes/${s.id}/film`, "PUT", { start: at }); await refresh(slug); toast.success(`${s.id} now starts at ${moment(at)} of the film`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }}>{busy && <LoaderCircle className="animate-spin" />}{busy ? "Cutting the film" : "Use this part"}</Button>}</div></Part>;
}

// ---------------------------------------------------------------- a shot more, a shot less
const KINDS = [["picture", "A picture the film has"], ["card", "Words on a card"], ["scene3d", "A 3D scene"]] as const;
function NewShot({ slug, b, s, close, done }: { slug: string; b: B; s: Scene; close: () => void; done: (id: string) => void }) {
  const [line, setLine] = useState(s.line_id), [at, setAt] = useState<number | null>(null), [what, setWhat] = useState<(typeof KINDS)[number][0]>("picture"), [picture, setPicture] = useState(""), [as, setAs] = useState("archive_photo"), [card, setCard] = useState("title_card"), [words, setWords] = useState(""), [all, setAll] = useState(false), [busy, setBusy] = useState(false);
  const spoken = (b.lines[line] ?? "").split(/\s+/), taken = new Map(b.scenes.filter((x) => x.line_id === line).map((x) => [startAt(spoken, x.starts_at ?? ""), x.id])), pics = all ? b.pictures : b.pictures.slice(0, 10), ready = at !== null && (what === "scene3d" || (what === "picture" ? !!picture : !!words.trim()));
  const choose = (id: string) => { setPicture(id); setAs(b.scenes.find((x) => x.id === id)?.visual === "document" ? "document" : "archive_photo"); };
  const add = async () => {
    setBusy(true); const visual = what === "picture" ? as : what === "card" ? card : "scene3d";
    try { const { id } = await api<{ id: string }>(`/projects/${slug}/scenes`, "POST", { line_id: line, starts_at: at ? spoken.slice(at, at + 5).join(" ") : "", visual, ...(what === "picture" ? { picture } : {}), ...(what === "card" ? { on_screen_text: words.split("\n") } : {}) }); await refresh(slug); toast.success(`${id} added`); done(id); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-[40rem]"><DialogHeader><DialogTitle>Add a shot</DialogTitle><DialogDescription>It starts on a word and stays until the next shot. The shot before it gets shorter.</DialogDescription></DialogHeader>
      <div className="grid gap-5">
        <div><Label htmlFor="new-line" className="mb-1.5">Line</Label><Select value={line} onValueChange={(v) => { setLine(v); setAt(null); }}><SelectTrigger id="new-line" className="w-full"><SelectValue /></SelectTrigger><SelectContent>{Object.entries(b.lines).map(([id, t]) => <SelectItem key={id} value={id}>{`${id}  ${t.length > 70 ? `${t.slice(0, 70)}…` : t}`}</SelectItem>)}</SelectContent></Select>
          <p className="mt-3 text-[15px] leading-relaxed">{spoken.map((w, i) => <span key={i}>{taken.has(i) ? <span title={`${taken.get(i)} starts here`} className="rounded-sm bg-muted px-1 text-muted-foreground">{w}</span> : <button onClick={() => setAt(i)} aria-pressed={i === at} className={cn("rounded-sm px-px decoration-primary decoration-2 underline-offset-4 hover:bg-accent", i === at && "font-medium underline")}>{w}</button>} </span>)}</p>
          <p className="mt-1.5 text-[13px] text-muted-foreground">Press the word it starts on. Words on grey already start a shot.</p></div>
        <div><div role="group" aria-label="What it shows" className="flex flex-wrap gap-1">{KINDS.map(([k, l]) => <button key={k} onClick={() => setWhat(k)} aria-pressed={what === k} className={cn("rounded-md px-2.5 py-1 text-[13px]", what === k ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>{l}</button>)}</div>
          {what === "picture" && <div className="mt-3"><div className="grid grid-cols-5 gap-2 max-sm:grid-cols-3">{pics.map((x) => <button key={x.id} onClick={() => choose(x.id)} aria-pressed={picture === x.id} title={`${x.id}: ${x.credit}`} className={cn("aspect-video overflow-hidden rounded bg-well", picture === x.id ? "ring-2 ring-primary" : "hover:ring-1 hover:ring-foreground/40")}><img src={`/media/project/${slug}/assets/${x.file}?${b.assetsAt}`} alt={x.id} loading="lazy" className="size-full object-cover" /></button>)}</div>{b.pictures.length > 10 && <Button variant="ghost" size="xs" className="mt-1.5 text-muted-foreground" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${b.pictures.length}`}</Button>}
            <div className="mt-3 flex items-center gap-3"><Label htmlFor="new-as">Shown as</Label><Select value={as} onValueChange={setAs}><SelectTrigger id="new-as" className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="archive_photo">A photo</SelectItem><SelectItem value="document">A page</SelectItem></SelectContent></Select></div><p className="mt-2 text-[13px] text-muted-foreground">For a picture on your Mac, add the shot with any of these, then press “Use my own picture” on it.</p></div>}
          {what === "card" && <div className="mt-3 grid gap-3"><div><Label htmlFor="new-words" className="mb-1.5">What it says, one thing on each line</Label><Textarea id="new-words" rows={3} value={words} onChange={(e) => setWords(e.target.value)} className="bg-background" /></div><div className="flex items-center gap-3"><Label htmlFor="new-card">Kind of card</Label><Select value={card} onValueChange={setCard}><SelectTrigger id="new-card" className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="title_card">Title card</SelectItem><SelectItem value="data_card">Number card</SelectItem><SelectItem value="quote_card">Quote</SelectItem></SelectContent></Select></div></div>}
          {what === "scene3d" && <p className="mt-3 text-[13px] text-muted-foreground">It starts as two people at a desk. Choose the set and the camera on the shot once it is added.</p>}</div>
      </div>
      <DialogFooter><Button variant="ghost" onClick={close}>Cancel</Button><Button disabled={!ready || busy} onClick={() => void add()}>{busy && <LoaderCircle className="animate-spin" />}Add the shot</Button></DialogFooter></DialogContent>
  );
}
export function MoreOrLess({ slug, b, s, unsaved, open: go }: { slug: string; b: B; s: Scene; unsaved: boolean; open: (id: string | null) => void }) {
  const [adding, setAdding] = useState(false), [asking, setAsking] = useState(false), [busy, setBusy] = useState(false);
  return <div className="flex flex-wrap gap-2 border-t pt-5"><Button variant="outline" size="sm" disabled={unsaved} onClick={() => setAdding(true)}><Plus />Add a shot</Button><Button variant="ghost" size="sm" disabled={unsaved} onClick={() => setAsking(true)}><Trash2 />Take this shot out</Button>
    <Dialog open={adding} onOpenChange={setAdding}>{adding && <NewShot slug={slug} b={b} s={s} close={() => setAdding(false)} done={(id) => { setAdding(false); go(id); }} />}</Dialog>
    <Dialog open={asking} onOpenChange={(o) => !busy && setAsking(o)}><DialogContent><DialogHeader><DialogTitle>Take {s.id} out of the film?</DialogTitle><DialogDescription>The shot before it stays on screen until the next one. The narration does not change. You can undo this under Changes.</DialogDescription></DialogHeader><DialogFooter><Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Keep it</Button><Button disabled={busy} onClick={async () => { setBusy(true); try { await api(`/projects/${slug}/scenes/${s.id}`, "DELETE"); go(null); await refresh(slug); toast.success(`${s.id} is out`); } catch (e) { toast.error((e as Error).message); setAsking(false); } finally { setBusy(false); } }}>{busy && <LoaderCircle className="animate-spin" />}Take it out</Button></DialogFooter></DialogContent></Dialog></div>;
}
