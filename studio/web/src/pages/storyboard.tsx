import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ImageUp, LoaderCircle, MonitorPlay, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { api, notesOf, refresh, useBoard, useJobs, type Board, type Project, type Scene, type Scene3D } from "@/lib/api";
import { clock, kind, many, nice } from "@/lib/format";
import { settled, useUnsaved } from "@/lib/leave";
import { Empty, Loading, Notes, Oops, Page, Part, State, Tab } from "@/parts/bits";
import { NotesHere } from "@/parts/notes";
import { Answered, ScreenNote } from "@/parts/right";
import { RunButton } from "@/parts/run";
import { FilmPart, Marks, MoreOrLess } from "@/parts/shot-tools";
import { HistorySheet } from "@/pages/script";

const Pick = ({ value, set, options, label, id }: { value: string; set: (v: string) => void; options: [string, string][]; label: string; id: string }) => <div className="grid gap-1.5"><Label htmlFor={id}>{label}</Label><Select value={value} onValueChange={set}><SelectTrigger id={id} className="w-full"><SelectValue /></SelectTrigger><SelectContent>{options.map(([v, l]) => <SelectItem key={v} value={v}>{l}</SelectItem>)}</SelectContent></Select></div>;
const bare = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");

// The line with its words as buttons: press one and the picture changes there.
function StartsAt({ line, value, set }: { line: string; value: string; set: (v: string) => void }) {
  const words = line.split(/\s+/), want = value.split(/\s+/).map(bare).filter(Boolean), at = want.length ? words.findIndex((_, i) => want.every((w, j) => bare(words[i + j] ?? "") === w)) : 0;
  return <p className="text-[15px] leading-relaxed">{words.map((w, i) => <span key={i}><button onClick={() => set(i === 0 ? "" : words.slice(i, i + 5).join(" "))} title="Change the picture here" className={cn("rounded-sm px-px decoration-primary decoration-2 underline-offset-4 hover:bg-accent", i >= Math.max(0, at) ? "text-foreground" : "text-muted-foreground", i === Math.max(0, at) && "font-medium underline")}>{w}</button> </span>)}</p>;
}

export function Own({ slug, scene, done, from = "", free = "", label = "Use my own picture" }: { slug: string; scene: string; done: () => void; from?: string; free?: string; label?: string }) {
  const [file, setFile] = useState<File | null>(null), [credit, setCredit] = useState(from), [licence, setLicence] = useState(free), [busy, setBusy] = useState(false), input = useRef<HTMLInputElement>(null);
  return <><input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => { setFile(e.target.files?.[0] ?? null); e.target.value = ""; }} /><Button variant="outline" size="sm" onClick={() => input.current?.click()}><ImageUp />{label}</Button>
    <Dialog open={!!file} onOpenChange={(o) => !o && setFile(null)}><DialogContent><DialogHeader><DialogTitle>Use {file?.name}?</DialogTitle><DialogDescription>The credit goes in the description, and on screen too unless the picture is free to use without one (public domain, CC0). So it has to be right.</DialogDescription></DialogHeader>
      <div className="grid gap-4"><div className="grid gap-1.5"><Label htmlFor="by">Who made it, and where it is from</Label><Input id="by" value={credit} onChange={(e) => setCredit(e.target.value)} placeholder="Bain News Service, Library of Congress" /></div><div className="grid gap-1.5"><Label htmlFor="lic">What allows you to use it</Label><Input id="lic" value={licence} onChange={(e) => setLicence(e.target.value)} placeholder="Public domain" /></div></div>
      <DialogFooter><Button variant="ghost" onClick={() => setFile(null)}>Not now</Button><Button disabled={busy || !credit.trim() || !licence.trim()} onClick={async () => { setBusy(true); try { await api(`/projects/${slug}/scenes/${scene}/picture?credit=${encodeURIComponent(credit)}&licence=${encodeURIComponent(licence)}`, "POST", file); setFile(null); done(); await refresh(slug); toast.success(`${scene} uses your picture`); } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); } }}>{busy && <LoaderCircle className="animate-spin" />}Use it</Button></DialogFooter></DialogContent></Dialog></>;
}

