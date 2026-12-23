import { useEffect, useState, type ReactNode } from "react";
import { Link, Redirect, Route, Switch, useLocation, useParams } from "wouter";
import { Box, ChartLine, Clapperboard, Download, FileText, Flag, Film, FlaskConical, Gauge, LayoutGrid, Lightbulb, LoaderCircle, Menu, MonitorPlay, QrCode, Scissors, ScrollText, Smartphone, Square, TrendingUp, Upload, RefreshCw, WifiOff, Workflow } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { api, onPhone, openNow, useApprovals, useJobs, useLive, useOnline, useOutdated, useProject, type Job, type Project } from "@/lib/api";
import { Loading, Oops } from "@/parts/bits";
import { place, starter } from "@/lib/format";
import { RunProvider } from "@/parts/run";
import { Strip } from "@/parts/strip";
import { ScriptAgent } from "@/pages/agent";
import { Corrections } from "@/pages/corrections";
import { Downloads, waitingCount } from "@/pages/downloads";
import { EditorPage } from "@/pages/editor";
import { Evals } from "@/pages/evals";
import { Ideas } from "@/pages/ideas";
import { Overview } from "@/pages/overview";
import { Phone } from "@/pages/phone";
import { Preview } from "@/pages/preview";
import { Projects } from "@/pages/projects";
import { Publish } from "@/pages/publish";
import { Results } from "@/pages/results";
import { Runs } from "@/pages/runs";
import { Script } from "@/pages/script";
import { Shorts } from "@/pages/shorts";
import { Storyboard } from "@/pages/storyboard";
import { Three } from "@/pages/three";
import { TrendingPage } from "@/pages/trending";

// One film's pages, in the order the work goes: make it, look it over, put it out.
const GROUPS = [
  [null, [["", "Overview", Gauge]]],
  ["Make", [["agent", "Script agent", Workflow], ["script", "Script", FileText], ["downloads", "Downloads", Download], ["storyboard", "Storyboard", LayoutGrid]]],
  ["Review", [["3d", "3D shots", Box], ["preview", "Preview", MonitorPlay], ["editor", "Editor", Scissors], ["corrections", "Corrections", Flag]]],
  ["Release", [["publish", "Publish", Upload], ["shorts", "Shorts", Smartphone], ["results", "Results", ChartLine]]],
] as const;
const PAGES = GROUPS.flatMap(([, pages]) => [...pages]);

