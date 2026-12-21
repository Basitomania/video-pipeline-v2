import { useEffect, useState, type ComponentProps } from "react";
import { FolderOpen } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, refresh, usePublish, type Project, type Publish as P } from "@/lib/api";
import { ago, clock, many, size } from "@/lib/format";
import { CopyButton, Empty, Loading, Notes, Oops, Page, State } from "@/parts/bits";
import { EditorCheck } from "@/parts/editor";
import { NewsCheck } from "@/parts/news";
import { RunButton } from "@/parts/run";

const Reveal = ({ file, label = "Show in Finder" }: { file: string; label?: string }) => <Button variant="outline" size="sm" onClick={async () => { try { await api("/reveal", "POST", { file }); } catch (e) { toast.error((e as Error).message); } }}><FolderOpen />{label}</Button>;

// Nothing to copy or to pick up while Publish is locked; the server refuses to hand the files out as well.
const Copy = ({ on, ...rest }: { on: boolean } & ComponentProps<typeof CopyButton>) => (on ? <CopyButton {...rest} /> : null);

function Titles({ p, words, on }: { p: Project; words: NonNullable<P["words"]>; on: boolean }) {
  const now = words.titles.map((t) => t.text), [t, setT] = useState(now), key = now.join("\n"); useEffect(() => setT(key.split("\n")), [key]);
  return <div>{t.map((x, i) => <div key={i} className="mb-3"><div className="flex items-center gap-2"><Input value={x} maxLength={100} aria-label={`Title ${i + 1}`} onChange={(e) => setT(t.map((y, k) => (k === i ? e.target.value : y)))} className="font-medium" /><Copy on={on} text={x} /></div><p className="mt-1 text-[13px] text-muted-foreground"><span className={x.length > 70 ? "text-warn" : ""}>{x.length} characters{x.length > 70 ? ", so the end is cut off on most screens" : ""}</span> · {words.titles[i].why}</p></div>)}
    {t.join("\n") !== key && <Button size="sm" onClick={async () => { try { await api(`/projects/${p.slug}/titles`, "PUT", { titles: t }); await refresh(p.slug); toast.success("Titles saved"); } catch (e) { toast.error((e as Error).message); } }}>Save the titles</Button>}</div>;
}

