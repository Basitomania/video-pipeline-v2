import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Link } from "wouter";
import { ExternalLink, FolderOpen, LoaderCircle, Undo2 } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api, onPhone, refresh, type Project, type Publish, type SearchNow, type Up, type UploadStep } from "@/lib/api";
import { size } from "@/lib/format";
import { CopyButton, Notes, State } from "@/parts/bits";
import { RunButton } from "@/parts/run";

// The upload, in the order YouTube Studio asks for things. You do it there by hand: this holds what to paste, and how far you are.
const call = async (slug: string, url: string, method: string, body: unknown, done?: string) => { try { await api(`/projects/${slug}${url}`, method, body); await refresh(slug); if (done) toast.success(done); return true; } catch (e) { toast.error((e as Error).message); return false; } };
// Finder opens on the Mac, so a phone does not offer it.
export const Reveal = ({ file, label = "Show in Finder", size = "xs" }: { file: string; label?: string; size?: "xs" | "sm" }) => onPhone ? null : <Button variant="outline" size={size} onClick={async () => { try { await api("/reveal", "POST", { file }); } catch (e) { toast.error((e as Error).message); } }}><FolderOpen />{label}</Button>;
// The file for YouTube: the render under its title. It is given the name of this moment when you press it.
export const UploadFile = ({ slug, what, label = "Show in Finder" }: { slug: string; what: string; label?: string }) => onPhone ? null : <Button variant="outline" size="xs" onClick={() => void call(slug, `/upload-file/${what}`, "POST", {})}><FolderOpen />{label}</Button>;
// Nothing to copy or to pick up while Publish is locked; the server refuses to hand the files out as well.
const Copy = ({ on, ...rest }: { on: boolean } & ComponentProps<typeof CopyButton>) => (on ? <CopyButton {...rest} /> : null);
const dayName = (d: string) => new Date(`${d}T12:00`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
const today = () => { const d = new Date(); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-"); };

// ---------------------------------------------------------------- where it is on YouTube
export function MarkUploaded({ slug, what, up, title, titles, close }: { slug: string; what: string; up?: Up | null; title: string; titles?: string[]; close?: () => void }) {
  const [url, setUrl] = useState(up?.url ?? ""), [name, setName] = useState(up?.title ?? title), [day, setDay] = useState(up?.day ?? today()), [busy, setBusy] = useState(false), id = `up-${what}`; useEffect(() => { if (!up) setName(title); }, [title]); // eslint-disable-line
  return <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (busy || !url.trim()) return; setBusy(true); const ok = await call(slug, `/uploaded/${what}`, "POST", { url, title: name, day }, what === "film" ? "The film is marked as uploaded" : `${what} is marked as uploaded`); setBusy(false); if (ok) close?.(); }}>
    <div className="grid gap-1.5"><Label htmlFor={`${id}-url`}>Its link on YouTube</Label><Input id={`${id}-url`} value={url} onChange={(e) => setUrl(e.target.value)} placeholder={what === "film" ? "https://youtu.be/…" : "https://youtube.com/shorts/…"} autoComplete="off" spellCheck={false} /></div>
    {titles && <div className="grid gap-1.5"><Label htmlFor={`${id}-title`}>Its title there</Label><Input id={`${id}-title`} value={name} maxLength={100} list={`${id}-titles`} onChange={(e) => setName(e.target.value)} /><datalist id={`${id}-titles`}>{titles.map((t) => <option key={t} value={t} />)}</datalist></div>}
    <div className="grid justify-items-start gap-1.5"><Label htmlFor={`${id}-day`}>Uploaded on</Label><Input id={`${id}-day`} type="date" value={day} max={today()} onChange={(e) => setDay(e.target.value)} className="w-44 scheme-dark" /></div>
    <div className="flex flex-wrap gap-2"><Button type="submit" size="sm" disabled={busy || !url.trim() || !day}>{busy && <LoaderCircle className="animate-spin" />}{up ? "Save" : "Mark as uploaded"}</Button>{close && <Button type="button" size="sm" variant="ghost" onClick={close}>Cancel</Button>}</div></form>;
}

