import { useState, type ReactNode } from "react";
import { Link } from "wouter";
import { Button } from "@/components/ui/button";
import { useEditor, type Project, type Work } from "@/lib/api";
import { ago, clock, kind, many, money } from "@/lib/format";
import { Empty, Loading, Oops, Page, State, Tab } from "@/parts/bits";
import { Requests } from "@/parts/requests";

// What the editor did with the finished film: what it measured, what it saw in every shot, how its second look ruled, and what it
// was asked. Answering its findings happens on Publish.
const FITS = { yes: ["ok", "Fits"], partly: ["warn", "Partly fits"], no: ["fail", "Does not fit"] } as const;
const Section = ({ title, note, children }: { title: string; note: string; children: ReactNode }) => <section className="mt-12"><h2>{title}</h2><p className="mt-0.5 mb-4 max-w-[72ch] text-muted-foreground">{note}</p>{children}</section>;

function Shots({ p, w }: { p: Project; w: Work }) {
  const found = new Set(w.report.findings.filter((x) => x.by === "eye").map((x) => x.shot)), sets = { all: w.shots, look: w.shots.filter((s) => s.fits === "no" || s.fits === "partly"), found: w.shots.filter((s) => found.has(s.id)) }, [tab, set] = useState<keyof typeof sets>("all"), [more, setMore] = useState(false), list = sets[tab], shown = more ? list : list.slice(0, 12);
  return <><div className="mb-3 flex flex-wrap gap-1"><Tab on={tab === "all"} pick={() => set("all")} label="All shots" n={sets.all.length} />{sets.look.length > 0 && <Tab on={tab === "look"} pick={() => set("look")} label="Did not fully fit" n={sets.look.length} />}{sets.found.length > 0 && <Tab on={tab === "found"} pick={() => set("found")} label="With a finding" n={sets.found.length} />}</div>
    <ul className="divide-y border-y">{shown.map((s) => <li key={s.id} className="grid gap-x-5 gap-y-2 py-4 sm:grid-cols-[11rem_minmax(0,1fr)]">
      <Link href={`/film/${p.slug}/preview/${s.id}`} aria-label={`See ${s.id} in the Preview`} className="block overflow-hidden rounded-md bg-well">{p.thumbs[s.id] ? <img loading="lazy" src={`/media/project/${p.slug}/runs/${p.thumbs[s.id]}`} alt="" className="aspect-video w-full object-cover" /> : <span className="block aspect-video" />}</Link>
      <div className="min-w-0"><p className="flex flex-wrap items-center gap-x-3 text-[13px] text-muted-foreground"><span><b className="font-medium text-foreground">{s.id}</b> {clock(s.at)} · {kind(s.visual)} · {s.seconds} s</span>{s.fits && <State level={FITS[s.fits][0]}>{FITS[s.fits][1]}</State>}</p>
        <dl className="mt-1.5 grid grid-cols-[3rem_minmax(0,1fr)] gap-x-3 gap-y-1"><dt className="text-[13px] text-muted-foreground">Saw</dt><dd>{s.shows || <span className="text-muted-foreground">Not kept</span>}</dd><dt className="text-[13px] text-muted-foreground">Heard</dt><dd className="text-muted-foreground">{s.said || "Music only"}</dd></dl>
        {w.report.findings.filter((x) => x.by === "eye" && x.shot === s.id).map((x) => <p key={x.id} className="mt-2 max-w-[68ch] rounded-md bg-card px-3 py-2 text-[13px]">{x.text} <span className="text-muted-foreground">{x.fix}</span></p>)}</div></li>)}</ul>
    {list.length > 12 && <Button variant="ghost" size="sm" className="mt-2" onClick={() => setMore(!more)}>{more ? "Show fewer" : `Show all ${list.length}`}</Button>}</>;
}