export function Publish({ p }: { p: Project; sel: string | null }) {
  const q = usePublish(p.slug); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const d = q.data, film = d.editor?.film, draft = d.editor?.draft, on = !!film?.open, media = `/media/out/package/${p.slug}`, changed = p.shots.filter((s) => !s.rendered).length, voice = Object.fromEntries(p.shorts.map((s) => [s.id, s]));
  return (
    <Page title="Publish" note="Everything to paste into YouTube, Instagram and TikTok. Uploading is yours to do: nothing leaves this Mac." actions={d.words && <RunButton project={p.slug} action="package" variant={d.built && !p.pack.stale ? "outline" : "default"}>{d.built ? "Build the package again" : "Build the package"}</RunButton>}>
      <section className="mb-12 grid gap-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {p.video ? <video src={`/media/${p.video.file}?${new Date(p.video.at).getTime()}`} controls preload="metadata" className="aspect-video w-full rounded-lg bg-well" /> : <Empty title="The film is not rendered yet" action={<RunButton project={p.slug} action="render">Render the film</RunButton>} />}
        <div><h2>The film</h2>{p.video && <><p className="mt-1 break-all text-muted-foreground">{p.video.file.replace(/^out\//, "")}, {p.film && clock(p.film.seconds)}, {size(p.video.mb)}, rendered {ago(p.video.at)}</p><div className="mt-3">{changed > 0 || p.video.old ? <Notes list={[{ level: "warn", text: `${changed ? many(changed, "shot") : "The timeline"} changed since this render` }]} /> : <State level="ok">Matches the script and the storyboard</State>}</div><ul className="mt-4 space-y-1.5">{(p.checks.render ?? []).map((c, i) => <li key={i}><State level={c.level === "info" ? "idle" : c.level}>{c.name}</State></li>)}</ul><div className="mt-5 flex flex-wrap gap-2">{on && <Reveal file={p.video.file} />}{changed > 0 && <RunButton project={p.slug} action="render" size="sm">Render the changes</RunButton>}</div></>}</div>
      </section>
      {film && film.state !== "none" && <div className="mb-5"><EditorCheck slug={p.slug} e={film} draft={draft && !draft.behind ? draft : undefined} /></div>}
      {film && !film.open && draft && !draft.behind && draft.at && <div className="mb-5"><EditorCheck slug={p.slug} e={draft} /></div>}
      <div className="mb-12"><NewsCheck slug={p.slug} news={d.news} when="before you upload" /></div>
      {d.words ? <>
        {p.pack.stale && d.built && <div className="mb-6 rounded-lg bg-card px-4 py-3"><Notes list={[{ level: "warn", text: "The package is older than the film or its words, so chapters and subtitles may be off. Build it again." }]} /></div>}
        <section className="mb-12"><h2 className="mb-3">Thumbnails</h2>{d.thumbnails.length ? <div className="grid gap-5 sm:grid-cols-3">{d.thumbnails.map((t) => <figure key={t}><img src={`${media}/thumbnail-${t}.jpg?${d.built}`} alt={`Thumbnail ${t}`} className="aspect-video w-full rounded-lg" /><figcaption className="mt-2 text-[13px] text-muted-foreground"><b className="font-medium text-foreground">{t}</b> {d.words!.thumbnails.find((x) => x.id === t)?.why}</figcaption></figure>)}</div> : <p className="text-muted-foreground">Made when you build the package.</p>}</section>
        <section className="mb-12 grid gap-x-12 gap-y-10 lg:grid-cols-2"><div><h2 className="mb-3">Titles</h2><Titles p={p} words={d.words} on={on} />
          <div className="mt-8 flex items-center justify-between"><h2>Tags</h2><Copy on={on} text={d.words.tags.join(", ")} /></div><p className="mt-1.5 text-muted-foreground">{d.words.tags.join(", ")}</p>{d.words.pinned_comment && <><div className="mt-8 flex items-center justify-between"><h2>Pinned comment</h2><Copy on={on} text={d.words.pinned_comment} /></div><p className="mt-1.5 text-muted-foreground">{d.words.pinned_comment}</p></>}</div>
          <div><div className="mb-3 flex items-center justify-between"><h2>Description</h2>{d.description && <Copy on={on} text={d.description} />}</div>{d.description ? <><pre className="max-h-[30rem] overflow-auto rounded-lg bg-well p-4 font-sans text-[13px] leading-relaxed break-words whitespace-pre-wrap">{d.description}</pre><p className="mt-1.5 text-[13px] text-muted-foreground">{d.description.length.toLocaleString("en")} of 5,000 characters</p></> : <p className="text-muted-foreground">Made when you build the package.</p>}{d.built && on && <div className="mt-3"><Reveal file={`out/package/${p.slug}/subtitles.srt`} label="Subtitles and sources in Finder" /></div>}</div></section></>
        : <div className="mb-12"><Empty title="No upload package yet">The script agent writes titles, thumbnail words and a description as its last step.</Empty></div>}
      <section><div className="mb-4 flex flex-wrap items-center justify-between gap-3"><div><h2>Shorts</h2><p className="text-muted-foreground">For YouTube Shorts, Reels and TikTok. Set “Related video” to the film on YouTube: links in a Short cannot be clicked.</p></div><div className="flex gap-2">{d.shorts.length > 0 && <RunButton project={p.slug} action="render-shorts" variant="outline" size="sm">Render them again</RunButton>}<RunButton project={p.slug} action="write-shorts" params={{ count: 3 }} variant={d.shorts.length ? "ghost" : "default"} size="sm">{d.shorts.length ? "Write new ones" : "Write three Shorts"}</RunButton></div></div>
        {d.shorts.length ? <div className="divide-y border-y">{d.shorts.map((s) => { const v = voice[s.id]?.voice, e = d.editor?.[s.id], may = !!e?.open; return <article key={s.id} className="grid gap-7 py-7 sm:grid-cols-[13rem_1fr]">{s.at ? <video src={`${media}/shorts/${s.id}.mp4?${s.at}`} controls preload="metadata" className="aspect-[9/16] w-full rounded-lg bg-well" /> : <div className="grid aspect-[9/16] place-items-center rounded-lg bg-well text-[13px] text-muted-foreground">Not rendered yet</div>}
          <div className="min-w-0"><div className="flex items-center gap-2"><h3 className="text-base font-semibold">{s.title}</h3><Copy on={may} text={s.title} label="Copy title" /></div><p className="text-muted-foreground">{s.id}{voice[s.id]?.seconds ? `, ${Math.round(voice[s.id].seconds!)} s` : ""}. {s.why}</p><div className="mt-3"><State level={v === "real" ? "ok" : "warn"}>{{ real: "Real voice", old: "The words changed since it was recorded", test: "Test voice: not for uploading", none: "Not recorded yet" }[v ?? "none"]}</State></div>
            <div className="mt-4 max-w-[60ch] rounded-lg bg-card p-4"><div className="mb-1.5 flex items-center justify-between"><span className="font-medium">Caption</span><Copy on={may} text={s.post} /></div><p className="text-[13px] leading-relaxed whitespace-pre-wrap">{s.post}</p></div>
            <div className="mt-4 flex flex-wrap gap-2">{s.at && may && <Reveal file={`out/package/${p.slug}/shorts/${s.id}.mp4`} label="File for YouTube" />}{s.elsewhere && may && <Reveal file={`out/package/${p.slug}/shorts/${s.id}.reels-tiktok.mp4`} label="File for Reels and TikTok" />}{v !== "real" && <RunButton project={p.slug} action="voice-shorts" params={{ shorts: s.id }} size="sm">Record and render</RunButton>}<RunButton project={p.slug} action="story-shorts" params={{ shorts: s.id }} variant="ghost" size="sm">Check its story</RunButton></div>{s.at && e && <EditorCheck slug={p.slug} e={e} small />}</div></article>; })}</div> : <Empty title="No Shorts yet">Each one tells a story of its own in about a minute, from the facts already checked for this film.</Empty>}</section>
    </Page>
  );
}