export function OnYouTube({ slug, what, up, titles, small, children }: { slug: string; what: string; up: Up; titles?: string[]; small?: boolean; children?: ReactNode }) {
  const [edit, setEdit] = useState(false), H = small ? "h3" : "h2";
  return <section aria-label="On YouTube" className={small ? "" : "rounded-lg bg-card px-5 py-4"}><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 flex-1 basis-72"><State level="ok">On YouTube</State>{!small && <H className="mt-1 break-words">{up.title}</H>}<p className="mt-0.5 text-[13px] break-words text-muted-foreground">Uploaded {dayName(up.day)}{up.file && what === "film" && `, ${up.file.replace(/^out\//, "")}`}</p></div>
    <div className="flex flex-wrap gap-2"><Button asChild size="sm" variant={small ? "outline" : "default"}><a href={up.url} target="_blank" rel="noreferrer"><ExternalLink />Watch it there</a></Button><Button asChild size="sm" variant="outline"><a href={`https://studio.youtube.com/video/${up.id}/edit`} target="_blank" rel="noreferrer">Open in YouTube Studio</a></Button></div></div>
    {up.newer && <div className="mt-3"><Notes list={[{ level: "info", text: "There is a newer render than the one you uploaded. YouTube cannot swap the file of a video: uploading it again gives it a new link and starts its views at zero." }]} /></div>}
    {children}
    {edit ? <div className="mt-4 max-w-[34rem] border-t pt-4"><MarkUploaded slug={slug} what={what} up={up} title={up.title} titles={titles} close={() => setEdit(false)} /></div>
      : <div className="mt-3 -ml-2.5 flex flex-wrap gap-1"><Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => setEdit(true)}>Change these details</Button><Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => { if (confirm("Say that it is not on YouTube after all? This changes nothing on YouTube.")) void call(slug, `/uploaded/${what}`, "DELETE", undefined, "Taken back"); }}><Undo2 />It is not uploaded</Button></div>}</section>;
}

// ---------------------------------------------------------------- the steps
type Words = NonNullable<Publish["words"]>;
// The title you use, which the Shorts' captions name as well. All of them can be changed; one is picked.
function Titles({ slug, words, on, used }: { slug: string; words: Words; on: boolean; used: string }) {
  const now = words.titles.map((t) => t.text), [t, setT] = useState(now), key = now.join("\n"), own = !now.includes(used); useEffect(() => setT(key.split("\n")), [key]);
  return <fieldset><legend className="sr-only">Which title you use</legend>{own && <p className="mb-3 text-[13px] text-muted-foreground">You use “{used}”, which is not one of these.</p>}{t.map((x, i) => <div key={i} className="mb-3"><div className="flex items-center gap-2.5"><input type="radio" name="title-used" aria-label={`Use title ${i + 1}`} checked={now[i] === used} disabled={x !== now[i]} onChange={() => void call(slug, "/film-title", "PUT", { title: now[i] }, "The Shorts’ captions use this title too")} className="size-4 shrink-0 accent-primary max-md:size-5" /><Input value={x} maxLength={100} aria-label={`Title ${i + 1}`} onChange={(e) => setT(t.map((y, k) => (k === i ? e.target.value : y)))} className="font-medium" /><Copy on={on} text={x} /></div><p className="mt-1 ml-6.5 text-[13px] text-muted-foreground"><span className={x.length > 70 ? "text-warn" : ""}>{x.length} characters{x.length > 70 ? ", so the end is cut off on most screens" : ""}</span> · {words.titles[i].why}</p></div>)}
    {t.join("\n") !== key && <Button size="sm" onClick={() => void call(slug, "/titles", "PUT", { titles: t }, "Titles saved")}>Save the titles</Button>}</fieldset>;
}

