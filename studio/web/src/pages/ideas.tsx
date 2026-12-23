import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useParams, useSearchParams } from "wouter";
import { ArrowRight, Bookmark, Check, ExternalLink, EyeOff, Minus, RotateCcw, Settings2, X } from "lucide-react";
import { cn } from "cn";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { IDEAS, api, refresh, useIdeas, useJobs, type Idea, type IdeasData, type Link as Kind, type Source } from "@/lib/api";
import { ago, count, many } from "@/lib/format";
import { Empty, Loading, Notes, Oops, Page } from "@/parts/bits";
import { NewFilm } from "@/parts/new-film";
import { RunButton } from "@/parts/run";

const LINK: Record<Kind, { word: string; means: string; tone: string; line: string }> = {
  direct: { word: "Direct link", means: "The same dispute is still open", tone: "text-ok", line: "border-solid border-ok" },
  cause: { word: "Helped cause it", means: "A source says the past helped bring today about", tone: "text-ok", line: "border-solid border-ok" },
  parallel: { word: "Only alike", means: "The film may show the likeness, not claim a cause", tone: "text-warn", line: "border-dashed border-warn" },
  none: { word: "No link", means: "Nothing in the news leads here now", tone: "text-muted-foreground", line: "border-dotted border-muted-foreground" },
};
const STAYS = { months: "News will last months", weeks: "News will last weeks", days: "News will be over in days" };
const day = (d: string) => { const t = new Date(d); return !d || Number.isNaN(+t) ? d : t.toLocaleDateString("en-GB", { ...(d.length > 7 ? { day: "numeric" } : {}), month: "short", year: "numeric", timeZone: "UTC" }); };
const LinkWord = ({ kind }: { kind: Kind }) => { const I = kind === "parallel" || kind === "none" ? Minus : Check; return <span className={cn("inline-flex items-center gap-1.5 text-[13px] font-medium whitespace-nowrap", LINK[kind].tone)}><I className="size-3.5" strokeWidth={2.25} />{LINK[kind].word}</span>; };

export const Sources = ({ list }: { list: Source[] }) => list.length ? <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[13px] text-muted-foreground">{list.map((s) => <a key={s.url} href={s.url} target="_blank" rel="noreferrer" title={s.title} className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-foreground">{s.publisher || s.title}{s.date && `, ${day(s.date)}`}{s.unseen && <span className="text-warn">(not opened)</span>}<ExternalLink className="size-3" /></a>)}</p> : null;

