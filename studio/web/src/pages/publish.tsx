import type { ReactNode } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { usePublish, type ToDo, type Project } from "@/lib/api";
import { ago, clock, many, size } from "@/lib/format";
import { Empty, Loading, Notes, Oops, Page, State } from "@/parts/bits";
import { EditorCheck } from "@/parts/editor";
import { NewsCheck } from "@/parts/news";
import { RunButton } from "@/parts/run";
import { UploadList } from "@/parts/upload";
import { ShortsBrief } from "@/pages/shorts";

// What has to be right before the upload, then the upload itself, step by step.
export function Publish({ p }: { p: Project; sel: string | null }) {
  const q = usePublish(p.slug); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const d = q.data, film = d.editor?.film, draft = d.editor?.draft, news = d.news, changed = p.shots.filter((s) => !s.rendered).length, late = changed > 0 || !!p.video?.old, up = d.upload?.up, fresh = p.left.find((x) => x.id === "news")?.state !== "todo";
  // The list the Overview shows too, with what to press for each.
  const act: Record<ToDo["id"], ReactNode> = {
    film: p.video && <RunButton project={p.slug} action="render" size="sm">{late ? "Render the changes" : "Render again"}</RunButton>, corrections: <Button asChild variant="outline" size="sm"><Link href={`/film/${p.slug}/corrections`}>See them</Link></Button>, news: null, // its card is below
    editor: film?.state === "new" && !film.behind && <RunButton project={p.slug} action="check-edit" params={{ what: "film" }} size="sm" variant="outline">Have it checked</RunButton>, package: d.words && <RunButton project={p.slug} action="package" size="sm">{d.built ? "Build it again" : "Build it"}</RunButton> };
  const row = (x: ToDo) => <li key={x.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2.5"><span><span className="block text-[13px] text-muted-foreground">{x.name}</span><State level={x.state === "ok" ? "ok" : x.state === "todo" ? "warn" : "idle"} className="whitespace-normal">{x.text}{x.id === "news" && x.state === "ok" && news && `, checked ${ago(news.at)}`}</State></span>{x.state === "todo" && act[x.id]}</li>;
  const bad = (p.checks.render ?? []).filter((c) => c.level === "fail" || c.level === "warn");
  const said = <>{film && film.state !== "none" && <EditorCheck slug={p.slug} e={film} draft={draft && !draft.behind ? draft : undefined} />}{film && !film.open && draft && !draft.behind && draft.at && <EditorCheck slug={p.slug} e={draft} />}</>, today = <NewsCheck slug={p.slug} news={news} when="before you upload" />;
  return (
    <Page title="Publish" note="The steps of YouTube’s own upload screens, in order, with what to paste at each. You do the uploading: nothing leaves this Mac." actions={d.words && d.built && !p.pack.stale && <RunButton project={p.slug} action="package" variant="outline">Build the package again</RunButton>}>
      {up && d.upload && <div className="mb-12"><UploadList p={p} d={d} /></div>}
      <section className="mb-6 grid gap-7 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        {p.video ? <video src={`/media/${p.video.file}?${new Date(p.video.at).getTime()}`} controls preload="metadata" className="aspect-video w-full rounded-lg bg-well" /> : <Empty title="The film is not rendered yet" action={<RunButton project={p.slug} action="render">Render the film</RunButton>} />}
        <div><h2>{up ? "The film as it is now" : "Before you upload"}</h2>{p.video && <p className="mt-0.5 text-[13px] break-all text-muted-foreground">{p.video.file.replace(/^out\//, "")}, {p.film && clock(p.film.seconds)}, {size(p.video.mb)}, rendered {ago(p.video.at)}</p>}<ul className="mt-3 divide-y border-y">
          {p.left.map(row)}
        </ul>{!up && bad.length > 0 && <div className="mt-4"><Notes list={bad.map((c) => ({ level: c.level, text: `${c.name}${c.detail ? `: ${c.detail}` : ""}` }))} /></div>}</div>
      </section>
      <div className="mb-14 space-y-5">{film && !film.open && said}{!fresh && today}{(film?.open || fresh) && <details><summary className="cursor-pointer text-muted-foreground hover:text-foreground">{film?.open && fresh ? (news ? "What the editor and the news check said" : "What the editor said, and the news check") : film?.open ? "What the editor said" : "The news check"}</summary><div className="mt-4 space-y-5">{film?.open && said}{fresh && today}</div></details>}</div>
      {!up && (d.upload && p.video ? <div className="mb-14"><UploadList p={p} d={d} /></div> : null)}
      <section className="max-w-[52rem]"><div className="mb-3 flex items-center justify-between gap-3"><h2>Shorts</h2><Button asChild variant="outline" size="sm"><Link href={`/film/${p.slug}/shorts`}>Open Shorts</Link></Button></div><ShortsBrief slug={p.slug} /></section>
    </Page>
  );
}
