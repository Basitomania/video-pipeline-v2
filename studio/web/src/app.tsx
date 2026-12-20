import { useEffect, type ReactNode } from "react";
import { Link, Redirect, Route, Switch, useLocation, useParams } from "wouter";
import { Clapperboard, Download, FileText, Flag, Film, FlaskConical, Gauge, LayoutGrid, Lightbulb, MonitorPlay, Scissors, ScrollText, Square, Upload, RefreshCw, WifiOff, Workflow } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { api, useApprovals, useJobs, useLive, useOnline, useOutdated, useProject, type Project } from "@/lib/api";
import { Loading, Oops } from "@/parts/bits";
import { place } from "@/lib/format";
import { RunProvider } from "@/parts/run";
import { Strip } from "@/parts/strip";
import { ScriptAgent } from "@/pages/agent";
import { Corrections } from "@/pages/corrections";
import { Downloads, waitingCount } from "@/pages/downloads";
import { EditorPage } from "@/pages/editor";
import { Evals } from "@/pages/evals";
import { Ideas } from "@/pages/ideas";
import { Overview } from "@/pages/overview";
import { Preview } from "@/pages/preview";
import { Projects } from "@/pages/projects";
import { Publish } from "@/pages/publish";
import { Runs } from "@/pages/runs";
import { Script } from "@/pages/script";
import { Storyboard } from "@/pages/storyboard";

const PAGES = [["", "Overview", Gauge], ["agent", "Script agent", Workflow], ["script", "Script", FileText], ["storyboard", "Storyboard", LayoutGrid], ["preview", "Preview", MonitorPlay], ["corrections", "Corrections", Flag], ["downloads", "Downloads", Download], ["editor", "Editor", Scissors], ["publish", "Publish", Upload]] as const;

const Item = ({ to, on, icon: I, children, count }: { to: string; on: boolean; icon: typeof Film; children: ReactNode; count?: number }) => (
  <Link href={to} aria-current={on ? "page" : undefined} aria-label={typeof children === "string" ? children : undefined} className={cn("flex h-9 items-center gap-2.5 rounded-md px-2.5 text-sm transition-colors max-md:justify-center", on ? "bg-accent font-medium text-foreground" : "text-muted-foreground hover:bg-accent/60 hover:text-foreground")}>
    <I className={cn("size-4 shrink-0", on && "text-primary")} /><span className="max-md:hidden">{children}</span>{!!count && <span className="ml-auto rounded-full bg-primary px-1.5 text-xs leading-[1.15rem] font-semibold text-primary-foreground max-md:hidden">{count}</span>}
  </Link>
);

// What is running now, on every page.
function Dock() {
  const { data: jobs } = useJobs(), now = jobs?.find((j) => j.state === "running"), next = jobs?.filter((j) => j.state === "queued") ?? [];
  if (!now) return null;
  const part = now.progress ? now.progress.done / now.progress.of : null;
  return (
    <div className="m-2 rounded-lg border bg-card p-3 text-[13px] max-md:hidden">
      <Link href={`/runs/${now.id}`} className="block font-medium hover:underline">{now.label}</Link><div className="text-muted-foreground">{place(now.project).name}</div>
      <div className="mt-2 h-1 overflow-hidden rounded bg-muted" role="progressbar" aria-valuenow={part == null ? undefined : Math.round(part * 100)}><i className={cn("block h-full rounded bg-live transition-[width]", part == null && "w-1/3 animate-pulse")} style={part == null ? undefined : { width: `${Math.max(3, part * 100)}%` }} /></div>
      <div className="mt-2 flex items-center justify-between text-muted-foreground"><span>{now.progress ? `${now.progress.done} of ${now.progress.of}` : "Working"}{next.length ? ` · ${next.length} waiting` : ""}</span><Button variant="ghost" size="xs" onClick={() => void api(`/jobs/${now.id}/stop`, "POST", {})}><Square />Stop</Button></div>
    </div>
  );
}