export function EditorPage({ p }: { p: Project; sel: string | null }) {
  const q = useEditor(p.slug), [what, setWhat] = useState("film"); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const shorts = Object.entries(q.data.others).filter(([, w]) => w.report.state !== "none"), w = what === "film" ? q.data.film : q.data.others[what] ?? q.data.film, r = w.report, to = `/film/${p.slug}/publish`;
  if (r.state === "none" && !shorts.length) return <div className="p-8"><Empty title="There is no finished film to look at yet">Render the whole film first. The editor then checks the file you would upload.</Empty></div>;
  const dropped = w.ruled.filter((x) => !x.keep), kept = w.ruled.filter((x) => x.keep), now = w.shots.filter((s) => s.now).length;
  return <Page title="Editor" note="What the editor did with the finished film: what it measured, what it saw in every shot, and what it was asked. You answer its findings on Publish." actions={<Button asChild variant={r.open ? "outline" : "default"}><Link href={to}>{r.state === "new" ? "Have it checked" : r.open ? "Go to Publish" : "Answer its findings"}</Link></Button>}>
    {shorts.length > 0 && <div className="mb-5 flex gap-1"><Button size="sm" variant={what === "film" ? "secondary" : "ghost"} onClick={() => setWhat("film")}>The film</Button>{shorts.map(([id]) => <Button key={id} size="sm" variant={what === id ? "secondary" : "ghost"} onClick={() => setWhat(id)}>{id}</Button>)}</div>}
    <section className="rounded-lg bg-card px-5 py-4"><State level={r.open ? "ok" : r.state === "new" ? "idle" : "warn"}>{r.open ? "Passed" : r.why}</State>{r.at && <p className="mt-0.5 text-[13px] text-muted-foreground">{[r.file?.replace(/^out\//, ""), `checked ${ago(r.at)}`, r.usd != null && money(r.usd), now > 0 && now < w.shots.length && `${many(now, "shot")} looked at, the rest kept from the check before`].filter(Boolean).join(" · ")}</p>}
      {r.verdict && <div className="mt-3 max-w-[76ch] space-y-1"><p>{r.verdict}</p><p className="text-muted-foreground"><span className="text-foreground">Opening:</span> {r.opening}</p><p className="text-muted-foreground"><span className="text-foreground">Ending:</span> {r.ending}</p></div>}</section>
    {w.measures.length > 0 && <Section title="What it measured" note="Worked out from the file itself, without Claude. Free, and done after every full render."><ul className="divide-y border-y">{w.measures.map((m) => <li key={m.id} className="flex flex-wrap items-baseline gap-x-4 py-2.5"><span className="w-52 font-medium">{m.name}</span><span className="min-w-0 flex-1 basis-60 text-[13px] text-muted-foreground">{m.how}</span><State level={m.found ? "warn" : "ok"}>{m.found ? `${m.found} found` : "None"}</State></li>)}</ul></Section>}
    {w.shots.length > 0 && <Section title="What it saw, shot by shot" note="Claude was shown three moments of every shot, six of a long one, beside the words said over it."><Shots key={what} p={p} w={w} /></Section>}
    {r.state !== "new" && r.state !== "none" && <Section title="The second look" note="Claude then saw the whole film at a glance and ruled on its own findings, to drop what was wrong or only taste.">{!w.kept ? <p className="text-muted-foreground">Not kept for this check: it was made before the rulings were saved. They will be from the next check on.</p>
      : <>{w.ruled.length === 0 && <p className="text-muted-foreground">There was nothing to rule on.</p>}{[["Kept", kept], ["Dropped", dropped]].map(([name, l]) => (l as Work["ruled"]).length > 0 && <div key={name as string} className="mt-5 first:mt-0"><h3 className="mb-1 font-medium">{name as string} {(l as Work["ruled"]).length}</h3><ul className="divide-y border-y">{(l as Work["ruled"]).map((x, i) => <li key={i} className="py-3"><p className="max-w-[72ch]"><b className="font-medium">{x.shot}</b> {x.text}</p>{x.why && <p className="mt-0.5 max-w-[72ch] text-[13px] text-muted-foreground">{x.why}</p>}</li>)}</ul></div>)}</>}</Section>}
    <Requests slug={p.slug} step="editor" />
  </Page>;
}
