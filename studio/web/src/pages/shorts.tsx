import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "wouter";
import { ChevronDown, Download, LoaderCircle, Play } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { api, onPhone, refresh, useJobs, useShorts, type Job, type Project, type Short, type ShortMethod, type Up } from "@/lib/api";
import { ago, kind, many } from "@/lib/format";
import { settled, useUnsaved } from "@/lib/leave";
import { CopyButton, Empty, Loading, Notes, Oops, Page, State } from "@/parts/bits";
import { EditorCheck } from "@/parts/editor";
import { RunButton, useRun } from "@/parts/run";
import { MarkUploaded, OnYouTube, Reveal, UploadFile } from "@/parts/upload";
import { HistorySheet } from "@/pages/script";


// What is at work on this Short now, whether it was started for it alone or for all of them.
const WORK = ["voice-shorts", "render-shorts", "plan-shorts", "thumb-shorts", "try-shorts", "story-shorts", "write-shorts", "check-edit", "measure-edit"];
const workOn = (jobs: Job[] | undefined, slug: string, id: string) => jobs?.find((j) => j.project === slug && ["running", "queued"].includes(j.state) && WORK.includes(j.action) && (j.action.endsWith("-edit") ? j.params.what === id : !j.params.shorts || String(j.params.shorts).split(",").includes(id)));

// The one next thing for a Short, and why. Everything else it could be used for is a quiet button beside it.
const WHY: Record<Short["next"], (s: Short) => string> = {
  fix: () => "Something in its words has to be put right before it can be recorded.",
  try: (s) => (s.voice === "old" ? "Its words changed. Hear it with the free test voice before you pay for the real one." : "Hear it with the free test voice before you pay for the real one."),
  record: (s) => `Watch it in the Preview. When it is right, ${s.yes === "approved" ? "record it" : "approve it"}: the real voice is recorded and the video rendered.`,
  render: (s) => (s.editor.waiting ? `${many(s.editor.waiting, "point")} of the editor’s changed, but not in the video yet. The voice is recorded, so this is free.` : s.at ? "It changed since its video was made. The voice is recorded, so this is free." : "The voice is recorded. Rendering is free."),
  check: () => "The editor looks at the finished video before you upload it.",
  answer: (s) => `The editor has ${many(s.editor.must + s.editor.should, "point")} for you.`,
  ready: () => "Ready to upload.",
};
function Next({ slug, s, open, show }: { slug: string; s: Short; open: boolean; show: () => void }) {
  const yes = s.yes === "approved" ? "" : "Approve and ", cap = (t: string) => t[0].toUpperCase() + t.slice(1), see = (label: string) => <Button size="sm" variant={open ? "outline" : "default"} aria-expanded={open} onClick={show}>{label}</Button>;
  if (s.next === "fix") return see("Fix the words"); if (s.next === "answer") return see("Answer the editor"); if (s.next === "ready") return s.up ? <State level="ok">On YouTube</State> : see("Get it for YouTube");
  if (s.next === "try") return <RunButton project={slug} action="try-shorts" params={{ shorts: s.id }} size="sm">Hear it for free</RunButton>;
  if (s.next === "record") return <RunButton project={slug} action="voice-shorts" params={{ shorts: s.id }} title={s.title} size="sm">{cap(`${yes}record`)}</RunButton>;
  if (s.next === "render") return <RunButton project={slug} action="render-shorts" params={{ shorts: s.id }} size="sm">{cap(`${yes}render`)}</RunButton>;
  return <RunButton project={slug} action="check-edit" params={{ what: s.id }} size="sm">Have the editor check it</RunButton>;
}