const Item = ({ to, on, icon: I, children, count }: { to: string; on: boolean; icon: typeof Film; children: ReactNode; count?: number }) => (
  <Link href={to} aria-current={on ? "page" : undefined} aria-label={typeof children === "string" ? `${children}${count ? `, ${count}` : ""}` : undefined} className={cn("flex h-8 items-center gap-2.5 max-md:h-10 rounded-md px-2.5 text-sm transition-colors", on ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}>
    <I className={cn("size-4 shrink-0", on && "text-primary")} /><span>{children}</span>{!!count && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs leading-[1.15rem] font-semibold text-primary-foreground">{count}</span>}
  </Link>
);

// What is running now, on every page. Its own work first: that can be stopped from here.
const running = (jobs?: Job[]) => jobs?.find((j) => j.state === "running" && !j.by) ?? jobs?.find((j) => j.state === "running");
function Dock() {
  const { data: jobs } = useJobs(), now = running(jobs), next = jobs?.filter((j) => j.state === "queued") ?? [];
  if (!now) return null;
  const part = now.progress ? now.progress.done / now.progress.of : null;
  return (
    <div className="m-2 rounded-lg border bg-card p-3 text-[13px]">
      <Link href={`/runs/${now.id}`} className="block font-medium hover:underline">{now.label}</Link><div className="text-muted-foreground">{[place(now.project).name, starter(now.by)].filter(Boolean).join(" · ")}</div>
      <div className="mt-2 h-1 overflow-hidden rounded bg-muted" role="progressbar" aria-valuenow={part == null ? undefined : Math.round(part * 100)}><i className={cn("block h-full rounded bg-live transition-[width]", part == null && "w-1/3 animate-pulse")} style={part == null ? undefined : { width: `${Math.max(3, part * 100)}%` }} /></div>
      <div className="mt-2 flex items-center justify-between text-muted-foreground"><span>{now.progress ? `${now.progress.done} of ${now.progress.of}` : "Working"}{next.length ? ` · ${next.length} waiting` : ""}</span>{!now.by && <Button variant="ghost" size="xs" onClick={() => void api(`/jobs/${now.id}/stop`, "POST", {})}><Square />Stop</Button>}</div>
    </div>
  );
}

function Links({ slug }: { slug?: string }) {
  const [at] = useLocation(), page = at.split("/")[3] ?? "", { data: jobs } = useJobs(), busy = jobs?.filter((j) => ["running", "queued"].includes(j.state)).length;
  return <>
    <Link href="/" className="flex h-14 shrink-0 items-center gap-2.5 px-4 font-semibold tracking-tight"><Clapperboard className="size-5 text-primary" />Studio</Link>
    <div className="flex-1 space-y-0.5 overflow-y-auto px-2 max-md:pb-4">
      <Item to="/" on={at === "/"} icon={Film}>Films</Item><Item to="/trending" on={at.startsWith("/trending")} icon={TrendingUp}>Trending</Item><Item to="/ideas" on={at.startsWith("/ideas")} icon={Lightbulb}>Ideas</Item><Item to="/runs" on={at.startsWith("/runs")} icon={ScrollText} count={busy}>Runs</Item><Item to="/evals" on={at.startsWith("/evals")} icon={FlaskConical}>Evals</Item>
      {slug && <><div className="truncate px-2.5 pt-5 pb-1.5 text-[13px] font-medium" title={slug}>{slug}</div><ProjectItems slug={slug} page={page} /></>}
    </div>
    {!onPhone && <div className="px-2 pb-2"><Item to="/phone" on={at === "/phone"} icon={QrCode}>On your phone</Item></div>}
    <Dock />
  </>;
}
// Beside the page when there is room. In a narrow window a bar on top, which opens the same menu over the page.
function Rail({ slug }: { slug?: string }) {
  const [open, setOpen] = useState(false), [at] = useLocation(), { data: jobs } = useJobs(), now = running(jobs); useEffect(() => setOpen(false), [at]);
  useEffect(() => { const wide = matchMedia("(min-width: 48rem)"), shut = () => wide.matches && setOpen(false); wide.addEventListener("change", shut); return () => wide.removeEventListener("change", shut); }, []);
  return <Sheet open={open} onOpenChange={setOpen}>
    <nav className="flex w-56 shrink-0 flex-col border-r bg-rail max-md:hidden" aria-label="Main"><Links slug={slug} /></nav>
    <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-rail px-1.5 md:hidden">
      <SheetTrigger asChild><Button variant="ghost" size="icon-lg" aria-label="Menu"><Menu className="size-5" /></Button></SheetTrigger>
      <Link href={slug ? `/film/${slug}` : "/"} className="min-w-0 flex-1 truncate py-2 font-medium">{slug ?? "Studio"}</Link>
      {now && <Button asChild variant="ghost" size="sm" className="shrink-0 text-live"><Link href={`/runs/${now.id}`} aria-label={`Running: ${now.label}`}><LoaderCircle className="animate-spin" />{now.progress ? `${now.progress.done} of ${now.progress.of}` : "Working"}</Link></Button>}
    </header>
    <SheetContent side="left" aria-describedby={undefined} className="w-72 max-w-[85vw] gap-0 bg-rail data-[state=closed]:duration-150 data-[state=open]:duration-200">
      <SheetTitle className="sr-only">Menu</SheetTitle><nav aria-label="Main" className="flex min-h-0 flex-1 flex-col" onClick={(e) => { if ((e.target as HTMLElement).closest("a")) setOpen(false); }}><Links slug={slug} /></nav></SheetContent>
  </Sheet>;
}
function ProjectItems({ slug, page }: { slug: string; page: string }) {
  const { data } = useApprovals(slug), { data: p } = useProject(slug);
  const count = (id: string) => (id === "downloads" && data ? waitingCount(data) : id === "corrections" ? p && openNow(p).length : id === "3d" && !p?.online?.film ? p?.looks?.look : undefined);
  return GROUPS.map(([group, pages]) => <div key={group ?? "film"} role={group ? "group" : undefined} aria-label={group ?? undefined} className={cn("space-y-0.5", group && "pt-3")}>
    {group && <div aria-hidden className="px-2.5 pb-1 text-xs text-muted-foreground">{group}</div>}
    {pages.map(([id, name, I]) => <Item key={id} to={`/film/${slug}${id ? `/${id}` : ""}`} on={page === id} icon={I} count={count(id)}>{name}</Item>)}</div>);
}

function ProjectPage() {
  const { slug = "", page = "", sel } = useParams<{ slug: string; page?: string; sel?: string }>(), q = useProject(slug), [, go] = useLocation();
  useEffect(() => { document.title = `${PAGES.find(([id]) => id === page)?.[1] ?? "Studio"} · ${slug}`; }, [slug, page]);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const p: Project = q.data, props = { p, sel: sel ?? null };
  if (page === "preview") return <Preview {...props} />; // it draws the strip itself, with the playhead
  const body = { "": <Overview {...props} />, agent: <ScriptAgent {...props} />, script: <Script {...props} />, storyboard: <Storyboard {...props} />, corrections: <Corrections {...props} />, downloads: <Downloads {...props} />, editor: <EditorPage {...props} />, shorts: <Shorts {...props} go={(id) => go(`/film/${slug}/shorts${id ? `/${id}` : ""}`)} />, "3d": <Three {...props} go={(id) => go(`/film/${slug}/3d/${id}`)} />, publish: <Publish {...props} />, results: <Results {...props} /> }[page];
  if (!body) return <Redirect to={`/film/${slug}${page === "approvals" ? "/downloads" : ""}`} />; // what Downloads was called before
  return <><div className="min-h-0 flex-1 overflow-y-auto">{body}</div>{/* Its blocks are too thin to press in a narrow window. */}<div className="max-md:hidden"><Strip p={p} selected={page === "storyboard" ? sel : null} onPick={(id) => go(`/film/${slug}/storyboard/${id}`)} /></div></>;
}

export function App() {
  useLive(); const online = useOnline(), outdated = useOutdated(), [at] = useLocation(), slug = at.match(/^\/film\/([^/]+)/)?.[1];
  return (
    <RunProvider><div className="flex h-full max-md:flex-col"><Rail slug={slug} />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {!online && <div role="alert" className="flex items-center gap-2 bg-warn px-4 py-1.5 text-[13px] font-medium text-background"><WifiOff className="size-4" />{onPhone ? "The Mac is not answering. Is it awake, with the Studio running, and on the same Wi-Fi?" : "The Studio has stopped. Start it again with npm run studio. Running jobs carry on."}</div>}
        {online && outdated && <div role="status" className="flex items-center gap-2 bg-warn px-4 py-1.5 text-[13px] font-medium text-background"><RefreshCw className="size-4" />The Studio was updated. Restart it to use the new version: press Ctrl-C in its terminal, then run npm run studio.</div>}
        <Switch>
          <Route path="/"><div className="overflow-y-auto"><Projects /></div></Route><Route path="/trending/:what?"><div className="overflow-y-auto"><TrendingPage /></div></Route><Route path="/ideas/:id?"><Ideas /></Route><Route path="/runs/:id?"><Runs /></Route><Route path="/phone"><div className="overflow-y-auto"><Phone /></div></Route><Route path="/evals/:set?"><div className="overflow-y-auto"><Evals /></div></Route>
          <Route path="/film/:slug/:page?/:sel?"><ProjectPage /></Route><Route><Redirect to="/" /></Route>
        </Switch>
      </main></div></RunProvider>
  );
}