// The words people type to find this film. YouTube matches them with the title and the description, so this says where they stand.
function SearchPhrase({ slug, x }: { slug: string; x: SearchNow }) {
  const [edit, setEdit] = useState(false), [t, setT] = useState(x.phrase ?? ""), first = x.titles.findIndex((n) => n >= 0 && n <= 30), late = x.titles.findIndex((n) => n > 30), open = edit || !x.phrase; useEffect(() => setT(x.phrase ?? ""), [x.phrase]);
  const keep = async (phrase: string) => { if (await call(slug, "/search", "PUT", { phrase }, "This is the main search phrase now")) setEdit(false); };
  return <div className="mb-5 rounded-lg bg-card px-4 py-3">{!open ? <><p className="text-[13px] text-muted-foreground">Main search phrase</p><p className="flex flex-wrap items-center gap-x-3"><span className="font-medium break-words">{x.phrase}</span><Button size="xs" variant="ghost" className="text-muted-foreground" onClick={() => setEdit(true)}>Change</Button></p>
      <p className="mt-0.5 max-w-[68ch] text-[13px] text-muted-foreground">{x.mine ? "Your choice. " : x.why ? `${x.why.replace(/([^.!?])$/, "$1.")} ` : ""}{x.seen ? `In your Google Trends lists it is ${x.seen}.` : "Your Google Trends lists do not have it, so nobody has measured it."}</p>
      <ul className="mt-2 space-y-1"><li><State level={first >= 0 ? "ok" : "warn"} className="whitespace-normal">{first >= 0 ? `Title ${first + 1} says it early` : late >= 0 ? `Title ${late + 1} says it late, where many screens cut it off` : "No title says it"}</State></li><li><State level={x.hook ? "ok" : "warn"} className="whitespace-normal">{x.hook ? "The description’s first lines say it" : "The description’s first lines do not say it"}</State></li></ul></>
    : <form className="grid gap-1.5" onSubmit={(e) => { e.preventDefault(); void keep(t); }}><Label htmlFor="search-phrase">Main search phrase</Label><p className="max-w-[68ch] text-[13px] text-muted-foreground">The 2 to 4 words someone who wants this story would type. YouTube Studio shows real searches under Analytics.</p><div className="flex flex-wrap gap-2"><Input id="search-phrase" value={t} maxLength={60} onChange={(e) => setT(e.target.value)} autoComplete="off" className="min-w-0 flex-1 basis-60" /><Button type="submit" size="sm" className="h-9" disabled={!t.trim() || t.trim() === x.phrase}>Use this phrase</Button>{x.phrase && <Button type="button" size="sm" variant="ghost" className="h-9" onClick={() => { setT(x.phrase!); setEdit(false); }}>Cancel</Button>}</div>
      {x.ideas.length > 0 && <div className="mt-1"><p className="text-[13px] text-muted-foreground">From your Google Trends lists. Take one only if this film answers it:</p><ul className="mt-1 space-y-0.5">{x.ideas.map((i) => <li key={i.q} className="text-[13px] text-muted-foreground"><button type="button" onClick={() => setT(i.q)} className="text-foreground underline underline-offset-2">{i.q}</button>, {i.how}</li>)}</ul></div>}</form>}</div>;
}

// The first lines are all most people see of a description. The rest is put together from the film.
function FirstLines({ slug, hook, built }: { slug: string; hook: string; built: string }) {
  const [t, setT] = useState(hook), late = !built.replace(/\s+/g, " ").startsWith(hook.replace(/\s+/g, " ").trim()); useEffect(() => setT(hook), [hook]);
  return <form className="mb-4 grid gap-1.5" onSubmit={(e) => { e.preventDefault(); void call(slug, "/hook", "PUT", { text: t }, "Saved. Build the package again to put it in"); }}><Label htmlFor="hook">First lines</Label><Textarea id="hook" value={t} maxLength={300} rows={2} onChange={(e) => setT(e.target.value)} className="field-sizing-content" />
    <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground"><span className={t.length > 150 ? "text-warn" : ""}>{t.length} characters{t.length > 150 ? ", so the end is behind “more”" : ""}</span>{t.trim() !== hook.trim() ? <Button type="submit" size="xs" disabled={!t.trim()}>Save</Button> : late && <><State level="warn">Not in the description below yet</State><RunButton project={slug} action="package" size="xs">Build it again</RunButton></>}</div></form>;
}