function Rail({ slug }: { slug?: string }) {
  const [at] = useLocation(), page = at.split("/")[3] ?? "", { data: jobs } = useJobs(), running = jobs?.filter((j) => ["running", "queued"].includes(j.state)).length;
  return (
    <nav className="flex w-56 shrink-0 flex-col border-r bg-rail max-md:w-14" aria-label="Main">
      <Link href="/" className="flex h-14 items-center gap-2.5 px-4 font-semibold tracking-tight max-md:justify-center max-md:px-0"><Clapperboard className="size-5 text-primary" /><span className="max-md:hidden">Studio</span></Link>
      <div className="flex-1 space-y-0.5 overflow-y-auto px-2">
        <Item to="/" on={at === "/"} icon={Film}>Films</Item><Item to="/ideas" on={at.startsWith("/ideas")} icon={Lightbulb}>Ideas</Item><Item to="/runs" on={at.startsWith("/runs")} icon={ScrollText} count={running}>Runs</Item><Item to="/evals" on={at.startsWith("/evals")} icon={FlaskConical}>Evals</Item>
        {slug && <><div className="truncate px-2.5 pt-5 pb-1.5 text-[13px] font-medium max-md:invisible max-md:py-2" title={slug}>{slug}</div><ProjectItems slug={slug} page={page} /></>}
      </div>
      <Dock />
    </nav>
  );
}
function ProjectItems({ slug, page }: { slug: string; page: string }) {
  const { data } = useApprovals(slug), { data: p } = useProject(slug);
  return PAGES.map(([id, name, I]) => <Item key={id} to={`/film/${slug}${id ? `/${id}` : ""}`} on={page === id} icon={I} count={id === "downloads" && data ? waitingCount(data) : id === "corrections" ? p?.wrong.list.length : undefined}>{name}</Item>);
}

function ProjectPage() {
  const { slug = "", page = "", sel } = useParams<{ slug: string; page?: string; sel?: string }>(), q = useProject(slug), [, go] = useLocation();
  useEffect(() => { document.title = `${PAGES.find(([id]) => id === page)?.[1] ?? "Studio"} · ${slug}`; }, [slug, page]);
  if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />;
  if (!q.data) return <Loading />;
  const p: Project = q.data, props = { p, sel: sel ?? null };
  if (page === "preview") return <Preview {...props} />; // it draws the strip itself, with the playhead
  const body = { "": <Overview {...props} />, agent: <ScriptAgent {...props} />, script: <Script {...props} />, storyboard: <Storyboard {...props} />, corrections: <Corrections {...props} />, downloads: <Downloads {...props} />, editor: <EditorPage {...props} />, publish: <Publish {...props} /> }[page];
  if (!body) return <Redirect to={`/film/${slug}${page === "approvals" ? "/downloads" : ""}`} />; // what Downloads was called before
  return <><div className="min-h-0 flex-1 overflow-y-auto">{body}</div><Strip p={p} selected={page === "storyboard" ? sel : null} onPick={(id) => go(`/film/${slug}/storyboard/${id}`)} /></>;
}

export function App() {
  useLive(); const online = useOnline(), outdated = useOutdated(), [at] = useLocation(), slug = at.match(/^\/film\/([^/]+)/)?.[1];
  return (
    <RunProvider><div className="flex h-full"><Rail slug={slug} />
      <main className="flex min-w-0 flex-1 flex-col">
        {!online && <div role="alert" className="flex items-center gap-2 bg-warn px-4 py-1.5 text-[13px] font-medium text-background"><WifiOff className="size-4" />The Studio has stopped. Start it again with npm run studio. Running jobs carry on.</div>}
        {online && outdated && <div role="status" className="flex items-center gap-2 bg-warn px-4 py-1.5 text-[13px] font-medium text-background"><RefreshCw className="size-4" />The Studio was updated. Restart it to use the new version: press Ctrl-C in its terminal, then run npm run studio.</div>}
        <Switch>
          <Route path="/"><div className="overflow-y-auto"><Projects /></div></Route><Route path="/ideas/:id?"><Ideas /></Route><Route path="/runs/:id?"><Runs /></Route><Route path="/evals/:set?"><div className="overflow-y-auto"><Evals /></div></Route>
          <Route path="/film/:slug/:page?/:sel?"><ProjectPage /></Route><Route><Redirect to="/" /></Route>
        </Switch>
      </main></div></RunProvider>
  );
}