// The words: what is said, and what stands on each picture. Saving brings the live preview up to date.
function Words({ slug, s }: { slug: string; s: Short }) {
  type Draft = { title: string; caption: string; tags: string; lines: Record<string, string>; words: Record<number, string> };
  const start = (): Draft => ({ title: s.title, caption: s.caption, tags: s.hashtags.join(" "), lines: Object.fromEntries(s.lines.map((l) => [l.id, l.text])), words: Object.fromEntries(s.scenes.map((c) => [c.n, c.words.join("\n")])) });
  const [d, setD] = useState(start), [saving, setSaving] = useState(false), base = start(), key = JSON.stringify(base), changed = JSON.stringify(d) !== key, was = useRef(key);
  useUnsaved(changed, "Leave this Short without saving its words?");
  // New words from outside (an undo, the script agent) replace these, unless you are in the middle of changing them.
  useEffect(() => { if (JSON.stringify(d) === was.current) setD(JSON.parse(key)); was.current = key; }, [key]); // eslint-disable-line
  const said = s.lines.some((l) => (d.lines[l.id] ?? "").replace(/\s+/g, " ").trim() !== l.text), save = async () => {
    setSaving(true); const list = (t: string) => t.split("\n").map((x) => x.trim()).filter(Boolean), patch: Record<string, unknown> = { lines: s.lines.filter((l) => d.lines[l.id] !== l.text).map((l) => ({ id: l.id, text: d.lines[l.id] })), words: s.scenes.filter((c) => d.words[c.n] !== base.words[c.n]).map((c) => ({ n: c.n, list: list(d.words[c.n]) })) };
    if (d.title !== s.title) patch.title = d.title; if (d.caption !== s.caption) patch.caption = d.caption; if (d.tags !== base.tags) patch.hashtags = d.tags.split(/[\s,]+/).filter(Boolean);
    try { const r = await api<{ changed: boolean }>(`/projects/${slug}/shorts/${s.id}`, "PUT", patch); settled(); await refresh(slug); if (r.changed) toast.success(`${s.id} saved`); else setD(start()); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };
  const up = (x: Partial<Draft>) => setD((o) => ({ ...o, ...x }));
  return <form onSubmit={(e) => { e.preventDefault(); void save(); }}>
    <ol className="space-y-6">{s.lines.map((l, i) => <li key={l.id}><Label htmlFor={l.id} className="mb-1.5 text-[13px] text-muted-foreground">Line {i + 1}{l.fact_ids.length ? `, rests on ${l.fact_ids.join(" ")}` : ", no fact cited"}</Label><Textarea id={l.id} value={d.lines[l.id] ?? ""} maxLength={600} rows={2} onChange={(e) => up({ lines: { ...d.lines, [l.id]: e.target.value } })} className="field-sizing-content text-[15px] leading-relaxed" />
      <ul className="mt-2 grid gap-x-4 gap-y-2 sm:grid-cols-2">{s.scenes.filter((c) => c.line === l.id).map((c) => <li key={c.n} className="min-w-0"><label className="grid gap-1 text-[13px] text-muted-foreground"><span className="truncate" title={c.starts_at}>On the {kind(c.visual).toLowerCase()}{c.starts_at ? ` at “${c.starts_at}”` : ""}</span><Textarea value={d.words[c.n] ?? ""} rows={1} placeholder="No words of its own" onChange={(e) => up({ words: { ...d.words, [c.n]: e.target.value } })} className="field-sizing-content min-h-9 bg-background py-1.5 text-[13px] text-foreground" /></label></li>)}</ul></li>)}</ol>
    <div className="mt-8 grid gap-4 border-t pt-6"><div className="grid gap-1.5"><Label htmlFor={`t-${s.id}`}>Title</Label><Input id={`t-${s.id}`} value={d.title} maxLength={100} onChange={(e) => up({ title: e.target.value })} /></div><div className="grid gap-1.5"><Label htmlFor={`c-${s.id}`}>Caption</Label><Textarea id={`c-${s.id}`} value={d.caption} maxLength={2200} rows={3} onChange={(e) => up({ caption: e.target.value })} className="field-sizing-content" /></div><div className="grid gap-1.5"><Label htmlFor={`tags-${s.id}`}>Hashtags, up to 5</Label><Input id={`tags-${s.id}`} value={d.tags} onChange={(e) => up({ tags: e.target.value })} /></div></div>
    {changed && <div className="sticky bottom-0 z-10 -mx-4 mt-5 flex flex-wrap items-center gap-3 border-t bg-card px-4 py-3"><Button type="submit" size="sm" disabled={saving}>{saving && <LoaderCircle className="animate-spin" />}Save</Button><Button type="button" size="sm" variant="ghost" onClick={() => setD(start())}>Undo these changes</Button><span className="text-[13px] text-muted-foreground">{said ? "A line you change has to be recorded again. The other lines are kept." : "Nothing has to be recorded again."}</span></div>}
  </form>;
}

// Its thumbnail: the picture, in Finder on the Mac and to download on a phone, and the words on it. Free, and no part of the video: changing it asks for no new yes.
const thumbUrl = (slug: string, s: Short) => `/media/out/package/${slug}/shorts/${s.id}.thumbnail.jpg?${s.thumb?.at}`;
function Thumbnail({ slug, s, may, busy }: { slug: string; s: Short; may: boolean; busy: boolean }) {
  const t = s.thumb!, pics = s.scenes.filter((c) => t.shots.includes(c.id)), start = () => ({ words: t.lines.join("\n"), accent: t.accent, shot: t.shot || pics[0]?.id || "", person: t.person ?? "", stand: t.stand ?? "right", pins: t.pins ?? [] });
  const [d, setD] = useState(start), [open, setOpen] = useState(false), [saving, setSaving] = useState(false), key = JSON.stringify(start()), was = useRef(key), changed = JSON.stringify(d) !== key, lines = d.words.split("\n").map((x) => x.trim()).filter(Boolean);
  useUnsaved(open && changed, "Leave without saving the thumbnail’s words?");
  useEffect(() => { if (JSON.stringify(d) === was.current) setD(JSON.parse(key)); was.current = key; }, [key]); // eslint-disable-line
  const places = t.places?.[d.shot] ?? [], photos = s.scenes.filter((c) => t.photos?.includes(c.id) && c.id !== d.shot), said = (c: Short["scenes"][number]) => `${c.n + 1}. ${kind(c.visual)}: ${(c.starts_at || s.lines.find((l) => l.id === c.line)?.text || "").slice(0, 44)}`;
  const save = async () => { setSaving(true); try { await api(`/projects/${slug}/shorts/${s.id}`, "PUT", { thumbnail: { lines, accent: Math.min(d.accent, lines.length - 1), shot: d.shot, person: d.person, stand: d.stand, pins: d.pins } }); settled(); await refresh(slug); setOpen(false); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); } };
  return <div className="flex flex-wrap items-start gap-4">
    {t.at ? <img src={thumbUrl(slug, s)} alt={`Thumbnail of ${s.id}: ${t.lines.join(" ")}`} className={cn("aspect-[9/16] w-28 rounded-md bg-well object-cover", busy && "opacity-50")} /> : <span className="grid aspect-[9/16] w-28 place-items-center rounded-md bg-well px-2 text-center text-[13px] text-muted-foreground">No thumbnail yet</span>}
    <div className="min-w-0 flex-1 basis-44"><h4 className="font-medium">Thumbnail</h4>
      {busy ? <State level="live">Making it</State> : t.old ? <State level="warn">Shows the words from before</State> : <p className="text-[13px] text-muted-foreground">{t.at ? "1080 by 1920. Changing it leaves the video as it is." : "A few words over one of this Short’s pictures. Free."}</p>}
      {!open && <div className="mt-3 flex flex-wrap gap-2">{t.at && may && <Reveal file={`out/package/${slug}/shorts/${s.id}.thumbnail.jpg`} size="sm" />}{t.at && may && onPhone && <Button asChild size="sm" variant="outline"><a href={thumbUrl(slug, s)} download={`${s.id} thumbnail.jpg`}><Download />Download</a></Button>}{t.lines.length > 0 && (t.old || !t.at) && <RunButton project={slug} action="thumb-shorts" params={{ shorts: s.id }} size="sm">Make it</RunButton>}{pics.length > 0 && <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>{t.lines.length ? "Change it" : "Write its words"}</Button>}</div>}
      {!open && t.at && <p className="mt-2 text-[13px] text-muted-foreground">Not every YouTube account can add one to a Short. If yours cannot, choose a frame there.</p>}</div>
    {open && <form className="grid basis-full gap-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
      <div className="grid gap-1.5"><Label htmlFor={`th-${s.id}`}>Words, one line each: up to 3 lines and 5 words</Label><Textarea id={`th-${s.id}`} value={d.words} rows={3} maxLength={60} onChange={(e) => setD({ ...d, words: e.target.value })} /></div>
      {lines.length > 1 && <fieldset><legend className="mb-1.5 text-sm font-medium">On the coloured block</legend><div className="flex flex-wrap gap-x-4 gap-y-1">{lines.map((l, i) => <label key={i} className="flex items-center gap-2 text-[13px]"><input type="radio" name={`ac-${s.id}`} checked={Math.min(d.accent, lines.length - 1) === i} onChange={() => setD({ ...d, accent: i })} className="accent-current" />{l}</label>)}</div></fieldset>}
      <div className="grid gap-1.5"><Label htmlFor={`pic-${s.id}`}>Picture</Label><Select value={d.shot} onValueChange={(shot) => setD({ ...d, shot, pins: [], person: d.person === shot ? "" : d.person })}><SelectTrigger id={`pic-${s.id}`} className="w-full min-w-0"><SelectValue /></SelectTrigger><SelectContent>{pics.map((c) => <SelectItem key={c.id} value={c.id}>{said(c)}</SelectItem>)}</SelectContent></Select></div>
      {places.length > 0 && <fieldset><legend className="mb-1.5 text-sm font-medium">Circle on a bright map: up to 3</legend><div className="flex flex-wrap gap-x-4 gap-y-1">{places.map((p) => { const on = d.pins.includes(p); return <label key={p} className="flex items-center gap-2 text-[13px]"><input type="checkbox" checked={on} disabled={!on && d.pins.length >= 3} onChange={() => setD({ ...d, pins: on ? d.pins.filter((x) => x !== p) : [...d.pins, p] })} className="accent-current" />{p}</label>; })}</div></fieldset>}
      {photos.length > 0 && <div className="grid gap-1.5"><Label htmlFor={`who-${s.id}`}>Someone in front, cut out of their photo</Label><Select value={d.person || "none"} onValueChange={(p) => setD({ ...d, person: p === "none" ? "" : p })}><SelectTrigger id={`who-${s.id}`} className="w-full min-w-0"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="none">Nobody</SelectItem>{photos.map((c) => <SelectItem key={c.id} value={c.id}>{said(c)}</SelectItem>)}</SelectContent></Select></div>}
      {d.person && <fieldset><legend className="mb-1.5 text-sm font-medium">Where they stand</legend><div className="flex gap-4">{(["left", "right"] as const).map((x) => <label key={x} className="flex items-center gap-2 text-[13px]"><input type="radio" name={`st-${s.id}`} checked={d.stand === x} onChange={() => setD({ ...d, stand: x })} className="accent-current" />{x === "left" ? "Left" : "Right"}</label>)}</div></fieldset>}
      <div className="flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={saving || !lines.length || (!changed && !t.old)}>{saving && <LoaderCircle className="animate-spin" />}Save and make it</Button><Button type="button" size="sm" variant="ghost" onClick={() => { setD(start()); setOpen(false); }}>Cancel</Button></div></form>}
  </div>;
}

function Row({ slug, s, film, open, show }: { slug: string; s: Short; film?: Up; open: boolean; show: () => void }) {
  const [marking, setMarking] = useState(false), { data: jobs } = useJobs(), work = workOn(jobs, slug, s.id), video = `/media/out/package/${slug}/shorts/${s.id}.mp4?${s.at}`, may = s.editor.open;
  return <article id={`short-${s.id}`} aria-labelledby={`h-${s.id}`} className="scroll-mt-6 py-6">
    <div className="grid grid-cols-[5.5rem_1fr] gap-5 sm:grid-cols-[6.5rem_1fr]">
      <Link href={`/film/${slug}/preview?play=${s.id}`} aria-label={`Watch ${s.id} in the Preview`} className="group relative block aspect-[9/16] self-start overflow-hidden rounded-md bg-well">{s.at ? <video src={`${video}#t=1.5`} muted preload="metadata" tabIndex={-1} aria-hidden className="size-full object-cover" /> : <span className="grid h-full place-items-center px-2 text-center text-[13px] text-muted-foreground">Not rendered</span>}{s.at && <span className="absolute inset-0 grid place-items-center bg-background/0 opacity-0 transition group-hover:bg-background/40 group-hover:opacity-100"><Play className="size-6" /></span>}</Link>
      <div className="min-w-0"><h2 id={`h-${s.id}`} className="text-balance">{s.title}</h2><p className="text-[13px] text-muted-foreground">{s.id} · {s.guessed ? "about " : ""}{s.seconds} s</p>
        <ol className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-5" aria-label={`Where ${s.id} stands`}>{s.steps.map((x) => <li key={x.id}><span className="block text-[13px] text-muted-foreground">{x.name}</span><State level={x.level}>{x.text}</State></li>)}</ol>
        <div className="mt-5 flex flex-wrap items-center gap-2">{work ? <State level="live">{work.state === "queued" ? `${work.label}: waiting its turn` : work.label}</State> : <Next slug={slug} s={s} open={open} show={show} />}
          {s.preview && <Button asChild size="sm" variant={s.next === "record" && !work ? "outline" : "ghost"}><Link href={`/film/${slug}/preview?play=${s.id}`}><Play />Watch</Link></Button>}{s.next === "try" && !work && <RunButton project={slug} action="voice-shorts" params={{ shorts: s.id }} title={s.title} size="sm" variant="ghost">Record it now</RunButton>}
          <Button size="sm" variant="ghost" aria-expanded={open} aria-controls={`more-${s.id}`} onClick={show}><ChevronDown className={cn("transition-transform", open && "rotate-180")} />{open ? "Close" : "Words and details"}</Button></div>
        {!work && s.next !== "ready" && <p className="mt-2 text-[13px] text-muted-foreground">{WHY[s.next](s)}</p>}
        {s.notes > 0 && <p className="mt-2 text-[13px]"><Link href={`/film/${slug}/corrections`} className="text-warn underline underline-offset-2">{many(s.notes, "note")} on it to look at</Link></p>}</div>
    </div>
    {open && <div id={`more-${s.id}`} className="mt-6 grid grid-cols-1 gap-x-10 gap-y-8 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <section className="rounded-lg bg-card px-4 pt-4"><h3 className="mb-1 font-medium">Words</h3><p className="mb-4 text-[13px] text-muted-foreground">{s.why} To change a picture, change the film’s shot it is taken from, or ask Claude Code.</p>{s.problems.length > 0 && <div className="mb-5"><Notes list={s.problems} /></div>}<Words slug={slug} s={s} /><div className="mt-6 flex flex-wrap items-center gap-2 border-t py-4"><RunButton project={slug} action="story-shorts" params={{ shorts: s.id }} variant="ghost" size="sm" className="-ml-2.5">Improve its story</RunButton><span className="text-[13px] text-muted-foreground">Claude may rewrite lines. You see the price first.</span></div></section>
      <div className="space-y-6">
        {s.next === "answer" && <EditorCheck slug={slug} e={s.editor} small />}
        <section className="rounded-lg bg-card p-4"><h3 className="font-medium">For the upload</h3>{!may ? <p className="mt-1 text-[13px] text-muted-foreground">The files and copy buttons open here once the editor’s check is done.</p> : <>{!s.fresh && <div className="mt-1"><State level="warn">The video shows the Short as it was before your changes</State></div>}<div className="mt-3 flex flex-wrap gap-2">{s.at && <UploadFile slug={slug} what={s.id} label={s.elsewhere ? "Files for the upload" : "File for the upload"} />}</div>{s.at && s.file && <p className="mt-2 text-[13px] break-words text-muted-foreground">“{s.file}”{s.elsewhere && ", and beside it the one for Reels and TikTok"}</p>}</>}
          <div className="mt-4 flex items-start justify-between gap-3 border-t pt-3"><p className="min-w-0 break-words">{s.title}</p>{may && <CopyButton text={s.title} label="Copy title" />}</div><div className="mt-3 flex items-start justify-between gap-3 border-t pt-3"><p className="min-w-0 text-[13px] leading-relaxed break-words whitespace-pre-wrap">{s.post}</p>{may && <CopyButton text={s.post} label="Copy caption" />}</div>
          {s.thumb && <div className="mt-3 border-t pt-4"><Thumbnail slug={slug} s={s} may={may} busy={work?.action === "thumb-shorts"} /></div>}
          <p className="mt-3 border-t pt-3 text-[13px] text-muted-foreground">“Related video”: {film ? <>choose <span className="text-foreground">{film.title}</span></> : "the film, once it is up"}. Answer “AI use” yourself, as for the film.</p>
          <div className="mt-4 border-t pt-4">{s.up ? <OnYouTube slug={slug} what={s.id} up={s.up} small /> : marking ? <MarkUploaded slug={slug} what={s.id} title={s.title} close={() => setMarking(false)} /> : <Button size="sm" variant="outline" onClick={() => setMarking(true)}>Mark as uploaded</Button>}</div></section>
        {s.at && s.next !== "answer" && <EditorCheck slug={slug} e={s.editor} small />}
        {s.at && <section><h3 className="mb-2 font-medium">The finished video</h3><video src={video} controls preload="metadata" className="aspect-[9/16] max-h-[32rem] rounded-lg bg-well" /><div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">Rendered {ago(s.at)}{s.fresh && <RunButton project={slug} action="render-shorts" params={{ shorts: s.id }} variant="ghost" size="xs">Render again</RunButton>}</div></section>}
      </div></div>}
  </article>;
}

// What the film is called on YouTube. Every caption sends people to it by that name, so it has to be the right one.
function FilmTitle({ slug, title, titles, chosen }: { slug: string; title: string; titles: string[]; chosen: boolean }) {
  const [t, setT] = useState(title), [open, setOpen] = useState(!chosen); useEffect(() => { setT(title); setOpen(!chosen); }, [title, chosen]);
  const save = async () => { try { await api(`/projects/${slug}/film-title`, "PUT", { title: t }); await refresh(slug); toast.success("The captions use this title"); } catch (e) { toast.error((e as Error).message); } };
  if (!open) return <p className="mb-1 text-[13px] text-muted-foreground">The captions call the film “{title}”. <button onClick={() => setOpen(true)} className="underline underline-offset-2 hover:text-foreground">Change</button></p>;
  return <form className="mb-2 max-w-[44rem] rounded-lg bg-card p-4" onSubmit={(e) => { e.preventDefault(); void save(); }}><Label htmlFor="film-title">What is the film called on YouTube?</Label><p className="mt-0.5 mb-2 text-[13px] text-muted-foreground">Every caption sends people to it by this name.{chosen ? "" : " This is the first title on the list: check that it is the one you used."}</p>
    <div className="flex flex-wrap gap-2"><Input id="film-title" value={t} maxLength={100} list="film-titles" onChange={(e) => setT(e.target.value)} className="min-w-0 flex-1 basis-72" /><datalist id="film-titles">{titles.map((x) => <option key={x} value={x} />)}</datalist>{(t.trim() !== title || !chosen) && <Button type="submit" size="sm" className="h-9" disabled={!t.trim()}>{t.trim() === title ? "Yes, this one" : "Use this title"}</Button>}</div>
    {titles.filter((x) => x !== t).length > 0 && <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1">{titles.filter((x) => x !== t).map((x) => <button key={x} type="button" onClick={() => setT(x)} className="text-left text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground">{x}</button>)}</div>}</form>;
}

// How they are written, and how many. Nothing starts here: the price comes next, with its own yes.
function WriteShorts(o: { slug: string; methods?: ShortMethod[]; children: ReactNode; variant?: "ghost" }) {
  // The pages can be newer than the Studio that is running.
  return o.methods?.length ? <WriteDialog {...o} methods={o.methods} /> : <p className="text-[13px] text-muted-foreground">Restart the Studio to write Shorts: it is older than this page.</p>;
}
function WriteDialog({ slug, methods, children, ...rest }: { slug: string; methods: ShortMethod[]; children: ReactNode; variant?: "ghost" }) {
  const run = useRun(), { data: jobs } = useJobs(), [open, setOpen] = useState(false), [asking, setAsking] = useState(false), [method, setMethod] = useState(methods[0].id), [count, setCount] = useState("usual"), m = methods.find((x) => x.id === method) ?? methods[0];
  const busy = jobs?.some((j) => j.project === slug && j.action === "write-shorts" && ["queued", "running"].includes(j.state));
  const see = async () => { setAsking(true); try { await run(slug, "write-shorts", { method: m.id, ...(count === "usual" ? {} : { count: Number(count) }) }); setOpen(false); } finally { setAsking(false); } };
  return <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button {...rest} disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}{busy ? "Being written" : children}</Button></DialogTrigger>
    <DialogContent className="sm:max-w-[520px]"><DialogHeader><DialogTitle>Write Shorts</DialogTitle><DialogDescription>Claude writes them from this film’s checked facts. You see the price before anything is paid for.</DialogDescription></DialogHeader>
      <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">How they are told</legend>{methods.map((x) => <label key={x.id} className={cn("flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 has-focus-visible:ring-2 has-focus-visible:ring-ring", x.id === m.id && "border-foreground/50 bg-well")}><input type="radio" name="method" value={x.id} checked={x.id === m.id} onChange={() => { setMethod(x.id); setCount("usual"); }} className="mt-1 accent-current" /><span className="min-w-0"><span className="block font-medium">{x.name}</span><span className="block text-[13px] text-muted-foreground">{x.about}</span></span></label>)}</fieldset>
      <div className="grid gap-1.5"><Label htmlFor="how-many">How many</Label><Select value={count} onValueChange={setCount}><SelectTrigger id="how-many" className="w-full"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="usual">{m.usual}, as the film allows</SelectItem>{Array.from({ length: m.most }, (_, i) => <SelectItem key={i} value={String(i + 1)}>{i + 1}</SelectItem>)}</SelectContent></Select></div>
      <DialogFooter><Button variant="ghost" onClick={() => setOpen(false)}>Not now</Button><Button disabled={asking} onClick={() => void see()}>{asking && <LoaderCircle className="animate-spin" />}See the price</Button></DialogFooter></DialogContent></Dialog>;
}

export function Shorts({ p, sel, go }: { p: Project; sel: string | null; go: (id: string | null) => void }) {
  const q = useShorts(p.slug), { data: jobs } = useJobs(); useEffect(() => { if (sel) document.getElementById(`short-${sel}`)?.scrollIntoView({ block: "start" }); }, [sel, !q.data]); // eslint-disable-line
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const { shorts, methods, ready, title, titles, chosen, words } = q.data, idle = shorts.filter((s) => !workOn(jobs, p.slug, s.id));
  // More than one waits for the same thing: do it for all of them at once.
  const all = (on: Short["next"], action: string, label: (n: number) => string): ReactNode => { const l = idle.filter((s) => s.next === on); return l.length > 1 && <RunButton key={on} project={p.slug} action={action} params={{ shorts: l.map((s) => s.id).join(",") }} variant="outline">{label(l.length)}</RunButton>; };
  return (
    <Page title="Shorts" note="Upright videos for YouTube Shorts, Reels and TikTok, each telling a story of its own from this film’s checked facts. Upload the film first, then set it as each Short’s “Related video”: links in a Short cannot be clicked."
      actions={shorts.length > 0 && <>{all("try", "try-shorts", (n) => `Hear all ${n} for free`)}{all("record", "voice-shorts", (n) => `Approve and record all ${n}`)}{all("render", "render-shorts", (n) => `Render all ${n}`)}<HistorySheet slug={p.slug} /><WriteShorts slug={p.slug} methods={methods} variant="ghost">Write new ones</WriteShorts></>}>
      {!shorts.length ? <Empty title="No Shorts yet" action={ready && <WriteShorts slug={p.slug} methods={methods}>Write Shorts</WriteShorts>}>{ready ? "Claude writes them from this film’s facts and pictures, then checks every line. You hear and see each one before you pay for its voice." : "They are made from the film’s facts and pictures, so the script comes first."}</Empty>
        : <>{words && <FilmTitle slug={p.slug} title={title} titles={titles} chosen={chosen} />}<div className="divide-y">{shorts.map((s) => <Row key={s.id} slug={p.slug} s={s} film={p.online?.film} open={sel === s.id} show={() => go(sel === s.id ? null : s.id)} />)}</div></>}
    </Page>
  );
}

// The Shorts in a few lines, for the Overview and Publish.
export function ShortsBrief({ slug }: { slug: string }) {
  const { data } = useShorts(slug); if (!data) return null;
  const NEXT = { fix: "Words to fix", try: "To hear", record: "To approve and record", render: "To render", check: "For the editor", answer: "Editor’s points to answer", ready: "Ready to upload" } as const;
  return data.shorts.length ? <ul className="divide-y border-y">{data.shorts.map((s) => <li key={s.id}><Link href={`/film/${slug}/shorts/${s.id}`} className="group flex items-center justify-between gap-4 py-2.5"><span className="flex min-w-0 items-center gap-3">{s.thumb?.at && <img src={thumbUrl(slug, s)} alt="" loading="lazy" className="aspect-[9/16] w-9 shrink-0 rounded-sm bg-well object-cover" />}<span className="min-w-0"><span className="mr-2 text-[13px] text-muted-foreground">{s.id}</span><span className="group-hover:underline">{s.title}</span></span></span><State level={s.up || s.next === "ready" ? "ok" : s.next === "fix" ? "fail" : "idle"} className="shrink-0">{s.up ? "On YouTube" : NEXT[s.next]}</State></Link></li>)}</ul>
    : <p className="text-muted-foreground">None yet. <Link href={`/film/${slug}/shorts`} className="underline underline-offset-2 hover:text-foreground">Make some from this film</Link></p>;
}