// Where a 3D town is: one box that takes what a map gives when you copy a place, latitude first.
const NUM = "-?\\d+(?:\\.\\d+)?", POINT = new RegExp(`^\\s*\\(?(${NUM})\\s*[,;\\s]\\s*(${NUM})\\)?\\s*$`);
function Where({ x, up }: { x: Scene3D; up: (v: Partial<Scene3D>) => void }) {
  const said = x.lat != null && x.lon != null ? `${x.lat}, ${x.lon}` : "", [text, setText] = useState(said), last = useRef(said);
  useEffect(() => { if (said !== last.current) { last.current = said; setText(said); } }, [said]);
  const put = (v: string) => { setText(v); const m = v.match(POINT), lat = m ? +m[1] : NaN, lon = m ? +m[2] : NaN, ok = Math.abs(lat) <= 85 && Math.abs(lon) <= 180; last.current = ok ? `${lat}, ${lon}` : ""; up(ok ? { lat, lon } : { lat: null, lon: null }); // null, not left out: what is left out keeps its old value
  };
  return <div className="space-y-3"><div className="grid gap-1.5"><Label htmlFor="where">Place on the map</Label><Input id="where" value={text} onChange={(e) => put(e.target.value)} placeholder="41.0082, 28.9784" aria-describedby="where-help" aria-invalid={!!text.trim() && !said} />
    <p id="where-help" className={cn("text-[13px]", text.trim() && !said ? "text-warn" : "text-muted-foreground")}>{text.trim() && !said ? "Two numbers with a comma between them: latitude, then longitude." : "Latitude, then longitude. In Google Maps, right-click the spot and press the numbers to copy them."}</p></div>
    <div className="grid grid-cols-2 gap-3"><Pick id="radius" label="How far round" value={String(x.radius ?? 1200)} set={(v) => up({ radius: +v })} options={[...new Set([600, 900, 1200, 1500, x.radius ?? 1200])].sort((a, z) => a - z).map((v) => [String(v), `${v} m`])} />
      <div className="grid gap-1.5"><Label htmlFor="year">Year shown</Label><Input id="year" inputMode="numeric" value={x.year ?? ""} onChange={(e) => { const n = e.target.value.replace(/\D/g, "").slice(0, 4); up({ year: n ? +n : null }); }} placeholder="Today" /></div></div>
    <div className="flex items-center justify-between"><Label htmlFor="glow">Red light on that spot</Label><Switch id="glow" checked={!!x.glow} onCheckedChange={(v) => up({ glow: v })} /></div>
    <p className="text-[13px] text-muted-foreground">The streets are today's, and the shot says so. If they are not here yet, Downloads asks you before fetching them.</p></div>;
}

