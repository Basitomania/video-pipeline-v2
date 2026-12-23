import { Link } from "wouter";
import { Lightbulb } from "lucide-react";
import { cn } from "cn";
import { Button } from "@/components/ui/button";
import { useProjects, type Summary } from "@/lib/api";
import { ago, clock } from "@/lib/format";
import { Empty, Loading, Notes, Oops, Page, stageLevel, stageUp, stageWord } from "@/parts/bits";
import { NewFilm } from "@/parts/new-film";

const Row = ({ s }: { s: Summary }) => (
  <Link href={`/film/${s.slug}`} className="group grid grid-cols-[13rem_1fr_auto] items-center gap-5 py-4 max-md:grid-cols-[7rem_1fr]">
    <div className="aspect-video overflow-hidden rounded-md bg-well">{s.frame && <img src={`/media/project/${s.slug}/runs/${s.frame}`} alt="" className="size-full object-cover transition-transform duration-200 group-hover:scale-[1.03]" />}</div>
    <div className="min-w-0"><h2 className="line-clamp-2 group-hover:underline md:line-clamp-1">{s.title}</h2><p className="truncate text-muted-foreground max-md:text-[13px] max-md:whitespace-normal">{s.slug} · {s.seconds ? clock(s.seconds) : s.minutes ? `${s.minutes} min planned` : "not planned yet"}{s.url ? " · on YouTube" : ""}{s.at ? ` · changed ${ago(s.at)}` : ""}</p></div>
    <ol className="flex gap-4 text-[13px] text-muted-foreground max-lg:hidden">{(s.stages ?? []).map((x) => ({ ...x, state: stageUp(x.state, !!s.url) })).map((x) => <li key={x.id} className="grid justify-items-center gap-1.5 capitalize" title={stageWord(x.state)}><i className={cn("size-2 rounded-full", { ok: "bg-ok", warn: "bg-warn", fail: "bg-fail", idle: "border border-muted-foreground", live: "", info: "", done: "" }[stageLevel(x.state)])} /><span>{x.id}<span className="sr-only">: {stageWord(x.state)}</span></span></li>)}</ol>
  </Link>
);

export function Projects() {
  const q = useProjects(); if (q.isError) return <Oops error={q.error} retry={() => void q.refetch()} />; if (!q.data) return <Loading />;
  const { setup } = q.data, real = q.data.projects.filter((p) => !p.slug.startsWith("_")), tests = q.data.projects.filter((p) => p.slug.startsWith("_"));
  const missing = [!setup.elevenlabs && "The ElevenLabs key is missing, so narration cannot be recorded. Add ELEVENLABS_API_KEY=... to the .env file in video-pipeline-v2.", !setup.claude && "Claude is not set up, so scripts cannot be written. In a terminal, run: ant auth login", !setup.blender && "Blender is not installed, so 3D scenes cannot be rendered.", !setup.ffmpeg && "ffmpeg is not installed, so nothing can be rendered.", !setup.python && "The Python folder (.venv) is missing, so sound cannot be mixed. The README says how to make it."].filter(Boolean) as string[];
  return (
    <Page title="Films" actions={<><Button asChild variant="outline"><Link href="/ideas"><Lightbulb />Find an idea</Link></Button><NewFilm taken={q.data.projects.map((p) => p.slug)} setup={setup} /></>}>
      {missing.length > 0 && <div className="mb-6 rounded-lg bg-card px-4 py-3"><Notes list={missing.map((text) => ({ level: "warn", text }))} /></div>}
      {real.length ? <div className="divide-y border-y">{real.map((s) => <Row key={s.slug} s={s} />)}</div> : <Empty title="No films yet">Start with a topic. You approve the cost first.</Empty>}
      {tests.length > 0 && <details className="mt-8"><summary className="text-[13px] text-muted-foreground hover:text-foreground">Test projects ({tests.length})</summary><div className="mt-2 divide-y border-y">{tests.map((s) => <Row key={s.slug} s={s} />)}</div></details>}
    </Page>
  );
}