// Two ways in: from the news, or from a piece of history you already like.
function Search({ d }: { d: IdeasData }) {
  const [from, setFrom] = useState<"news" | "history">("news"), [given] = useSearchParams(), about = given.get("about") ?? "", [text, setText] = useState(about.slice(0, 300)), [tube, setTube] = useState(true), t = text.trim(), news = from === "news";
  const { data: jobs } = useJobs(), busy = jobs?.find((j) => j.action === "find-ideas" && ["queued", "running"].includes(j.state));
  const params = news ? { ...(t ? { about: t } : {}), ...(d.setup.youtube && !tube ? { youtube: false } : {}) } : { topic: t }, bad = news ? t.length > 0 && t.length < 3 : t.length < 3;
  return (
    <section className="mb-9 rounded-xl bg-card p-5" aria-label="Find ideas">
      <div className="mb-3 flex gap-1" role="group" aria-label="Start from">{([["news", "From the news"], ["history", "From a piece of history"]] as const).map(([id, name]) => <button key={id} aria-pressed={from === id} onClick={() => setFrom(id)} className={cn("rounded-md px-2.5 py-1 text-[13px]", from === id ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>{name}</button>)}</div>
      <form className="flex flex-wrap gap-2" onSubmit={(e) => e.preventDefault()}><Input value={text} maxLength={300} onChange={(e) => setText(e.target.value)} aria-label={news ? "Subject, optional" : "The piece of history"} placeholder={news ? "Any subject, or name one: the Red Sea, the Arctic, rare earths" : "The Suez Crisis, 1956"} className="min-w-64 flex-1 bg-background" />
        <RunButton project={IDEAS} action="find-ideas" params={params} disabled={bad || !!busy || !d.setup.claude}>{busy ? "Searching" : "See the cost"}</RunButton></form>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px] text-muted-foreground">
        <p className="max-w-[68ch]">{busy ? <>{busy.label}: <Link href={`/runs/${busy.id}`} className="text-foreground underline underline-offset-2">see the log</Link>. The ideas appear here when it is done.</> : !d.setup.claude ? "Claude is not set up yet. In a terminal, run: ant auth login" : news ? "Finds stories in the news now and the history that explains them." : "Finds out whether anything in the news makes this worth telling now. It says so if nothing does."}</p>
        {news && (d.setup.youtube ? <div className="flex items-center gap-3"><label className="flex items-center gap-2"><Switch checked={tube} onCheckedChange={setTube} />Look at YouTube too</label><Watch d={d} /></div> : <Watch d={d} />)}</div>
    </section>
  );
}

// What to look at on YouTube, for the ideas and for Trending.
export function Watch({ d }: { d: { settings: IdeasData["settings"]; setup: { youtube: boolean } } }) {
  const [open, setOpen] = useState(false), [searches, setS] = useState(""), [channels, setC] = useState("");
  useEffect(() => { if (open) { setS(d.settings.searches.join("\n")); setC(d.settings.channels.join("\n")); } }, [open]); // eslint-disable-line
  const list = (s: string) => s.split("\n").map((x) => x.trim()).filter(Boolean);
  return (
    <Dialog open={open} onOpenChange={setOpen}><DialogTrigger asChild><Button variant="ghost" size="sm"><Settings2 />{d.setup.youtube ? "What to look at" : "Add YouTube"}</Button></DialogTrigger><DialogContent className="sm:max-w-[520px]"><DialogHeader><DialogTitle>What to look at on YouTube</DialogTitle><DialogDescription>The most watched videos for each search, and the latest from each channel. Trending shows them, and Ideas looks at the last 90 days of them. It is free.</DialogDescription></DialogHeader>
      {!d.setup.youtube && <Notes list={[{ level: "warn", text: "There is no YouTube key yet, so Trending is empty and ideas come from the news alone. Create a free key for “YouTube Data API v3” in Google Cloud and add YOUTUBE_API_KEY=... to the .env file in video-pipeline-v2." }]} />}
      <div className="grid gap-4"><div className="grid gap-1.5"><Label htmlFor="searches">Searches, one on each line</Label><Textarea id="searches" rows={5} value={searches} onChange={(e) => setS(e.target.value)} /></div><div className="grid gap-1.5"><Label htmlFor="channels">Channels, one on each line</Label><Textarea id="channels" rows={4} value={channels} onChange={(e) => setC(e.target.value)} placeholder="@channelname" /></div></div>
      <DialogFooter><Button onClick={async () => { try { await api("/ideas/settings", "PUT", { searches: list(searches), channels: list(channels) }); await refresh(IDEAS); setOpen(false); toast.success("Saved"); } catch (e) { toast.error((e as Error).message); } }}>Save</Button></DialogFooter></DialogContent></Dialog>
  );
}

const mark = async (i: Idea, status: Idea["status"], say: string) => { try { await api(`/ideas/${i.id}`, "PUT", { status }); await refresh(IDEAS); toast.success(say, { action: { label: "Undo", onClick: () => void api(`/ideas/${i.id}`, "PUT", { status: i.status }).then(() => refresh(IDEAS)) } }); } catch (e) { toast.error((e as Error).message); } };

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h3 className="mb-1 font-medium">{title}</h3>{children}</section>;
// Today at the top, the past at the bottom, and between them what holds the two together.
function Detail({ i, d, close }: { i: Idea; d: IdeasData; close: () => void }) {
  const L = LINK[i.link.kind], rivals = d.rivals[i.id] ?? [], old = (Date.now() - new Date(i.found).getTime()) / 864e5;
  return (
    <aside aria-label={i.title} className="flex h-full flex-col overflow-y-auto border-l bg-card" onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b bg-card px-5 py-3"><h2 className="pt-0.5 text-pretty">{i.title}</h2><Button variant="ghost" size="icon-sm" aria-label="Close" onClick={close}><X /></Button></div>
      <div className="space-y-6 p-5">
        <div className="flex flex-wrap gap-2">{i.status === "made" && i.film && d.films.includes(i.film) ? <Button asChild><Link href={`/film/${i.film}`}>Open the film<ArrowRight /></Link></Button> : <NewFilm key={i.id} taken={d.films} setup={d.setup} idea={i} />}
          {i.status === "new" && <><Button variant="outline" onClick={() => void mark(i, "saved", "Saved for later")}><Bookmark />Save</Button><Button variant="ghost" onClick={() => void mark(i, "dismissed", "Dismissed")}><EyeOff />Dismiss</Button></>}{(i.status === "saved" || i.status === "dismissed") && <Button variant="ghost" onClick={() => void mark(i, "new", "Put back")}><RotateCcw />Put back</Button>}</div>
        {(i.notes.length > 0 || old > 30) && <Notes list={[...(old > 30 ? ["This was found over a month ago, so the news may have moved. Search for its history again before you make it"] : []), ...i.notes].map((text) => ({ level: "warn", text }))} />}
        <p className="text-[15px] leading-relaxed">{i.why}</p>
        <div>
          <Part title={`Now${i.current.date ? `, ${day(i.current.date)}` : ""}`}><p>{i.current.what || "Nothing in the news leads here at the moment."}</p><Sources list={i.current.sources} /></Part>
          <div className={cn("my-3 ml-1 border-l-2 py-1 pl-4", L.line)}><LinkWord kind={i.link.kind} /><p className="text-[13px] text-muted-foreground">{L.means}.</p>{i.link.why && <p className="mt-2">{i.link.why}</p>}{i.link.quote && <p className="mt-2 text-muted-foreground">“{i.link.quote.replace(/^["“]|["”]$/g, "")}”</p>}<Sources list={i.link.sources} /></div>
          <Part title={`Then, ${i.history.when}`}><p>{i.history.what}</p><Sources list={i.history.sources} /></Part>
        </div>
        <Part title="Angle"><p>{i.angle}</p></Part>
        <Part title={STAYS[i.stays.for]}><p className="text-muted-foreground">{i.stays.why}</p></Part>
        <Part title="What it can be made from"><dl className="space-y-2">{([["Documents", i.make.sources], ["Pictures and film", i.make.pictures], ["Maps and 3D", i.make.maps]] as const).filter(([, v]) => v).map(([k, v]) => <div key={k}><dt className="text-[13px] text-muted-foreground">{k}</dt><dd>{v}</dd></div>)}</dl></Part>
        {i.risks.length > 0 && <Part title="What could go wrong"><ul className="list-disc space-y-1 pl-4">{i.risks.map((r) => <li key={r}>{r}</li>)}</ul></Part>}
        {rivals.length > 0 && <Part title="Already on YouTube"><ul className="divide-y">{rivals.map((r) => <li key={r.id} className="py-2"><a href={`https://www.youtube.com/watch?v=${r.id}`} target="_blank" rel="noreferrer" className="underline-offset-2 hover:underline">{r.title}</a><span className="block text-[13px] text-muted-foreground">{r.channel}{r.subscribers != null && `, ${count(r.subscribers)} subscribers`} · {r.views != null ? `${count(r.views)} views` : "views hidden"} · {day(r.published)} · {r.minutes} min</span></li>)}</ul><p className="mt-1 text-[13px] text-muted-foreground">Numbers from YouTube, read {ago(rivals[0].read)}. Deleted after 30 days.</p></Part>}
      </div>
    </aside>
  );
}

const TABS = [["new", "New"], ["saved", "Saved"], ["made", "Made"], ["dismissed", "Dismissed"]] as const;
export function Ideas() {
  const q = useIdeas(), { id } = useParams<{ id?: string }>(), [, go] = useLocation(), [tab, setTab] = useState<Idea["status"]>("new");
  useEffect(() => { document.title = "Ideas · Studio"; return () => { document.title = "Studio"; }; }, []);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const d = q.data, idea = d.ideas.find((i) => i.id === id), shown = d.ideas.filter((i) => i.status === tab), last = d.searches.at(-1);
  return (
    <div className="flex min-h-0 flex-1"><div className="min-w-0 flex-1 overflow-y-auto"><Page title="Ideas" note="Every idea joins something happening now to the history that explains it.">
      <Search d={d} />
      {last && <p className="mb-5 max-w-[76ch] text-pretty"><span className="text-muted-foreground">Last search, {ago(last.at)}: </span>{last.verdict}</p>}
      {d.ideas.length > 0 && <div className="mb-2 flex flex-wrap gap-1">{TABS.map(([t, name]) => { const n = d.ideas.filter((i) => i.status === t).length; return <button key={t} aria-pressed={tab === t} onClick={() => setTab(t)} className={cn("rounded-md px-2.5 py-1 text-[13px]", tab === t ? "bg-accent font-medium" : "text-muted-foreground hover:text-foreground")}>{name} {n}</button>; })}</div>}
      {shown.length ? <div className="divide-y border-y">{shown.map((i) => <button key={i.id} aria-pressed={i.id === id} onClick={() => go(i.id === id ? "/ideas" : `/ideas/${i.id}`)} className={cn("block w-full px-3 py-4 text-left transition-colors", i.id === id ? "bg-accent" : "hover:bg-card")}>
        <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1"><span className="text-base font-semibold tracking-tight">{i.title}</span><LinkWord kind={i.link.kind} /></span>
        <span className="mt-2 grid max-w-[82ch] grid-cols-[3rem_1fr] gap-x-3 gap-y-1"><span className="text-muted-foreground">Now</span><span className="line-clamp-2">{i.current.what || "Nothing in the news"}</span><span className="text-muted-foreground">Then</span><span className="line-clamp-2">{i.history.when}: {i.history.what}</span></span>
        <span className="mt-2 flex flex-wrap gap-x-4 text-[13px] text-muted-foreground"><span>{STAYS[i.stays.for]}</span><span>{i.minutes} min film</span><span>found {ago(i.found)}</span>{i.notes.length > 0 && <span className="text-warn">{many(i.notes.length, "thing")} to check</span>}</span></button>)}</div>
        : d.ideas.length ? <Empty title={{ new: "No new ideas", saved: "Nothing saved yet", made: "No film made from an idea yet", dismissed: "Nothing dismissed" }[tab]} /> : <Empty title="No ideas yet">Search the news above, or start from a piece of history you like. You see the cost first.</Empty>}
    </Page></div>
      {idea && <div className="w-[29rem] shrink-0 max-lg:fixed max-lg:inset-y-0 max-lg:right-0 max-lg:z-40 max-lg:w-[min(29rem,100vw)] max-lg:shadow-2xl"><Detail key={idea.id} i={idea} d={d} close={() => go("/ideas")} /></div>}
    </div>
  );
}