function Editor({ p, b, s, open }: { p: Project; b: NonNullable<Board>; s: Scene; open: (id: string | null) => void }) {
  type Draft = { visual: string; words: string[]; starts: string; backdrop: string; three?: Scene3D; picture?: string };
  const start = (): Draft => ({ visual: s.visual, words: [...(s.on_screen_text ?? [])], starts: s.starts_at ?? "", backdrop: s.backdrop ?? "", three: s.scene3d ?? { set: "study", view: "wide", people: true } });
  const [d, setD] = useState(start), [saving, setSaving] = useState(false), [all, setAll] = useState(false), base = start(), shot = p.shots.find((x) => x.id === s.id), info = p.scenes.find((x) => x.id === s.id), changed = JSON.stringify(d) !== JSON.stringify(base);
  useUnsaved(changed, "Leave this shot without saving it?");
  const { data: jobs } = useJobs(), drafts = jobs?.filter((j) => j.project === p.slug && j.action === "render" && j.params.only === s.id && j.state === "done"), up = (x: Partial<Draft>) => setD((o) => ({ ...o, ...x })), up3 = (x: Partial<Scene3D>) => setD((o) => ({ ...o, three: { ...o.three!, ...x } }));
  const save = async () => {
    setSaving(true); const patch: Record<string, unknown> = {};
    if (d.visual !== base.visual) patch.visual = d.visual; if (d.words.join("\n") !== base.words.join("\n")) patch.on_screen_text = d.words; if (d.starts !== base.starts) patch.starts_at = d.starts; if (d.backdrop !== base.backdrop) patch.backdrop = d.backdrop;
    if (d.visual === "scene3d" && (JSON.stringify(d.three) !== JSON.stringify(base.three) || !s.scene3d)) patch.scene3d = d.three; if (d.picture) patch.picture = d.picture;
    try { await api(`/projects/${p.slug}/scenes/${s.id}`, "PUT", patch); settled(); await refresh(p.slug); toast.success(`${s.id} saved`); } catch (e) { toast.error((e as Error).message); } finally { setSaving(false); }
  };
  // What is saved is what the form starts from again.
  const key = JSON.stringify([s.visual, s.on_screen_text, s.starts_at, s.backdrop, s.scene3d, s.asset?.images]), seen = useRef(key); useEffect(() => { if (seen.current !== key) { seen.current = key; setD(start()); } }, [key]); // eslint-disable-line
  const photo = ["archive_photo", "document"].includes(d.visual), card = ["data_card", "quote_card", "timeline", "title_card"].includes(d.visual), set = b.sets[d.three?.set ?? "study"], pics = all ? b.pictures : b.pictures.slice(0, 9), img = (f: string) => `/media/project/${p.slug}/assets/${f}?${b.assetsAt}`;
  const Grid = ({ value, choose, none }: { value?: string; choose: (id: string) => void; none?: boolean }) => <><div className="grid grid-cols-3 gap-2">{none && <button onClick={() => choose("")} aria-pressed={!value} className={cn("aspect-video rounded bg-well text-[13px] text-muted-foreground", !value && "ring-2 ring-primary")}>Plain</button>}{pics.map((x) => <button key={x.id} onClick={() => choose(x.id)} aria-pressed={value === x.id} title={`${x.id}: ${x.credit}`} className={cn("aspect-video overflow-hidden rounded bg-well", value === x.id ? "ring-2 ring-primary" : "hover:ring-1 hover:ring-foreground/40")}><img src={img(x.file)} alt={x.id} loading="lazy" className="size-full object-cover" /></button>)}</div>{b.pictures.length > 9 && <Button variant="ghost" size="xs" className="mt-1.5 text-muted-foreground" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${b.pictures.length}`}</Button>}</>;
  return (
    <aside aria-label={`Shot ${s.id}`} className="flex h-full flex-col border-l bg-card">
      <div className="flex items-center justify-between border-b px-5 py-3"><h2>{s.id}<span className="ml-2 text-sm font-normal text-muted-foreground">{shot && `${clock(shot.from / p.film!.fps)}, ${(shot.frames / p.film!.fps).toFixed(1)} s`}</span></h2><Button variant="ghost" size="icon-sm" aria-label="Close" onClick={() => open(null)}><X /></Button></div>
      <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
        <div><div className="aspect-video overflow-hidden rounded-md bg-well">{drafts?.length ? <video key={drafts[0].id} src={`/media/out/preview/${p.slug}/${s.id}.draft.mp4?${drafts[0].id}`} controls className="size-full" /> : p.thumbs[s.id] ? <img src={`/media/project/${p.slug}/runs/${p.thumbs[s.id]}`} alt={s.description} className="size-full object-cover" /> : <p className="grid h-full place-items-center text-[13px] text-muted-foreground">Not rendered yet</p>}</div>
          <p className="mt-1.5 text-[13px] text-muted-foreground">{drafts?.length ? "The last draft of this shot." : p.thumbs[s.id] ? "As it was in the last render." : "Render a draft, or see it live without rendering."}{shot && !shot.rendered && (drafts?.length || p.thumbs[s.id]) && " The shot has changed since."}</p>
          <div className="mt-2.5 flex flex-wrap gap-2"><RunButton project={p.slug} action="render" params={{ only: s.id, draft: true }} variant="outline" size="sm" disabled={changed || !shot}>Render a draft</RunButton><Button asChild variant="outline" size="sm" className={cn((changed || !shot) && "pointer-events-none opacity-50")}><Link href={`/film/${p.slug}/preview/${s.id}`}><MonitorPlay />See it live</Link></Button></div></div>
        <NotesHere slug={p.slug} list={notesOf(p, (n) => n.shot === s.id)} />
        {!!info?.notes.filter((n) => ["warn", "fail"].includes(n.level)).length && <Part title="Check this"><div className="space-y-3"><Notes list={info.notes.filter((n) => ["warn", "fail"].includes(n.level) && !n.path)} />{info.notes.filter((n) => n.path).map((n) => <ScreenNote key={n.path} slug={p.slug} scene={s.id} path={n.path!} level={n.level} says={n.says ?? n.text} />)}</div></Part>}
        {!!s.right?.length && <Part title="You said this is right"><Answered slug={p.slug} scene={s.id} list={s.right} /></Part>}
        <Part title="Starts on"><StartsAt line={b.lines[s.line_id] ?? ""} value={d.starts} set={(v) => up({ starts: v })} /><p className="mt-1.5 text-[13px] text-muted-foreground">Press a word of {s.line_id} to change the picture there.</p></Part>
        <Pick id="visual" label="Shown as" value={d.visual} set={(v) => up({ visual: v })} options={s.visuals.map((v) => [v, kind(v)])} />
        {photo && <Part title="Picture">{s.asset?.images?.[0] && !d.picture && <p className="mb-2 text-[13px] text-muted-foreground">Now: {s.asset.credit || s.asset.images[0]}</p>}{!s.asset?.images?.length && !d.picture && <p className="mb-2 text-[13px] text-warn">No picture yet. {s.asset_needed && `Wanted: ${s.asset_needed}`}</p>}{Grid({ value: d.picture ?? (s.asset?.images?.length ? s.id : undefined), choose: (id) => up({ picture: id === s.id ? undefined : id }) })}<div className="mt-3"><Own slug={p.slug} scene={s.id} done={() => up({ picture: undefined })} /></div></Part>}
        {s.film && d.visual === "archive_photo" && !d.picture && <FilmPart slug={p.slug} s={s} seconds={shot ? shot.frames / p.film!.fps : null} />}
        {s.visual === "document" && d.visual === "document" && !!s.asset?.images?.length && <Marks slug={p.slug} b={b} s={s} unsaved={changed} />}
        {d.visual === "scene3d" && d.three && <><Pick id="set" label="3D set" value={d.three.set} set={(v) => setD((o) => ({ ...o, three: { set: v, view: "wide", ...(v === "study" ? { people: true } : {}), date: o.three?.date, place: o.three?.place } }))} options={Object.keys(b.sets).map((k) => [k, nice(k)])} />
          <Part title="Camera"><div className="grid gap-1">{Object.entries(set.views).map(([k, what]) => <button key={k} onClick={() => up3({ view: k })} aria-pressed={(d.three!.view ?? "wide") === k} className={cn("flex gap-3 rounded-md px-3 py-2 text-left text-[13px]", (d.three!.view ?? "wide") === k ? "bg-accent ring-1 ring-primary" : "hover:bg-accent/60")}><b className="w-20 shrink-0 font-medium">{nice(k)}</b><span className="text-muted-foreground">{what}</span></button>)}</div></Part>
          {Object.keys(set.options).length > 0 && <div className="grid grid-cols-2 gap-3">{Object.entries(set.options).map(([k, o]) => <Pick key={k} id={k} label={nice(k)} value={String((d.three as Record<string, unknown>)[k] ?? o[0])} set={(v) => up3({ [k]: v })} options={o.map((v) => [v, nice(v)])} />)}</div>}
          {set.where && <Where x={d.three} up={up3} />}
          {d.three.set === "study" && <div className="flex items-center justify-between"><Label htmlFor="people">Two people at the desk</Label><Switch id="people" checked={!!d.three.people} onCheckedChange={(v) => up3({ people: v })} /></div>}
          <div className="grid grid-cols-2 gap-3">{(["date", "place", "figure"] as const).map((k) => <div key={k} className="grid gap-1.5"><Label htmlFor={k}>{{ date: "Date stamp", place: "Place stamp", figure: "Large number" }[k]}</Label><Input id={k} value={d.three![k] ?? ""} onChange={(e) => up3({ [k]: e.target.value })} /></div>)}</div></>}
        {d.visual !== "scene3d" && <Part title="Words on screen"><div className="grid gap-2">{[...d.words, ...(d.words.length < 5 ? [""] : [])].map((w, i) => <Input key={i} value={w} aria-label={`Words ${i + 1}`} placeholder={i === d.words.length ? (i ? "Add another" : "Nothing on screen") : ""} onChange={(e) => { const n = [...d.words]; n[i] = e.target.value; up({ words: n.filter((x, k) => x || k < n.length - 1) }); }} onBlur={() => up({ words: d.words.filter((x) => x.trim()) })} />)}</div></Part>}
        {card && <Part title="Behind the card">{Grid({ value: d.backdrop, choose: (id) => up({ backdrop: id }), none: true })}</Part>}
        <MoreOrLess slug={p.slug} b={b} s={s} unsaved={changed} open={open} />
      </div>
      {changed && <div className="flex items-center gap-2 border-t px-5 py-3"><Button size="sm" disabled={saving} onClick={() => void save()}>{saving && <LoaderCircle className="animate-spin" />}Save the shot</Button><Button size="sm" variant="ghost" onClick={() => setD(start())}>Discard</Button><span className="ml-auto text-[13px] text-muted-foreground">Only this shot is rendered again</span></div>}
    </aside>
  );
}

export function Storyboard({ p, sel }: { p: Project; sel: string | null }) {
  const q = useBoard(p.slug), [, go] = useLocation(), [only, setOnly] = useState<"all" | "look" | "changed">("all");
  useEffect(() => { if (sel) document.getElementById(`s-${sel}`)?.scrollIntoView({ block: "nearest" }); }, [sel, q.data]);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (q.isPending) return <Loading />;
  if (!q.data) return <Page title="Storyboard"><Empty title="No shots yet">The script agent plans a picture for every sentence when it writes the script.</Empty></Page>;
  const b = q.data, shots = Object.fromEntries(p.shots.map((s) => [s.id, s])), level = Object.fromEntries(p.scenes.map((s) => [s.id, s.level === "ok" && notesOf(p, (n) => n.shot === s.id).length ? "warn" : s.level])), look = b.scenes.filter((s) => ["warn", "fail"].includes(level[s.id])), changed = b.scenes.filter((s) => shots[s.id] && !shots[s.id].rendered), shown = only === "look" ? look : only === "changed" ? changed : b.scenes, s = b.scenes.find((x) => x.id === sel);
  const open = (id: string | null) => go(`/film/${p.slug}/storyboard${id ? `/${id}` : ""}`), chapter = (id: string) => p.film?.chapters.find((c) => c.id === id.split("-")[0])?.title ?? id.split("-")[0];
  const groups = Object.entries(Object.groupBy(shown, (x) => x.id.split("-")[0]));
  return (
    <div className="flex h-full"><div className="min-w-0 flex-1 overflow-y-auto"><Page wide title="Storyboard" note="Every shot, as it was in the last render. Select one to change what it shows, and render only that shot."
      actions={<><HistorySheet slug={p.slug} />{changed.length > 0 && <RunButton project={p.slug} action="render">{`Render ${many(changed.length, "changed shot")}`}</RunButton>}</>}>
      <div className="mb-5 flex gap-1"><Tab on={only === "all"} pick={() => setOnly("all")} label="All shots" n={b.scenes.length} /><Tab on={only === "look"} pick={() => setOnly("look")} label="To check" n={look.length} /><Tab on={only === "changed"} pick={() => setOnly("changed")} label="Changed" n={changed.length} /></div>
      {!shown.length && <Empty title={only === "changed" ? "Nothing has changed since the last render" : "Nothing to check"} />}
      {groups.map(([c, list]) => <section key={c} className="mb-9"><h2 className="mb-3">{chapter(list![0].id)}</h2><div className="grid grid-cols-[repeat(auto-fill,minmax(13.5rem,1fr))] gap-x-4 gap-y-6">{list!.map((x) => { const t = shots[x.id]; return (
        <button key={x.id} id={`s-${x.id}`} onClick={() => open(x.id)} aria-pressed={x.id === sel} className="group min-w-0 scroll-m-6 text-left"><span className={cn("block aspect-video overflow-hidden rounded-md bg-well ring-offset-2 ring-offset-background transition-shadow", x.id === sel ? "ring-2 ring-primary" : "group-hover:ring-1 group-hover:ring-foreground/40")}>{p.thumbs[x.id] ? <img src={`/media/project/${p.slug}/runs/${p.thumbs[x.id]}`} alt="" loading="lazy" className="size-full object-cover" /> : <span className="grid h-full place-items-center text-[13px] text-muted-foreground">Not rendered</span>}</span>
          <span className="mt-2 flex items-baseline justify-between gap-2"><b className="truncate font-medium">{kind(x.asset?.video && x.visual.startsWith("archive") ? "footage" : x.visual)}</b><span className="shrink-0 text-[13px] text-muted-foreground">{t ? `${(t.frames / p.film!.fps).toFixed(1)} s` : "not in the film"}</span></span>
          <span className="line-clamp-2 text-[13px] leading-snug text-muted-foreground">{x.starts_at ? `${x.starts_at}…` : b.lines[x.line_id]}</span>{(t && !t.rendered || ["warn", "fail"].includes(level[x.id])) && <span className="mt-1 flex flex-wrap gap-x-3">{t && !t.rendered && <State level="warn">Changed</State>}{["warn", "fail"].includes(level[x.id]) && <State level={level[x.id] === "fail" ? "fail" : "warn"}>To check</State>}</span>}</button>); })}</div></section>)}
    </Page></div>{s && <div className="w-[27rem] shrink-0 max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:w-[min(27rem,100vw)] max-lg:shadow-2xl"><Editor key={s.id} p={p} b={b} s={s} open={open} /></div>}</div>
  );
}