function Step({ slug, s, title, hint, copy, children }: { slug: string; s: UploadStep; title: string; hint?: ReactNode; copy?: ReactNode; children?: ReactNode }) {
  const [show, setShow] = useState(false), [want, setWant] = useState<boolean | null>(null), done = want ?? s.state === "done", open = !done || show, id = `step-${s.id}`;
  return <li className="grid grid-cols-[1rem_minmax(0,1fr)] gap-x-3.5 py-3.5 max-md:grid-cols-[1.25rem_minmax(0,1fr)]"><input id={id} type="checkbox" checked={done} onChange={async (e) => { setWant(e.target.checked); setShow(false); await call(slug, `/upload/${s.id}`, "PUT", { done: e.target.checked }); setWant(null); }} className="mt-1 size-4 accent-primary max-md:mt-0.5 max-md:size-5" />
    <div className="min-w-0"><div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1"><label htmlFor={id} className={cn("font-medium", done && "text-muted-foreground")}>{title}</label>{s.state === "changed" && !done && <State level="warn">Changed since you did this</State>}<span className="ml-auto flex items-center gap-1">{open && copy}{done && (children || hint) && <Button size="xs" variant="ghost" className="text-muted-foreground" aria-expanded={show} onClick={() => setShow(!show)}>{show ? "Hide" : "Show"}</Button>}</span></div>
      {open && hint && <p className="mt-0.5 max-w-[68ch] text-[13px] text-muted-foreground">{hint}</p>}{open && children && <div className="mt-3">{children}</div>}</div></li>;
}

const SCREENS: [string, string[]][] = [["Details", ["file", "title", "description", "thumbnail", "playlist", "audience", "ai", "tags", "language"]], ["Video elements", ["subtitles", "endscreen"]], ["Checks and visibility", ["checks", "watch"]], ["Once it is public", ["comment", "sources"]]];

