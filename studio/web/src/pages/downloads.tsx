import { ExternalLink } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, qc, useApprovals, useRecords, type Approvals as A, type Project, type Records, type Wait } from "@/lib/api";
import { many, size } from "@/lib/format";
import { Empty, Loading, Oops, Page } from "@/parts/bits";
import { RunButton } from "@/parts/run";
import { Own } from "@/pages/storyboard";

const got = (l: Wait[]) => l.filter((x) => x.pick != null && x.found[x.pick]);
// What a program may fetch. The rest you save from its page yourself.
const fetched = (l: Wait[]) => got(l).filter((x) => !x.found[x.pick!].by_hand);
export const waitingCount = (a: A) => got(a.pictures).length + got(a.film).length + a.posts.length + (a.maps.tiles || a.maps.cities.length ? 1 : 0);

function Picks({ p, kind, list, records }: { p: Project; kind: "pictures" | "film"; list: Wait[]; records: Records["records"] }) {
  const pick = async (scene: string, i: number | null) => {
    const key = ["p", p.slug, "approvals"], was = qc.getQueryData<A>(key);
    qc.setQueryData<A>(key, (a) => a && { ...a, [kind]: a[kind].map((x) => (x.scene === scene ? { ...x, pick: i } : x)) });
    try { await api(`/projects/${p.slug}/picks`, "PUT", { kind, scene, pick: i }); } catch (e) { qc.setQueryData(key, was); toast.error((e as Error).message); }
  };
  return <div className="divide-y border-y">{list.map((w) => (
    <article key={w.scene} className="grid gap-4 py-5 lg:grid-cols-[16rem_1fr]"><div><h3 className="font-medium">{w.scene}</h3><p className="text-[13px]">{w.wanted}</p><p className="mt-1.5 line-clamp-3 text-[13px] text-muted-foreground">{w.line}</p>{w.pick != null && <Button variant="ghost" size="xs" className="mt-2 -ml-2 text-muted-foreground" onClick={() => void pick(w.scene, null)}>Use none of these</Button>}{w.pick != null && w.found[w.pick]?.by_hand && <Yours p={p} kind={kind} scene={w.scene} f={w.found[w.pick]} />}</div>
      {w.found.length ? <div className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-3">{w.found.slice(0, 8).map((x, i) => ({ f: x.naid && records[x.naid] ? { ...x, ...records[x.naid], thumb: records[x.naid].thumb ?? undefined, date: records[x.naid].date ?? undefined } : x, i })).map(({ f, i }) => (
        <div key={i} className="min-w-0"><button onClick={() => void pick(w.scene, i)} aria-pressed={w.pick === i} className={cn("block w-full overflow-hidden rounded-md bg-well ring-offset-2 ring-offset-background transition-shadow", w.pick === i ? "ring-2 ring-primary" : "hover:ring-1 hover:ring-foreground/40")}>{f.thumb ? <img src={f.thumb} alt={f.title} loading="lazy" referrerPolicy="no-referrer" className="h-32 w-full object-contain" /> : <span className="grid h-20 place-items-center px-3 text-center text-[13px]">{f.title}</span>}</button>
          <p className="mt-1.5 line-clamp-2 text-[13px] leading-snug">{f.title}</p><p className="text-[13px] text-muted-foreground">{[f.licence, f.date, f.mb != null && size(f.mb)].filter(Boolean).join(" · ")} {f.page && <a href={f.page} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground">source<ExternalLink className="size-3" /></a>}</p>{f.filed && <p className="text-[13px] text-muted-foreground">In the list “{f.filed}”</p>}{f.naid && <p className="line-clamp-3 text-[13px] text-muted-foreground">US National Archives. {records[f.naid]?.about}</p>}</div>))}</div>
        : <p className="text-muted-foreground">{w.waiting ? "Not searched yet: Wikimedia Commons gave no answer. Search for pictures again later." : `Nothing suitable was found${w.listed ? " in the lists of Wikimedia Commons, whose search did not answer" : ""}. Add your own picture on the storyboard, or show the scene another way.`}</p>}</article>))}</div>;
}

// Some archives give their files freely but ask that programs do not fetch them.
const Yours = ({ p, kind, scene, f }: { p: Project; kind: "pictures" | "film"; scene: string; f: Wait["found"][number] }) => (
  <div className="mt-3 grid justify-items-start gap-2 text-[13px]"><p>This archive asks programs not to fetch its files. Save it from <a href={f.page} target="_blank" rel="noreferrer" className="underline underline-offset-2">its page</a>{kind === "film" ? <>, put it in the project folder as <code className="break-all">assets/footage/{scene}.src.mp4</code>, then press Download.</> : ", then add it here."}</p>
    {kind === "pictures" && <Own key={f.page} slug={p.slug} scene={scene} done={() => {}} from={`${f.naid ? `National Archives Identifier ${f.naid}` : f.title}, ${f.source}. ${f.page ?? ""}`} free={f.licence ?? ""} label="Add the file" />}</div>);

const Head = ({ slug, title, n, action, label }: { slug: string; title: string; n: number; action: string; label: string }) => <div className="mt-9 mb-3 flex flex-wrap items-center justify-between gap-3 first:mt-0"><h2>{title}</h2>{n > 0 && <RunButton project={slug} action={action}>{label}</RunButton>}</div>;

export function Downloads({ p }: { p: Project; sel: string | null }) {
  const q = useApprovals(p.slug); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  return <Waiting p={p} a={q.data} />;
}

function Waiting({ p, a }: { p: Project; a: A }) {
  const theirs = [...a.pictures, ...a.film].some((w) => w.found.some((f) => f.naid)), look = useRecords(p.slug, theirs), records = look.data?.records ?? {};
  const none = !a.pictures.length && !a.film.length && !a.posts.length && !a.maps.tiles && !a.maps.cities.length;
  return (
    <Page title="Downloads" note="What was found for the film waits here. Nothing is downloaded until you say so. Check that each picture shows what the line says, and that its licence suits you."
      actions={<><RunButton project={p.slug} action="find-pictures" variant="outline">Search for pictures</RunButton><RunButton project={p.slug} action="find-film" variant="outline">Search for film</RunButton></>}>
      {theirs && <p className="mb-5 max-w-[72ch] text-[13px] text-muted-foreground">{look.isError || (look.data && !Object.keys(records).length) ? "The US National Archives did not answer, so their finds show only a number. Open the page of each to see it. " : ""}This product uses the National Archives Catalog API but is not endorsed or certified by the National Archives and Records Administration.</p>}
      {none && <Empty title="Nothing to download">Every picture, film and map this project needs is here. After a search, new finds appear on this page.</Empty>}
      {!!a.pictures.length && <><Head slug={p.slug} title="Pictures and documents" n={fetched(a.pictures).length} action="get-pictures" label={`Download ${many(fetched(a.pictures).length, "pick")}`} /><Picks p={p} kind="pictures" list={a.pictures} records={records} /></>}
      {!!a.film.length && <><Head slug={p.slug} title="Archive film" n={got(a.film).length} action="get-film" label={`Download ${many(got(a.film).length, "film")}`} /><Picks p={p} kind="film" list={a.film} records={records} /></>}
      {!!a.posts.length && <><Head slug={p.slug} title="Social posts" n={a.posts.length} action="get-posts" label={`Capture ${many(a.posts.length, "post")}`} /><div className="divide-y border-y">{a.posts.map((x) => <article key={x.scene} className="py-4"><h3 className="font-medium">{x.scene}</h3><a href={x.url} target="_blank" rel="noreferrer" className="break-all underline underline-offset-2">{x.url}</a>{x.quote && <p className="mt-1">“{x.quote}”</p>}<p className="mt-1 text-[13px] text-muted-foreground">{x.line}</p></article>)}</div></>}
      {(a.maps.tiles > 0 || a.maps.cities.length > 0) && <><Head slug={p.slug} title="Map data" n={1} action="get-maps" label="Download map data" /><ul className="divide-y border-y">{a.maps.tiles > 0 && <li className="py-3">{many(a.maps.tiles, "elevation tile")}, about {size(a.maps.mb)}. Without them these maps are flat.</li>}{a.maps.cities.map((c) => <li key={c} className="py-3">{c}</li>)}</ul></>}
    </Page>
  );
}