export function UploadList({ p, d }: { p: Project; d: Publish }) {
  const { slug } = p, u = d.upload!, on = !!d.editor?.film?.open, w = d.words, media = `/media/out/package/${slug}`, pack = `out/package/${slug}`, by = Object.fromEntries(u.steps.map((s) => [s.id, s])), used = u.title;
  const done = u.steps.filter((s) => s.state === "done").length, changed = u.steps.filter((s) => s.state === "changed" && s.id !== "file");
  const step = (id: string): ReactNode => {
    const s = by[id]; if (!s) return null; const x = { slug, s };
    switch (id) {
      case "file": return p.video && <Step key={id} {...x} title="Choose the film" hint={`In YouTube Studio: Create, then Upload videos. The file is ${u.file ? `“${u.file}”, ${size(p.video.mb)}: your last render, ${p.video.file.replace(/^out\//, "")}, under its title` : `${p.video.file.replace(/^out\//, "")}, ${size(p.video.mb)}`}.`} copy={on && (u.file ? <UploadFile slug={slug} what="film" /> : <Reveal file={p.video.file} />)} />;
      case "title": return w && <Step key={id} {...x} title="Title" hint="Pick the one you use. The Shorts’ captions send people to the film by this name.">{d.search && <SearchPhrase slug={slug} x={d.search} />}<Titles slug={slug} words={w} on={on} used={used} /></Step>;
      case "description": return d.description && <Step key={id} {...x} title="Description" hint={`The chapters and sources are in it. ${d.description.length.toLocaleString("en")} of 5,000 characters.`} copy={<Copy on={on} text={d.description} />}>{w?.description && <FirstLines slug={slug} hook={w.description.hook} built={d.description} />}<pre tabIndex={0} aria-label="The description" className="max-h-56 overflow-auto rounded-lg bg-well p-4 font-sans text-[13px] leading-relaxed break-words whitespace-pre-wrap">{d.description}</pre></Step>;
      case "thumbnail": return <Step key={id} {...x} title="Thumbnail" hint="If YouTube offers a test (“A/B testing” or “Test & compare”), add all three, your favourite first. Otherwise add one." copy={on && <Reveal file={`${pack}/thumbnail-${d.thumbnails[0]}.jpg`} />}><div className="grid gap-4 sm:grid-cols-3">{d.thumbnails.map((t) => <figure key={t}><img src={`${media}/thumbnail-${t}.jpg?${d.built}`} alt={`Thumbnail ${t}`} className="aspect-video w-full rounded-lg" /><figcaption className="mt-2 text-[13px] text-muted-foreground"><b className="font-medium text-foreground">{t}</b> {w?.thumbnails.find((y) => y.id === t)?.why}</figcaption></figure>)}</div></Step>;
      case "playlist": return <Step key={id} {...x} title="Playlist" hint="One that later films will fit too, so that it plays on from one to the next." />;
      case "audience": return <Step key={id} {...x} title="Audience" hint="“No, it’s not made for kids”, unless you made it for them." />;
      case "ai": return <Step key={id} {...x} title="AI use" hint={`YouTube asks whether anything that looks real was altered or made up. ${u.voice ? `This film has an AI voice${u.scenes ? ", and 3D scenes that the description calls illustrative reconstructions" : ""}` : u.scenes ? "This film has 3D scenes that the description calls illustrative reconstructions" : "Think of the voice and of any made-up picture"}. Read the question there: the answer is yours.`} />;
      case "tags": return w && <Step key={id} {...x} title="Tags" hint={w.tags.join(", ")} copy={<Copy on={on} text={w.tags.join(", ")} />} />;
      case "language": return <Step key={id} {...x} title="Language and category" hint="Also under “Show more”: the video’s language, English, which the subtitles need, and the category, Education." />;
      case "subtitles": return <Step key={id} {...x} title="Subtitles" hint="Add, Upload file, With timing. Check that the first lines fit the voice." copy={on && <Reveal file={`${pack}/subtitles.srt`} />} />;
      case "endscreen": return <Step key={id} {...x} title="End screen" hint="A video or your playlist, and Subscribe, over the last 10 to 15 seconds." />;
      case "checks": return <Step key={id} {...x} title="YouTube’s own checks" hint="Wait for the copyright check to finish before you go on." />;
      case "watch": return <Step key={id} {...x} title="Save it as Unlisted, watch it, then make it Public" hint="Watch it on your phone too: do the subtitles fit, do the chapters show, does the end screen cover anything? Full quality can take YouTube a while." />;
      case "comment": return w?.pinned_comment && <Step key={id} {...x} title="Pinned comment" hint={w.pinned_comment} copy={<Copy on={on} text={w.pinned_comment} />} />;
      case "sources": return d.sources && <Step key={id} {...x} title="The other sources, as a comment" hint="The description had no room for all of them and says that they are in the first comment. If YouTube finds it too long, post it in two." copy={<Copy on={on} text={d.sources} />} />;
    }
  };
  const lists = (skip: string[] = []) => SCREENS.map(([name, ids]) => { const l = ids.filter((i) => !skip.includes(i)).map(step).filter(Boolean); return l.length > 0 && <section key={name} className="mt-8 first:mt-0"><h3 className="mb-1 font-medium">{name}</h3><ul className="divide-y border-y">{l}</ul></section>; });
  if (u.up) { const left = p.shorts.filter((s) => !p.online?.[s.id]).length; return <div className="space-y-6"><OnYouTube slug={slug} what="film" up={u.up} titles={w?.titles.map((t) => t.text)}>
      {changed.length > 0 && <div className="mt-4 border-t pt-4"><h3 className="font-medium">Changed since the upload</h3><p className="text-[13px] text-muted-foreground">These can still be changed on YouTube. Tick each when it is done.</p><ul className="mt-1 divide-y">{changed.map((s) => step(s.id))}</ul></div>}
      {left > 0 && <p className="mt-4 border-t pt-4 text-muted-foreground"><Link href={`/film/${slug}/shorts`} className="text-foreground underline underline-offset-2">{left === 1 ? "One Short" : `${left} Shorts`} still to go up</Link>, one every day or two. Set this film as the “Related video” of each.</p>}</OnYouTube>
    <details><summary className="cursor-pointer text-muted-foreground hover:text-foreground">The upload steps, {done} of {u.steps.length} ticked</summary><div className="mt-5">{lists(changed.map((s) => s.id))}</div></details></div>; }
  return <section aria-labelledby="upload-h"><div className="mb-5 flex flex-wrap items-baseline justify-between gap-3"><h2 id="upload-h">Upload it</h2><span className="text-[13px] text-muted-foreground"><span role="status">{done} of {u.steps.length} done</span> · <a href="#on-youtube" className="underline underline-offset-2 hover:text-foreground">Already on YouTube?</a></span></div>
    {!on && <div className="mb-6 rounded-lg bg-card px-4 py-3"><Notes list={[{ level: "info", text: "You can read ahead. The copy buttons and files open once the editor’s check is done." }]} /></div>}{lists()}
    <section id="on-youtube" className="mt-10 max-w-[36rem] scroll-mt-6 rounded-lg bg-card px-5 py-4"><h3 className="font-medium">Is it on YouTube?</h3><p className="mt-0.5 mb-4 text-[13px] text-muted-foreground">Then this film’s page links to it and tells you when something you pasted has changed. You need not tick the steps first.</p><MarkUploaded slug={slug} what="film" title={used} titles={w?.titles.map((t) => t.text)} /></section></section>;
}
